import * as THREE from 'three';
import { CloseUp } from './close-up';

/** A picture's middle, which way is up in it, and its size at a distance of 1. */
interface Shot {
  url: string;
  target: THREE.Vector3;
  up: THREE.Vector3;
  halfHeight: number;
  aspect: number;
}

/** They were taken in Blender with exactly these numbers. */
const SHOTS = {
  record: {
    url: '/models/record-close.webp',
    target: new THREE.Vector3(-1.545, 0.72, 0.72),
    up: new THREE.Vector3(0, 1, 0),
    halfHeight: 0.04,
    aspect: 1.65,
  },
  drive: {
    url: '/models/tv-close.webp',
    target: new THREE.Vector3(-1.64, 1.296, 0.72),
    up: new THREE.Vector3(-0.317, 0.949, 0),
    halfHeight: 0.07,
    aspect: 12 / 7,
  },
  code: {
    url: '/models/desk-close.webp',
    target: new THREE.Vector3(0.066, 0.978, -0.125),
    up: new THREE.Vector3(-0.29, 0.915, -0.28),
    halfHeight: 0.066,
    aspect: 2,
  },
} satisfies Record<string, Shot>;

/** Something up close, for a camera that stays where the hero's camera stands. */
export class StillView {
  private picture: CloseUp;

  constructor(shot: keyof typeof SHOTS, eye: THREE.Vector3) {
    const { halfHeight, ...options } = SHOTS[shot];
    const fov = 2 * THREE.MathUtils.radToDeg(Math.atan(halfHeight));
    this.picture = new CloseUp({ ...options, eye, fov, hasSoftEdges: true });
  }

  get isReady() {
    return this.picture.isReady;
  }

  load(renderer: THREE.WebGLRenderer) {
    return this.picture.load(renderer);
  }

  /** `share` is 0 where the camera comes from, and 1 up close. */
  approach(camera: THREE.Camera, _drift: THREE.Vector2, share: number) {
    // The picture only fits from exactly where it was taken.
    camera.position.lerp(this.picture.eye, share);
    this.picture.show(THREE.MathUtils.smoothstep(share, 0.3, 0.9));
  }
}
