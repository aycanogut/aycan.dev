import * as THREE from 'three';
import type { Grade } from '../play/beat-lesson';
import { PADS } from '../play/drums';

/** The things in the room that visitors can use. */
export type Activity = 'drive' | 'drums' | 'record' | 'code';

/** Positions and sizes come from the room's Blender scripts (there z is up, here it's y). */
const TV = { x: -1.6893, left: 1.243, right: 0.157, bottom: 0.944, top: 1.552 };
const RECORD = { x: -1.555, y: 0.6683, z: 0.855, radius: 0.046, edge: 0.134 };
/** Only the bars on the tape deck's display: the counter and the signs below stay as they are. */
const METER = {
  x: -1.4066,
  z: 0.418,
  halfWidth: 0.056,
  bottom: 0.6823,
  top: 0.7002,
  bars: 20,
  amberFrom: 13,
};
const METER_COLORS = {
  ground: '#121019',
  off: '#284a5a',
  on: '#d5f5ec',
  amber: '#ffe0c0',
};
const RECORD_PIXELS = 1024;
/** Two notes of a beat can be on their way to a pad at once. */
const RINGS_PER_PAD = 2;
/** How much bigger than its pad a ring is when its note shows up. */
const RING_START = 2.3;
const GRADE_COLORS = { miss: '#ff2038', ok: '#ffd76a' };

/** What the record player is doing. */
export interface Music {
  playing: boolean;
  level: number;
  /** How far the record has turned, clockwise (radians). */
  angle: number;
  /** Its label's. */
  colors: { ground: string; ring: string };
}

/** A note that's on its way to a pad: `closeness` is 1 when it's due. */
export interface Cue {
  pad: string;
  closeness: number;
}

/** A pad's middle in Blender's axes, how far it leans to the drummer, and how it's turned. */
const PAD_PLACES: Record<
  string,
  {
    at: [number, number, number];
    tilt: number;
    yaw: number;
    radius: number;
    isCymbal?: boolean;
  }
> = {
  hat: { at: [1.165, 0, 0.905], tilt: 16, yaw: 4, radius: 0.094 },
  snare: { at: [1.185, -0.164, 0.655], tilt: 9, yaw: -6, radius: 0.118 },
  tom1: { at: [1.335, 0.17, 0.825], tilt: 27, yaw: 5, radius: 0.1 },
  tom2: { at: [1.555, 0.175, 0.845], tilt: 27, yaw: -6, radius: 0.1 },
  floor: { at: [1.73, -0.055, 0.615], tilt: 13, yaw: -6, radius: 0.108 },
  crash: { at: [1.205, 0.365, 1.1], tilt: 25, yaw: 0, radius: 0.225, isCymbal: true },
  ride: { at: [1.715, 0.37, 1.08], tilt: 25, yaw: 12, radius: 0.225, isCymbal: true },
  kick: { at: [1.4513, 0.1249, 0.21], tilt: 90, yaw: 3, radius: 0.078 },
};
/** The whole kit was made a little smaller, towards its back corner. */
const KIT = { corner: [1.95, 0.44, 0] as const, scale: 0.9 };
const FROM_BLENDER = new THREE.Matrix4()
  .makeRotationX(-Math.PI / 2)
  .multiply(new THREE.Matrix4().makeTranslation(...KIT.corner))
  .multiply(new THREE.Matrix4().makeScale(KIT.scale, KIT.scale, KIT.scale))
  .multiply(new THREE.Matrix4().makeTranslation(-KIT.corner[0], -KIT.corner[1], 0));

interface PadLight {
  id: string;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** Where its label goes. */
  middle: THREE.Vector3;
  brightness: number;
  rings: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[];
  /** Runs outwards from the pad when it's hit. */
  ripple: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  rippleAge: number;
}

/** What moves or lights up on the things that visitors use, and where to click them. */
export class Props {
  private targets = new Map<Activity, THREE.Mesh>();
  private gameTexture: THREE.CanvasTexture;
  private recordTop: THREE.Mesh;
  private recordCanvas = document.createElement('canvas');
  private recordTexture: THREE.CanvasTexture;
  private recordColor = '';
  private cues: Cue[] = [];
  private meter = document.createElement('canvas');
  private meterTexture: THREE.CanvasTexture;
  private meterLevel = 0;
  /** The bars that are lit in each row, by now. */
  private meterShown = '';
  private pads: PadLight[] = [];
  private raycaster = new THREE.Raycaster();

