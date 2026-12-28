import * as THREE from 'three';
import type { Cat } from '../cat';
import { DESK_Y } from '../config';
import type { KeyPress } from '../../play/terminal';
import type { CodeScreen } from '../screen';
import { Body, KEY_TRAVEL } from './body';
import { BACKSPACE, keyFor, THUMB } from './keys';
import {
  above,
  aroundMug,
  asking,
  atChin,
  atLips,
  atMouth,
  beforeChest,
  besideMug,
  both,
  drawnUp,
  dropping,
  LEANING,
  nearChin,
  onDesk,
  onKeys,
  onLap,
  onMouse,
  pointing,
  REACHING,
  reachingUp,
  SITTING_BACK,
  swingingOut,
  WORKING,
} from './poses';
import type { Side } from './rig';

/** A behaviour step: runs a little every frame, receiving the frame's `delta` in seconds. */
type Script = Generator<void, void, number>;

const { lerp, smoothstep } = THREE.MathUtils;
const random = (min: number, max: number) => min + Math.random() * (max - min);
const vec = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Where the eyes rest while working: the middle of the monitor. */
const SCREEN = () => vec(0.02, DESK_Y + 0.33, -0.2);
const KEYBOARD = () => vec(0, DESK_Y, 0.1);

/** How quickly the hands move (see `Spring`): over the keys, to pick something up, … */
const TYPING_SPEED = 19;
const REACHING_SPEED = 11;
const RELAXED_SPEED = 9;
/** … and when they're led along a path, which they have to stay close to. */
const STEADY_SPEED = 40;

/** How far the mug is tipped towards the face (radians): on its way there, and to drink. */
const MUG_CARRIED = 0.2;
const MUG_TIPPED = 0.62;

/** How far the left hand moves over to have its thumb on Cmd, next to the space bar. */
const COMMAND_X = -0.062;
/** Holding a key down, it repeats after a moment, this many times per second. */
const KEY_REPEAT_DELAY = 0.35;
const KEY_REPEAT_RATE = 26;

/** How far the pointer moves on the screen (pixels) per metre of the mouse on the desk. */
const POINTER_SPEED = 20000;
/** It has seen enough of any video after this long (seconds). */
const MAX_VIDEO_SECONDS = 8;
/** How long it sits ready while a visitor thinks, before it goes back to its habits. */
const PATIENCE = 9;

/**
 * The figure's behaviour: it types in bursts, stops to think, drinks from its mug,
 * stretches — and stops working altogether when the cat takes over the keyboard.
 *
 * Like the cat's, what it's doing is a script (a generator) advanced every frame. Scripts
 * only say where the body should be (see `Body`), and work the things on the desk: what
 * changes on the screen does so because a finger has just pressed a key for it.
 */
export class Figure {
  private body: Body;
  private screen: CodeScreen;
  private cat: Cat;
  private script: Script;
  /** What it still wants to do before any of its habits comes back. */
  private breaks: (() => Script)[] = [];

  private mug: THREE.Object3D;
  /** While it's held: where the mug is relative to the hand. */
  private mugInHand: THREE.Matrix4 | null = null;
  private mouse: THREE.Object3D;
  /** Where the mouse belongs, and where the pointer is then. */
  private mousePlace: THREE.Vector3;
  private pointerPlace: THREE.Vector2;
  private isHoldingMouse = false;

  constructor(model: THREE.Object3D, screen: CodeScreen, cat: Cat) {
    this.body = new Body(model);
    this.screen = screen;
    this.cat = cat;
    this.mug = model.getObjectByName('mug')!;
    this.mouse = model.getObjectByName('mouse')!;
    this.mousePlace = this.mouse.position.clone();
    this.pointerPlace = screen.pointer.clone();
    this.script = this.work();
    this.script.next();
    this.update(0);
  }

  update(delta: number) {
    this.script.next(delta);
    this.body.update(delta);
    this.carryMug();
    this.moveMouse();
  }

  /** Its hands are on the keys. */
  get isTyping() {
    return this.body.typing;
  }

  // ——— Working ———

