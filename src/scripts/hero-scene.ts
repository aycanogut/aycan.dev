/**
 * Decides whether the hero gets the live 3D scene, and runs it.
 *
 * The poster image is always there. The live scene (three.js + the model, loaded as a
 * separate chunk) is only started on large screens, when the visitor hasn't asked for
 * reduced motion and WebGL works — and only once the page is idle, so it never competes
 * with the content loading. It renders only while the hero is on screen.
 *
 * On smaller screens the poster fills the screen and stays put while the hero's text
 * scrolls over it, and scrolling moves in on the desk.
 */
import { Playroom } from './play';
import type { DeskScene } from './scene';

const LARGE_SCREEN = '(min-width: 64rem)';
/** The scene fades out over the last third of the hero's scroll range. */
const FADE_START = 2 / 3;

/** The move towards the desk on smaller screens; `from` and `to` are scroll progress. */
const ZOOM = { from: 0, to: 0.8, scale: 2 };
/** The room then darkens, so the bio is easy to read on top of it. */
const DIM = { from: 0.12, to: 0.5, opacity: 0.2 };

export function mountHeroScene() {
  const host = document.querySelector<HTMLElement>('[data-hero-scene]');
  const canvas = host?.querySelector<HTMLCanvasElement>('[data-scene-canvas]');
  if (!host || !canvas) return;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  enterRoomOnScroll(host, reduceMotion);

  const playroom = new Playroom();

  const allowed =
    window.matchMedia(LARGE_SCREEN).matches && !reduceMotion && supportsWebGL();
  if (!allowed) return;

  whenIdle(() => start(host, canvas, playroom).catch(() => canvas.remove()));
}

/** Sets the zoom and opacity that HeroScene's classes use below the large breakpoint. */
function enterRoomOnScroll(host: HTMLElement, reduceMotion: boolean) {
  const track = host.parentElement ?? host;

  const update = () => {
    const distance = track.offsetHeight - host.offsetHeight;
    const progress = distance > 0 ? -track.getBoundingClientRect().top / distance : 0;
    const zoom = easeInOut(phase(progress, ZOOM.from, ZOOM.to));
    const dim = phase(progress, DIM.from, DIM.to);
    if (!reduceMotion)
      host.style.setProperty('--scene-zoom', String(1 + (ZOOM.scale - 1) * zoom));
    host.style.setProperty('--scene-opacity', String(1 - (1 - DIM.opacity) * dim));
  };
  update();
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
}

/** How far `progress` is between `from` and `to`, 0…1. */
const phase = (progress: number, from: number, to: number) =>
  Math.min(1, Math.max(0, (progress - from) / (to - from)));

const easeInOut = (t: number) => t * t * (3 - 2 * t);

