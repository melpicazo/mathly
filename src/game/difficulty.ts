import type { Op } from './equation.js';

export const START_SCORE = 50;
export const MAX_PLAYERS = 30;
export const MIN_PLAYERS = 2;
export const VIEWPORT_SLOTS = 7;
/** Get-ready countdown before every round's scroll. */
export const COUNTDOWN_MS = 5_000;
export const ANSWER_WINDOW_MS = 20_000;
export const HOST_GRACE_MS = 120_000;
export const LOBBY_IDLE_MS = 1_800_000;
export const WINNER_IDLE_MS = 600_000;

/** Most numbers an equation ever has. */
export const MAX_NUMBERS = 10;
/** Seconds for one token to cross one slot on round 1. */
export const ROUND1_SECONDS_PER_SLOT = 1.0;

export function targetNumbers(round: number): number {
  return Math.min(3 + round, MAX_NUMBERS);
}

/** Highest the running total may reach: 20 on round 1, +10 per round, up to 110. */
export function maxTotal(round: number): number {
  return Math.min(20 + 10 * (round - 1), 110);
}

export function secondsPerSlot(round: number): number {
  return Math.max(ROUND1_SECONDS_PER_SLOT * 0.85 ** (round - 1), 0.4);
}

export function opWeights(round: number): Record<Op, number> {
  const w = Math.min(round - 1, 5);
  return { '+': 5, '−': 5, '×': w, '÷': w };
}

export function scrollDurationMs(tokenCount: number, sps: number): number {
  return (tokenCount + VIEWPORT_SLOTS) * sps * 1000;
}
