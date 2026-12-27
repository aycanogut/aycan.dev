import * as THREE from 'three';

export const worldPosition = (object: THREE.Object3D) =>
  object.getWorldPosition(new THREE.Vector3());

export const worldRotation = (object: THREE.Object3D) =>
  object.getWorldQuaternion(new THREE.Quaternion());

/** Gives `object` the world-space rotation `rotation`, whatever its parents are doing. */
export function setWorldRotation(object: THREE.Object3D, rotation: THREE.Quaternion) {
  object.quaternion.copy(worldRotation(object.parent!).invert().multiply(rotation));
  object.updateMatrixWorld(true);
}

/** Turns `object` further by `turn`, a rotation around world-space axes. */
export function turnInWorld(object: THREE.Object3D, turn: THREE.Quaternion) {
  setWorldRotation(object, turn.clone().multiply(worldRotation(object)));
}

/** The angle at which sides `a` and `b` of a triangle meet, opposite to `opposite`. */
function triangleAngle(a: number, b: number, opposite: number) {
  const cosine = (a * a + b * b - opposite * opposite) / (2 * a * b);
  return Math.acos(THREE.MathUtils.clamp(cosine, -1, 1));
}

/**
 * Two-bone inverse kinematics: bends a limb so its end lands on `target`.
 *
 * `tip` is the end of the limb, as a point in the lower bone's space. The limb keeps
 * bending in the plane it's bent in now, so the pose it starts from decides which way the
 * elbow or knee points. Out of reach, it stretches towards the target.
 */
export function reachLimb(
  upper: THREE.Object3D,
  lower: THREE.Object3D,
  tip: THREE.Vector3,
  target: THREE.Vector3,
) {
  const start = worldPosition(upper);
  const joint = worldPosition(lower);
  const end = lower.localToWorld(tip.clone());

  const upperLength = joint.distanceTo(start);
  const lowerLength = end.distanceTo(joint);
  const reach = THREE.MathUtils.clamp(
    target.distanceTo(start),
    Math.abs(upperLength - lowerLength) * 1.03,
    (upperLength + lowerLength) * 0.997,
  );

  const toEnd = end.clone().sub(start);
  const toJoint = joint.clone().sub(start);
  const bendAxis = new THREE.Vector3().crossVectors(toEnd, toJoint).normalize();
  const jointAngle = start.clone().sub(joint).angleTo(end.clone().sub(joint));
  const openJoint = triangleAngle(upperLength, lowerLength, reach) - jointAngle;
  const openStart =
    triangleAngle(upperLength, reach, lowerLength) - toEnd.angleTo(toJoint);
  const turn = new THREE.Quaternion();
  turnInWorld(lower, turn.setFromAxisAngle(bendAxis, openJoint));
  turnInWorld(upper, turn.setFromAxisAngle(bendAxis, openStart));

  // The limb now has the right length; swing it so it points at the target.
  const pointing = lower.localToWorld(tip.clone()).sub(start).normalize();
  const wanted = target.clone().sub(start).normalize();
  turnInWorld(upper, turn.setFromUnitVectors(pointing, wanted));
}
