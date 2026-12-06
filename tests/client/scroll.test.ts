import { describe, expect, it } from 'vitest';
import { tokenSlot } from '../../src/client/scroll.js';

describe('tokenSlot', () => {
  it('starts off the right edge', () => {
    expect(tokenSlot(0, 0, 1.2)).toBe(7);
  });
  it('last of 3 tokens leaves exactly at scroll end', () => {
    expect(tokenSlot(2, 12_000, 1.2)).toBe(-1);
  });
});
