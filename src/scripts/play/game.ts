import { audio, hiss, tone } from './audio';
import {
  BELOW_TYRES,
  CAR_PICTURE_WIDTH,
  drawCar,
  drawVan,
  inAllTurns,
  steadyStep,
  TURN_STEPS,
} from './game/cars';
import { clamp, GAME_HEIGHT, GAME_WIDTH, GROUND, HORIZON, random } from './game/numbers';
import { Particles } from './game/particles';
import { drawPalm, drawSign, drawTape } from './game/pictures';
import { Score } from './game/score';
import { Skies } from './game/skies';
import { CRASH_LENGTH, CRASH_WIDTH, Traffic } from './game/traffic';
import { drawText, textWidth } from './pixel-font';

export { GAME_HEIGHT, GAME_WIDTH };

/** Half the road's width at the bottom edge of the picture. */
const ROAD = 150;
/** How far down the picture the player's car is: 0 at the horizon, 1 at the bottom. */
const PLAYER_DEPTH = 0.72;

/** Distances are in "lengths": the road's first metres at the bottom of the picture. */
const TOP_SPEED = { first: 7.5, last: 10.5 };
const TRAFFIC_SPEED = { first: 2.5, last: 3.5 };
const KMH = 128 / TOP_SPEED.first;
/** The checkpoint from which the traffic doesn't get any harder; only the time still gets shorter. */
const HARDEST_AT = 12;
const FIRST_CHECKPOINT = 40;
const CHECKPOINT_SPACING = 58;
/** Seconds: to begin with, and for a checkpoint, which gives less and less. */
const START_TIME = 12;
const CHECKPOINT_TIME = { first: 8.8, last: 6.1, lessAfterwards: 0.2, least: 3 };
const TIME_PER_TAPE = 1;
const TAPES_PER_SECOND = 0.45;
/** Seconds that a crash costs, besides the speed. */
const CRASH_COST = 2;
/** How many checkpoints it takes from sunset to night, and from night to dawn. */
const CHECKPOINTS_PER_SKY = 3;
/** How far ahead things on the road appear. */
const VIEW = 34;

/** How fast the car crosses the road with the wheel all the way round, and what someone needs of that at most to get through the traffic. */
const STEERING = 1.9;
const COMFORTABLE_STEERING = 0.6 * STEERING;
/** How hard bends pull the car outwards. */
const PULL = 0.55;
/** The first checkpoint after which cars change lanes. */
const LANE_CHANGES_FROM = 3;
const LANE_CHANGE_SPEED = 0.75;

/** Across the road, how close is a close pass. */
const CLOSE_WIDTH = 0.74;
const CRASH_SECONDS = 0.8;
/** Where a car that's been hit ends up, and how fast it goes there. */
const VERGE = 1.3;
const PUSHED_SPEED = 2;
/** After a crash, nothing can be hit again for this long. */
const SAFE_SECONDS = 2;
/** The counts before a drive, and shorter ones to get back into it. */
const COUNT_SECONDS = { start: 0.75, resume: 0.45 };

/** How many steps a car is turned: by the wheel, by a bend, and by how far aside of us it is (see `turnedPicture`). */
const TURN = { steering: 2.3, bend: 1.7, aside: 2.6 };
/** How large the other cars' pictures are right at the bottom of the screen. */
const CAR_SCALE = 1.34;
/** Where the player's tyres are, below the point that the car spins around in a crash. */
const PLAYER_TYRES = -6;

/** How fast points rise from the car (pixels per second). */
const POPUP_SPEED = 22;

/** `finished` never happens: the coast goes on for as long as there's time left. */
type State = 'paused' | 'driving' | 'over' | 'finished';
interface Thing {
  kind: 'palm' | 'car' | 'tape' | 'checkpoint';
  /** Along the road. */
  at: number;
  /** Across it: -1 and 1 are its edges. */
  x: number;
  /** The lane it's moving over to. */
  goal?: number;
  /** When a car that changes lanes does so: this far ahead of the player. */
  turnsAt?: number;
  sprite?: HTMLCanvasElement;
  /** A car's pictures, see `inAllTurns`, and which one it was last drawn with. */
  turns?: HTMLCanvasElement[];
  step?: number;
  gone?: boolean;
  passed?: boolean;
}
interface Popup {
  text: string;
  color: string;
  age: number;
  y: number;
}

/** Where something `distance` lengths ahead is between the horizon (0) and the bottom (1). */
const depthAt = (distance: number) => 1 / (1 + distance) - 0.015;
const distanceAt = (depth: number) => 1 / (depth + 0.015) - 1;
const PLAYER_DISTANCE = distanceAt(PLAYER_DEPTH);
const pick = <Item>(items: Item[]) => items[Math.floor(Math.random() * items.length)];