  private *work(): Script {
    while (true) {
      if (this.catIsInTheWay()) yield* this.watchCat();
      yield* this.type(random(3.5, 7));
      // No breaks while a visitor wants something typed.
      if (this.catIsInTheWay() || (this.screen.isInUse && this.screen.nextKey)) continue;
      if (this.screen.isFinished && !this.screen.isInUse) yield* this.startNewFile();
      else yield* this.nextBreak();
    }
  }

  /** Mostly a short look at the code; otherwise one of its habits, never one twice. */
  private nextBreak() {
    if (Math.random() < 0.45) return this.checkWork();
    if (this.breaks.length === 0)
      this.breaks = shuffled([
        () => this.think(),
        () => this.drink(),
        () => this.stretch(),
        () => this.glanceAtCat(),
      ]);
    return this.breaks.pop()!();
  }

  /** Types the code key by key for a while, with short hesitations. */
  private *type(seconds: number): Script {
    const { body, screen } = this;
    // Never sits down to it in quite the same way.
    body.posture = {
      ...WORKING,
      lean: random(-0.09, 0.05),
      twist: random(-0.06, 0.06),
      tilt: random(-0.07, 0.07),
    };
    body.lookAt = SCREEN;
    yield* this.putHandsOnKeys();

    body.typing = true;
    body.handSpeed = TYPING_SPEED;
    let untilDown = random(0.15, 0.3);
    /** The key that a finger is on its way down to. */
    let pressed: KeyPress | null = null;
    let untilGlance = random(1.5, 4);
    /** How long it has been waiting for a visitor to say what it should type. */
    let waited = 0;
    const isDone = () => (screen.isInUse ? waited > PATIENCE : elapsed > seconds);
    let elapsed = 0;
    while (pressed || !isDone()) {
      if (this.catIsInTheWay()) break;
      if (screen.isFinished && !screen.isInUse && !pressed) break;
      const next: KeyPress | null = pressed ?? screen.nextKey;
      if (!next) {
        body.hands = { L: onKeys('L'), R: onKeys('R') };
        body.lookAt = SCREEN;
        untilDown = 0.08;
        waited += yield;
        continue;
      }
      waited = 0;
      const { side, finger, x, z } = keyFor(next.character);
      body.hands[side] = onKeys(side, x, z); // on its way there before it presses
      if (!pressed && untilDown <= KEY_TRAVEL) {
        body.press(side, finger);
        pressed = next;
      }
      if (untilDown <= 0) {
        const wordEnds = /\W/.test(next.character);
        next.type();
        pressed = null;
        // The further behind the visitor, the quicker.
        untilDown = random(0.06, 0.15) / (1 + screen.backlog * 0.25);
        if (wordEnds && !screen.isInUse && Math.random() < 0.2)
          untilDown += random(0.15, 0.5);
      }
      // A quick look down at the keys now and then.
      body.lookAt = untilGlance < 0.6 ? KEYBOARD : SCREEN;
      if (untilGlance <= 0) untilGlance = random(3, 5.5);

      const delta = yield;
      elapsed += delta;
      untilDown -= delta;
      untilGlance -= delta;
    }
    body.lookAt = SCREEN;
    body.typing = false;
  }

  /** Stops, leans in and reads what it wrote. */
  private *checkWork(): Script {
    this.body.lookAt = SCREEN;
    this.body.posture = { ...WORKING, lean: -0.05, tilt: random(-0.12, 0.12) };
    yield* this.wait(random(0.9, 1.8));
  }

  /** Reads through the finished file once more, then goes on with an empty one. */
  private *startNewFile(): Script {
    yield* this.checkWork();
    // Cmd + N: the left thumb holds the one while the right hand presses the other.
    const { finger, x, z } = keyFor('n');
    this.body.hands = { L: onKeys('L', COMMAND_X), R: onKeys('R', x, z) };
    yield* this.arrive('L');
    this.body.hold('L', THUMB);
    yield* this.wait(0.15);
    yield* this.pressDown('R', finger);
    this.screen.openNewFile();
    this.body.release('L');
    yield* this.wait(0.6);
  }

  // ——— Breaks ———

