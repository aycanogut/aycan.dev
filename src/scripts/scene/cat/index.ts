import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { CAT_HOME, DESK_Y, KEYBOARD } from '../config';
import { Spring } from '../figure/spring';
import type { CodeScreen } from '../screen';
import { PAW_BONE_HEIGHT, type Side, wrapAngle } from './legs';
import { CatRig } from './rig';
import { type Point, type Spot, walk } from './walk';

/** After this long (seconds) without the pointer moving, the cat dozes off. */
const DOZE_AFTER = 40;
/** The cat is clickable within this distance (metres) of the middle of its body. */
const HIT_RADIUS = 0.15;
/** Seconds until it goes for a stroll by itself: the first time, and from then on. */
const FIRST_STROLL = [16, 26] as const;
const NEXT_STROLL = [45, 80] as const;

const HOME: Spot = {
  x: CAT_HOME.position[0],
  z: CAT_HOME.position[2],
  heading: CAT_HOME.heading,
};
/**
 * Where it sits to type: facing the keyboard with the mouse beside it, and just far enough
 * behind it that its paws rest on the mat between two key presses.
 */
const KEYBOARD_SPOT: Spot = { x: 0.135, z: -0.042, heading: 3.1 };
/** The way there from its corner, behind the mouse; it goes straight back. */
const TO_KEYBOARD: Point[] = [
  { x: 0.34, z: -0.1 },
  { x: 0.2, z: -0.16 },
];
/** Where it stops on a stroll. */
const EDGE_SPOT: Spot = { x: 0.62, z: 0.225, heading: 3.35 };
const POUCH_SPOT: Spot = { x: 0.6, z: -0.05, heading: -0.35 };
const SCREEN_SPOT: Spot = { x: 0.42, z: -0.03, heading: 1.2 };

const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** What it looks at. */
const VIEW = {
  keys: at(0.135, DESK_Y + 0.04, 0.09),
  code: at(0.05, DESK_Y + 0.36, -0.17),
  mouse: at(0.24, DESK_Y, -0.02),
  pouch: at(0.67, DESK_Y, -0.24),
  figure: at(-0.02, 1.2, 0.62),
  floor: at(0.6, 0, 0.75),
  chair: at(0.1, 0.45, 0.7),
  drums: at(1.1, 0.6, 0.9),
  camera: at(2.4, 1.7, 1.6),
} as const;
/** What it glances at from its corner when there's no pointer to follow. */
const GLANCES = [VIEW.figure, VIEW.code, VIEW.camera, VIEW.drums, VIEW.mouse];
/** How far it turns its head (radians): on its own, and when something has its interest. */
const RELAXED_LOOK = { yaw: 1.1, down: 0.4 } as const;
const INTENT_LOOK = { yaw: 1.3, down: 0.9 } as const;
const LOOK_UP = 0.45;

/** The keys within reach of its paws, at the right end of the keyboard. */
const KEYS_IN_REACH: Record<Side, readonly { x: number; z: number; types: string }[]> = {
  L: [
    { x: 0.155, z: 0.08, types: ']' },
    { x: 0.14, z: 0.065, types: '=' },
  ],
  R: [
    { x: 0.12, z: 0.08, types: '[' },
    { x: 0.1, z: 0.068, types: '0' },
  ],
};
/** What it types by stepping on the keyboard. */
const STEPPED_ON = ['p', '[', '-', '0'];
/** The height of a paw's bone on a key, and how much higher it's held ready above one. */
const KEY_HEIGHT = DESK_Y + KEYBOARD.height + PAW_BONE_HEIGHT;
const ABOVE_KEY = 0.03;
/** A paw counts as back from the keys once it's within this share of the way. */
const PAW_IS_BACK = 0.004;
/** Holding a key down, it repeats after a moment, this many times per second. */
const KEY_REPEAT_DELAY = 0.35;
const KEY_REPEAT_RATE = 14;

/** Both recorded motions last 1.5 seconds; the next one fades in just before the end. */
const STAND_UP_SECONDS = 1.45;
const SIT_DOWN_SECONDS = 1.45;