/**
 * The game that's paused on the television: an evening drive along the coast, from
 * checkpoint to checkpoint, against the clock. Passing cars closely builds up a streak that
 * multiplies all points. It draws on its own small canvas and knows nothing about the room.
 */
export class DriveGame {
  readonly canvas = document.createElement('canvas');
  state: State = 'paused';
  /** Set by whoever reads the keys or the pointer. */
  steer = 0;
  braking = false;
  onStateChange: (state: State) => void = () => {};

  private context: CanvasRenderingContext2D;
  private skies = new Skies();
  private particles = new Particles();
  private score = new Score();
  private palms = [drawPalm(0.22), drawPalm(-0.2)];
  private playerCar = inAllTurns((angle) =>
    drawCar(angle, '#ff5d73', '#f04664', '#ffb0a0'),
  );
  private playerBraking = inAllTurns((angle) =>
    drawCar(angle, '#ff5d73', '#f04664', '#ffb0a0', true),
  );
  private cars = [
    inAllTurns((angle) => drawCar(angle, '#3fb8c9', '#2c8fa6', '#a8f0ff')),
    inAllTurns((angle) => drawCar(angle, '#ffc64a', '#e09a2c', '#fff0b0')),
    inAllTurns((angle) => drawCar(angle, '#a06cf0', '#7a48c8', '#dcc4ff')),
  ];
  private vans = [
    inAllTurns((angle) => drawVan(angle, '#e9dff5', '#b9a8d8')),
    inAllTurns((angle) => drawVan(angle, '#ff9a5c', '#d8703f')),
  ];
  private traffic = new Traffic();
  private tape = drawTape();
  private checkpointSign = drawSign('CHECKPOINT');

  private things: Thing[] = [];
  private position = 0;
  private speed = 0;
  private x = 0;
  /** How fast the car goes sideways because of the wheel. */
  private turning = 0;
  /** Where the car points, in steps, and the picture that shows it. */
  private heading = 0;
  private step = 0;
  private time = START_TIME;
  private checkpoints = 0;
  private palmsUntil = 0;
  /** Where the next row of cars is, still out of sight. It moves along with the others. */
  private nextRow = 0;
  private countdown = 0;
  private countLength = COUNT_SECONDS.start;
  private lastCount = 0;
  private crash = 0;
  private safe = 0;
  private message = { title: '', text: '', time: 0 };
  private popups: Popup[] = [];
  private shake = 0;
  private clock = 0;
  private untilRumble = 0;
  private engine: { oscillator: OscillatorNode; gain: GainNode } | null = null;

  constructor() {
    this.canvas.width = GAME_WIDTH;
    this.canvas.height = GAME_HEIGHT;
    this.context = this.canvas.getContext('2d')!;
    this.context.imageSmoothingEnabled = false;
    this.reset();
    this.draw();
  }

  /** Carries on, or starts over once it has ended. */
  play() {
    if (this.state === 'driving') return;
    if (this.state !== 'paused') this.reset();
    this.countLength = this.position === 0 ? COUNT_SECONDS.start : COUNT_SECONDS.resume;
    this.countdown = 3 * this.countLength;
    this.lastCount = 0;
    this.change('driving');
    this.startEngine();
  }

  pause() {
    if (this.state === 'driving') this.change('paused');
    this.stopEngine();
  }

  update(elapsed: number) {
    // A page's first frame can seem to come from before it was asked for.
    const delta = Math.max(0, elapsed);
    this.clock += delta;
    if (this.state === 'driving') {
      if (this.countdown > 0) this.count(delta);
      else this.drive(delta);
    }
    this.draw();
  }

  private change(state: State) {
    this.state = state;
    this.onStateChange(state);
  }

  private reset() {
    this.position =
      this.speed =
      this.x =
      this.turning =
      this.heading =
      this.step =
      this.checkpoints =
        0;
    this.crash = this.safe = this.shake = this.palmsUntil = 0;
    this.time = START_TIME;
    this.message.time = 0;
    this.popups = [];
    this.nextRow = 8 + VIEW;
    this.traffic.reset();
    this.score.reset();
    this.particles.clear();
    this.things = [];
    this.addCheckpoint();
    this.spawn();
  }

  /** How hard it has become, 0…1. */
  private get difficulty() {
    return clamp(this.checkpoints / HARDEST_AT, 0, 1);
  }

