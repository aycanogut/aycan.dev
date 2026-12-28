/** How the songs are written down. All notes are MIDI numbers: 60 is the middle C. */

export const BARS_PER_SECTION = 4;

export interface Chord {
  bass: number;
  notes: number[];
  /** What it turns into halfway through the bar. */
  resolved?: number[];
}

/** On which step it starts, for how many it's held, and a second voice that goes with it. */
export type LeadNote = [step: number, note: number, steps: number, harmony: number];

/** Four bars of chords, and the melody that belongs to them. */
export interface Theme {
  chords: Chord[];
  lead: LeadNote[][];
}

/** The melody's note that starts on a step, and the one it slides there from. */
export function leadAt(line: LeadNote[], step: number) {
  const index = line.findIndex(([start]) => start === step);
  if (index < 0) return null;
  const [, note, steps, harmony] = line[index];
  const [, noteBefore, , harmonyBefore] = line[index - 1] ?? line[index];
  return { note, steps, harmony, noteBefore, harmonyBefore };
}

/** The chord as it is on a step. */
export const notesAt = ({ notes, resolved }: Chord, step: number) =>
  resolved && step >= 8 ? resolved : notes;

/** What a value that goes from one to another over a section is on a step. */
export function between(
  [from, to]: [from: number, to: number],
  inSection: number,
  step: number,
) {
  return from + (to - from) * ((inSection + step / 16) / BARS_PER_SECTION);
}
