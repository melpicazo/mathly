import { describe, expect, it } from 'vitest';
import { formatEquation, formatResultRow } from '../../src/client/results.js';

const base = { id: 'a', name: 'Ann', guess: 5, damage: 2, score: 40, eliminated: false };

describe('formatResultRow', () => {
  it('formats a normal row', () => {
    expect(formatResultRow(base)).toEqual({ name: 'Ann', guess: '5', damage: '2', score: '40', eliminated: false });
  });
  it('shows "no answer" for a blank guess, with score 0 and eliminated', () => {
    const r = formatResultRow({ ...base, guess: null, damage: null, score: 0, eliminated: true });
    expect(r.guess).toBe('no answer');
    expect(r.damage).toBe('—');
    expect(r.score).toBe('0');
    expect(r.eliminated).toBe(true);
  });
  it('keeps the new score for an eliminated guesser', () => {
    const r = formatResultRow({ ...base, damage: 40, score: 0, eliminated: true });
    expect(r.score).toBe('0');
    expect(r.eliminated).toBe(true);
  });
});

describe('formatEquation', () => {
  it('joins the tokens and appends the answer', () => {
    expect(formatEquation(['6', '+', '2', '−', '1', '−', '1'], 6)).toBe('6 + 2 − 1 − 1 = 6');
  });
});
