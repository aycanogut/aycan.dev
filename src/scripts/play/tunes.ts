import { hiss, tone } from './audio';
import { pad } from './drums';
import { MixingDesk } from './mixing-desk';
import { neonUndertow } from './songs/neon-undertow';
import { nightDrive } from './songs/night-drive';
import { pitch } from './synth';

/** One step is a sixteenth note. */
export const STEPS_PER_BAR = 16;
export const STEPS_PER_BEAT = 4;
/** Notes that are still sounding at the end carry on over the start: it's a loop. */
const TAIL_SECONDS = 3;
/** From one echo to the next: a dotted eighth, which falls between the beats. */
const ECHO_STEPS = 3;
/** A sound at exactly 0 would start "now", whenever that is. */
const NEVER_NOW = 0.0001;
/** How many have to be recorded before it can start. */
const PLAYABLE_BARS = 2;

export interface Tune {
  title: string;
  /** Of the label in the middle of the record. */
  colors: { ground: string; ring: string };
  beatsPerMinute: number;
  bars: number;
  /** How late every second step comes, as a share of a step. */
  swing: number;
  /** Balances it, and makes it as loud as the others. */
  volume: { music: number; drums: number };
  /** The steps of a bar on which the music makes way for the drums. */
  ducks?(bar: number): number[];
  /** Plays what's on a step. */
  play(bar: number, step: number, when: number, desk: MixingDesk): void;
}

const CHORDS_ON_SUNDAY = [
  { bass: 38, chord: [65, 69, 72, 76], lead: [0, 0, 81, 0, 79, 0, 76, 0] },
  { bass: 31, chord: [65, 69, 71, 76], lead: [74, 0, 0, 76, 0, 0, 0, 0] },
  { bass: 36, chord: [64, 67, 71, 74], lead: [0, 79, 0, 76, 0, 74, 0, 71] },
  { bass: 33, chord: [61, 67, 70, 76], lead: [0, 0, 73, 0, 0, 0, 0, 0] },
];

/** An electric piano: a soft hammer, and a tone that's mostly its lowest. */
function electricPiano(
  note: number,
  seconds: number,
  volume: number,
  when: number,
  into: AudioNode,
) {
  tone({ from: pitch(note), seconds, volume, attack: 0.006, when, into });
  tone({
    from: pitch(note) * 2.003,
    seconds: seconds * 0.5,
    volume: volume * 0.3,
    attack: 0.004,
    when,
    into,
  });
  tone({ from: pitch(note) * 7, seconds: 0.07, volume: volume * 0.12, when, into });
}

const slowSunday: Tune = {
  title: 'Slow Sunday',
  colors: { ground: '#2f6f63', ring: '#f0e2c0' },
  beatsPerMinute: 78,
  bars: 16,
  swing: 0.32,
  volume: { music: 1.7, drums: 1.6 },
  play(bar, step, when, { music, drums }) {
    const { bass, chord, lead } = CHORDS_ON_SUNDAY[bar % 4];
    const verse = Math.floor(bar / 4);
    if (step === 0 || step === 7)
      chord.forEach((note, index) =>
        electricPiano(
          note,
          step ? 1.1 : 2.4,
          step ? 0.07 : 0.1,
          when + index * 0.012,
          music,
        ),
      );
    const bassNote = { 0: bass, 6: bass + 7, 8: bass, 14: bass + 11 }[step];
    if (bassNote)
      tone({
        from: pitch(bassNote),
        seconds: 0.6,
        volume: 0.36,
        type: 'triangle',
        attack: 0.008,
        cutoff: 500,
        when,
        into: music,
      });
    const note = verse % 2 === 1 && step % 2 === 0 ? lead[step / 2] : 0;
    if (note) electricPiano(note, 1.2, 0.13, when, music);
    if (Math.random() < 0.3)
      hiss({
        seconds: 0.006,
        volume: 0.06,
        type: 'highpass',
        frequency: 3000,
        when: when + Math.random() * 0.1,
        into: music,
      });
    if (step === 0 || step === 7 || step === 10) pad('kick').play(0.5, when, drums);
    if (step === 4 || step === 12) pad('snare').play(0.3, when + 0.012, drums);
    if (step % 2 === 0) pad('hat').play(step % 4 ? 0.3 : 0.5, when, drums);
    if (step === 14 && bar % 4 === 3) pad('ride').play(0.6, when, drums);
  },
};