  private get topSpeed() {
    return TOP_SPEED.first + (TOP_SPEED.last - TOP_SPEED.first) * this.difficulty;
  }

  private get trafficSpeed() {
    return (
      TRAFFIC_SPEED.first + (TRAFFIC_SPEED.last - TRAFFIC_SPEED.first) * this.difficulty
    );
  }

  // ——— Driving ———

  private count(delta: number) {
    const count = Math.ceil(this.countdown / this.countLength);
    if (count !== this.lastCount)
      tone({ from: 440, seconds: 0.16, volume: 0.14, type: 'square' });
    this.lastCount = count;
    this.countdown -= delta;
    if (this.countdown > 0) return;
    tone({ from: 880, seconds: 0.4, volume: 0.14, type: 'square' });
    this.say('GO!', '', 0.8);
  }

  private curveAt(position: number) {
    const fadeIn = clamp((position - 14) / 20, 0, 1);
    const sharpness = 0.55 + 0.35 * clamp(position / 600, 0, 1);
    return (
      (Math.sin(position * 0.045) + 0.6 * Math.sin(position * 0.021 + 1)) *
      sharpness *
      fadeIn
    );
  }

  private drive(delta: number) {
    const isOffRoad = Math.abs(this.x) > 1;
    const isOutOfTime = this.time <= 0;
    const isCrashing = this.crash > 0;
    this.changeSpeed(delta, isOffRoad, isOutOfTime);
    const share = this.speed / TOP_SPEED.first;

    // How fast a bend pulls the car outwards. The tyres hold it from the first top speed on.
    const pull = this.curveAt(this.position) * PULL * Math.min(1, share ** 2);
    // The wheel bites at once, but doesn't snap: a tap moves the car a little.
    const wanted = isCrashing ? 0 : this.steer * STEERING * Math.min(1, share * 1.4);
    this.turning +=
      (wanted - this.turning) * (1 - Math.exp(-(isCrashing ? 3 : 13) * delta));
    this.x += (this.turning - pull) * delta;
    this.x = clamp(this.x, -1.4, 1.4);
    this.turnCar(delta);
    const moved = this.speed * delta;
    this.position += moved;

    this.shake = Math.max(0, this.shake - delta);
    this.message.time -= delta;
    this.crash = Math.max(0, this.crash - delta);
    this.safe = Math.max(0, this.safe - delta);
    this.score.drive(moved, delta);
    this.throwUpDust(isOffRoad);
    this.particles.update(delta);
    for (const popup of this.popups) popup.age += delta;
    this.popups = this.popups.filter(({ age }) => age < 0.9);

    const before = Math.ceil(this.time);
    this.time = Math.max(0, this.time - delta);
    if (this.time <= 5 && Math.ceil(this.time) < before)
      tone({ from: 660, seconds: 0.07, volume: 0.1, type: 'square' });

    this.nextRow += this.trafficSpeed * delta;
    this.spawn();
    for (const thing of this.things) {
      if (thing.kind === 'car') this.moveCar(thing, delta);
      if (!thing.gone) this.meet(thing);
    }
    this.things = this.things.filter(
      (thing) => thing.at > this.position - 0.4 && !thing.gone,
    );
    this.updateEngine();
    // It rolls on until it stands still, and may just make it to the next checkpoint.
    if (this.time <= 0 && this.speed < 0.5 && !isCrashing) this.end();
  }

  private changeSpeed(delta: number, isOffRoad: boolean, isOutOfTime: boolean) {
    let limit = this.topSpeed;
    if (isOffRoad) limit = 2.8;
    if (this.braking) limit = Math.min(limit, 2);
    if (isOutOfTime) limit = 0;
    if (this.crash > 0) limit = Math.min(limit, 1.4);
    let change = 3.6;
    if (this.speed > limit) change = isOutOfTime ? 2.6 : this.braking ? 11 : 8;
    this.speed += clamp(limit - this.speed, -change * delta, change * delta);
  }

  /** It points along the road, and further to where it's steered. */
  private turnCar(delta: number) {
    const wanted =
      this.curveAt(this.position) * TURN.bend + (this.turning / STEERING) * TURN.steering;
    this.heading +=
      (clamp(wanted, -TURN_STEPS, TURN_STEPS) - this.heading) *
      (1 - Math.exp(-11 * delta));
    this.step = steadyStep(this.step, this.heading);
  }

  private moveCar(car: Thing, delta: number) {
    car.at += this.trafficSpeed * delta;
    if (car.goal === undefined) return;
    if (car.at - this.position > car.turnsAt!) return;
    const most = (car.passed ? PUSHED_SPEED : LANE_CHANGE_SPEED) * delta;
    car.x += clamp(car.goal - car.x, -most, most);
  }

