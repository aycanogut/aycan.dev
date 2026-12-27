import * as THREE from 'three';
import { ARMREST, BENDS, DESK_EDGE, DESK_Y } from '../config';
import {
  reachLimb,
  setWorldRotation,
  turnInWorld,
  worldPosition,
  worldRotation,
} from '../limb';
import { soften } from './smooth';
import { Spring } from './spring';

export type Side = 'L' | 'R';
export const SIDES: Side[] = ['L', 'R'];
export const FINGERS = 4;

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const euler = new THREE.Euler();
const turn = new THREE.Quaternion();
const UNTURNED = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
/** Square to the upper back, which slopes. */
const OFF_THE_BACK = new THREE.Vector3(0, 0.6, 0.8);

/** How far raising an arm lifts its shoulder, and reaching far pulls it along (metres). */
const SHOULDER_LIFT = 0.05;
const SHOULDER_PULL = 0.035;

/** An elbow leaning on something is this high above it: the sleeve gives a little (metres). */
const ELBOW_RADIUS = 0.038;
/** As low as an elbow ever hangs, where there's nothing to lean on (y). */
const NO_SUPPORT = 0.64;

/** How far a wrist can bend (radians). */
const WRIST_LIMITS = { palm: 1.2, back: 1.3, thumb: 0.35, littleFinger: 0.6 };

/** How far the jaw drops in a big yawn (radians). */
const YAWN = 0.42;

/** Where a shoe touches the floor when it's tipped up or down, seen from the ankle. */
const HEEL = new THREE.Vector3(0, -0.099, 0.04);
const BALL = new THREE.Vector3(0, -0.099, -0.085);

/**
 * Where the figure's back meets the chair, as points in the typing pose, and how far the
 * cushion in that place stands out from the backrest's hinge (metres).
 */
const CHAIR_CONTACTS = [
  { bone: 'spine', point: [0, 0.665, 0.803], cushion: 0.14 },
  { bone: 'chest', point: [0, 0.87, 0.779], cushion: 0.137 },
  { bone: 'head', point: [0, 1.15, 0.7], cushion: 0.153 },
] as const;

const mirrored = (side: Side) => (side === 'L' ? -1 : 1);

/**
 * How low an elbow can be at a place seen from above: on the desk, or on an armrest. Their
 * edges are ramps, so that an elbow gets pushed up in time instead of jumping up.
 */
function lowestElbow({ x, z }: THREE.Vector3) {
  const { x: armrestX, y: armrestY, front } = ARMREST;
  const onDesk = 1 - smoothstep(z, DESK_EDGE + 0.02, DESK_EDGE + 0.14);
  const besideArmrest = smoothstep(Math.abs(x), armrestX + 0.05, armrestX + 0.11);
  const onArmrest = smoothstep(z, front - 0.11, front - 0.02) - besideArmrest;
  return Math.max(
    lerp(NO_SUPPORT, DESK_Y + ELBOW_RADIUS, onDesk),
    lerp(NO_SUPPORT, armrestY + ELBOW_RADIUS, Math.max(0, onArmrest)),
  );
}

/**
 * Moves the figure's skeleton (part of figure.glb). Every bone rests
 * unrotated in the typing pose, with its axes along the scene's: the figure faces -z, so
 * a positive x rotation tips a bone back or up, a positive y rotation turns it left.
 *
 * Each frame starts from that pose again: `reset`, turn the body, `applyTurns`, then
 * place the hands and feet. The body's limits are kept here, whatever it's asked to do:
 * shoulders come along with the arms, and wrists only bend as far as wrists do.
 */
export class FigureRig {
  private bones = new Map<string, THREE.Object3D>();
  /** Where every bone is in its parent while typing. */
  private rest = new Map<string, THREE.Vector3>();
  private armLength: number;
  /** How far the elbows are out to rest on something (radians). */
  private elbowSwings = { L: new Spring(0, 28), R: new Spring(0, 28) };
  private ankles: Record<Side, THREE.Vector3>;
  private eyes: {
    eyeball: THREE.Object3D;
    pupil: THREE.Object3D;
    pupilWidth: number;
  }[];
  private brows: { object: THREE.Object3D; restY: number }[];
  private backrest: THREE.Object3D;
  private backrestTip: number;
  private chairContacts: {
    bone: THREE.Object3D;
    point: THREE.Vector3;
    cushion: number;
  }[];

