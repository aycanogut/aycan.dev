import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Settings } from '../play/settings';
import { closeUp, createBakedMaterial, roomLight } from './baked';
import { Cat } from './cat';
import { DESK_Y } from './config';
import { DrumView } from './drum-view';
import { Figure } from './figure';
import { loadRoomLight, type RoomLight } from './light';
import type { Grade } from '../play/beat-lesson';
import { type Activity, type Cue, type Music, Props } from './props';
import { CodeScreen } from './screen';
import { StillView } from './still-view';
import { applyView, blendViews, closeView, edgesOf, homeView, type Rect } from './view';

const ROOM_URL = '/models/room.glb';
const FIGURE_URL = '/models/figure.glb';
const CAT_URL = '/models/cat.glb';

/**
 * The view that the room's light was baked for. Highlights and what's seen through glass
 * are part of the bake, so the camera should only ever move a little from here.
 */
const CAMERA = {
  fov: 30.5,
  target: new THREE.Vector3(-0.02, 0.9, 0.55),
  /** From the target towards the camera: into the corner of the room, from above. */
  direction: new THREE.Vector3(3.9, 2, 1.9).normalize(),
  distance: 6.2,
  /** How far the camera drifts with the pointer at the edge of the screen. */
  parallax: new THREE.Vector3(0.2, 0.2, -0.36),
  /** Extra distance (as a fraction) the camera pulls back by the end of the scroll range. */
  scrollPullBack: 0.1,
};

/** How quickly the camera catches up with the pointer (higher = snappier). */
const POINTER_FOLLOW = 4;

/** Seconds that the camera takes to get to something, or back. */
const MOVE_SECONDS = 1.1;

export interface DeskScene {
  /**
   * For when the canvas is larger than the room's picture on the page: where that picture
   * is on the canvas. Null if they're the same again.
   */
  setPicture(rect: Rect | null): void;
  /**
   * Moves in on something, keeping it inside `area` of the canvas; null goes back.
   * Resolves to whether it got there: it doesn't if it's sent somewhere else on the way.
   */
  focus(activity: Activity | null, area?: Rect): Promise<boolean>;
  /** Changes the area for what's in focus, without moving in on it again. */
  setArea(area: Rect): void;
  /** What can be used at a point of the viewport. */
  activityAt(clientX: number, clientY: number): Activity | null;
  /** Where the drums' pads are on the canvas (pixels). */
  padPositions(): { id: string; x: number; y: number }[];
  padAt(clientX: number, clientY: number): string | null;
  hitPad(id: string): void;
  /** The game has drawn another picture. */
  showGame(): void;
  gradePad(id: string, grade: Grade): void;
  /** The notes that are on their way to the pads. */
  showCues(cues: Cue[]): void;
  /**
   * The pointer's angle around the record's middle, clockwise. Null when it isn't on the
   * record, unless it `isHeld`: then the hand may slip off its edge.
   */
  recordAngleAt(clientX: number, clientY: number, isHeld?: boolean): number | null;
  screen: CodeScreen;
  /** The point of the monitor's screen (0…1 from the top left) at one of the viewport. */
  screenPointAt(clientX: number, clientY: number): { x: number; y: number } | null;
  applySettings(settings: Settings): void;
  /** Sends the cat to the keyboard; false if it can't go right now. */
  callCat(): boolean;
  /** Gets what's only seen once something is used, so it doesn't hold up the room. */
  loadMore(): Promise<void>;
  canvas: HTMLCanvasElement;
  /** Draws one frame; `delta` is the time since the last frame in seconds. */
  render(delta: number): void;
  /** Size in CSS pixels; `pixelRatio` defaults to the device's, within limits. */
  resize(width: number, height: number, pixelRatio?: number): void;
  /** Pointer position over the page, -1…1 on both axes (y up). */
  setPointer(x: number, y: number): void;
  /** 0 at the top of the hero, 1 when it has scrolled out. */
  setScroll(progress: number): void;
  /**
   * The pointer moved to (`clientX`, `clientY`) in the viewport, or left the page (null).
   * Returns whether it's over something clickable (the cat).
   */
  pointerAt(clientX: number | null, clientY?: number): boolean;
  /** A click at (`clientX`, `clientY`); returns whether it hit something (the cat). */
  clickAt(clientX: number, clientY: number): boolean;
  dispose(): void;
}

/** More than this drops frames on large high-density screens, without looking sharper. */
const MAX_PIXELS = 4_000_000;

