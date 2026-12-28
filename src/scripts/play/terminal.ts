export type Tone = 'plain' | 'dim' | 'accent' | 'error';

export interface Line {
  text: string;
  tone?: Tone;
  /** A command that's typed when the line is clicked. */
  run?: string;
  /** A page that's opened when the line is clicked. */
  href?: string;
  /** What was typed after the prompt, rather than an answer. */
  isInput?: boolean;
}

/** One key press: the key, and what pressing it does. */
export interface KeyPress {
  character: string;
  type: () => void;
}

export const PROMPT = '~ $ ';
/** Answers appear line by line, this many seconds apart. */
const LINE_DELAY = 0.035;
const MAX_LINES = 200;

/**
 * The terminal on the desk's computer. Visitors only say what should be typed: the text
 * gets on the screen key by key, through `nextKey`, by whoever sits at the keyboard.
 */
export class Terminal {
  readonly lines: Line[] = [];
  /** How many lines were there before the first of `lines`: only the latest are kept. */
  dropped = 0;
  /** What's behind the prompt by now. */
  typed = '';
  onChange: () => void = () => {};
  onKey: () => void = () => {};
  private wanted = '';
  /** Lines that were sent off already, though they may not be typed yet. */
  private sent: string[] = [];
  private answer: Line[] = [];
  private untilNextLine = 0;
  private history: string[] = [];
  private historyIndex = 0;

  constructor(private run: (command: string) => void) {}

  // ——— What the visitor does ———

  want(text: string) {
    this.wanted = text;
  }

  send(text: string) {
    this.sent.push(text);
    this.wanted = '';
    if (text.trim() && this.history.at(-1) !== text) this.history.push(text);
    this.historyIndex = this.history.length;
  }

  /** An earlier command, one further back (-1) or forth (1). */
  recall(direction: number) {
    this.historyIndex = Math.min(
      this.history.length,
      Math.max(0, this.historyIndex + direction),
    );
    return this.history[this.historyIndex] ?? '';
  }

  /** Drops what hasn't been typed yet, and returns what has. */
  interrupt() {
    this.sent = [];
    this.wanted = this.typed;
    return this.typed;
  }

  // ——— What happens at the keyboard ———

  /** How many keys whoever is typing is behind. */
  get backlog() {
    const waiting = [...this.sent, this.wanted].join('\n').length;
    return Math.max(0, waiting - this.typed.length);
  }

  get nextKey(): KeyPress | null {
    const goal = this.sent[0] ?? this.wanted;
    if (this.typed === goal)
      return this.sent.length ? { character: '\n', type: () => this.enter() } : null;
    const isRightSoFar = goal.startsWith(this.typed);
    const character = isRightSoFar ? goal[this.typed.length] : '\b';
    return {
      character,
      type: () => {
        this.typed = isRightSoFar ? this.typed + character : this.typed.slice(0, -1);
        this.onKey();
        this.onChange();
      },
    };
  }

  /** Types everything at once, for where there's nobody to be seen typing. */
  catchUp() {
    for (let key = this.nextKey; key; key = this.nextKey) key.type();
  }

  update(delta: number) {
    this.untilNextLine -= delta;
    if (this.untilNextLine > 0 || !this.answer.length) return;
    this.untilNextLine = LINE_DELAY;
    this.lines.push(this.answer.shift()!);
    this.dropped += this.lines.splice(0, this.lines.length - MAX_LINES).length;
    this.onChange();
  }

  /** There's an answer on its way, so there's no prompt yet. */
  get isAnswering() {
    return this.answer.length > 0;
  }

  // ——— What the commands do ———

  print(...lines: (Line | string)[]) {
    this.answer.push(
      ...lines.map((line) => (typeof line === 'string' ? { text: line } : line)),
    );
  }

  clear() {
    this.dropped += this.lines.length;
    this.lines.length = this.answer.length = 0;
    this.onChange();
  }

  private enter() {
    // The visitor may have left, or changed the line, while the finger was on the key.
    if (this.sent[0] !== this.typed) return;
    const command = this.sent.shift()!;
    this.typed = '';
    this.onKey();
    this.lines.push(...this.answer.splice(0), { text: command, isInput: true });
    this.run(command);
    this.onChange();
  }
}