  constructor(model: THREE.Object3D) {
    const figure = model.getObjectByName('figure')!;
    figure.updateWorldMatrix(true, true);
    figure.traverse((object) => {
      if (object instanceof THREE.Bone) {
        this.bones.set(object.name, object);
        this.rest.set(object.name, object.position.clone());
      }
      // Culling uses the bounds of the unposed mesh, which isn't where the figure is.
      if (object instanceof THREE.SkinnedMesh) object.frustumCulled = false;
    });
    this.armLength =
      this.rest.get('forearmR')!.length() + this.rest.get('handR')!.length();
    this.ankles = {
      L: worldPosition(this.bone('footL')),
      R: worldPosition(this.bone('footR')),
    };
    this.eyes = SIDES.map((side) => {
      const eyeball = figure.getObjectByName(`eye${side}`)!;
      const pupil = figure.getObjectByName(`pupil${side}`)!;
      return { eyeball, pupil, pupilWidth: pupil.scale.x };
    });
    this.brows = SIDES.map((side) => {
      const object = figure.getObjectByName(`brow${side}`)!;
      return { object, restY: object.position.y };
    });

    this.backrest = model.getObjectByName('backrest')!;
    this.backrestTip = this.backrest.rotation.x;
    this.chairContacts = CHAIR_CONTACTS.map(({ bone: name, point, cushion }) => {
      const bone = this.bone(name);
      return { bone, point: bone.worldToLocal(new THREE.Vector3(...point)), cushion };
    });
  }

  bone(name: string) {
    return this.bones.get(name)!;
  }

  /** Half-way between the eyes. */
  eyePosition() {
    return this.bone('head').localToWorld(new THREE.Vector3(0, 0.108, -0.083));
  }

  wristPosition(side: Side) {
    return worldPosition(this.bone(`hand${side}`));
  }

  /** Where a shoulder is, before its arm pulls it along. */
  shoulderPosition(side: Side) {
    const shoulder = this.rest.get(`upperArm${side}`)!.clone();
    shoulder.add(this.rest.get(`collarbone${side}`)!);
    return this.bone('chest').localToWorld(shoulder);
  }

  // ——— Body ———

  /** Puts every bone back into the typing pose. */
  reset() {
    for (const [name, bone] of this.bones) {
      bone.quaternion.identity();
      bone.position.copy(this.rest.get(name)!);
    }
  }

  /** Rotates a bone further, by Euler angles in radians. */
  turn(name: string, x: number, y = 0, z = 0) {
    this.bone(name).quaternion.multiply(turn.setFromEuler(euler.set(x, y, z, 'YXZ')));
  }

  /** Slides the whole body back in its chair by `distance` metres. */
  slideBack(distance: number) {
    this.bone('hips').position.z += distance;
  }

  /** Raises the chest by `height` metres, as when breathing in. */
  liftChest(height: number) {
    this.bone('chest').position.y += height;
  }

  /** Moves the hair off the hood by `distance` metres; its ends stay close to the back. */
  liftHair(distance: number) {
    this.bone('hairMid').position.addScaledVector(OFF_THE_BACK, distance);
    this.bone('hairEnd').position.addScaledVector(OFF_THE_BACK, distance * 0.3);
  }

  /** Recalculates where everything is, after turning the body and before placing hands. */
  applyTurns() {
    this.bone('hips').updateMatrixWorld(true);
  }

  /** Tips the chair's backrest as far back as the figure's back pushes it. */
  leanOnChair() {
    const hinge = worldPosition(this.backrest);
    const pushed = this.chairContacts.map(({ bone, point, cushion }) => {
      const { y, z } = bone.localToWorld(point.clone()).sub(hinge);
      return Math.acos(clamp(-cushion / Math.hypot(y, z), -1, 1)) - Math.atan2(y, z);
    });
    this.backrest.rotation.x = Math.max(this.backrestTip, ...pushed);
  }

  // ——— Arms and legs ———

