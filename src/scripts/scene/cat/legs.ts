import * as THREE from 'three';
import { DESK_Y } from '../config';
import { reachLimb, setWorldRotation, worldPosition, worldRotation } from '../limb';
import { besideMouse, surfaceBelow } from './surface';

const UP = new THREE.Vector3(0, 1, 0);

/**
 * The part of the walk cycle during which a paw stands on the ground. Above a half, there
 * are always two or three paws down, as when a cat walks.
 */
const STANCE = 0.64;
/** A paw that didn't need to step can still set off until this point in the cycle. */
const LATEST_START = 0.8;
/** When in the cycle each paw touches down: a hind paw, then the front one on its side. */
export const TOUCH_DOWN = { hindL: 0.77, frontL: 0, hindR: 0.27, frontR: 0.5 } as const;
/** A paw is half-way through its step this long (in cycles) before it touches down. */
export const MID_STEP = (1 - STANCE) / 2;
/** How far it gets in one cycle (metres): longer steps, not just more, when it's faster. */
const STRIDE = { slowest: 0.16, perSpeed: 0.6 } as const;
/** Turning by one radian takes as many steps as walking this far. */
const TURN_RADIUS = 0.16;
/**
 * A paw starts to hold back a turn, and then stops it, once it's this close to the middle
 * line of the body, or this far out from it (metres).
 */
const CLOSEST = { from: 0.022, fully: 0.009 } as const;
const FARTHEST = { from: 0.06, fully: 0.085 } as const;
/** Walk cycles per second while it only puts its paws in place. */
const SETTLING_PACE = 1.1;
/** It never steps quicker than this, also in cycles per second: it's in no hurry. */
const MAX_PACE = 1.1;
/** Where a paw is half-way through its stance in a walk: closer to the middle line. */
const WALKING_SPOT = {
  front: { x: 0.027, z: -0.1 },
  hind: { x: 0.029, z: 0.11 },
} as const;
/** In a turn, it puts its paws this far from the middle line, or they'd cross. */
const TURNING_WIDTH = 0.038;
/** How far (as a share of the paw's way) the shoulder blades and the hips go along. */
const SHOULDER_GLIDE = 0.3;
const HIP_GLIDE = 0.12;
/** How far a shoulder blade comes up while its leg carries the body (metres). */
const SHOULDER_RISE = 0.008;
/** How far a paw folds in a step, and rolls off at the end of a stance (radians). */
const FOLD = 1;
const ROLL_OFF = 0.55;
/** How far the hind heels rise from the front to the back end of a stance (radians). */
const HEEL_RISE = { front: -0.12, back: 0.5 } as const;
/** From a paw's bone to its toes, which it rolls off over (metres). */
const TOES = 0.02;
/** Landings are planned as if it were at least this quick, or they'd be far too far off. */
const LEAST_PACE = 0.5;
/** A paw this far from where it belongs (metres, radians) is worth a step. */
const OUT_OF_PLACE = { distance: 0.016, angle: 0.25 } as const;
/** How high a paw comes in a full step, and how long (metres) a step is to be a full one. */
const STEP_HEIGHT = 0.015;
const FULL_STEP = 0.14;
/** Even the shortest step lifts the paw by this share of the full height. */
const LEAST_HEIGHT = 0.35;
/** How quickly a step adapts when the cat changes speed or direction (higher = more). */
const STEP_CORRECTION = 10;
/** After walking, a paw gets back in line with the recorded motion while moving this far. */
const CORRECTED_OVER = 0.03;

/** How high a paw's bone is above what the paw stands on. */
export const PAW_BONE_HEIGHT = 0.015;
/** The middle of a paw is this far in front of its bone. */
const PAW_BONE_TO_MIDDLE = 0.012;
/** How far a key goes down under a paw. */
const KEY_TRAVEL = 0.003;

const { clamp, damp, euclideanModulo, lerp, smoothstep } = THREE.MathUtils;
/** The same angle within -π…π. */
export const wrapAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

export type Side = 'L' | 'R';

/** How the cat is moving: metres and radians per second. */
export interface Movement {
  velocity: THREE.Vector3;
  turnSpeed: number;
  /** How far the spine curves, and how far it's going to. */
  bend: number;
  nextBend: number;
  /** 0 standing, 1 walking; and which of the two it's changing to. */
  gait: number;
  nextGait: number;
}

