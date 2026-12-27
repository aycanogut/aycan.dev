import * as THREE from 'three';
import { DESK_EDGE, DESK_Y, SCREEN_LEFT, SCREEN_RIGHT } from '../config';
import { Spring } from '../figure/spring';
import { turnInWorld, worldPosition } from '../limb';
import { surfaceBelow } from './surface';

/**
 * The two ways it holds its tail, from the first bone to the last, in degrees.
 * `yaw` is seen from above: 0 points straight back, 90 to its right and 180 ahead.
 * `pitch` is how far it points up.
 */
const WRAPPED = {
  yaw: [40, 70, 97, 122, 146, 166, 186, 208],
  pitch: [-30, -22, -4, 0, 0, 0, 0, 4],
};
const RAISED = {
  yaw: [0, 0, 0, 0, 0, 0, 0, 0],
  pitch: [26, 30, 38, 48, 56, 54, 42, 22],
};

/** Close to the monitor it holds it up straight, and out of the way (degrees). */
const UPRIGHT_PITCH = [38, 58, 74, 84, 88, 86, 80, 70];
/** How far the tail's base is from the monitor when it starts to, and when it's up. */
const RAISES_TAIL = { from: 0.34, fully: 0.16 } as const;

/** Half the thickness of the tail at its base and at its tip (metres). */
const RADIUS = { base: 0.019, tip: 0.012 } as const;
/** How far the middle of the tail stays from the monitor. */
const SCREEN_MARGIN = 0.035;

/** How strongly it gives way to the side it lies on, rather than to the nearest one. */
const SIDE_BIAS = 2.5;

const UP = new THREE.Vector3(0, 1, 0);
/** The screen's left end, the way along it to the right, and the way it faces. */
const SCREEN_START = new THREE.Vector3(SCREEN_LEFT.x, 0, SCREEN_LEFT.z);
const SCREEN_ALONG = new THREE.Vector3(SCREEN_RIGHT.x, 0, SCREEN_RIGHT.z).sub(
  SCREEN_START,
);
const SCREEN_WIDTH = SCREEN_ALONG.length();
SCREEN_ALONG.normalize();
const SCREEN_FACING = SCREEN_ALONG.clone().cross(UP);

const { clamp, degToRad, lerp, smoothstep } = THREE.MathUtils;
const random = (min: number, max: number) => min + Math.random() * (max - min);

interface Segment {
  bone: THREE.Object3D;
  /** How far along the tail it is: 0 at the base, 1 at the tip. */
  along: number;
  /** 1 lies wrapped around the cat, 0 stands up. */
  wrap: Spring;
  /** Which way it points, seen from above, in the world. */
  yaw: Spring;
}

/** A movement the cat makes with its tail now and then. */
interface Gesture {
  /** Seconds since it began; it starts at the base and travels to the tip. */
  time: number;
  duration: number;
  /** How far it swings (degrees). */
  swing: number;
  /** How much of the tail joins in: the higher, the more it's only the tip. */
  tipOnly: number;
}

/**
 * Moves the cat's tail. None of it is recorded: every bone heads for where the cat wants
 * it, later and slower towards the tip, so that the tail trails behind whatever the cat
 * does. It lies on top of the desk and stays out of the monitor.
 */
export class Tail {
  private root: THREE.Object3D;
  private segments: Segment[];
  private boneLength: number;

  private walking = new Spring(0, 5);
  /** How far into the walk cycle it is, or was when it stopped. */
  private stride = 0;
  private calm = new Spring(0, 2);
  /** 1 holds it upright, to stay clear of the monitor. */
  private upright = new Spring(0, 5);
  private time = random(0, 100);
  private gesture: Gesture | null = null;
  private nextGesture = random(1.5, 4);

  constructor(root: THREE.Object3D, bones: THREE.Object3D[]) {
    this.root = root;
    const heading = root.rotation.y;
    this.segments = bones.map((bone, index) => {
      const along = index / (bones.length - 1);
      return {
        bone,
        along,
        wrap: new Spring(1, lerp(9, 5, along)),
        yaw: new Spring(heading + degToRad(WRAPPED.yaw[index]), lerp(12, 5, along)),
      };
    });
    this.boneLength = worldPosition(bones[0]).distanceTo(worldPosition(bones[1]));
  }