  /**
   * Bends an arm so its wrist is at `position`. The elbow hangs down, or is lifted out to
   * the side by `elbowOut` radians. The shoulder comes along as the arm goes up or reaches
   * far; `shrug` lifts it further (metres).
   */
  reach(
    side: Side,
    position: THREE.Vector3,
    delta: number,
    { elbowOut = 0, shrug = 0 } = {},
  ) {
    this.moveShoulder(side, position, shrug);
    const upperArm = this.bone(`upperArm${side}`);
    const shoulder = worldPosition(upperArm);
    const direction = position.clone().sub(shoulder);
    const distance = direction.length();
    direction.divideScalar(distance);

    // The last bit of straightening an arm turns the elbow the most, so ease into it. And
    // it can't fold up completely: the forearm ends up against the upper arm.
    const { armLength } = this;
    const straightened = soften(distance, armLength * 0.93, armLength * 0.998);
    const reached = -soften(-straightened, armLength * -0.36, armLength * -0.3);
    const wrist = shoulder.addScaledVector(direction, reached);
    const forearmTip = this.rest.get(`hand${side}`)!;
    reachLimb(upperArm, this.bone(`forearm${side}`), forearmTip, wrist);
    turnInWorld(upperArm, turn.setFromAxisAngle(direction, -elbowOut * mirrored(side)));
    this.supportElbow(side, direction, delta);

    for (const { bend, limb, share } of BENDS) {
      const { quaternion } = this.bone(limb + side);
      this.bone(bend + side).quaternion.slerpQuaternions(UNTURNED, quaternion, share);
    }
  }

  /** Turns a hand to `rotation`, as far as its wrist lets it. */
  turnHand(side: Side, rotation: THREE.Quaternion) {
    const { palm, back, thumb, littleFinger } = WRIST_LIMITS;
    const { flexion, deviation } = this.wristAngles(side, rotation);
    const bent = clamp(flexion, -back, palm);
    const sideways = clamp(deviation, -littleFinger, thumb);
    // Which way the forearm points as seen from the hand, before and after the limits.
    const wanted = this.forearmFromHand(side, rotation);
    const allowed = new THREE.Vector3(
      Math.sin(sideways) * mirrored(side),
      Math.sin(bent) * Math.cos(sideways),
      -Math.cos(bent) * Math.cos(sideways),
    );
    const correction = turn.setFromUnitVectors(allowed, wanted);
    const hand = this.bone(`hand${side}`);
    setWorldRotation(hand, rotation.clone().multiply(correction));

    // The end of the forearm turns along with the palm, so the wrist itself never twists.
    const { x, y, z, w } = hand.quaternion;
    const twist = this.rest.get(`hand${side}`)!.clone().normalize();
    twist.multiplyScalar(twist.dot(new THREE.Vector3(x, y, z)));
    this.bone(`wrist${side}`).quaternion.set(twist.x, twist.y, twist.z, w).normalize();
  }

  /**
   * How far the wrist would bend for a hand turned to `rotation` (radians): `flexion` is
   * towards the palm, `deviation` towards the thumb; negative is the other way.
   */
  wristAngles(side: Side, rotation: THREE.Quaternion) {
    const { x, y, z } = this.forearmFromHand(side, rotation);
    return {
      flexion: Math.atan2(y, -z),
      deviation: Math.asin(clamp(x * mirrored(side), -1, 1)),
    };
  }

