import * as THREE from 'three';
import source from '../animations.ts?raw';
import { MONITOR, PALETTE } from './config';

const WIDTH = 1400; // fits the longest line of the code
const HEIGHT = Math.round((WIDTH * MONITOR.h) / MONITOR.w);
const FONT_SIZE = 26;
const LINE_HEIGHT = 38;
const PADDING = 32;
const GUTTER = 88; // room for line numbers
const VISIBLE_LINES = Math.floor((HEIGHT - PADDING * 2) / LINE_HEIGHT);
/**
 * Empty lines kept below the cursor while scrolling. The bottom of the screen is hidden
 * behind the cat when it lies in front of the monitor, and what it types should show.
 */
const SCROLL_MARGIN = 6;
/** How much is already typed on the first frame, so the poster image shows some code. */
const INITIAL_LINES = 12;
/** Like in any editor, the cursor stops blinking for this long after a key press. */
const STEADY_CURSOR = 0.5;
/** The window the cat video plays in, as a fraction of the screen's width. */
const VIDEO_WIDTH = 0.62;
const VIDEO_TITLE_BAR = 54;

const LINES = source.trimEnd().split('\n');
const indentOf = (line: string) => line.length - line.trimStart().length;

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
 * The monitor's screen: an editor with this site's own animation code in it. Drawn on a
 * canvas that's used as the screen's texture.
 *
 * Nothing on it happens by itself, except for the blinking cursor and a playing video.
 * The figure types the code key by key, the cat adds its share and may open a video, and
 * it's up to the figure again to close that and delete what the cat has typed.
 */