  /** Leans on the desk with its chin on its hand, then has it. */
  private *think(): Script {
    const { body } = this;
    body.lookAt = SCREEN;
    body.handSpeed = REACHING_SPEED;
    body.posture = { ...LEANING, nod: 0.05 };
    // The left hand clears the keyboard on its way, and again on the way back.
    body.hands = { L: above(onDesk('L')), R: nearChin('R') };
    yield* this.pass('L');
    body.hands.L = onDesk('L');
    // The fist is there first, then the chin sinks onto it.
    yield* this.wait(0.7);
    body.handSpeed = RELAXED_SPEED;
    body.hands.R = atChin('R');
    yield* this.wait(random(1.7, 2.7));
    // It looks up with its eyes; the chin stays where it is.
    body.posture = { ...body.posture, tilt: 0.06, nod: -0.02, turn: -0.2 };
    body.lookAt = () => vec(-0.25, 1.25, -0.4);
    yield* this.wait(random(1, 1.8));
    body.lookAt = SCREEN;
    body.handSpeed = REACHING_SPEED;
    body.posture = { ...WORKING, brows: 0.006 };
    body.hands = { L: above(onDesk('L')), R: above(onKeys('R')) };
    yield* this.pass('L');
  }

  private *drink(): Script {
    const { body, mug } = this;
    const place = mug.position.clone();
    body.handSpeed = REACHING_SPEED;
    body.lookAt = () => mug.position;
    body.posture = REACHING;
    body.hands = { L: besideMug(place), R: onKeys('R', 0.01, 0.03) };
    yield* this.pass('L');
    body.hands.L = aroundMug(place, false);
    yield* this.arrive('L');
    body.hands.L = aroundMug(place, true);
    yield* this.wait(0.25);
    const hand = body.rig.bone('handL');
    this.mugInHand = hand.matrixWorld.clone().invert().multiply(mug.matrixWorld);

    body.handSpeed = RELAXED_SPEED;
    body.lookAt = SCREEN;
    body.hands.L = atLips(MUG_CARRIED);
    body.posture = { ...WORKING, lean: 0.09 };
    // The last bit goes quicker, or the mug would hover in front of the mouth.
    yield* this.pass('L', 0.05);
    body.handSpeed = TYPING_SPEED;
    body.posture = { ...body.posture, mouth: 0.1 };
    yield* this.arrive('L', 0.008);
    body.posture = { ...body.posture, nod: 0.2, squint: 0.4 };
    yield* this.tipMug(MUG_CARRIED, MUG_TIPPED, 0.75);
    yield* this.wait(random(0.6, 1.2));
    body.posture = { ...body.posture, mouth: 0, squint: 0 };
    yield* this.tipMug(MUG_TIPPED, MUG_CARRIED, 0.45);
    body.handSpeed = RELAXED_SPEED;
    body.lookAt = () => place;
    body.posture = REACHING;
    body.hands.L = aroundMug(place, true);
    yield* this.arrive('L', 0.002);
    this.mugInHand = null;
    mug.position.copy(place);
    mug.rotation.set(0, 0, 0);
    body.hands.L = aroundMug(place, false);
    yield* this.wait(0.2);
    body.handSpeed = REACHING_SPEED;
    body.hands.L = besideMug(place);
    yield* this.pass('L');
  }

  /** Tips the mug at its lips from one angle to another (radians). */
  private *tipMug(from: number, to: number, seconds: number): Script {
    this.body.handSpeed = STEADY_SPEED;
    for (let time = 0; time < seconds; time += yield)
      this.body.hands.L = atLips(lerp(from, to, smoothstep(time / seconds, 0, 1)));
    this.body.hands.L = atLips(to);
  }

