import * as THREE from 'three';

/** A capsule standing on the Y axis, centred on the origin; `length` excludes the caps. */
export function capsuleGeometry(radius: number, length: number) {
  return new THREE.CapsuleGeometry(radius, length, 8, 20);
}

const UP = new THREE.Vector3(0, 1, 0);

/** Positions and rotates a Y-axis object (like `capsuleGeometry`) so it spans `from` → `to`. */
export function placeBetween(
  object: THREE.Object3D,
  from: THREE.Vector3,
  to: THREE.Vector3,
) {
  const direction = new THREE.Vector3().subVectors(to, from);
  object.position.copy(from).addScaledVector(direction, 0.5);
  object.quaternion.setFromUnitVectors(UP, direction.normalize());
}
