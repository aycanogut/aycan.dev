import * as THREE from 'three';

/** A rectangle in CSS pixels. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * How the camera pictures the room from where it stands. It can turn and zoom like a real
 * one on a tripod, which keeps the baked light right; it only can't walk around.
 */
export interface View {
  turn: THREE.Quaternion;
  /** Zoom: how many pixels away the picture would have to be. */
  focal: number;
  /** Where on the canvas (pixels) the camera looks straight ahead. */
  center: THREE.Vector2;
}

/** The page's own picture of the room, in the rectangle that it has on the page. */
export function homeView(
  camera: THREE.PerspectiveCamera,
  target: THREE.Vector3,
  rect: Rect,
  fov: number,
): View {
  return {
    turn: turnTowards(camera.position, target),
    focal: rect.height / 2 / Math.tan(THREE.MathUtils.degToRad(fov / 2)),
    center: new THREE.Vector2(rect.x + rect.width / 2, rect.y + rect.height / 2),
  };
}

/** Fits `points` into `area` of the canvas. */
export function closeView(
  camera: THREE.PerspectiveCamera,
  points: THREE.Vector3[],
  area: Rect,
  /** A line that should be level in the picture, like the edge of a screen. */
  level?: [THREE.Vector3, THREE.Vector3],
  levelShare?: number,
): View {
  const middle = new THREE.Box3().setFromPoints(points).getCenter(new THREE.Vector3());
  const turn = turnTowards(camera.position, middle);
  if (level) {
    const toCamera = turn.clone().invert();
    const [left, right] = level.map((point) => {
      const { x, y, z } = point.clone().sub(camera.position).applyQuaternion(toCamera);
      return new THREE.Vector2(x / -z, y / -z);
    });
    // Only half of it: seen at an angle, a level screen would look like it's falling over.
    const angle = Math.asin(right.sub(left).normalize().y) * (levelShare ?? 1);
    turn.multiply(
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), angle),
    );
  }
  const back = turn.clone().invert();
  const bounds = new THREE.Box2();
  for (const point of points) {
    const { x, y, z } = point.clone().sub(camera.position).applyQuaternion(back);
    bounds.expandByPoint(new THREE.Vector2(x / -z, y / -z));
  }
  const size = bounds.getSize(new THREE.Vector2());
  const offset = bounds.getCenter(new THREE.Vector2());
  const focal = Math.min(area.width / size.x, area.height / size.y);
  return {
    turn,
    focal,
    center: new THREE.Vector2(
      area.x + area.width / 2 - offset.x * focal,
      area.y + area.height / 2 + offset.y * focal,
    ),
  };
}

export function blendViews(from: View, to: View, share: number): View {
  return {
    turn: from.turn.clone().slerp(to.turn, share),
    // Zooming feels even when it multiplies by the same amount every moment.
    focal: from.focal * (to.focal / from.focal) ** share,
    center: from.center.clone().lerp(to.center, share),
  };
}

export function applyView(
  camera: THREE.PerspectiveCamera,
  { turn, focal, center }: View,
  width: number,
  height: number,
) {
  const { near, far } = camera;
  const scale = near / focal;
  camera.quaternion.copy(turn);
  camera.projectionMatrix.makePerspective(
    -center.x * scale,
    (width - center.x) * scale,
    center.y * scale,
    -(height - center.y) * scale,
    near,
    far,
  );
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.updateMatrixWorld();
}

/** Where the edges of the `home` picture have moved to in another view. */
export function edgesOf(home: View, rect: Rect, view: View) {
  const place = (x: number, y: number) => {
    const direction = new THREE.Vector3(
      (x - home.center.x) / home.focal,
      -(y - home.center.y) / home.focal,
      -1,
    );
    direction.applyQuaternion(home.turn).applyQuaternion(view.turn.clone().invert());
    return {
      x: view.center.x + (direction.x / -direction.z) * view.focal,
      y: view.center.y - (direction.y / -direction.z) * view.focal,
    };
  };
  const [middleX, middleY] = [rect.x + rect.width / 2, rect.y + rect.height / 2];
  return {
    left: place(rect.x, middleY).x,
    right: place(rect.x + rect.width, middleY).x,
    top: place(middleX, rect.y).y,
    bottom: place(middleX, rect.y + rect.height).y,
  };
}

function turnTowards(from: THREE.Vector3, to: THREE.Vector3) {
  const matrix = new THREE.Matrix4().lookAt(from, to, new THREE.Vector3(0, 1, 0));
  return new THREE.Quaternion().setFromRotationMatrix(matrix);
}