  /**
   * A proper stretch with a yawn. It sinks into the chair, draws its fists up while
   * breathing in and pushes them into the air, legs and all. Then it turns and arches a
   * little further still — and lets go all at once.
   */
  private *stretch(): Script {
    const { body } = this;
    // Its head sinks and its eyes fall shut.
    body.posture = { ...WORKING, lean: -0.02, arch: -0.08, nod: -0.2, squint: 0.75 };
    yield* this.wait(0.6);

    body.lookAt = null;
    body.handSpeed = 10;
    body.posture = {
      ...SITTING_BACK,
      inhale: 0.6,
      shrug: 0.02,
      nod: 0.08,
      squint: 0.9,
      mouth: 0.35,
    };
    body.hands = both(drawnUp);
    body.feet = { L: { forward: 0.1, pitch: 0 }, R: { forward: 0.08, pitch: 0 } };
    yield* this.wait(0.75);

    body.handSpeed = 6.5;
    const stretched = {
      ...SITTING_BACK,
      arch: 0.2,
      inhale: 1,
      shrug: 0.03,
      nod: 0.3,
      squint: 1,
      mouth: 1,
    };
    body.posture = stretched;
    body.hands = both(reachingUp);
    body.feet = { L: { forward: 0.24, pitch: 0.3 }, R: { forward: 0.17, pitch: 0.35 } };
    yield* this.wait(1);
    // Towards the camera first: that's where the yawn is seen best.
    body.straining = 1;
    body.posture = { ...stretched, arch: 0.28, twist: -0.28, turn: -0.2, bend: 0.06 };
    yield* this.wait(random(1, 1.4));
    body.posture = { ...stretched, arch: 0.28, twist: 0.08, turn: -0.2, bend: -0.06 };
    yield* this.wait(0.7);

    body.straining = 0;
    body.handSpeed = 12;
    body.posture = { ...SITTING_BACK, shrug: -0.008, nod: 0.05, squint: 0.8, mouth: 0.3 };
    body.hands = both(swingingOut);
    body.feet = { L: { forward: 0.12, pitch: 0 }, R: { forward: 0.1, pitch: 0 } };
    yield* this.wait(0.3);
    body.hands = both(dropping);
    yield* this.wait(0.28);
    body.handSpeed = REACHING_SPEED;
    body.posture = {
      ...SITTING_BACK,
      arch: -0.05,
      shrug: -0.008,
      nod: -0.15,
      squint: 0.8,
    };
    body.hands = both(onLap);
    yield* this.wait(random(0.8, 1.2));

    body.lookAt = SCREEN;
    body.posture = { ...WORKING, lean: 0.04 };
    body.feet = { L: { forward: 0, pitch: 0 }, R: { forward: 0, pitch: 0 } };
    yield* this.wait(0.4);
  }

  private *glanceAtCat(): Script {
    this.body.lookAt = () => this.cat.headPosition();
    this.body.posture = { ...WORKING, lean: 0.03, tilt: 0.1 };
    yield* this.wait(random(1.4, 2.2));
    this.body.lookAt = SCREEN;
    yield* this.wait(0.3);
  }

  // ——— When the cat takes over ———

  /** Hands off the keyboard until the cat has gone again, then puts things right. */
  private *watchCat(): Script {
    const { body } = this;
    body.handSpeed = REACHING_SPEED;
    body.posture = { ...SITTING_BACK, brows: 0.009, mouth: 0.15 };
    body.lookAt = () => this.cat.headPosition();
    body.hands = both(onLap);
    yield* this.waitForCat(0.9);
    body.posture = { ...SITTING_BACK, brows: 0.005 };
    yield* this.waitForCat(0.7);

    const reactions = [
      () => this.protest(),
      () => this.readWhatItTypes(),
      () => this.giveUp(),
    ];
    for (let i = 0; this.catIsStaying(); i++) {
      if (this.screen.isPlayingVideo) yield* this.watchVideo();
      else yield* reactions[i % reactions.length]();
    }

    // Follows it with its eyes, with a sigh, before it dares to touch anything.
    body.shaking = 0;
    body.lookAt = () => this.cat.headPosition();
    body.posture = { ...SITTING_BACK, inhale: 1, shrug: 0.02 };
    body.hands = both(onLap);
    yield* this.wait(0.8);
    body.posture = { ...WORKING, shrug: -0.006, nod: -0.08 };
    while (this.catIsInTheWay()) yield;
    yield* this.deleteWhatItTyped();
  }

