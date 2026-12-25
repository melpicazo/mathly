import { describe, expect, it } from 'vitest';
import { BeatTracker, countdownBeat, scrollBeat } from '../../src/client/beats.js';
import { secondsPerSlot } from '../../src/game/difficulty.js';

describe('scrollBeat', () => {
  it('ticks once per slot, so it speeds up with the scroll', () => {
    expect([0, 999, 1000, 2500].map((ms) => scrollBeat(ms, secondsPerSlot(1)))).toEqual([0, 0, 1, 2]);
    const ticksIn10s = (round: number) => scrollBeat(10_000, secondsPerSlot(round));
    expect(ticksIn10s(2)).toBeGreaterThan(ticksIn10s(1));
    expect(ticksIn10s(5)).toBeGreaterThan(ticksIn10s(2));
  });
});

describe('countdownBeat', () => {
  it('has one beat for each of 5, 4, 3, 2, 1 and none at 0', () => {
    expect([5000, 4001, 4000, 1000, 1].map(countdownBeat)).toEqual([0, 0, 1, 4, 4]);
    expect(countdownBeat(0)).toBe(-1);
    expect(countdownBeat(-50)).toBe(-1);
  });
  it('treats a clock slightly ahead of the start as the first beat', () => {
    expect(countdownBeat(5010)).toBe(0);
  });
});

describe('BeatTracker', () => {
  it('fires each beat once, even if a clock re-sync steps back', () => {
    const t = new BeatTracker();
    expect([0, 0, 1, 0, 1, 2].map((b) => t.next('scroll:1', b))).toEqual([true, false, true, false, false, true]);
  });
  it('starts over for a new phase or round and ignores negative beats', () => {
    const t = new BeatTracker();
    t.next('scroll:1', 9);
    expect(t.next('countdown:2', -1)).toBe(false);
    expect(t.next('countdown:2', 0)).toBe(true);
  });
});
