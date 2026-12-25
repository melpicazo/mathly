import type { ResultRow } from '../game/scoring.js';

export type Phase = 'lobby' | 'countdown' | 'scroll' | 'answer' | 'results' | 'winner' | 'closed';

export type ClientMsg =
  | { t: 'host:create' }
  | { t: 'host:resume'; code: string; hostToken: string }
  | { t: 'host:start' }
  | { t: 'host:advance' }
  | { t: 'host:newRoom' }
  | { t: 'play:join'; code: string; name: string }
  | { t: 'play:resume'; code: string; playerToken: string }
  | { t: 'play:guess'; value: unknown };

export interface PlayerSummary {
  name: string;
  score: number;
  out: boolean;
  connected: boolean;
}

export interface HostView {
  t: 'host';
  code: string;
  phase: Phase;
  paused: boolean;
  serverNow: number;
  round: number;
  players: PlayerSummary[];
  alive: number;
  countdown?: { deadline: number };
  scroll?: { tokens: string[]; secondsPerSlot: number; startedAt: number; elapsedMs: number };
  answer?: { deadline: number; lockedCount: number };
  results?: { answer: number; equation: string[]; rows: (ResultRow & { name: string })[] };
  winners?: string[]; // names
}

export interface PlayerView {
  t: 'player';
  code: string;
  name: string;
  phase: Phase;
  paused: boolean;
  hostConnected: boolean;
  serverNow: number;
  round: number;
  score: number;
  out: boolean;
  deadline?: number; // answer phase only
  submitted?: boolean; // answer phase only
  result?: { guess: number | null; answer: number; damage: number | null; score: number; out: boolean }; // results/winner only
  equation?: string[]; // results/winner only: the round's tokens, shown once the round is over
  winners?: string[];
}

export type ServerMsg =
  | { t: 'hostWelcome'; code: string; hostToken: string }
  | { t: 'playerWelcome'; code: string; playerToken: string }
  | { t: 'refused'; reason: string }
  | { t: 'closed' }
  | HostView
  | PlayerView;
