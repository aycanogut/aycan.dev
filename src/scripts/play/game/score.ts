const STORED_AS = 'coast-drive-best';
/** The most that everything can be multiplied by. */
const MAX_MULTIPLIER = 9;
/** Seconds to keep a streak alive without a tape or a close pass. */
const STREAK_SECONDS = 6;
const POINTS = { length: 10, tape: 100, closePass: 50 };

/** Points, and the streak that multiplies them. */
export class Score {
  points = 0;
  tapes = 0;
  /** What everything counts for now, and the most it has been. */
  multiplier = 1;
  bestMultiplier = 1;
  best = readBest();
  /** This drive is the best one so far. */
  isNewBest = false;
  private streakTime = 0;

  reset() {
    this.points = this.tapes = this.streakTime = 0;
    this.multiplier = this.bestMultiplier = 1;
    this.isNewBest = false;
  }

  /** What's left of the time to keep the streak, 0…1. */
  get streakLeft() {
    return this.streakTime / STREAK_SECONDS;
  }

  drive(lengths: number, delta: number) {
    this.points += lengths * POINTS.length * this.multiplier;
    this.streakTime = Math.max(0, this.streakTime - delta);
    if (!this.streakTime) this.multiplier = 1;
  }

  /** Returns the points it's worth. */
  tape() {
    this.tapes++;
    // It keeps a streak going, but only close passes make it grow.
    if (this.multiplier > 1) this.streakTime = STREAK_SECONDS;
    return this.add(POINTS.tape);
  }

  closePass() {
    this.multiplier = Math.min(MAX_MULTIPLIER, this.multiplier + 1);
    this.bestMultiplier = Math.max(this.bestMultiplier, this.multiplier);
    this.streakTime = STREAK_SECONDS;
    return this.add(POINTS.closePass);
  }

  loseStreak() {
    this.streakTime = 0;
    this.multiplier = 1;
  }

  /** The drive is over: is it one to remember? */
  finish() {
    this.points = Math.round(this.points);
    if (this.points <= this.best) return;
    this.isNewBest = true;
    this.best = this.points;
    try {
      localStorage.setItem(STORED_AS, String(this.best));
    } catch {
      // Private windows may not keep anything; it still counts until the page is closed.
    }
  }

  private add(points: number) {
    const worth = points * this.multiplier;
    this.points += worth;
    return worth;
  }
}

function readBest() {
  try {
    return Number(localStorage.getItem(STORED_AS)) || 0;
  } catch {
    return 0;
  }
}
