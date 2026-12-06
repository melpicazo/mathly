export const MAX_DIGITS = 4;

export function padAppend(digits: string, key: string): string {
  if (!/^[0-9]$/.test(key) || digits.length >= MAX_DIGITS) return digits;
  return digits + key;
}

export function padBackspace(digits: string): string {
  return digits.slice(0, -1);
}

/** The guess to send, or null while nothing is typed. */
export function padValue(digits: string): number | null {
  return digits === '' ? null : Number(digits);
}

/** Per-answer-phase pad state, kept across re-renders. */
export interface PadState {
  room: string;
  round: number;
  digits: string;
  lockedIn: boolean;
  /** Socket connection number in force when the guess was locked. */
  lockedEpoch: number;
}

export const INITIAL_PAD: PadState = { room: '', round: -1, digits: '', lockedIn: false, lockedEpoch: -1 };

/**
 * Applies a server view. A new room or round resets the pad. The server's
 * `submitted` is the truth: true locks; false clears an optimistic lock only
 * if the socket reconnected since the submit (a same-connection view may
 * simply predate the guess, and clearing would flash the pad back).
 */
export function padOnView(
  s: PadState,
  v: { code: string; round: number; submitted?: boolean },
  epoch: number,
): PadState {
  if (v.code !== s.room || v.round !== s.round) {
    return { ...INITIAL_PAD, room: v.code, round: v.round, lockedIn: v.submitted === true, lockedEpoch: epoch };
  }
  if (v.submitted === true) return s.lockedIn ? s : { ...s, lockedIn: true, lockedEpoch: epoch };
  if (s.lockedIn && s.lockedEpoch !== epoch) return { ...s, lockedIn: false };
  return s;
}

/** A welcome for the room already on screen (a resume) keeps the pad. */
export function padOnWelcome(s: PadState, code: string): PadState {
  return code === s.room ? s : INITIAL_PAD;
}

/** Records a submit; a dropped send (sent === false) locks nothing. */
export function padOnSubmit(s: PadState, sent: boolean, epoch: number): PadState {
  return sent ? { ...s, lockedIn: true, lockedEpoch: epoch } : s;
}
