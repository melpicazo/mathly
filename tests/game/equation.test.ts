import { describe, expect, test } from 'vitest';
import { buildEquation, equationTokens, prefixes, type Equation } from '../../src/game/equation.js';
import { maxTotal, targetNumbers } from '../../src/game/difficulty.js';
import { mulberry32 } from '../../src/game/rand.js';

function forAll(fn: (eq: Equation, round: number) => void) {
  for (let seed = 1; seed <= 500; seed++) {
    for (let round = 1; round <= 15; round++) {
      fn(buildEquation(round, mulberry32(seed)), round);
    }
  }
}

describe('buildEquation', () => {
  test('every prefix is an integer 0–110', () => {
    forAll((eq) => {
      const p = prefixes(eq);
      expect(p.every((x) => Number.isInteger(x) && x >= 0 && x <= 110)).toBe(true);
      expect(p.at(-1)).toBe(eq.answer);
    });
  });
  test('every prefix stays within the round\'s running-total cap', () => {
    forAll((eq, round) => {
      expect(Math.max(...prefixes(eq))).toBeLessThanOrEqual(maxTotal(round));
    });
  });
  test('× and ÷ stay inside the 12×12 times table', () => {
    forAll((eq) => {
      const p = prefixes(eq);
      eq.ops.forEach((op, i) => {
        if (op === '×') expect(p[i]).toBeLessThanOrEqual(12);
        if (op === '÷') expect(p[i] / eq.numbers[i + 1]).toBeLessThanOrEqual(12);
      });
    });
  });
  test('late rounds can climb past 100', () => {
    let peak = 0;
    for (let seed = 1; seed <= 500; seed++) peak = Math.max(peak, ...prefixes(buildEquation(20, mulberry32(seed))));
    expect(peak).toBeGreaterThan(100);
  });
  test('division is exact with divisor ≥ 2', () => {
    forAll((eq) => {
      const p = prefixes(eq);
      eq.ops.forEach((op, i) => {
        if (op === '÷') {
          expect(p[i] % eq.numbers[i + 1]).toBe(0);
          expect(eq.numbers[i + 1]).toBeGreaterThanOrEqual(2);
        }
      });
    });
  });
  test('× factor ≥ 2 and 0 is never followed by × or ÷', () => {
    forAll((eq) => {
      const p = prefixes(eq);
      eq.ops.forEach((op, i) => {
        if (op === '×') expect(eq.numbers[i + 1]).toBeGreaterThanOrEqual(2);
        if (op === '×' || op === '÷') expect(p[i]).not.toBe(0);
      });
    });
  });
  test('round 1 uses only + and −', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const eq = buildEquation(1, mulberry32(seed));
      expect(eq.ops.every((o) => o === '+' || o === '−')).toBe(true);
    }
  });
  test('length hits the target', () => {
    forAll((eq, round) => {
      expect(eq.numbers.length).toBe(targetNumbers(round));
      expect(eq.ops.length).toBe(eq.numbers.length - 1);
    });
  });
  test('every term is a single digit', () => {
    forAll((eq) => {
      expect(eq.numbers[0]).toBeGreaterThanOrEqual(0);
      eq.numbers.forEach((n) => expect(n).toBeLessThanOrEqual(9));
      eq.numbers.slice(1).forEach((n) => expect(n).toBeGreaterThanOrEqual(1));
    });
  });
  test('same seed gives same equation', () => {
    expect(buildEquation(5, mulberry32(42))).toEqual(buildEquation(5, mulberry32(42)));
  });
  test('rand always 0 still builds', () => {
    expect(buildEquation(1, () => 0)).toEqual({ numbers: [0, 1, 1, 1], ops: ['+', '+', '+'], answer: 3 });
  });
  test('equationTokens interleaves numbers and ops as strings', () => {
    expect(equationTokens({ numbers: [3, 4, 2], ops: ['+', '×'], answer: 14 })).toEqual(['3', '+', '4', '×', '2']);
  });
});