const VIDEO_URL = '/videos/cat.mp4';

/** A behaviour step: runs a little every frame, receiving the frame's `delta` in seconds. */
type Script = Generator<void, void, number>;

const { clamp, damp } = THREE.MathUtils;
const random = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T>(items: readonly T[]) => items[Math.floor(Math.random() * items.length)];

/**
 * The cat's behaviour. It sits on its corner of the desk, looks at the pointer when it
 * moves, dozes off when nobody's around, and now and then goes to see what else is on the
 * desk. Clicked, it walks over to the keyboard and types on it — sometimes its way into a
 * cat video — then goes back.
 *
 * What it's doing is a script (a generator, see `Script`) advanced every frame; looking,
 * blinking and twitching are added on top of its motion afterwards, in `update`.
 */
export class Cat {
  private rig: CatRig;
  private screen: CodeScreen;
  private script: Script;
  /** Called to the keyboard, but still finishing what it was doing. */
  private called = false;
  /** True while it's on its trip to the keyboard, when it can't be called. */
  private busy = false;
  /** True on the way back from the keyboard. */
  private leaving = false;
  private untilStroll = random(...FIRST_STROLL);
  /** Where it still wants to go before it goes anywhere a second time. */
  private outings: (() => Script)[] = [];

  private hovered = false;
  private sinceNoticed = 0;
  private lookTarget = new THREE.Vector3();
  /** What the behaviour wants it to look at; null leaves that to the cat. */
  private gaze: THREE.Vector3 | null = null;
  private glance: THREE.Vector3 | null = null;
  private untilGlance = random(4, 8);
  private look = { yaw: new Spring(0, 13), pitch: new Spring(0, 13) };
  private isSniffing = false;
  private time = 0;

  private asleep = false;
  private eyesShut = 0;
  private nextBlink = random(2, 5);
  private nextTwitch = random(3, 7);
  private twitchSide: Side = 'L';

  /** The paw it puts out to the keys: whether it's out, how far, and where it goes. */
  private paw = {
    side: 'L' as Side,
    isOut: false,
    amount: new Spring(0, 17),
    target: new THREE.Vector3(),
    x: new Spring(0, 26),
    y: new Spring(0, 34),
    z: new Spring(0, 26),
  };

  private visits = 0;
  private video: HTMLVideoElement | null = null;

  constructor(gltf: GLTF, screen: CodeScreen) {
    this.rig = new CatRig(gltf);
    this.rig.legs.onFrontPawDown = (height) => {
      if (height >= KEYBOARD.height) screen.catType(pick(STEPPED_ON));
    };
    this.screen = screen;
    this.script = this.live();
    this.script.next(); // run up to its first `yield`
  }

  get root() {
    return this.rig.root;
  }

  /** Where its head is, for others in the scene to look at. */
  headPosition() {
    return this.rig.headPosition();
  }

  /** True while it's up to something at the keyboard, or on its way there or back. */
  get isBusy() {
    return this.busy;
  }

  get isLeaving() {
    return this.leaving;
  }

  /**
   * The pointer moved; `ray` is the line it points along into the scene, or null once it
   * has left the page. Returns whether it's over the cat and the cat can be clicked.
   */
  pointerMoved(ray: THREE.Ray | null) {
    this.hovered = ray !== null && this.isUnder(ray);
    if (ray) {
      // The point on the pointer's line closest to the head: what the cat looks at.
      ray.closestPointToPoint(this.headPosition(), this.lookTarget);
      this.sinceNoticed = 0;
    }
    return this.hovered && !this.busy && !this.called;
  }

  /**
   * A click along `ray`: on the cat, it sends it to the keyboard. Returns false when it
   * missed, or when the cat is already on that trip.
   */
  clicked(ray: THREE.Ray) {
    return this.isUnder(ray) && this.call();
  }

  /** Sends it to the keyboard, unless it's already on that trip. */
  call() {
    if (this.busy || this.called) return false;
    this.called = true;
    return true;
  }

