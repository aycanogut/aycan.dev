import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

const PROBE_URL = '/models/room-light.hdr';

/** The lamps close to the figure, which the panorama leaves out: where from, and how bright. */
const LAMPS = [
  { from: [1.52, 1.35, 1.65], color: '#fff0e0', brightness: 0.9 },
  { from: [0, 0.05, -0.75], color: '#a9b8ff', brightness: 1.1 },
  { from: [-1.0, 0.85, 0.88], color: '#ffb4cc', brightness: 0.35 },
] as const;

export interface RoomLight {
  /** A panorama of the room as seen from the figure's place, in linear light. */
  panorama: THREE.DataTexture;
  /** How much light arrives at a surface facing any direction (spherical harmonics). */
  irradiance: THREE.Vector3[];
}

/** Loads the light that the room was baked with, for what moves in it. */
export async function loadRoomLight(): Promise<RoomLight> {
  const panorama = await new HDRLoader()
    .setDataType(THREE.FloatType)
    .loadAsync(PROBE_URL);
  panorama.mapping = THREE.EquirectangularReflectionMapping;
  return { panorama, irradiance: measureLight(panorama) };
}

/** Sums up the light from all directions of the panorama, and from the lamps. */
function measureLight({ image }: THREE.DataTexture) {
  const { width, height } = image;
  const data = image.data as Float32Array;
  const sum = new THREE.SphericalHarmonics3();
  const basis: number[] = Array(9).fill(0);
  const direction = new THREE.Vector3();

  const add = (red: number, green: number, blue: number, solidAngle: number) => {
    THREE.SphericalHarmonics3.getBasisAt(direction, basis);
    sum.coefficients.forEach((coefficient, i) => {
      const share = basis[i] * solidAngle;
      coefficient.x += red * share;
      coefficient.y += green * share;
      coefficient.z += blue * share;
    });
  };

  for (let row = 0; row < height; row++) {
    const latitude = (0.5 - (row + 0.5) / height) * Math.PI;
    const pixelArea = ((2 * Math.PI) / width) * (Math.PI / height) * Math.cos(latitude);
    for (let column = 0; column < width; column++) {
      const longitude = ((column + 0.5) / width - 0.5) * 2 * Math.PI;
      direction.set(
        Math.cos(longitude) * Math.cos(latitude),
        Math.sin(latitude),
        Math.sin(longitude) * Math.cos(latitude),
      );
      const pixel = (row * width + column) * 4;
      add(data[pixel], data[pixel + 1], data[pixel + 2], pixelArea);
    }
  }

  for (const { from, color, brightness } of LAMPS) {
    const { r, g, b } = new THREE.Color(color);
    direction.fromArray(from).normalize();
    add(r, g, b, brightness);
  }
  return sum.coefficients;
}