/** How much quicker the figure finishes what it's doing when it's needed. */
const HURRY = 3;

interface Options {
  /** Keeps the drawn frame readable after rendering, for exporting the poster image. */
  preserveDrawingBuffer?: boolean;
  /** Vertical field of view in degrees; tall images need a wider one. */
  fov?: number;
  /** The picture on the television. */
  game?: HTMLCanvasElement;
  /** What the record player is doing. */
  music?: () => Music;
}

export async function createDeskScene(
  canvas: HTMLCanvasElement,
  { preserveDrawingBuffer = false, fov = CAMERA.fov, game, music }: Options = {},
): Promise<DeskScene> {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: false,
    antialias: true,
    preserveDrawingBuffer,
  });
  // Only the cat is lit live; this gives it the look that the baked surfaces have.
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.35;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // soft filtering since three r186

  const camera = new THREE.PerspectiveCamera(fov, 1, 0.5, 30);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [room, person, catModel, light] = await Promise.all([
    loader.loadAsync(ROOM_URL),
    loader.loadAsync(FIGURE_URL),
    loader.loadAsync(CAT_URL),
    loadRoomLight(),
    // The screen draws its code with the site's mono font, so make sure it's ready first.
    document.fonts.load('30px "JetBrains Mono"'),
  ]);

  const scene = new THREE.Scene();
  scene.add(room.scene, person.scene);
  const screen = new CodeScreen();
  setUpRoom(room.scene, screen);
  setUpFigure(person.scene, light);
  const setLights = addLights(scene, renderer, light);
  const cat = new Cat(catModel, screen);
  scene.add(cat.root);
  const figure = new Figure(scene, screen, cat);

  scene.updateMatrixWorld(true);
  const monitor = room.scene.getObjectByName('screen') as THREE.Mesh;
  const props = game ? new Props(scene, game, cornersOf(monitor)) : null;
  const drumView = new DrumView(scene);
  const eye = CAMERA.target.clone().addScaledVector(CAMERA.direction, CAMERA.distance);
  /** Where there's a picture for when the camera is close. */
  const closeUps: Record<Activity, DrumView | StillView> = {
    drums: drumView,
    record: new StillView('record', eye),
    drive: new StillView('drive', eye),
    code: new StillView('code', eye),
  };
  let typingSpeed = 1;
  let lamps = 1;

  let width = 1;
  let height = 1;
  let picture: Rect | null = null;
  let focused: { activity: Activity; area: Rect; closeUp?: DrumView | StillView } | null =
    null;
  /** How far the camera has moved in, 0…1, and where it's going. */
  let closeness = 0;
  let isClose = false;
  let arrived: (hasArrived: boolean) => void = () => {};

  const pointer = new THREE.Vector2();
  const smoothPointer = new THREE.Vector2();
  let scroll = 0;
  let time = 0;

  const raycaster = new THREE.Raycaster();
  /** The line from the camera through a point of the viewport, into the scene. */
  function rayThrough(clientX: number, clientY: number) {
    const bounds = canvas.getBoundingClientRect();
    const onCanvas = new THREE.Vector2(
      ((clientX - bounds.left) / bounds.width) * 2 - 1,
      -((clientY - bounds.top) / bounds.height) * 2 + 1,
    );
    raycaster.setFromCamera(onCanvas, camera);
    return raycaster.ray;
  }

  /** The lamps are dimmed, rather than switched. */
  function updateLamps(delta: number) {
    roomLight.value = THREE.MathUtils.damp(roomLight.value, lamps, 5, delta);
    setLights(roomLight.value);
  }

  function placeCamera(delta: number) {
    const distance = CAMERA.distance * (1 + CAMERA.scrollPullBack * scroll);
    const offset = CAMERA.direction.clone().multiplyScalar(distance);
    camera.position.copy(CAMERA.target).add(offset);
    const eased = closeness * closeness * (3 - 2 * closeness);
    // Up close, the picture has to hold still.
    const drift = 1 - 0.9 * eased;
    camera.position.x += smoothPointer.x * CAMERA.parallax.x * drift;
    camera.position.y += smoothPointer.y * CAMERA.parallax.y * drift;
    camera.position.z += smoothPointer.x * CAMERA.parallax.z * drift;

    const home = homeView(
      camera,
      CAMERA.target,
      picture ?? { x: 0, y: 0, width, height },
      fov,
    );
    if (focused?.closeUp) focused.closeUp.approach(camera, smoothPointer, eased);
    else {
      closeUp.share.value = 0;
      drumView.leave();
    }
    const view =
      focused && props
        ? blendViews(
            home,
            closeView(
              camera,
              props.extentOf(focused.activity),
              focused.area,
              props.levelOf(focused.activity),
              focused.activity === 'code' ? 0.45 : 1,
            ),
            eased,
          )
        : home;
    applyView(camera, view, width, height);
    if (picture) {
      const edges =
        focused?.closeUp === drumView
          ? openedEdges(edgesOf(home, picture, home), eased)
          : edgesOf(home, picture, view);
      canvas.style.maskImage = fadedEdges(edges);
    } else canvas.style.maskImage = '';
    canvas.style.maskComposite = 'intersect';

    const goal = isClose ? 1 : 0;
    if (closeness === goal) return;
    const step = delta / MOVE_SECONDS;
    closeness = THREE.MathUtils.clamp(closeness + (isClose ? step : -step), 0, 1);
    if (closeness === goal) {
      if (!isClose) focused = null;
      arrived(true);
    }
  }

  /** The edges move out of the canvas: from the front, the drums' picture fills all of it. */
  function openedEdges(
    { left, right, top, bottom }: ReturnType<typeof edgesOf>,
    share: number,
  ) {
    const { lerp } = THREE.MathUtils;
    return {
      left: lerp(left, -0.3 * width, share),
      right: lerp(right, 1.3 * width, share),
      top: lerp(top, -0.3 * height, share),
      bottom: lerp(bottom, 1.3 * height, share),
    };
  }

  return {
    canvas,
    render(delta) {
      time += delta;
      const follow = 1 - Math.exp(-POINTER_FOLLOW * delta);
      smoothPointer.lerp(pointer, follow);
      placeCamera(delta);
      cat.update(delta);
      // Small steps, so its hands keep up when it's in a hurry.
      // It doesn't keep a visitor waiting who wants something typed, either.
      const isNeeded = screen.isInUse && screen.nextKey !== null && !figure.isTyping;
      const pace = isNeeded ? Math.max(typingSpeed, HURRY) : typingSpeed;
      const steps = Math.ceil(pace);
      for (let i = 0; i < steps; i++) figure.update((delta * pace) / steps);
      const sound = music?.();
      if (sound) props?.update(delta, sound);
      updateLamps(delta);
      screen.update(delta, time);
      renderer.render(scene, camera);
    },
    resize(newWidth, newHeight, pixelRatio = pixelRatioFor(newWidth, newHeight)) {
      width = newWidth;
      height = newHeight;
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
    },
    setPicture(rect) {
      picture = rect;
    },
    focus(activity, area = { x: 0, y: 0, width, height }) {
      isClose = activity !== null;
      if (activity) {
        const view = closeUps[activity];
        focused = { activity, area, closeUp: view.isReady ? view : undefined };
      }
      arrived(false);
      return new Promise((resolve) => {
        arrived = resolve;
        if (closeness === (isClose ? 1 : 0)) arrived(true);
      });
    },
    setArea(area) {
      if (focused) focused.area = area;
    },
    activityAt(clientX, clientY) {
      return props?.activityUnder(rayThrough(clientX, clientY)) ?? null;
    },
    padPositions() {
      return (props?.padMiddles() ?? []).map(({ id, middle }) => {
        const { x, y } = middle.clone().project(camera);
        return { id, x: ((x + 1) / 2) * width, y: ((1 - y) / 2) * height };
      });
    },
    padAt(clientX, clientY) {
      return props?.padUnder(rayThrough(clientX, clientY)) ?? null;
    },
    showGame() {
      props?.showGame();
    },
    hitPad(id) {
      props?.hitPad(id);
    },
    gradePad(id, grade) {
      props?.gradePad(id, grade);
    },
    showCues(cues) {
      props?.showCues(cues);
    },
    recordAngleAt(clientX, clientY, isHeld) {
      return props?.recordAngleUnder(rayThrough(clientX, clientY), isHeld) ?? null;
    },
    screen,
    screenPointAt(clientX, clientY) {
      rayThrough(clientX, clientY);
      const [hit] = raycaster.intersectObject(monitor);
      return hit?.uv ? { x: hit.uv.x, y: hit.uv.y } : null;
    },
    applySettings(settings) {
      typingSpeed = settings.typingSpeed;
      lamps = settings.lights;
    },
    callCat: () => cat.call(),
    async loadMore() {
      await Promise.all(Object.values(closeUps).map((view) => view.load(renderer)));
    },
    setPointer(x, y) {
      pointer.set(x, y);
    },
    setScroll(progress) {
      scroll = progress;
    },
    pointerAt(clientX, clientY = 0) {
      return cat.pointerMoved(clientX === null ? null : rayThrough(clientX, clientY));
    },
    clickAt(clientX, clientY) {
      return cat.clicked(rayThrough(clientX, clientY));
    },
    dispose() {
      renderer.dispose();
    },
  };
}

