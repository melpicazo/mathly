import { describe, expect, test } from 'vitest';
import { maxTotal, opWeights, scrollDurationMs, secondsPerSlot, targetNumbers } from '../../src/game/difficulty.js';

describe('difficulty', () => {
  test('targetNumbers grows then caps at 10', () => {
    expect([1, 2, 6, 7, 8, 50].map(targetNumbers)).toEqual([4, 5, 9, 10, 10, 10]);
  });
  test('secondsPerSlot starts at 1.0 and shrinks by 0.85 per round to a 0.4 floor', () => {
    expect(secondsPerSlot(1)).toBeCloseTo(1.0);
    expect(secondsPerSlot(2)).toBeCloseTo(0.85);
    expect(secondsPerSlot(30)).toBe(0.4);
  });
  test('opWeights ramps × and ÷ up to 5', () => {
    expect(opWeights(1)).toEqual({ '+': 5, '−': 5, '×': 0, '÷': 0 });
    expect(opWeights(3)).toEqual({ '+': 5, '−': 5, '×': 2, '÷': 2 });
    expect(opWeights(9)['×']).toBe(5);
  });
  test('maxTotal starts at 20 and rises by 10 per round to 110', () => {
    expect([1, 2, 9, 10, 50].map(maxTotal)).toEqual([20, 30, 100, 110, 110]);
  });
  test('scrollDurationMs', () => {
    expect(scrollDurationMs(7, 1.2)).toBeCloseTo(16_800);
  });
});
