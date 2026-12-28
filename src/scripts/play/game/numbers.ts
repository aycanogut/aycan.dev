export const random = (min: number, max: number) => min + Math.random() * (max - min);
export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** Random numbers that are the same every time, so that all skies are over the same town. */
export function repeatable(seed: number) {
  let state = seed;
  return (min: number, max: number) => {
    state = (state * 16807) % 2147483647;
    return min + (state / 2147483647) * (max - min);
  };
}

/** The game's own pixels, enlarged by whatever shows it. */
export const GAME_WIDTH = 320;
export const GAME_HEIGHT = 180;
export const HORIZON = 92;
export const GROUND = GAME_HEIGHT - HORIZON;
