import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { CAT_HOME } from '../config';
import { Spring } from '../figure/spring';
import { turnInWorld, worldPosition } from '../limb';
import { Legs, MID_STEP, type Side, TOUCH_DOWN } from './legs';
import { Tail } from './tail';

const UP = new THREE.Vector3(0, 1, 0);

/** From the model's own units to a cat of the right size for the desk (metres). */
const MODEL_SCALE = 0.1034;
/** How far the model's paws are below its origin, in its own units. */
const MODEL_FLOOR = 1.754;

/** The motions stored in the model, by their names there. */
const CLIPS = {
  sit: 'SittingIdle',
  sitDown: 'SitDown',
  stand: 'Idle',
  standUp: 'StandUp',
} as const;
type ClipName = keyof typeof CLIPS;
/** Seconds one motion takes to fade over to the next. */
const FADE = 0.2;

/** From this speed (metres per second) on, it moves its whole body the way a cat walks. */
const WALKING_SPEED = 0.12;
/** Turning by one radian per second counts as walking this fast. */
const TURNING_SPEED = 0.11;
/**
 * That way: with bent legs, so lower than it stands, and a little up and down with every
 * step (metres). Hips and chest turn and tip with their legs, the head is carried low and
 * in front, and level (radians).
 */
const WALK = {
  lower: 0.013,
  bounce: 0.002,
  turn: 0.09,
  tip: 0.05,
  neckDown: 0.45,
} as const;
/** How far the spine curves (radians) when turning by one radian per second. */
const CURVE = 0.65;
const MAX_CURVE = 0.9;
/** How far the chest rolls (radians) towards the leg it stands on when it lifts a paw. */
const LEAN = 0.13;
/** The number of bones in the tail, `Tail1` being the one at the body. */
const TAIL_BONES = 8;

const { clamp } = THREE.MathUtils;

/**
 * Plays the cat's motions, and adds to them what depends on the scene: paws that stay put
 * on the desk while the body moves over them, a spine that curves in turns, a head that
 * looks around, blinking, and paws that press keys.
 */
export class CatRig {
  /** The whole cat: its position on the desk and which way it faces (-z at rotation 0). */
  readonly root = new THREE.Group();
  readonly legs: Legs;

  /** Set by the behaviour while the cat is on its feet: metres and radians per second. */
  speed = 0;
  turnSpeed = 0;
  /** Added to walking ahead at `speed`: small corrections in any direction. */
  readonly drift = new THREE.Vector3();
  /** Set by the behaviour: how far it lowers its chest (radians). */
  crouch = 0;
  /** Set by the behaviour: the front paw it takes its weight off, if any. */
  lifted: Side | null = null;
  /** Set by the behaviour: asleep, it keeps its tail still. */
  asleep = false;

  private tail: Tail;
  private mixer: THREE.AnimationMixer;
  private actions: Record<ClipName, THREE.AnimationAction>;
  private current: ClipName = 'sit';
  /** How much of each motion is in the pose. */
  private weights = { sit: 0, sitDown: 0, stand: 1, standUp: 0 };
  private bones = new Map<string, THREE.Object3D>();
  /** Every bone as the motion left it, before this class adjusted it. */
  private played: {
    bone: THREE.Object3D;
    position: THREE.Vector3;
    rotation: THREE.Quaternion;
  }[];
  private body!: THREE.Mesh;

  /** 0 standing still, 1 walking. */
  private gait = new Spring(0, 9);
  private bend = new Spring(0, 9);
  private crouching = new Spring(0, 7);
  private lean = new Spring(0, 11);

