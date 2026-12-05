import { randomUUID } from 'node:crypto';
import { MAX_PLAYERS, MIN_PLAYERS, START_SCORE, secondsPerSlot } from '../game/difficulty.js';
import { buildEquation, equationTokens, type Equation } from '../game/equation.js';
import type { Rand } from '../game/rand.js';
import type { ResultRow } from '../game/scoring.js';
import type { HostView, Phase, PlayerView, ServerMsg } from '../shared/protocol.js';

export type Send = (msg: ServerMsg) => void;
export type Result = { ok: true } | { ok: false; reason: string };

export interface RoomOptions {
  rand?: Rand;
  build?: (round: number) => Equation;
  onClose?: () => void;
}

export interface Player {
  id: string;
  token: string;
  name: string;
  score: number;
  out: boolean;
  send: Send | null;
}

const NAME_RE_MAX = 12;

export class Room {
  readonly code: string;
  readonly hostToken: string;

  // State below is read by hostView/playerView and extended by later tasks.
  _phase: Phase = 'lobby';
  paused = false;
  round = 0;
  readonly players = new Map<string, Player>();
  equation: Equation | null = null;
  scrollStartedAt = 0;
  answerDeadline = 0;
  guesses = new Map<string, number>();
  lastAnswer = 0;
  lastRows: ResultRow[] = [];
  winnerIds: string[] = [];
  timer: ReturnType<typeof setTimeout> | null = null;

  private hostSend: Send | null = null;
  private readonly opts: RoomOptions;

  constructor(code: string, hostToken: string, opts: RoomOptions = {}) {
    this.code = code;
    this.hostToken = hostToken;
    this.opts = opts;
  }

  get phase(): Phase {
    return this._phase;
  }

  get hostConnected(): boolean {
    return this.hostSend !== null;
  }

  attachHost(send: Send): void {
    this.hostSend = send;
    this.broadcast();
  }

  detachHost(): void {
    this.hostSend = null;
    this.broadcast();
  }

  join(
    rawName: string,
    send: Send,
  ): { ok: true; playerId: string; playerToken: string } | { ok: false; reason: string } {
    if (this._phase !== 'lobby') return { ok: false, reason: 'Match already started' };
    const name = rawName.trim();
    if (name.length < 1 || name.length > NAME_RE_MAX) {
      return { ok: false, reason: 'Name must be 1–12 characters' };
    }
    const lower = name.toLowerCase();
    for (const p of this.players.values()) {
      if (p.name.toLowerCase() === lower) return { ok: false, reason: 'Name already taken' };
    }
    if (this.players.size >= MAX_PLAYERS) return { ok: false, reason: 'Room is full' };
    const player: Player = {
      id: randomUUID(),
      token: randomUUID(),
      name,
      score: START_SCORE,
      out: false,
      send,
    };
    this.players.set(player.id, player);
    this.broadcast();
    return { ok: true, playerId: player.id, playerToken: player.token };
  }

  resumePlayer(
    playerToken: string,
    send: Send,
  ): { ok: true; playerId: string } | { ok: false; reason: string } {
    for (const p of this.players.values()) {
      if (p.token === playerToken) {
        p.send = send;
        this.broadcast();
        return { ok: true, playerId: p.id };
      }
    }
    return { ok: false, reason: 'Unknown room code' };
  }

  detachPlayer(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p) return;
    if (this._phase === 'lobby') this.players.delete(playerId);
    else p.send = null;
    this.broadcast();
  }

  start(hostToken: string): Result {
    if (hostToken !== this.hostToken) return { ok: false, reason: 'Only the host can do that' };
    if (this._phase !== 'lobby') return { ok: false, reason: 'Not now' };
    if (this.players.size < MIN_PLAYERS) return { ok: false, reason: 'Need at least two players' };
    this.round = 1;
    const build = this.opts.build ?? ((r: number) => buildEquation(r, this.opts.rand ?? Math.random));
    this.equation = build(this.round);
    this.scrollStartedAt = Date.now();
    for (const p of this.players.values()) p.score = START_SCORE;
    this._phase = 'scroll';
    this.broadcast();
    return { ok: true };
  }

  advance(hostToken: string): Result {
    if (hostToken !== this.hostToken) return { ok: false, reason: 'Only the host can do that' };
    return { ok: false, reason: 'Not now' };
  }

  submit(_playerId: string, _value: unknown): boolean {
    return false;
  }

  close(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this._phase = 'closed';
    this.hostSend?.({ t: 'closed' });
    for (const p of this.players.values()) p.send?.({ t: 'closed' });
    this.opts.onClose?.();
  }

  broadcast(): void {
    const now = Date.now();
    this.hostSend?.(hostView(this, now));
    for (const p of this.players.values()) p.send?.(playerView(this, p.id, now));
  }
}

export function hostView(room: Room, now: number): HostView {
  const players = [...room.players.values()];
  const view: HostView = {
    t: 'host',
    code: room.code,
    phase: room.phase,
    paused: room.paused,
    serverNow: now,
    round: room.round,
    players: players.map((p) => ({
      name: p.name,
      score: p.score,
      out: p.out,
      connected: p.send !== null,
    })),
    alive: players.filter((p) => !p.out).length,
  };
  if (room.phase === 'scroll' && room.equation) {
    view.scroll = {
      tokens: equationTokens(room.equation),
      secondsPerSlot: secondsPerSlot(room.round),
      startedAt: room.scrollStartedAt,
      elapsedMs: now - room.scrollStartedAt,
    };
  }
  if (room.phase === 'answer') {
    view.answer = { deadline: room.answerDeadline, lockedCount: room.guesses.size };
  }
  if (room.phase === 'results' || room.phase === 'winner') {
    view.results = {
      answer: room.lastAnswer,
      rows: room.lastRows.map((r) => ({ ...r, name: room.players.get(r.id)?.name ?? '' })),
    };
  }
  if (room.phase === 'winner') {
    view.winners = room.winnerIds.map((id) => room.players.get(id)?.name ?? '');
  }
  return view;
}

// Built from scratch per phase so equation tokens / answer can never leak early.
export function playerView(room: Room, playerId: string, now: number): PlayerView {
  const p = room.players.get(playerId);
  if (!p) throw new Error('unknown player');
  const view: PlayerView = {
    t: 'player',
    code: room.code,
    name: p.name,
    phase: room.phase,
    paused: room.paused,
    hostConnected: room.hostConnected,
    serverNow: now,
    round: room.round,
    score: p.score,
    out: p.out,
  };
  if (room.phase === 'answer') {
    view.deadline = room.answerDeadline;
    view.submitted = room.guesses.has(playerId);
  }
  if (room.phase === 'results' || room.phase === 'winner') {
    const row = room.lastRows.find((r) => r.id === playerId);
    if (row) {
      view.result = {
        guess: row.guess,
        answer: room.lastAnswer,
        damage: row.damage,
        score: row.score,
        out: row.eliminated,
      };
    }
  }
  if (room.phase === 'winner') {
    view.winners = room.winnerIds.map((id) => room.players.get(id)?.name ?? '');
  }
  return view;
}
