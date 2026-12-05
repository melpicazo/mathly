import { describe, expect, test } from 'vitest';
import { opWeights, scrollDurationMs, secondsPerSlot, targetNumbers } from '../../src/game/difficulty.js';

describe('difficulty', () => {
  test('targetNumbers grows then caps at 12', () => {
    expect([1, 2, 9, 10, 50].map(targetNumbers)).toEqual([4, 5, 12, 12, 12]);
  });
  test('secondsPerSlot shrinks by 0.85 per round to a 0.4 floor', () => {
    expect(secondsPerSlot(1)).toBeCloseTo(1.2);
    expect(secondsPerSlot(2)).toBeCloseTo(1.02);
    expect(secondsPerSlot(30)).toBe(0.4);
  });
  test('opWeights ramps × and ÷ up to 5', () => {
    expect(opWeights(1)).toEqual({ '+': 5, '−': 5, '×': 0, '÷': 0 });
    expect(opWeights(3)).toEqual({ '+': 5, '−': 5, '×': 2, '÷': 2 });
    expect(opWeights(9)['×']).toBe(5);
  });
  test('scrollDurationMs', () => {
    expect(scrollDurationMs(7, 1.2)).toBeCloseTo(16_800);
  });
});
