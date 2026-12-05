export interface Entrant {
  id: string;
  score: number;
}

export interface ResultRow {
  id: string;
  guess: number | null;
  damage: number | null;
  score: number;
  eliminated: boolean;
}

export function resolveRound(
  entrants: Entrant[],
  answer: number,
  guesses: ReadonlyMap<string, number>,
): ResultRow[] {
  return entrants.map(({ id, score }) => {
    const guess = guesses.get(id);
    if (guess === undefined) {
      return { id, guess: null, damage: null, score: 0, eliminated: true };
    }
    const damage = Math.abs(guess - answer);
    const next = Math.max(0, score - damage);
    return { id, guess, damage, score: next, eliminated: next === 0 };
  });
}

export function pickWinners(rows: ResultRow[], answer: number): string[] | null {
  const alive = rows.filter((row) => row.score > 0);
  if (alive.length >= 2) return null;
  if (alive.length === 1) return [alive[0]!.id];

  // Wipe: closest numeric guess wins; blanks rank behind all numbers.
  const dist = (row: ResultRow) => (row.guess === null ? Infinity : Math.abs(row.guess - answer));
  const best = Math.min(...rows.map(dist));
  return rows.filter((row) => dist(row) === best).map((row) => row.id);
}
