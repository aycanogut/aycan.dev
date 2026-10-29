import * as THREE from 'three';
import { PALETTE } from './config';

const WIDTH = 2048;
const HEIGHT = 512;
/** Width of the white front panel, as a fraction of the way around the crown. */
const FRONT_PANEL = 0.35;
const MESH_HOLE_SPACING = 12.8;
const MESH_HOLE_RADIUS = 4;

/**
 * The trucker-hat crown texture. The crown's UVs wrap around it with u = 0.5 at the
 * front (see scripts/bake/cap.ts), so the white foam panel is painted in the middle and
 * the breathable mesh — dark fabric with a grid of holes — everywhere else.
 */
export function createHatTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext('2d')!;

  context.fillStyle = PALETTE.hatMesh;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.fillStyle = PALETTE.hatHole;
  const rows = Math.ceil(HEIGHT / MESH_HOLE_SPACING);
  const columns = Math.ceil(WIDTH / MESH_HOLE_SPACING);
  for (let row = 0; row < rows; row++) {
    // Every other row is shifted by half a hole, like woven mesh.
    const shift = (row % 2) * (MESH_HOLE_SPACING / 2);
    for (let column = 0; column < columns; column++) {
      context.beginPath();
      context.arc(
        MESH_HOLE_SPACING / 2 + column * MESH_HOLE_SPACING + shift,
        MESH_HOLE_SPACING / 2 + row * MESH_HOLE_SPACING,
        MESH_HOLE_RADIUS,
        0,
        Math.PI * 2,
      );
      context.fill();
    }
  }

  const panelLeft = WIDTH * (0.5 - FRONT_PANEL / 2);
  const panelWidth = WIDTH * FRONT_PANEL;
  context.fillStyle = PALETTE.hatFront;
  context.fillRect(panelLeft, 0, panelWidth, HEIGHT);
  context.fillStyle = PALETTE.hatSeam; // centre seam
  context.fillRect(WIDTH / 2 - 2, 0, 4, HEIGHT);
  context.fillStyle = PALETTE.hatPiping; // piping along both panel edges
  context.fillRect(panelLeft - 5, 0, 7, HEIGHT);
  context.fillRect(panelLeft + panelWidth - 2, 0, 7, HEIGHT);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.wrapS = THREE.RepeatWrapping; // UVs past 1 at the back seam wrap around
  return texture;
}
