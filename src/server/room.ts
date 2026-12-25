import { randomUUID } from 'node:crypto';
import {
  ANSWER_WINDOW_MS,
  COUNTDOWN_MS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  HOST_GRACE_MS,
  LOBBY_IDLE_MS,
  START_SCORE,
  WINNER_IDLE_MS,
  scrollDurationMs,
  secondsPerSlot,
} from '../game/difficulty.js';
import { buildEquation, equationTokens, type Equation } from '../game/equation.js';
import type { Rand } from '../game/rand.js';
import { pickWinners, resolveRound, type ResultRow } from '../game/scoring.js';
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
  countdownDeadline = 0;
  scrollStartedAt = 0;
  answerDeadline = 0;
  guesses = new Map<string, number>();
  lastAnswer = 0;
  lastRows: ResultRow[] = [];
  winnerIds: string[] = [];
  entrants: string[] = [];
  timer: ReturnType<typeof setTimeout> | null = null;
  scrollMs = 0;
  frozenElapsed = 0; // scroll ms already played, valid while paused
  frozenRemaining = 0; // countdown or answer ms left, valid while paused
  private hostGraceTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  private hostSend: Send | null = null;
  private readonly opts: RoomOptions;

  constructor(code: string, hostToken: string, opts: RoomOptions = {}) {
    this.code = code;
    this.hostToken = hostToken;
    this.opts = opts;
    this.armIdle(LOBBY_IDLE_MS);
  }

  get phase(): Phase {
    return this._phase;
  }

  get hostConnected(): boolean {
    return this.hostSend !== null;
  }

  attachHost(send: Send): void {
    if (this._phase === 'closed') return;
    this.hostSend = send;
    if (this.hostGraceTimer !== null) {
      clearTimeout(this.hostGraceTimer);
      this.hostGraceTimer = null;
    }
    if (this.paused) this.unpause();
    this.broadcast();
  }

  detachHost(send?: Send): void {
    if (this._phase === 'closed') return;
    if (send && send !== this.hostSend) return;
    if (this.hostSend === null) return; // already detached; keep frozen time and grace deadline
    this.hostSend = null;
    if (this.hostGraceTimer === null) {
      this.hostGraceTimer = setTimeout(() => {
        this.hostGraceTimer = null;
        this.close();
      }, HOST_GRACE_MS);
    }
    if (this._phase === 'countdown' || this._phase === 'scroll' || this._phase === 'answer') {
      this.pause();
    }
    this.broadcast();
  }

  private pause(): void {
    const now = Date.now();
    if (this._phase === 'scroll') this.frozenElapsed = now - this.scrollStartedAt;
    else if (this._phase === 'countdown') this.frozenRemaining = this.countdownDeadline - now;
    else this.frozenRemaining = this.answerDeadline - now;
    this.clearTimer();
    this.paused = true;
  }

  private unpause(): void {
    const now = Date.now();
    this.paused = false;
    if (this._phase === 'countdown') {
      this.countdownDeadline = now + this.frozenRemaining;
      this.setTimer(this.frozenRemaining, () => this.beginScroll());
    } else if (this._phase === 'scroll') {
      this.scrollStartedAt = now - this.frozenElapsed;
      this.setTimer(this.scrollMs - this.frozenElapsed, () => this.beginAnswer());
    } else if (this._phase === 'answer') {
      this.answerDeadline = now + this.frozenRemaining;
      this.setTimer(this.frozenRemaining, () => this.resolve());
    }
  }

  private armIdle(ms: number): void {
    this.clearIdle();
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      this.close();
    }, ms);
  }

  private clearIdle(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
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
    this.clearIdle();
    this.broadcast();
    return { ok: true, playerId: player.id, playerToken: player.token };
  }

  resumePlayer(
    playerToken: string,
    send: Send,
  ): { ok: true; playerId: string } | { ok: false; reason: string } {
    if (this._phase === 'closed') return { ok: false, reason: 'Room is closed' };
    for (const p of this.players.values()) {
      if (p.token === playerToken) {
        p.send = send;
        this.broadcast();
        return { ok: true, playerId: p.id };
      }
    }
    return { ok: false, reason: 'You left the lobby — join again' };
  }

  detachPlayer(playerId: string, send?: Send): void {
    if (this._phase === 'closed') return;
    const p = this.players.get(playerId);
    if (!p) return;
    if (send && send !== p.send) return;
    if (this._phase === 'lobby') {
      this.players.delete(playerId);
      if (this.players.size === 0) this.armIdle(LOBBY_IDLE_MS);
    } else p.send = null;
    this.broadcast();
  }

  start(hostToken: string): Result {
    if (hostToken !== this.hostToken) return { ok: false, reason: 'Only the host can do that' };
    if (this._phase !== 'lobby') return { ok: false, reason: 'Not now' };
    if (this.players.size < MIN_PLAYERS) return { ok: false, reason: 'Need at least two players' };
    this.round = 1;
    for (const p of this.players.values()) p.score = START_SCORE;
    this.beginRound();
    return { ok: true };
  }

  private setTimer(ms: number, fn: () => void): void {
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      fn();
    }, ms);
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private beginRound(): void {
    const build =
      this.opts.build ?? ((r: number) => buildEquation(r, this.opts.rand ?? Math.random));
    const eq = build(this.round);
    this.equation = eq;
    this.guesses = new Map();
    this.entrants = [...this.players.values()].filter((p) => !p.out).map((p) => p.id);
    this.scrollMs = scrollDurationMs(equationTokens(eq).length, secondsPerSlot(this.round));
    this._phase = 'countdown';
    this.countdownDeadline = Date.now() + COUNTDOWN_MS;
    this.setTimer(COUNTDOWN_MS, () => this.beginScroll());
    this.broadcast();
  }

  private beginScroll(): void {
    this._phase = 'scroll';
    this.scrollStartedAt = Date.now();
    this.setTimer(this.scrollMs, () => this.beginAnswer());
    this.broadcast();
  }

  private beginAnswer(): void {
    this._phase = 'answer';
    this.answerDeadline = Date.now() + ANSWER_WINDOW_MS;
    this.setTimer(ANSWER_WINDOW_MS, () => this.resolve());
    this.broadcast();
  }

  private resolve(): void {
    const eq = this.equation!;
    const entrants = this.entrants.map((id) => ({ id, score: this.players.get(id)!.score }));
    this.lastAnswer = eq.answer;
    this.lastRows = resolveRound(entrants, eq.answer, this.guesses);
    for (const row of this.lastRows) {
      const p = this.players.get(row.id)!;
      p.score = row.score;
      if (row.score === 0) p.out = true;
    }
    this._phase = 'results';
    this.broadcast();
  }

  advance(hostToken: string): Result {
    if (hostToken !== this.hostToken) return { ok: false, reason: 'Only the host can do that' };
    if (this._phase !== 'results') return { ok: false, reason: 'Not now' };
    const winners = pickWinners(this.lastRows, this.lastAnswer);
    if (winners === null) {
      this.round += 1;
      this.beginRound();
    } else {
      this.clearTimer();
      this.winnerIds = winners;
      this._phase = 'winner';
      this.armIdle(WINNER_IDLE_MS);
      this.broadcast();
    }
    return { ok: true };
  }

  submit(playerId: string, value: unknown): boolean {
    if (this._phase !== 'answer') return false;
    if (this.paused) return false; // Task 5 sets this while the host is away
    const p = this.players.get(playerId);
    if (!p || p.out || !this.entrants.includes(playerId)) return false;
    if (this.guesses.has(playerId)) return false;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 9999) {
      return false;
    }
    this.guesses.set(playerId, value);
    if (this.guesses.size === this.entrants.length) {
      // Everyone still in has locked in: close the window now.
      this.clearTimer();
      this.resolve();
    } else {
      this.broadcast();
    }
    return true;
  }

  close(): void {
    if (this._phase === 'closed') return;
    this.clearTimer();
    this.clearIdle();
    if (this.hostGraceTimer !== null) {
      clearTimeout(this.hostGraceTimer);
      this.hostGraceTimer = null;
    }
    this._phase = 'closed';
    this.hostSend?.({ t: 'closed' });
    for (const p of this.players.values()) {
      p.send?.({ t: 'closed' });
      p.send = null;
    }
    this.hostSend = null;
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
  if (room.phase === 'countdown') {
    view.countdown = { deadline: room.paused ? now + room.frozenRemaining : room.countdownDeadline };
  }
  if (room.phase === 'scroll' && room.equation) {
    view.scroll = {
      tokens: equationTokens(room.equation),
      secondsPerSlot: secondsPerSlot(room.round),
      startedAt: room.paused ? now - room.frozenElapsed : room.scrollStartedAt,
      elapsedMs: room.paused ? room.frozenElapsed : now - room.scrollStartedAt,
    };
  }
  if (room.phase === 'answer') {
    const deadline = room.paused ? now + room.frozenRemaining : room.answerDeadline;
    view.answer = { deadline, lockedCount: room.guesses.size };
  }
  if (room.phase === 'results' || room.phase === 'winner') {
    view.results = {
      answer: room.lastAnswer,
      equation: room.equation ? equationTokens(room.equation) : [],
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
  if (room.phase === 'answer' && !p.out) {
    view.deadline = room.paused ? now + room.frozenRemaining : room.answerDeadline;
    view.submitted = room.guesses.has(playerId);
  }
  if (room.phase === 'results' || room.phase === 'winner') {
    // The round is over, so the equation may now reach phones (spec: Authority and messages).
    if (room.equation) view.equation = equationTokens(room.equation);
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