  /** What happens where the player's car is. */
  private meet(thing: Thing) {
    const ahead = thing.at - this.position - PLAYER_DISTANCE;
    const aside = Math.abs(thing.x - this.x);
    if (thing.kind === 'checkpoint' && ahead <= 0) this.passCheckpoint(thing);
    if (thing.kind === 'tape' && Math.abs(ahead) < 0.35 && aside < 0.46) {
      thing.gone = true;
      this.time += this.time > 0 ? TIME_PER_TAPE : 0;
      this.pop(`+${this.score.tape()}`, '#45e0ff');
      tone({ from: 880, to: 1320, seconds: 0.16, volume: 0.12, type: 'square' });
    }
    if (thing.kind !== 'car' || thing.passed) return;
    if (Math.abs(ahead) < CRASH_LENGTH && aside < CRASH_WIDTH) {
      if (this.safe <= 0) this.crashInto(thing);
    } else if (ahead < -0.1) {
      thing.passed = true;
      const isFast = this.speed - this.trafficSpeed > 2;
      if (aside < CLOSE_WIDTH && isFast && this.safe <= 0) this.passClosely();
      else if (isFast)
        hiss({ seconds: 0.18, volume: 0.1, type: 'bandpass', frequency: 700 });
    }
  }

  private passCheckpoint(sign: Thing) {
    sign.gone = true;
    const { first, last, lessAfterwards, least } = CHECKPOINT_TIME;
    const beyondHardest = Math.max(0, this.checkpoints - HARDEST_AT);
    const seconds = Math.max(
      least,
      first + (last - first) * this.difficulty - beyondHardest * lessAfterwards,
    );
    const wasOut = this.time <= 0;
    this.checkpoints++;
    this.time += seconds;
    this.say(
      wasOut ? 'JUST MADE IT!' : `CHECKPOINT ${this.checkpoints}`,
      `+${Math.round(seconds)} SEC`,
      1.8,
    );
    this.addCheckpoint();
    [523, 659, 784].forEach((from, index) =>
      tone({
        from,
        seconds: 0.18,
        volume: 0.12,
        type: 'square',
        when: audio().context.currentTime + index * 0.07,
      }),
    );
  }

  private passClosely() {
    const points = this.score.closePass();
    this.pop(`CLOSE! +${points}`, '#ffe08a');
    hiss({ seconds: 0.3, volume: 0.35, type: 'bandpass', frequency: 1100 });
    // Every step of the streak sounds a little higher.
    tone({
      from: 392 * 2 ** (this.score.multiplier / 6),
      seconds: 0.14,
      volume: 0.1,
      type: 'square',
    });
  }

  private crashInto(car: Thing) {
    this.pop(`-${CRASH_COST} SEC`, '#ff8fc4');
    this.time = Math.max(0, this.time - CRASH_COST);
    this.score.loseStreak();
    this.crash = CRASH_SECONDS;
    this.safe = SAFE_SECONDS;
    this.shake = 0.45;
    const side = Math.sign(this.x - car.x) || pick([-1, 1]);
    this.turning = side * 1.3;
    this.pushAside(car, -side);
    this.speed = Math.min(this.speed, 2.2);
    this.particles.burst(160 - side * 20, 140);
    hiss({ seconds: 0.45, volume: 0.5, type: 'lowpass', frequency: 900 });
    tone({ from: 120, to: 40, seconds: 0.3, volume: 0.5, type: 'triangle' });
  }

  /** The car goes onto the verge, and takes along the one that's in its way. */
  private pushAside(car: Thing, side: number) {
    for (const other of this.things) {
      if (
        other.kind !== 'car' ||
        Math.abs(other.at - car.at) > 1 ||
        (other.x - car.x) * side < 0
      )
        continue;
      other.goal = side * (VERGE + Math.abs(other.x - car.x));
      other.turnsAt = VIEW;
      other.passed = true;
    }
  }

  private throwUpDust(isOffRoad: boolean) {
    const share = this.speed / this.topSpeed;
    const isSkidding = (this.braking && this.speed > 3) || this.crash > 0;
    if (!isOffRoad && !isSkidding) return;
    if (isOffRoad) this.shake = Math.max(this.shake, 0.05);
    const colors = isOffRoad ? ['#8fd0a0', '#5a8f7a', '#d8c79a'] : ['#c7b8dc', '#8a7aa8'];
    for (const wheel of [130, 190])
      if (Math.random() < 0.35 + share) this.particles.puff(wheel, 166, colors);
    if (this.clock < this.untilRumble) return;
    this.untilRumble = this.clock + 0.09;
    hiss({
      seconds: 0.09,
      volume: isOffRoad ? 0.16 : 0.1,
      type: isOffRoad ? 'lowpass' : 'bandpass',
      frequency: isOffRoad ? 420 : 2400,
    });
  }