  update(delta: number) {
    this.time += delta;
    this.sinceNoticed += delta;
    this.script.next(delta);

    this.rig.asleep = this.asleep;
    this.rig.update(delta);
    this.updatePaw(delta);
    this.updateLook(delta);
    this.updateEyes(delta);
    this.updateEars(delta);
  }

  // ——— Scripts ———

  private *live(): Script {
    while (true) {
      yield* this.restAtHome();
      if (!this.called) yield* this.stroll();
      if (this.called) yield* this.visitKeyboard();
      this.untilStroll = random(...NEXT_STROLL);
    }
  }

  /** Sitting in its corner, looking around, and dozing when left alone. */
  private *restAtHome(): Script {
    this.gaze = null;
    while (!this.called && this.untilStroll > 0) {
      this.asleep = this.sinceNoticed > DOZE_AFTER;
      const delta = yield;
      if (!this.asleep) this.untilStroll -= delta;
    }
    this.asleep = false;
  }

  private *visitKeyboard(): Script {
    this.called = false;
    this.busy = true;
    this.visits++;
    // Always the first time, then one visit in three.
    const playVideo = this.visits === 1 || Math.random() < 1 / 3;
    // Start downloading now; it has the walk over to arrive.
    if (playVideo) this.video ??= loadVideo();

    yield* this.goTo(KEYBOARD_SPOT, TO_KEYBOARD);
    this.gaze = VIEW.keys;
    yield* this.sitDown();
    yield* this.typeOnKeyboard(playVideo);

    this.leaving = true;
    yield* this.goTo(HOME);
    this.gaze = null;
    yield* this.sitDown();
    this.leaving = false;
    this.busy = false;
    this.sinceNoticed = 0;
  }

  /** Paws at the keys for a while — and maybe types its way into a video. */
  private *typeOnKeyboard(playVideo: boolean): Script {
    yield* this.wait(random(0.3, 0.6));
    // One careful try and a look at what it did, before it gets into it.
    yield* this.pressKeys('R', 1);
    this.gaze = VIEW.code;
    yield* this.wait(random(0.7, 1.1));
    this.gaze = VIEW.keys;
    yield* this.wait(0.25);
    yield* this.pressKeys('R', 2);
    yield* this.pressKeys('L', Math.random() < 0.5 ? 2 : 3);
    // Without taking its eyes off you: the paw just stays there.
    this.gaze = VIEW.figure;
    yield* this.wait(random(0.7, 1.2));
    yield* this.pressKeys(pick(['L', 'R']), 1, random(0.9, 1.3));

    const video = this.video;
    // Only if the video is ready to play straight away, so the joke doesn't stall.
    if (playVideo && video && video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
      // As if the mashing happened to be a secret password: the last key opens it.
      video.currentTime = 0;
      yield* this.whilePending(video.play());
      this.screen.showVideo(video);
      yield* this.wait(0.3);
      this.gaze = VIEW.code;
      for (let shown = 0; this.screen.isPlayingVideo; shown += yield)
        if (shown > 2) this.gaze = VIEW.figure;
      // The figure has just closed it: what was that hand doing there?
      this.gaze = VIEW.mouse;
      yield* this.wait(0.9);
    }

    this.gaze = VIEW.figure;
    yield* this.wait(1);
  }

