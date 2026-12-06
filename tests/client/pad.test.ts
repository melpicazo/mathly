import { describe, expect, it } from 'vitest';
import { MAX_DIGITS, padAppend, padBackspace, padValue } from '../../src/client/pad.js';

describe('pad', () => {
  it('appends digits up to the maximum', () => {
    let d = '';
    for (const c of '12345') d = padAppend(d, c);
    expect(d).toBe('1234');
    expect(d.length).toBe(MAX_DIGITS);
  });
  it('ignores non-digits', () => {
    expect(padAppend('1', 'x')).toBe('1');
    expect(padAppend('1', '12')).toBe('1');
  });
  it('backspaces, and is a no-op on empty', () => {
    expect(padBackspace('123')).toBe('12');
    expect(padBackspace('')).toBe('');
  });
  it('computes the value, null when empty', () => {
    expect(padValue('')).toBeNull();
    expect(padValue('0')).toBe(0);
    expect(padValue('0042')).toBe(42);
    expect(padValue('9999')).toBe(9999);
  });
});