  // ——— What's on the road ———

  private addCheckpoint() {
    const at = FIRST_CHECKPOINT + this.checkpoints * CHECKPOINT_SPACING;
    this.things.push({ kind: 'checkpoint', at, x: 0, sprite: this.checkpointSign });
  }

  private spawn() {
    const horizon = this.position + VIEW;
    while (this.palmsUntil < horizon) {
      this.palmsUntil += 1.9;
      for (const side of [-1, 1])
        this.things.push({
          kind: 'palm',
          at: this.palmsUntil + random(0, 0.8),
          x: side * random(1.35, 1.7),
          sprite: this.palms[side < 0 ? 0 : 1],
        });
    }
    while (this.nextRow < horizon) this.addTraffic();
  }

  /** A row of cars, and what it takes to get to it from the one before. */
  private addTraffic() {
    const { difficulty } = this;
    // It's got a little faster by the time the player is there.
    const closing = this.topSpeed - this.trafficSpeed + 0.2;
    const { gap, cars } = this.traffic.nextRow({
      difficulty,
      closing,
      sideways: COMFORTABLE_STEERING - this.pullWhereMet(this.nextRow, closing),
      canChangeLanes: this.checkpoints >= LANE_CHANGES_FROM,
    });
    this.nextRow += gap;
    for (const { x, behind, from } of cars) {
      const isVan = Math.random() < 0.12 + 0.2 * difficulty;
      const car: Thing = {
        kind: 'car',
        at: this.nextRow + behind,
        x: from ?? x,
        turns: pick(isVan ? this.vans : this.cars),
      };
      if (from !== undefined) {
        car.goal = x;
        // Early enough to see it coming.
        car.turnsAt = random(11, 16);
      }
      this.things.push(car);
    }
    const secondsBetween = gap / closing;
    if (Math.random() < TAPES_PER_SECOND * secondsBetween)
      this.things.push({
        kind: 'tape',
        at: this.nextRow - gap / 2,
        x: random(-0.75, 0.75),
      });
  }

  /** The hardest pull of the bends where the player gets to a car: about here, or much further on after crashes and braking. */
  private pullWhereMet(carAt: number, closing: number) {
    const met = this.position + ((carAt - this.position) * this.topSpeed) / closing;
    const bends = [-14, 0, 14, 28, 42, 56, 70].map((offset) =>
      Math.abs(this.curveAt(met + offset)),
    );
    return Math.max(...bends) * PULL;
  }

  private end() {
    this.stopEngine();
    this.score.finish();
    if (this.score.isNewBest)
      [523, 659, 784, 1047].forEach((from, index) =>
        tone({
          from,
          seconds: 0.3,
          volume: 0.13,
          type: 'square',
          when: audio().context.currentTime + index * 0.11,
        }),
      );
    this.change('over');
  }

  private say(title: string, text: string, time: number) {
    this.message = { title, text, time };
  }

  private pop(text: string, color: string) {
    // They all rise at the same speed, so those before it have to make room.
    for (const popup of this.popups)
      popup.y = Math.min(popup.y, 94 + popup.age * POPUP_SPEED);
    this.popups = [...this.popups.slice(-1), { text, color, age: 0, y: 108 }];
  }

  // ——— The engine's sound ———

  private startEngine() {
    if (this.engine) return;
    const { context, output } = audio();
    const oscillator = new OscillatorNode(context, { type: 'sawtooth', frequency: 40 });
    const filter = new BiquadFilterNode(context, { type: 'lowpass', frequency: 320 });
    const gain = new GainNode(context, { gain: 0.09 });
    oscillator.connect(filter).connect(gain).connect(output);
    oscillator.start();
    this.engine = { oscillator, gain };
  }

  private updateEngine() {
    if (!this.engine) return;
    const share = clamp(this.speed / this.topSpeed, 0, 1);
    // Four gears: the pitch climbs, drops back and climbs again.
    const gear = Math.min(3, Math.floor(share * 4));
    this.engine.oscillator.frequency.setTargetAtTime(
      46 + (share * 4 - gear) * 32 + gear * 13,
      audio().context.currentTime,
      0.05,
    );
  }