  constructor(
    private scene: THREE.Scene,
    game: HTMLCanvasElement,
    /** The monitor's corners. */
    private screenCorners: THREE.Vector3[],
  ) {
    this.gameTexture = canvasTexture(game);
    this.gameTexture.magFilter = THREE.NearestFilter;
    const tv = wallPlane(TV.x, TV.left, TV.right, TV.bottom, TV.top, this.gameTexture);
    this.recordTexture = canvasTexture(this.recordCanvas);
    this.recordTop = this.createRecordTop();
    this.meter.width = 512;
    this.meter.height = 82;
    this.meterTexture = canvasTexture(this.meter);
    const meter = wallPlane(
      METER.x,
      METER.z + METER.halfWidth,
      METER.z - METER.halfWidth,
      METER.bottom,
      METER.top,
      this.meterTexture,
    );
    scene.add(tv, this.recordTop, meter);
    for (const { id, color } of PADS) this.pads.push(this.createPadLight(id, color));

    this.addTarget('drive', [-1.72, 0.93, 0.15], [-1.68, 1.56, 1.25]);
    this.addTarget('record', [-1.72, 0.6, 0.66], [-1.39, 0.86, 1.02]);
    this.addTarget('drums', [1.12, 0.05, -0.42], [1.87, 1.02, 0.2]);
    this.targets.set('code', this.createScreenTarget());
  }

  /** What `ray` points at, and how far away that is. */
  activityUnder(ray: THREE.Ray): Activity | null {
    this.raycaster.ray.copy(ray);
    let nearest: { activity: Activity; distance: number } | null = null;
    for (const [activity, target] of this.targets) {
      const [hit] = this.raycaster.intersectObject(target);
      if (hit && (!nearest || hit.distance < nearest.distance))
        nearest = { activity, distance: hit.distance };
    }
    return nearest?.activity ?? null;
  }

  /** The points that should fit in the picture while something is used. */
  extentOf(activity: Activity): THREE.Vector3[] {
    // With the hands on the keyboard: they have to keep up with `typingSpeed`.
    if (activity === 'code') return [...this.screenCorners, vec(-0.12, 0.7, 0.2)];
    if (activity === 'drums')
      return this.pads.flatMap(({ id, middle }) => {
        const { radius } = PAD_PLACES[id];
        return [-radius, radius].flatMap((offset) => [
          middle.clone().add(new THREE.Vector3(offset, 0, 0)),
          middle.clone().add(new THREE.Vector3(0, offset * 0.6, 0)),
        ]);
      });
    if (activity === 'record')
      return [
        vec(-1.39, 0.62, 1),
        vec(-1.39, 0.62, 0.45),
        vec(-1.7, 0.78, 1),
        vec(-1.7, 0.78, 0.45),
      ];
    return [
      vec(TV.x, TV.bottom, TV.left),
      vec(TV.x, TV.bottom, TV.right),
      vec(TV.x, TV.top, TV.left),
      vec(TV.x, TV.top, TV.right),
    ];
  }

  /** What should be level in the picture while something is used. */
  levelOf(activity: Activity): [THREE.Vector3, THREE.Vector3] | undefined {
    if (activity !== 'drive' && activity !== 'code') return undefined;
    const [bottomLeft, bottomRight, topLeft, topRight] = this.extentOf(activity);
    return [
      bottomLeft.clone().lerp(topLeft, 0.5),
      bottomRight.clone().lerp(topRight, 0.5),
    ];
  }

  padMiddles() {
    return this.pads.map(({ id, middle }) => ({ id, middle }));
  }

  padUnder(ray: THREE.Ray) {
    this.raycaster.ray.copy(ray);
    const [hit] = this.raycaster.intersectObjects(this.pads.map(({ mesh }) => mesh));
    return this.pads.find(({ mesh }) => mesh === hit?.object)?.id ?? null;
  }

  hitPad(id: string) {
    const light = this.pads.find((candidate) => candidate.id === id);
    if (!light) return;
    light.brightness = 1;
    light.rippleAge = 0;
    this.colorPad(light, colorOf(id));
  }

  /** Shows how well a note was hit; a good one is as bright as the pad itself. */
  gradePad(id: string, grade: Grade) {
    const light = this.pads.find((candidate) => candidate.id === id);
    if (!light) return;
    this.colorPad(light, grade === 'good' ? '#ffffff' : GRADE_COLORS[grade]);
    light.brightness = grade === 'miss' ? 0.7 : 1;
  }

