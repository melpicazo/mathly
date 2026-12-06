import { describe, expect, it } from 'vitest';
import { INITIAL_PAD, MAX_DIGITS, padAppend, padBackspace, padOnSubmit, padOnView, padOnWelcome, padValue } from '../../src/client/pad.js';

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
  const v = (code: string, round: number, submitted?: boolean) => ({ code, round, submitted });
  it('a new room resets state even with the same round number', () => {
    let s = padOnView(INITIAL_PAD, v('ABCD', 1, false), 1);
    s = padOnSubmit({ ...s, digits: '42' }, true, 1);
    expect(s.lockedIn).toBe(true);
    s = padOnView(s, v('WXYZ', 1, false), 1);
    expect(s.lockedIn).toBe(false);
    expect(s.digits).toBe('');
  });
  it('a new round resets digits; the same round keeps them', () => {
    const s = { ...padOnView(INITIAL_PAD, v('ABCD', 1, false), 1), digits: '12' };
    expect(padOnView(s, v('ABCD', 1, false), 1).digits).toBe('12');
    expect(padOnView(s, v('ABCD', 2, false), 1).digits).toBe('');
  });
  it('a dropped send does not lock', () => {
    const s = padOnView(INITIAL_PAD, v('ABCD', 1, false), 1);
    expect(padOnSubmit(s, false, 1).lockedIn).toBe(false);
  });
  it('a view with submitted:true locks', () => {
    const s = padOnView(INITIAL_PAD, v('ABCD', 1, false), 1);
    expect(padOnView(s, v('ABCD', 1, true), 1).lockedIn).toBe(true);
    expect(padOnView(INITIAL_PAD, v('ABCD', 1, true), 1).lockedIn).toBe(true);
  });
  it('submitted:false clears the lock only after a reconnect', () => {
    const s = padOnSubmit(padOnView(INITIAL_PAD, v('ABCD', 1, false), 1), true, 1);
    expect(padOnView(s, v('ABCD', 1, false), 1).lockedIn).toBe(true);
    expect(padOnView(s, v('ABCD', 1, false), 2).lockedIn).toBe(false);
  });
  it('view -> welcome -> type -> view keeps typed digits (mid-answer reconnect)', () => {
    let s = padOnView(INITIAL_PAD, v('ABCD', 2, false), 1);
    s = padOnWelcome(s, 'ABCD');
    s = { ...s, digits: padAppend(s.digits, '7') };
    s = padOnView(s, v('ABCD', 2, false), 1);
    expect(s.digits).toBe('7');
  });
  it('a welcome for a different room resets the pad', () => {
    const s = { ...padOnView(INITIAL_PAD, v('ABCD', 2, false), 1), digits: '7' };
    expect(padOnWelcome(s, 'WXYZ')).toEqual(INITIAL_PAD);
  });
  it('computes the value, null when empty', () => {
    expect(padValue('')).toBeNull();
    expect(padValue('0')).toBe(0);
    expect(padValue('0042')).toBe(42);
    expect(padValue('9999')).toBe(9999);
  });
});