  /** Puts out a paw and presses keys with it, holding the last one for `hold` seconds. */
  private *pressKeys(side: Side, presses: number, hold = 0.06): Script {
    const { paw, rig, screen } = this;
    let key = pick(KEYS_IN_REACH[side]);
    this.reachFor(side, at(key.x, KEY_HEIGHT + ABOVE_KEY, key.z));
    yield* this.wait(random(0.42, 0.6));

    for (let pressed = 1; pressed <= presses; pressed++) {
      paw.target.y = KEY_HEIGHT;
      while (paw.y.value > KEY_HEIGHT + 0.002) yield;
      screen.catType(key.types);
      if (pressed === presses) break;
      yield* this.wait(random(0.03, 0.12));
      // Mostly the same key once more, else maybe the one beside it.
      if (Math.random() < 0.4) key = pick(KEYS_IN_REACH[side]);
      paw.target.set(key.x, KEY_HEIGHT + ABOVE_KEY * random(0.6, 1), key.z);
      yield* this.wait(random(0.18, 0.34));
    }

    let due = -KEY_REPEAT_DELAY * KEY_REPEAT_RATE;
    for (let held = 0; held < hold;) {
      const delta = yield;
      held += delta;
      due += delta * KEY_REPEAT_RATE;
      for (; due >= 1; due--) screen.catType(key.types);
    }

    paw.target.y = KEY_HEIGHT + ABOVE_KEY;
    yield* this.wait(0.12);
    paw.isOut = false;
    rig.lifted = null;
    // Only one paw is out at a time, so it has to be back before the other one goes.
    while (paw.amount.value > PAW_IS_BACK) yield;
    yield* this.wait(random(0, 0.15));
  }

  // ——— Strolls ———

  /** Goes to see something else on the desk and comes back, unless it's called. */
  private *stroll(): Script {
    if (this.outings.length === 0)
      this.outings = [
        () => this.lookOverEdge(),
        () => this.sniffAtPouch(),
        () => this.watchCode(),
      ].sort(() => Math.random() - 0.5);
    yield* this.outings.pop()!();
    if (this.called) return;
    yield* this.goTo(HOME);
    if (this.called) return;
    this.gaze = null;
    yield* this.sitDown();
  }

  /** Peers down from the desk's front edge, as if it might jump. */
  private *lookOverEdge(): Script {
    yield* this.goTo(EDGE_SPOT);
    this.gaze = VIEW.floor;
    yield* this.linger(0.5);
    this.rig.crouch = 0.3;
    yield* this.linger(random(1.6, 2.4));
    this.gaze = VIEW.chair;
    yield* this.linger(random(1, 1.6));
    this.rig.crouch = 0;
    this.gaze = VIEW.camera;
    yield* this.linger(random(1, 1.8));
  }

  private *sniffAtPouch(): Script {
    yield* this.goTo(POUCH_SPOT);
    this.gaze = VIEW.pouch;
    this.rig.crouch = 0.55;
    yield* this.linger(0.8);
    this.isSniffing = true;
    yield* this.linger(random(1.3, 2));
    this.isSniffing = false;
    yield* this.linger(0.4);
    this.rig.crouch = 0;
    this.gaze = VIEW.figure;
    yield* this.linger(random(0.9, 1.5));
  }

  /** Sits down near the screen and follows what's being typed. */
  private *watchCode(): Script {
    yield* this.goTo(SCREEN_SPOT);
    if (this.called) return;
    this.gaze = VIEW.code;
    yield* this.sitDown();
    yield* this.linger(random(4, 6));
    this.gaze = VIEW.figure;
    yield* this.linger(random(1.2, 2));
    this.gaze = VIEW.code;
    yield* this.linger(random(2, 4));
  }

  // ——— Steps of a script ———

  /** Looks where it's going, gets up if it's sitting, and walks there unless it's called. */
  private *goTo(spot: Spot, via: Point[] = []): Script {
    const { rig } = this;
    const lookTowards = ({ x, z }: Point) => (this.gaze = at(x, DESK_Y + 0.12, z));
    lookTowards(via[0] ?? spot);
    if (!rig.isOnFeet) {
      yield* this.wait(random(0.3, 0.5));
      rig.play('standUp');
      yield* this.wait(STAND_UP_SECONDS);
      rig.play('stand');
    }
    yield* walk(rig, spot, via, {
      isCancelled: () => this.called,
      onHeadingFor: lookTowards,
    });
  }

  private *sitDown(): Script {
    this.rig.play('sitDown');
    yield* this.wait(SIT_DOWN_SECONDS);
    this.rig.play('sit');
  }

  private *wait(seconds: number): Script {
    for (let waited = 0; waited < seconds; waited += yield);
  }

