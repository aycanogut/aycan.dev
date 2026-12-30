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

const C_MINOR: Chord = { bass: 36, notes: [55, 60, 63, 67] };
const A_FLAT_MAJOR_7: Chord = { bass: 32, notes: [56, 60, 63, 67] };
const F_MINOR_7: Chord = { bass: 29, notes: [56, 60, 63, 65] };
const G_SUSPENDED: Chord = {
  bass: 31,
  notes: [55, 60, 62, 67],
  resolved: [55, 59, 62, 67],
};
const B_FLAT_6: Chord = { bass: 34, notes: [58, 62, 65, 67] };
const C_MINOR_7: Chord = { bass: 36, notes: [60, 63, 67, 70] };
const E_FLAT_OVER_G: Chord = { bass: 31, notes: [58, 63, 67, 70] };
const F_MINOR_9: Chord = { bass: 29, notes: [56, 60, 63, 67] };
const A_FLAT_ADD_9: Chord = { bass: 32, notes: [58, 60, 63, 68] };
const D_FLAT_MAJOR_7: Chord = { bass: 37, notes: [56, 60, 65, 68] };
const G_7: Chord = { bass: 31, notes: [55, 60, 62, 65], resolved: [55, 59, 62, 65] };

const CHASE: Theme = {
  chords: [C_MINOR, A_FLAT_MAJOR_7, F_MINOR_7, G_SUSPENDED],
  lead: [
    [
      [0, 72, 3, 67],
      [3, 75, 3, 72],
      [6, 79, 6, 75],
      [12, 77, 2, 74],
      [14, 75, 2, 72],
    ],
    [
      [0, 75, 6, 72],
      [6, 72, 6, 68],
      [12, 74, 2, 70],
      [14, 75, 2, 72],
    ],
    [
      [0, 77, 3, 72],
      [3, 80, 3, 77],
      [6, 79, 6, 75],
      [12, 77, 2, 72],
      [14, 75, 2, 72],
    ],
    [
      [0, 74, 8, 67],
      [8, 71, 8, 67],
    ],
  ],
};
const RELEASE: Theme = {
  chords: [A_FLAT_MAJOR_7, B_FLAT_6, C_MINOR_7, E_FLAT_OVER_G],
  lead: [
    [
      [0, 75, 6, 72],
      [6, 79, 6, 75],
      [12, 80, 4, 75],
    ],
    [
      [0, 77, 6, 74],
      [6, 74, 6, 70],
      [12, 70, 4, 65],
    ],
    [
      [0, 75, 6, 72],
      [6, 79, 6, 75],
      [12, 82, 4, 79],
    ],
    [
      [0, 79, 8, 75],
      [8, 75, 4, 70],
      [12, 74, 4, 70],
    ],
  ],
};
const BELOW: Theme = {
  chords: [F_MINOR_9, A_FLAT_ADD_9, D_FLAT_MAJOR_7, G_7],
  lead: [
    [
      [0, 72, 12, 68],
      [12, 74, 4, 70],
    ],
    [
      [0, 75, 10, 72],
      [10, 70, 6, 68],
    ],
    [
      [0, 77, 8, 72],
      [8, 80, 8, 77],
    ],
    [
      [0, 79, 8, 74],
      [8, 77, 8, 74],
    ],
  ],
};

interface Section {
  theme: Theme;
  lead: 'none' | 'one' | 'two voices';
  /** Chords that are hit off the beat. */
  hasStabs: boolean;
  /** How far the filters are open at first and at last: 1 is all the way. */
  brightness: [from: number, to: number];
  beat: 'none' | 'kick' | 'all';
  /** Ends with a run down the toms. */
  hasFill?: boolean;
}

