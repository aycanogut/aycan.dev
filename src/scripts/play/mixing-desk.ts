import { gatedRoom, hall } from './synth';

/** How quiet the music gets when the kick makes it duck, and how quickly it's back. */
const DUCKED = 0.32;
const DUCK_SECONDS = 0.004;
const DUCK_HOLD = 0.03;
const DUCK_RECOVERY = 0.085;
/** The end of a recording is faded out, whatever is still echoing there. */
const FADE_SECONDS = 0.3;
/** How much of an echo comes back as the next one. */
const ECHO_FEEDBACK = 0.42;

interface Recording {
  context: OfflineAudioContext;
  seconds: number;
  volume: { music: number; drums: number };
  /** When the kick makes the music duck. */
  ducks: number[];
  /** Between an echo and the next one. */
  echoSeconds: number;
}

/** What happens to a sound before it's in the music. */
interface Strip {
  /** From -1 (left) to 1 (right). */
  pan?: number;
  /** Makes way for the kick. */
  isDucking?: boolean;
  /** How much of it goes to the echo, and to the hall. */
  echo?: number;
  hall?: number;
}

/**
 * Where the sounds of a recording come together: the music in stereo on the first two
 * channels, and the drums on the third. Effects are only there once something uses them.
 *
 * Every bar is recorded on a desk of its own, with the end of the one before mixed in
 * later. That only fits together because all effects do the same to a sum as to its parts:
 * no compressors or distortion here, and ducking that follows the tune's time.
 */
export class MixingDesk {
  readonly music: GainNode;
  readonly drums: GainNode;
  private context: OfflineAudioContext;
  private duckingBus: GainNode | null = null;
  private echoBus: AudioNode | null = null;
  private hallBus: AudioNode | null = null;
  private gatedBus: AudioNode | null = null;
  private strips = new Map<string, AudioNode>();

  constructor(private recording: Recording) {
    const { context, volume, seconds } = recording;
    this.context = context;
    this.music = new GainNode(context, {
      gain: volume.music,
      channelCount: 2,
      channelCountMode: 'explicit',
    });
    this.drums = new GainNode(context, {
      gain: volume.drums,
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    const sides = new ChannelSplitterNode(context, { numberOfOutputs: 2 });
    const channels = new ChannelMergerNode(context, { numberOfInputs: 3 });
    this.music.connect(sides);
    sides.connect(channels, 0, 0);
    sides.connect(channels, 1, 1);
    this.drums.connect(channels, 0, 2);
    const ending = new GainNode(context);
    ending.gain.setValueAtTime(1, seconds - FADE_SECONDS);
    ending.gain.linearRampToValueAtTime(0, seconds);
    channels.connect(ending).connect(context.destination);
  }

  /** A way into the music. All that want the same share one: each takes time to record. */
  strip(settings: Strip) {
    const key = JSON.stringify(settings);
    if (!this.strips.has(key)) this.strips.set(key, this.createStrip(settings));
    return this.strips.get(key)!;
  }

  private createStrip({ pan = 0, isDucking = false, echo = 0, hall: reverb = 0 }: Strip) {
    const input = new StereoPannerNode(this.context, { pan });
    input.connect(isDucking ? this.ducking : this.music);
    if (echo)
      input.connect(new GainNode(this.context, { gain: echo })).connect(this.echo);
    if (reverb)
      input.connect(new GainNode(this.context, { gain: reverb })).connect(this.hall);
    return input;
  }

  /** The room that's cut off, for the drums. */
  get gated() {
    if (!this.gatedBus) {
      this.gatedBus = new ConvolverNode(this.context, {
        buffer: gatedRoom(this.context),
      });
      const rumble = new BiquadFilterNode(this.context, {
        type: 'highpass',
        frequency: 240,
      });
      this.gatedBus.connect(rumble).connect(this.drums);
    }
    return this.gatedBus;
  }

  private get ducking() {
    if (!this.duckingBus) {
      this.duckingBus = new GainNode(this.context);
      for (const when of this.recording.ducks) {
        this.duckingBus.gain.setTargetAtTime(DUCKED, when, DUCK_SECONDS);
        this.duckingBus.gain.setTargetAtTime(1, when + DUCK_HOLD, DUCK_RECOVERY);
      }
      this.duckingBus.connect(this.music);
    }
    return this.duckingBus;
  }

  /** Echoes that jump from one side to the other. */
  private get echo() {
    if (!this.echoBus) {
      const { context } = this;
      const delayTime = this.recording.echoSeconds;
      const input = new BiquadFilterNode(context, {
        type: 'lowpass',
        frequency: 2600,
        channelCount: 1,
        channelCountMode: 'explicit',
      });
      const bass = new BiquadFilterNode(context, { type: 'highpass', frequency: 320 });
      const sides = new ChannelMergerNode(context, { numberOfInputs: 2 });
      const [left, right] = [0, 1].map(
        () => new DelayNode(context, { delayTime, maxDelayTime: delayTime + 0.1 }),
      );
      input.connect(bass).connect(left);
      for (const [index, side, other] of [
        [0, left, right],
        [1, right, left],
      ] as const) {
        side.connect(sides, 0, index);
        side.connect(new GainNode(context, { gain: ECHO_FEEDBACK })).connect(other);
      }
      sides.connect(this.ducking);
      this.echoBus = input;
    }
    return this.echoBus;
  }

  private get hall() {
    if (!this.hallBus) {
      const bass = new BiquadFilterNode(this.context, {
        type: 'highpass',
        frequency: 280,
      });
      bass
        .connect(new ConvolverNode(this.context, { buffer: hall(this.context) }))
        .connect(this.ducking);
      this.hallBus = bass;
    }
    return this.hallBus;
  }
}