  /**
   * The rotation of a hand held in line with its forearm. `roll` turns the palm from
   * facing down (0) to facing up (π); `bend` bends the wrist towards the palm.
   */
  handOnForearm(side: Side, roll: number, bend: number) {
    const fingers = this.rest.get(`hand${side}`)!.clone().normalize();
    const z = fingers.clone().negate();
    const x = UP.clone().cross(z).normalize();
    const y = z.clone().cross(x);
    return new THREE.Quaternion()
      .setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z))
      .premultiply(turn.setFromAxisAngle(fingers, roll * mirrored(side)))
      .multiply(turn.setFromEuler(euler.set(-bend, 0, 0)))
      .premultiply(worldRotation(this.bone(`forearm${side}`)));
  }

  /** Curls a finger (0 = index … 3 = little) by `angle` radians from resting on the keys. */
  curlFinger(side: Side, finger: number, angle: number) {
    // Its tip only folds in once the finger closes, and straightens as it stretches out.
    // In a fist it stops at the palm.
    const fold = clamp(angle - 0.3, 0, 1) + 3.5 * Math.min(0, angle + 0.15);
    this.turn(`finger${side}${finger}`, -angle);
    this.turn(`fingertip${side}${finger}`, -fold);
  }

  /** Folds the thumb across the palm by `angle` radians. */
  curlThumb(side: Side, angle: number) {
    this.turn(`thumb${side}`, -angle * 0.5, -angle * mirrored(side));
  }

  /**
   * Swings the thumb out in front of the palm by `angle` radians. On its way it turns
   * towards the little finger, to lie across from the fingers instead of sticking up.
   */
  opposeThumb(side: Side, angle: number) {
    const across = smoothstep(angle, 0, 0.7);
    this.turn(`thumb${side}`, -angle, 0, across * mirrored(side));
  }

  /**
   * Puts a foot on the floor `forward` metres in front of where it is while typing.
   * A positive `pitch` (radians) raises the toes, a negative one the heel.
   */
  placeFoot(side: Side, forward: number, pitch: number) {
    const foot = this.bone(`foot${side}`);
    const rotation = new THREE.Quaternion().setFromEuler(euler.set(pitch, 0, 0));
    const onFloor = pitch > 0 ? HEEL : BALL;
    const ankle = this.ankles[side].clone().add(onFloor);
    ankle.sub(onFloor.clone().applyQuaternion(rotation));
    ankle.z -= forward;
    reachLimb(this.bone(`thigh${side}`), this.bone(`shin${side}`), foot.position, ankle);
    setWorldRotation(foot, rotation);
  }

  // ——— Face ———

  /** 0 = mouth shut, 1 = as wide open as in a big yawn. */
  openMouth(amount: number) {
    this.turn('jaw', -YAWN * amount);
  }

  /** 0 = eyes open, 1 = shut: only the dark line of the lashes is left then. */
  setEyesShut(amount: number) {
    for (const { eyeball, pupil, pupilWidth } of this.eyes) {
      eyeball.scale.y = lerp(1, 0.1, amount);
      pupil.scale.x = pupilWidth * lerp(1, 2.2, smoothstep(amount, 0.6, 1));
    }
  }

  /** Turns the eyes in their sockets: to the left, and up (radians). */
  turnEyes(yaw: number, pitch: number) {
    for (const { eyeball } of this.eyes) eyeball.rotation.set(pitch, yaw, 0, 'YXZ');
  }

  /** Raises the eyebrows by `height` metres. */
  raiseBrows(height: number) {
    for (const { object, restY } of this.brows) object.position.y = restY + height;
  }

  // ——— Helpers ———

  /**
   * An elbow that would sink into the desk or an armrest swings out until it rests on it.
   * The shoulder and the wrist stay where they are; `axis` is the direction from the one to
   * the other.
   */
  private supportElbow(side: Side, axis: THREE.Vector3, delta: number) {
    const upperArm = this.bone(`upperArm${side}`);
    const elbow = worldPosition(this.bone(`forearm${side}`));

    // It swings on a circle around the axis, on which `down` points to the lowest place.
    const fromAxis = elbow.clone().sub(worldPosition(upperArm)).projectOnPlane(axis);
    const down = UP.clone().negate().projectOnPlane(axis);
    const outwards = axis.clone().cross(down).multiplyScalar(-mirrored(side));
    const hangsAt = Math.atan2(fromAxis.dot(outwards), fromAxis.dot(down));
    const depth = fromAxis.length() * down.length();
    const middle = elbow.y - fromAxis.y;
    const restsAt = Math.acos(clamp((middle - lowestElbow(elbow)) / depth, -1, 1));

    const missing = clamp(restsAt - hangsAt, 0, 1);
    const swing = this.elbowSwings[side].update(missing, delta);
    turnInWorld(upperArm, turn.setFromAxisAngle(axis, -swing * mirrored(side)));
  }

  /** The direction from elbow to wrist, in the axes of a hand turned to `rotation`. */
  private forearmFromHand(side: Side, rotation: THREE.Quaternion) {
    return worldPosition(this.bone(`hand${side}`))
      .sub(worldPosition(this.bone(`forearm${side}`)))
      .normalize()
      .applyQuaternion(rotation.clone().invert());
  }

  /** Swings a collarbone so that the shoulder goes along with an arm reaching for `wrist`. */
  private moveShoulder(side: Side, wrist: THREE.Vector3, shrug: number) {
    const toWrist = wrist
      .clone()
      .sub(this.shoulderPosition(side))
      .divideScalar(this.armLength)
      .applyQuaternion(worldRotation(this.bone('chest')).invert());
    const raised = smoothstep(toWrist.y, -0.05, 0.95);
    const stretched = smoothstep(toWrist.length(), 0.86, 1.1);

    const shoulder = this.rest.get(`upperArm${side}`)!;
    const moved = shoulder.clone();
    moved.addScaledVector(toWrist.normalize(), SHOULDER_PULL * stretched);
    moved.y += SHOULDER_LIFT * raised + shrug;
    const collarbone = this.bone(`collarbone${side}`);
    collarbone.quaternion.setFromUnitVectors(
      shoulder.clone().normalize(),
      moved.normalize(),
    );
    collarbone.updateMatrixWorld(true);
  }
}
