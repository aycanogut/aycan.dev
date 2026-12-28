import { clamp, GAME_HEIGHT, GAME_WIDTH, GROUND, HORIZON, repeatable } from './numbers';
import { sprite } from './pictures';

/** The colours of a time of day. */
interface Time {
  sky: string[];
  sea: string[];
  /** What shines, from top to bottom; the moon isn't cut into stripes like the sun. */
  light: { colors: string[]; radius: number; y: number; isMoon?: boolean };
  /** Its reflection, near and far. */
  glitter: string[];
  stars: number;
  town: string;
  /** The share of windows with their lights on. */
  windows: number;
  /** Grass and road, each far away and close. */
  grass: [string, string];
  grassDark: [string, string];
  road: [string, string];
  /** How much the headlights show, 0…1. */
  darkness: number;
}

const SUNSET: Time = {
  sky: ['#150f3d', '#3a1a6e', '#8a2a94', '#ea4c8f', '#ff8f6b', '#ffcf7a'],
  sea: ['#b23c93', '#4a2a86', '#1f1b5a', '#141445'],
  light: { colors: ['#fff2a8', '#ffb35c', '#ff5c8a'], radius: 30, y: 72 },
  glitter: ['#ffd08a', '#ff6f91', '#9a3f9a'],
  stars: 70,
  town: '#2a1659',
  windows: 0.5,
  grass: ['#2f8f73', '#154654'],
  grassDark: ['#2b7a6b', '#123a4a'],
  road: ['#4b3672', '#241d44'],
  darkness: 0,
};
const NIGHT: Time = {
  sky: ['#05051c', '#0b0b34', '#161650', '#2a2470', '#4a3590'],
  sea: ['#3a2f86', '#1c1a5a', '#0d0d3a', '#07072a'],
  light: { colors: ['#fffbe8', '#dfe4ff', '#b9c2f5'], radius: 15, y: 34, isMoon: true },
  glitter: ['#dfe4ff', '#8f96e0', '#4a4aa0'],
  stars: 190,
  town: '#0e0a30',
  windows: 0.85,
  grass: ['#1b4f5c', '#0b2236'],
  grassDark: ['#184552', '#091c2e'],
  road: ['#2c2559', '#120f2c'],
  darkness: 1,
};
const DAWN: Time = {
  sky: ['#3b4fa8', '#6f74c8', '#b98fd0', '#f7a8b4', '#ffd0a0', '#fff0c4'],
  sea: ['#f0a9b8', '#8f86cc', '#4a63a8', '#2f4a88'],
  light: { colors: ['#fffbe0', '#fff0a8', '#ffc88a'], radius: 24, y: 82 },
  glitter: ['#fff4d0', '#ffd0b0', '#c0a0d8'],
  stars: 0,
  town: '#5a4a92',
  windows: 0.12,
  grass: ['#5fbf86', '#2a7a6a'],
  grassDark: ['#54ae7e', '#256c62'],
  road: ['#74629a', '#413a68'],
  darkness: 0,
};
const DAY = [SUNSET, NIGHT, DAWN];
/** The part of a time of day after which the next one starts to show. */
const TURNS_AT = 0.72;

const parse = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
const between = (from: number[], to: number[], share: number) =>
  from.map((value, index) => value + (to[index] - value) * share);
const css = (color: number[]) => `rgb(${color.map(Math.round)})`;
function gradient(stops: string[], share: number) {
  const place = clamp(share, 0, 0.999) * (stops.length - 1);
  const index = Math.floor(place);
  return css(between(parse(stops[index]), parse(stops[index + 1]), place - index));
}

