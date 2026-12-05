import type { Op } from './equation.js';

export const START_SCORE = 100;
export const MAX_PLAYERS = 30;
export const MIN_PLAYERS = 2;
export const VIEWPORT_SLOTS = 7;
export const ANSWER_WINDOW_MS = 20_000;
export const HOST_GRACE_MS = 120_000;
export const LOBBY_IDLE_MS = 1_800_000;
export const WINNER_IDLE_MS = 600_000;

export function targetNumbers(round: number): number {
  return Math.min(3 + round, 12);
}

export function secondsPerSlot(round: number): number {
  return Math.max(1.2 * 0.85 ** (round - 1), 0.4);
}

export function opWeights(round: number): Record<Op, number> {
  const w = Math.min(round - 1, 5);
  return { '+': 5, '−': 5, '×': w, '÷': w };
}

export function scrollDurationMs(tokenCount: number, sps: number): number {
  return (tokenCount + VIEWPORT_SLOTS) * sps * 1000;
}
