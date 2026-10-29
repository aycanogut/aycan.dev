import * as THREE from 'three';

/**
 * Two-bone inverse kinematics for an arm: given the shoulder, where the hand should be and
 * the two bone lengths, find the elbow.
 *
 * The shoulder, elbow and hand form a triangle whose three sides are known (upper arm,
 * forearm, shoulder → hand distance), so the elbow lies on a circle around the
 * shoulder → hand line. `pole` picks the point on that circle: the elbow bends towards it.
 * If the target is out of reach, the hand stops at the end of the outstretched arm.
 */
export function solveArm(
  shoulder: THREE.Vector3,
  target: THREE.Vector3,
  upperLength: number,
  foreLength: number,
  pole: THREE.Vector3,
) {
  const toTarget = new THREE.Vector3().subVectors(target, shoulder);
  const reach = THREE.MathUtils.clamp(
    toTarget.length(),
    Math.abs(upperLength - foreLength) + 1e-3,
    upperLength + foreLength - 1e-3,
  );
  const direction = toTarget.normalize();

  // Law of cosines: how far along the shoulder → hand line the elbow sits, and how far off it.
  const along = (upperLength ** 2 - foreLength ** 2 + reach ** 2) / (2 * reach);
  const offset = Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2));

  // The part of `pole` perpendicular to the arm line is the direction the elbow bends.
  const bend = pole.clone().addScaledVector(direction, -pole.dot(direction)).normalize();

  return {
    hand: shoulder.clone().addScaledVector(direction, reach),
    elbow: shoulder
      .clone()
      .addScaledVector(direction, along)
      .addScaledVector(bend, offset),
  };
}
