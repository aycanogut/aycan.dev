import { audio, tone } from './audio';
import { pad } from './drums';
import type { RecordPlayer } from './record';
import { secondsPerStep, STEPS_PER_BAR, STEPS_PER_BEAT, TUNES } from './tunes';

export interface Beat {
  title: string;
  /** The record that fits it, and gives it its tempo. */
  tune: number;
  /** In the order in which they're learned: a drum, and the steps of the bar it's hit on. */
  parts: { pad: string; steps: number[] }[];
}

/** From easy to hard. */
export const BEATS: Beat[] = [
  {
    title: 'Slow four',
    tune: 1,
    parts: [
      { pad: 'kick', steps: [0, 8] },
      { pad: 'snare', steps: [4, 12] },
      { pad: 'hat', steps: [0, 4, 8, 12] },
    ],
  },
  {
    title: 'Night driver',
    tune: 0,
    parts: [
      { pad: 'kick', steps: [0, 8, 10] },
      { pad: 'snare', steps: [4, 12] },
      { pad: 'hat', steps: [0, 2, 4, 6, 8, 10, 12, 14] },
    ],
  },
  {
    title: 'Undertow',
    tune: 2,
    parts: [
      { pad: 'kick', steps: [0, 4, 8, 12] },
      { pad: 'snare', steps: [4, 12] },
      { pad: 'hat', steps: [2, 6, 10] },
      { pad: 'tom1', steps: [11, 14] },
    ],
  },
];

export type Phase = 'ready' | 'count' | 'listen' | 'play' | 'jam';
export type Grade = 'good' | 'ok' | 'miss';

export interface Note {
  pad: string;
  step: number;
  time: number;
  phase: Phase;
  grade: Grade | null;
  isSounded: boolean;
}

interface Bar {
  phase: Phase;
  start: number;
  /** Which of the bars that count together it is. */
  index: number;
}

/** How far off a hit may be (seconds). */
const GOOD = 0.07;
const OK = 0.13;
/** Bars that are played in a row before they're judged. */
const BARS_PER_TRY = 2;
/** What it takes to go on, of 1. A hit where there's no note takes a little away. */
export const PASS = 0.7;
const OK_COUNTS = 0.7;
const EXTRA_HIT_COSTS = 0.15;
/** How long before it's due a note shows up (beats). */
const LEAD_BEATS = 2;
/** How far ahead (seconds) sounds are handed to the audio clock. */
const LOOKAHEAD = 0.12;
/** Whoever hears it late plays late: that much is learned from the hits, and forgiven. */
const MAX_HABIT = 0.1;
const HABIT_LEARNING = 0.2;

/**
 * Teaches a drum beat, one drum at a time: first it plays a bar, then it's the visitor's
 * turn. Once all of the drums are right the record joins in.
 */
export class BeatLesson {
  phase: Phase = 'ready';
  beat = BEATS[0];
  /** How many of the beat's drums are being played. */
  drums = 1;
  /** How the last try went, 0…1. */
  score: number | null = null;
  /** All of the beat's drums are right. */
  isDone = false;
  /** Good and ok hits in a row. */
  streak = 0;
  readonly learned = new Set<Beat>();
  notes: Note[] = [];
  onChange: () => void = () => {};
  /** The lesson plays a drum itself. */
  onDemo: (pad: string) => void = () => {};
  onGrade: (pad: string, grade: Grade, offset: number) => void = () => {};
  onLearned: () => void = () => {};
  private bars: Bar[] = [];
  private extraHits = 0;
  private habit = 0;
  private ticksUntil = 0;
  private lastUpdate = 0;
  private starts = 0;

  constructor(private record: RecordPlayer) {}

  get isOn() {
    return this.phase !== 'ready';
  }

  get step() {
    return secondsPerStep(TUNES[this.beat.tune]);
  }

  private get now() {
    return audio().context.currentTime;
  }

  /** What is heard right now: a little behind of what's being played. */
  private get heardNow() {
    const { outputLatency = 0 } = audio().context;
    return this.now - outputLatency;
  }

  async start(beat: Beat) {
    const start = ++this.starts;
    this.record.stop();
    this.beat = beat;
    this.drums = 1;
    this.score = null;
    this.isDone = false;
    this.phase = 'count';
    this.bars = [];
    this.notes = [];
    this.onChange();
    const isReady = await this.record.prepare(beat.tune).then(
      () => true,
      () => false,
    );
    if (start !== this.starts) return;
    if (!isReady) return this.stop();
    this.begin();
  }

  stop() {
    this.starts++;
    this.phase = 'ready';
    this.bars = [];
    this.notes = [];
    this.onChange();
  }

  /** The first bar only counts. */
  private begin() {
    this.streak = 0;
    this.lastUpdate = this.now;
    this.ticksUntil = 0;
    this.bars = [{ phase: 'count', start: this.now + 0.25, index: 0 }];
    this.notes = [];
    this.addTry();
  }

  // ——— Bars ———

  private get barSeconds() {
    return this.step * STEPS_PER_BAR;
  }

  private get end() {
    return this.bars[this.bars.length - 1].start + this.barSeconds;
  }

  /** One bar to listen to, and then the visitor's. */
  private addTry() {
    this.addBar('listen', 0);
    for (let index = 0; index < BARS_PER_TRY; index++) this.addBar('play', index);
  }

