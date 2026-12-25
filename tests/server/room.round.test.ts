import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// The fixed test equation has 5 tokens, so round 1 scrolls for (5 + 7) × 1.0 s = 12 s.
import { COUNTDOWN_MS } from '../../src/game/difficulty.js';
import type { Equation } from '../../src/game/equation.js';
import type { ServerMsg } from '../../src/shared/protocol.js';
import { last, makeRoom } from './helpers.js';

beforeEach(() => {
  vi.useFakeTimers({ now: -COUNTDOWN_MS });
});
afterEach(() => {
  vi.useRealTimers();
});

function fixed(): () => Equation {
  return () => ({ numbers: [10, 6, 1], ops: ['+', '−'], answer: 15 });
}

function setup(n: number) {
  const ctx = makeRoom({ build: fixed() });
  const ids = ctx.joinN(n);
  expect(ctx.room.start('host-token')).toEqual({ ok: true });
  vi.advanceTimersByTime(COUNTDOWN_MS); // the scroll starts at time 0
  return { ...ctx, ids };
}

const toAnswer = () => vi.advanceTimersByTime(12_000);
const toResults = () => vi.advanceTimersByTime(20_000);

function keysOf(v: unknown, out: string[] = []): string[] {
  if (Array.isArray(v)) v.forEach((x) => keysOf(x, out));
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      out.push(k);
      keysOf(x, out);
    }
  }
  return out;
}

describe('round countdown', () => {
  it('every round opens with a 5 s countdown before the scroll', () => {
    const { room, host, joinN } = makeRoom({ build: fixed() });
    const ids = joinN(2);
    room.start('host-token');
    for (const round of [1, 2]) {
      expect(room.round).toBe(round);
      expect(room.phase).toBe('countdown');
      const v = last(host, 'host');
      expect(v.countdown!.deadline - v.serverNow).toBe(5_000);
      expect(v).not.toHaveProperty('scroll');
      vi.advanceTimersByTime(4_999);
      expect(room.phase).toBe('countdown');
      vi.advanceTimersByTime(1);
      expect(room.phase).toBe('scroll');
      expect(last(host, 'host').scroll!.elapsedMs).toBe(0);
      vi.advanceTimersByTime(12_000);
      for (const id of ids) room.submit(id, 15);
      room.advance('host-token');
    }
  });

  it('phones see the countdown phase without the equation, and cannot guess', () => {
    const { room, players, joinN } = makeRoom({ build: fixed() });
    const [a] = joinN(2);
    room.start('host-token');
    const v = last(players.get(a!)!, 'player');
    expect(v.phase).toBe('countdown');
    expect(v).not.toHaveProperty('equation');
    expect(room.submit(a!, 15)).toBe(false);
  });
});