/** A step from one spot to the next. */
interface Step {
  from: THREE.Vector3;
  fromHeading: number;
  fromLift: number;
  /** When in the paw's cycle it started. */
  start: number;
  /** Where it's going to land, as far as it can tell by now. */
  landing: { position: THREE.Vector3; heading: number };
}

interface Leg {
  isFront: boolean;
  side: Side;
  upper: THREE.Object3D;
  lower: THREE.Object3D;
  /** Hind legs only: the heel, which sits between the lower leg and the paw. */
  heel: THREE.Object3D | null;
  /** Not a child of the leg in this model, so it's carried along separately. */
  paw: THREE.Object3D;
  /** When in the walk cycle (0…1) the paw touches down. */
  touchDown: number;
  /** Where the paw belongs when the cat stands still, relative to the cat. */
  underBody: THREE.Vector3;

  /** The leg as the current motion has it, before anything is adjusted. */
  animated: {
    paw: THREE.Vector3;
    pawRotation: THREE.Quaternion;
    heelRotation: THREE.Quaternion | null;
    /** The leg's end, in the lower bone's space, and the way from there to the paw. */
    tip: THREE.Vector3;
    tipToPaw: THREE.Vector3;
  };
  /** How far the paw is from where the motion has it, and how far it's turned. */
  offset: THREE.Vector3;
  turned: number;

  /** On its feet: where the paw is, and which way it points. */
  spot: THREE.Vector3;
  heading: number;
  /** How far above the desk top it stands: on the keyboard, for example. */
  lift: number;
  step: Step | null;
  /** How far the paw and the heel are tipped forward, onto the toes (radians). */
  tipped: { paw: number; heel: number };
}

/**
 * Puts the cat's paws where they belong. On its feet, a paw stays put on the desk until
 * it takes its next step, to where the body will need it; the faster the cat goes, the
 * faster it steps. In other motions the paws do what's recorded, from where they stand.
 */
export class Legs {
  /** How far into the walk cycle it is (0…1). */
  cycle = 0;
  /** Called when a front paw comes down from a step, `height` above the desk top. */
  onFrontPawDown: (height: number) => void = () => {};

  private root: THREE.Object3D;
  private legs: Record<`${'front' | 'hind'}${Side}`, Leg>;
  /** How much of the speed it wants to turn at its paws allow (0…1). */
  freedomToTurn = 1;

  private stepping = false;
  /** Walk cycles per second. */
  private pace = 0;

  constructor(root: THREE.Object3D, bone: (name: string) => THREE.Object3D) {
    this.root = root;
    this.legs = {
      frontL: createLeg(bone, 'front', 'L'),
      frontR: createLeg(bone, 'front', 'R'),
      hindL: createLeg(bone, 'hind', 'L'),
      hindR: createLeg(bone, 'hind', 'R'),
    };
  }

  /** Remembers the current pose, which has to be standing, as where the paws belong. */
  measureStance() {
    for (const leg of this.all)
      leg.underBody.copy(this.root.worldToLocal(worldPosition(leg.paw)));
  }

  /** From here on it takes its own steps, starting from where the paws are now. */
  startStepping() {
    this.stepping = true;
    for (const leg of this.all) {
      leg.spot.copy(leg.animated.paw).add(leg.offset);
      leg.heading = this.root.rotation.y + leg.turned;
      leg.step = null;
    }
  }

  /** With all paws on the ground, makes this front paw the one that goes first. */
  leadWith(side: Side) {
    if (this.all.every((leg) => !leg.step))
      this.cycle = euclideanModulo(TOUCH_DOWN[`front${side}`] + STANCE, 1);
  }

  /** From here on the paws follow the recorded motions again. */
  stopStepping() {
    this.stepping = false;
    for (const leg of this.all) {
      leg.offset.copy(leg.spot).sub(leg.animated.paw).setY(0);
      leg.turned = wrapAngle(leg.heading - this.root.rotation.y);
      leg.tipped = { paw: 0, heel: 0 };
    }
  }

  /** True once all paws stand where they belong. */
  get areSettled() {
    return this.all.every((leg) => {
      const { position, heading } = this.landingOf(leg);
      return !leg.step && !isApart(leg.spot, leg.heading, position, heading);
    });
  }