/** Sky, sun, hotels and sea; wider than the picture, so it can move in the bends. */
function drawBackdrop(time: Time) {
  const random = repeatable(4242);
  const width = GAME_WIDTH + 80;
  const { canvas, context, rect } = sprite(width, GAME_HEIGHT);
  for (let y = 0; y < HORIZON; y++)
    rect(0, y, width, y, gradient(time.sky, Math.round((y / HORIZON) * 22) / 22));
  for (let i = 0; i < 200; i++) {
    const [x, y] = [
      Math.floor(random(0, width)),
      Math.floor(random(0, i < 70 ? 38 : 74)),
    ];
    if (i < time.stars) rect(x, y, x, y, i % 9 ? '#ffe2f0' : '#a8f0ff');
  }
  const { colors, radius, isMoon } = time.light;
  const sun = { x: 246, y: time.light.y };
  for (let y = sun.y - radius; y < Math.min(HORIZON, sun.y + radius); y++) {
    const half = Math.sqrt(radius ** 2 - (y - sun.y) ** 2);
    const below = y - (sun.y - 6);
    if (!isMoon && below > 0 && below % 6 < 1 + Math.floor(below / 8)) continue;
    rect(
      Math.round(sun.x - half),
      y,
      Math.round(sun.x + half),
      y,
      gradient(colors, (y - sun.y + radius) / (radius * 2)),
    );
  }
  if (isMoon)
    for (const [x, y, size] of [
      [-6, -4, 4],
      [4, 3, 5],
      [-3, 7, 2],
    ])
      rect(sun.x + x, sun.y + y, sun.x + x + size, sun.y + y + size - 1, '#c3cbf2');

  for (let x = 0; x < 164;) {
    const block = Math.floor(random(9, 18));
    const top = Math.round(HORIZON - random(10, 40) * (1 - x / 230));
    rect(x, top, x + block, HORIZON, time.town);
    rect(
      x,
      top,
      x + block,
      top,
      ['#ff4fa3', '#45e0ff', '#ffb347'][Math.floor(random(0, 3))],
    );
    for (let column = x + 2; column < x + block - 1; column += 3)
      for (let row = top + 3; row < HORIZON - 1; row += 4) {
        const [chance, color] = [random(0, 1), Math.floor(random(0, 3))];
        if (chance < time.windows)
          rect(column, row, column, row, ['#ffd98a', '#ff9ad0', '#7fe9ff'][color]);
      }
    x += block + Math.floor(random(1, 3));
  }
  for (let y = HORIZON; y < GAME_HEIGHT; y++) {
    const depth = (y - HORIZON) / GROUND;
    rect(0, y, width, y, gradient(time.sea, depth));
    if (y % 2) continue;
    for (let i = 0; i < 4; i++) {
      context.fillStyle = gradient(time.glitter, depth);
      context.fillRect(
        Math.round(sun.x + 40 * depth + random(-28, 20)),
        y,
        Math.round(random(4, 12)),
        1,
      );
    }
  }
  return canvas;
}

export interface GroundLine {
  grassLight: string;
  grassDark: string;
  road: string;
}

/** The day goes by while driving: sunset, night, dawn, and round again. */
export class Skies {
  /** The colours of the ground, from the horizon down. */
  ground: GroundLine[] = [];
  darkness = 0;
  private backdrops = DAY.map(drawBackdrop);
  private now = 0;
  private next = 0;
  private share = 0;

  constructor() {
    this.mixGround();
  }

  /** `day` counts the times of day that have gone by, with fractions. */
  update(day: number) {
    const now = Math.floor(day) % DAY.length;
    const into = clamp(((day % 1) - TURNS_AT) / (1 - TURNS_AT), 0, 1);
    const share = Math.round(into * 32) / 32;
    if (now === this.now && share === this.share) return;
    this.now = now;
    this.next = (now + 1) % DAY.length;
    this.share = share;
    this.mixGround();
  }

  draw(context: CanvasRenderingContext2D, x: number) {
    context.drawImage(this.backdrops[this.now], x, 0);
    if (!this.share) return;
    context.globalAlpha = this.share;
    context.drawImage(this.backdrops[this.next], x, 0);
    context.globalAlpha = 1;
  }

  private mixGround() {
    const [now, next] = [DAY[this.now], DAY[this.next]];
    this.darkness = now.darkness + (next.darkness - now.darkness) * this.share;
    const colors = (key: 'grass' | 'grassDark' | 'road') =>
      [0, 1].map((end) =>
        between(parse(now[key][end]), parse(next[key][end]), this.share),
      );
    const [grass, grassDark, road] = [
      colors('grass'),
      colors('grassDark'),
      colors('road'),
    ];
    this.ground = Array.from({ length: GROUND }, (_, line) => {
      const depth = line / GROUND;
      return {
        grassLight: css(between(grass[0], grass[1], depth * 0.8)),
        grassDark: css(between(grassDark[0], grassDark[1], depth * 0.8)),
        road: css(between(road[0], road[1], depth)),
      };
    });
  }
}