  constructor({ scene: model, animations }: GLTF) {
    model.scale.setScalar(MODEL_SCALE);
    model.position.y = MODEL_FLOOR * MODEL_SCALE;
    this.root.add(model);
    this.root.position.set(...CAT_HOME.position);
    this.root.rotation.y = CAT_HOME.heading;

    model.traverse((object) => {
      // Bones are called e.g. `HeadL_22`; the number only says where it is in the file.
      if (object instanceof THREE.Bone)
        this.bones.set(object.name.replace(/_\d+$/, ''), object);
      if (!(object instanceof THREE.Mesh)) return;
      object.castShadow = object.name !== 'whiskers';
      object.receiveShadow = true;
      // Culling uses the bounds of the unposed mesh, which isn't where the cat is.
      object.frustumCulled = false;
      if (object.morphTargetDictionary) this.body = object;
    });
    this.played = [...this.bones.values()].map((bone) => ({
      bone,
      position: bone.position.clone(),
      rotation: bone.quaternion.clone(),
    }));

    this.mixer = new THREE.AnimationMixer(model);
    this.actions = Object.fromEntries(
      Object.entries(CLIPS).map(([name, clipName]) => {
        const clip = THREE.AnimationClip.findByName(animations, clipName)!;
        return [name, this.mixer.clipAction(clip).play()];
      }),
    ) as Record<ClipName, THREE.AnimationAction>;
    for (const name of ['sitDown', 'standUp'] as const) {
      this.actions[name].setLoop(THREE.LoopOnce, 1);
      this.actions[name].clampWhenFinished = true;
    }

    this.legs = new Legs(this.root, (name) => this.bone(name));
    this.updateMotion(0);
    this.legs.measureStance();

    this.weights = { sit: 1, sitDown: 0, stand: 0, standUp: 0 };
    this.updateMotion(0);
    const tailBones = Array.from({ length: TAIL_BONES }, (_, i) =>
      this.bone(`Tail${i + 1}`),
    );
    this.tail = new Tail(this.root, tailBones);
    this.update(0);
  }

  headPosition() {
    return worldPosition(this.bone('Head'));
  }

  /** The middle of the body, roughly. */
  middle() {
    return worldPosition(this.bone('SpineRoot')).lerp(this.headPosition(), 0.5);
  }

  /** On its feet, it walks and turns as `speed` and `turnSpeed` say. */
  get isOnFeet() {
    return this.current === 'stand';
  }

  /** Fades over to another motion. */
  play(name: ClipName) {
    if (name === this.current) return;
    if (name === 'stand') this.legs.startStepping();
    if (this.isOnFeet) this.legs.stopStepping();
    this.actions[name].reset();
    this.current = name;
  }

  /** Moves the cat along and puts it in the pose of its current motion. */
  update(delta: number) {
    const { root, turnSpeed } = this;
    const velocity = new THREE.Vector3(0, 0, -this.speed)
      .applyAxisAngle(UP, root.rotation.y)
      .add(this.drift);
    root.position.addScaledVector(velocity, delta);
    root.rotation.y += turnSpeed * delta;
    const nextBend = clamp(turnSpeed * CURVE, -MAX_CURVE, MAX_CURVE);
    const bend = this.bend.update(nextBend, delta);
    const moving = this.speed + Math.abs(turnSpeed) * TURNING_SPEED;
    const nextGait = this.isOnFeet ? clamp(moving / WALKING_SPEED, 0, 1) : 0;
    const gait = this.gait.update(nextGait, delta);
    const movement = { velocity, turnSpeed, bend, nextBend, gait, nextGait };
    if (this.isOnFeet) this.legs.advance(delta, movement);

    this.updateMotion(delta);
    this.legs.read();
    this.walkWithBody(gait);
    this.bendSpine(delta, bend);
    this.legs.place(delta, movement);

    const isSitting = this.current === 'sit' || this.current === 'sitDown';
    const isWalking = gait > 0.3;
    this.tail.update(delta, isSitting, isWalking ? this.legs.cycle : null, this.asleep);
  }

  /** Turns the head by `yaw` (left is positive) and `pitch` (up is positive). */
  look(yaw: number, pitch: number) {
    const turn = new THREE.Quaternion()
      .setFromAxisAngle(UP, yaw / 2)
      .multiply(new THREE.Quaternion().setFromAxisAngle(this.sideways(), pitch / 2));
    for (const name of ['Neck', 'Head']) turnInWorld(this.bone(name), turn);
  }

  /** Tips one ear forward, by `angle` radians. */
  twitchEar(side: Side, angle: number) {
    const backward = new THREE.Vector3(0, 0, 1).applyAxisAngle(UP, this.root.rotation.y);
    turnInWorld(
      this.bone(`Ear${side}`),
      new THREE.Quaternion().setFromAxisAngle(backward, side === 'L' ? -angle : angle),
    );
  }

