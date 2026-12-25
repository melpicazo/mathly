import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COUNTDOWN_MS } from '../../src/game/difficulty.js';
import { Room } from '../../src/server/room.js';
import type { ServerMsg } from '../../src/shared/protocol.js';
import { last, makeRoom } from './helpers.js';

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
});
afterEach(() => {
  vi.useRealTimers();
});

function joinNamed(room: Room, name: string) {
  const msgs: ServerMsg[] = [];
  const res = room.join(name, (m) => msgs.push(m));
  return { res, msgs };
}

describe('room lobby', () => {
  it('join trims and accepts 1–12 chars', () => {
    const { room, host } = makeRoom();
    const { res, msgs } = joinNamed(room, '  Ann  ');
    expect(res.ok).toBe(true);
    expect(last(msgs, 'player').name).toBe('Ann');
    expect(last(host, 'host').players[0]!.name).toBe('Ann');
    for (const bad of ['', '   ', 'abcdefghijklm']) {
      const r = room.join(bad, () => {});
      expect(r).toEqual({ ok: false, reason: 'Name must be 1–12 characters' });
    }
    expect(room.join('abcdefghijkl', () => {}).ok).toBe(true);
  });

  it('names unique ignoring case', () => {
    const { room } = makeRoom();
    expect(room.join('Ann', () => {}).ok).toBe(true);
    expect(room.join('ann', () => {})).toEqual({ ok: false, reason: 'Name already taken' });
  });

  it('markup names are stored verbatim', () => {
    const { room, host } = makeRoom();
    expect(room.join('<b>x</b>', () => {}).ok).toBe(true);
    expect(last(host, 'host').players[0]!.name).toBe('<b>x</b>');
  });

  it('31st player refused', () => {
    const { room, joinN } = makeRoom();
    joinN(30);
    expect(room.join('extra', () => {})).toEqual({ ok: false, reason: 'Room is full' });
  });

  it('start needs host token and two players', () => {
    const { room, joinN } = makeRoom();
    joinN(1);
    expect(room.start('nope')).toEqual({ ok: false, reason: 'Only the host can do that' });
    expect(room.start('host-token')).toEqual({ ok: false, reason: 'Need at least two players' });
    joinN(1);
    expect(room.start('host-token')).toEqual({ ok: true });
    expect(room.phase).toBe('countdown');
  });

  it('start builds round 1 and exposes scroll to host only', () => {
    const { room, host, players, joinN } = makeRoom({ rand: () => 0.5 });
    const [a] = joinN(2);
    room.start('host-token');
    vi.advanceTimersByTime(COUNTDOWN_MS);
    const hv = last(host, 'host');
    expect(hv.round).toBe(1);
    expect(hv.scroll!.tokens.length).toBeGreaterThan(0);
    expect(hv.scroll!.elapsedMs).toBe(0);
    expect(hv.players.every((p) => p.score === 50)).toBe(true);
    const pv = last(players.get(a!)!, 'player');
    expect(pv.phase).toBe('scroll');
    expect(JSON.stringify(pv)).not.toContain('tokens');
    expect(pv).not.toHaveProperty('scroll');
  });

  it('join after start refused', () => {
    const { room, joinN } = makeRoom();
    joinN(2);
    room.start('host-token');
    expect(room.join('Late', () => {})).toEqual({ ok: false, reason: 'Match already started' });
  });

  it('advance refused in lobby', () => {
    const { room } = makeRoom();
    expect(room.advance('host-token')).toEqual({ ok: false, reason: 'Not now' });
    expect(room.advance('bad')).toEqual({ ok: false, reason: 'Only the host can do that' });
  });

  it('lobby disconnect frees the seat', () => {
    const { room, host, tokens, joinN } = makeRoom();
    const [id] = joinN(1);
    room.detachPlayer(id!);
    expect(last(host, 'host').players).toHaveLength(0);
    expect(room.resumePlayer(tokens.get(id!)!, () => {})).toEqual({
      ok: false,
      reason: 'You left the lobby — join again',
    });
    expect(room.join('P1', () => {}).ok).toBe(true);
  });

  it('host view lists players and each join pushes a new host view', () => {
    const { room, host } = makeRoom();
    const before = host.length;
    room.join('Ann', () => {});
    room.join('Bob', () => {});
    expect(host.length).toBe(before + 2);
    const hv = last(host, 'host');
    expect(hv.code).toBe('ABCD');
    expect(hv.phase).toBe('lobby');
    expect(hv.players.map((p) => p.name)).toEqual(['Ann', 'Bob']);
    expect(hv.alive).toBe(2);
  });

  it('resumePlayer reattaches a player', () => {
    const { room, joinN, tokens } = makeRoom();
    const [id] = joinN(2);
    const msgs: ServerMsg[] = [];
    const r = room.resumePlayer(tokens.get(id!)!, (m) => msgs.push(m));
    expect(r).toEqual({ ok: true, playerId: id });
    expect(last(msgs, 'player').name).toBe('P1');
  });

  it('close notifies everyone, closes phase and calls onClose', () => {
    const onClose = vi.fn();
    const { room, host, players, joinN } = makeRoom({ onClose });
    const [a] = joinN(2);
    room.close();
    expect(room.phase).toBe('closed');
    expect(host.at(-1)).toEqual({ t: 'closed' });
    expect(players.get(a!)!.at(-1)).toEqual({ t: 'closed' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