  /**
   * How freely it can turn before a paw on the ground has to step: turning any
   * further over it would cross its legs, or leave the paw too far out to the side.
   */
  private measureFreedom(movement: Movement) {
    const freedoms = this.all.map((leg) => {
      if (leg.step) return 1;
      const { heading } = this.placeOf(leg, movement);
      const right = new THREE.Vector3(1, 0, 0).applyAxisAngle(UP, heading);
      const toTheRight = leg.spot.clone().sub(this.root.position).dot(right);
      const out = leg.side === 'R' ? toTheRight : -toTheRight;
      // Turning left, its chest moves to the left over its paws, and its hips to the right.
      const chestMovesOver = movement.turnSpeed > 0 ? 'L' : 'R';
      const comesCloser = (leg.side === chestMovesOver) === leg.isFront;
      return comesCloser
        ? smoothstep(out, CLOSEST.fully, CLOSEST.from)
        : 1 - smoothstep(out, FARTHEST.from, FARTHEST.fully);
    });
    return Math.min(...freedoms);
  }

  /** Moves on in the walk cycle, as fast as the cat is moving. */
  advance(delta: number, { velocity, turnSpeed, nextGait }: Movement) {
    const travel = velocity.length() + Math.abs(turnSpeed) * TURN_RADIUS;
    const stride = STRIDE.slowest + STRIDE.perSpeed * velocity.length();
    const settling = this.areSettled ? 0 : SETTLING_PACE * (1 - nextGait);
    // Held back by a paw, it steps on until that paw gets its turn.
    const least = Math.max(settling, MAX_PACE * (1 - this.freedomToTurn));
    this.pace = clamp(travel / stride, least, MAX_PACE);
    this.cycle = euclideanModulo(this.cycle + this.pace * delta, 1);
  }

  /** Reads the pose of the current motion. Call it before adjusting the spine. */
  read() {
    for (const leg of this.all) {
      const { lower, heel, paw, animated } = leg;
      const position = worldPosition(paw);
      // Only a moving paw makes up for its offset, so none slides along the desk.
      const moved = position.distanceTo(animated.paw);
      const remaining = Math.max(0, 1 - moved / CORRECTED_OVER);
      leg.offset.multiplyScalar(remaining);
      leg.turned *= remaining;
      const end = worldPosition(heel ?? paw);
      animated.paw.copy(position);
      animated.pawRotation.copy(worldRotation(paw));
      animated.heelRotation = heel && worldRotation(heel);
      animated.tip.copy(lower.worldToLocal(end.clone()));
      animated.tipToPaw.copy(position).sub(end);
    }
  }

  /** Bends the legs so that the paws are where they should be. */
  place(delta: number, movement: Movement) {
    for (const leg of this.all) {
      if (this.stepping) {
        this.updateStep(leg, delta, movement);
        this.rollOff(leg, delta, movement);
        this.movePaw(leg, leg.spot, leg.heading - this.root.rotation.y);
        continue;
      }
      const target = leg.animated.paw.clone().add(leg.offset);
      leg.lift = this.surfaceBelowPaw(target);
      target.y += leg.lift;
      this.movePaw(leg, target, leg.turned);
    }
    this.freedomToTurn = this.stepping ? this.measureFreedom(movement) : 1;
  }

  /** Moves a front paw towards `target`: 0 leaves it where it is, 1 puts it there. */
  reach(side: Side, target: THREE.Vector3, amount: number) {
    const leg = this.legs[`front${side}`];
    const position = worldPosition(leg.paw).lerp(target, amount);
    const standing = DESK_Y + this.surfaceBelowPaw(position) + PAW_BONE_HEIGHT;
    position.y = Math.max(position.y, standing - KEY_TRAVEL);
    this.movePaw(leg, position, leg.turned * (1 - amount));
  }

  private get all() {
    return Object.values(this.legs);
  }