  /** Waits, but no longer once it's called. */
  private *linger(seconds: number): Script {
    for (let waited = 0; waited < seconds && !this.called; waited += yield);
  }

  private *whilePending(promise: Promise<unknown>): Script {
    let settled = false;
    promise.catch(() => {}).finally(() => (settled = true));
    while (!settled) yield;
  }

  // ——— Motion added on top ———

  /** Puts out a front paw towards `target`, leaning on the other one. */
  private reachFor(side: Side, target: THREE.Vector3) {
    const { paw } = this;
    paw.side = side;
    paw.isOut = true;
    paw.target.copy(target);
    paw.x = new Spring(target.x, 26);
    paw.y = new Spring(target.y, 34);
    paw.z = new Spring(target.z, 26);
    this.rig.lifted = side;
  }

  private updatePaw(delta: number) {
    const { side, isOut, amount, target, x, y, z } = this.paw;
    const reached = amount.update(isOut ? 1 : 0, delta);
    const position = at(
      x.update(target.x, delta),
      y.update(target.y, delta),
      z.update(target.z, delta),
    );
    if (reached > 0.001) this.rig.legs.reach(side, position, reached);
  }

  /** Turns the head towards what it's looking at. */
  private updateLook(delta: number) {
    const target = this.asleep ? null : (this.gaze ?? this.ownInterest(delta));
    let yaw = 0;
    let pitch = this.asleep ? -0.35 : 0;
    if (target) {
      const limit = this.gaze ? INTENT_LOOK : RELAXED_LOOK;
      const toTarget = target.clone().sub(this.headPosition());
      const heading = Math.atan2(-toTarget.x, -toTarget.z);
      const level = Math.hypot(toTarget.x, toTarget.z);
      yaw = clamp(wrapAngle(heading - this.root.rotation.y), -limit.yaw, limit.yaw);
      pitch = clamp(Math.atan2(toTarget.y, level), -limit.down, LOOK_UP);
    }
    if (this.isSniffing) pitch += 0.07 * Math.sin(this.time * 17);
    const speed = this.asleep ? 2 : 13;
    this.rig.look(
      this.look.yaw.update(yaw, delta, speed),
      this.look.pitch.update(pitch, delta, speed),
    );
  }

  /** The pointer while it moves; otherwise something in the room now and then. */
  private ownInterest(delta: number) {
    if (this.sinceNoticed < 2) return this.lookTarget;
    this.untilGlance -= delta;
    if (this.untilGlance < 0) {
      this.glance = this.glance ? null : pick(GLANCES);
      this.untilGlance = this.glance ? random(1.5, 3.5) : random(3, 7);
    }
    return this.glance;
  }

  /** Blinks every few seconds; shut while asleep. */
  private updateEyes(delta: number) {
    this.nextBlink -= delta;
    if (this.nextBlink < -0.12) this.nextBlink = random(2.5, 6);
    const shut = this.asleep || this.nextBlink < 0;
    this.eyesShut = damp(this.eyesShut, shut ? 1 : 0, this.asleep ? 2 : 30, delta);
    this.rig.setEyesShut(this.eyesShut);
  }

  private updateEars(delta: number) {
    const DURATION = 0.3;
    this.nextTwitch -= delta;
    if (this.nextTwitch < -DURATION) {
      this.nextTwitch = random(3, 8);
      this.twitchSide = Math.random() < 0.5 ? 'L' : 'R';
    }
    if (this.nextTwitch >= 0) return;
    const angle = 0.3 * Math.sin((-this.nextTwitch / DURATION) * Math.PI);
    this.rig.twitchEar(this.twitchSide, angle);
  }

  // ——— Helpers ———

  /** Whether `ray` passes through the cat, roughly: a ball around the middle of its body. */
  private isUnder(ray: THREE.Ray) {
    return ray.intersectsSphere(new THREE.Sphere(this.rig.middle(), HIT_RADIUS));
  }
}

function loadVideo() {
  const video = document.createElement('video');
  video.src = VIDEO_URL;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.load();
  return video;
}