  /** Throws up its hands at the cat. */
  private *protest(): Script {
    const { body } = this;
    body.lookAt = () => this.cat.headPosition();
    body.posture = { ...WORKING, lean: 0.1, shrug: 0.03, tilt: 0.14, brows: 0.009 };
    body.talking = 1;
    // Off the thighs before the palms turn up.
    body.hands = both((side) => above(onLap(side), 0.12));
    yield* this.pass('L', 0.06);
    body.hands = both(asking);
    yield* this.waitForCat(1.4);
    body.talking = 0;
    body.posture = { ...body.posture, shrug: 0, tilt: 0.05 };
    body.hands = both(onLap);
    yield* this.waitForCat(0.8);
  }

  /** Leans in to see what's appearing in its code, shaking its head. */
  private *readWhatItTypes(): Script {
    const { body } = this;
    body.lookAt = SCREEN;
    body.posture = { ...WORKING, lean: -0.08, twist: 0.08, brows: 0.004 };
    yield* this.waitForCat(1);
    body.shaking = 1;
    yield* this.waitForCat(1.1);
    body.shaking = 0;
  }

  /** Rests its chin on its hand and lets it happen. */
  private *giveUp(): Script {
    const { body } = this;
    // It looks over at the cat mostly with its eyes: the chin has to stay on the fist.
    body.lookAt = () => this.cat.headPosition();
    body.posture = { ...LEANING, twist: -0.1, nod: 0.2, turn: 0.3 };
    body.hands = { L: onLap('L'), R: nearChin('R') };
    yield* this.waitForCat(0.8);
    body.hands.R = atChin('R');
    yield* this.waitForCat(2.4);
    // Sits up again before the hand goes back down.
    body.posture = { ...WORKING, lean: 0.05 };
    body.hands.R = beforeChest('R');
    yield* this.pass('R', 0.08);
    body.hands.R = onLap('R');
  }

  /** Stares, bursts out laughing, and closes the video when it's over. */
  private *watchVideo(): Script {
    const { body } = this;
    const lookAtCat = () => this.cat.headPosition();
    body.lookAt = SCREEN;
    body.posture = { ...WORKING, lean: -0.12, brows: 0.011, mouth: 0.2 };
    body.hands = both(onLap);
    yield* this.watchFor(1);

    body.laughing = 1;
    body.posture = { ...SITTING_BACK, nod: 0.14, tilt: 0.08 };
    body.hands.R = beforeChest('R');
    yield* this.pass('R', 0.08);
    body.hands.R = atMouth('R');
    yield* this.watchFor(2);
    // "Did you do that?"
    body.lookAt = lookAtCat;
    body.posture = { ...WORKING, lean: 0.05, tilt: 0.12, brows: 0.006 };
    body.hands.R = pointing;
    yield* this.watchFor(1.6);
    body.lookAt = SCREEN;
    body.posture = { ...SITTING_BACK, nod: 0.08, tilt: 0.1 };
    body.hands.R = onLap('R');
    yield* this.watchFor(MAX_VIDEO_SECONDS - 4.8);
    body.laughing = 0;

    yield* this.closeVideo();
    body.lookAt = lookAtCat;
    body.posture = { ...WORKING, lean: 0.08, tilt: 0.1 };
    while (this.catIsStaying()) yield;
  }

  /** Watches the video for a while, unless it ends before that. */
  private *watchFor(seconds: number): Script {
    for (let watched = 0; watched < seconds; watched += yield)
      if (this.screen.videoHasEnded) return;
  }

  /** Takes the mouse, brings the pointer to the window's close button and clicks. */
  private *closeVideo(): Script {
    const { body, screen, mousePlace } = this;
    body.handSpeed = REACHING_SPEED;
    body.posture = { ...WORKING, lean: -0.14, twist: 0.22 };
    body.hands.R = onMouse(mousePlace);
    yield* this.arrive('R', 0.002);
    this.isHoldingMouse = true;
    screen.pointerVisible = true;

    // Up on the screen is forwards on the desk.
    const path = screen.closeButton.sub(this.pointerPlace).divideScalar(POINTER_SPEED);
    const onButton = mousePlace.clone().add(vec(path.x, 0, path.y));
    yield* this.slideMouse(mousePlace, onButton, 0.7);
    yield* this.wait(0.2);
    yield* this.pressDown('R', 0);
    screen.closeVideo();
    yield* this.wait(0.35);
    yield* this.slideMouse(onButton, mousePlace, 0.45);
    this.isHoldingMouse = false;
    body.hands.R = onLap('R');
    yield* this.wait(0.3);
    screen.pointerVisible = false;
  }