const SECTIONS: Section[] = [
  {
    theme: CHASE,
    lead: 'none',
    hasStabs: false,
    brightness: [0.1, 0.8],
    beat: 'kick',
    hasFill: true,
  },
  { theme: CHASE, lead: 'none', hasStabs: true, brightness: [0.8, 0.8], beat: 'all' },
  { theme: CHASE, lead: 'one', hasStabs: false, brightness: [0.8, 0.9], beat: 'all' },
  {
    theme: RELEASE,
    lead: 'one',
    hasStabs: true,
    brightness: [1, 1],
    beat: 'all',
    hasFill: true,
  },
  {
    theme: BELOW,
    lead: 'one',
    hasStabs: false,
    brightness: [0.3, 0.8],
    beat: 'none',
    hasFill: true,
  },
  { theme: CHASE, lead: 'two voices', hasStabs: true, brightness: [0.9, 1], beat: 'all' },
  {
    theme: RELEASE,
    lead: 'two voices',
    hasStabs: true,
    brightness: [1, 1],
    beat: 'all',
    hasFill: true,
  },
];

const BEATS_PER_MINUTE = 118;
const STEP_SECONDS = 60 / BEATS_PER_MINUTE / 4;
const KICKS = [0, 4, 8, 12];
const SNARES = [4, 12];
const STABS = [3, 6, 11, 14];
/** Together with the last two chords. */
const TOMS = [11, 14];
/** Which of the chord's notes the arpeggio plays: three against four, so that it moves on. */
const ARPEGGIO = [0, 1, 3, 0, 1, 3, 0, 1, 3, 0, 1, 3, 2, 3, 1, 2];
const FILL: Record<number, string> = {
  8: 'tom1',
  10: 'tom1',
  11: 'tom2',
  12: 'tom2',
  14: 'floor',
  15: 'floor',
};

const sectionAt = (bar: number) => SECTIONS[Math.floor(bar / BARS_PER_SECTION)];

/** Runs in sixteenths, with an octave on every "and". */
function playBass(
  root: number,
  step: number,
  brightness: number,
  when: number,
  desk: MixingDesk,
) {
  const into = desk.strip({ isDucking: true });
  const isHigh = step % 4 === 2;
  const seconds = STEP_SECONDS * 0.72;
  synth({
    note: isHigh ? root + 12 : root,
    when,
    seconds,
    volume: (isHigh ? 0.09 : 0.1) * (0.5 + 0.5 * brightness),
    into,
    detune: [-8, 8],
    sustain: 0.5,
    decay: 0.12,
    release: 0.04,
    filter: { from: 500 + 1500 * brightness, to: 240, seconds: 0.13, resonance: 7 },
  });
  if (!isHigh)
    synth({
      note: root,
      when,
      seconds,
      volume: 0.07,
      into,
      type: 'sine',
      release: 0.04,
      filter: { from: 900, to: 900, seconds: 1 },
    });
}

function playPad(
  notes: number[],
  steps: number,
  brightness: number,
  when: number,
  desk: MixingDesk,
) {
  const into = desk.strip({ isDucking: true, hall: 0.4 });
  for (const note of notes)
    synth({
      note,
      when,
      seconds: steps * STEP_SECONDS,
      volume: 0.034,
      into,
      detune: [-13, 12, -5, 6],
      width: 0.95,
      attack: 0.09,
      release: 0.35,
      filter: { from: 420, to: 600 + 900 * brightness, seconds: 1.6 },
    });
}

function playStab(notes: number[], brightness: number, when: number, desk: MixingDesk) {
  const into = desk.strip({ isDucking: true, echo: 0.2, hall: 0.35 });
  for (const note of notes)
    synth({
      note,
      when,
      seconds: 0.09,
      volume: 0.04,
      into,
      detune: [-9, 9],
      width: 0.7,
      sustain: 0.4,
      decay: 0.12,
      release: 0.12,
      filter: { from: 2600 * brightness, to: 600, seconds: 0.18, resonance: 3 },
    });
}

