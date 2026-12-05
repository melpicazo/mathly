import type { ServerMsg } from '../../src/shared/protocol.js';
import { Room, type RoomOptions } from '../../src/server/room.js';

export function last<T extends ServerMsg['t']>(
  msgs: ServerMsg[],
  t: T,
): Extract<ServerMsg, { t: T }> {
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i]!.t === t) return msgs[i] as Extract<ServerMsg, { t: T }>;
  }
  throw new Error(`no message of type ${t}`);
}

export function makeRoom(opts?: RoomOptions) {
  const room = new Room('ABCD', 'host-token', opts);
  const host: ServerMsg[] = [];
  room.attachHost((m) => host.push(m));
  const players = new Map<string, ServerMsg[]>();
  const tokens = new Map<string, string>();
  let counter = 0;
  function joinN(n: number): string[] {
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      const msgs: ServerMsg[] = [];
      const res = room.join(`P${++counter}`, (m) => msgs.push(m));
      if (!res.ok) throw new Error(res.reason);
      players.set(res.playerId, msgs);
      tokens.set(res.playerId, res.playerToken);
      ids.push(res.playerId);
    }
    return ids;
  }
  return { room, host, players, tokens, joinN };
}
