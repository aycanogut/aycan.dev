/**
 * Signed distance functions (SDFs) for modelling the organic shapes — the torso, hair and
 * cat — as smooth "clay" blobs.
 *
 * An SDF returns, for any point in space, the distance to the shape's surface: negative
 * inside, positive outside, zero on the surface. Shapes are combined with plain arithmetic
 * on those distances (union = min, intersection = max), and the smooth variants below blend
 * the seams so separate primitives melt into one surface. `meshFromSdf` then turns the
 * combined field into triangles.
 *
 * Reference: https://iquilezles.org/articles/distfunctions/
 */
import { MeshoptSimplifier } from 'meshoptimizer';
import * as THREE from 'three';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export type Vec3 = readonly [number, number, number];

export interface Point {
  x: number;
  y: number;
  z: number;
}

export type Sdf = (p: Point) => number;

export function sphere(p: Point, center: Vec3, radius: number) {
  return Math.hypot(p.x - center[0], p.y - center[1], p.z - center[2]) - radius;
}

/** Approximate distance to an axis-aligned ellipsoid (exact distance has no closed form). */
export function ellipsoid(p: Point, center: Vec3, radii: Vec3) {
  const x = (p.x - center[0]) / radii[0];
  const y = (p.y - center[1]) / radii[1];
  const z = (p.z - center[2]) / radii[2];
  const k0 = Math.hypot(x, y, z);
  const k1 = Math.hypot(x / radii[0], y / radii[1], z / radii[2]);
  return (k0 * (k0 - 1)) / (k1 || 1e-6);
}

/** A segment from `start` to `end`, thickened by `radius` (a pill shape). */
export function capsule(p: Point, start: Vec3, end: Vec3, radius: number) {
  const toPoint = [p.x - start[0], p.y - start[1], p.z - start[2]];
  const segment = [end[0] - start[0], end[1] - start[1], end[2] - start[2]];
  const segmentLengthSq = segment[0] ** 2 + segment[1] ** 2 + segment[2] ** 2;
  // How far along the segment the closest point is, clamped to the segment's ends.
  const along = THREE.MathUtils.clamp(
    (toPoint[0] * segment[0] + toPoint[1] * segment[1] + toPoint[2] * segment[2]) /
      segmentLengthSq,
    0,
    1,
  );
  return (
    Math.hypot(
      toPoint[0] - segment[0] * along,
      toPoint[1] - segment[1] * along,
      toPoint[2] - segment[2] * along,
    ) - radius
  );
}

/**
 * A ring lying flat (around the Y axis). `depthScale` stretches it front-to-back, which
 * turns it into the oval of a hoodie collar.
 */
export function ring(
  p: Point,
  center: Vec3,
  ringRadius: number,
  tubeRadius: number,
  depthScale = 1,
) {
  const distanceFromAxis = Math.hypot(p.x - center[0], (p.z - center[2]) / depthScale);
  return Math.hypot(distanceFromAxis - ringRadius, p.y - center[1]) - tubeRadius;
}

/**
 * Union of two shapes whose seam is rounded over `blend` units — the bigger the blend, the
 * more the shapes melt into each other ("smooth minimum", polynomial version).
 */
export function smoothUnion(a: number, b: number, blend: number) {
  const overlap = Math.max(blend - Math.abs(a - b), 0) / blend;
  return Math.min(a, b) - overlap * overlap * blend * 0.25;
}

/** Keeps only the space inside both shapes, with a rounded edge where they meet. */
export function smoothIntersect(a: number, b: number, blend: number) {
  return -smoothUnion(-a, -b, blend);
}

await MeshoptSimplifier.ready;

export interface MeshOptions {
  /**
   * How far (as a fraction of one grid cell) simplification may move the surface.
   * 0 keeps every triangle — needed when detail is painted into vertex colours.
   */
  simplifyTolerance?: number;
}

export interface Bounds {
  center: Vec3;
  /** Half the edge length of the cube that is sampled; the shape must fit inside it. */
  halfSize: number;
}

/**
 * Samples `sdf` on a `resolution`³ grid inside `bounds` and extracts the surface with
 * marching cubes. Returns an indexed geometry in the same coordinates as the SDF, with
 * normals taken from the SDF itself (smoother than the faceted marching-cubes normals).
 */
