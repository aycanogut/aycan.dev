/** One audio context for the whole page, made on the first click: browsers want that. */
let context: AudioContext | null = null;
let output: GainNode | null = null;

export function audio() {
  if (!context || !output) {
    context = new AudioContext();
    const limiter = context.createDynamicsCompressor();
    output = context.createGain();
    output.gain.value = 0.55;
    output.connect(limiter).connect(context.destination);
  }
  // Safari also has "interrupted", after a phone call for one.
  if (context.state !== 'running') void context.resume();
  return { context, output };
}

let noise: AudioBuffer | null = null;
export function noiseBuffer({ sampleRate }: BaseAudioContext) {
  if (noise) return noise;
  noise = new AudioBuffer({ length: sampleRate * 2, sampleRate });
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  return noise;
}

interface Tone {
  from: number;
  to?: number;
  seconds: number;
  volume: number;
  type?: OscillatorType;
  /** Seconds until it's at its loudest. */
  attack?: number;
  /** Takes the edge off: only what's below this frequency is heard. */
  cutoff?: number;
  when?: number;
  into?: AudioNode;
}

/** Where a sound goes: into a node, which may be of a recording that's being made. */
function destination(into?: AudioNode) {
  if (into) return { context: into.context, output: into };
  return audio();
}

/** A tone that slides from one pitch to another while it fades. */
export function tone({
  from,
  to = from,
  seconds,
  volume,
  type = 'sine',
  attack = 0,
  cutoff,
  when = 0,
  into,
}: Tone) {
  const { context, output } = destination(into);
  const start = when || context.currentTime;
  const oscillator = new OscillatorNode(context, { type, frequency: from });
  oscillator.frequency.setValueAtTime(from, start);
  oscillator.frequency.exponentialRampToValueAtTime(to, start + seconds * 0.6);
  const gain = fade(context, start, seconds, volume, attack);
  const filter = cutoff
    ? new BiquadFilterNode(context, { type: 'lowpass', frequency: cutoff })
    : null;
  (filter ? oscillator.connect(filter) : oscillator).connect(gain).connect(output);
  oscillator.start(start);
  oscillator.stop(start + seconds);
}

interface Hiss {
  seconds: number;
  volume: number;
  type: BiquadFilterType;
  frequency: number;
  attack?: number;
  when?: number;
  into?: AudioNode;
}

/** A burst of filtered noise. */
export function hiss({
  seconds,
  volume,
  type,
  frequency,
  attack = 0,
  when = 0,
  into,
}: Hiss) {
  const { context, output } = destination(into);
  const start = when || context.currentTime;
  const source = new AudioBufferSourceNode(context, {
    buffer: noiseBuffer(context),
    loop: true,
  });
  const filter = new BiquadFilterNode(context, { type, frequency });
  source
    .connect(filter)
    .connect(fade(context, start, seconds, volume, attack))
    .connect(output);
  source.start(start, Math.random());
  source.stop(start + seconds);
}

/** Pitches of a cymbal's metal: none of them fit together. */
const METAL = [205, 304, 369, 522, 540, 800];

interface Metal {
  seconds: number;
  volume: number;
  /** 1 is a hi-hat; lower sounds like a bigger piece of metal. */
  pitch?: number;
  highpass: number;
  when?: number;
  into?: AudioNode;
}

/** The ring of something made of metal. */
export function metal({ seconds, volume, pitch = 1, highpass, when = 0, into }: Metal) {
  const { context, output } = destination(into);
  const start = when || context.currentTime;
  const filter = new BiquadFilterNode(context, { type: 'highpass', frequency: highpass });
  filter.connect(fade(context, start, seconds, volume, 0)).connect(output);
  for (const frequency of METAL) {
    const oscillator = new OscillatorNode(context, {
      type: 'square',
      frequency: frequency * pitch * 4,
    });
    oscillator.connect(filter);
    oscillator.start(start);
    oscillator.stop(start + seconds);
  }
}

function fade(
  context: BaseAudioContext,
  start: number,
  seconds: number,
  volume: number,
  attack: number,
) {
  const gain = new GainNode(context, { gain: 0 });
  gain.gain.setValueAtTime(attack ? 0 : volume, start);
  if (attack) gain.gain.linearRampToValueAtTime(volume, start + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
  return gain;
}
