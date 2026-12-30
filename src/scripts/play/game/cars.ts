import { sprite } from './pictures';

type Point = [x: number, y: number, z: number];

/** All pictures are this wide, so that a turned one fits, with the car's middle in theirs. */
export const CAR_PICTURE_WIDTH = 122;
/** From the bottom of the tyres to the bottom of the picture. */
export const BELOW_TYRES = 8;
/** How many turned pictures there are to each side, and how much further each one is turned. */
export const TURN_STEPS = 3;
const STEP_ANGLE = (9.5 * Math.PI) / 180;

/** How far above the origin, a little above the bumper, the eye is, and how far behind the car. */
const EYE_HEIGHT = 60;
const EYE_DISTANCE = 420;
const TYRES = 12;
/** The point that a car turns around, from its back. */
const PIVOT = 36;
const LENGTH = 112;

/**
 * Paper to build a car on in three dimensions: `x` to the right, `y` down and `z` forward from
 * the middle of its back. Everything is turned around the car's middle, then drawn in
 * perspective, in whole pixels. With no turn, whatever has `z` 0 stays exactly where it is.
 */
function carPaper(above: number, angle: number) {
  const { canvas, context } = sprite(CAR_PICTURE_WIDTH, above + TYRES + BELOW_TYRES);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const project = ([x, y, z]: Point) => {
    const across = x * cos + (z - PIVOT) * sin;
    const away = PIVOT + (z - PIVOT) * cos - x * sin;
    const size = 1 / (1 + away / EYE_DISTANCE);
    return [
      CAR_PICTURE_WIDTH / 2 + across * size,
      above - EYE_HEIGHT + (y + EYE_HEIGHT) * size,
    ];
  };

  /** Fills a convex shape line by line, as the browser would blur its edges. */
  const shape = (points: Point[], color: string) => {
    const corners = points.map(project);
    const heights = corners.map(([, y]) => y);
    context.fillStyle = color;
    for (
      let line = Math.floor(Math.min(...heights));
      line < Math.max(...heights);
      line++
    ) {
      const crossings = corners.flatMap(([x, y], index) => {
        const [nextX, nextY] = corners[(index + 1) % corners.length];
        const isCrossed = y <= line + 0.5 !== nextY <= line + 0.5;
        return isCrossed ? [x + ((line + 0.5 - y) / (nextY - y)) * (nextX - x)] : [];
      });
      if (!crossings.length) continue;
      const left = Math.round(Math.min(...crossings));
      context.fillRect(left, line, Math.round(Math.max(...crossings)) - left, 1);
    }
  };
  /** A rectangle that faces back. */
  const back = (
    left: number,
    top: number,
    right: number,
    bottom: number,
    color: string,
    z = 0,
  ) =>
    shape(
      [
        [left, top, z],
        [right, top, z],
        [right, bottom, z],
        [left, bottom, z],
      ],
      color,
    );
  /** A square too small to be turned: it would fall apart. */
  const dot = (x: number, y: number, size: number, color: string) => {
    const [left, top] = project([x, y, 0]);
    context.fillStyle = color;
    context.fillRect(Math.round(left), Math.round(top), size, size);
  };
  /** A rectangle on the right side of the car, `x` from its middle. */
  const flank = (
    x: number,
    from: number,
    top: number,
    to: number,
    bottom: number,
    color: string,
  ) =>
    shape(
      [
        [x, top, from],
        [x, top, to],
        [x, bottom, to],
        [x, bottom, from],
      ],
      color,
    );
  const round = (x: number, y: number, z: number, radius: number, color: string) =>
    shape(
      Array.from({ length: 16 }, (_, index): Point => {
        const around = (index / 16) * Math.PI * 2;
        return [x, y + Math.sin(around) * radius, z + Math.cos(around) * radius];
      }),
      color,
    );
  /** The treads of the back tyres, which the body then covers but for their lower edge. */
  const treads = () => {
    for (const left of [-33, 22]) back(left, 2, left + 12, TYRES + 1, '#0c0a18', 6);
  };
  const wheel = (z: number) => {
    round(35, 3.5, z, 9.5, '#0c0a18');
    round(35, 3.5, z, 6, '#8a7aa8');
    round(35, 3.5, z, 3, '#f6e6f0');
  };
  /** The dark patch under the car: round at the back, and as long as the flank that can be seen. */
  const shadow = (halfWidth: number) => {
    const ground: Point[] = Array.from({ length: 24 }, (_, index) => {
      const around = (index / 24) * Math.PI * 2;
      return [Math.cos(around) * halfWidth, TYRES - 1 + Math.sin(around) * 5, 0];
    });
    shape(ground, '#130e2c');
    if (angle)
      shape(
        [
          [-halfWidth + 4, 12, 0],
          [halfWidth, 13, 0],
          [halfWidth, 13, LENGTH],
          [-halfWidth + 4, 12, LENGTH],
        ],
        '#130e2c',
      );
  };
  return { canvas, shape, back, dot, flank, treads, wheel, shadow };
}