describe('room rounds', () => {
  it('results show the round equation on the TV and every phone', () => {
    const { host, players, ids, room } = setup(3);
    toAnswer();
    room.submit(ids[0]!, 15);
    room.submit(ids[1]!, 15);
    toResults(); // ids[2] blank → out
    expect(last(host, 'host').results!.equation).toEqual(['10', '+', '6', '−', '1']);
    for (const id of ids) expect(last(players.get(id)!, 'player').equation).toEqual(['10', '+', '6', '−', '1']);
    // round 2: the player knocked out in round 1 still sees the new equation
    room.advance('host-token');
    vi.advanceTimersByTime(COUNTDOWN_MS + 12_000);
    room.submit(ids[0]!, 15);
    room.submit(ids[1]!, 15);
    expect(last(players.get(ids[2]!)!, 'player').equation).toEqual(['10', '+', '6', '−', '1']);
    expect(last(players.get(ids[2]!)!, 'player').result).toBeUndefined();
  });

  it('answer window ends as soon as every player still in has locked in', () => {
    const { room, ids } = setup(3);
    toAnswer();
    vi.advanceTimersByTime(3_000);
    expect(room.submit(ids[0]!, 15)).toBe(true);
    expect(room.submit(ids[1]!, 14)).toBe(true);
    expect(room.phase).toBe('answer');
    expect(room.submit(ids[2]!, 9)).toBe(true);
    expect(room.phase).toBe('results');
    // the old deadline timer must not fire into the next phase
    vi.advanceTimersByTime(20_000);
    expect(room.phase).toBe('results');
  });

  it('eliminated players are not waited for', () => {
    const { room, ids } = setup(3);
    toAnswer();
    room.submit(ids[0]!, 15);
    room.submit(ids[1]!, 15);
    toResults(); // ids[2] blank → out
    expect(room.advance('host-token')).toEqual({ ok: true });
    vi.advanceTimersByTime(COUNTDOWN_MS + 12_000);
    expect(room.phase).toBe('answer');
    room.submit(ids[0]!, 15);
    room.submit(ids[1]!, 15);
    expect(room.phase).toBe('results');
  });

  it('scroll lasts (tokens+7)×sps', () => {
    const { room } = setup(2);
    vi.advanceTimersByTime(11_999);
    expect(room.phase).toBe('scroll');
    vi.advanceTimersByTime(1);
    expect(room.phase).toBe('answer');
  });

  it('host scroll view has the script', () => {
    const { host } = setup(2);
    const s = last(host, 'host').scroll!;
    expect(s.tokens).toEqual(['10', '+', '6', '−', '1']);
    expect(s.secondsPerSlot).toBe(1);
    expect(s.startedAt).toBe(0);
  });

  it('player views never leak', () => {
    const { players, ids } = setup(2);
    vi.advanceTimersByTime(5_000);
    toAnswer();
    vi.advanceTimersByTime(7_000);
    const msgs: ServerMsg[] = players.get(ids[0]!)!;
    expect(last(msgs, 'player').phase).toBe('answer');
    expect(last(msgs, 'player').deadline).toBe(32_000);
    for (const id of ids) {
      for (const m of players.get(id)!) {
        const keys = keysOf(m);
        for (const bad of ['scroll', 'tokens', 'result', 'results', 'winners', 'answer', 'equation']) {
          expect(keys).not.toContain(bad);
        }
      }
    }
  });

  it('host view never contains a player token', () => {
    const { host, tokens } = setup(2);
    vi.advanceTimersByTime(12_000);
    vi.advanceTimersByTime(20_000);
    const text = JSON.stringify(host);
    expect(host.length).toBeGreaterThan(3);
    for (const tok of tokens.values()) expect(text).not.toContain(tok);
  });

  it('answer window is 20 s', () => {
    const { room } = setup(2);
    vi.advanceTimersByTime(31_999);
    expect(room.phase).toBe('answer');
    vi.advanceTimersByTime(1);
    expect(room.phase).toBe('results');
  });

  it('one guess per player', () => {
    const { room, host, ids } = setup(2);
    toAnswer();
    expect(room.submit(ids[0]!, 15)).toBe(true);
    expect(room.submit(ids[0]!, 14)).toBe(false);
    toResults();
    const row = last(host, 'host').results!.rows.find((r) => r.id === ids[0])!;
    expect(row.guess).toBe(15);
    expect(row.name).toBe('P1');
  });

  it('late, scroll-time, and out-of-range guesses are discarded', () => {
    const { room, ids } = setup(2);
    expect(room.submit(ids[0]!, 15)).toBe(false);
    toAnswer();
    expect(room.submit(ids[0]!, -1)).toBe(false);
    expect(room.submit(ids[0]!, 10_000)).toBe(false);
    toResults();
    expect(room.submit(ids[0]!, 15)).toBe(false);
  });

  it('non-integer guesses are discarded and do not use the turn', () => {
    const { room, ids } = setup(2);
    toAnswer();
    for (const bad of [12.5, '15', NaN, null]) expect(room.submit(ids[0]!, bad)).toBe(false);
    expect(room.submit(ids[0]!, 15)).toBe(true);
  });

  it('results then next round', () => {
    const { room, host, ids } = setup(2);
    toAnswer();
    room.submit(ids[0]!, 15);
    room.submit(ids[1]!, 0);
    toResults();
    const first = room.equation;
    expect(room.advance('host-token')).toEqual({ ok: true });
    expect(room.phase).toBe('countdown');
    vi.advanceTimersByTime(COUNTDOWN_MS);
    expect(room.phase).toBe('scroll');
    expect(room.round).toBe(2);
    expect(room.equation).not.toBe(first);
    expect(last(host, 'host').scroll!.startedAt).toBe(32_000 + COUNTDOWN_MS);
    expect(room.players.get(ids[1]!)!.score).toBe(35);
    vi.advanceTimersByTime(10_200);
    expect(room.phase).toBe('answer');
  });

  it('double advance', () => {
    const { room, ids } = setup(2);
    toAnswer();
    room.submit(ids[0]!, 15);
    room.submit(ids[1]!, 0);
    toResults();
    expect(room.advance('host-token').ok).toBe(true);
    expect(room.advance('host-token')).toEqual({ ok: false, reason: 'Not now' });
    expect(room.round).toBe(2);
  });

  it('eliminated player gets no pad and guesses are refused', () => {
    const { room, players, ids } = setup(3);
    toAnswer();
    room.submit(ids[0]!, 15);
    room.submit(ids[2]!, 15);
    toResults();
    room.advance('host-token');
    vi.advanceTimersByTime(COUNTDOWN_MS + 10_200);
    expect(room.phase).toBe('answer');
    expect(room.submit(ids[1]!, 15)).toBe(false);
    const v = last(players.get(ids[1]!)!, 'player');
    expect(v.out).toBe(true);
    expect(v.deadline).toBeUndefined();
    expect(room.submit(ids[0]!, 15)).toBe(true);
  });

  it('single survivor wins', () => {
    const { room, host, ids } = setup(2);
    toAnswer();
    room.submit(ids[0]!, 15);
    toResults();
    const rows = last(host, 'host').results!.rows;
    expect(rows.find((r) => r.id === ids[1])!.eliminated).toBe(true);
    expect(room.advance('host-token').ok).toBe(true);
    expect(room.phase).toBe('winner');
    expect(last(host, 'host').winners).toEqual(['P1']);
  });

  it('host resume restores lobby/results/winner', () => {
    const { room, ids } = setup(2);
    const reattach = () => {
      const msgs: ServerMsg[] = [];
      room.detachHost();
      room.attachHost((m) => msgs.push(m));
      return last(msgs, 'host');
    };
    toAnswer();
    room.submit(ids[0]!, 15);
    toResults();
    const r = reattach();
    expect(r.phase).toBe('results');
    expect(r.results!.answer).toBe(15);
    expect(r.results!.rows).toHaveLength(2);
    room.advance('host-token');
    const w = reattach();
    expect(w.phase).toBe('winner');
    expect(w.winners).toEqual(['P1']);
    expect(w.results!.rows).toHaveLength(2);
  });

  it('wipe winner', () => {
    const { room, host } = setup(2);
    vi.advanceTimersByTime(32_000);
    room.advance('host-token');
    expect(room.phase).toBe('winner');
    expect(last(host, 'host').winners).toEqual(['P1', 'P2']);
  });
});
