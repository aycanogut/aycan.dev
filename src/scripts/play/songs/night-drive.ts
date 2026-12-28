import { pad } from '../drums';
import type { MixingDesk } from '../mixing-desk';
import { synth } from '../synth';
import type { Tune } from '../tunes';
import {
  BARS_PER_SECTION,
  between,
  type Chord,
  leadAt,
  notesAt,
  type Theme,
} from './score';

const B_FLAT_MAJOR_7: Chord = { bass: 34, notes: [58, 62, 65, 69] };
const C_6: Chord = { bass: 36, notes: [60, 64, 67, 69] };
const D_MINOR_7: Chord = { bass: 38, notes: [60, 65, 69, 72] };
const A_MINOR_7: Chord = { bass: 33, notes: [60, 64, 67, 72] };
const F_OVER_A: Chord = { bass: 33, notes: [60, 65, 69, 72] };
const G_MINOR_9: Chord = { bass: 31, notes: [58, 62, 65, 69] };
const D_MINOR_OVER_F: Chord = { bass: 29, notes: [60, 62, 65, 69] };
const E_FLAT_MAJOR_7: Chord = { bass: 39, notes: [58, 62, 67, 70] };
const A_7: Chord = { bass: 33, notes: [62, 64, 67, 69], resolved: [61, 64, 67, 69] };

const HOOK: Theme = {
  chords: [B_FLAT_MAJOR_7, C_6, D_MINOR_7, A_MINOR_7],
  lead: [
    [
      [0, 74, 6, 70],
      [6, 77, 6, 74],
      [12, 76, 4, 72],
    ],
    [
      [0, 79, 6, 76],
      [6, 76, 6, 72],
      [12, 72, 4, 67],
    ],
    [
      [0, 77, 6, 74],
      [6, 76, 4, 72],
      [10, 74, 6, 69],
    ],
    [
      [0, 72, 6, 69],
      [6, 69, 8, 64],
    ],
  ],
};
const ANSWER: Theme = {
  chords: [B_FLAT_MAJOR_7, C_6, F_OVER_A, A_7],
  lead: [
    [
      [0, 74, 6, 70],
      [6, 77, 6, 74],
      [12, 79, 4, 74],
    ],
    [
      [0, 81, 6, 76],
      [6, 79, 6, 76],
      [12, 76, 4, 72],
    ],
    [
      [0, 77, 10, 72],
      [10, 79, 2, 74],
      [12, 81, 4, 77],
    ],
    [
      [0, 74, 8, 69],
      [8, 73, 8, 69],
    ],
  ],
};
const BREAKDOWN: Theme = {
  chords: [G_MINOR_9, D_MINOR_OVER_F, E_FLAT_MAJOR_7, A_7],
  lead: [
    [
      [0, 74, 12, 70],
      [12, 77, 4, 74],
    ],
    [
      [0, 81, 12, 77],
      [12, 79, 4, 74],
    ],
    [
      [0, 79, 10, 74],
      [10, 77, 6, 74],
    ],
    [
      [0, 74, 8, 69],
      [8, 73, 8, 69],
    ],
  ],
};

interface Section {
  theme: Theme;
  lead: 'none' | 'one' | 'two voices';
  /** How loud the arpeggio is, and how far the filters are open, at first and at last. */
  arpeggio: [from: number, to: number];
  brightness: [from: number, to: number];
  beat: 'none' | 'kick' | 'all';
  /** Ends with a run down the toms. */
  hasFill?: boolean;
}

const SECTIONS: Section[] = [
  {
    theme: HOOK,
    lead: 'none',
    arpeggio: [0, 0.8],
    brightness: [0.2, 0.7],
    beat: 'kick',
    hasFill: true,
  },
  {
    theme: HOOK,
    lead: 'one',
    arpeggio: [0.7, 0.7],
    brightness: [0.75, 0.85],
    beat: 'all',
  },
  {
    theme: ANSWER,
    lead: 'one',
    arpeggio: [0.8, 0.8],
    brightness: [0.85, 1],
    beat: 'all',
  },
  {
    theme: BREAKDOWN,
    lead: 'one',
    arpeggio: [1, 1.1],
    brightness: [0.35, 0.8],
    beat: 'none',
    hasFill: true,
  },
  {
    theme: HOOK,
    lead: 'two voices',
    arpeggio: [0.8, 0.8],
    brightness: [1, 1],
    beat: 'all',
  },
  {
    theme: ANSWER,
    lead: 'two voices',
    arpeggio: [0.8, 0.8],
    brightness: [1, 1],
    beat: 'all',
    hasFill: true,
  },
];

const BEATS_PER_MINUTE = 100;
const STEP_SECONDS = 60 / BEATS_PER_MINUTE / 4;
const KICKS = [0, 8, 10];
const SNARES = [4, 12];
/** Which of the chord's notes the arpeggio plays on every step. */
const ARPEGGIO = [0, 2, 1, 3, 2, 1, 3, 2, 0, 3, 1, 2, 3, 1, 2, 3];
const FILL: Record<number, string> = {
  10: 'tom1',
  11: 'tom1',
  12: 'tom2',
  13: 'tom2',
  14: 'floor',
  15: 'floor',
};

const sectionAt = (bar: number) => SECTIONS[Math.floor(bar / BARS_PER_SECTION)];