/** The device's, but never so many pixels that a large screen can't keep up. */
const pixelRatioFor = (width: number, height: number) =>
  Math.min(window.devicePixelRatio, 2, Math.sqrt(MAX_PIXELS / (width * height)));

/** The light the cat is seen in, and which throws the shadows of whatever moves. */
function addLights(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  { panorama }: RoomLight,
) {
  const environment = new THREE.PMREMGenerator(renderer);
  scene.environment = environment.fromEquirectangular(panorama).texture;
  scene.environmentIntensity = 2; // makes white fur as bright as it is in the room's bake
  environment.dispose();
  panorama.dispose();

  // Steep, so that shadows stay close below hands and paws like in a softly lit room.
  const key = new THREE.DirectionalLight('#fff0e6', 2.5);
  key.position.set(0.9, 3.4, 1.1);
  key.target.position.set(0, DESK_Y, 0.2);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.radius = 5;
  key.shadow.intensity = 0.55; // the rest of the room's light gets into its shadows
  Object.assign(key.shadow.camera, { left: -1, right: 1, top: 1, bottom: -1, near: 1 });
  key.shadow.camera.far = 5;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.01;
  scene.add(key, key.target);

  const monitor = new THREE.PointLight('#a9b8ff', 0.35, 1.6, 2);
  monitor.position.set(0.08, DESK_Y + 0.33, -0.12);
  scene.add(monitor);

  return (brightness: number) => {
    scene.environmentIntensity = 2 * Math.max(0.05, brightness);
    key.intensity = 2.5 * Math.max(0.03, brightness);
  };
}

