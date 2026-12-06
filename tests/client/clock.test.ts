import { afterEach, describe, expect, it, vi } from 'vitest';
import { ServerClock } from '../../src/client/clock.js';

afterEach(() => vi.restoreAllMocks());

describe('ServerClock', () => {
  it('tracks server time via offset', () => {
    const spy = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const c = new ServerClock();
    c.sync(5_000);
    expect(c.now()).toBe(5_000);
    spy.mockReturnValue(1_250);
    expect(c.now()).toBe(5_250);
  });
});
