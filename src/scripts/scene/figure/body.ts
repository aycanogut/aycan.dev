import * as THREE from 'three';
import { DESK_EDGE, DESK_Y, KEYBOARD } from '../config';
import { worldRotation } from '../limb';
import { THUMB } from './keys';
import { onKeys, WORKING, type HandPose, type Posture } from './poses';
import { FINGERS, FigureRig, SIDES, type Side } from './rig';
import { smoothMax } from './smooth';
import { Spring } from './spring';

const { clamp, damp, smoothstep } = THREE.MathUtils;
const random = (min: number, max: number) => min + Math.random() * (max - min);

/** Slow, never quite repeating movement between about -1 and 1. */
const drift = (time: number, seed: number) =>
  0.6 * Math.sin(time * 0.43 + seed * 2.1) + 0.4 * Math.sin(time * 0.97 + seed * 5.3);
/** The quick, uneven shaking of muscles that are pulling as hard as they can. */
const tremble = (time: number, seed: number) =>
  0.6 * Math.sin(time * 33 + seed * 2.1) + 0.4 * Math.sin(time * 47 + seed * 5.3);

/** How quickly it gets into a posture: the big parts of the body take their time. */
const POSTURE_SPEEDS: Record<keyof Posture, number> = {
  lean: 5.5,
  arch: 5.5,
  bend: 5,
  twist: 5.5,
  back: 5.5,
  shrug: 9,
  inhale: 4.5,
  nod: 8,
  turn: 7,
  tilt: 7,
  brows: 25,
  squint: 12,
  mouth: 9,
};

/** How far the hair moves off the back, in metres per radian the neck bends back or turns. */
const HAIR_PUSH = { bend: 0.05, turn: 0.013 };

/** How far the eyes turn in their sockets (radians). */
const EYE_REACH = 0.45;

const curlOf = ({ curl }: HandPose, finger: number) =>
  typeof curl === 'number' ? curl : curl[finger];

/** Which way a vector points: `yaw` to the left of straight ahead, `pitch` upwards. */
const direction = ({ x, y, z }: THREE.Vector3) => ({
  yaw: Math.atan2(-x, -z),
  pitch: Math.atan2(y, Math.hypot(x, z)),
});

interface Arm {
  x: Spring;
  y: Spring;
  z: Spring;
  /** The hand's rotation, and one ahead of it which it follows (as in `Spring`). */
  rotation: THREE.Quaternion;
  rotationGuide: THREE.Quaternion;
  forearm: THREE.Quaternion;
  curls: Spring[];
  thumb: Spring;
  elbowOut: Spring;
  /** Seconds since each finger last went for a key; the thumb is the last one. */
  strokes: number[];
  /** The finger that stays down on a key. */
  heldKey: number | null;
  /** How far it's lifted off the desk on its way to something else (metres). */
  lift: Spring;
}

/** How long a finger takes to push a key down (seconds). */
export const KEY_TRAVEL = 0.05;

/** How far down a finger is, 0…1, some time after it went for a key. */
const pressDepth = (seconds: number) =>
  seconds < KEY_TRAVEL
    ? smoothstep(seconds, 0, KEY_TRAVEL)
    : Math.exp((KEY_TRAVEL - seconds) * 14);

/** How far the fingertips are in front of the wrist when a hand points straight ahead. */
const FINGER_REACH = 0.135;

/**
 * How low a wrist may be for its fingers to clear the keyboard, and the desk's edge on the
 * way between the desk and the lap. The fingertips are `reach` metres in front of it.
 */
function lowestWrist({ x, z }: THREE.Vector3, reach: number) {
  const fingertips = z - reach;
  const besideKeys = smoothstep(Math.abs(x) - KEYBOARD.width / 2, 0.04, 0.09);
  const overKeys = 1 - smoothstep(fingertips - KEYBOARD.front, 0, 0.05);
  const besideBody = smoothstep(Math.abs(x), 0.36, 0.46);
  const nearEdge = smoothstep(z - DESK_EDGE, -0.085, -0.025);
  const overEdge = nearEdge * (1 - smoothstep(fingertips - DESK_EDGE, 0, 0.04));
  return (
    DESK_Y -
    0.08 +
    Math.max(0.15 * overKeys * (1 - besideKeys), 0.125 * overEdge * (1 - besideBody))
  );
}

