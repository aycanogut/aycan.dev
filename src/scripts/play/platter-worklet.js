/* global AudioWorkletProcessor, registerProcessor, sampleRate, currentTime */

/** Seconds it takes to get most of the way to another speed. */
const SPEED_UP = 0.16;
const SLOW_DOWN = 0.28;
/** How closely the record follows the hand that's on it. */
const HAND_DISTANCE = 0.03;
const HAND_GRIP = 0.008;
const TOP_SPEED = 12;
const SAMPLES_PER_REPORT = 512;

/** Half of the loudness for the music and half for the drums, without ever clipping. */
const saturate = (sample) => 0.5 * Math.tanh(sample * 2);

/** The needle is hardly ever exactly on a sample. */
const between = (stem, here, next, share) =>
  stem[here] + (stem[next] - stem[here]) * share;

/** Mixes a take in; what's left of it at the end carries on over the start: it's a loop. */
function add(take, stem, start) {
  let at = start;
  for (let i = 0; i < take.length; i++) {
    stem[at] += take[i];
    if (++at === stem.length) at = 0;
  }
}

/**
 * A record on a turntable. The motor or a hand turns it, at any speed and in both
 * directions, and what's in the groove below the needle is what's heard.
 */
class Platter extends AudioWorkletProcessor {
  constructor() {
    super();
    this.drums = new Float32Array(1);
    /** Left and right. */
    this.music = [this.drums, this.drums];
    this.pressing = 0;
    /** In samples; it keeps counting when the tune starts over. */
    this.position = 0;
    this.speed = 0;
    this.isMotorOn = false;
    this.startTime = 0;
    this.handPosition = null;
    this.drumsVolume = this.drumsGoal = 1;
    this.untilReport = 0;
    this.wasTurning = false;
    this.port.onmessage = ({ data }) => this.receive(data);
  }

  receive({ load, take, motor, hand, drums }) {
    if (load) {
      this.pressing = load.pressing;
      this.music = load.music;
      this.drums = load.drums;
      this.position = 0;
      this.speed = 0;
    }
    if (take && take.pressing === this.pressing) {
      take.music.forEach((side, index) => add(side, this.music[index], take.start));
      add(take.drums, this.drums, take.start);
    }
    if (motor) {
      this.isMotorOn = motor.on;
      this.startTime = motor.at ?? 0;
      if (this.startTime) this.position = this.speed = 0;
    }
    if (hand !== undefined) this.handPosition = hand;
    if (drums !== undefined) this.drumsGoal = drums ? 1 : 0;
  }

  /** The speed after one more sample. */
  nextSpeed(time) {
    if (this.handPosition !== null) {
      const distance = this.handPosition - this.position;
      const goal = Math.max(
        -TOP_SPEED,
        Math.min(TOP_SPEED, distance / (HAND_DISTANCE * sampleRate)),
      );
      return this.speed + (goal - this.speed) / (HAND_GRIP * sampleRate);
    }
    // Started at an exact time, it's up to speed from the first note. If it hears of that too
    // late it skips what it missed, or it would stay behind.
    if (this.startTime) {
      if (time < this.startTime) return 0;
      this.position += (time - this.startTime) * sampleRate;
      this.startTime = 0;
      return 1;
    }
    const goal = this.isMotorOn ? 1 : 0;
    if (Math.abs(goal - this.speed) < 0.0005) return goal;
    return (
      this.speed + (goal - this.speed) / ((goal ? SPEED_UP : SLOW_DOWN) * sampleRate)
    );
  }

  process(_inputs, [[left, right]]) {
    const { drums } = this;
    const [musicLeft, musicRight] = this.music;
    const { length } = drums;
    for (let i = 0; i < left.length; i++) {
      this.speed = this.nextSpeed(currentTime + i / sampleRate);
      this.position += this.speed;
      this.drumsVolume += (this.drumsGoal - this.drumsVolume) * 0.001;
      const whole = Math.floor(this.position);
      const share = this.position - whole;
      const here = ((whole % length) + length) % length;
      const next = (here + 1) % length;
      const drumming = saturate(between(drums, here, next, share)) * this.drumsVolume;
      // A needle only picks something up while the groove moves.
      const pickup = Math.min(1, Math.abs(this.speed) * 5);
      left[i] = (saturate(between(musicLeft, here, next, share)) + drumming) * pickup;
      right[i] = (saturate(between(musicRight, here, next, share)) + drumming) * pickup;
    }
    this.untilReport -= left.length;
    if (this.untilReport <= 0 && (this.speed !== 0 || this.wasTurning)) {
      this.untilReport = SAMPLES_PER_REPORT;
      this.wasTurning = this.speed !== 0;
      this.port.postMessage({
        position: this.position,
        speed: this.speed,
        time: currentTime + left.length / sampleRate,
      });
    }
    return true;
  }
}

registerProcessor('platter', Platter);
