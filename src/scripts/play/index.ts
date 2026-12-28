import type { DeskScene } from '../scene';
import type { Activity } from '../scene/props';
import { audio } from './audio';
import { BeatLesson } from './beat-lesson';
import { Console } from './console';
import { find } from './dom';
import { PADS } from './drums';
import { DriveGame } from './game';
import { LessonPanel } from './lesson-panel';
import { RecordPlayer } from './record';
import { RecordPanel } from './record-panel';
import { onSettingsChange, settings } from './settings';
import { Spin } from './spin';

const COPY: Record<
  Activity,
  { title: string; hint: string; touchHint?: string; flatHint?: string; label: string }
> = {
  drive: {
    title: 'Coast drive',
    hint: '← → to steer, ↓ to brake. Pass other cars closely for a streak.',
    touchHint:
      'Hold the left or right side to steer. Pass other cars closely for a streak.',
    label: 'Drive',
  },
  drums: {
    title: 'Drums',
    hint: 'Click the drums, or play with the keys on them. Never drummed? Learn a beat.',
    touchHint: 'Tap the pads, or learn a beat.',
    label: 'Play the drums',
  },
  record: {
    title: 'Record player',
    hint: 'Grab the record and spin it, both ways. It keeps playing when you go.',
    touchHint: 'Spin it with your finger, both ways.',
    label: 'Put a record on',
  },
  code: {
    title: 'My computer',
    hint: 'Just type. I’ll do the keys for you.',
    flatHint: 'Try help, or have a look around with ls.',
    label: 'Use my computer',
  },
};

const TOUCH_SCREEN = '(pointer: coarse)';

/** What has to stay free for buttons, below what's being used (pixels). */
const ROOM_BELOW: Record<Activity, number> = {
  drive: 64,
  drums: 224,
  record: 88,
  code: 96,
};

interface LiveRoom {
  scene: DeskScene;
  canvas: HTMLCanvasElement;
  /** The room's place on the page, where the canvas lives when nothing is being used. */
  host: HTMLElement;
}

/**
 * Lets visitors use what's in the room. With the live scene the camera moves in on it;
 * without (small screens, reduced motion) the same things open by themselves.
 */
export class Playroom {
  readonly game = new DriveGame();
  readonly record = new RecordPlayer();
  activity: Activity | null = null;
  /** The page can be used again: until then the cross-fade lies on top of it. */
  onLeft: () => void = () => {};
  private live: LiveRoom | null = null;
  private dialog = find<HTMLDialogElement>('[data-playroom]');
  private stage = find('[data-stage]', this.dialog);
  private padButtons = [...this.dialog.querySelectorAll<HTMLElement>('[data-pad]')];
  private isClosing = false;
  /** The dialog should be open: it's neither before the cross-fade to it nor after the one back. */
  private isShown = false;
  /** Goes up with every decision to go somewhere: the latest one counts. */
  private decisions = 0;
  private flatFrame = 0;
  private heldKeys = new Set<string>();
  /** The side of the screen (-1 or 1) that each finger is on, the latest one last. */
  private steeringFingers = new Map<number, number>();
  private sinceGameDrawn = 0;
  private console = new Console({
    record: this.record,
    callCat: () => this.live?.scene.callCat() ?? false,
    goTo: (activity) => void this.switchTo(activity),
    leave: () => void this.close(),
    hasRoom: false,
  });
  private lesson = new BeatLesson(this.record);
  private lessonPanel = new LessonPanel(this.dialog, this.lesson);
  private recordPanel = new RecordPanel(this.dialog, this.record);
  private spin: { hand: Spin; pointerId: number } | null = null;

