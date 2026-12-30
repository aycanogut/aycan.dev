import * as THREE from 'three';
import { createBakedMaterial } from './baked';
import { CloseUp } from './close-up';

/** Where the picture was taken from, in Blender: from above the drummer's head. */
const EYE = new THREE.Vector3(1.5, 2, 2.45);
const TARGET = new THREE.Vector3(1.5, 0.6, 0);
/** The ends of the room's walls and floor. */
const ROOM = {
  left: -1.75,
  right: 2.69,
  back: -0.556,
  front: 3,
  bottom: -0.022,
  top: 3.2,
};

/**
 * The drums from the drummer's side. The room's own colours only have what can be seen from
 * the hero's camera, so from here everything has to come from the picture.
 */
export class DrumView {
  private backdrop = new THREE.Group();
  private picture = new CloseUp({
    url: '/models/drums-front.webp',
    eye: EYE,
    target: TARGET,
    fov: 36,
    aspect: 16 / 10,
  });

  constructor(scene: THREE.Scene) {
    this.addBackdrop();
    this.backdrop.visible = false;
    scene.add(this.backdrop);
  }

  get isReady() {
    return this.picture.isReady;
  }

  load(renderer: THREE.WebGLRenderer) {
    return this.picture.load(renderer);
  }

  /** Takes the camera there: `share` is 0 where it comes from, and 1 behind the drums. */
  approach(camera: THREE.Camera, drift: THREE.Vector2, share: number) {
    const eye = EYE.clone().add(new THREE.Vector3(drift.x * 0.05, drift.y * 0.03, 0));
    camera.position.lerp(eye, share);
    this.picture.show(THREE.MathUtils.smoothstep(share, 0.75, 1));
    this.backdrop.visible = share > 0;
  }

  leave() {
    this.backdrop.visible = false;
  }

  /** The room has holes where the hero's camera can't look. These close them from behind. */
  private addBackdrop() {
    const { left, right, back, front, bottom, top } = ROOM;
    const material = createBakedMaterial({ map: null, closeUps: 'only' });
    const add = (
      width: number,
      height: number,
      turn: THREE.Euler,
      place: THREE.Vector3,
    ) => {
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
      plane.rotation.copy(turn);
      plane.position.copy(place);
      this.backdrop.add(plane);
    };
    const [middleX, middleY, middleZ] = [
      (left + right) / 2,
      (bottom + top) / 2,
      (back + front) / 2,
    ];
    add(
      right - left,
      top - bottom,
      new THREE.Euler(),
      new THREE.Vector3(middleX, middleY, back),
    );
    add(
      right - left,
      front - back,
      new THREE.Euler(-Math.PI / 2, 0, 0),
      new THREE.Vector3(middleX, bottom, middleZ),
    );
    add(
      front - back,
      top - bottom,
      new THREE.Euler(0, -Math.PI / 2, 0),
      new THREE.Vector3(right, middleY, middleZ),
    );
  }
}
