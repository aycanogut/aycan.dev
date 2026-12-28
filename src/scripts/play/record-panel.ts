import type { RecordPlayer } from './record';
import { Spin } from './spin';

/**
 * The records to choose from, and — where there's no room to show the turntable — a record
 * to turn with a finger.
 */
export class RecordPanel {
  private choices: HTMLElement[];
  private motor: HTMLElement;
  private disc: HTMLElement;
  private spin: Spin | null = null;

  constructor(
    dialog: HTMLElement,
    private record: RecordPlayer,
  ) {
    this.choices = [...dialog.querySelectorAll<HTMLElement>('[data-tune]')];
    this.motor = dialog.querySelector<HTMLElement>('[data-motor]')!;
    this.disc = dialog.querySelector<HTMLElement>('[data-disc]')!;
    for (const [index, choice] of this.choices.entries())
      choice.addEventListener('click', () => {
        void record.change(index);
        record.start();
      });
    this.motor.addEventListener('click', () => record.toggle());
    this.disc.addEventListener('pointerdown', (event) => {
      this.disc.setPointerCapture(event.pointerId);
      this.spin = new Spin(record, this.angleAt(event));
    });
    this.disc.addEventListener('pointermove', (event) =>
      this.spin?.move(this.angleAt(event)),
    );
    for (const type of ['pointerup', 'pointercancel'] as const)
      this.disc.addEventListener(type, () => {
        this.spin?.end();
        this.spin = null;
      });
    this.show();
  }

  /** Called when the record player has changed. */
  show() {
    const { current, playing, tune } = this.record;
    this.choices.forEach((choice, index) =>
      choice.setAttribute('aria-pressed', String(index === current)),
    );
    this.motor.textContent = playing ? '■ Stop' : '▶ Start';
    this.disc.style.setProperty('--label-ground', tune.colors.ground);
    this.disc.style.setProperty('--label-ring', tune.colors.ring);
  }

  update() {
    this.disc.style.rotate = `${this.record.angle}rad`;
  }

  private angleAt({ clientX, clientY }: PointerEvent) {
    // The box around a turning circle keeps its middle.
    const { left, top, width, height } = this.disc.getBoundingClientRect();
    return Math.atan2(clientY - top - height / 2, clientX - left - width / 2);
  }
}