/** The convertible from behind, turned to the right by an angle; only its paint differs. */
export function drawCar(
  angle: number,
  body: string,
  shade: string,
  shine: string,
  isBraking = false,
) {
  const { canvas, shape, back, dot, flank, treads, wheel, shadow } = carPaper(30, angle);
  shadow(40);
  treads();
  // The bonnet falls away towards the front: from right behind, the windscreen hides it.
  if (angle) {
    shape(
      [
        [-32, -13, 40],
        [33, -13, 40],
        [31, -5, LENGTH],
        [-31, -5, LENGTH],
      ],
      body,
    );
    shape(
      [
        [-20, -12, 46],
        [20, -12, 46],
        [18, -6, LENGTH - 8],
        [-18, -6, LENGTH - 8],
      ],
      shade,
    );
  }
  shape(
    [
      [-28, -13, 42],
      [28, -13, 42],
      [23, -26, 34],
      [-23, -26, 34],
    ],
    '#5b4a8f',
  );
  shape(
    [
      [-24, -13, 42],
      [24, -13, 42],
      [20, -24, 35],
      [-20, -24, 35],
    ],
    '#c86aa8',
  );
  shape(
    [
      [-23, -26, 34],
      [23, -26, 34],
      [23, -25, 34],
      [-23, -25, 34],
    ],
    '#ffe0d0',
  );
  shape(
    [
      [-32, -14, 0],
      [33, -14, 0],
      [33, -13, 42],
      [-32, -13, 42],
    ],
    shade,
  );
  shape(
    [
      [-27, -14, 9],
      [28, -14, 9],
      [27, -13, 40],
      [-26, -13, 40],
    ],
    '#1b1040',
  );
  for (const seat of [-13, 13]) {
    back(seat - 7, -20, seat + 8, -11, '#3a1838', 14);
    back(seat - 5, -23, seat + 6, -18, '#4d2148', 14);
  }
  if (angle) {
    shape(
      [
        [33, -14, 0],
        [33, -13, 42],
        [32, -5, LENGTH],
        [35, 1, LENGTH],
        [37, -4, 0],
      ],
      body,
    );
    shape(
      [
        [37, -4, 0],
        [35, 1, LENGTH],
        [34, 8, LENGTH - 3],
        [36, 8, 0],
      ],
      shade,
    );
    shape(
      [
        [33, -14, 0],
        [33, -13, 42],
        [33, -11, 42],
        [33, -12, 0],
      ],
      shine,
    );
    flank(36, 4, 6, LENGTH - 4, 9, '#8a7aa8');
    for (const doorEdge of [36, 60]) flank(36, doorEdge, -9, doorEdge + 2, 6, '#1b1040');
    flank(36, 39, -7, 45, -5, shine);
    flank(36, LENGTH - 8, -1, LENGTH - 2, 2, '#ffb020');
    for (const z of [88, 18]) wheel(z);
  }
  shape(
    [
      [-32, -14, 0],
      [33, -14, 0],
      [37, -4, 0],
      [36, 7, 0],
      [-35, 7, 0],
      [-36, -4, 0],
    ],
    body,
  );
  back(-32, -14, 33, -12, shine);
  shape(
    [
      [-24, -12, 0],
      [25, -12, 0],
      [27, -4, 0],
      [-26, -4, 0],
    ],
    shade,
  );
  back(-35, 5, 36, 8, '#f6e6f0');
  back(-35, 8, 36, 10, '#8a7aa8');
  for (const [from, to] of [
    [-32, -16],
    [17, 33],
  ]) {
    back(from, -3, to, 2, isBraking ? '#ff5a4a' : '#ff2038');
    back(from, -3, to, -2, '#ff9a8a');
    if (isBraking) back(from + 3, -2, to - 3, 1, '#fff0d8');
  }
  for (const x of [-25, 23]) dot(x, -2, 3, '#fff0c0');
  back(-8, -3, 9, 3, '#fff4e6');
  // Turned, the plate is narrower, and four letters would run into each other.
  for (const x of angle ? [-5.5, -1, 3.5] : [-6, -3, 0, 3]) dot(x, -1, 2, '#4a3a7a');
  return canvas;
}

