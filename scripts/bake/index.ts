/**
 * `pnpm bake` — builds the hero desk scene and writes it to public/models/scene.glb.
 *
 * The scene is modelled in code (scene/) and exported as a compressed glTF. The organic
 * shapes are signed distance fields that take seconds to turn into meshes, so doing it
 * here keeps the browser from doing it on every visit. Run it again after changing
 * anything under scripts/bake/ and commit the new .glb.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import {
  EXTMeshoptCompression,
  KHRMaterialsUnlit,
  KHRMeshQuantization,
} from '@gltf-transform/extensions';
import { dedup, meshopt, prune } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import { Mesh, type Scene } from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { buildScene } from './scene/index.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CAP_MODEL = resolve(ROOT, 'scripts/bake/assets/cap.glb');
const OUTPUT = resolve(ROOT, 'public/models/scene.glb');

// GLTFExporter reads its binary output back through the browser's FileReader; Node has
// Blob but not FileReader, so provide the one method it uses.
globalThis.FileReader = class {
  result: ArrayBuffer | null = null;
  onloadend: (() => void) | null = null;
  readAsArrayBuffer(blob: Blob) {
    blob.arrayBuffer().then((buffer) => {
      this.result = buffer;
      this.onloadend?.();
    });
  }
} as unknown as typeof FileReader;

/**
 * Only meshes that get a texture at runtime (marked `userData.textured`) need UVs; the
 * rest are dropped here to keep the file small.
 */
function dropUnusedUvs(scene: Scene) {
  scene.traverse((object) => {
    if (object instanceof Mesh && !object.userData.textured)
      object.geometry.deleteAttribute('uv');
  });
}

async function exportGlb(scene: Scene) {
  const exporter = new GLTFExporter();
  return new Uint8Array(
    (await exporter.parseAsync(scene, { binary: true })) as ArrayBuffer,
  );
}

/** Removes duplicates and compresses the geometry with meshopt (decoded by GLTFLoader). */
async function compress(glb: Uint8Array) {
  await MeshoptEncoder.ready;
  const io = new NodeIO()
    .registerExtensions([EXTMeshoptCompression, KHRMaterialsUnlit, KHRMeshQuantization])
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
  const document = await io.readBinary(glb);
  // The textures are added at runtime, so the file has UVs without textures: tell the
  // cleanup steps to keep them anyway.
  await document.transform(
    dedup(),
    prune({ keepAttributes: true }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
  return io.writeBinary(document);
}

const seconds = (since: number) => `${((performance.now() - since) / 1000).toFixed(1)}s`;
const kilobytes = (bytes: Uint8Array) => `${Math.round(bytes.byteLength / 1024)} KB`;

const start = performance.now();
const scene = await buildScene(CAP_MODEL);
console.log(`built scene in ${seconds(start)}`);

dropUnusedUvs(scene);
const exported = await exportGlb(scene);
const compressed = await compress(exported);
await mkdir(dirname(OUTPUT), { recursive: true });
await writeFile(OUTPUT, compressed);
console.log(`wrote ${OUTPUT} (${kilobytes(exported)} → ${kilobytes(compressed)})`);
