import { type Beat, BEATS, type BeatLesson, type Grade, PASS } from './beat-lesson';
import { PADS, pad } from './drums';
import { STEPS_PER_BAR, STEPS_PER_BEAT } from './tunes';

/** The strip with the notes, in its own pixels. */
const ROW = 20;
const LABEL_WIDTH = 84;
const CELL = 18;
const STRIP_WIDTH = LABEL_WIDTH + CELL * STEPS_PER_BAR;
const RINGS_PER_PAD = 2;
/** How much bigger than its target a ring is at first. */
const RING_START = 2.4;

/** Shows the lesson: which beat, what to do now, the notes, and the rings on the pads. */
export class LessonPanel {
  private root: HTMLElement;
  private message: HTMLElement;
  private strip: HTMLCanvasElement;
  private context: CanvasRenderingContext2D;
  private choices: HTMLElement[];
  private rings = new Map<string, HTMLElement[]>();
  private colors: Record<'ink' | 'dim' | 'line' | 'accent', string>;
  private lastOffset = 0;
  private lastGrade: Grade | null = null;

  constructor(
    private dialog: HTMLElement,
    private lesson: BeatLesson,
  ) {
    const find = <Type extends HTMLElement>(name: string) =>
      dialog.querySelector<Type>(`[data-${name}]`)!;
    this.root = find('lesson');
    this.message = find('lesson-message');
    this.strip = find<HTMLCanvasElement>('lesson-strip');
    this.context = this.strip.getContext('2d')!;
    this.choices = [...dialog.querySelectorAll<HTMLElement>('[data-beat]')];
    for (const [index, choice] of this.choices.entries())
      choice.addEventListener('click', () => this.start(BEATS[index]));
    find('learn').addEventListener('click', () => {
      this.start(BEATS.find((beat) => !lesson.learned.has(beat)) ?? BEATS[0]);
    });
    find('lesson-stop').addEventListener('click', () => {
      lesson.stop();
      dialog.focus();
    });
    for (const { id } of PADS)
      this.rings.set(id, [
        ...dialog.querySelectorAll<HTMLElement>(`[data-pad="${id}"] [data-ring]`),
      ]);
    const styles = getComputedStyle(document.documentElement);
    const color = (name: string) => styles.getPropertyValue(`--color-${name}`).trim();
    this.colors = {
      ink: color('ink'),
      dim: color('fg-4'),
      line: color('line'),
      accent: color('accent'),
    };
    this.show();
  }

  private start(beat: Beat) {
    void this.lesson.start(beat);
    // The button may be gone now, and with it the focus that the drums' keys need.
    this.dialog.focus();
  }

  graded(grade: Grade, offset: number) {
    this.lastGrade = grade;
    this.lastOffset = offset;
  }

  /** Called when something about the lesson has changed. */
  show() {
    const { lesson } = this;
    this.dialog.toggleAttribute('data-learning', lesson.isOn);
    this.root.dataset.phase = lesson.phase;
    const text = this.instruction();
    if (this.message.textContent !== text) this.message.textContent = text;
    this.choices.forEach((choice, index) => {
      const beat = BEATS[index];
      choice.setAttribute('aria-pressed', String(lesson.isOn && lesson.beat === beat));
      choice.querySelector('[data-learned]')!.textContent = lesson.learned.has(beat)
        ? '✓'
        : String(index + 1);
    });
  }

  private instruction() {
    const { lesson } = this;
    const { phase, beat, drums, score, streak } = lesson;
    const names = beat.parts.slice(0, drums).map((part) => pad(part.pad).label);
    const newest = names[names.length - 1];
    if (phase === 'jam')
      return streak > 3
        ? `You’ve got it! ${streak} in a row`
        : 'You’ve got it! Keep going with the record';
    if (phase === 'count') return `${beat.title}: ${newest} first`;
    if (lesson.isDone) return 'You’ve got it! Here comes the record';
    if (phase === 'listen' || score !== null) {
      const listen = drums === 1 ? `Listen: ${newest}` : `Listen: now with ${newest}`;
      if (score === null) return listen;
      const percent = `${Math.round(score * 100)}%`;
      return score < PASS
        ? `${percent}. Nearly! Listen once more`
        : `${percent}. Nice! ${listen}`;
    }
    if (this.lastGrade === 'ok')
      return this.lastOffset > 0 ? 'Your turn · a bit late' : 'Your turn · a bit early';
    return 'Your turn';
  }

  /** Called for every frame while drumming. */
  update() {
    const cues = this.lesson.cues();
    for (const [id, rings] of this.rings) {
      const own = cues.filter((cue) => cue.pad === id).slice(0, RINGS_PER_PAD);
      rings.forEach((ring, index) => {
        const closeness = own[index]?.closeness ?? 0;
        ring.style.opacity = String(closeness && 0.15 + 0.85 * closeness ** 2);
        ring.style.scale = String(1 + (RING_START - 1) * (1 - closeness));
      });
    }
    if (this.lesson.isOn) this.drawStrip();
  }

  /** A bar as drummers write it down: a row for each drum, and a line that runs along. */
  private drawStrip() {
    const { context, strip, lesson, colors } = this;
    const { parts } = lesson.beat;
    const height = parts.length * ROW;
    if (strip.height !== height * 2) {
      strip.width = STRIP_WIDTH * 2;
      strip.height = height * 2;
    }
    context.setTransform(2, 0, 0, 2, 0, 0);
    context.clearRect(0, 0, STRIP_WIDTH, height);
    const place = lesson.place;
    context.font = '13px "JetBrains Mono", monospace';
    context.textBaseline = 'middle';
    parts.forEach((part, row) => {
      const isLearning = row < lesson.drums;
      const y = row * ROW + ROW / 2;
      context.globalAlpha = isLearning ? 1 : 0.35;
      context.fillStyle = colors.dim;
      context.fillText(pad(part.pad).label, 0, y);
      for (let step = 0; step < STEPS_PER_BAR; step++) {
        const x = LABEL_WIDTH + step * CELL + CELL / 2;
        if (!part.steps.includes(step)) {
          context.fillStyle = colors.line;
          context.fillRect(x - 1, y - 1, 2, 2);
          continue;
        }
        const time = place ? place.start + step * lesson.step : 0;
        const note = lesson.notes.find(
          (candidate) =>
            candidate.pad === part.pad && Math.abs(candidate.time - time) < 0.01,
        );
        context.fillStyle = pad(part.pad).color;
        context.strokeStyle = note?.grade === 'miss' ? colors.dim : pad(part.pad).color;
        context.lineWidth = 2;
        context.beginPath();
        context.arc(x, y, 5, 0, Math.PI * 2);
        if (note?.isSounded || note?.grade === 'good' || note?.grade === 'ok')
          context.fill();
        else context.stroke();
        if (note?.grade === 'miss') {
          context.fillStyle = colors.dim;
          context.fillRect(x - 6, y - 1, 12, 2);
        }
      }
    });
    context.globalAlpha = 1;
    if (place && place.step >= 0 && lesson.phase !== 'count') {
      context.fillStyle = colors.ink;
      context.fillRect(
        LABEL_WIDTH + (place.step % STEPS_PER_BAR) * CELL + CELL / 2,
        0,
        2,
        height,
      );
    }
    if (place && lesson.phase === 'count') {
      context.fillStyle = colors.accent;
      const beat = Math.floor(Math.max(0, place.step) / STEPS_PER_BEAT);
      context.fillRect(LABEL_WIDTH, height - 2, (beat + 1) * STEPS_PER_BEAT * CELL, 2);
    }
  }
}