  private updateStep(leg: Leg, delta: number, movement: Movement) {
    const { spot } = leg;
    const phase = euclideanModulo(this.cycle - leg.touchDown, 1);
    const ground = DESK_Y + PAW_BONE_HEIGHT;

    if (leg.step && phase < STANCE) {
      leg.step = null;
      leg.lift = this.surfaceBelowPaw(spot);
      if (leg.isFront) this.onFrontPawDown(leg.lift);
    }
    if (!leg.step) spot.y = ground + leg.lift;
    if (phase < STANCE) return;

    // It lands half a stance before the body is right above it.
    const untilMidStance = (1 - phase + STANCE / 2) / Math.max(this.pace, LEAST_PACE);
    const landing = { ...movement, gait: movement.nextGait, bend: movement.nextBend };
    const wanted = this.landingOf(leg, landing, untilMidStance);
    if (!leg.step) {
      // While a turn waits for a paw, any paw steps: the turn gives it a place to go to.
      const needed =
        this.freedomToTurn < 0.5 ||
        isApart(spot, leg.heading, wanted.position, wanted.heading);
      if (!needed || phase > LATEST_START || this.pace === 0) return;
      leg.step = {
        from: spot.clone(),
        fromHeading: leg.heading,
        fromLift: leg.lift,
        start: phase,
        landing: wanted,
      };
    }

    const { from, fromHeading, fromLift, start } = leg.step;
    const { landing: plan } = leg.step;
    // A paw already in the air can't follow a sudden change of plan.
    const change = 1 - Math.exp(-STEP_CORRECTION * delta);
    plan.position.lerp(wanted.position, change);
    plan.heading = lerp(plan.heading, wanted.heading, change);
    const progress = (phase - start) / (1 - start);
    const eased = smoothstep(progress, 0, 1);
    spot.lerpVectors(from, plan.position, eased);
    leg.heading = lerp(fromHeading, plan.heading, eased);
    // Up early in the step or down late, to stay clear of the edge in between.
    const landingLift = this.surfaceBelowPaw(plan.position);
    const climbs = landingLift > fromLift;
    const climb = smoothstep(progress, climbs ? 0 : 0.4, climbs ? 0.6 : 1);
    // Over something in between, such as the mouse, it rises in time to clear it.
    const highest = Math.max(
      ...[0.2, 0.35, 0.5, 0.65, 0.8].map((share) =>
        this.surfaceBelowPaw(from.clone().lerp(plan.position, share)),
      ),
    );
    const over = Math.max(highest - Math.max(fromLift, landingLift), 0);
    const detour = over * Math.sqrt(Math.sin(Math.PI * clamp(progress, 0, 1)));
    leg.lift = Math.max(
      lerp(fromLift, landingLift, climb) + detour,
      this.surfaceBelowPaw(spot),
    );
    const length = Math.hypot(plan.position.x - from.x, plan.position.z - from.z);
    const fullHeight = STEP_HEIGHT * clamp(length / FULL_STEP, LEAST_HEIGHT, 1);
    // Rising over something is a step's height already.
    const height = Math.max(fullHeight - over, 0);
    // The exponent has it at its highest early in the step.
    spot.y = ground + leg.lift + height * Math.sin(Math.PI * progress ** 0.8);
  }

  /**
   * Tips the paw and the heel as far as the leg has got in its stance or step, and has the
   * shoulder blade or the hip go along with the paw, which is what makes for long steps.
   */
  private rollOff(leg: Leg, delta: number, movement: Movement) {
    const { spot, step, tipped, upper } = leg;
    const facing = new THREE.Vector3(0, 0, -1).applyAxisAngle(UP, this.root.rotation.y);
    const ahead = spot.clone().sub(this.placeOf(leg, movement).position).dot(facing);
    const phase = euclideanModulo(this.cycle - leg.touchDown, 1);

    const wanted = {
      paw: ROLL_OFF * smoothstep(-ahead, 0.05, 0.11),
      heel: lerp(HEEL_RISE.front, HEEL_RISE.back, smoothstep(-ahead, -0.08, 0.1)),
    };
    if (step) {
      const progress = (phase - step.start) / (1 - step.start);
      const length = Math.hypot(
        step.landing.position.x - step.from.x,
        step.landing.position.z - step.from.z,
      );
      // Folds right after leaving the ground, and is stretched out again to land.
      const fold = Math.sin(Math.PI * progress ** 0.6) * clamp(length / FULL_STEP, 0, 1);
      wanted.paw = FOLD * fold;
      wanted.heel += HEEL_RISE.back * fold;
    }
    tipped.paw = damp(tipped.paw, wanted.paw * movement.gait, 25, delta);
    tipped.heel = damp(tipped.heel, wanted.heel * movement.gait, 25, delta);
    if (!step) spot.y += TOES * Math.sin(Math.max(tipped.paw, 0));

    const glide = (leg.isFront ? SHOULDER_GLIDE : HIP_GLIDE) * clamp(ahead, -0.1, 0.1);
    const joint = worldPosition(upper).addScaledVector(facing, glide * movement.gait);
    if (leg.isFront) {
      const loaded = 0.5 + 0.5 * Math.cos(2 * Math.PI * (phase - STANCE / 2));
      joint.y += SHOULDER_RISE * loaded * movement.gait;
    }
    upper.position.copy(upper.parent!.worldToLocal(joint));
    upper.updateMatrixWorld(true);
  }