  private stopEngine() {
    if (!this.engine) return;
    const { oscillator, gain } = this.engine;
    const { currentTime } = audio().context;
    gain.gain.setTargetAtTime(0, currentTime, 0.05);
    oscillator.stop(currentTime + 0.4);
    this.engine = null;
  }

  // ——— Drawing ———

  private draw() {
    const { context } = this;
    const curve = this.curveAt(this.position);
    const wobble =
      this.state === 'driving' && this.shake > 0 ? Math.ceil(this.shake * 6) : 0;
    this.skies.update(
      (this.position - FIRST_CHECKPOINT) / (CHECKPOINT_SPACING * CHECKPOINTS_PER_SKY) +
        0.3,
    );
    context.save();
    context.translate(
      Math.round(random(-wobble, wobble)),
      Math.round(random(-wobble, wobble) / 2),
    );
    this.skies.draw(context, Math.round(-40 - curve * 26));
    this.drawGround(curve);
    if (this.skies.darkness) this.drawHeadlights(curve);

    const things = this.things
      .filter((thing) => thing.at - this.position < VIEW)
      .sort((a, b) => b.at - a.at);
    const isBehind = (thing: Thing) => thing.at - this.position > PLAYER_DISTANCE;
    for (const thing of things) if (isBehind(thing)) this.drawThing(thing, curve);
    if (this.state === 'driving') this.drawSpeedLines();
    this.drawPlayer();
    this.particles.draw(context);
    for (const thing of things) if (!isBehind(thing)) this.drawThing(thing, curve);
    context.restore();
    if (this.state === 'over') this.drawResult();
    else this.drawDisplay();
  }

  /** The middle of the road at a depth: it bends away towards the horizon. */
  private centre(depth: number, curve: number) {
    return 160 - this.x * ROAD * depth + curve * 74 * (1 - depth) ** 2;
  }

  private drawGround(curve: number) {
    const { context } = this;
    for (let line = 0; line < GROUND; line++) {
      const depth = (line + 1) / GROUND;
      const y = HORIZON + line;
      const along = distanceAt(depth) + this.position;
      const isLight = Math.floor(along * 1.6) % 2 === 0;
      const middle = this.centre(depth, curve);
      const half = 3 + ROAD * depth;
      const edge = 1 + 8 * depth;
      const [left, right] = [Math.round(middle - half), Math.round(middle + half)];
      const colors = this.skies.ground[line];
      context.fillStyle = isLight ? colors.grassLight : colors.grassDark;
      context.fillRect(-4, y, left + 4, 1);
      context.fillStyle = isLight ? '#ff5fa8' : '#ffe9d6';
      context.fillRect(left - edge, y, right - left + 2 * edge, 1);
      context.fillStyle = colors.road;
      context.fillRect(left, y, right - left, 1);
      if (isLight) continue;
      context.fillStyle = '#ffd76a';
      const width = 1 + 4 * depth;
      context.fillRect(Math.round(middle - width / 2), y, Math.ceil(width), 1);
    }
  }

  /** Two beams on the road ahead, in steps like everything else here. They follow the bend, and swing to where it's steered. */
  private drawHeadlights(curve: number) {
    const { context } = this;
    const bend = curve * 74;
    const steered = clamp(this.turning / STEERING, -1, 1);
    context.fillStyle = '#ffe9b0';
    for (let line = 12; line < 52; line++) {
      const depth = (line + 1) / GROUND;
      const reach = (52 - line) / 40;
      context.globalAlpha = (this.skies.darkness * 0.2 * Math.ceil((1 - reach) * 5)) / 5;
      // It comes out from behind the bonnet, which is where the car's picture has it.
      const swing = this.step * 6 * (1 - reach) + steered * 34 * reach;
      const middle = 160 + swing + bend * ((1 - depth) ** 2 - (1 - 0.6) ** 2);
      const half = 34 - 12 * reach;
      context.fillRect(
        Math.round(middle - half),
        HORIZON + line,
        Math.round(half * 2),
        1,
      );
    }
    context.globalAlpha = 1;
  }

  /** The air rushes by at the sides, the more the faster it goes. */
  private drawSpeedLines() {
    const { context } = this;
    const rush = clamp((this.speed - 6.6) / 3, 0, 1);
    if (!rush) return;
    context.fillStyle = '#fff6ff';
    context.globalAlpha = 0.12 + 0.2 * rush;
    for (let i = 0; i < 10; i++) {
      const share = (this.clock * 1.9 + i * 0.37) % 1;
      const side = i % 2 ? 1 : -1;
      const distance = 60 + share ** 2 * 130;
      const y = HORIZON + ((i * 29) % 74) * (0.3 + share * 0.9) - 14;
      context.fillRect(
        Math.round(160 + side * distance),
        Math.round(y),
        Math.round(4 + 22 * share * rush),
        1,
      );
    }
    context.globalAlpha = 1;
  }

