import { DESK_MAT, KEYBOARD, MOUSE } from '../config';

/** A paw's size: how far it reaches around its middle (metres). */
const PAW_RADIUS = 0.016;
/** A paw comes up to something's height within this distance before touching it. */
const RAMP = 0.015;

/** What lies flat on the desk where the cat walks, from above. */
const THINGS = [
  {
    left: KEYBOARD.right - KEYBOARD.width,
    right: KEYBOARD.right,
    back: KEYBOARD.front - KEYBOARD.depth,
    front: KEYBOARD.front,
    height: KEYBOARD.height,
  },
  DESK_MAT,
  MOUSE,
];

const { max, hypot } = Math;
const smooth = (t: number) => t * t * (3 - 2 * t);

/** The nearest place to (x, z) for a paw that isn't on the mouse, which would roll away. */
export function besideMouse(x: number, z: number) {
  const left = MOUSE.left - PAW_RADIUS - RAMP;
  const right = MOUSE.right + PAW_RADIUS + RAMP;
  const back = MOUSE.back - PAW_RADIUS - RAMP;
  const front = MOUSE.front + PAW_RADIUS + RAMP;
  if (x <= left || x >= right || z <= back || z >= front) return { x, z };
  const nearest = Math.min(x - left, right - x, z - back, front - z);
  if (nearest === x - left) return { x: left, z };
  if (nearest === right - x) return { x: right, z };
  return { x, z: nearest === z - back ? back : front };
}

/** How far above the desk top a paw (or the tail) at (x, z) has to be to lie on what's there. */
export function surfaceBelow(x: number, z: number) {
  let highest = 0;
  for (const { left, right, back, front, height } of THINGS) {
    const distance = hypot(max(left - x, x - right, 0), max(back - z, z - front, 0));
    const near = 1 - (distance - PAW_RADIUS) / RAMP;
    highest = max(highest, height * smooth(Math.min(1, max(0, near))));
  }
  return highest;
}