function playArpeggio(
  note: number,
  step: number,
  brightness: number,
  when: number,
  desk: MixingDesk,
) {
  synth({
    note,
    when,
    seconds: 0.05,
    volume: 0.05 * brightness,
    into: desk.strip({
      isDucking: true,
      pan: step % 2 ? -0.6 : 0.6,
      echo: 0.35,
      hall: 0.1,
    }),
    type: 'square',
    sustain: 0.2,
    decay: 0.09,
    release: 0.09,
    filter: { from: 500 + 2300 * brightness, to: 450, seconds: 0.12, resonance: 6 },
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
    seconds: steps * STEP_SECONDS * 0.94,
    volume,
    into: desk.strip({ echo: 0.32, hall: 0.25 }),
    detune: [-9, 0, 9],
    attack: 0.012,
    sustain: 0.7,
    decay: 0.4,
    release: 0.14,
    vibrato: 13,
    filter: { from: 3000, to: 1500, seconds: 0.4, resonance: 3 },
  });
}

function playDrums(
  { beat, hasFill }: Section,
  inSection: number,
  step: number,
  when: number,
  desk: MixingDesk,
) {
  const isLast = inSection === BARS_PER_SECTION - 1;
  const tom = hasFill && isLast ? FILL[step] : undefined;
  if (tom) {
    pad(tom).play(0.55, when, desk.drums);
    pad(tom).play(0.3, when, desk.gated);
  }
  if (inSection === 0 && step === 0 && beat !== 'kick')
    pad('crash').play(0.4, when, desk.drums);
  if (beat === 'none') return;
  if (KICKS.includes(step)) pad('kick').play(0.65, when, desk.drums);
  if (step % 4 === 2 && (beat === 'all' || inSection > 1))
    pad('hat').play(0.75, when, desk.drums);
  if (beat === 'kick') return;
  if (step % 2) pad('hat').play(0.22, when, desk.drums);
  if (SNARES.includes(step) && !tom) {
    pad('snare').play(0.42, when, desk.drums);
    pad('snare').play(0.36, when, desk.gated);
  }
  if (inSection % 2 && !(hasFill && isLast) && TOMS.includes(step))
    pad('tom1').play(0.45, when, desk.drums);
}

/** Faster and darker, in C minor: a bass that never stops, and a kick on every beat. */
export const neonUndertow: Tune = {
  title: 'Neon undertow',
  colors: { ground: '#2b1d5c', ring: '#ff5fa8' },
  beatsPerMinute: BEATS_PER_MINUTE,
  bars: SECTIONS.length * BARS_PER_SECTION,
  swing: 0,
  volume: { music: 1.45, drums: 1.1 },
  ducks: (bar) => (sectionAt(bar).beat === 'none' ? [] : KICKS),
  play(bar, step, when, desk) {
    const section = sectionAt(bar);
    const inSection = bar % BARS_PER_SECTION;
    const { theme, beat, hasStabs } = section;
    const chord = theme.chords[inSection];
    const notes = notesAt(chord, step);
    const brightness = between(section.brightness, inSection, step);

    if (step === 0) playPad(notes, chord.resolved ? 8 : 16, brightness, when, desk);
    if (step === 8 && chord.resolved) playPad(notes, 8, brightness, when, desk);
    if (beat !== 'none' || step % 4 === 0)
      playBass(chord.bass, step, brightness, when, desk);
    if (hasStabs && STABS.includes(step)) playStab(notes, brightness, when, desk);
    playArpeggio(notes[ARPEGGIO[step]] + 12, step, brightness, when, desk);
    const lead = section.lead === 'none' ? null : leadAt(theme.lead[inSection], step);
    if (lead) playLead(lead.note, lead.noteBefore, lead.steps, 0.08, when, desk);
    if (lead && section.lead === 'two voices')
      playLead(lead.harmony, lead.harmonyBefore, lead.steps, 0.04, when, desk);
    playDrums(section, inSection, step, when, desk);
  },
};
