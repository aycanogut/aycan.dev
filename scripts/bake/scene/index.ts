import * as THREE from 'three';
import { addCat } from './cat.ts';
import { addChair } from './chair.ts';
import { addDesk } from './desk.ts';
import { addFigure } from './figure.ts';

/**
 * Builds the whole desk scene. Units are metres, y is up, the desk is centred on the
 * origin and the figure sits at +z facing the monitor at -z; the camera looks in from +x.
 *
 * Objects the runtime animates are named: `seat` (chair + figure, swivels), `head`, `mug`,
 * `cat`, `tail0…11`, `screen`.
 */
export async function buildScene(capFile: string) {
  const scene = new THREE.Scene();
  addDesk(scene);

  const seat = new THREE.Group();
  seat.name = 'seat';
  seat.position.set(0, 0, 0.8);
  scene.add(seat);
  addChair(seat);
  await addFigure(seat, capFile);

  addCat(scene);
  scene.updateMatrixWorld(true);
  return scene;
}
