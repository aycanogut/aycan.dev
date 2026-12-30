// Limits without a hard edge: a body that ran into one would stop with a jerk.

/** The larger of two numbers, easing from one to the other where they're `blend` apart. */
export function smoothMax(a: number, b: number, blend: number) {
  const mix = Math.max(blend - Math.abs(a - b), 0) / blend;
  return Math.max(a, b) + (mix * mix * blend) / 4;
}

/** Lets `value` approach `limit` ever more slowly from `start` on, instead of hitting it. */
export function soften(value: number, start: number, limit: number) {
  if (value <= start) return value;
  const room = limit - start;
  return limit - room * Math.exp((start - value) / room);
}
