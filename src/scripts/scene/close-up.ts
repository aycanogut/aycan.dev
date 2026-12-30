import * as THREE from 'three';
import { closeUp } from './baked';

interface Options {
  url: string;
  /** Where the picture was taken from, in Blender, and what's in its middle. */
  eye: THREE.Vector3;
  target: THREE.Vector3;
  /** Which way is up in the picture. */
  up?: THREE.Vector3;
  /** Vertical, in degrees. */
  fov: number;
  aspect: number;
  /** Fades into the room's own colours at its edges, rather than being stretched. */
  hasSoftEdges?: boolean;
}

/**
 * The room's own colours are only sharp enough for the hero. Close to something, a picture
 * of it is projected on the room, like with a slide projector. Seen from where it was taken
 * it fits exactly, and what moves can still pass in front of and behind it.
 */
export class CloseUp {
  readonly eye: THREE.Vector3;
  private texture: THREE.Texture | null = null;
  private projector: THREE.PerspectiveCamera;

  constructor(private options: Options) {
    this.eye = options.eye;
    this.projector = new THREE.PerspectiveCamera(options.fov, options.aspect, 0.1, 10);
    this.projector.position.copy(options.eye);
    if (options.up) this.projector.up.copy(options.up);
    this.projector.lookAt(options.target);
    this.projector.updateMatrixWorld();
  }

  get isReady() {
    return this.texture !== null;
  }

  async load(renderer: THREE.WebGLRenderer) {
    const texture = await new THREE.TextureLoader().loadAsync(this.options.url);
    texture.colorSpace = THREE.SRGBColorSpace;
    renderer.initTexture(texture); // now, rather than in the middle of moving in
    this.texture = texture;
  }

  /** `share` is how much of it is seen, 0…1. */
  show(share: number) {
    const { projectionMatrix, matrixWorldInverse } = this.projector;
    closeUp.map.value = this.texture;
    closeUp.camera.value.multiplyMatrices(projectionMatrix, matrixWorldInverse);
    closeUp.softEdge.value = this.options.hasSoftEdges ? 0.05 : 0;
    closeUp.share.value = share;
  }
}
