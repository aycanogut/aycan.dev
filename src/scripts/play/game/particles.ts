import { random } from './numbers';

interface Particle {
  x: number;
  y: number;
  speedX: number;
  speedY: number;
  size: number;
  age: number;
  life: number;
  color: string;
}

/** Dust, smoke and sparks around the player's car. */
export class Particles {
  private all: Particle[] = [];

  clear() {
    this.all = [];
  }

  /** What a wheel throws up at a point of the picture. */
  puff(x: number, y: number, colors: string[]) {
    this.all.push({
      x: x + random(-4, 4),
      y: y + random(-2, 2),
      speedX: random(-22, 22),
      speedY: random(-34, -8),
      size: random(2, 5),
      age: 0,
      life: random(0.25, 0.5),
      color: colors[Math.floor(random(0, colors.length))],
    });
  }

  burst(x: number, y: number) {
    for (let i = 0; i < 26; i++) {
      const angle = random(-Math.PI, 0);
      const speed = random(40, 170);
      this.all.push({
        x,
        y,
        speedX: Math.cos(angle) * speed,
        speedY: Math.sin(angle) * speed,
        size: random(1, 4),
        age: 0,
        life: random(0.3, 0.75),
        color: ['#fff6ff', '#ffe08a', '#ff8f6b'][i % 3],
      });
    }
  }

  update(delta: number) {
    for (const particle of this.all) {
      particle.age += delta;
      particle.x += particle.speedX * delta;
      particle.y += particle.speedY * delta;
      particle.speedY += 130 * delta;
    }
    this.all = this.all.filter(({ age, life }) => age < life);
  }

  draw(context: CanvasRenderingContext2D) {
    for (const { x, y, size, age, life, color } of this.all) {
      const now = Math.max(1, Math.round(size * (1 - age / life)));
      context.fillStyle = color;
      context.fillRect(Math.round(x), Math.round(y), now, now);
    }
  }
}