/** The room ends a little outside its picture on the page, so what's near the edges fades out. */
function fadedEdges({ left, right, top, bottom }: ReturnType<typeof edgesOf>) {
  const across = (right - left) * 0.12;
  const down = (bottom - top) * 0.12;
  return [
    `linear-gradient(to right, transparent ${left}px, black ${left + across}px, black ${right}px, transparent ${right + across / 2}px)`,
    `linear-gradient(to bottom, transparent ${top}px, black ${top + down}px, black ${bottom - down}px, transparent ${bottom}px)`,
  ].join(', ');
}

/** The corners of a flat object: bottom left, bottom right, top left, top right. */
function cornersOf(object: THREE.Mesh) {
  object.geometry.computeBoundingBox();
  const { min, max } = object.geometry.boundingBox!;
  return [
    [min.x, min.y],
    [max.x, min.y],
    [min.x, max.y],
    [max.x, max.y],
  ].map(([x, y]) => object.localToWorld(new THREE.Vector3(x, y, 0)));
}

const bakedMap = (mesh: THREE.Mesh) => (mesh.material as THREE.MeshBasicMaterial).map;

function setUpRoom(room: THREE.Object3D, screen: CodeScreen) {
  room.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    if (object.name === 'screen') {
      object.material = createBakedMaterial({ map: screen.texture, glows: true });
      return;
    }
    const { opacity, side } = object.material as THREE.MeshBasicMaterial;
    const moves = isPartOf(object, ['mug', 'mouse', 'backrest']);
    object.castShadow = isPartOf(object, ['mug', 'mouse']);
    object.receiveShadow = !moves;
    object.material = createBakedMaterial({
      map: bakedMap(object),
      shadows: !moves,
      closeUps: moves ? undefined : 'too',
      opacity,
      side,
    });
  });
}

function setUpFigure(figure: THREE.Object3D, { irradiance }: RoomLight) {
  figure.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const isLocks = object.name === 'hairLocks';
    const isHair = isLocks || object.name === 'hairBase';
    object.castShadow = !isLocks;
    object.material = createBakedMaterial({
      map: bakedMap(object),
      light: object.geometry.hasAttribute('_bakednormal') ? irradiance : undefined,
      strands: isLocks,
      vertexColors: isHair,
      side: isHair ? THREE.DoubleSide : THREE.FrontSide,
    });
  });
}

const isPartOf = (object: THREE.Object3D, names: string[]): boolean =>
  names.includes(object.name) ||
  (object.parent !== null && isPartOf(object.parent, names));
