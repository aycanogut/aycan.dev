import * as THREE from 'three';
import { DESK_Y, MUG } from '../config';
import type { Side } from './rig';

const vec = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const mirrored = (side: Side) => (side === 'L' ? -1 : 1);

/** Which way a hand points: along its fingers, with its back turned to `back`. */
function handTurn(fingers: THREE.Vector3, back: THREE.Vector3) {
  const z = fingers.clone().normalize().negate();
  const x = back.clone().cross(z).normalize();
  const y = z.clone().cross(x);
  return new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(x, y, z),
  );
}

/** A hand in the air, seen from its forearm (angles in radians). */
interface HandOnForearm {
  /** Turns the palm from facing down (0) to facing up (π). */
  roll: number;
  /** Bends the wrist towards the palm; negative is back. */
  bend: number;
}

export interface HandPose {
  /** Where the wrist is: in the scene, or seen from what it moves along with. */
  position: THREE.Vector3;
  movesWith?: 'head' | 'shoulder';
  /** Which way the hand points, in the same terms — or just how its wrist is held. */
  hand: THREE.Quaternion | HandOnForearm;
  /**
   * How far the fingers are closed (radians), all of them alike or each by itself, from the
   * index finger to the little one; 0 is resting on the keys.
   */
  curl: number | number[];
  /** Swings the thumb out in front of the palm (radians), to grasp something. */
  thumb?: number;
  /** How far a finger goes down to press something (radians), if not a key. */
  press?: number;
  /** Lifts the elbow out to the side (radians) instead of letting it hang. */
  elbowOut?: number;
}

/** The same pose for both hands, mirrored. */
export const both = (pose: (side: Side) => HandPose) => ({ L: pose('L'), R: pose('R') });

/** The same pose, a little way above: where to go first, or to come from. */
export const above = (pose: HandPose, height = 0.06): HandPose => ({
  ...pose,
  position: pose.position.clone().add(vec(0, height, 0)),
});

/** How far the fingers curl to make a fist (radians). */
const FIST = 1.75;

// ——— Hands on things ———

/** Just above the keyboard, `x` and `z` metres along it from the middle keys. */
export const onKeys = (side: Side, x = 0, z = 0): HandPose => ({
  position: vec(mirrored(side) * 0.105 + x, DESK_Y + 0.082, 0.24 + z),
  hand: handTurn(vec(-0.12 * mirrored(side), 0, -1), vec(0, 1, 0)),
  curl: -0.1,
});

/** Lying on the thighs, with the fingertips just short of the desk. */
export const onLap = (side: Side): HandPose => ({
  position: vec(mirrored(side) * 0.11, 0.66, 0.555),
  hand: handTurn(vec(-0.55 * mirrored(side), -0.1, -1), vec(0, 1, 0.1)),
  curl: 0.25,
});

/** The forearm lying across the desk, in front of the keyboard. */
export const onDesk = (side: Side): HandPose => ({
  position: vec(mirrored(side) * 0.07, DESK_Y + 0.04, 0.3),
  hand: handTurn(vec(-1 * mirrored(side), 0, -0.2), vec(0, 1, 0)),
  curl: 0.15,
  elbowOut: 0.68,
});

/** A loose fist the chin rests on, with the elbow on the desk (see `LEANING`). */
export const atChin = (side: Side): HandPose => ({
  position: vec(mirrored(side) * 0.03, -0.092, -0.088),
  movesWith: 'head',
  hand: handTurn(vec(-0.25 * mirrored(side), 1, 0.1), vec(0.2 * mirrored(side), 0, -1)),
  curl: 1.3,
  elbowOut: 0.36,
});
/** On its way there: not quite at the chin yet, and the elbow clears the desk's edge. */
export const nearChin = (side: Side): HandPose => ({
  ...above(atChin(side), -0.03),
  elbowOut: 0.7,
});

/** The right hand on the mouse, which is at `mouse`. */
export const onMouse = (mouse: THREE.Vector3): HandPose => ({
  position: vec(mouse.x - 0.012, DESK_Y + 0.066, mouse.z + 0.088),
  hand: handTurn(vec(0.12, -0.12, -1), vec(0, 1, 0)),
  curl: 0.05,
  press: 0.05,
});

// ——— The mug, held by the left hand ———

/** The wrist when the hand is around the mug, seen from the middle of its bottom. */
const MUG_GRIP = vec(-0.068, 0.04, 0.074);
const GRIP_TURN = handTurn(vec(0.1, 0, -1), vec(-1, 0.1, -0.1));
/** Drinking, the mug is turned around itself (radians), so the hand is at its side. */
const DRINKING_TURN = -0.8;
/** Where the rim of the mug rests, seen from the head. */
const LOWER_LIP = vec(0, 0.044, -0.099);

const OPEN = { curl: -0.25, thumb: 1.2 };
/** Every finger just touches the mug. */
const GRIPPING = { curl: [0.07, 0.27, 0.25, 0.06], thumb: 0.77 };

/**
 * Open, in front of the mug and a little to its left. The way from the keyboard to the mug
 * and back leads past here, or the fingers would sweep right through it.
 */
export const besideMug = (mug: THREE.Vector3): HandPose => ({
  position: MUG_GRIP.clone()
    .add(mug)
    .add(vec(-0.05, 0.03, 0.17)),
  hand: GRIP_TURN,
  ...OPEN,
});
export const aroundMug = (mug: THREE.Vector3, isGripping: boolean): HandPose => ({
  position: MUG_GRIP.clone().add(mug),
  hand: GRIP_TURN,
  ...(isGripping ? GRIPPING : OPEN),
});
/**
 * The rim of the mug at the lips. However far the mug is tipped towards the face (`tilt`, in
 * radians), its rim stays there.
 */