  /**
   * `wrapped`: whether it's sitting, or about to. `stride`: how far into a walk cycle it
   * is (0…1), or null when it isn't walking. `calm`: true when it's asleep.
   */
  update(delta: number, wrapped: boolean, stride: number | null, calm: boolean) {
    this.time += delta;
    this.walking.update(stride === null ? 0 : 1, delta);
    if (stride !== null) this.stride = stride;
    this.calm.update(calm ? 1 : 0, delta);
    this.updateGesture(delta, calm || stride !== null);

    const start = worldPosition(this.segments[0].bone);
    const toScreen = start.clone().sub(SCREEN_START).dot(SCREEN_FACING);
    const { from, fully } = RAISES_TAIL;
    const upright = this.upright.update(1 - smoothstep(toScreen, fully, from), delta);
    // The bones point along their own y axis.
    const pointing = new THREE.Vector3(0, 1, 0)
      .transformDirection(this.segments[0].bone.matrixWorld)
      .normalize();
    const turn = new THREE.Quaternion();
    this.segments.forEach((segment, index) => {
      const { bone, along } = segment;
      const wrap = segment.wrap.update(wrapped ? 1 : 0, delta);
      const swing = this.swing(along);
      const yaw = lerp(RAISED.yaw[index], WRAPPED.yaw[index], wrap);
      // Lying down, the tip lifts a little when it flicks.
      const flicked = wrap * along ** 2 * Math.min(Math.abs(swing) * 0.35, 14);
      const raised = lerp(RAISED.pitch[index], UPRIGHT_PITCH[index], upright);
      const pitch = lerp(raised, WRAPPED.pitch[index], wrap) + flicked;

      const heading =
        segment.yaw.update(this.root.rotation.y + degToRad(yaw), delta) + degToRad(swing);
      const level = Math.cos(degToRad(pitch));
      const wanted = new THREE.Vector3(
        Math.sin(heading) * level,
        Math.sin(degToRad(pitch)),
        Math.cos(heading) * level,
      );
      this.keepClear(start, wanted, lerp(RADIUS.base, RADIUS.tip, along));

      // Each bone starts from the direction of the one before, so the tail never twists.
      turnInWorld(bone, turn.setFromUnitVectors(pointing, wanted));
      pointing.copy(wanted);
      start.addScaledVector(wanted, this.boneLength);
    });
  }

  /** How far (degrees) the tail is out to the side at `along`. */
  private swing(along: number) {
    const walking = this.walking.value;
    const step = Math.sin(this.stride * 2 * Math.PI - along * 2.2);
    // Two slow waves of different lengths never line up the same way again.
    const drift = Math.sin(this.time * 0.7 - along * 2) + Math.sin(this.time * 0.43);
    const resting = (1 - walking) * (1 - this.calm.value);
    const swing =
      walking * lerp(4, 15, along) * step + resting * lerp(0.5, 4, along) * drift;

    if (!this.gesture) return swing;
    const { time, duration, swing: size, tipOnly } = this.gesture;
    const progress = clamp((time - along * 0.18) / duration, 0, 1);
    // Out quickly, back at leisure.
    const out = Math.sin(Math.PI * progress ** 0.7) ** 2;
    return swing - size * along ** tipOnly * out;
  }

  /** Now and then it flicks the tip, or sweeps the whole tail along the desk. */
  private updateGesture(delta: number, still: boolean) {
    if (this.gesture) {
      this.gesture.time += delta;
      if (this.gesture.time > this.gesture.duration + 0.2) this.gesture = null;
      return;
    }
    this.nextGesture -= delta;
    if (this.nextGesture > 0) return;
    // Often two flicks in a row, then nothing for a while.
    this.nextGesture = Math.random() < 0.4 ? random(0.05, 0.3) : random(3, 8);
    if (still) return;
    const flick = Math.random() < 0.7;
    this.gesture = flick
      ? { time: 0, duration: random(0.6, 0.9), swing: random(35, 65), tipOnly: 2.5 }
      : { time: 0, duration: random(2, 3), swing: random(14, 26), tipOnly: 1 };
  }

  /**
   * Turns `direction`, in which a bone points from `start`, as far as it takes to keep
   * the bone's end out of the monitor, the desk and what's on it.
   */
  private keepClear(start: THREE.Vector3, direction: THREE.Vector3, radius: number) {
    const endOf = () => start.clone().addScaledVector(direction, this.boneLength);
    // Getting clear of one can push it into the other, so go over both twice.
    for (let round = 0; round < 2; round++) {
      // Beside the monitor the limit recedes, so the tail slides around its end.
      const across = endOf().sub(SCREEN_START).dot(SCREEN_ALONG);
      const beside = Math.max(-across, across - SCREEN_WIDTH, 0);
      const inFront = start.clone().sub(SCREEN_START).dot(SCREEN_FACING);
      this.lean(direction, SCREEN_FACING, SCREEN_MARGIN - beside - inFront);

      const { x, z } = endOf();
      // Off the desk's edge, it may hang down.
      if (Math.abs(z) > DESK_EDGE) continue;
      this.lean(direction, UP, DESK_Y + surfaceBelow(x, z) + radius - start.y);
    }
  }

  /** Turns `direction` so a bone gets at least `distance` further along `axis`. */
  private lean(direction: THREE.Vector3, axis: THREE.Vector3, distance: number) {
    // Already too close, it comes away gradually instead of folding back over itself.
    const least = clamp(distance / this.boneLength, -1, 0.3);
    const missing = least - direction.dot(axis);
    if (missing <= 0) return;
    // Pointing straight at the obstacle it could go either way: prefer the side that the
    // tail lies on, or it would flip from one to the other.
    const side = new THREE.Vector3(1, 0, 0).applyAxisAngle(UP, this.root.rotation.y);
    const across = direction
      .clone()
      .addScaledVector(side, missing * SIDE_BIAS)
      .projectOnPlane(axis);
    if (across.lengthSq() < 1e-6) return;
    across.setLength(Math.sqrt(1 - least * least));
    direction.copy(across).addScaledVector(axis, least);
  }
}
