import * as THREE from 'three';
import { wrapAngle } from './legs';
import type { CatRig } from './rig';

/** A place on the desk, seen from above. */
export interface Point {
  x: number;
  z: number;
}

/** A place to stop at, and which way to face there. */
export interface Spot extends Point {
  heading: number;
}

interface Options {
  /** Checked every frame; once true, the walk ends there and then. */
  isCancelled: () => boolean;
  /** Called every frame with a point in the direction that it's heading. */
  onHeadingFor: (point: Point) => void;
}

/** Metres per second at a walk, and how quickly it can slow down from that. */
const SPEED = 0.23;
const BRAKING = 0.25;
/** Radians per second at most, and how eagerly it turns towards where it's going. */
const TURN_SPEED = 1.05;
const TURN_EAGERNESS = 3;
/** The share of that speed it keeps while a paw holds it back. */
const LEAST_TURNING = 0.1;
/** How quickly it gets to the speed it wants (higher = more abruptly). */
const RESPONSE = 5;
/** It heads for the point this far ahead on its path, which rounds off the corners. */
const LOOK_AHEAD = 0.1;
/** It comes onto a spot from this far behind it, already facing the right way (metres). */
const RUN_UP = 0.05;
/** Turning around, it does so around a point this far behind its middle. */
const HIPS = 0.03;
/** A spot counts as reached from this far (metres). */
const REACHED = 0.03;
/** The last bit onto it goes at this speed at most, and slower the closer it is. */
const DRIFT_SPEED = 0.07;
const DRIFT_EAGERNESS = 5;
/** It's on its spot when it's no further off, and turning no faster, than this. */
const ON_SPOT = { distance: 0.006, angle: 0.06, turnSpeed: 0.1 } as const;

const { clamp, damp, lerp } = THREE.MathUtils;

/**
 * Walks the cat, which has to be on its feet, past the points `via` to a spot. It only
 * ever walks the way it faces: with its path behind it, it turns around first. After a
 * cancelled walk, the next one carries on from the speed it had.
 */
export function* walk(
  rig: CatRig,
  spot: Spot,
  via: Point[],
  { isCancelled, onHeadingFor }: Options,
): Generator<void, void, number> {
  const { position, rotation } = rig.root;
  const distanceTo = ({ x, z }: Point) => Math.hypot(x - position.x, z - position.z);
  /** A point `distance` ahead of `from` for a cat that faces `heading`. */
  const ahead = (from: Point, heading: number, distance: number): Point => ({
    x: from.x - Math.sin(heading) * distance,
    z: from.z - Math.cos(heading) * distance,
  });

  const runUp = ahead(spot, spot.heading, -RUN_UP);
  const stops = [...via, runUp].filter((point) => distanceTo(point) > RUN_UP);
  const path = new THREE.CatmullRomCurve3(
    [position, ...stops, spot].map(({ x, z }) => new THREE.Vector3(x, 0, z)),
  );
  const length = path.getLength();
  let travelled = 0;
  const start = path.getPointAt(Math.min(LOOK_AHEAD / length, 1));
  const firstTurn = Math.atan2(position.x - start.x, position.z - start.z) - rotation.y;
  rig.legs.leadWith(wrapAngle(firstTurn) > 0 ? 'L' : 'R');

  while (travelled < length || distanceTo(spot) > REACHED) {
    const delta = yield;
    if (isCancelled()) break;
    let next = path.getPointAt(travelled / length);
    while (travelled < length && distanceTo(next) < LOOK_AHEAD) {
      travelled = Math.min(travelled + 0.01, length);
      next = path.getPointAt(travelled / length);
    }
    const heading = Math.atan2(position.x - next.x, position.z - next.z);
    onHeadingFor(ahead(position, heading, 1));
    const straight = Math.max(Math.cos(turnTowards(rig, heading, delta)), 0) ** 2;
    const remaining = length - travelled + distanceTo(next);
    const speed = Math.min(SPEED * straight, Math.sqrt(2 * BRAKING * remaining));
    rig.speed = damp(rig.speed, speed, RESPONSE, delta);
    const swing = rig.turnSpeed * HIPS * (1 - straight);
    rig.drift.set(-Math.cos(rotation.y), 0, Math.sin(rotation.y)).multiplyScalar(swing);
  }

  // Close enough: comes to a halt while turning to face the right way.
  let angle = Infinity;
  while (
    !isCancelled() &&
    (Math.abs(angle) > ON_SPOT.angle ||
      Math.abs(rig.turnSpeed) > ON_SPOT.turnSpeed ||
      distanceTo(spot) > ON_SPOT.distance)
  ) {
    const delta = yield;
    onHeadingFor(ahead(position, spot.heading, 1));
    angle = turnTowards(rig, spot.heading, delta);
    rig.speed = damp(rig.speed, 0, RESPONSE, delta);
    rig.drift.set(spot.x - position.x, 0, spot.z - position.z);
    rig.drift.multiplyScalar(DRIFT_EAGERNESS).clampLength(0, DRIFT_SPEED);
  }
  rig.drift.set(0, 0, 0);
  if (isCancelled()) return;
  rig.speed = 0;
  rig.turnSpeed = 0;
  while (!rig.legs.areSettled && !isCancelled()) yield;
}

/** Turns the cat a little further towards `heading`; returns how far off it still is. */
function turnTowards(rig: CatRig, heading: number, delta: number) {
  const angle = wrapAngle(heading - rig.root.rotation.y);
  const limit = TURN_SPEED * lerp(LEAST_TURNING, 1, rig.legs.freedomToTurn);
  const wanted = clamp(angle * TURN_EAGERNESS, -limit, limit);
  rig.turnSpeed = damp(rig.turnSpeed, wanted, RESPONSE, delta);
  return angle;
}