  private drawThing(thing: Thing, curve: number) {
    const depth = depthAt(thing.at - this.position);
    if (depth <= 0.004) return;
    const { context } = this;
    const x = this.centre(depth, curve) + thing.x * ROAD * depth;
    const y = HORIZON + depth * GROUND;
    const put = (sprite: HTMLCanvasElement, width: number, height: number, bottom = y) =>
      context.drawImage(
        sprite,
        Math.round(x - width / 2),
        Math.round(bottom - height),
        Math.max(1, Math.round(width)),
        Math.max(1, Math.round(height)),
      );
    if (thing.kind === 'palm') put(thing.sprite!, 260 * depth, 240 * depth);
    if (thing.kind === 'car') {
      const picture = this.turnedPicture(thing, depth, curve);
      const scale = CAR_SCALE * depth;
      put(
        picture,
        CAR_PICTURE_WIDTH * scale,
        picture.height * scale,
        y + BELOW_TYRES * scale,
      );
      this.drawIndicator(thing, x, y, depth);
    }
    if (thing.kind === 'tape') {
      const hover = 10 + 3 * Math.sin(this.clock * 6);
      put(this.tape, 44 * depth, 28 * depth, y - hover * depth);
    }
    if (thing.kind === 'checkpoint') {
      const post = Math.max(1, Math.round(9 * depth));
      const top = y - 175 * depth;
      context.fillStyle = '#1a0f3a';
      for (const side of [-1.2, 1.2])
        context.fillRect(
          Math.round(x + side * ROAD * depth - post / 2),
          Math.round(top),
          post,
          Math.round(y - top),
        );
      // Smoothly, or the letters fall apart while the sign is still far away.
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      put(thing.sprite!, 372 * depth, 56 * depth, top + 50 * depth);
      context.imageSmoothingEnabled = false;
    }
  }

  /**
   * Which side of a car can be seen, and how much of it, depends on where it points as seen from
   * here: along the road, which bends the most in the middle distance, and past us if it's
   * further left or right than we are.
   */
  private turnedPicture(car: Thing, depth: number, curve: number) {
    const bend = curve * TURN.bend * 4 * depth * (1 - depth);
    const aside = (this.x - car.x) * TURN.aside * depth;
    car.step = steadyStep(car.step ?? 0, clamp(bend + aside, -TURN_STEPS, TURN_STEPS));
    return car.turns![TURN_STEPS + car.step];
  }

  /** A car that's about to change lanes says so. */
  private drawIndicator(
    { goal, x: lane, passed, at, turnsAt }: Thing,
    x: number,
    y: number,
    depth: number,
  ) {
    if (goal === undefined || passed || Math.abs(goal - lane) < 0.02) return;
    if (at - this.position > turnsAt! + 6 || Math.floor(this.clock * 7) % 2) return;
    const size = Math.max(2, Math.round(13 * depth));
    this.context.fillStyle = '#ffb020';
    this.context.fillRect(
      Math.round(x + Math.sign(goal - lane) * 47 * depth - size / 2),
      Math.round(y - 24 * depth),
      size,
      size,
    );
  }

  private drawPlayer() {
    // After a crash it blinks for as long as nothing can happen to it.
    if (this.safe > 0 && this.crash <= 0 && Math.floor(this.clock * 14) % 2) return;
    const { context } = this;
    const isDriving = this.state === 'driving';
    const isMoving = isDriving && this.speed > 1;
    const bump = isMoving && Math.floor(this.clock * 12) % 2 ? 1 : 0;
    const lean = isDriving ? clamp(this.turning, -1.9, 1.9) / 1.9 : 0;
    const through = this.crash / CRASH_SECONDS;
    context.save();
    context.translate(160 + lean * 3, 170 - bump - Math.sin(through * Math.PI) * 12);
    if (through > 0)
      context.rotate(
        Math.sin(through * Math.PI * 2) * 0.35 * Math.sign(this.turning || 1),
      );
    const isBraking = isMoving && (this.braking || this.time <= 0);
    const picture = (isBraking ? this.playerBraking : this.playerCar)[
      TURN_STEPS + this.step
    ];
    context.drawImage(
      picture,
      -CAR_PICTURE_WIDTH / 2,
      PLAYER_TYRES + BELOW_TYRES - picture.height,
    );
    context.restore();
  }