interface Foot {
  /** How far it has slid forward from where it is while typing (metres). */
  forward: number;
  /** Toes up (positive) or heel up (radians). */
  pitch: number;
}

/**
 * Moves the figure's body. The behaviour only says where things should be: a posture,
 * something to look at, a pose for each hand and foot. Springs carry the body there, and
 * breathing, swaying, blinking and hair that lags behind the head are added on top, so
 * it's never completely still.
 */
export class Body {
  readonly rig: FigureRig;

  posture: Posture = { ...WORKING };
  /** What it's looking at — a function because it may move. Null faces straight ahead. */
  lookAt: (() => THREE.Vector3) | null = null;
  hands: Record<Side, HandPose> = { L: onKeys('L'), R: onKeys('R') };
  /** How quickly the hands get where they're going (see `Spring`). */
  handSpeed = 19;
  feet: Record<Side, Foot> = {
    L: { forward: 0, pitch: 0 },
    R: { forward: 0, pitch: 0 },
  };
  /** Busy at the keyboard, which makes a foot restless. */
  typing = false;
  /** From 0 to 1: laughing, talking, shaking its head, and pulling with all its might. */
  laughing = 0;
  talking = 0;
  shaking = 0;
  straining = 0;

  private time = 0;
  private held: Record<keyof Posture, Spring>;
  private steadyGaze = new Spring(1, 7);
  private headYaw = new Spring(0, 10);
  private headPitch = new Spring(-0.14, 10);
  private headShake = new Spring(0, 12);
  private gazeYaw = new Spring(0, 45);
  private gazePitch = new Spring(0, 45);
  private strain = new Spring(0, 9);
  private laugh = new Spring(0, 9);
  private talk = new Spring(0, 14);
  private hairMid = new Spring(0, 15);
  private hairEnd = new Spring(0, 10);
  private arms: Record<Side, Arm>;
  private stance: Record<Side, { forward: Spring; pitch: Spring }>;
  private typingEase = 0;
  private nextBlink = random(1.5, 4);
  private blink = 0;

  constructor(model: THREE.Object3D) {
    this.rig = new FigureRig(model);
    this.held = Object.fromEntries(
      Object.entries(POSTURE_SPEEDS).map(([part, speed]) => [part, new Spring(0, speed)]),
    ) as Record<keyof Posture, Spring>;
    this.arms = {
      L: this.createArm('L', this.hands.L),
      R: this.createArm('R', this.hands.R),
    };
    const createStance = () => ({ forward: new Spring(0, 7), pitch: new Spring(0, 9) });
    this.stance = { L: createStance(), R: createStance() };
  }

  update(delta: number) {
    this.time += delta;
    this.typingEase = damp(this.typingEase, this.typing ? 1 : 0, 12, delta);
    const posture = this.easeIntoPosture(delta);

    this.rig.reset();
    this.moveTrunk(posture, delta);
    this.rig.applyTurns();
    this.moveFeet(delta);
    this.moveHead(posture, delta);
    this.rig.applyTurns();
    this.rig.leanOnChair();
    for (const side of SIDES) this.moveArm(side, posture, delta);
    this.moveFace(posture, delta);
  }

  /** A finger goes for a key, is down after `KEY_TRAVEL` and goes straight up again. */
  press(side: Side, finger: number) {
    this.arms[side].strokes[finger] = 0;
  }

  /** A finger goes for a key and stays on it, until the next `release`. */
  hold(side: Side, finger: number) {
    this.press(side, finger);
    this.arms[side].heldKey = finger;
  }

  release(side: Side) {
    this.arms[side].heldKey = null;
  }

