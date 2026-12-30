import { drawText, textWidth } from '../pixel-font';
import { random } from './numbers';

export function sprite(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  const rect = (x0: number, y0: number, x1: number, y1: number, color: string) => {
    context.fillStyle = color;
    context.fillRect(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  };
  return { canvas, context, rect };
}

export function drawPalm(lean: number) {
  const { canvas, context } = sprite(130, 120);
  const size = 74;
  const stem = (share: number) => [
    65 + lean * size * share ** 2 - lean * size * 0.5,
    119 - size * share,
  ];
  const line = (from: number[], to: number[], width: number, color = '#1a0f3a') => {
    context.strokeStyle = color;
    context.lineWidth = width;
    context.beginPath();
    context.moveTo(from[0], from[1]);
    context.lineTo(to[0], to[1]);
    context.stroke();
  };
  for (let i = 0; i < 12; i++)
    line(stem(i / 12), stem((i + 1.2) / 12), Math.max(2, 5 - i / 4));
  const [topX, topY] = stem(1);
  for (const degrees of [-168, -140, -112, -78, -48, -20, 8, 176]) {
    const angle = (degrees * Math.PI) / 180;
    const length = size * random(0.5, 0.6);
    let last = [topX, topY];
    for (let i = 1; i <= 12; i++) {
      const share = i / 12;
      const point = [
        topX + Math.cos(angle) * length * share,
        topY + Math.sin(angle) * length * share * 0.8 + length * 0.62 * share ** 2,
      ];
      line(last, point, 2);
      const leaf = length * 0.24 * Math.sin(Math.PI * Math.min(share + 0.12, 1));
      line(point, [point[0] - 1.5, point[1] + leaf], 1.4);
      line(point, [point[0] + 1.5, point[1] + leaf], 1.4);
      if (degrees < 0 && i % 3 === 0) {
        context.fillStyle = '#ff5c9e';
        context.fillRect(Math.round(point[0]), Math.round(point[1]) - 2, 1, 1);
      }
      last = point;
    }
  }
  return canvas;
}

export function drawTape() {
  const { canvas, rect } = sprite(22, 14);
  rect(0, 0, 21, 13, '#fff6ff');
  rect(1, 1, 20, 12, '#45e0ff');
  rect(3, 2, 18, 6, '#fff4e6');
  rect(5, 7, 16, 10, '#1b1040');
  for (const x of [6, 13]) rect(x, 8, x + 2, 9, '#ffe08a');
  return canvas;
}

export function drawSign(text: string) {
  const { canvas, context, rect } = sprite(248, 38);
  rect(0, 0, 247, 37, '#ff5fa8');
  rect(2, 2, 245, 35, '#1b1040');
  drawText(context, text, Math.round((248 - textWidth(text, 4)) / 2), 9, 4, '#fff6ff');
  return canvas;
}
