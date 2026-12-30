import type { RecordPlayer } from './record';

/** Moved less than this (radians) and let go this soon (ms), it was only a tap. */
const TAP = { angle: 0.06, time: 300 };

/** A hand on the record: it turns with it, and a tap switches it on or off. */
export class Spin {
  private from = performance.now();
  private turned = 0;

  /** The angle is the pointer's around the record's middle, clockwise. */
  constructor(
    private record: RecordPlayer,
    private angle: number,
  ) {
    record.grab();
  }

  move(angle: number) {
    const full = Math.PI * 2;
    // The shorter way round.
    const change = ((((angle - this.angle + Math.PI) % full) + full) % full) - Math.PI;
    this.angle = angle;
    this.turned += Math.abs(change);
    this.record.turn(change);
  }

  end() {
    if (this.turned < TAP.angle && performance.now() - this.from < TAP.time)
      this.record.toggle();
    this.record.letGo();
  }
}
