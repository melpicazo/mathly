import { describe, expect, test } from 'vitest';
import { pickWinners, resolveRound, type ResultRow } from '../../src/game/scoring.js';

const r = (g: Record<string, number>, scores: Record<string, number>, answer = 50) =>
  resolveRound(
    Object.entries(scores).map(([id, score]) => ({ id, score })),
    answer,
    new Map(Object.entries(g)),
  );

const row = (id: string, guess: number | null, score: number): ResultRow => ({
  id,
  guess,
  damage: guess === null ? null : Math.abs(guess - 50),
  score,
  eliminated: score === 0,
});

describe('resolveRound', () => {
  test('exact deals 0', () => {
    expect(r({ a: 50 }, { a: 100 })).toEqual([
      { id: 'a', guess: 50, damage: 0, score: 100, eliminated: false },
    ]);
  });
  test('small miss subtracts', () => {
    expect(r({ a: 47 }, { a: 100 })[0]).toMatchObject({ damage: 3, score: 97, eliminated: false });
  });
  test('miss >= score sets 0', () => {
    expect(r({ a: 9999 }, { a: 30 })[0]).toMatchObject({ damage: 9949, score: 0, eliminated: true });
  });
  test('blank sets 0', () => {
    expect(r({}, { a: 100 })[0]).toEqual({ id: 'a', guess: null, damage: null, score: 0, eliminated: true });
  });
  test('preserves entrant order', () => {
    expect(r({ b: 50, a: 50 }, { b: 10, a: 20 }).map((x) => x.id)).toEqual(['b', 'a']);
  });
  test('earlier eliminations excluded', () => {
    const rows = r({ a: 50 }, { a: 10 });
    expect(rows.map((x) => x.id)).toEqual(['a']);
    expect(pickWinners(rows, 50)).toEqual(['a']);
  });
});

describe('pickWinners', () => {
  test('one left wins', () => {
    expect(pickWinners([row('a', 50, 90), row('b', null, 0)], 50)).toEqual(['a']);
  });
  test('two left continue', () => {
    expect(pickWinners([row('a', 50, 90), row('b', 50, 5)], 50)).toBeNull();
  });
  test('wipe: closest wins', () => {
    const rows = r({ a: 60, b: 45 }, { a: 5, b: 2 });
    expect(pickWinners(rows, 50)).toEqual(['b']);
  });
  test('wipe: equal misses share', () => {
    const rows = r({ a: 45, b: 55 }, { a: 5, b: 5 });
    expect(pickWinners(rows, 50)).toEqual(['a', 'b']);
  });
  test('wipe: blank ranks last', () => {
    const rows = r({ a: 9999 }, { a: 5, b: 5 });
    expect(pickWinners(rows, 50)).toEqual(['a']);
  });
  test('wipe: all blank share', () => {
    const rows = r({}, { a: 5, b: 5 });
    expect(pickWinners(rows, 50)).toEqual(['a', 'b']);
  });
});
