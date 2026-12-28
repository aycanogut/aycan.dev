import { clamp, random } from './numbers';

/** How close to a car's middle is a crash: across the road, and along it. */
export const CRASH_WIDTH = 0.5;
export const CRASH_LENGTH = 0.3;

/** How far from the middle of the road the way through may lead, and cars may drive. */
const EDGE = 0.74;
/** The cars of a row aren't quite side by side, but up to this far apart along the road. */
const STAGGER = 0.5;
/** Seconds until a driver who has to steer the other way does so, and the car follows. */
const REACTION = 0.35;
/** How far apart two cars next to each other are at least. */
const CAR_WIDTH = 0.66;
const LANE_CHANGE = 0.6;

interface PlannedCar {
  x: number;
  /** How far behind the front of its row it drives. */
  behind: number;
  /** The place it starts from, if it changes lanes. */
  from?: number;
}
interface PlannedRow {
  /** How far ahead of the row before it. */
  gap: number;
  cars: PlannedCar[];
}
interface Conditions {
  /** 0…1 */
  difficulty: number;
  /** How much faster the player is than the traffic, going flat out. */
  closing: number;
  /** How fast someone can comfortably move across the road where they meet the row. */
  sideways: number;
  canChangeLanes: boolean;
}

const between = (easy: number, hard: number, difficulty: number) =>
  easy + (hard - easy) * difficulty;

/**
 * Plans the traffic so that there's always a way through. The way is planned first: it
 * wanders across the road, from row to row no further than there's time for. Then cars
 * are put beside it, sometimes only just. All traffic goes at the same speed, so rows never
 * catch up with each other and the way stays as it was planned. Someone who is slower than
 * planned, because of a crash or the brakes, only has more time to get from row to row.
 */
export class Traffic {
  private way = 0;
  private direction = 1;

  reset() {
    this.way = 0;
    this.direction = Math.random() < 0.5 ? -1 : 1;
  }

  nextRow({ difficulty, closing, sideways, canChangeLanes }: Conditions): PlannedRow {
    const seconds = random(1, 1.7) * between(0.75, 0.42, difficulty);
    this.moveWay(seconds, closing, sideways);
    const cars = this.placeCars(difficulty);
    if (canChangeLanes)
      for (const car of cars) this.letChangeLanes(car, cars, difficulty);
    return { gap: seconds * closing, cars };
  }

  private moveWay(seconds: number, closing: number, sideways: number) {
    const isAtEdge = this.way * this.direction > EDGE - 0.05;
    const turnsBack = isAtEdge || Math.random() < 0.12;
    if (turnsBack) this.direction *= -1;
    // What's left once the last car of one row is passed, until the first of the next.
    const time =
      seconds - (2 * CRASH_LENGTH + STAGGER) / closing - (turnsBack ? REACTION : 0);
    const reach = Math.max(0, time) * sideways;
    this.way = clamp(this.way + this.direction * reach * random(0.6, 1), -EDGE, EDGE);
  }

  /** On the side with more room there's always a car, on the other one the more often the harder it is. */
  private placeCars(difficulty: number) {
    const cars: PlannedCar[] = [];
    const roomier = this.way > 0 ? -1 : 1;
    const nearest = CRASH_WIDTH + between(0.16, 0.1, difficulty);
    for (const side of [roomier, -roomier]) {
      if (side !== roomier && Math.random() > between(0.3, 0.95, difficulty)) continue;
      const room = EDGE - this.way * side;
      if (room < nearest) continue;
      const aside = Math.min(room, nearest + random(0, between(0.4, 0.22, difficulty)));
      cars.push({ x: this.way + side * aside, behind: random(0, STAGGER) });
      const further = aside + CAR_WIDTH + random(0, 0.1);
      if (further < room && Math.random() < between(0.15, 0.9, difficulty))
        cars.push({ x: this.way + side * further, behind: random(0, STAGGER) });
    }
    return cars;
  }

  /** It may well start on the way, but clears it before anyone gets there. */
  private letChangeLanes(car: PlannedCar, row: PlannedCar[], difficulty: number) {
    if (Math.random() > between(0.2, 0.5, difficulty)) return;
    const from = car.x + (Math.random() < 0.5 ? -1 : 1) * LANE_CHANGE;
    const isFree = row.every(
      (other) => other === car || Math.abs((other.from ?? other.x) - from) > CAR_WIDTH,
    );
    if (Math.abs(from) < EDGE && isFree) car.from = from;
  }
}