  /** How far a hand still is from where it's supposed to be (metres). */
  distanceToGo(side: Side) {
    const { x, y, z } = this.arms[side];
    const target = this.wristTarget(this.hands[side], side);
    return target.distanceTo(new THREE.Vector3(x.value, y.value, z.value));
  }

  /** Whether a hand is within `tolerance` metres of where it's supposed to be, and still. */
  hasArrived(side: Side, tolerance: number) {
    const { x, y, z } = this.arms[side];
    const speed = Math.hypot(x.velocity, y.velocity, z.velocity);
    return this.distanceToGo(side) < tolerance && speed < 0.12;
  }

  private createArm(side: Side, pose: HandPose): Arm {
    const { position } = pose;
    const rotation = pose.hand as THREE.Quaternion;
    const curls = Array.from(
      { length: FINGERS },
      (_, i) => new Spring(curlOf(pose, i), 16),
    );
    return {
      x: new Spring(position.x, 19),
      y: new Spring(position.y, 19),
      z: new Spring(position.z, 19),
      rotation: rotation.clone(),
      rotationGuide: rotation.clone(),
      forearm: worldRotation(this.rig.bone(`forearm${side}`)),
      curls,
      thumb: new Spring(0, 16),
      elbowOut: new Spring(0, 12),
      strokes: Array.from({ length: FINGERS + 1 }, () => Infinity),
      heldKey: null,
      lift: new Spring(0, 28),
    };
  }

  private easeIntoPosture(delta: number) {
    const parts = Object.keys(this.held) as (keyof Posture)[];
    return Object.fromEntries(
      parts.map((part) => [part, this.held[part].update(this.posture[part], delta)]),
    ) as unknown as Posture;
  }

  // ——— Trunk, legs and head ———

  private moveTrunk(posture: Posture, delta: number) {
    const { rig, time } = this;
    const breath = Math.sin(time * 1.55) * (1 - posture.inhale);
    // Quick little shakes of the shoulders.
    const laugh =
      this.laugh.update(this.laughing, delta) *
      Math.sin(time * 27) *
      (0.6 + 0.4 * Math.sin(time * 2.3));
    const strain = this.strain.update(this.straining, delta) * tremble(time, 1);

    const lean = posture.lean + 0.012 * drift(time, 1) + 0.006 * laugh;
    const arch = posture.arch + 0.004 * strain;
    const twist = posture.twist + 0.025 * drift(time, 2);
    const sway = 0.014 * drift(time, 3);
    rig.slideBack(posture.back);
    rig.turn('hips', lean * 0.35 - arch * 0.15, twist * 0.2, sway);
    rig.turn('spine', lean * 0.4 + arch * 0.5, twist * 0.4, -sway - posture.bend * 0.5);
    rig.turn(
      'chest',
      lean * 0.25 + arch * 0.65 + 0.008 * breath,
      twist * 0.4,
      -sway * 0.6 - posture.bend * 0.5,
    );
    rig.liftChest(0.0025 * breath + 0.01 * posture.inhale + 0.004 * laugh);
  }

  /** The feet stay on the floor, whatever the hips do; the right heel likes to bounce. */
  private moveFeet(delta: number) {
    const restless = smoothstep(Math.sin(this.time * 0.35), 0.1, 0.4);
    const bounce = Math.max(0, Math.sin(this.time * 13)) * restless * this.typingEase;
    for (const side of SIDES) {
      const { forward, pitch } = this.stance[side];
      forward.update(this.feet[side].forward, delta);
      pitch.update(this.feet[side].pitch, delta);
      const heel = side === 'R' ? 0.09 * bounce : 0;
      this.rig.placeFoot(side, forward.value, pitch.value - heel);
    }
  }