async function start(host: HTMLElement, canvas: HTMLCanvasElement, playroom: Playroom) {
  const { createDeskScene } = await import('./scene');
  const { game, record } = playroom;
  const scene = await createDeskScene(canvas, {
    game: game.canvas,
    music: () => ({
      playing: record.playing,
      level: record.level(),
      angle: record.angle,
      colors: record.tune.colors,
    }),
  });
  const hero = host.closest('section') ?? host;

  const resize = () => {
    if (!playroom.isOpen) scene.resize(host.clientWidth, host.clientHeight);
  };
  resize();
  new ResizeObserver(resize).observe(host);

  // The first frame matches the poster, so the cross-fade is seamless. Afterwards the
  // poster is hidden, otherwise its shadows would show through the canvas's soft ones.
  scene.render(0);
  canvas.addEventListener('transitionend', () => host.querySelector('img')?.remove(), {
    once: true,
  });
  canvas.classList.replace('opacity-0', 'opacity-100');

  await playroom.untilFree(); // it may have been opened without the room while that loaded
  resize();
  playroom.attach({ scene, canvas, host });
  const label = document.querySelector<HTMLElement>('[data-room-label]')!;
  /** What's under the pointer, unless there's text or a link in front of it. */
  const activityUnder = (x: number, y: number) => {
    const target = document.elementFromPoint(x, y);
    if (
      playroom.isOpen ||
      !target ||
      !hero.contains(target) ||
      target.closest('p, h1, a, button, li')
    )
      return null;
    return scene.activityAt(x, y);
  };

  let [pointerX, pointerY] = [-1, -1];
  const showWhatIsUnderPointer = () => {
    // The canvas sits behind the page and ignores the pointer, so the page shows the
    // hand cursor while it's over the cat.
    const overCat = scene.pointerAt(pointerX, pointerY);
    const activity = overCat ? null : activityUnder(pointerX, pointerY);
    document.body.classList.toggle('cursor-pointer', overCat || activity !== null);
    label.classList.toggle('opacity-0', activity === null);
    if (activity) {
      label.textContent = playroom.labelFor(activity);
      label.style.translate = `${pointerX + 16}px ${pointerY + 18}px`;
    }
  };
  playroom.onLeft = showWhatIsUnderPointer;

  window.addEventListener('pointermove', (event) => {
    [pointerX, pointerY] = [event.clientX, event.clientY];
    scene.setPointer(
      (event.clientX / window.innerWidth) * 2 - 1,
      -(event.clientY / window.innerHeight) * 2 + 1,
    );
    showWhatIsUnderPointer();
  });
  document.documentElement.addEventListener('pointerleave', () => scene.pointerAt(null));
  window.addEventListener('click', (event) => {
    // Links and buttons over the scene keep their own clicks.
    if ((event.target as Element).closest('a, button, input, textarea, select, label'))
      return;
    if (playroom.isOpen || scene.clickAt(event.clientX, event.clientY)) return;
    const activity = activityUnder(event.clientX, event.clientY);
    if (!activity) return;
    label.classList.add('opacity-0');
    playroom.use(activity);
  });

  const updateScroll = () => {
    const progress = scrollProgress(hero);
    scene.setScroll(progress);
    // Below the large breakpoint (a rotated tablet) `enterRoomOnScroll` sets the opacity.
    const isLarge = window.matchMedia(LARGE_SCREEN).matches;
    host.style.opacity = isLarge ? String(1 - phase(progress, FADE_START, 1)) : '';
  };
  updateScroll();
  window.addEventListener('scroll', updateScroll, { passive: true });

  runWhileVisible(scene, playroom);
  // The sharp pictures for up close. Without them the room's own colours have to do.
  whenIdle(() => void scene.loadMore().catch(() => {}));
}

/** 0 while the hero's top is at the top of the viewport, 1 once it has scrolled out. */
function scrollProgress(hero: Element) {
  const rect = hero.getBoundingClientRect();
  return Math.min(1, Math.max(0, -rect.top / rect.height));
}

/** Renders every animation frame, but only while the canvas is on screen: in the hero or, in use, in the dialog. */
function runWhileVisible(scene: DeskScene, playroom: Playroom) {
  let frame = 0;
  let last = 0;

  const loop = (now: number) => {
    // Cap the step so a long pause (e.g. a background tab) doesn't jump the animation.
    const delta = Math.min((now - last) / 1000, 0.05);
    playroom.tick(delta);
    scene.render(delta);
    last = now;
    frame = requestAnimationFrame(loop);
  };

  new IntersectionObserver((entries) => {
    cancelAnimationFrame(frame);
    if (!entries.at(-1)?.isIntersecting) return;
    last = performance.now();
    frame = requestAnimationFrame(loop);
  }).observe(scene.canvas);
}

function supportsWebGL() {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

function whenIdle(callback: () => void) {
  // Safari has no requestIdleCallback; a short delay is a fair stand-in there.
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(callback, { timeout: 3000 });
  } else {
    setTimeout(callback, 1500);
  }
}
