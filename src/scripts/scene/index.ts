import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createBakedMaterial } from './baked';
import { Cat } from './cat';
import { DESK_Y } from './config';
import { Figure } from './figure';
import { loadRoomLight, type RoomLight } from './light';
import { CodeScreen } from './screen';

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

export interface DeskScene {
  canvas: HTMLCanvasElement;
  /** Draws one frame; `delta` is the time since the last frame in seconds. */
  render(delta: number): void;
  /** Size in CSS pixels; `pixelRatio` defaults to the device's (capped at 2). */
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

interface Options {
  /** Keeps the drawn frame readable after rendering, for exporting the poster image. */
  preserveDrawingBuffer?: boolean;
  /** Vertical field of view in degrees; tall images need a wider one. */
  fov?: number;
}

export async function createDeskScene(
  canvas: HTMLCanvasElement,
  { preserveDrawingBuffer = false, fov = CAMERA.fov }: Options = {},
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
  addLights(scene, renderer, light);
  const cat = new Cat(catModel, screen);
  scene.add(cat.root);
  const figure = new Figure(scene, screen, cat);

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

  function placeCamera() {
    const distance = CAMERA.distance * (1 + CAMERA.scrollPullBack * scroll);
    const offset = CAMERA.direction.clone().multiplyScalar(distance);
    camera.position.copy(CAMERA.target).add(offset);
    camera.position.x += smoothPointer.x * CAMERA.parallax.x;
    camera.position.y += smoothPointer.y * CAMERA.parallax.y;
    camera.position.z += smoothPointer.x * CAMERA.parallax.z;
    camera.lookAt(CAMERA.target);
  }

  return {
    canvas,
    render(delta) {
      time += delta;
      const follow = 1 - Math.exp(-POINTER_FOLLOW * delta);
      smoothPointer.lerp(pointer, follow);
      placeCamera();
      cat.update(delta);
      figure.update(delta);
      screen.update(delta, time);
      renderer.render(scene, camera);
    },
    resize(width, height, pixelRatio = Math.min(window.devicePixelRatio, 2)) {
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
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
}

const bakedMap = (mesh: THREE.Mesh) => (mesh.material as THREE.MeshBasicMaterial).map;

function setUpRoom(room: THREE.Object3D, screen: CodeScreen) {
  room.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    if (object.name === 'screen') {
      object.material = createBakedMaterial({ map: screen.texture });
      return;
    }
    const { opacity, side } = object.material as THREE.MeshBasicMaterial;
    const moves = isPartOf(object, ['mug', 'mouse', 'backrest']);
    object.castShadow = isPartOf(object, ['mug', 'mouse']);
    object.receiveShadow = !moves;
    object.material = createBakedMaterial({
      map: bakedMap(object),
      shadows: !moves,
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