export function atLips(tilt: number): HandPose {
  const tipped = new THREE.Quaternion().setFromAxisAngle(vec(1, 0, 0), tilt);
  const nearestRim = vec(0, MUG.height, MUG.radius).applyQuaternion(tipped);
  const mug = LOWER_LIP.clone().sub(nearestRim);
  const turned = new THREE.Quaternion().setFromAxisAngle(vec(0, 1, 0), DRINKING_TURN);
  const mugTurn = tipped.clone().multiply(turned);
  return {
    position: MUG_GRIP.clone().applyQuaternion(mugTurn).add(mug),
    movesWith: 'head',
    hand: mugTurn.multiply(GRIP_TURN),
    ...GRIPPING,
    // With the elbow hanging down, the wrist couldn't bend enough to keep the mug upright.
    elbowOut: 0.7,
  };
}

// ——— Hands in the air, seen from the shoulder ———

/** Palms up beside the body: "what are you doing?" */
export const asking = (side: Side): HandPose => ({
  position: vec(mirrored(side) * 0.1, -0.05, -0.24),
  movesWith: 'shoulder',
  hand: { roll: 2.7, bend: -0.3 },
  curl: [-0.2, -0.1, 0, 0.1],
  elbowOut: 0.1,
});

/** The right index finger pointing ahead, at the screen: "did you do that?" */
export const pointing: HandPose = {
  position: vec(0.02, 0, -0.445),
  movesWith: 'shoulder',
  hand: { roll: 0.5, bend: 0 },
  curl: [-0.25, 1.5, 1.6, 1.65],
  elbowOut: 0.15,
};

/** A loose fist in front of the mouth, to laugh into. */
export const atMouth = (side: Side): HandPose => ({
  position: vec(mirrored(side) * 0.043, -0.047, -0.14),
  movesWith: 'head',
  hand: handTurn(
    vec(-0.35 * mirrored(side), 0.94, 0),
    vec(0.94 * mirrored(side), 0.35, 0),
  ),
  curl: 1.2,
  elbowOut: 0.1,
});

/**
 * On the way between the lap and the face: well in front of the chest, or the arm would have
 * to fold up completely to get past the shoulder.
 */
export const beforeChest = (side: Side): HandPose => ({
  position: vec(mirrored(side) * -0.03, -0.09, -0.26),
  movesWith: 'shoulder',
  hand: { roll: 0.4, bend: -0.2 },
  curl: 0.25,
  elbowOut: 0.2,
});

// The following are for stretching. Most are further away than the arms are long: that
// keeps them straight, so they swing from one to the next instead of folding up.

/** Fists drawn up in front of the chest, about to be pushed into the air. */
export const drawnUp = (side: Side): HandPose => ({
  position: vec(mirrored(side) * 0.05, -0.02, -0.2),
  movesWith: 'shoulder',
  hand: { roll: 1.3, bend: -0.1 },
  curl: FIST,
  elbowOut: 0.35,
});
/** Up, out and back, as far as they go. Any steeper, and they'd leave the picture. */
export const reachingUp = (side: Side): HandPose => ({
  position: vec(mirrored(side) * 0.36, 0.47, 0.1),
  movesWith: 'shoulder',
  hand: { roll: 0.6, bend: -0.1 },
  curl: FIST,
  elbowOut: 0.5,
});
/** Letting go: out to the sides… */
export const swingingOut = (side: Side): HandPose => ({
  position: vec(mirrored(side) * 0.62, 0.1, -0.05),
  movesWith: 'shoulder',
  hand: { roll: 0.7, bend: 0 },
  curl: 0.7,
  elbowOut: 0.2,
});
/** … and down. */
export const dropping = (side: Side): HandPose => ({
  position: vec(mirrored(side) * 0.5, -0.4, -0.12),
  movesWith: 'shoulder',
  hand: { roll: 0.8, bend: 0.1 },
  curl: 0.4,
  elbowOut: 0.1,
});

// ——— The body ———

/** How the body is held: angles in radians, lengths in metres, 0 is the typing pose. */
export interface Posture {
  /** Leaning back; negative leans in. */
  lean: number;
  /** Bending the upper back backwards; negative rounds it. */
  arch: number;
  /** Bending over to the right. */
  bend: number;
  /** Turning the upper body to the left. */
  twist: number;
  /** Sitting further back in the chair. */
  back: number;
  /** Raising both shoulders. */
  shrug: number;
  /** How full its lungs are, from breathing quietly (0) to a deep breath (1). */
  inhale: number;
  /** Raising the head from looking straight at something. */
  nod: number;
  /** Turning the head to the left. */
  turn: number;
  /** Tilting the head towards the right shoulder. */
  tilt: number;
  /** Raising the eyebrows. */
  brows: number;
  /** Closing the eyes, from open (0) to shut (1). */
  squint: number;
  /** Opening the mouth, from shut (0) to a big yawn (1). */
  mouth: number;
}

export const WORKING: Posture = {
  lean: 0,
  arch: 0,
  bend: 0,
  twist: 0,
  back: 0,
  shrug: 0,
  inhale: 0,
  nod: 0,
  turn: 0,
  tilt: 0,
  brows: 0,
  squint: 0,
  mouth: 0,
};
/** Left shoulder forward: the mug is further away than the arm is long. */
export const REACHING: Posture = { ...WORKING, lean: -0.17, twist: -0.3, nod: 0.2 };
/** Far enough over the desk to rest an elbow on it. */
export const LEANING: Posture = { ...WORKING, lean: -0.38, twist: 0.1, tilt: 0.1 };
/** Against the backrest, which gives a little. */
export const SITTING_BACK: Posture = { ...WORKING, lean: 0.24, back: 0.05 };
