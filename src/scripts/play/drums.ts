import { hiss, metal, tone } from './audio';

export interface Pad {
  id: string;
  label: string;
  key: string;
  color: string;
  play(volume?: number, when?: number, into?: AudioNode): void;
}

type Sound = (volume: number, when: number, into?: AudioNode) => void;

/** No two hits on a drum are quite the same: a little louder or softer, higher or lower. */
const about = (value: number, share = 0.02) =>
  value * (1 + (Math.random() * 2 - 1) * share);
const humanly =
  (sound: Sound) =>
  (volume = 1, when = 0, into?: AudioNode) =>
    sound(about(volume, 0.08), when, into);

const tom = (pitch: number) =>
  humanly((volume, when, into) => {
    const from = about(pitch);
    tone({ from: from * 1.7, to: from, seconds: 0.5, volume: 0.6 * volume, when, into });
    tone({
      from: from * 2.6,
      to: from * 1.6,
      seconds: 0.16,
      volume: 0.16 * volume,
      type: 'triangle',
      when,
      into,
    });
    hiss({
      seconds: 0.04,
      volume: 0.22 * volume,
      type: 'bandpass',
      frequency: 1500,
      when,
      into,
    });
  });

/**
 * Row by row, as the drummer sees them. The keys lie on the keyboard like the drums in the
 * room: cymbals on top, what the left hand plays on the left, and the foot on the space bar.
 */
export const PADS: Pad[] = [
  {
    id: 'crash',
    label: 'Crash',
    key: 'r',
    color: '#ffd76a',
    play: humanly((volume, when, into) => {
      metal({
        seconds: 1.9,
        volume: 0.045 * volume,
        pitch: about(0.82),
        highpass: 4600,
        when,
        into,
      });
      hiss({
        seconds: 1.7,
        volume: 0.2 * volume,
        type: 'highpass',
        frequency: 5200,
        when,
        into,
      });
      hiss({
        seconds: 0.16,
        volume: 0.22 * volume,
        type: 'bandpass',
        frequency: 3200,
        when,
        into,
      });
    }),
  },
  {
    id: 'ride',
    label: 'Ride',
    key: 'u',
    color: '#ffd76a',
    play: humanly((volume, when, into) => {
      metal({
        seconds: 1.1,
        volume: 0.035 * volume,
        pitch: about(1.25),
        highpass: 7600,
        when,
        into,
      });
      tone({
        from: about(3420),
        seconds: 0.5,
        volume: 0.035 * volume,
        type: 'triangle',
        when,
        into,
      });
      hiss({
        seconds: 0.03,
        volume: 0.16 * volume,
        type: 'highpass',
        frequency: 6000,
        when,
        into,
      });
    }),
  },
  {
    id: 'hat',
    label: 'Hi-hat',
    key: 'd',
    color: '#dfe4ff',
    play: humanly((volume, when, into) => {
      metal({
        seconds: about(0.075, 0.2),
        volume: 0.075 * volume,
        pitch: about(1),
        highpass: 7200,
        when,
        into,
      });
      hiss({
        seconds: 0.05,
        volume: 0.2 * volume,
        type: 'highpass',
        frequency: 8500,
        when,
        into,
      });
    }),
  },
  { id: 'tom1', label: 'High tom', key: 'g', color: '#3fd6c6', play: tom(158) },
  { id: 'tom2', label: 'Low tom', key: 'h', color: '#ff5fa8', play: tom(116) },
  {
    id: 'snare',
    label: 'Snare',
    key: 'v',
    color: '#ff9a3c',
    play: humanly((volume, when, into) => {
      const pitch = about(186);
      tone({
        from: pitch * 1.5,
        to: pitch,
        seconds: 0.16,
        volume: 0.42 * volume,
        type: 'triangle',
        when,
        into,
      });
      tone({
        from: pitch * 2.3,
        to: pitch * 1.8,
        seconds: 0.09,
        volume: 0.2 * volume,
        when,
        into,
      });
      hiss({
        seconds: 0.21,
        volume: 0.38 * volume,
        type: 'highpass',
        frequency: 1900,
        when,
        into,
      });
      hiss({
        seconds: 0.03,
        volume: 0.35 * volume,
        type: 'bandpass',
        frequency: 3600,
        when,
        into,
      });
    }),
  },
  { id: 'floor', label: 'Floor tom', key: 'n', color: '#b79cff', play: tom(80) },
  {
    id: 'kick',
    label: 'Kick',
    key: ' ',
    color: '#ffe14d',
    play: humanly((volume, when, into) => {
      tone({ from: 185, to: 47, seconds: 0.4, volume: 0.95 * volume, when, into });
      tone({
        from: 420,
        to: 60,
        seconds: 0.07,
        volume: 0.4 * volume,
        type: 'triangle',
        when,
        into,
      });
      hiss({
        seconds: 0.015,
        volume: 0.25 * volume,
        type: 'bandpass',
        frequency: 3400,
        when,
        into,
      });
    }),
  },
];

export const pad = (id: string) => PADS.find((candidate) => candidate.id === id)!;
