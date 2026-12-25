import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COUNTDOWN_MS } from '../../src/game/difficulty.js';
import type { Equation } from '../../src/game/equation.js';
import type { ServerMsg } from '../../src/shared/protocol.js';
import { hostView } from '../../src/server/room.js';
import { last, makeRoom } from './helpers.js';

beforeEach(() => {
  vi.useFakeTimers({ now: -COUNTDOWN_MS });
});
afterEach(() => {
  vi.useRealTimers();
});

const fixed = (): Equation => ({ numbers: [10, 6, 1], ops: ['+', '−'], answer: 15 });

function setup(n: number, onClose?: () => void) {
  const ctx = makeRoom({ build: fixed, onClose });
  const ids = ctx.joinN(n);
  expect(ctx.room.start('host-token')).toEqual({ ok: true });
  vi.advanceTimersByTime(COUNTDOWN_MS); // the scroll starts at time 0
  return { ...ctx, ids };
}

function reattach(room: ReturnType<typeof setup>['room'], host: ServerMsg[]) {
  room.attachHost((m) => host.push(m));
}

const closedCount = (msgs: ServerMsg[]) => msgs.filter((m) => m.t === 'closed').length;

describe('host pause and resume', () => {
  it('host drop pauses the countdown and resume restores what was left', () => {
    const { room, host, joinN } = makeRoom({ build: fixed });
    joinN(2);
    room.start('host-token');
    vi.advanceTimersByTime(2_000);
    room.detachHost();
    expect(room.paused).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(room.phase).toBe('countdown');
    const frozen = hostView(room, Date.now());
    expect(frozen.countdown!.deadline - frozen.serverNow).toBe(3_000);
    reattach(room, host);
    const v = last(host, 'host');
    expect(v.countdown!.deadline - v.serverNow).toBe(3_000);
    vi.advanceTimersByTime(2_999);
    expect(room.phase).toBe('countdown');
    vi.advanceTimersByTime(1);
    expect(room.phase).toBe('scroll');
  });

  it('host drop pauses scroll and resume seeks', () => {
    const { room, host, players, ids } = setup(2);
    vi.advanceTimersByTime(5_000);
    room.detachHost();
    expect(room.paused).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(room.phase).toBe('scroll');
    expect(last(players.get(ids[0]!)!, 'player').paused).toBe(true);
    reattach(room, host);
    const s = last(host, 'host').scroll!;
    expect(s.elapsedMs).toBe(5_000);
    expect(s.startedAt).toBe(65_000 - 5_000);
    expect(room.paused).toBe(false);
    vi.advanceTimersByTime(6_999);
    expect(room.phase).toBe('scroll');
    vi.advanceTimersByTime(1);
    expect(room.phase).toBe('answer');
  });

  it('host view elapsed is frozen while paused', () => {
    const { room } = setup(2);
    vi.advanceTimersByTime(5_000);
    room.detachHost();
    vi.advanceTimersByTime(3_000);
    const sent: ServerMsg[] = [];
    room.attachHost((m) => sent.push(m));
    expect(last(sent, 'host').scroll!.elapsedMs).toBe(5_000);
  });

  it('host drop pauses answer and restores remaining', () => {
    const { room, host } = setup(2);
    vi.advanceTimersByTime(20_000);
    expect(room.phase).toBe('answer');
    room.detachHost();
    vi.advanceTimersByTime(30_000);
    expect(room.phase).toBe('answer');
    reattach(room, host);
    expect(last(host, 'host').answer!.deadline).toBe(50_000 + 12_000);
    vi.advanceTimersByTime(11_999);
    expect(room.phase).toBe('answer');
    vi.advanceTimersByTime(1);
    expect(room.phase).toBe('results');
  });

  it('guess while paused discarded; phones see hostConnected false', () => {
    const { room, players, ids } = setup(2);
    vi.advanceTimersByTime(14_000);
    room.detachHost();
    expect(last(players.get(ids[0]!)!, 'player').hostConnected).toBe(false);
    expect(room.submit(ids[0]!, 15)).toBe(false);
    expect(room.guesses.size).toBe(0);
  });

  it('submitted players stay locked after resume', () => {
    const { room, host, players, ids } = setup(2);
    vi.advanceTimersByTime(14_000);
    expect(room.submit(ids[0]!, 15)).toBe(true);
    room.detachHost();
    reattach(room, host);
    expect(last(players.get(ids[0]!)!, 'player').submitted).toBe(true);
    expect(room.submit(ids[0]!, 16)).toBe(false);
  });

  it('repeat detach while paused keeps frozen time and grace deadline', () => {
    const onClose = vi.fn();
    const { room, host } = setup(2, onClose);
    vi.advanceTimersByTime(15_000);
    room.detachHost();
    vi.advanceTimersByTime(45_000);
    room.detachHost();
    reattach(room, host);
    expect(last(host, 'host').answer!.deadline).toBe(60_000 + 17_000);
    expect(room.phase).toBe('answer');

    room.detachHost();
    vi.advanceTimersByTime(60_000);
    room.detachHost();
    vi.advanceTimersByTime(59_999);
    expect(onClose).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('no pause in results', () => {
    const { room } = setup(2);
    vi.advanceTimersByTime(32_000);
    expect(room.phase).toBe('results');
    room.detachHost();
    expect(room.paused).toBe(false);
  });
});

describe('host grace', () => {
  for (const phase of ['lobby', 'answer', 'winner'] as const) {
    it(`two minutes without host closes the room (${phase})`, () => {
      const onClose = vi.fn();
      const ctx = makeRoom({ build: fixed, onClose });
      const ids = ctx.joinN(2);
      const { room, players } = ctx;
      if (phase !== 'lobby') {
        room.start('host-token');
        vi.advanceTimersByTime(COUNTDOWN_MS + 12_000);
        if (phase === 'winner') {
          room.submit(ids[0]!, 15);
          vi.advanceTimersByTime(20_000);
          expect(room.advance('host-token')).toEqual({ ok: true });
          expect(room.phase).toBe('winner');
        }
      }
      room.detachHost();
      vi.advanceTimersByTime(119_999);
      expect(room.phase).toBe(phase);
      expect(onClose).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(room.phase).toBe('closed');
      expect(onClose).toHaveBeenCalledTimes(1);
      for (const id of ids) expect(closedCount(players.get(id)!)).toBe(1);
    });
  }

  it('re-attach before 120 s cancels', () => {
    const onClose = vi.fn();
    const { room, host } = setup(2, onClose);
    room.detachHost();
    vi.advanceTimersByTime(119_999);
    reattach(room, host);
    vi.advanceTimersByTime(500_000);
    expect(onClose).not.toHaveBeenCalled();
  });
});

function lobbyOf2() {
  const ctx = makeRoom({ build: fixed });
  const ids = ctx.joinN(2);
  return { ...ctx, ids };
}

describe('player resume', () => {
  it('paused answer: a re-attached player sees the frozen remaining time', () => {
    const { room, tokens, ids } = setup(2);
    vi.advanceTimersByTime(14_000); // 2 s into the answer window
    room.detachHost();
    const remaining = 20_000 - 2_000;
    vi.advanceTimersByTime(30_000);
    room.detachPlayer(ids[0]!);
    const msgs: ServerMsg[] = [];
    room.resumePlayer(tokens.get(ids[0]!)!, (m) => msgs.push(m));
    const v = last(msgs, 'player');
    expect(v.paused).toBe(true);
    expect(v.deadline! - v.serverNow).toBe(remaining);
    const h: ServerMsg[] = [];
    room.attachHost((m) => h.push(m));
    expect(last(h, 'host').answer!.deadline - last(h, 'host').serverNow).toBe(remaining);
  });

  it('paused scroll: host scroll startedAt tracks frozen elapsed', () => {
    const { room } = setup(2);
    vi.advanceTimersByTime(5_000);
    room.detachHost();
    vi.advanceTimersByTime(3_000);
    // peek at the view a host would be sent while paused
    // (attachHost unpauses, so use hostView directly)
    const v = hostView(room, Date.now());
    expect(v.scroll!.startedAt).toBe(Date.now() - 5_000);
  });

  it('keeps seat and remaining time', () => {
    const { room, tokens, ids } = setup(2);
    vi.advanceTimersByTime(15_000);
    room.detachPlayer(ids[0]!);
    vi.advanceTimersByTime(5_000);
    const msgs: ServerMsg[] = [];
    const res = room.resumePlayer(tokens.get(ids[0]!)!, (m) => msgs.push(m));
    expect(res).toEqual({ ok: true, playerId: ids[0] });
    expect(last(msgs, 'player').deadline).toBe(32_000);
    expect(room.submit(ids[0]!, 15)).toBe(true);
  });

  it('disconnected player who never returns is blank', () => {
    const { room, ids } = setup(2);
    vi.advanceTimersByTime(14_000);
    room.detachPlayer(ids[0]!);
    room.submit(ids[1]!, 15);
    vi.advanceTimersByTime(20_000);
    expect(room.phase).toBe('results');
    const row = room.lastRows.find((r) => r.id === ids[0])!;
    expect(row.guess).toBeNull();
    expect(row.score).toBe(0);
    expect(room.players.has(ids[0]!)).toBe(true);
  });

  it('stale player detach is ignored', () => {
    const { room, tokens, ids } = lobbyOf2();
    const a = () => {};
    const b = () => {};
    room.resumePlayer(tokens.get(ids[0]!)!, a);
    room.resumePlayer(tokens.get(ids[0]!)!, b);
    room.detachPlayer(ids[0]!, a);
    expect(room.players.has(ids[0]!)).toBe(true);
    expect(room.players.get(ids[0]!)!.send).toBe(b);
    room.detachPlayer(ids[0]!, b);
    expect(room.players.has(ids[0]!)).toBe(false);
  });

  it('stale host detach is ignored', () => {
    const { room } = lobbyOf2();
    room.attachHost(() => {});
    room.detachHost(() => {});
    expect(room.hostConnected).toBe(true);
    vi.advanceTimersByTime(200_000);
    expect(room.phase).toBe('lobby');
  });
});

describe('idle expiry', () => {
  it('empty lobby expires after 30 min', () => {
    const onClose = vi.fn();
    const { room } = makeRoom({ onClose });
    vi.advanceTimersByTime(1_799_999);
    expect(room.phase).toBe('lobby');
    vi.advanceTimersByTime(1);
    expect(room.phase).toBe('closed');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a join cancels; last player leaving re-arms', () => {
    const { room, joinN } = makeRoom();
    vi.advanceTimersByTime(1_000_000);
    const [id] = joinN(1);
    vi.advanceTimersByTime(2_000_000);
    expect(room.phase).toBe('lobby');
    room.detachPlayer(id!);
    vi.advanceTimersByTime(1_799_999);
    expect(room.phase).toBe('lobby');
    vi.advanceTimersByTime(1);
    expect(room.phase).toBe('closed');
  });

  it('winner screen expires after 10 min', () => {
    const onClose = vi.fn();
    const { room, ids } = setup(2, onClose);
    vi.advanceTimersByTime(12_000);
    room.submit(ids[0]!, 15);
    vi.advanceTimersByTime(20_000);
    room.advance('host-token');
    expect(room.phase).toBe('winner');
    vi.advanceTimersByTime(599_999);
    expect(room.phase).toBe('winner');
    vi.advanceTimersByTime(1);
    expect(room.phase).toBe('closed');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('close', () => {
  it('is idempotent and refuses later actions', () => {
    const onClose = vi.fn();
    const { room, host, players, ids, tokens } = setup(2, onClose);
    room.close();
    room.close();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(closedCount(host)).toBe(1);
    expect(closedCount(players.get(ids[0]!)!)).toBe(1);
    const before = host.length;
    room.attachHost((m) => host.push(m));
    expect(room.hostConnected).toBe(false);
    expect(room.resumePlayer(tokens.get(ids[0]!)!, () => {}).ok).toBe(false);
    expect(room.join('X', () => {}).ok).toBe(false);
    expect(room.start('host-token').ok).toBe(false);
    expect(room.advance('host-token').ok).toBe(false);
    expect(room.submit(ids[0]!, 1)).toBe(false);
    expect(host.length).toBe(before);
    expect(room.phase).toBe('closed');
  });
});
