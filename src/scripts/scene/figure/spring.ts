/** Moves `value` towards a target like a spring that never overshoots, at any frame rate. */
class Follower {
  value: number;
  velocity = 0;

  constructor(value: number) {
    this.value = value;
  }

  update(target: number, delta: number, speed: number) {
    const distance = this.value - target;
    const change = (this.velocity + speed * distance) * delta;
    const decay = Math.exp(-speed * delta);
    this.velocity = (this.velocity - speed * change) * decay;
    this.value = target + (distance + change) * decay;
  }
}

/**
 * A number that follows a target the way a body does: it gets going gently, is quickest
 * half-way and slows down again, however suddenly the target changes. A single spring
 * would jerk into motion, so this is one that follows another that follows the target.
 */
export class Spring {
  private guide: Follower;
  private follower: Follower;
  /** Higher = quicker; it's as good as there after 8 / speed seconds. */
  private speed: number;

  constructor(value: number, speed: number) {
    this.guide = new Follower(value);
    this.follower = new Follower(value);
    this.speed = speed;
  }

  get value() {
    return this.follower.value;
  }

  get velocity() {
    return this.follower.velocity;
  }

  update(target: number, delta: number, speed = this.speed) {
    this.guide.update(target, delta, speed);
    this.follower.update(this.guide.value, delta, speed);
    return this.follower.value;
  }
}