  private *slideMouse(from: THREE.Vector3, to: THREE.Vector3, seconds: number): Script {
    for (let time = 0; time < seconds; time += yield) {
      const place = from.clone().lerp(to, smoothstep(time / seconds, 0, 1));
      this.body.hands.R = onMouse(place);
    }
    this.body.hands.R = onMouse(to);
    yield* this.arrive('R', 0.001);
  }

  /** Holds down backspace until everything that the cat has typed is gone. */
  private *deleteWhatItTyped(): Script {
    const { body, screen } = this;
    if (!screen.hasCatText) return;
    body.lookAt = KEYBOARD;
    body.handSpeed = REACHING_SPEED;
    body.hands = { L: onKeys('L'), R: onKeys('R', BACKSPACE.x, BACKSPACE.z) };
    yield* this.arrive('R');
    body.lookAt = SCREEN;
    body.hold('R', BACKSPACE.finger);
    yield* this.wait(KEY_TRAVEL);
    screen.backspace();
    yield* this.wait(KEY_REPEAT_DELAY);
    for (let due = 0; screen.hasCatText; due += (yield) * KEY_REPEAT_RATE)
      for (; due >= 1; due--) screen.backspace();
    body.release('R');
    yield* this.wait(0.35);
  }

  /** Waits, unless the cat leaves or starts its video before that. */
  private *waitForCat(seconds: number): Script {
    for (let waited = 0; waited < seconds; waited += yield)
      if (!this.catIsStaying() || this.screen.isPlayingVideo) return;
  }

  /** The cat is at the keyboard or on its last steps there, or not yet out of the way. */
  private catIsInTheWay() {
    return this.cat.isBusy && this.cat.root.position.x < 0.42;
  }

  private catIsStaying() {
    return this.catIsInTheWay() && !this.cat.isLeaving;
  }

  // ——— Helpers ———

  private *wait(seconds: number): Script {
    for (let waited = 0; waited < seconds; waited += yield);
  }

  /** Waits until a hand is where it's been sent, give or take `tolerance` metres. */
  private *arrive(side: Side, tolerance = 0.01): Script {
    do yield;
    while (!this.body.hasArrived(side, tolerance));
  }

  /** Waits until a hand passes the point it's been sent past, without stopping there. */
  private *pass(side: Side, distance = 0.03): Script {
    do yield;
    while (this.body.distanceToGo(side) > distance);
  }

  /** Presses a key or a mouse button, and returns the moment it's down. */
  private *pressDown(side: Side, finger: number): Script {
    this.body.press(side, finger);
    yield* this.wait(KEY_TRAVEL);
  }

  private *putHandsOnKeys(): Script {
    this.body.handSpeed = REACHING_SPEED;
    this.body.hands = { L: onKeys('L'), R: onKeys('R') };
    yield* this.arrive('L');
    yield* this.arrive('R');
  }

  private carryMug() {
    if (!this.mugInHand) return;
    const hand = this.body.rig.bone('handL');
    const inScene = hand.matrixWorld.clone().multiply(this.mugInHand);
    inScene.decompose(this.mug.position, this.mug.quaternion, new THREE.Vector3());
  }

  /** The mouse goes where the hand on it goes, and the pointer goes where the mouse goes. */
  private moveMouse() {
    if (!this.isHoldingMouse) return;
    const { mousePlace, pointerPlace } = this;
    const hand = this.body.rig.wristPosition('R');
    const { x, z } = hand.sub(onMouse(mousePlace).position);
    this.mouse.position.set(mousePlace.x + x, mousePlace.y, mousePlace.z + z);
    this.screen.pointer.set(
      pointerPlace.x + x * POINTER_SPEED,
      pointerPlace.y + z * POINTER_SPEED,
    );
  }
}

function shuffled<T>(items: T[]) {
  return items
    .map((item) => ({ item, order: Math.random() }))
    .sort((a, b) => a.order - b.order)
    .map(({ item }) => item);
}