  /** 0 = eyes open, 1 = shut. */
  setEyesShut(amount: number) {
    this.body.morphTargetInfluences![0] = amount;
  }

  private bone(name: string) {
    return this.bones.get(name)!;
  }

  /** The way its right side points. */
  private sideways() {
    return new THREE.Vector3(1, 0, 0).applyAxisAngle(UP, this.root.rotation.y);
  }

  /** Puts the bones in the pose of the recorded motions. */
  private updateMotion(delta: number) {
    this.updateWeights(delta);

    // The mixer skips bones whose value hasn't changed, so undo last frame's adjustments.
    for (const { bone, position, rotation } of this.played) {
      bone.position.copy(position);
      bone.quaternion.copy(rotation);
    }
    this.mixer.update(delta);
    for (const { bone, position, rotation } of this.played) {
      position.copy(bone.position);
      rotation.copy(bone.quaternion);
    }
    this.root.updateMatrixWorld(true);
  }

  private updateWeights(delta: number) {
    const { weights } = this;
    const names = Object.keys(weights) as ClipName[];
    let total = 0;
    for (const name of names) {
      const change = name === this.current ? delta / FADE : -delta / FADE;
      weights[name] = clamp(weights[name] + change, 0, 1);
      total += weights[name];
    }
    for (const name of names)
      this.actions[name].setEffectiveWeight(weights[name] / total);
  }

  /** What the body does in a walk; `gait` is how much of it (0…1). */
  private walkWithBody(gait: number) {
    if (gait < 0.001) return;
    const { frontL, hindL } = TOUCH_DOWN;
    /** Swings between 1 and -1 once per walk cycle, being at 1 at `phase`. */
    const swing = (phase: number) =>
      Math.cos(2 * Math.PI * (this.legs.cycle - phase)) * gait;
    /** Turns and tips a part of the body with the legs that it carries. */
    const goAlong = (name: string, touchDown: number) => {
      // The side whose paw lands is in front, and the side whose paw is in the air drops.
      const turn = new THREE.Quaternion()
        .setFromAxisAngle(UP, -WALK.turn * swing(touchDown))
        .multiply(this.tip(-WALK.tip * swing(touchDown - MID_STEP)));
      turnInWorld(this.bone(name), turn);
    };

    const spine = this.bone('SpineRoot');
    const bounce = WALK.bounce * Math.cos(4 * Math.PI * (this.legs.cycle - frontL));
    const position = worldPosition(spine);
    position.y -= (WALK.lower + bounce) * gait;
    spine.position.copy(spine.parent!.worldToLocal(position));
    spine.updateMatrixWorld(true);

    goAlong('LowerSpine', hindL);
    goAlong('UpperSpine', frontL);
    const down = -WALK.neckDown * gait;
    turnInWorld(this.bone('Neck'), this.nod(down));
    turnInWorld(this.bone('Head'), this.nod(-down));
  }

  /** A turn that raises the front of a bone by `angle`. */
  private nod(angle: number) {
    return new THREE.Quaternion().setFromAxisAngle(this.sideways(), angle);
  }

  /** A turn that tips a bone over to the cat's right by `angle`. */
  private tip(angle: number) {
    const ahead = new THREE.Vector3(0, 0, -1).applyAxisAngle(UP, this.root.rotation.y);
    return new THREE.Quaternion().setFromAxisAngle(ahead, angle);
  }

  /** Curves the spine into a turn, lowers the chest, and leans off a lifted paw. */
  private bendSpine(delta: number, bend: number) {
    const crouch = this.crouching.update(this.crouch, delta);
    const towards = this.lifted === null ? 0 : this.lifted === 'L' ? 1 : -1;
    const lean = this.lean.update(towards, delta) * LEAN;

    const turn = new THREE.Quaternion().setFromAxisAngle(UP, -bend / 2);
    turnInWorld(this.bone('LowerSpine'), turn);
    turn
      .setFromAxisAngle(UP, bend / 2)
      .multiply(this.tip(lean))
      .multiply(this.nod(-crouch));
    turnInWorld(this.bone('UpperSpine'), turn);
  }
}
