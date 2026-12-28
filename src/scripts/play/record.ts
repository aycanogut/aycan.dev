import { audio } from './audio';
import { Pressing, TUNES } from './tunes';
import platterUrl from './platter-worklet.js?url&no-inline';

const TURNS_PER_SECOND = 33.3 / 60;
/** A record is only changed once it has almost stopped (milliseconds). */
const BRAKING_TIME = 380;

/** Where the needle is, as last heard from the platter. */
interface Report {
  position: number;
  speed: number;
  time: number;
}

/** The turntable, with one of the records on it. */
export class RecordPlayer {
  playing = false;
  /** Which of the `TUNES` is on it. */
  current = 0;
  /** Called when it's switched on or off, or gets another record. */
  onChange: () => void = () => {};
  private platter: AudioWorkletNode | null = null;
  private setup: Promise<AudioWorkletNode> | null = null;
  private pressings = new Map<number, Pressing>();
  private sampleRate = 44100;
  private analyser: AnalyserNode | null = null;
  private samples = new Float32Array(512);
  private report: Report = { position: 0, speed: 0, time: 0 };
  private handPosition = 0;
  private isDrumless = false;
  private changes = 0;
  /** Which record the platter has, while `current` may still be on its way. */
  private onPlatter: number | null = null;
  /** How often the platter's code couldn't be loaded. */
  private failures = 0;

  get tune() {
    return TUNES[this.current];
  }

  /** Leaves the drums to the visitor. */
  get withoutDrums() {
    return this.isDrumless;
  }

  set withoutDrums(isDrumless: boolean) {
    this.isDrumless = isDrumless;
    this.platter?.port.postMessage({ drums: !isDrumless });
  }

  toggle() {
    if (this.playing) this.stop();
    else this.start();
  }

  start() {
    if (this.playing) return;
    this.switchMotor(true);
  }

  stop() {
    if (!this.playing) return;
    this.switchMotor(false);
  }

  /** Takes the record off and puts another one on. */
  async change(index: number) {
    if (index === this.current) return;
    const change = ++this.changes;
    this.current = (index + TUNES.length) % TUNES.length;
    this.onChange();
    if (!this.platter) return;
    this.platter.port.postMessage({ motor: { on: false } });
    await Promise.all([
      this.pressed(this.current).isPlayable,
      wait(this.playing ? BRAKING_TIME : 0),
    ]);
    if (change !== this.changes) return;
    await this.putOn();
    this.platter.port.postMessage({ motor: { on: this.playing } });
  }

  /** Puts a record on without playing it. That takes a moment, which `startAt` hasn't got. */
  async prepare(index: number) {
    const change = ++this.changes;
    this.current = index;
    this.onChange();
    await Promise.all([
      this.turntable(),
      this.pressed(index).isPlayable,
      wait(this.speed ? BRAKING_TIME : 0),
    ]);
    if (change === this.changes && this.onPlatter !== index) await this.putOn();
  }

  /** Plays a record from its start, at a time of the audio clock. */
  async startAt(index: number, time: number) {
    this.changes++;
    this.current = index;
    this.playing = true;
    this.onChange();
    if (this.onPlatter !== index) await this.putOn();
    this.platter?.port.postMessage({ motor: { on: true, at: time } });
    this.report = { ...this.report, position: 0, speed: 0 };
  }

  // ——— A hand on the record ———

  grab() {
    this.handPosition = this.position;
    this.tell(() => ({ hand: this.handPosition }));
  }

  /** Turns the record by an angle, clockwise: the way it plays. */
  turn(angle: number) {
    this.handPosition += (angle / (Math.PI * 2) / TURNS_PER_SECOND) * this.sampleRate;
    this.platter?.port.postMessage({ hand: this.handPosition });
  }

  letGo() {
    this.tell(() => ({ hand: null }));
  }

  // ——— What it's doing ———

  /** How far it has turned, clockwise, in radians. */
  get angle() {
    return (this.position / this.sampleRate) * TURNS_PER_SECOND * Math.PI * 2;
  }

  /** 1 is as fast as it should be; below 0 it runs backwards. */
  get speed() {
    return this.report.speed;
  }

  /** How loud it is right now, 0…1. */
  level() {
    if (!this.analyser || Math.abs(this.speed) < 0.01) return 0;
    this.analyser.getFloatTimeDomainData(this.samples);
    const power = this.samples.reduce((sum, value) => sum + value * value, 0);
    return Math.min(1, Math.sqrt(power / this.samples.length) * 3);
  }

  private get position() {
    const { position, speed, time } = this.report;
    if (!this.platter) return position;
    const since = Math.min(0.1, Math.max(0, this.platter.context.currentTime - time));
    return position + speed * since * this.sampleRate;
  }

  // ——— The machine ———

  private switchMotor(on: boolean) {
    this.playing = on;
    this.onChange();
    this.tell(() => ({ motor: { on: this.playing } }));
  }

  /** Has the platter do something, as soon as there is one. */
  private tell(message: () => object) {
    audio(); // Safari only lets it start in the click itself, not once everything's loaded
    void this.turntable().then(
      (platter) => platter.port.postMessage(message()),
      () => {}, // it's switched off again by then
    );
  }

  /** The turntable, connected and with a record on it. */
  private turntable() {
    this.setup ??= this.connect().catch((error) => {
      this.setup = null; // the next click tries again
      this.playing = false;
      this.onChange();
      throw error;
    });
    return this.setup;
  }

  private async connect() {
    const { context, output } = audio();
    this.sampleRate = context.sampleRate;
    await Promise.all([this.loadPlatter(context), this.pressed(this.current).isPlayable]);
    const platter = new AudioWorkletNode(context, 'platter', {
      numberOfInputs: 0,
      outputChannelCount: [2],
    });
    const warmth = new BiquadFilterNode(context, { type: 'lowpass', frequency: 9000 });
    this.analyser = new AnalyserNode(context, { fftSize: 512 });
    platter.connect(warmth).connect(this.analyser).connect(output);
    platter.port.onmessage = ({ data }) => (this.report = data);
    this.platter = platter;
    this.withoutDrums = this.isDrumless;
    await this.putOn();
    return platter;
  }

  private async loadPlatter({ audioWorklet }: AudioContext) {
    // Browsers remember that an address didn't work, so another try needs another one.
    const retry = this.failures
      ? `${platterUrl.includes('?') ? '&' : '?'}retry=${this.failures}`
      : '';
    try {
      await audioWorklet.addModule(platterUrl + retry);
    } catch (error) {
      this.failures++;
      throw error;
    }
  }

  private pressed(index: number) {
    if (!this.pressings.has(index))
      this.pressings.set(index, new Pressing(TUNES[index], this.sampleRate));
    return this.pressings.get(index)!;
  }

  private async putOn() {
    const index = this.current;
    const pressing = this.pressed(index);
    await pressing.isPlayable;
    if (index !== this.current || !this.platter) return;
    const { port } = this.platter;
    port.postMessage({
      load: { pressing: index, music: pressing.music, drums: pressing.drums },
    });
    this.onPlatter = index;
    pressing.onTake = (take) => port.postMessage({ take: { ...take, pressing: index } });
    this.report = { ...this.report, position: 0, speed: 0 };
  }
}

const wait = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));