  constructor() {
    this.game.canvas.className =
      'w-full max-h-full object-contain [image-rendering:pixelated]';
    this.game.onStateChange = (state) => {
      const hasEnded = state === 'over' || state === 'finished';
      find('[data-game-over]', this.dialog).hidden = !hasEnded;
      find('[data-resume]', this.dialog).hidden = state !== 'paused' || this.isClosing;
    };
    for (const opener of document.querySelectorAll<HTMLElement>('[data-play]'))
      opener.addEventListener('click', () => this.use(opener.dataset.play as Activity));
    find('[data-close]', this.dialog).addEventListener('click', () => void this.close());
    for (const selector of ['[data-again]', '[data-resume]'])
      find(selector, this.dialog).addEventListener('click', () => this.drive());
    find('[data-to-projects]', this.dialog).addEventListener('click', async () => {
      await this.close();
      document.querySelector('#work')?.scrollIntoView();
    });
    find('[data-along]', this.dialog).addEventListener('click', (event) => {
      this.toggleRecord();
      if (event.detail) this.dialog.focus(); // after a mouse click, Space is for the drum again
    });
    this.dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      void this.close();
    });
    this.dialog.addEventListener('close', () => {
      // This arrives late: by then something else may have been opened.
      if (!this.isShown || this.dialog.open) return;
      // Asked twice (Esc, or a phone's back button), browsers close it without asking us.
      this.dialog.showModal();
      void this.close();
    });
    this.dialog.addEventListener('keydown', (event) => this.keyDown(event));
    this.dialog.addEventListener('keyup', (event) => this.keyUp(event));
    this.stage.addEventListener('pointerdown', (event) => this.pointerDown(event));
    this.stage.addEventListener('pointermove', (event) => this.pointerMove(event));
    for (const type of ['pointerup', 'pointercancel'] as const)
      window.addEventListener(type, ({ pointerId }) => this.pointerUp(pointerId));
    window.addEventListener('blur', () => this.letGoOfEverything());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.letGoOfEverything();
    });
    window.addEventListener('resize', () => this.layout());
    for (const button of this.padButtons) {
      const hit = () => this.hit(button.dataset.pad!);
      button.addEventListener('pointerdown', hit);
      // From the keyboard or a screen reader there's only a click, without a pointer.
      button.addEventListener('click', ({ detail }) => detail === 0 && hit());
      // It doesn't take the focus, or Space would play it instead of the bass drum.
      button.addEventListener('mousedown', (event) => event.preventDefault());
    }
    this.record.onChange = () => this.showRecordState();
    this.setUpLesson();
  }

  get isOpen() {
    return this.activity !== null;
  }

  /** Resolves once nothing is being used. */
  async untilFree() {
    while (this.isOpen)
      await new Promise((resolve) =>
        this.dialog.addEventListener('close', resolve, { once: true }),
      );
  }

  attach(live: LiveRoom) {
    this.live = live;
    this.console.host.hasRoom = true;
    onSettingsChange(() => live.scene.applySettings(settings));
    live.scene.applySettings(settings);
  }

  labelFor(activity: Activity) {
    if (activity === 'record' && this.record.playing) return 'Stop the record';
    return COPY[activity].label;
  }

  use(activity: Activity) {
    if (this.isOpen) return;
    audio(); // browsers only allow sound that starts in the click itself
    if (activity === 'record' && this.record.playing) this.toggleRecord();
    else void this.open(activity);
  }

  /** Called for every frame that's drawn. */
  tick(delta: number) {
    this.sinceGameDrawn += delta;
    // While it's paused, nothing but the word "PAUSED" changes.
    if (this.game.state === 'driving' || this.sinceGameDrawn > 0.1) {
      const left = this.heldKeys.has('ArrowLeft') || this.heldKeys.has('a');
      const right = this.heldKeys.has('ArrowRight') || this.heldKeys.has('d');
      this.game.steer =
        [...this.steeringFingers.values()].at(-1) ?? Number(right) - Number(left);
      this.game.braking = this.heldKeys.has('ArrowDown') || this.heldKeys.has('s');
      this.game.update(this.sinceGameDrawn);
      this.live?.scene.showGame();
      this.sinceGameDrawn = 0;
    }
    if (this.activity === 'code') this.console.update(delta);
    if (this.activity === 'record') this.recordPanel.update();
    if (this.activity === 'drums') {
      this.lesson.update();
      this.lessonPanel.update();
      this.live?.scene.showCues(this.lesson.cues());
    }
    if (this.activity === 'drums' && this.live)
      for (const { id, x, y } of this.live.scene.padPositions()) {
        const button = this.padButtons.find((candidate) => candidate.dataset.pad === id);
        if (button) button.style.translate = `calc(${x}px - 50%) calc(${y}px - 50%)`;
      }
  }

  // ——— Coming and going ———

  /** From one thing in the room to another. */
  private async switchTo(activity: Activity) {
    let decision = ++this.decisions;
    await new Promise((resolve) => setTimeout(resolve, 600));
    if (decision !== this.decisions) return;
    const closed = this.close();
    decision = this.decisions;
    await closed;
    if (decision === this.decisions) await this.open(activity);
  }

  private async open(activity: Activity) {
    const { dialog, live } = this;
    this.activity = activity;
    const { title, hint, touchHint, flatHint } = COPY[activity];
    const isTouched = window.matchMedia(TOUCH_SCREEN).matches;
    dialog.dataset.activity = activity;
    dialog.dataset.mode = live ? 'room' : 'flat';
    find('[data-title]', dialog).textContent = title;
    find('[data-hint]', dialog).textContent =
      (!live && flatHint) || (isTouched && touchHint) || hint;
    find('[data-game-over]', dialog).hidden = true;
    find('[data-resume]', dialog).hidden = true;
    this.record.withoutDrums = activity === 'drums';
    this.showRecordState();
    document.documentElement.classList.add('overflow-hidden');

    if (!live) {
      if (activity === 'drive') this.stage.append(this.game.canvas);
      this.isShown = true;
      dialog.showModal();
      dialog.focus();
      if (activity === 'drive') this.game.play();
      if (activity === 'code') this.console.focus(); // visitors can start typing straight away
      if (activity === 'record') this.record.start();
      this.runWithoutRoom();
      return;
    }
    const { scene, canvas } = live;
    const picture = live.host.getBoundingClientRect();
    scene.screen.showTerminal(activity === 'code' ? this.console.terminal : null);
    await crossFade(() => {
      this.isShown = true;
      dialog.showModal();
      dialog.focus();
      this.stage.append(canvas);
      scene.setPicture(picture);
      scene.resize(window.innerWidth, window.innerHeight);
      scene.render(0);
    });
    if (this.isClosing) return;
    if (activity === 'code') this.console.focus(); // visitors can start typing straight away
    if (activity === 'record') this.record.start();
    this.showRecordState();
    if (!(await scene.focus(activity, this.area()))) return;
    dialog.dataset.arrived = '';
    if (activity === 'drive') this.game.play();
  }

  async close() {
    this.decisions++;
    if (!this.isOpen || this.isClosing) return;
    this.isClosing = true;
    const { dialog, live } = this;
    this.letGoOfEverything();
    find('[data-resume]', dialog).hidden = true;
    if (this.lesson.isOn) this.lesson.stop();
    live?.scene.showCues([]);
    delete dialog.dataset.arrived;
    if (this.activity === 'code') this.console.leave();
    // On the way back nothing can be used any more.
    this.setInert(true);
    if (live) {
      const { scene, canvas, host } = live;
      scene.setPicture(host.getBoundingClientRect());
      await scene.focus(null);
      scene.screen.showTerminal(null);
      const { finished } = await crossFade(() => {
        host.append(canvas);
        scene.setPicture(null);
        scene.resize(host.clientWidth, host.clientHeight);
        scene.render(0);
        this.isShown = false;
        dialog.close();
      });
      void finished.then(() => this.onLeft());
    } else {
      cancelAnimationFrame(this.flatFrame);
      this.isShown = false;
      dialog.close();
      this.game.canvas.remove();
    }
    this.setInert(false);
    document.documentElement.classList.remove('overflow-hidden');
    this.record.withoutDrums = false;
    this.activity = null;
    this.isClosing = false;
  }

  private setInert(isInert: boolean) {
    for (const part of this.dialog.querySelectorAll<HTMLElement>(':scope > *'))
      part.inert = isInert;
    if (isInert) this.dialog.focus();
  }

  /** Nobody's driving, spinning or steering any more. */
  private letGoOfEverything() {
    this.heldKeys.clear();
    this.steeringFingers.clear();
    this.endSpin();
    this.game.pause();
  }

  /** The part of the screen that's free for what's being used. */
  private area() {
    const top = 112;
    const side = Math.max(24, window.innerWidth * 0.06);
    return {
      x: side,
      y: top,
      width: window.innerWidth - 2 * side,
      height: window.innerHeight - top - ROOM_BELOW[this.activity!],
    };
  }

  private layout() {
    if (!this.live || !this.activity || this.isClosing) return;
    this.live.scene.resize(window.innerWidth, window.innerHeight);
    this.live.scene.setArea(this.area());
  }

  private runWithoutRoom() {
    let last: number | null = null;
    const loop = (now: number) => {
      this.tick(Math.min((now - (last ?? now)) / 1000, 0.05));
      last = now;
      this.flatFrame = requestAnimationFrame(loop);
    };
    this.flatFrame = requestAnimationFrame(loop);
  }

  // ——— Using things ———

  /** From a button that's gone now, and with it the focus that the arrow keys need. */
  private drive() {
    this.game.play();
    this.dialog.focus();
  }

  private hit(id: string) {
    PADS.find((pad) => pad.id === id)?.play();
    this.live?.scene.hitPad(id);
    this.lesson.hit(id);
    this.flashButton(id);
  }

  private flashButton(id: string) {
    const button = this.padButtons.find((candidate) => candidate.dataset.pad === id);
    button?.animate(
      [
        { filter: 'brightness(1.9)', scale: 0.92 },
        { filter: 'none', scale: 1 },
      ],
      220,
    );
  }

  private setUpLesson() {
    const { lesson, lessonPanel } = this;
    const hitPad = (id: string) => this.live?.scene.hitPad(id);
    lesson.onChange = () => lessonPanel.show();
    lesson.onDemo = (id) => {
      hitPad(id);
      this.flashButton(id);
    };
    lesson.onGrade = (id, grade, offset) => {
      lessonPanel.graded(grade, offset);
      this.live?.scene.gradePad(id, grade);
    };
    lesson.onLearned = () =>
      PADS.forEach(({ id }, index) => setTimeout(() => hitPad(id), index * 60));
  }

  private toggleRecord() {
    this.record.toggle();
    this.showRecordState();
  }

  private showRecordState() {
    const { playing } = this.record;
    for (const button of document.querySelectorAll('[data-play="record"]')) {
      button.setAttribute('aria-pressed', String(playing));
      button.querySelector('[data-glyph]')!.textContent = playing ? '■' : '◉';
    }
    this.recordPanel.show();
    find('[data-along]', this.dialog).textContent = playing
      ? '■ Stop the record'
      : '▶ Play along with the record';
  }

  private keyDown(event: KeyboardEvent) {
    if (this.isClosing || event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const onButton = (event.target as Element).closest('button');
    if (this.activity === 'drums') {
      const pad = PADS.find((candidate) => candidate.key === key);
      if (!pad || (onButton && key === ' ')) return;
      event.preventDefault();
      if (!event.repeat) this.hit(pad.id);
    }
    if (this.activity === 'drive') {
      if (key.startsWith('Arrow')) event.preventDefault();
      this.heldKeys.add(key);
      const isIdle = this.game.state !== 'driving';
      if (isIdle && !onButton && !event.repeat && (key === 'Enter' || key === ' '))
        this.game.play();
    }
  }

  private keyUp(event: KeyboardEvent) {
    this.heldKeys.delete(event.key.length === 1 ? event.key.toLowerCase() : event.key);
  }

  private pointerDown(event: PointerEvent) {
    const { clientX, clientY } = event;
    if (this.activity === 'drive') {
      this.steeringFingers.set(event.pointerId, clientX < window.innerWidth / 2 ? -1 : 1);
      const isThere = !this.live || 'arrived' in this.dialog.dataset;
      if (isThere && this.game.state === 'paused') this.game.play();
    }
    if (!this.live) return;
    const { scene } = this.live;
    if (this.activity === 'drums') {
      const pad = scene.padAt(clientX, clientY);
      if (pad) this.hit(pad);
    }
    const angle =
      this.activity === 'record' ? scene.recordAngleAt(clientX, clientY) : null;
    if (angle !== null) {
      this.endSpin();
      this.spin = { hand: new Spin(this.record, angle), pointerId: event.pointerId };
      this.stage.setPointerCapture(event.pointerId);
    }
    if (this.activity === 'code') {
      event.preventDefault(); // or the text field would lose the focus
      const line = this.lineAt(clientX, clientY);
      if (line) this.console.use(line);
      this.console.focus();
    }
  }

  private pointerMove({ clientX, clientY, pointerId }: PointerEvent) {
    if (this.spin && this.live) {
      if (pointerId !== this.spin.pointerId) return;
      const angle = this.live.scene.recordAngleAt(clientX, clientY, true);
      if (angle !== null) this.spin.hand.move(angle);
      return;
    }
    if (!this.live) return;
    const { scene } = this.live;
    const cursor = {
      code: () =>
        this.lineAt(clientX, clientY)?.run || this.lineAt(clientX, clientY)?.href
          ? 'pointer'
          : 'text',
      drums: () => (scene.padAt(clientX, clientY) ? 'pointer' : ''),
      record: () => (scene.recordAngleAt(clientX, clientY) === null ? '' : 'grab'),
      drive: () => '',
    };
    this.stage.style.cursor = this.activity ? cursor[this.activity]() : '';
  }

  private pointerUp(pointerId: number) {
    this.steeringFingers.delete(pointerId);
    if (this.spin?.pointerId === pointerId) this.endSpin();
  }

  private endSpin() {
    this.spin?.hand.end();
    this.spin = null;
  }

  private lineAt(clientX: number, clientY: number) {
    const { scene } = this.live!;
    const point = scene.screenPointAt(clientX, clientY);
    return point && scene.screen.lineAt(point.x, point.y);
  }
}

/** Fades from how the page looks now to how it looks after `change`. */
async function crossFade(change: () => void) {
  if (!document.startViewTransition || document.hidden) {
    change();
    return { finished: Promise.resolve() };
  }
  const { updateCallbackDone, finished } = document.startViewTransition(change);
  await updateCallbackDone;
  return { finished };
}
