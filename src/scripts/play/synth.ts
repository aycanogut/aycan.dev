/** The frequency of a note; 69 is the A of a tuning fork, and 12 make an octave. */
export const pitch = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** A lowpass that opens or closes while a note sounds: what makes a synthesizer sing. */
interface FilterSweep {
  from: number;
  to: number;
  /** How long it takes to get most of the way. */
  seconds: number;
  /** How much it stresses the frequency it's at (dB). */
  resonance?: number;
}

interface Synth {
  note: number;
  when: number;
  /** How long the key is held; `release` comes after that. */
  seconds: number;
  volume: number;
  into: AudioNode;
  type?: OscillatorType;
  /** An oscillator for each: how far it's out of tune, in hundredths of a semitone. */
  detune?: number[];
  /** How far apart the oscillators are, from 0 (all in the middle) to 1 (left and right). */
  width?: number;
  attack?: number;
  /** What's left of the volume once the first hit has faded, and how long that takes. */
  sustain?: number;
  decay?: number;
  release?: number;
  filter: FilterSweep;
  /** The note it slides up or down from. */
  slideFrom?: number;
  /** How far it wavers when it's held, in hundredths of a semitone. */
  vibrato?: number;
}

const SLIDE_SECONDS = 0.07;
const VIBRATO_FREQUENCY = 5.4;
const VIBRATO_DELAY = 0.22;
/** `setTargetAtTime` is as good as there after this many of its time constants. */
const SETTLED = 7;

/** A synthesizer's voice: a few oscillators that are slightly out of tune, and a filter. */
export function synth({
  note,
  when,
  seconds,
  volume,
  into,
  type = 'sawtooth',
  detune = [0],
  width = 0,
  attack = 0.004,
  sustain = 1,
  decay = 0.2,
  release = 0.08,
  filter: { from, to, seconds: sweep, resonance = 0 },
  slideFrom = note,
  vibrato = 0,
}: Synth) {
  const { context } = into;
  const released = when + Math.max(seconds, attack);
  const end = released + release;

  const envelope = new GainNode(context, { gain: 0 });
  envelope.gain.setValueAtTime(0, when);
  envelope.gain.linearRampToValueAtTime(volume, when + attack);
  if (sustain < 1)
    envelope.gain.setTargetAtTime(volume * sustain, when + attack, decay / 3);
  envelope.gain.setTargetAtTime(0, released, release / SETTLED);

  const filter = new BiquadFilterNode(context, {
    type: 'lowpass',
    frequency: from,
    Q: resonance,
  });
  // Worked out once for every 128 samples instead of for each: it's most of the work.
  for (const param of [filter.frequency, filter.detune, filter.Q, filter.gain])
    param.automationRate = 'k-rate';
  filter.frequency.setValueAtTime(from, when);
  filter.frequency.setTargetAtTime(to, when, sweep / 3);
  filter.connect(envelope).connect(into);

  const sides = width
    ? [-width, width].map((pan) => new StereoPannerNode(context, { pan }))
    : [filter];
  if (width) for (const side of sides) side.connect(filter);

  const waver = vibrato ? createVibrato(context, vibrato, when, end) : null;
  detune.forEach((cents, index) => {
    const oscillator = new OscillatorNode(context, {
      type,
      detune: cents,
      frequency: pitch(slideFrom),
    });
    if (slideFrom !== note) {
      oscillator.frequency.setValueAtTime(pitch(slideFrom), when);
      oscillator.frequency.exponentialRampToValueAtTime(
        pitch(note),
        when + SLIDE_SECONDS,
      );
    }
    waver?.connect(oscillator.detune);
    oscillator.connect(sides[index % sides.length]);
    // Side by side they start somewhere in their first wave, or they'd be one for a moment.
    oscillator.start(when + (width ? Math.random() / pitch(note) : 0));
    oscillator.stop(end);
  });
}

function createVibrato(
  context: BaseAudioContext,
  depth: number,
  when: number,
  end: number,
) {
  const wave = new OscillatorNode(context, { frequency: VIBRATO_FREQUENCY });
  const amount = new GainNode(context, { gain: 0 });
  amount.gain.setValueAtTime(0, when);
  amount.gain.setTargetAtTime(depth, when + VIBRATO_DELAY, 0.12);
  wave.connect(amount);
  wave.start(when);
  wave.stop(end);
  return amount;
}

interface Room {
  channels: number;
  seconds: number;
  /** How loud the echoes are after a share (0…1) of that time. */
  loudness: (share: number) => number;
  /** How much of the treble each echo keeps after that share: 1 is all of it. */
  brightness: (share: number) => number;
}

/** What a clap sounds like in a room that doesn't exist: noise that dies away. */
function createRoom(
  context: BaseAudioContext,
  { channels, seconds, loudness, brightness }: Room,
) {
  const length = Math.ceil(seconds * context.sampleRate);
  const room = new AudioBuffer({
    length,
    sampleRate: context.sampleRate,
    numberOfChannels: channels,
  });
  for (let channel = 0; channel < channels; channel++) {
    const samples = room.getChannelData(channel);
    let smooth = 0;
    for (let i = 0; i < length; i++) {
      smooth += (Math.random() * 2 - 1 - smooth) * brightness(i / length);
      samples[i] = smooth * loudness(i / length);
    }
  }
  return room;
}

/** All bars have to be in the same room, or a loop would have a seam. */
function remember(room: Room) {
  let made: AudioBuffer | null = null;
  return (context: BaseAudioContext) => {
    if (made?.sampleRate !== context.sampleRate) made = createRoom(context, room);
    return made!;
  };
}

/** A big hall: it takes two seconds until it's quiet (60 dB less), and gets duller. */
export const hall = remember({
  channels: 2,
  seconds: 2.1,
  loudness: (share) => Math.min(1, share * 60) * 10 ** (-3 * share),
  brightness: (share) => 0.6 - 0.5 * share,
});

/** The sound of the eighties: a drum in a big room, and a gate that cuts the room off. */
export const gatedRoom = remember({
  channels: 1,
  seconds: 0.27,
  loudness: (share) => (share < 0.85 ? 1 - share * 0.4 : (1 - share) * 4.4),
  brightness: () => 0.55,
});