/** A delivery van from behind: as wide as a car, but it hides more of the road. */
export function drawVan(angle: number, body: string, shade: string) {
  const { canvas, shape, back, flank, treads, wheel, shadow } = carPaper(56, angle);
  shadow(38);
  treads();
  if (angle) {
    // The side of the box, and the lower cab in front of it.
    shape(
      [
        [34, -40, 80],
        [34, -18, LENGTH - 6],
        [34, -10, LENGTH],
        [34, 6, LENGTH],
        [34, 6, 80],
      ],
      shade,
    );
    shape(
      [
        [34, -36, 84],
        [34, -18, LENGTH - 10],
        [34, -16, LENGTH - 10],
        [34, -16, 84],
      ],
      '#5b4a8f',
    );
    flank(34, 0, -52, 80, 6, shade);
    flank(34, 0, -52, 80, -49, body);
    flank(34, 8, -34, 72, -18, body);
    flank(34, 0, 2, LENGTH, 7, '#8a7aa8');
    for (const z of [92, 18]) wheel(z);
  }
  back(-34, -52, 34, 7, body);
  back(-34, -52, 34, -49, '#fff6ff');
  for (const left of [-29, 1]) {
    back(left, -46, left + 28, -21, shade);
    back(left + 2, -44, left + 26, -27, '#5b4a8f');
    back(left + 2, -44, left + 13, -40, '#c86aa8');
  }
  for (const left of [-32, 23]) {
    back(left, -14, left + 9, -5, '#ff2038');
    back(left, -14, left + 9, -12, '#ff9a8a');
  }
  back(-8, -8, 8, -1, '#fff4e6');
  back(-34, 2, 34, 7, '#8a7aa8');
  return canvas;
}

function mirrored(picture: HTMLCanvasElement) {
  const { canvas, context } = sprite(picture.width, picture.height);
  context.scale(-1, 1);
  context.drawImage(picture, -picture.width, 0);
  return canvas;
}

/** A car's pictures from turned all the way to the left to all the way to the right, with the straight one in the middle. */
export function inAllTurns(draw: (angle: number) => HTMLCanvasElement) {
  const toTheRight = Array.from({ length: TURN_STEPS }, (_, index) =>
    draw((index + 1) * STEP_ANGLE),
  );
  return [...toTheRight.map(mirrored).reverse(), draw(0), ...toTheRight];
}

/**
 * One step closer to the wanted one, so that no picture is skipped, but only once it's clearly
 * another one: in between, pictures would flicker.
 */
export function steadyStep(step: number, wanted: number) {
  return Math.abs(wanted - step) > 0.65 ? step + Math.sign(wanted - step) : step;
}
