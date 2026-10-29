import * as THREE from 'three';
import { DESK_Y, PALETTE } from '../../../src/scripts/scene/config.ts';
import { capsuleGeometry } from '../geometry.ts';
import {
  capsule,
  ellipsoid,
  meshFromSdf,
  smoothUnion,
  sphere,
  type Point,
} from '../sdf.ts';
import * as parts from './parts.ts';
import { MATERIALS as M } from './parts.ts';

/**
 * A slim young cat sitting on the desk's front-right corner, modelled after the
 * white-and-tabby reference photos. Cat-local space: sitting on y = 0, facing -z.
 */
export function addCat(scene: THREE.Object3D) {
  const cat = new THREE.Group();
  cat.name = 'cat';
  cat.position.set(0.56, DESK_Y, 0.16);
  cat.rotation.y = -2.35; // looking towards the camera
  scene.add(cat);

  // Not simplified: the coat pattern is painted per vertex and needs the density.
  const body = meshFromSdf(catShape, { center: [0, 0.16, 0], halfSize: 0.19 }, 96, {
    simplifyTolerance: 0,
  });
  body.setAttribute('color', coatColors(body));
  parts.mesh(cat, body, { name: 'catBody', material: M.catCoat });

  addEars(cat);
  addFace(cat);
  addTail(cat);
}

function catShape(p: Point) {
  let cat = ellipsoid(p, [0, 0.1, 0.02], [0.062, 0.085, 0.1]); // body
  cat = smoothUnion(cat, sphere(p, [0, 0.145, -0.045], 0.052), 0.05); // chest
  cat = smoothUnion(cat, ellipsoid(p, [0, 0.24, -0.065], [0.058, 0.053, 0.056]), 0.045); // head
  cat = smoothUnion(cat, ellipsoid(p, [0, 0.222, -0.112], [0.027, 0.019, 0.02]), 0.02); // muzzle

  for (const side of [-1, 1]) {
    cat = smoothUnion(cat, sphere(p, [side * 0.034, 0.226, -0.092], 0.024), 0.02); // cheek
    cat = smoothUnion(
      cat,
      capsule(p, [side * 0.027, 0.018, -0.083], [side * 0.025, 0.14, -0.058], 0.016),
      0.025,
    ); // front leg
    cat = smoothUnion(
      cat,
      ellipsoid(p, [side * 0.028, 0.012, -0.095], [0.019, 0.012, 0.025]),
      0.015,
    ); // front paw
    cat = smoothUnion(
      cat,
      ellipsoid(p, [side * 0.048, 0.055, 0.05], [0.034, 0.05, 0.068]),
      0.035,
    ); // haunch
    cat = smoothUnion(
      cat,
      ellipsoid(p, [side * 0.046, 0.01, -0.015], [0.017, 0.01, 0.034]),
      0.02,
    ); // back paw
  }
  return Math.max(cat, -p.y); // flat bottom where it sits on the desk
}

const COAT = {
  white: new THREE.Color(PALETTE.catWhite),
  tabby: new THREE.Color(PALETTE.catTabby),
  stripe: new THREE.Color(PALETTE.catDark),
};

/**
 * The coat pattern, as a colour per position: a tabby head with a white blaze and chin,
 * a white chest and legs, and a striped tabby saddle over the back and haunches.
 */
function coatColor(p: Point) {
  const isHead = p.y > 0.19;
  if (isHead) {
    const blaze = p.z < -0.075 && Math.abs(p.x) < 0.01 + (0.285 - p.y) * 0.8; // widens downwards
    const muzzleAndChin = p.y < 0.229 && p.z < -0.07 && Math.abs(p.x) < 0.045;
    if (blaze || muzzleAndChin) return COAT.white;
    const foreheadStripe = Math.sin(p.x * 160) > 0.55 && p.y > 0.25;
    return foreheadStripe ? COAT.stripe : COAT.tabby;
  }

  const saddle = p.y > 0.118 + 0.015 * Math.sin(p.z * 30) && p.z > -0.045;
  const haunch = p.z > 0.025 && p.y > 0.07 && Math.abs(p.x) > 0.032;
  if (!saddle && !haunch) return COAT.white;

  // Wavy stripes running around the body.
  const stripe = Math.sin(p.z * 95 + Math.sin(p.x * 40) * 1.2 + p.y * 22) > 0.3;
  return stripe ? COAT.stripe : COAT.tabby;
}

function coatColors(geometry: THREE.BufferGeometry) {
  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  const point = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < position.count; i++) {
    point.x = position.getX(i);
    point.y = position.getY(i);
    point.z = position.getZ(i);
    coatColor(point).toArray(colors, i * 3);
  }
  return new THREE.BufferAttribute(colors, 3);
}

function addEars(cat: THREE.Object3D) {
  for (const side of [-1, 1]) {
    const ear = parts.mesh(cat, new THREE.ConeGeometry(0.028, 0.068, 12, 1), {
      material: M.catTabby,
    });
    ear.position.set(side * 0.034, 0.3, -0.055);
    ear.rotation.set(-0.1, 0, side * -0.32); // splayed outwards
    ear.scale.set(1, 1, 0.45); // flattened front-to-back
    const inner = parts.mesh(ear, new THREE.ConeGeometry(0.018, 0.048, 12, 1), {
      material: M.catPink,
    });
    inner.position.set(0, -0.006, -0.006);
    inner.scale.set(1, 1, 0.4);
  }
}

function addFace(cat: THREE.Object3D) {
  for (const side of [-1, 1]) {
    parts.sphere(cat, {
      radius: 0.011,
      position: [side * 0.024, 0.248, -0.116],
      scale: [1, 0.85, 0.5],
      material: M.catEye,
    });
    parts.sphere(cat, {
      radius: 0.006,
      position: [side * 0.024, 0.248, -0.121],
      scale: [0.45, 1, 0.4],
      material: M.dark,
    }); // slit pupil
  }
  parts.sphere(cat, {
    name: 'catNose',
    radius: 0.007,
    position: [0, 0.232, -0.133],
    scale: [1.2, 0.8, 0.7],
    material: M.catPink,
  });
}

/**
 * A chain of 12 pivots (`tail0` … `tail11`), each holding one segment and the next pivot,
 * so rotating the pivots bends the whole tail. Rings alternate tabby/dark; the tip is dark.
 */
function addTail(cat: THREE.Object3D) {
  const SEGMENTS = 12;
  const SEGMENT_LENGTH = 0.032;
  let pivot: THREE.Object3D = new THREE.Group();
  pivot.position.set(0, 0.02, 0.115);
  pivot.rotation.x = 1.5; // lying back along the desk
  cat.add(pivot);

  for (let i = 0; i < SEGMENTS; i++) {
    pivot.name = `tail${i}`;
    const isTip = i >= SEGMENTS - 2;
    const radius = 0.014 - i * 0.0004; // tapering
    const segment = parts.mesh(pivot, capsuleGeometry(radius, 0.024), {
      material: isTip || i % 2 ? M.catDark : M.catTabby,
    });
    segment.position.y = SEGMENT_LENGTH / 2;

    const next = new THREE.Group();
    next.position.y = SEGMENT_LENGTH;
    pivot.add(next);
    pivot = next;
  }
}
