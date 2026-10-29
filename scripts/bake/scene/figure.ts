import * as THREE from 'three';
import { DESK_Y } from '../../../src/scripts/scene/config.ts';
import { solveArm } from '../../../src/scripts/scene/ik.ts';
import { CAP_BRIM, CAP_CROWN, capGeometry } from '../cap.ts';
import { placeBetween } from '../geometry.ts';
import {
  capsule,
  ellipsoid,
  meshFromSdf,
  ring,
  smoothIntersect,
  smoothUnion,
  sphere,
  type Point,
} from '../sdf.ts';
import * as parts from './parts.ts';
import { MATERIALS as M, vec } from './parts.ts';

/**
 * The figure, seated at the desk facing -z, typing. Modelled in scene coordinates;
 * `addFigure` wraps it in a group that cancels out the seat's offset.
 */
export async function addFigure(seat: THREE.Object3D, capFile: string) {
  const figure = new THREE.Group();
  figure.name = 'figure';
  figure.position.copy(seat.position).negate();
  seat.add(figure);

  addTorso(figure);
  await addHead(figure, capFile);
  addArms(figure);
  addLegs(figure);
}

/** A hoodie torso: hips, waist and chest blended together, with shoulders and a collar. */
function torsoShape(p: Point) {
  const hips = ellipsoid(p, [0, 0.6, 0.73], [0.15, 0.09, 0.115]);
  const waist = ellipsoid(p, [0, 0.7, 0.72], [0.135, 0.12, 0.105]);
  const chest = ellipsoid(p, [0, 0.82, 0.7], [0.165, 0.11, 0.11]);
  const shoulders = capsule(p, [-0.135, 0.875, 0.68], [0.135, 0.875, 0.68], 0.055);
  const collar = ring(p, [0, 0.935, 0.685], 0.058, 0.02, 1.05);

  let body = smoothUnion(hips, waist, 0.06);
  body = smoothUnion(body, chest, 0.07);
  body = smoothUnion(body, shoulders, 0.07);
  return smoothUnion(body, collar, 0.03);
}

function addTorso(figure: THREE.Object3D) {
  const torso = meshFromSdf(torsoShape, { center: [0, 0.76, 0.72], halfSize: 0.34 }, 96);
  parts.mesh(figure, torso, { name: 'torso', material: M.hoodie });
  parts.capsule(figure, {
    name: 'neck',
    from: vec(0, 0.93, 0.68),
    to: vec(0, 1.04, 0.67),
    radius: 0.045,
    material: M.skin,
  });
}

/**
 * Long hair in head-local space: a cap over the skull plus a curtain down the back,
 * trimmed so it frames the face, stops under the hat and ends in a shallow V.
 */
function hairShape(p: Point) {
  const skull = sphere(p, [0, 0.12, 0], 0.12);
  const upperCurtain = ellipsoid(p, [0, 0.03, 0.05], [0.126, 0.14, 0.082]);
  const lowerCurtain = ellipsoid(p, [0, -0.12, 0.07], [0.145, 0.12, 0.056]);
  let hair = smoothUnion(skull, smoothUnion(upperCurtain, lowerCurtain, 0.07), 0.05);

  // Fine grooves running down the hair (they fade out towards the tips to keep them clean).
  const angleAroundHead = Math.atan2(p.x, p.z + 0.02);
  const grooveDepth = 0.0028 * THREE.MathUtils.clamp((p.y + 0.17) / 0.07, 0, 1);
  hair += grooveDepth * Math.sin(angleAroundHead * 34 + p.y * 6);

  // Each cut keeps the side of a plane where the expression is negative.
  const faceCut = -(p.z + 0.015); // remove everything in front of the face
  const hatCut = p.y - 0.135 + 0.1 * p.z; // the hat covers the top, tilted with it
  const vCut = -0.235 + 0.3 * Math.abs(p.x) - p.y; // V-shaped ends
  hair = smoothIntersect(hair, faceCut, 0.02);
  hair = smoothIntersect(hair, hatCut, 0.01);
  return smoothIntersect(hair, vCut, 0.015);
}

async function addHead(figure: THREE.Object3D, capFile: string) {
  const head = new THREE.Group();
  head.name = 'head'; // turned at runtime to follow the cursor
  head.position.set(0, 1.01, 0.67);
  figure.add(head);

  parts.sphere(head, {
    name: 'face',
    radius: 0.115,
    position: [0, 0.12, -0.01],
    scale: [0.95, 1.08, 1],
    material: M.skin,
  });
  parts.sphere(head, {
    name: 'nose',
    radius: 0.022,
    position: [0, 0.1, -0.125],
    material: M.skin,
  });
  for (const side of [-1, 1]) {
    parts.sphere(head, {
      radius: 0.025,
      position: [side * 0.113, 0.11, 0],
      scale: [0.6, 1, 1],
      material: M.skin,
    }); // ear
    parts.sphere(head, {
      radius: 0.011,
      position: [side * 0.042, 0.13, -0.104],
      scale: [1, 1.35, 0.5],
      material: M.dark,
    }); // eye
    parts.capsule(head, {
      from: vec(side * 0.03, 0.16, -0.106),
      to: vec(side * 0.062, 0.163, -0.096),
      radius: 0.006,
      material: M.hair,
    }); // eyebrow
  }

  const hair = meshFromSdf(hairShape, { center: [0, -0.04, 0.04], halfSize: 0.3 }, 128);
  parts.mesh(head, hair, { name: 'hair', material: M.hair });

  const hat = new THREE.Group();
  hat.name = 'hat';
  hat.position.set(0, 0.14, 0); // crown base on the forehead line
  hat.rotation.x = 0.1; // tipped back slightly
  head.add(hat);
  const materials = [];
  materials[CAP_CROWN] = M.hatCrown;
  materials[CAP_BRIM] = M.brim;
  const cap = parts.mesh(hat, await capGeometry(capFile, 0.25), {
    name: 'cap',
    material: materials,
  });
  cap.userData.textured = true; // the crown's trucker-hat texture is painted at runtime
}

