/** The colours on the monitor. */
export const PALETTE = {
  screenBg: '#070a18',
  screenNumber: '#3a4170',
  // Muted syntax colours, so the screen doesn't compete with the cat for attention.
  screenString: '#a9d4b2',
  screenKeyword: '#d9a6c4',
  screenText: '#dfe4ff',
  screenCursor: '#eceae3',
  screenClose: '#b0525c',
} as const;

/**
 * Height of the desk top. Kept low for the figure's stylised short torso: at a real desk
 * height its shoulders sit so close to the desk that the forearms pass through the edge.
 */
export const DESK_Y = 0.68;
/** Where the desk ends towards the figure (z); it's centred on the origin. */
export const DESK_EDGE = 0.375;
/** The keyboard, in front of the figure: its size, and its front (z) and right (x) edges. */
export const KEYBOARD = {
  width: 0.46,
  depth: 0.178,
  height: 0.041,
  front: 0.213,
  right: 0.21,
} as const;
/** The mat below the keyboard and the mouse: its edges and how thick it is. */
export const DESK_MAT = {
  left: -0.335,
  right: 0.335,
  back: -0.064,
  front: 0.24,
  height: 0.006,
} as const;
/** The mouse where it's left when no hand is on it. */
export const MOUSE = {
  left: 0.208,
  right: 0.271,
  back: -0.066,
  front: 0.032,
  height: 0.044,
} as const;
/** The mug: from its middle to the outside of the rim, and how tall it is. */
export const MUG = { radius: 0.042, height: 0.09 } as const;
/** The chair's armrests: how far out to the sides, their top, and their front end (z). */
export const ARMREST = { x: 0.27, y: 0.665, front: 0.59 } as const;

/**
 * Where the cat sits when it's not up to something: the desk's right corner, looking
 * past the camera. `heading` is its turn around the vertical axis.
 */
export const CAT_HOME = {
  position: [0.52, DESK_Y, 0.02],
  heading: 5,
} as const;

/**
 * Extra bones at the figure's shoulders and elbows, each turning only a `share` of the way
 * along with its `limb`. Sleeves follow them, so they bend in a curve instead of creasing.
 */
export const BENDS = [
  { bend: 'shoulderBendA', limb: 'upperArm', share: 1 / 3 },
  { bend: 'shoulderBendB', limb: 'upperArm', share: 2 / 3 },
  { bend: 'elbowBend', limb: 'forearm', share: 1 / 2 },
] as const;

/** Monitor panel in monitor-local space; the runtime screen texture is sized from it. */
export const MONITOR = { y: DESK_Y + 0.33, w: 0.72, h: 0.42 } as const;
/** The screen from above: its left and right ends. It stands at an angle on the desk. */
export const SCREEN_LEFT = { x: -0.286, z: -0.007 } as const;
export const SCREEN_RIGHT = { x: 0.302, z: -0.368 } as const;
