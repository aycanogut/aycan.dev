import * as THREE from 'three';
import source from '../animations.ts?raw';
import { MONITOR, PALETTE } from './config';

const WIDTH = 1024;
const HEIGHT = Math.round((WIDTH * MONITOR.h) / MONITOR.w);
const FONT_SIZE = 30;
const LINE_HEIGHT = 42;
const PADDING = 30;
const GUTTER = 100; // room for line numbers
const VISIBLE_LINES = Math.floor((HEIGHT - PADDING * 2) / LINE_HEIGHT);
const CHARS_PER_SECOND = 22;
/** Pause after the file is fully typed, before starting over. */
const END_PAUSE = 2.5;
/** How much is already typed on the first frame, so the poster image shows some code. */
const INITIAL_LINES = 12;

const LINES = source.trimEnd().split('\n');

const KEYWORDS = new Set([
  'const',
  'let',
  'function',
  'return',
  'if',
  'else',
  'for',
  'import',
  'from',
  'export',
  'new',
  'try',
  'catch',
  'true',
  'false',
  'typeof',
]);

interface Token {
  text: string;
  color: string;
}

/** Just enough highlighting for TypeScript at a glance: comments, strings, keywords. */
function highlight(line: string): Token[] {
  const tokens: Token[] = [];
  const pattern =
    /(\/\/.*|\/\*.*|^\s*\*.*)|('[^']*'?|`[^`]*`?)|([A-Za-z_$][\w$]*)|([^A-Za-z_$'`/]+|\/)/g;
  for (const [text, comment, string, word] of line.matchAll(pattern)) {
    let color: string = PALETTE.screenText;
    if (comment) color = PALETTE.screenNumber;
    else if (string) color = PALETTE.screenString;
    else if (word && KEYWORDS.has(word)) color = PALETTE.screenKeyword;
    tokens.push({ text, color });
  }
  return tokens;
}

/**
 * The monitor's screen: this site's own animation code being typed out, line by line,
 * with a blinking cursor. Drawn on a canvas that's used as the screen's texture.
 */
export class CodeScreen {
  readonly texture: THREE.CanvasTexture;
  private context: CanvasRenderingContext2D;
  /** Position in the file: line index and how many characters of it are typed. */
  private line = INITIAL_LINES;
  private column = 0;
  private charBudget = 0;
  private pause = 0;
  private cursorVisible = true;

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    this.context = canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.draw();
  }

  /** Advances the typing by `delta` seconds; `time` drives the cursor blink. */
  update(delta: number, time: number) {
    const cursorVisible = Math.floor(time * 2) % 2 === 0;
    const typed = this.type(delta);
    if (typed || cursorVisible !== this.cursorVisible) {
      this.cursorVisible = cursorVisible;
      this.draw();
    }
  }

  private type(delta: number) {
    if (this.pause > 0) {
      this.pause -= delta;
      if (this.pause <= 0) this.line = this.column = 0;
      return this.pause <= 0;
    }
    this.charBudget += delta * CHARS_PER_SECOND;
    let typed = false;
    while (this.charBudget >= 1) {
      this.charBudget -= 1;
      typed = true;
      const current = LINES[this.line];
      // Indentation appears at once, like an editor's auto-indent.
      if (this.column === 0) this.column = current.length - current.trimStart().length;
      if (this.column < current.length) {
        this.column++;
      } else if (this.line < LINES.length - 1) {
        this.line++;
        this.column = 0;
      } else {
        this.pause = END_PAUSE;
        break;
      }
    }
    return typed;
  }

  private draw() {
    const context = this.context;
    context.fillStyle = PALETTE.screenBg;
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.font = `${FONT_SIZE}px "JetBrains Mono", ui-monospace, Menlo, monospace`;
    context.textBaseline = 'top';

    // Scroll so the line being typed stays on screen.
    const firstLine = Math.max(0, this.line - VISIBLE_LINES + 1);
    let cursorX = GUTTER;
    let cursorY = PADDING;
    for (let index = firstLine; index <= this.line; index++) {
      const y = PADDING + (index - firstLine) * LINE_HEIGHT;
      const typed = index < this.line ? LINES[index] : LINES[index].slice(0, this.column);
      context.fillStyle = PALETTE.screenNumber;
      context.fillText(String(index + 1).padStart(3, ' '), 10, y);

      let x = GUTTER;
      for (const token of highlight(typed)) {
        context.fillStyle = token.color;
        context.fillText(token.text, x, y);
        x += context.measureText(token.text).width;
      }
      cursorX = x;
      cursorY = y;
    }

    if (this.cursorVisible) {
      context.fillStyle = PALETTE.screenCursor;
      context.fillRect(cursorX + 2, cursorY, FONT_SIZE * 0.6, FONT_SIZE * 1.2);
    }
    this.texture.needsUpdate = true;
  }
}