/** Hands resting on the keyboard; the runtime moves them with the same IK. */
export const ARM_REST = [-1, 1].map((side) => {
  const shoulder = vec(side * 0.18, 0.865, 0.68);
  // Bone lengths come from the arm as first modelled: shoulder → this elbow → this hand.
  const modelledElbow = vec(side * 0.25, 0.72, 0.52);
  const modelledHand = vec(side * 0.11, 0.81, 0.12);
  return {
    side,
    shoulder,
    hand: vec(side * 0.11, DESK_Y + 0.05, 0.12),
    /** Elbows point down and a little outwards, which keeps the forearms above the desk. */
    pole: vec(side * 0.8, -0.5, 0.3),
    upperLength: shoulder.distanceTo(modelledElbow),
    foreLength: modelledHand.distanceTo(modelledElbow),
  };
});

const UPPER_ARM_RADIUS = 0.054;
const FOREARM_RADIUS = 0.048;
const DESK_FRONT_EDGE_Z = 0.375;

/** Stops the bake if part of an arm dips into the desk top. */
function checkClearsDesk(
  name: string,
  from: THREE.Vector3,
  to: THREE.Vector3,
  radius: number,
) {
  const STEPS = 50;
  for (let step = 0; step <= STEPS; step++) {
    const point = from.clone().lerp(to, step / STEPS);
    const overDesk = point.z < DESK_FRONT_EDGE_Z + radius;
    const bottom = point.y - radius;
    if (overDesk && bottom < DESK_Y) {
      const depth = Math.round((DESK_Y - bottom) * 1000);
      throw new Error(`${name} goes ${depth} mm into the desk`);
    }
  }
}

function addArms(figure: THREE.Object3D) {
  for (const arm of ARM_REST) {
    const prefix = arm.side < 0 ? 'armL' : 'armR';
    const { hand, elbow } = solveArm(
      arm.shoulder,
      arm.hand,
      arm.upperLength,
      arm.foreLength,
      arm.pole,
    );
    // The sleeve ends a little before the hand, where the cuff sits.
    const wrist = hand.clone().lerp(elbow, 0.12);
    checkClearsDesk(`${prefix}.upper`, arm.shoulder, elbow, UPPER_ARM_RADIUS);
    checkClearsDesk(`${prefix}.fore`, elbow, wrist, FOREARM_RADIUS);

    parts.capsule(figure, {
      name: `${prefix}.upper`,
      from: arm.shoulder,
      to: elbow,
      radius: UPPER_ARM_RADIUS,
      material: M.hoodie,
    });
    parts.sphere(figure, {
      name: `${prefix}.elbow`,
      radius: UPPER_ARM_RADIUS,
      position: elbow.toArray(),
      material: M.hoodie,
    });
    parts.capsule(figure, {
      name: `${prefix}.fore`,
      from: elbow,
      to: wrist,
      radius: FOREARM_RADIUS,
      material: M.hoodie,
    });
    const cuff = parts.mesh(figure, new THREE.CylinderGeometry(0.05, 0.05, 0.035, 20), {
      name: `${prefix}.cuff`,
      material: M.cuff,
    });
    placeBetween(cuff, hand.clone().lerp(elbow, 0.17), wrist);
    parts.sphere(figure, {
      name: `${prefix}.hand`,
      radius: 0.042,
      position: hand.toArray(),
      scale: [0.9, 0.55, 1.25],
      material: M.skin,
    });
    parts.sphere(figure, {
      name: `${prefix}.thumb`,
      radius: 0.016,
      position: [hand.x - arm.side * 0.036, hand.y + 0.004, hand.z + 0.012],
      scale: [1, 0.8, 1.4],
      material: M.skin,
    });
  }
}

function addLegs(figure: THREE.Object3D) {
  for (const side of [-1, 1]) {
    const hip = vec(side * 0.1, 0.56, 0.72);
    const knee = vec(side * 0.12, 0.55, 0.36);
    const ankle = vec(side * 0.13, 0.1, 0.33);
    parts.capsule(figure, { from: hip, to: knee, radius: 0.078, material: M.pants }); // thigh
    parts.sphere(figure, { radius: 0.075, position: knee.toArray(), material: M.pants });
    parts.capsule(figure, { from: knee, to: ankle, radius: 0.066, material: M.pants }); // shin
    parts.sphere(figure, {
      radius: 0.06,
      position: [ankle.x, 0.05, ankle.z - 0.04],
      scale: [1, 0.75, 1.6],
      material: M.shoe,
    });
  }
}
