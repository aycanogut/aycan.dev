import * as THREE from 'three';
import * as parts from './parts.ts';
import { MATERIALS as M, vec } from './parts.ts';

/** An office chair centred on `seat`'s origin; the figure sits on it, facing -z. */
export function addChair(seat: THREE.Object3D) {
  parts.roundedBox(seat, {
    name: 'chairSeat',
    size: [0.52, 0.09, 0.5],
    radius: 0.04,
    position: [0, 0.47, 0],
    material: M.chair,
  });

  const backrest = new THREE.Group();
  backrest.position.set(0, 0.5, 0.24);
  backrest.rotation.x = 0.14; // reclined slightly
  seat.add(backrest);
  parts.roundedBox(backrest, {
    size: [0.5, 0.7, 0.09],
    radius: 0.045,
    position: [0, 0.38, 0],
    material: M.chair,
  });
  parts.roundedBox(backrest, {
    size: [0.26, 0.5, 0.03],
    radius: 0.015,
    position: [0, 0.36, -0.05],
    material: M.chairPanel,
  });
  parts.roundedBox(backrest, {
    size: [0.28, 0.1, 0.09],
    radius: 0.045,
    position: [0, 0.66, -0.07],
    material: M.accent,
  }); // headrest pad
  parts.roundedBox(backrest, {
    size: [0.34, 0.1, 0.08],
    radius: 0.04,
    position: [0, 0.12, -0.06],
    material: M.accent,
  }); // lumbar pad

  for (const side of [-1, 1]) {
    const x = side * 0.27;
    parts.roundedBox(seat, {
      size: [0.04, 0.16, 0.04],
      radius: 0.015,
      position: [x, 0.56, 0.05],
      material: M.metal,
    }); // armrest post
    parts.roundedBox(seat, {
      size: [0.06, 0.03, 0.26],
      radius: 0.015,
      position: [x, 0.65, 0],
      material: M.chair,
    }); // armrest
  }

  const column = parts.mesh(seat, new THREE.CylinderGeometry(0.025, 0.025, 0.32, 16, 6), {
    material: M.metal,
  });
  column.position.set(0, 0.27, 0);

  // Five-star base with a castor at the end of each leg.
  const LEGS = 5;
  for (let i = 0; i < LEGS; i++) {
    const angle = (i / LEGS) * Math.PI * 2 + 0.3;
    const end = vec(Math.cos(angle) * 0.3, 0.07, Math.sin(angle) * 0.3);
    parts.capsule(seat, {
      from: vec(0, 0.1, 0),
      to: end,
      radius: 0.018,
      material: M.metal,
    });
    const castor = parts.sphere(seat, {
      radius: 0.032,
      position: [end.x, 0.032, end.z],
      scale: [1, 1, 0.7],
      material: M.keyboard,
    });
    castor.rotation.y = -angle;
  }
}
