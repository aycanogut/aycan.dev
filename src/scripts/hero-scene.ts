/**
 * Decides whether the hero gets the live 3D scene, and runs it.
 *
 * The poster image is always there. The live scene (three.js + the model, loaded as a
 * separate chunk) is only started on large screens, when the visitor hasn't asked for
 * reduced motion and WebGL works — and only once the page is idle, so it never competes
 * with the content loading. It renders only while the hero is on screen.
 */
import type { DeskScene } from './scene';

const LARGE_SCREEN = '(min-width: 64rem)';
/** The scene fades out over the last third of the hero's scroll range. */
const FADE_START = 2 / 3;

export function mountHeroScene() {
  const host = document.querySelector<HTMLElement>('[data-hero-scene]');
  const canvas = host?.querySelector<HTMLCanvasElement>('[data-scene-canvas]');
  if (!host || !canvas) return;

  const allowed =
    window.matchMedia(LARGE_SCREEN).matches &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
    supportsWebGL();
  if (!allowed) return;

  whenIdle(() => start(host, canvas).catch(() => canvas.remove()));
}

async function start(host: HTMLElement, canvas: HTMLCanvasElement) {
  const { createDeskScene } = await import('./scene');
  const scene = await createDeskScene(canvas);
  const hero = host.closest('section') ?? host;

  const resize = () => scene.resize(host.clientWidth, host.clientHeight);
  resize();
  new ResizeObserver(resize).observe(host);

  // The first frame matches the poster, so the cross-fade is seamless. Afterwards the
  // poster is hidden, otherwise its shadows would show through the canvas's soft ones.
  scene.render(0);
  canvas.addEventListener('transitionend', () => host.querySelector('img')?.remove(), {
    once: true,
  });
  canvas.classList.replace('opacity-0', 'opacity-100');

  window.addEventListener('pointermove', (event) => {
    scene.setPointer(
      (event.clientX / window.innerWidth) * 2 - 1,
      -(event.clientY / window.innerHeight) * 2 + 1,
    );
  });

  const updateScroll = () => {
    const progress = scrollProgress(hero);
    scene.setScroll(progress);
    const fade = Math.min(1, Math.max(0, (progress - FADE_START) / (1 - FADE_START)));
    // A genuinely dynamic runtime value, so set inline.
    host.style.opacity = String(1 - fade);
  };
  updateScroll();
  window.addEventListener('scroll', updateScroll, { passive: true });

  runWhileVisible(host, scene);
}

/** 0 while the hero's top is at the top of the viewport, 1 once it has scrolled out. */
function scrollProgress(hero: Element) {
  const rect = hero.getBoundingClientRect();
  return Math.min(1, Math.max(0, -rect.top / rect.height));
}

/** Renders every animation frame, but only while `host` is on screen. */
function runWhileVisible(host: HTMLElement, scene: DeskScene) {
  let frame = 0;
  let last = 0;

  const loop = (now: number) => {
    // Cap the step so a long pause (e.g. a background tab) doesn't jump the animation.
    scene.render(Math.min((now - last) / 1000, 0.05));
    last = now;
    frame = requestAnimationFrame(loop);
  };

  new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(frame);
    if (!entry.isIntersecting) return;
    last = performance.now();
    frame = requestAnimationFrame(loop);
  }).observe(host);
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