export const TUNES = [nightDrive, slowSunday, neonUndertow];

export const secondsPerStep = ({ beatsPerMinute }: Tune) =>
  60 / beatsPerMinute / STEPS_PER_BEAT;

/** What a bar sounds like, until all of its notes have died away. */
export interface Take {
  start: number;
  /** Left and right. */
  music: Float32Array[];
  drums: Float32Array;
}

/**
 * A tune in its grooves. It's recorded bar by bar, much quicker than it plays, so that it
 * can be put on as soon as its first bars are done.
 */
export class Pressing {
  readonly length: number;
  /** All that's recorded so far; what's left of the last bar carries on over the first. */
  readonly music: Float32Array[];
  readonly drums: Float32Array;
  readonly isPlayable: Promise<void>;
  onTake: (take: Take) => void = () => {};

  constructor(tune: Tune, sampleRate: number) {
    const barLength = STEPS_PER_BAR * secondsPerStep(tune) * sampleRate;
    this.length = Math.round(tune.bars * barLength);
    this.music = [new Float32Array(this.length), new Float32Array(this.length)];
    this.drums = new Float32Array(this.length);
    this.isPlayable = new Promise((resolve) => {
      void this.record(tune, sampleRate, barLength, resolve);
    });
  }

  private async record(
    tune: Tune,
    sampleRate: number,
    barLength: number,
    onPlayable: () => void,
  ) {
    // One after the other: every note takes its share of time for as long as a recording is.
    for (let bar = 0; bar < tune.bars; bar++) {
      const take = {
        start: Math.round(bar * barLength),
        ...(await recordBar(tune, bar, sampleRate)),
      };
      take.music.forEach((side, index) => mixIn(side, this.music[index], take.start));
      mixIn(take.drums, this.drums, take.start);
      this.onTake(take);
      if (bar === PLAYABLE_BARS - 1) onPlayable();
    }
  }
}

/** Like in the platter, which gets the bars that are recorded while it plays. */
function mixIn(take: Float32Array, stem: Float32Array, start: number) {
  for (let i = 0; i < take.length; i++) stem[(start + i) % stem.length] += take[i];
}

/** The drums get a channel of their own: a visitor can take their place. */
async function recordBar(tune: Tune, bar: number, sampleRate: number) {
  const step = secondsPerStep(tune);
  const barSeconds = STEPS_PER_BAR * step;
  const seconds = barSeconds + TAIL_SECONDS;
  const context = new OfflineAudioContext(3, Math.ceil(seconds * sampleRate), sampleRate);
  const desk = new MixingDesk({
    context,
    seconds,
    volume: tune.volume,
    ducks: duckTimes(tune, bar, step, Math.ceil(seconds / barSeconds)),
    echoSeconds: ECHO_STEPS * step,
  });
  for (let inBar = 0; inBar < STEPS_PER_BAR; inBar++) {
    const late = inBar % 4 === 2 ? tune.swing * 2 : inBar % 2 ? tune.swing : 0;
    tune.play(bar, inBar, (inBar + late) * step + NEVER_NOW, desk);
  }
  const recording = await context.startRendering();
  const [left, right, drums] = [0, 1, 2].map((channel) =>
    recording.getChannelData(channel),
  );
  return { music: [left, right], drums };
}

/** What still sounds after the bar ducks as well, to the drums of the bars that follow. */
function duckTimes(tune: Tune, bar: number, step: number, bars: number) {
  return Array.from({ length: bars }, (_, later) => {
    const steps = tune.ducks?.((bar + later) % tune.bars) ?? [];
    return steps.map((inBar) => (later * STEPS_PER_BAR + inBar) * step + NEVER_NOW);
  })
    .flat()
    .sort((a, b) => a - b);
}
