/** The 3 × 5 pixel letters of the game on the television, one string per row. */
const GLYPHS: Record<string, string> = {
  A: '.X. X.X XXX X.X X.X',
  B: 'XX. X.X XX. X.X XX.',
  C: '.XX X.. X.. X.. .XX',
  D: 'XX. X.X X.X X.X XX.',
  E: 'XXX X.. XX. X.. XXX',
  F: 'XXX X.. XX. X.. X..',
  G: '.XX X.. X.X X.X .XX',
  H: 'X.X X.X XXX X.X X.X',
  I: 'XXX .X. .X. .X. XXX',
  J: '..X ..X ..X X.X .X.',
  K: 'X.X XX. X.. XX. X.X',
  L: 'X.. X.. X.. X.. XXX',
  M: 'X.X XXX XXX X.X X.X',
  N: 'XX. X.X X.X X.X X.X',
  O: 'XXX X.X X.X X.X XXX',
  P: 'XX. X.X XX. X.. X..',
  Q: 'XXX X.X X.X XXX ..X',
  R: 'XX. X.X XX. X.X X.X',
  S: '.XX X.. .X. ..X XX.',
  T: 'XXX .X. .X. .X. .X.',
  U: 'X.X X.X X.X X.X XXX',
  V: 'X.X X.X X.X X.X .X.',
  W: 'X.X X.X XXX XXX X.X',
  X: 'X.X X.X .X. X.X X.X',
  Y: 'X.X X.X .X. .X. .X.',
  Z: 'XXX ..X .X. X.. XXX',
  '0': 'XXX X.X X.X X.X XXX',
  '1': '.X. XX. .X. .X. XXX',
  '2': 'XXX ..X XXX X.. XXX',
  '3': 'XXX ..X .XX ..X XXX',
  '4': 'X.X X.X XXX ..X ..X',
  '5': 'XXX X.. XXX ..X XXX',
  '6': 'XXX X.. XXX X.X XXX',
  '7': 'XXX ..X ..X .X. .X.',
  '8': 'XXX X.X XXX X.X XXX',
  '9': 'XXX X.X XXX ..X XXX',
  ':': '... .X. ... .X. ...',
  '/': '..X ..X .X. X.. X..',
  '+': '... .X. XXX .X. ...',
  '-': '... ... XXX ... ...',
  '!': '.X. .X. .X. ... .X.',
  '.': '... ... ... ... .X.',
};
const ADVANCE = 4;

export const textWidth = (text: string, size: number) =>
  (text.length * ADVANCE - 1) * size;

/** Only knows capitals: see `GLYPHS`. */
export function drawText(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  color: string,
) {
  context.fillStyle = color;
  const row = (pixels: string, left: number, top: number) => {
    for (let column = 0; column < 3; column++)
      if (pixels[column] === 'X') context.fillRect(left + column * size, top, size, size);
  };
  [...text].forEach((letter, index) => {
    const left = x + index * ADVANCE * size;
    const rows = GLYPHS[letter]?.split(' ') ?? [];
    rows.forEach((pixels, line) => row(pixels, left, y + line * size));
  });
}
