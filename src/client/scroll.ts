import { VIEWPORT_SLOTS } from '../game/difficulty.js';

/** Left edge (in slots) of token i; visible while in (-1, VIEWPORT_SLOTS). */
export function tokenSlot(i: number, elapsedMs: number, sps: number): number {
  return VIEWPORT_SLOTS + i - elapsedMs / (sps * 1000);
}