export class CodeScreen {
  readonly texture: THREE.CanvasTexture;
  /** The mouse pointer, in pixels; only drawn while the mouse is used. */
  readonly pointer = new THREE.Vector2(WIDTH * 0.7, HEIGHT * 0.78);
  pointerVisible = false;
  private context: CanvasRenderingContext2D;
  /** Position in the file: line index and how many characters of it are typed. */
  private line = INITIAL_LINES;
  private column = 0;
  /** What the cat has typed, starting with the line break before it. */
  private catText = '';
  private video: HTMLVideoElement | null = null;
  private sinceKeyPress = 0;
  private cursorVisible = true;
  /** Something has changed since it was last drawn. */
  private outdated = false;

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    this.context = canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.flipY = false; // glTF models have their textures' first row on top
    this.texture.anisotropy = 8;
    this.draw();
  }

  /** Redraws the screen if anything on it has changed; `time` drives the cursor blink. */
  update(delta: number, time: number) {
    this.sinceKeyPress += delta;
    const blink = Math.floor(time * 2) % 2 === 0;
    const cursorVisible = blink || this.sinceKeyPress < STEADY_CURSOR;
    const videoPlaying = this.video !== null && !this.video.paused;
    if (
      this.outdated ||
      videoPlaying ||
      this.pointerVisible ||
      cursorVisible !== this.cursorVisible
    ) {
      this.cursorVisible = cursorVisible;
      this.draw();
    }
  }

  // ——— What the figure does ———

  /** The key that has to be pressed for the code to continue. */
  get nextCharacter() {
    return LINES[this.line][this.column] ?? '\n';
  }

  /** The end of the file is reached. */
  get isFinished() {
    return this.line === LINES.length - 1 && this.column === LINES[this.line].length;
  }

  /** Types `nextCharacter`. */
  typeNext() {
    if (this.column < LINES[this.line].length) {
      this.column++;
    } else if (!this.isFinished) {
      this.line++;
      this.column = indentOf(LINES[this.line]); // editors indent by themselves
    }
    this.keyPressed();
  }

  /** Starts over with an empty file. */
  openNewFile() {
    this.line = this.column = 0;
    this.keyPressed();
  }

  get hasCatText() {
    return this.catText !== '';
  }

  /** Deletes the last character that the cat has typed. */
  backspace() {
    this.catText = this.catText.slice(0, -1);
    this.keyPressed();
  }

  /** The middle of the button that closes the video, in pixels. */
  get closeButton() {
    const { x, y, width } = this.videoWindow();
    return new THREE.Vector2(x + width - VIDEO_TITLE_BAR / 2, y + VIDEO_TITLE_BAR / 2);
  }

  closeVideo() {
    this.video?.pause();
    this.video = null;
    this.outdated = true;
  }

  // ——— What the cat does ———

  /** The cat steps on keys: `text` appears on a new line below the code. */
  catType(text: string) {
    if (!this.catText) this.catText = '\n';
    this.catText += text;
    this.keyPressed();
  }

  /** Shows `video` (already playing) in a window on top of the code, until `closeVideo`. */
  showVideo(video: HTMLVideoElement) {
    this.video = video;
  }

  get isPlayingVideo() {
    return this.video !== null;
  }

  /** The video has reached its end, but its window is still open. */
  get videoHasEnded() {
    return this.video?.ended ?? false;
  }

  // ——— Drawing ———

  private keyPressed() {
    this.sinceKeyPress = 0;
    this.outdated = true;
  }

  private draw() {
    this.outdated = false;
    const context = this.context;
    context.fillStyle = PALETTE.screenBg;
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.font = `${FONT_SIZE}px "JetBrains Mono", ui-monospace, Menlo, monospace`;
    context.textBaseline = 'top';

    // Everything typed so far, with the cat's typing continuing the line being typed.
    const current = LINES[this.line].slice(0, this.column) + this.catText;
    const lines = [...LINES.slice(0, this.line), ...current.split('\n')];

    // Scroll so the line being typed stays on screen.
    const firstLine = Math.max(0, lines.length - (VISIBLE_LINES - SCROLL_MARGIN));
    let cursorX = GUTTER;
    let cursorY = PADDING;
    for (let index = firstLine; index < lines.length; index++) {
      const y = PADDING + (index - firstLine) * LINE_HEIGHT;
      context.fillStyle = PALETTE.screenNumber;
      context.fillText(String(index + 1).padStart(3, ' '), 10, y);

      let x = GUTTER;
      for (const token of highlight(lines[index])) {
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
    if (this.video) this.drawVideoWindow(this.video);
    if (this.pointerVisible) this.drawPointer();
    this.texture.needsUpdate = true;
  }

  /** Where the video's window is: in the middle of the screen, as high as the video needs. */
  private videoWindow() {
    const width = WIDTH * VIDEO_WIDTH;
    const { videoWidth = 0, videoHeight = 0 } = this.video ?? {};
    const pictureHeight = (width * videoHeight) / videoWidth || width * (9 / 16);
    const height = VIDEO_TITLE_BAR + pictureHeight;
    return { x: (WIDTH - width) / 2, y: (HEIGHT - height) / 2, width, height };
  }

  /** A plain media-player window, titled after the file, with a button to close it. */
  private drawVideoWindow(video: HTMLVideoElement) {
    const context = this.context;
    const { x, y, width, height } = this.videoWindow();

    context.fillStyle = PALETTE.screenNumber;
    context.beginPath();
    context.roundRect(x - 2, y - 2, width + 4, height + 4, 10);
    context.fill();
    context.fillStyle = PALETTE.screenBg;
    context.fillRect(x, y, width, VIDEO_TITLE_BAR);
    context.fillStyle = PALETTE.screenText;
    context.font = `${FONT_SIZE}px "JetBrains Mono", ui-monospace, Menlo, monospace`;
    context.textBaseline = 'middle';
    context.fillText('cat.mp4', x + 16, y + VIDEO_TITLE_BAR / 2);
    this.drawCloseButton();
    context.drawImage(video, x, y + VIDEO_TITLE_BAR, width, height - VIDEO_TITLE_BAR);
  }

  /** A cross, on a red background while the pointer is on it. */
  private drawCloseButton() {
    const context = this.context;
    const { x, y } = this.closeButton;
    const half = VIDEO_TITLE_BAR / 2;
    const hovered =
      this.pointerVisible &&
      Math.max(Math.abs(this.pointer.x - x), Math.abs(this.pointer.y - y)) < half;
    if (hovered) {
      context.fillStyle = PALETTE.screenClose;
      context.fillRect(x - half, y - half, VIDEO_TITLE_BAR, VIDEO_TITLE_BAR);
    }
    context.strokeStyle = PALETTE.screenText;
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(x - 10, y - 10);
    context.lineTo(x + 10, y + 10);
    context.moveTo(x + 10, y - 10);
    context.lineTo(x - 10, y + 10);
    context.stroke();
  }

  private drawPointer() {
    const context = this.context;
    const { x, y } = this.pointer;
    const arrow = [
      [0, 0],
      [0, 46],
      [11, 37],
      [19, 55],
      [27, 51],
      [19, 34],
      [34, 34],
    ];
    context.beginPath();
    for (const [right, down] of arrow) context.lineTo(x + right, y + down);
    context.closePath();
    context.fillStyle = PALETTE.screenText;
    context.strokeStyle = PALETTE.screenBg;
    context.lineWidth = 3;
    context.fill();
    context.stroke();
  }
}
