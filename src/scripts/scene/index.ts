import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { KEY_LIGHT, MONITOR, PALETTE } from './config';
import { createHatTexture } from './hat';
import { CodeScreen } from './screen';

const MODEL_URL = '/models/scene.glb';

const CAMERA = {
  fov: 30,
  target: new THREE.Vector3(-0.05, 0.62, 0.3),
  /** From the target towards the camera: in from the right, slightly above and in front. */
  direction: new THREE.Vector3(3.5, 1.18, 0.7).normalize(),
  /** Close enough that the desk, figure and chair fill the frame. */
  distance: 3.2,
  /** How far the camera drifts with the pointer at the edge of the screen. */
  parallax: new THREE.Vector3(0.25, 0.15, -0.2),
  /** Extra distance (as a fraction) the camera pulls back by the end of the scroll range. */
  scrollPullBack: 0.15,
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
  dispose(): void;
}

interface Options {
  /** Keeps the drawn frame readable after rendering, for exporting the poster image. */
  preserveDrawingBuffer?: boolean;
}

export async function createDeskScene(
  canvas: HTMLCanvasElement,
  { preserveDrawingBuffer = false }: Options = {},
): Promise<DeskScene> {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true, // transparent, so the page background (and its dot grid) shows through
    antialias: true,
    preserveDrawingBuffer,
  });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // soft filtering since three r186

  const scene = new THREE.Scene();
  const environment = new THREE.PMREMGenerator(renderer);
  scene.environment = environment.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.35;
  environment.dispose();

  const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.1, 50);
  // The screen draws its code with the site's mono font, so make sure it's ready first.
  const [model] = await Promise.all([
    loadModel(),
    document.fonts.load('30px "JetBrains Mono"'),
  ]);
  scene.add(model);
  addLights(scene, model);
  const screen = setUpMaterials(model);
  const composer = createComposer(renderer, scene, camera);

  const pointer = new THREE.Vector2();
  const smoothPointer = new THREE.Vector2();
  let scroll = 0;
  let time = 0;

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
      screen.update(delta, time);
      composer.render(delta);
    },
    resize(width, height, pixelRatio = Math.min(window.devicePixelRatio, 2)) {
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
      composer.setPixelRatio(pixelRatio);
      composer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },
    setPointer(x, y) {
      pointer.set(x, y);
    },
    setScroll(progress) {
      scroll = progress;
    },
    dispose() {
      composer.dispose();
      renderer.dispose();
    },
  };
}

async function loadModel() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(MODEL_URL);
  return gltf.scene;
}

function addLights(scene: THREE.Scene, model: THREE.Object3D) {
  const key = new THREE.DirectionalLight(PALETTE.key, 2.2);
  key.position.set(...KEY_LIGHT);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2 });
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  scene.add(key);

  const rim = new THREE.DirectionalLight(PALETTE.rim, 0.9);
  rim.position.set(-3, 2.5, -2.5);
  scene.add(rim);

  // Cool light spilling from the monitor onto the figure.
  const monitor = model.getObjectByName('monitor')!;
  const glow = new THREE.PointLight(PALETTE.glow, 1.9, 0.9, 2);
  glow.position.set(0, MONITOR.y, 0.25);
  monitor.add(glow);

  // An invisible floor that only shows the shadows falling on it.
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(20, 20).rotateX(-Math.PI / 2),
    new THREE.ShadowMaterial({ color: '#000000', opacity: 0.55 }),
  );
  floor.receiveShadow = true;
  scene.add(floor);
}

function setUpMaterials(model: THREE.Object3D) {
  const screen = new CodeScreen();

  model.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const material = object.material as THREE.MeshStandardMaterial;

    if (object.name === 'screen') {
      object.material = new THREE.MeshBasicMaterial({
        map: screen.texture,
        toneMapped: false,
      });
      return;
    }
    if (material.name === 'hatCrown') {
      material.map = createHatTexture();
    }
    object.castShadow = true;
    object.receiveShadow = true;
  });
  return screen;
}

/**
 * Renders through ambient occlusion (GTAO): soft darkening where surfaces meet, which
 * gives the "clay" look its depth.
 */
function createComposer(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
) {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const occlusion = new GTAOPass(scene, camera);
  occlusion.updateGtaoMaterial({
    radius: 0.18,
    distanceExponent: 1,
    thickness: 1,
    scale: 1,
  });
  occlusion.blendIntensity = 0.85;
  composer.addPass(occlusion);
  composer.addPass(new OutputPass());
  return composer;
}
