// Shared by the runtime scene and `scripts/bake` — keep this module free of imports.

export const PALETTE = {
  key: '#f4f1ea',
  rim: '#d9dbe2',
  glow: '#7f93ff',
  deskTop: '#3b3a37',
  metal: '#5c5a55',
  chair: '#262523',
  chairPanel: '#3d3c38',
  accent: '#55534e',
  hoodie: '#8c8980',
  cuff: '#6f6c65',
  pants: '#33322f',
  skin: '#d9d6cd',
  hair: '#2b2a27',
  hatFront: '#eceae3',
  hatSeam: '#c7c5bc',
  hatMesh: '#3a3936',
  hatHole: '#1a1918',
  hatPiping: '#222120',
  brim: '#2b2a27',
  monitor: '#111111',
  keyboard: '#22211f',
  keycap: '#b5b3aa',
  dark: '#111111',
  shoe: '#c7c5bc',
  mug: '#eceae3',
  pot: '#5c5a55',
  leaf: '#8c8980',
  catWhite: '#f3f0ea',
  catTabby: '#8a7e6e',
  catDark: '#2e2924',
  catPink: '#e9a3a9',
  catEye: '#c9a03c',
  screenBg: '#070a18',
  screenNumber: '#3a4170',
  // Muted syntax colours, so the screen doesn't compete with the cat for attention.
  screenString: '#a9d4b2',
  screenKeyword: '#d9a6c4',
  screenText: '#dfe4ff',
  screenCursor: '#eceae3',
} as const;

/** Direction the key light shines from (towards the light), shared so baked shadows match. */
export const KEY_LIGHT = [2.5, 4.5, 2.0] as const;

/**
 * Height of the desk top. Kept low for the figure's stylised short torso: at a real desk
 * height its shoulders sit so close to the desk that the forearms pass through the edge.
 */
export const DESK_Y = 0.68;

/** Monitor panel in monitor-local space; the runtime screen texture is sized from it. */
export const MONITOR = { y: DESK_Y + 0.33, w: 0.72, h: 0.42 } as const;