  private moveHead(posture: Posture, delta: number) {
    const { rig, time } = this;
    let yaw = 0;
    let pitch = 0;
    if (this.lookAt) {
      ({ yaw, pitch } = direction(this.lookAt().clone().sub(rig.eyePosition())));
      yaw = clamp(yaw, -1.1, 1.1);
      pitch = clamp(pitch, -0.6, 0.4) * 0.8;
    }
    // Looking at something, the head stays on it while the body leans and turns.
    const steady = this.steadyGaze.update(this.lookAt ? 1 : 0, delta);
    const shake = this.headShake.update(this.shaking, delta) * 0.17 * Math.sin(time * 9);
    const headYaw =
      this.headYaw.update(yaw, delta) +
      posture.turn -
      posture.twist * steady +
      0.03 * drift(time, 4) +
      shake;
    const lift =
      this.headPitch.update(pitch, delta) +
      posture.nod +
      0.02 * drift(time, 5) -
      (posture.lean + posture.arch) * 0.85 * steady;
    const tilt = posture.tilt + 0.02 * drift(time, 6);
    rig.turn('neck', lift * 0.4, headYaw * 0.35, -tilt * 0.4);
    rig.turn('head', lift * 0.6, headYaw * 0.65, -tilt * 0.6);

    // Hair follows the head late. Its ends lie on the back, where they slide sideways a
    // little as the head draws them along.
    const mid = this.hairMid.update(headYaw, delta);
    const end = this.hairEnd.update(mid, delta);
    // It keeps hanging down when the neck bends back, and is pushed off the hood.
    rig.turn('hairMid', -lift * 0.4, mid * 0.2, (mid - headYaw) * 0.25);
    rig.liftHair(Math.max(0, lift) * HAIR_PUSH.bend + headYaw ** 2 * HAIR_PUSH.turn);
    rig.turn('hairEnd', 0, 0, end * 0.12 + (end - mid) * 0.3 + 0.012 * drift(time, 8));
  }

  // ——— Arms ———

  private moveArm(side: Side, posture: Posture, delta: number) {
    const arm = this.arms[side];
    const { rig } = this;
    const pose = this.hands[side];
    const speed = this.handSpeed;
    const target = this.wristTarget(pose, side);
    this.moveStrokes(arm, delta);
    // Pressing a key moves the whole hand a touch, not just the finger.
    const pressed = pressDepth(Math.min(...arm.strokes));
    const wrist = new THREE.Vector3(
      arm.x.update(target.x, delta, speed),
      arm.y.update(target.y, delta, speed) - 0.004 * pressed,
      arm.z.update(target.z, delta, speed),
    );
    const seed = side === 'L' ? 9 : 10;
    wrist.y += 0.002 * drift(this.time * 2, seed);
    wrist.y += 0.0025 * this.strain.value * tremble(this.time, seed);
    // On a longer way the hand lifts off instead of sliding across the desk — higher if
    // there's something in its way, or will be in a moment.
    const velocity = new THREE.Vector3(arm.x.velocity, arm.y.velocity, arm.z.velocity);
    const travelling = Math.hypot(velocity.x, velocity.z);
    const hop = pose.movesWith ? 0 : 0.05 * smoothstep(travelling, 0.15, 0.9);
    const fingers = new THREE.Vector3(0, 0, -FINGER_REACH).applyQuaternion(arm.rotation);
    const missing = (place: THREE.Vector3) =>
      lowestWrist(place, Math.max(0, -fingers.z)) - place.y;
    const soon = wrist.clone().addScaledVector(velocity, 0.12);
    const inTheWay = Math.max(missing(wrist), missing(soon));
    wrist.y += arm.lift.update(smoothMax(hop, inTheWay, 0.015), delta);
    rig.reach(side, wrist, delta, {
      elbowOut: arm.elbowOut.update(pose.elbowOut ?? 0, delta),
      shrug: posture.shrug + 0.004 * posture.inhale,
    });

    this.turnHand(arm, pose, side, 1 - Math.exp(-speed * delta));
    this.moveFingers(arm, pose, side, delta);
  }