  showCues(cues: Cue[]) {
    this.cues = cues;
  }

  /** The point of the record below `ray`, as its angle around the middle, clockwise. */
  recordAngleUnder(ray: THREE.Ray, isAnywhere = false) {
    const point = ray.intersectPlane(
      new THREE.Plane(new THREE.Vector3(0, 1, 0), -RECORD.y),
      new THREE.Vector3(),
    );
    if (!point) return null;
    const [x, z] = [point.x - RECORD.x, point.z - RECORD.z];
    if (!isAnywhere && Math.hypot(x, z) > RECORD.edge) return null;
    return Math.atan2(z, x);
  }

  private colorPad(light: PadLight, color: string) {
    light.mesh.material.color.set(color);
    light.ripple.material.color.set(color);
  }

  /** The game has drawn another picture. */
  showGame() {
    this.gameTexture.needsUpdate = true;
  }

  update(delta: number, music: Music) {
    this.recordTop.rotation.z = -music.angle;
    if (music.colors.ground !== this.recordColor) this.drawRecordTop(music.colors);
    this.drawMeter(music.playing ? music.level : 0, delta);
    for (const light of this.pads) {
      light.brightness = THREE.MathUtils.damp(light.brightness, 0, 9, delta);
      light.mesh.material.opacity = light.brightness * 0.85;
      light.rippleAge += delta;
      const age = Math.min(1, light.rippleAge / RIPPLE_SECONDS);
      light.ripple.scale.setScalar(1 + age * 0.9);
      light.ripple.material.opacity = (1 - age) ** 2 * 0.9;
      const cues = this.cues.filter(({ pad }) => pad === light.id);
      light.rings.forEach((ring, index) => {
        const closeness = cues[index]?.closeness ?? 0;
        ring.scale.setScalar(1 + (RING_START - 1) * (1 - closeness));
        ring.material.opacity = closeness && 0.15 + 0.85 * closeness ** 2;
      });
      // What can't be seen isn't drawn; a pad can be clicked all the same.
      for (const mesh of [light.mesh, light.ripple, ...light.rings])
        mesh.visible = mesh.material.opacity > 0.002;
    }
  }

