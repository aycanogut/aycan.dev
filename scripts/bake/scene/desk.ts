import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { DESK_Y, MONITOR } from '../../../src/scripts/scene/config.ts';
import * as parts from './parts.ts';
import { MATERIALS as M } from './parts.ts';

export function addDesk(scene: THREE.Object3D) {
  addFrame(scene);
  addKeyboard(scene);
  addMonitor(scene);
  addPlant(scene);
  addMug(scene);
}

function addFrame(scene: THREE.Object3D) {
  parts.roundedBox(scene, {
    size: [1.5, 0.05, 0.75],
    radius: 0.022,
    position: [0, DESK_Y - 0.025, 0],
    material: M.deskTop,
  });
  for (const side of [-1, 1]) {
    const x = side * 0.6;
    const legHeight = DESK_Y - 0.1;
    parts.roundedBox(scene, {
      size: [0.08, legHeight, 0.1],
      radius: 0.02,
      position: [x, 0.05 + legHeight / 2, -0.05],
      material: M.metal,
    }); // leg
    parts.roundedBox(scene, {
      size: [0.06, 0.06, 0.62],
      radius: 0.03,
      position: [x, 0.03, -0.05],
      material: M.metal,
    }); // foot
    parts.roundedBox(scene, {
      size: [0.05, 0.04, 0.5],
      radius: 0.015,
      position: [x, DESK_Y - 0.07, -0.05],
      material: M.metal,
    }); // top bracket
  }
  parts.roundedBox(scene, {
    size: [1.15, 0.05, 0.04],
    radius: 0.015,
    position: [0, DESK_Y - 0.08, -0.25],
    material: M.metal,
  }); // crossbar
}

function addKeyboard(scene: THREE.Object3D) {
  parts.roundedBox(scene, {
    name: 'mousepad',
    size: [0.95, 0.008, 0.34],
    radius: 0.004,
    position: [0.05, DESK_Y + 0.004, 0.1],
    material: M.accent,
  });
  parts.roundedBox(scene, {
    name: 'keyboard',
    size: [0.46, 0.025, 0.15],
    radius: 0.008,
    position: [0, DESK_Y + 0.02, 0.11],
    material: M.keyboard,
  });

  // 4 rows × 15 keys, merged into one mesh. They're tiny, so one rounding segment is enough.
  const KEY_PITCH_X = 0.028;
  const KEY_PITCH_Z = 0.029;
  const keys: THREE.BufferGeometry[] = [];
  for (let row = 0; row < 4; row++) {
    for (let column = 0; column < 15; column++) {
      const key = new RoundedBoxGeometry(0.024, 0.012, 0.024, 1, 0.005);
      keys.push(
        key.translate(
          -0.196 + column * KEY_PITCH_X,
          DESK_Y + 0.036,
          0.068 + row * KEY_PITCH_Z,
        ),
      );
    }
  }
  parts.mesh(scene, mergeGeometries(keys), { name: 'keycaps', material: M.keycap });

  parts.sphere(scene, {
    name: 'mouse',
    radius: 0.035,
    position: [0.36, DESK_Y + 0.016, 0.12],
    scale: [0.85, 0.45, 1.25],
    material: M.keyboard,
  });
}

function addMonitor(scene: THREE.Object3D) {
  const monitor = new THREE.Group();
  monitor.name = 'monitor';
  monitor.position.set(0, 0, -0.2);
  monitor.rotation.y = 0.55; // turned towards the camera so the code is readable
  scene.add(monitor);

  parts.roundedBox(monitor, {
    size: [MONITOR.w, MONITOR.h, 0.035],
    radius: 0.012,
    position: [0, MONITOR.y, 0],
    material: M.monitor,
  });
  parts.roundedBox(monitor, {
    size: [0.06, 0.24, 0.03],
    radius: 0.01,
    position: [0, DESK_Y + 0.12, -0.04],
    material: M.monitor,
  }); // stand
  parts.roundedBox(monitor, {
    size: [0.26, 0.015, 0.16],
    radius: 0.006,
    position: [0, DESK_Y + 0.008, -0.02],
    material: M.monitor,
  }); // base

  // The runtime draws the typed code onto this plane.
  const BEZEL = 0.03;
  const screen = parts.mesh(
    monitor,
    new THREE.PlaneGeometry(MONITOR.w - BEZEL, MONITOR.h - BEZEL),
    {
      name: 'screen',
      material: M.screen,
    },
  );
  screen.position.set(0, MONITOR.y, 0.0185);
  screen.userData.textured = true;
}

/** Lathe profiles are [radius, height] pairs, spun around the Y axis. */
const lathe = (profile: [number, number][]) =>
  new THREE.LatheGeometry(
    profile.map(([radius, height]) => new THREE.Vector2(radius, height)),
    32,
  );

function addPlant(scene: THREE.Object3D) {
  const pot = parts.mesh(
    scene,
    lathe([
      [0, 0],
      [0.07, 0],
      [0.085, 0.11],
      [0.09, 0.115],
      [0.085, 0.12],
      [0, 0.12],
    ]),
    { name: 'pot', material: M.pot },
  );
  pot.position.set(0.58, DESK_Y, -0.24);

  const LEAVES = 7;
  for (let i = 0; i < LEAVES; i++) {
    const angle = (i / LEAVES) * Math.PI * 2;
    const leaf = parts.sphere(pot, {
      radius: 0.1,
      position: [Math.cos(angle) * 0.04, 0.2, Math.sin(angle) * 0.04],
      scale: [0.28, 1, 0.12],
      material: M.leaf,
    });
    const lean = i % 2 ? 0.6 : 0.35;
    leaf.rotation.set(0, -angle, 0);
    leaf.rotateZ(-lean);
  }
}

function addMug(scene: THREE.Object3D) {
  const mug = new THREE.Group();
  mug.name = 'mug';
  mug.position.set(-0.38, DESK_Y, 0.1);
  scene.add(mug);

  parts.mesh(
    mug,
    lathe([
      [0, 0],
      [0.04, 0],
      [0.042, 0.09],
      [0.036, 0.09],
      [0.034, 0.008],
      [0, 0.008],
    ]),
    { material: M.mug },
  );
  const handle = parts.mesh(mug, new THREE.TorusGeometry(0.025, 0.007, 12, 24, Math.PI), {
    material: M.mug,
  });
  handle.position.set(0.042, 0.045, 0);
  handle.rotation.z = -Math.PI / 2;
}