  /** Where the paw belongs, now or `seconds` from now if the cat keeps moving as it does. */
  private placeOf(leg: Leg, movement?: Movement, seconds = 0) {
    let heading = this.root.rotation.y;
    const position = leg.underBody.clone();
    if (movement) {
      const { x, z } = WALKING_SPOT[leg.isFront ? 'front' : 'hind'];
      const turning = smoothstep(Math.abs(movement.turnSpeed), 0.2, 0.7);
      const side = leg.side === 'L' ? -1 : 1;
      const width = lerp(Math.abs(position.x), x, movement.gait);
      position.x = side * Math.max(width, TURNING_WIDTH * turning);
      position.z = lerp(position.z, z, movement.gait);
      // In a curve, the front of the body points further into it than the rear.
      heading += movement.turnSpeed * seconds;
      heading += (leg.isFront ? 0.5 : -0.5) * movement.bend;
    }
    position.applyAxisAngle(UP, heading).add(this.root.position);
    if (movement) position.addScaledVector(movement.velocity, seconds);
    return { position, heading };
  }

  /** The same, but beside anything there that it wouldn't step on. */
  private landingOf(leg: Leg, movement?: Movement, seconds = 0) {
    const place = this.placeOf(leg, movement, seconds);
    const { x, z } = besideMouse(place.position.x, place.position.z);
    place.position.set(x, place.position.y, z);
    return place;
  }

  /** How far above the desk top a paw stands if its bone is at `position`. */
  private surfaceBelowPaw({ x, z }: THREE.Vector3) {
    const heading = this.root.rotation.y;
    return surfaceBelow(
      x - Math.sin(heading) * PAW_BONE_TO_MIDDLE,
      z - Math.cos(heading) * PAW_BONE_TO_MIDDLE,
    );
  }

  /** Bends a leg so its paw is at `target`, turned by `yaw` from how it's animated. */
  private movePaw(
    { upper, lower, heel, paw, animated, tipped }: Leg,
    target: THREE.Vector3,
    yaw: number,
  ) {
    const sideways = new THREE.Vector3(1, 0, 0).applyAxisAngle(UP, this.root.rotation.y);
    const turnedAndTipped = (angle: number) =>
      new THREE.Quaternion()
        .setFromAxisAngle(UP, yaw)
        .multiply(new THREE.Quaternion().setFromAxisAngle(sideways, -angle));
    const heelTurn = turnedAndTipped(tipped.heel);
    const tipToPaw = animated.tipToPaw.clone().applyQuaternion(heelTurn);
    reachLimb(upper, lower, animated.tip, target.clone().sub(tipToPaw));
    if (heel) setWorldRotation(heel, heelTurn.multiply(animated.heelRotation!));
    const position = lower.localToWorld(animated.tip.clone()).add(tipToPaw);
    paw.position.copy(paw.parent!.worldToLocal(position));
    setWorldRotation(paw, turnedAndTipped(tipped.paw).multiply(animated.pawRotation));
  }
}

function isApart(
  spot: THREE.Vector3,
  heading: number,
  otherSpot: THREE.Vector3,
  otherHeading: number,
) {
  return (
    Math.hypot(spot.x - otherSpot.x, spot.z - otherSpot.z) > OUT_OF_PLACE.distance ||
    Math.abs(wrapAngle(heading - otherHeading)) > OUT_OF_PLACE.angle
  );
}

function createLeg(
  bone: (name: string) => THREE.Object3D,
  end: 'front' | 'hind',
  side: Side,
): Leg {
  const isFront = end === 'front';
  return {
    isFront,
    side,
    upper: bone(isFront ? `UpperArm${side}` : `Hip${side}`),
    lower: bone(isFront ? `Arm${side}` : `Thigh${side}`),
    heel: isFront ? null : bone(`Heel${side}`),
    paw: bone(isFront ? `Paw${side}` : `Foot${side}`),
    touchDown: TOUCH_DOWN[`${end}${side}`],
    underBody: new THREE.Vector3(),
    animated: {
      paw: new THREE.Vector3(),
      pawRotation: new THREE.Quaternion(),
      heelRotation: null,
      tip: new THREE.Vector3(),
      tipToPaw: new THREE.Vector3(),
    },
    offset: new THREE.Vector3(),
    turned: 0,
    spot: new THREE.Vector3(),
    heading: 0,
    lift: 0,
    step: null,
    tipped: { paw: 0, heel: 0 },
  };
}