export function meshFromSdf(
  sdf: Sdf,
  bounds: Bounds,
  resolution: number,
  { simplifyTolerance = 0.05 }: MeshOptions = {},
) {
  const { center, halfSize } = bounds;
  const cells = new MarchingCubes(
    resolution,
    new THREE.MeshBasicMaterial(),
    false,
    false,
    600_000,
  );

  // MarchingCubes treats field values above `isolation` (80 by default) as inside the shape.
  // Map distance → field so the surface (distance 0) sits exactly at the isolation level and
  // one voxel of distance changes the value by 80, which keeps the interpolation accurate.
  const voxelSize = (2 * halfSize) / resolution;
  const isolation = 80;
  const point = { x: 0, y: 0, z: 0 };
  const toWorld = (index: number, axis: number) =>
    center[axis] + ((index - resolution / 2) / (resolution / 2)) * halfSize;

  for (let z = 0; z < resolution; z++) {
    for (let y = 0; y < resolution; y++) {
      for (let x = 0; x < resolution; x++) {
        point.x = toWorld(x, 0);
        point.y = toWorld(y, 1);
        point.z = toWorld(z, 2);
        const distance = sdf(point);
        cells.field[(z * resolution + y) * resolution + x] =
          isolation - (distance / voxelSize) * isolation;
      }
    }
  }
  cells.update();

  // MarchingCubes outputs vertices in -1…1; scale them back into the bounds.
  const positions = cells.positionArray.slice(0, cells.count * 3);
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = center[0] + positions[i] * halfSize;
    positions[i + 1] = center[1] + positions[i + 1] * halfSize;
    positions[i + 2] = center[2] + positions[i + 2] * halfSize;
  }
  const soup = new THREE.BufferGeometry();
  soup.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  let geometry = mergeVertices(soup, 1e-6);
  if (simplifyTolerance > 0) geometry = simplify(geometry, voxelSize * simplifyTolerance);
  geometry.setAttribute('normal', sdfNormals(sdf, geometry, voxelSize / 4));
  return geometry;
}

/**
 * Marching cubes produces evenly sized tiny triangles everywhere, even on flat-ish areas.
 * Merges triangles wherever the surface moves less than `maxError` (in scene units).
 */
function simplify(geometry: THREE.BufferGeometry, maxError: number) {
  const positions = geometry.attributes.position.array as Float32Array;
  const [indices] = MeshoptSimplifier.simplify(
    Uint32Array.from(geometry.index!.array),
    positions,
    3,
    0,
    maxError,
    ['ErrorAbsolute'],
  );

  // Keep only the vertices the remaining triangles still use.
  const newIndexOf = new Map<number, number>();
  const kept: number[] = [];
  const remapped = Array.from(indices, (oldIndex) => {
    if (!newIndexOf.has(oldIndex)) {
      newIndexOf.set(oldIndex, kept.length / 3);
      kept.push(
        positions[oldIndex * 3],
        positions[oldIndex * 3 + 1],
        positions[oldIndex * 3 + 2],
      );
    }
    return newIndexOf.get(oldIndex)!;
  });

  const simplified = new THREE.BufferGeometry();
  simplified.setAttribute('position', new THREE.Float32BufferAttribute(kept, 3));
  simplified.setIndex(remapped);
  return simplified;
}

/** The SDF's gradient points away from the surface, so it is the surface normal. */
function sdfNormals(sdf: Sdf, geometry: THREE.BufferGeometry, step: number) {
  const position = geometry.attributes.position;
  const normals = new Float32Array(position.count * 3);
  const p = { x: 0, y: 0, z: 0 };
  const sample = (x: number, y: number, z: number) => {
    p.x = x;
    p.y = y;
    p.z = z;
    return sdf(p);
  };
  const normal = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    normal
      .set(
        sample(x + step, y, z) - sample(x - step, y, z),
        sample(x, y + step, z) - sample(x, y - step, z),
        sample(x, y, z + step) - sample(x, y, z - step),
      )
      .normalize();
    normal.toArray(normals, i * 3);
  }
  return new THREE.BufferAttribute(normals, 3);
}