  /** Where a pose has the wrist right now, in the scene. */
  private wristTarget({ position, movesWith }: HandPose, side: Side) {
    if (movesWith === 'head') return this.rig.bone('head').localToWorld(position.clone());
    if (movesWith === 'shoulder')
      return position
        .clone()
        .applyQuaternion(worldRotation(this.rig.bone('chest')))
        .add(this.rig.shoulderPosition(side));
    return position;
  }

  private turnHand(arm: Arm, pose: HandPose, side: Side, share: number) {
    const { rig } = this;
    const forearm = worldRotation(rig.bone(`forearm${side}`));
    let rotation: THREE.Quaternion;
    if (pose.hand instanceof THREE.Quaternion) {
      rotation = pose.hand.clone();
      if (pose.movesWith === 'head')
        rotation.premultiply(worldRotation(rig.bone('head')));
    } else {
      rotation = rig.handOnForearm(side, pose.hand.roll, pose.hand.bend);
      // In the air a hand goes along with the arm it's on.
      const moved = forearm.clone().multiply(arm.forearm.clone().invert());
      arm.rotationGuide.premultiply(moved);
      arm.rotation.premultiply(moved);
    }
    arm.forearm.copy(forearm);
    arm.rotationGuide.slerp(rotation, share);
    arm.rotation.slerp(arm.rotationGuide, share);
    rig.turnHand(side, arm.rotation);
  }

  private moveStrokes(arm: Arm, delta: number) {
    for (let finger = 0; finger < arm.strokes.length; finger++) {
      arm.strokes[finger] += delta;
      if (finger === arm.heldKey)
        arm.strokes[finger] = Math.min(arm.strokes[finger], KEY_TRAVEL);
    }
  }

  private moveFingers(arm: Arm, pose: HandPose, side: Side, delta: number) {
    arm.curls.forEach((curl, finger) => {
      curl.update(curlOf(pose, finger), delta);
      const idle = 0.05 * drift(this.time * 2.2, finger + (side === 'L' ? 20 : 30));
      const press = (pose.press ?? 0.32) * pressDepth(arm.strokes[finger]);
      this.rig.curlFinger(side, finger, curl.value + idle + press);
    });
    // In a fist the thumb lies across the fingers — the middle one, as the index may point.
    const folded = 0.7 * smoothstep(arm.curls[1].value, 0.6, 1.2);
    this.rig.opposeThumb(side, arm.thumb.update(pose.thumb ?? 0, delta));
    this.rig.curlThumb(side, folded + 0.28 * pressDepth(arm.strokes[THUMB]));
  }

  // ——— Face ———

  private moveFace({ brows, squint, mouth }: Posture, delta: number) {
    this.nextBlink -= delta;
    if (this.nextBlink < -0.1) this.nextBlink = random(2, 5.5);
    this.blink = damp(this.blink, this.nextBlink < 0 ? 1 : 0, 32, delta);
    const laugh = this.laugh.value;
    this.rig.setEyesShut(Math.max(this.blink, squint, laugh * 0.55));
    this.rig.raiseBrows(brows);

    const { time } = this;
    const syllable = 0.5 + 0.5 * Math.sin(time * 19 + 2 * Math.sin(time * 3.1));
    const talk = this.talk.update(this.talking, delta) * 0.4 * syllable;
    this.rig.openMouth(Math.max(mouth, talk, laugh * (0.4 + 0.12 * Math.sin(time * 27))));

    // The eyes jump to something new at once, and turn back as the head catches up.
    let gaze = { yaw: 0, pitch: 0 };
    if (this.lookAt) {
      const toTarget = this.lookAt().clone().sub(this.rig.eyePosition());
      toTarget.applyQuaternion(worldRotation(this.rig.bone('head')).invert());
      gaze = direction(toTarget);
    }
    this.rig.turnEyes(
      this.gazeYaw.update(clamp(gaze.yaw, -EYE_REACH, EYE_REACH), delta),
      this.gazePitch.update(clamp(gaze.pitch, -EYE_REACH, EYE_REACH), delta),
    );
  }
}
