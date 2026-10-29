/**
 * Turns the downloaded baseball-cap model (scripts/bake/assets/cap.glb) into the figure's
 * trucker hat: orients and scales it to fit the head, then splits it into two parts so
 * they can get different materials — the crown (painted at runtime with a trucker-hat
 * texture: white front panel, mesh back) and the brim.
 */
import { NodeIO } from '@gltf-transform/core';
import * as THREE from 'three';
import {
  mergeVertices,
  toCreasedNormals,
} from 'three/addons/utils/BufferGeometryUtils.js';

/** Material slots of the returned geometry (its groups). */
export const CAP_CROWN = 0;
export const CAP_BRIM = 1;

/**
 * Returns the hat with its crown base on y = 0, centred on the origin, the brim pointing
 * towards -z and the crown `width` wide. The crown gets UVs that wrap around it, with
 * u = 0.5 at the front — the runtime texture paints the white panel there.
 */
export async function capGeometry(file: string, width: number) {
  const source = await readFirstMesh(file);
  const geometry = mergeVertices(orient(source), 1e-4);
  const crownHeight = fitToHead(geometry, width);
  const { crown, brim } = splitCrownAndBrim(geometry, width, crownHeight);

  const positions: number[] = [];
  const uvs: number[] = [];
  const result = new THREE.BufferGeometry();
  for (const [slot, triangles] of [
    [CAP_CROWN, crown],
    [CAP_BRIM, brim],
  ] as const) {
    result.addGroup(positions.length / 3, triangles.length * 3, slot);
    for (const triangle of triangles) {
      const us = wrappedU(triangle);
      triangle.forEach((vertex, i) => {
        positions.push(vertex.x, vertex.y, vertex.z);
        uvs.push(us[i], vertex.y / crownHeight);
      });
    }
  }
  result.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  result.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  // Smooth shading across the fabric, but keep a hard edge where the brim meets the crown.
  return toCreasedNormals(result, 0.6);
}

async function readFirstMesh(file: string) {
  const document = await new NodeIO().read(file);
  const primitive = document.getRoot().listMeshes()[0].listPrimitives()[0];
  const geometry = new THREE.BufferGeometry();
  const positions = Float32Array.from(primitive.getAttribute('POSITION')!.getArray()!);
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const indices = primitive.getIndices()?.getArray();
  if (indices) geometry.setIndex(new THREE.BufferAttribute(Uint32Array.from(indices), 1));
  return geometry;
}

/** The source model's brim points diagonally and is rolled 12°; turn it to face -z. */
function orient(geometry: THREE.BufferGeometry) {
  const rotation = new THREE.Euler(0, -Math.PI / 4, THREE.MathUtils.degToRad(12), 'YXZ');
  return geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(rotation));
}

/**
 * Moves the crown's centre onto the Y axis and its base onto y = 0, and scales the crown
 * to `width`. Returns the resulting crown height.
 */
function fitToHead(geometry: THREE.BufferGeometry, width: number) {
  const position = geometry.attributes.position;
  const box = new THREE.Box3().setFromBufferAttribute(position as THREE.BufferAttribute);
  const height = box.max.y - box.min.y;
  const vertices = Array.from({ length: position.count }, (_, i) =>
    new THREE.Vector3().fromBufferAttribute(position, i),
  );

  // The top of the crown is a dome, so its vertices average out to the crown's centre
  // (the brim, which sticks out to one side, is lower down).
  const crownTop = vertices.filter((v) => v.y > box.min.y + height * 0.45);
  const center = crownTop.reduce((sum, v) => sum.add(v), new THREE.Vector3());
  center.divideScalar(crownTop.length);

  // The back half has no brim, so its lowest point is the crown's base.
  const baseY = Math.min(...vertices.filter((v) => v.z > 0).map((v) => v.y));

  // Measure the crown width behind the brim.
  const crownXs = vertices.filter((v) => v.z > center.z - 0.1).map((v) => v.x);
  const scale = width / (Math.max(...crownXs) - Math.min(...crownXs));

  geometry.translate(-center.x, -baseY, -center.z);
  geometry.scale(scale, scale, scale);
  return (box.max.y - baseY) * scale;
}

type Triangle = [THREE.Vector3, THREE.Vector3, THREE.Vector3];

/**
 * The model is a single mesh, so the brim is found geometrically: a triangle belongs to
 * the brim when it is at the front, low down, and either sticks out past the round crown
 * or is a flat, horizontal face near the base.
 */
function splitCrownAndBrim(
  geometry: THREE.BufferGeometry,
  width: number,
  crownHeight: number,
) {
  const position = geometry.toNonIndexed().attributes.position;
  const crown: Triangle[] = [];
  const brim: Triangle[] = [];
  const radius = width / 2;

  for (let i = 0; i < position.count; i += 3) {
    const triangle: Triangle = [0, 1, 2].map((k) =>
      new THREE.Vector3().fromBufferAttribute(position, i + k),
    ) as Triangle;
    const [a, b, c] = triangle;
    const middle = new THREE.Vector3().add(a).add(b).add(c).divideScalar(3);
    const normal = new THREE.Triangle(a, b, c).getNormal(new THREE.Vector3());

    const atFrontAndLow = middle.z < 0 && middle.y < crownHeight * 0.3;
    const outsideCrown = (middle.x / radius) ** 2 + (middle.z / radius) ** 2 > 1.04;
    const atBase = Math.max(a.y, b.y, c.y) < crownHeight * 0.08;
    const flatNearBase = middle.y < crownHeight * 0.14 && Math.abs(normal.y) > 0.75;

    const isBrim = atFrontAndLow && (outsideCrown || atBase || flatNearBase);
    (isBrim ? brim : crown).push(triangle);
  }
  return { crown, brim };
}

/**
 * u = the angle around the crown, 0…1 with the front at 0.5. A triangle that straddles the
 * back seam (where the angle wraps from 1 back to 0) would stretch across the whole
 * texture, so its low values are shifted past 1 — the texture repeats, so that's seamless.
 */
function wrappedU(triangle: Triangle) {
  const us = triangle.map((v) => Math.atan2(v.x, -v.z) / (Math.PI * 2) + 0.5);
  if (Math.max(...us) - Math.min(...us) > 0.5)
    return us.map((u) => (u < 0.5 ? u + 1 : u));
  return us;
}