  private addBar(phase: Phase, index: number) {
    const start = this.end;
    this.bars.push({ phase, start, index });
    for (const { pad, steps } of this.beat.parts.slice(0, this.drums))
      for (const step of steps)
        this.notes.push({
          pad,
          step,
          time: start + step * this.step,
          phase,
          grade: null,
          isSounded: false,
        });
  }

  /** The bar that's playing, and how far it is (steps). */
  get place() {
    const now = this.heardNow;
    const bar = this.bars.findLast(({ start }) => start <= now) ?? this.bars[0];
    return bar ? { ...bar, step: (now - bar.start) / this.step } : null;
  }

  /** Called for every frame. */
  update() {
    if (!this.bars.length) return;
    const { now } = this;
    // The page was in the background: too much has gone by to go on from there.
    if (now - this.lastUpdate > 1) {
      if (this.phase !== 'jam') this.begin();
      else this.stop();
      return;
    }
    this.lastUpdate = now;
    this.playSounds();

    for (const note of this.notes) {
      if (note.phase === 'listen' && !note.isSounded && note.time <= this.heardNow) {
        note.isSounded = true;
        this.onDemo(note.pad);
      }
      const isDue = note.phase === 'play' || (note.phase === 'jam' && this.streak > 0);
      if (isDue && !note.grade && this.heardNow > note.time + OK + this.habit)
        this.grade(note, 'miss', 0);
    }

    const phase = this.place?.phase ?? 'count';
    if (phase !== this.phase) {
      this.phase = phase;
      if (phase === 'play') this.score = null;
      this.onChange();
    }
    // Judged a moment before the bar is over, so that the next one can follow it.
    if (now > this.end - (this.phase === 'jam' ? this.barSeconds : this.step))
      this.goOn();
    if (this.phase === 'jam')
      this.notes = this.notes.filter(({ time }) => time > now - this.barSeconds * 2);
  }

  private goOn() {
    if (this.phase === 'jam') {
      this.addBar('jam', 0);
      this.bars = this.bars.slice(-3);
      return;
    }
    const played = this.notes.filter(({ phase }) => phase === 'play');
    const points = { good: 1, ok: OK_COUNTS, miss: 0 };
    const sum = played.reduce((total, { grade }) => total + points[grade ?? 'miss'], 0);
    this.score = Math.max(0, sum / played.length - this.extraHits * EXTRA_HIT_COSTS);
    this.extraHits = 0;
    this.notes = this.notes.filter(({ time }) => time > this.now - 1);
    if (this.score < PASS) {
      this.addTry();
    } else if (this.drums < this.beat.parts.length) {
      this.drums++;
      this.addTry();
    } else {
      this.learned.add(this.beat);
      this.isDone = true;
      const start = this.end;
      this.addBar('jam', 0);
      this.addBar('jam', 1);
      this.record.withoutDrums = true;
      void this.record.startAt(this.beat.tune, start);
      pad('crash').play(0.8, start);
      this.onLearned();
    }
    this.onChange();
  }

  /** The beats' ticks, and the bars that the lesson plays. */
  private playSounds() {
    const until = this.now + LOOKAHEAD;
    for (const { phase, start } of this.bars) {
      if (phase === 'jam') continue;
      for (let beat = 0; beat < STEPS_PER_BAR / STEPS_PER_BEAT; beat++) {
        const when = start + beat * STEPS_PER_BEAT * this.step;
        if (when <= this.ticksUntil || when > until) continue;
        const volume = phase === 'count' ? 0.3 : 0.1;
        tone({ from: beat ? 1100 : 1650, seconds: 0.05, volume, type: 'triangle', when });
      }
    }
    for (const note of this.notes)
      if (note.phase === 'listen' && note.time > this.ticksUntil && note.time <= until)
        pad(note.pad).play(0.8, note.time);
    this.ticksUntil = until;
  }

  // ——— The visitor's hits ———

  hit(id: string) {
    if (this.phase !== 'play' && this.phase !== 'jam' && this.phase !== 'listen') return;
    const now = this.heardNow;
    const near = this.notes
      .filter((note) => note.pad === id && !note.grade && note.phase !== 'listen')
      .map((note) => ({ note, offset: now - note.time - this.habit }))
      .filter(({ offset }) => Math.abs(offset) < OK)
      .sort((a, b) => Math.abs(a.offset) - Math.abs(b.offset))[0];
    if (!near) {
      if (this.phase === 'play') this.extraHits++;
      return;
    }
    const { note, offset } = near;
    this.habit = Math.min(
      MAX_HABIT,
      Math.max(-MAX_HABIT / 3, this.habit + offset * HABIT_LEARNING),
    );
    this.grade(note, Math.abs(offset) < GOOD ? 'good' : 'ok', offset);
  }

  private grade(note: Note, grade: Grade, offset: number) {
    note.grade = grade;
    this.streak = grade === 'miss' ? 0 : this.streak + 1;
    this.onGrade(note.pad, grade, offset);
    this.onChange();
  }

  /** The notes that are on their way: `closeness` runs from 0 to 1, when they're due. */
  cues() {
    const lead = LEAD_BEATS * STEPS_PER_BEAT * this.step;
    const now = this.heardNow;
    return this.notes
      .filter(
        ({ grade, isSounded, time }) =>
          !grade && !isSounded && time > now - 0.05 && time < now + lead,
      )
      .map(({ pad, time }) => ({ pad, closeness: Math.min(1, 1 - (time - now) / lead) }));
  }
}
