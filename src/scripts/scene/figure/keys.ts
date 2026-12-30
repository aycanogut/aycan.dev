import type { Side } from './rig';

/** The thumb, next to the fingers 0 (index) to 3 (little). */
export const THUMB = 4;

/** One key press: which finger does it, and how far its hand moves over for it (metres). */
export interface KeyPress {
  side: Side;
  finger: number;
  x: number;
  z: number;
}

/** A QWERTY keyboard from back to front, without and with shift. */
const ROWS = [
  ['1234567890-=', '!@#$%^&*()_+'],
  ['qwertyuiop[]\\', 'QWERTYUIOP{}|'],
  ["asdfghjkl;'\n", 'ASDFGHJKL:"'],
  ['zxcvbnm,./', 'ZXCVBNM<>?'],
];
const HOME_ROW = 2;
/** The finger for every column from left to right, and the columns they rest on. */
const FINGER_OF_COLUMN = [3, 2, 1, 0, 0, 0, 0, 1, 2, 3, 3, 3, 3];
const HOME_COLUMNS = { L: [3, 2, 1, 0], R: [6, 7, 8, 9] };

/** Fingers do most of the reaching; the hand follows by this much per key (metres). */
const HAND_STEP = 0.009;

function keyAt(column: number, row: number): KeyPress {
  const side = column < 5 ? 'L' : 'R';
  const finger = FINGER_OF_COLUMN[column];
  return {
    side,
    finger,
    x: (column - HOME_COLUMNS[side][finger]) * HAND_STEP,
    z: (row - HOME_ROW) * HAND_STEP,
  };
}

const KEYS = new Map<string, KeyPress>();
ROWS.forEach((variants, row) => {
  for (const characters of variants)
    [...characters].forEach((character, column) =>
      KEYS.set(character, keyAt(column, row)),
    );
});
/** The right little finger, at the far corner of the keyboard. */
export const BACKSPACE: KeyPress = { side: 'R', finger: 3, x: 0.077, z: -0.056 };
KEYS.set('\b', BACKSPACE);
/** Where the Turkish letters are on a Turkish keyboard. */
['ğ[', 'ü]', 'ş;', "i'", 'ö,', 'ç.', 'ıi'].forEach(([letter, key]) => {
  const press = KEYS.get(key)!;
  if (letter !== 'i') KEYS.set(letter, press);
  KEYS.set(letter.toLocaleUpperCase('tr'), press);
});
const SPACE: KeyPress = { side: 'R', finger: THUMB, x: 0, z: 0 };

/** How a touch typist types `character`. Anything unusual counts as a space. */
export const keyFor = (character: string) => KEYS.get(character) ?? SPACE;
