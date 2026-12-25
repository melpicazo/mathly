import { COUNTDOWN_MS } from '../game/difficulty.js';

/** One tick per slot scrolled, so the ticking speeds up exactly as the scroll does. */
export function scrollBeat(elapsedMs: number, sps: number): number {
  return Math.floor(elapsedMs / (sps * 1000));
}

/** 0 while the countdown shows its first number, 1 for the next, …; -1 once it is over. */
export function countdownBeat(remainingMs: number): number {
  if (remainingMs <= 0) return -1;
  return Math.max(0, COUNTDOWN_MS / 1000 - Math.ceil(remainingMs / 1000));
}

/** Decides when a sound is due: each beat of a phase fires once, however often it is asked. */
export class BeatTracker {
  private key = '';
  private last = -1;

  next(key: string, beat: number): boolean {
    if (key !== this.key) {
      this.key = key;
      this.last = -1;
    }
    if (beat <= this.last) return false;
    this.last = beat;
    return true;
  }
}
