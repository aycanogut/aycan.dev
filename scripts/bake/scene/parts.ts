import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PALETTE } from '../../../src/scripts/scene/config.ts';
import { capsuleGeometry, placeBetween } from '../geometry.ts';
import type { Vec3 } from '../sdf.ts';

function material(name: string, color: string, roughness: number, metalness = 0) {
  return new THREE.MeshStandardMaterial({ name, color, roughness, metalness });
}

/** Material names are looked up at runtime (e.g. `hatCrown` gets its texture there). */
export const MATERIALS = {
  deskTop: material('deskTop', PALETTE.deskTop, 0.7),
  metal: material('metal', PALETTE.metal, 0.35, 0.7),
  chair: material('chair', PALETTE.chair, 0.7),
  chairPanel: material('chairPanel', PALETTE.chairPanel, 0.75),
  accent: material('accent', PALETTE.accent, 0.65),
  hoodie: material('hoodie', PALETTE.hoodie, 0.75),
  cuff: material('cuff', PALETTE.cuff, 0.8),
  pants: material('pants', PALETTE.pants, 0.8),
  skin: material('skin', PALETTE.skin, 0.55),
  hair: material('hair', PALETTE.hair, 0.6),
  hatCrown: material('hatCrown', '#ffffff', 0.8),
  brim: material('brim', PALETTE.brim, 0.7),
  monitor: material('monitor', PALETTE.monitor, 0.4, 0.2),
  screen: material('screen', PALETTE.screenBg, 1),
  keyboard: material('keyboard', PALETTE.keyboard, 0.5),
  keycap: material('keycap', PALETTE.keycap, 0.5),
  dark: material('dark', PALETTE.dark, 0.4),
  shoe: material('shoe', PALETTE.shoe, 0.7),
  mug: material('mug', PALETTE.mug, 0.45),
  pot: material('pot', PALETTE.pot, 0.6),
  leaf: material('leaf', PALETTE.leaf, 0.6),
  /** White, because the cat's coat pattern is painted into its vertex colours. */
  catCoat: Object.assign(material('catCoat', '#ffffff', 0.78), { vertexColors: true }),
  catTabby: material('catTabby', PALETTE.catTabby, 0.78),
  catDark: material('catDark', PALETTE.catDark, 0.78),
  catPink: material('catPink', PALETTE.catPink, 0.6),
  catEye: new THREE.MeshBasicMaterial({ name: 'catEye', color: PALETTE.catEye }),
};

interface PartOptions {
  material: THREE.Material | THREE.Material[];
  name?: string;
}

interface RoundedBoxOptions extends PartOptions {
  size: THREE.Vector3Tuple;
  radius: number;
  position: Vec3;
  /** Segments used to round each edge. */
  segments?: number;
}

interface SphereOptions extends PartOptions {
  radius: number;
  position: Vec3;
  /** Non-uniform scale turns the sphere into an ellipsoid. */
  scale?: Vec3;
}

interface CapsuleOptions extends PartOptions {
  from: THREE.Vector3;
  to: THREE.Vector3;
  radius: number;
}

/**
 * Small mesh builders so each scene section reads as a list of parts:
 * `roundedBox(desk, { size: …, position: … })`.
 */
export function mesh(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  { material, name = '' }: PartOptions,
) {
  const object = new THREE.Mesh(geometry, material);
  object.name = name;
  parent.add(object);
  return object;
}

export function roundedBox(
  parent: THREE.Object3D,
  { size, radius, position, segments = 4, ...rest }: RoundedBoxOptions,
) {
  const object = mesh(parent, new RoundedBoxGeometry(...size, segments, radius), rest);
  object.position.set(...position);
  return object;
}

export function sphere(
  parent: THREE.Object3D,
  { radius, position, scale = [1, 1, 1], ...rest }: SphereOptions,
) {
  const object = mesh(parent, new THREE.SphereGeometry(radius, 32, 24), rest);
  object.position.set(...position);
  object.scale.set(...scale);
  return object;
}

export function capsule(
  parent: THREE.Object3D,
  { from, to, radius, ...rest }: CapsuleOptions,
) {
  const object = mesh(parent, capsuleGeometry(radius, from.distanceTo(to)), rest);
  placeBetween(object, from, to);
  return object;
}

export const vec = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