  private addTarget(activity: Activity, low: number[], high: number[]) {
    const [from, to] = [new THREE.Vector3(...low), new THREE.Vector3(...high)];
    const size = to.clone().sub(from);
    const target = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z));
    target.position.copy(from).add(to).multiplyScalar(0.5);
    target.updateMatrixWorld();
    this.targets.set(activity, target); // never added to the scene: it's only for clicks
  }

  private createScreenTarget() {
    const [bottomLeft, bottomRight, topLeft, topRight] = this.screenCorners;
    const geometry = new THREE.BufferGeometry().setFromPoints([
      bottomLeft,
      bottomRight,
      topRight,
      bottomLeft,
      topRight,
      topLeft,
    ]);
    return new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    );
  }

  private createRecordTop() {
    this.recordCanvas.width = this.recordCanvas.height = RECORD_PIXELS;
    const top = new THREE.Mesh(
      new THREE.CircleGeometry(RECORD.edge, 64),
      new THREE.MeshBasicMaterial({
        map: this.recordTexture,
        toneMapped: false,
        transparent: true,
        depthWrite: false,
      }),
    );
    top.rotation.x = -Math.PI / 2;
    top.position.set(RECORD.x, RECORD.y, RECORD.z);
    return top;
  }

  /** The label, and a sticker near the edge that shows how the record turns, like DJs use. */
  private drawRecordTop(colors: Music['colors']) {
    this.recordColor = colors.ground;
    const context = this.recordCanvas.getContext('2d')!;
    const middle = RECORD_PIXELS / 2;
    const scale = middle / RECORD.edge;
    context.clearRect(0, 0, RECORD_PIXELS, RECORD_PIXELS);
    const disc = (radius: number, color: string, start = 0, end = Math.PI * 2) => {
      context.fillStyle = color;
      context.beginPath();
      context.arc(middle, middle, radius * scale, start, end);
      context.fill();
    };
    disc(RECORD.radius, colors.ring);
    disc(0.042, colors.ground);
    disc(0.036, colors.ring);
    disc(0.028, colors.ground, 0, Math.PI);
    disc(0.003, '#d8d6de');
    context.strokeStyle = colors.ring;
    context.lineWidth = 0.007 * scale;
    context.beginPath();
    context.arc(middle, middle, 0.122 * scale, -0.16, 0.16);
    context.stroke();
    this.recordTexture.needsUpdate = true;
  }

  private createPadLight(id: string, color: string): PadLight {
    const { at, tilt, yaw, radius, isCymbal } = PAD_PLACES[id];
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(
      isCymbal ? cymbalGeometry(radius) : new THREE.CircleGeometry(radius * 0.97, 48),
      material,
    );
    const place = new THREE.Matrix4()
      .makeTranslation(...at)
      .multiply(new THREE.Matrix4().makeRotationZ(THREE.MathUtils.degToRad(yaw)))
      .multiply(new THREE.Matrix4().makeRotationX(THREE.MathUtils.degToRad(tilt)))
      .multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.0045));
    mesh.matrixAutoUpdate = false;
    mesh.matrix.multiplyMatrices(FROM_BLENDER, place);
    this.scene.add(mesh);
    mesh.updateMatrixWorld(true);
    const middle = vec(
      0,
      isCymbal ? -radius * 0.6 : 0,
      isCymbal ? -0.02 : 0,
    ).applyMatrix4(mesh.matrix);
    // Rings around the part of the pad that's hit, just above it.
    const ringPlace = place
      .clone()
      .multiply(
        new THREE.Matrix4().makeTranslation(
          0,
          isCymbal ? -radius * 0.6 : 0,
          isCymbal ? -0.05 : 0.004,
        ),
      );
    const createRing = (width: number) => {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(size * (1 - width), size, 48),
        material.clone(),
      );
      const holder = new THREE.Group();
      holder.matrixAutoUpdate = false;
      holder.matrix.multiplyMatrices(FROM_BLENDER, ringPlace);
      holder.add(ring);
      this.scene.add(holder);
      return ring;
    };
    const size = radius * (isCymbal ? 0.42 : 1);
    const rings = Array.from({ length: RINGS_PER_PAD }, () => createRing(0.07));
    return {
      id,
      mesh,
      middle,
      brightness: 0,
      rings,
      ripple: createRing(0.12),
      rippleAge: 1,
    };
  }

  private drawMeter(target: number, delta: number) {
    const level = Math.max(target, THREE.MathUtils.damp(this.meterLevel, 0, 5, delta));
    const lit = [0.95, 0.8].map((share) => Math.round(level * share * METER.bars));
    this.meterLevel = level;
    if (String(lit) === this.meterShown) return;
    this.meterShown = String(lit);
    const context = this.meter.getContext('2d')!;
    context.fillStyle = METER_COLORS.ground;
    context.fillRect(0, 0, this.meter.width, this.meter.height);
    for (const [channel, count] of lit.entries())
      for (let bar = 0; bar < METER.bars; bar++) {
        const { off, on, amber } = METER_COLORS;
        context.fillStyle = bar >= count ? off : bar < METER.amberFrom ? on : amber;
        context.fillRect(27 + bar * 22.6, 16 + channel * 33, 18, 27);
      }
    this.meterTexture.needsUpdate = true;
  }
}

const RIPPLE_SECONDS = 0.35;
const colorOf = (id: string) => PADS.find((pad) => pad.id === id)!.color;
const vec = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function canvasTexture(canvas: HTMLCanvasElement) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A picture on something that faces the same way as the blue wall. */
function wallPlane(
  x: number,
  left: number,
  right: number,
  bottom: number,
  top: number,
  map: THREE.Texture,
) {
  const geometry = new THREE.PlaneGeometry(left - right, top - bottom);
  const plane = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ map, toneMapped: false }),
  );
  plane.rotation.y = Math.PI / 2;
  plane.position.set(x, (bottom + top) / 2, (left + right) / 2);
  return plane;
}

/** A slice of a cymbal, curved like the one in the room. */
function cymbalGeometry(radius: number) {
  const geometry = new THREE.RingGeometry(
    0.022,
    radius * 0.97,
    40,
    10,
    THREE.MathUtils.degToRad(-90 - 56),
    THREE.MathUtils.degToRad(112),
  );
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const distance = Math.hypot(position.getX(i), position.getY(i));
    position.setZ(i, -0.05 * distance - 0.55 * distance ** 2 + 0.004);
  }
  return geometry;
}