  // ——— Words and numbers ———

  /** Text with a dark edge, to be read in front of anything; `anchor` says what `x` is: its left end, its middle or its right end. */
  private write(
    text: string,
    x: number,
    y: number,
    size: number,
    color: string,
    anchor: 'left' | 'middle' | 'right' = 'middle',
  ) {
    const shift = { left: 0, middle: 0.5, right: 1 }[anchor];
    const left = Math.round(x - textWidth(text, size) * shift);
    const edge = Math.ceil(size / 2);
    for (const [right, down] of [
      [-edge, -edge],
      [edge, -edge],
      [-edge, edge],
      [edge, edge],
    ])
      drawText(this.context, text, left + right, y + down, size, '#1b1040');
    drawText(this.context, text, left, y, size, color);
  }

  private drawDisplay() {
    const { score } = this;
    const seconds = Math.ceil(this.time);
    const isUrgent =
      this.state === 'driving' && seconds <= 5 && Math.floor(this.clock * 5) % 2 === 0;
    this.write(
      `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`,
      10,
      10,
      3,
      isUrgent ? '#ff4a5a' : '#ffe08a',
      'left',
    );
    this.write(String(Math.round(score.points)), 310, 10, 3, '#fff6ff', 'right');
    if (score.multiplier > 1) this.drawStreak();
    else if (score.best) this.write(`BEST ${score.best}`, 310, 30, 2, '#45e0ff', 'right');

    this.write(String(Math.round(this.speed * KMH)), 310, 154, 4, '#fff6ff', 'right');
    this.write('KM/H', 310, 141, 2, '#ff8fc4', 'right');

    if (this.state === 'paused') {
      if (this.clock % 1.6 < 1.1) this.write('PAUSED', 154, 42, 4, '#fff6ff');
      return;
    }
    if (this.countdown > 0) {
      this.write(
        String(Math.ceil(this.countdown / this.countLength)),
        160,
        26,
        8,
        '#fff6ff',
      );
      if (this.position > 0) return;
      this.write('GRAB THE TAPES', 160, 74, 2, '#45e0ff');
      this.write('PASS CARS CLOSELY', 160, 88, 2, '#ffe08a');
      return;
    }
    for (const { text, color, age, y } of this.popups)
      this.write(text, 160, Math.round(y - age * POPUP_SPEED), 2, color);
    if (this.time <= 0) this.write('TIME UP', 160, 44, 4, '#ff8fc4');
    else if (this.message.time > 0) {
      const { title, text } = this.message;
      this.write(title, 160, 42, title.length < 5 ? 6 : 2, '#fff6ff');
      this.write(text, 160, 56, 3, '#ffe08a');
    }
  }

  /** What everything counts for, and a bar with the time left to keep it that way. */
  private drawStreak() {
    const { context, score } = this;
    const color = ['#ffe08a', '#ffb347', '#ff8fc4', '#ff5fa8'][
      Math.min(3, Math.floor(score.multiplier / 2.5))
    ];
    this.write(`X${score.multiplier}`, 310, 30, 4, color, 'right');
    context.fillStyle = '#1b1040';
    context.fillRect(270, 54, 40, 4);
    context.fillStyle = color;
    const width = Math.ceil(38 * score.streakLeft);
    context.fillRect(309 - width, 55, width, 2);
  }

  private drawResult() {
    const { context, score } = this;
    context.fillStyle = 'rgba(16, 8, 44, 0.9)';
    context.fillRect(40, 14, 240, 128);
    context.fillStyle = '#ff5fa8';
    for (const y of [14, 141]) context.fillRect(40, y, 240, 1);
    if (score.isNewBest)
      this.write(
        'NEW BEST!',
        160,
        24,
        3,
        Math.floor(this.clock * 4) % 2 ? '#ffe08a' : '#ff8fc4',
      );
    else this.write('TIME UP', 160, 24, 3, '#ff8fc4');
    this.write(String(score.points), 160, 46, 6, '#fff6ff');
    const lines: [string, string][] = [
      ['BEST', String(score.best)],
      ['CHECKPOINTS', String(this.checkpoints)],
      ['TAPES', String(score.tapes)],
      ['STREAK', `X${score.bestMultiplier}`],
    ];
    lines.forEach(([name, value], index) => {
      const y = 86 + index * 14;
      this.write(name, 72, y, 2, '#45e0ff', 'left');
      this.write(value, 248, y, 2, '#fff6ff', 'right');
    });
  }
}
