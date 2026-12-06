import type { ResultRow } from '../game/scoring.js';

export interface FormattedRow {
  name: string;
  guess: string;
  damage: string;
  score: string;
  eliminated: boolean;
}

export function formatResultRow(row: ResultRow & { name: string }): FormattedRow {
  return {
    name: row.name,
    guess: row.guess === null ? 'no answer' : String(row.guess),
    damage: row.damage === null ? '—' : String(row.damage),
    score: String(row.score),
    eliminated: row.eliminated,
  };
}