/** Jumps up and down an octave: two saws, and a sine for the weight of the low ones. */
function playBass(
  root: number,
  isHigh: boolean,
  brightness: number,
  when: number,
  desk: MixingDesk,
) {
  const into = desk.strip({ isDucking: true });
  const seconds = STEP_SECONDS * 1.4;
  synth({
    note: isHigh ? root + 12 : root,
    when,
    seconds,
    volume: (isHigh ? 0.1 : 0.13) * (0.5 + 0.5 * brightness),
    into,
    detune: [-6, 6],
    sustain: 0.6,
    release: 0.06,
    filter: { from: 300 + 1200 * brightness, to: 260, seconds: 0.2, resonance: 4 },
  });
  if (!isHigh)
    synth({
      note: root,
      when,
      seconds,
      volume: 0.1,
      into,
      type: 'sine',
      filter: { from: 900, to: 900, seconds: 1 },
    });
}

/** The same bass, but it only breathes. */
function holdBass(root: number, steps: number, when: number, desk: MixingDesk) {
  synth({
    note: root,
    when,
    seconds: steps * STEP_SECONDS,
    volume: 0.08,
    into: desk.strip({ isDucking: true }),
    detune: [-6, 6],
    attack: 0.06,
    sustain: 0.7,
    decay: 1,
    release: 0.15,
    filter: { from: 240, to: 420, seconds: 0.8 },
  });
}

/** A wide carpet of saws that slowly opens. */
function playPad(
  notes: number[],
  steps: number,
  brightness: number,
  when: number,
  desk: MixingDesk,
) {
  const into = desk.strip({ isDucking: true, hall: 0.45 });
  for (const note of notes)
    synth({
      note,
      when,
      seconds: steps * STEP_SECONDS,
      volume: 0.03,
      into,
      detune: [-11, 9, -4, 5],
      width: 0.9,
      attack: 0.16,
      release: 0.5,
      filter: { from: 500, to: 900 + 900 * brightness, seconds: 2.2 },
    });
}

function playArpeggio(
  note: number,
  step: number,
  volume: number,
  brightness: number,
  when: number,
  desk: MixingDesk,
) {
  synth({
    note,
    when,
    seconds: 0.09,
    volume: volume * (step % 4 ? 0.045 : 0.06),
    into: desk.strip({
      isDucking: true,
      pan: step % 2 ? 0.45 : -0.45,
      echo: 0.4,
      hall: 0.15,
    }),
    detune: [-5, 5],
    sustain: 0.2,
    decay: 0.14,
    release: 0.12,
    filter: { from: 600 + 2800 * brightness, to: 500, seconds: 0.16, resonance: 5 },
  });
}

function playLead(
  note: number,
  slideFrom: number,
  steps: number,
  volume: number,
  when: number,
  desk: MixingDesk,
) {
  synth({
    note,
    slideFrom,
    when,
    seconds: steps * STEP_SECONDS,
    volume,
    into: desk.strip({ echo: 0.35, hall: 0.3 }),
    detune: [-7, 7],
    attack: 0.02,
    sustain: 0.75,
    decay: 0.5,
    release: 0.18,
    vibrato: 11,
    filter: { from: 2900, to: 1700, seconds: 0.5, resonance: 2 },
  });
}

function playDrums(
  { beat, hasFill }: Section,
  inSection: number,
  step: number,
  when: number,
  desk: MixingDesk,
) {
  const tom = hasFill && inSection === BARS_PER_SECTION - 1 ? FILL[step] : undefined;
  if (tom) {
    pad(tom).play(0.55, when, desk.drums);
    pad(tom).play(0.3, when, desk.gated);
  }
  if (inSection === 0 && step === 0 && beat !== 'kick')
    pad('crash').play(0.4, when, desk.drums);
  if (beat === 'none') return;
  if (KICKS.includes(step)) pad('kick').play(step === 10 ? 0.5 : 0.65, when, desk.drums);
  if (step % 2 === 0 && (beat === 'all' || inSection > 1))
    pad('hat').play(step % 4 ? 0.6 : 0.35, when, desk.drums);
  if (beat === 'kick') return;
  if (step % 2) pad('hat').play(0.18, when, desk.drums);
  if (SNARES.includes(step) && !tom) {
    pad('snare').play(0.42, when, desk.drums);
    pad('snare').play(0.4, when, desk.gated);
  }
}

/** Warm and wide, in D minor. */
export const nightDrive: Tune = {
  title: 'Night drive',
  colors: { ground: '#a82f2c', ring: '#c98f2a' },
  beatsPerMinute: BEATS_PER_MINUTE,
  bars: SECTIONS.length * BARS_PER_SECTION,
  swing: 0,
  volume: { music: 1.5, drums: 1.3 },
  /** With the snare as well: the music breathes on every beat. */
  ducks: (bar) => (sectionAt(bar).beat === 'none' ? [] : [...KICKS, ...SNARES]),
  play(bar, step, when, desk) {
    const section = sectionAt(bar);
    const inSection = bar % BARS_PER_SECTION;
    const { theme, beat } = section;
    const brightness = between(section.brightness, inSection, step);
    const chord = theme.chords[inSection];
    const notes = notesAt(chord, step);

    if (step === 0) playPad(notes, chord.resolved ? 8 : 16, brightness, when, desk);
    if (step === 8 && chord.resolved) playPad(notes, 8, brightness, when, desk);
    if (beat === 'none' && step % 8 === 0) holdBass(chord.bass, 7.5, when, desk);
    if (beat !== 'none' && step % 2 === 0)
      playBass(chord.bass, step % 4 === 2, brightness, when, desk);
    playArpeggio(
      notes[ARPEGGIO[step]] + 12,
      step,
      between(section.arpeggio, inSection, step),
      brightness,
      when,
      desk,
    );
    const lead = section.lead === 'none' ? null : leadAt(theme.lead[inSection], step);
    if (lead) playLead(lead.note, lead.noteBefore, lead.steps, 0.075, when, desk);
    if (lead && section.lead === 'two voices')
      playLead(lead.harmony, lead.harmonyBefore, lead.steps, 0.04, when, desk);
    playDrums(section, inSection, step, when, desk);
  },
};
