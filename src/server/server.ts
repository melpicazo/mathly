import { createServer as createHttpServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ClientMsg, ServerMsg } from '../shared/protocol.js';
import { RoomRegistry } from './registry.js';
import type { Room, Send } from './room.js';

const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

type Session =
  | { kind: 'host'; room: Room }
  | { kind: 'player'; room: Room; playerId: string };

function isStr(v: unknown): v is string {
  return typeof v === 'string';
}

function parse(raw: string): ClientMsg | null {
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof m !== 'object' || m === null) return null;
  const o = m as Record<string, unknown>;
  switch (o.t) {
    case 'host:create':
    case 'host:start':
    case 'host:advance':
    case 'host:newRoom':
      return { t: o.t };
    case 'host:resume':
      return isStr(o.code) && isStr(o.hostToken)
        ? { t: 'host:resume', code: o.code, hostToken: o.hostToken }
        : null;
    case 'play:join':
      return isStr(o.code) && isStr(o.name) ? { t: 'play:join', code: o.code, name: o.name } : null;
    case 'play:resume':
      return isStr(o.code) && isStr(o.playerToken)
        ? { t: 'play:resume', code: o.code, playerToken: o.playerToken }
        : null;
    case 'play:guess':
      return { t: 'play:guess', value: o.value };
    default:
      return null;
  }
}

function staticFile(urlPath: string): string | null {
  if (urlPath === '/') return 'host.html';
  if (urlPath === '/play') return 'play.html';
  if (urlPath === '/style.css') return 'style.css';
  if (urlPath.startsWith('/assets/') && urlPath.endsWith('.js')) return urlPath.slice(1);
  return null;
}

async function serveStatic(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const notFound = () => {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
  };
  if (req.method !== 'GET' && req.method !== 'HEAD') return notFound();
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  } catch {
    return notFound();
  }
  const rel = staticFile(pathname);
  if (rel === null) return notFound();
  const full = path.resolve(PUBLIC_DIR, path.normalize(rel));
  if (!full.startsWith(PUBLIC_DIR + path.sep)) return notFound();
  try {
    const data = await readFile(full);
    res.writeHead(200, { 'content-type': TYPES[path.extname(full)] ?? 'application/octet-stream' });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    notFound();
  }
}

export async function createServer(
  port: number,
  registry: RoomRegistry = new RoomRegistry(),
  opts: { heartbeatMs?: number } = {},
): Promise<{ url: string; close(): Promise<void> }> {
  const http = createHttpServer((req, res) => {
    void serveStatic(req, res);
  });
  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 4096 });

  const alive = new WeakSet<WebSocket>();
  const heartbeat = setInterval(() => {
    for (const c of wss.clients) {
      if (!alive.has(c)) {
        c.terminate();
        continue;
      }
      alive.delete(c);
      c.ping();
    }
  }, opts.heartbeatMs ?? 20_000);

  wss.on('connection', (ws: WebSocket) => {
    alive.add(ws);
    ws.on('pong', () => alive.add(ws));
    const send: Send = (msg: ServerMsg) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
    };
    let session: Session | null = null;

    const hostSession = (room: Room) => {
      room.attachHost(send);
      session = { kind: 'host', room };
      send({ t: 'hostWelcome', code: room.code, hostToken: room.hostToken });
    };

    const handle = (msg: ClientMsg) => {
      // A session whose room has closed is no session: the socket may start over.
      if (session && session.room.phase === 'closed') session = null;
      switch (msg.t) {
        case 'host:create':
          if (session) return;
          hostSession(registry.create());
          return;
        case 'host:resume': {
          if (session) return;
          const room = registry.get(msg.code);
          if (!room || room.hostToken !== msg.hostToken) {
            send({ t: 'refused', reason: 'Unknown room code' });
            return;
          }
          hostSession(room);
          return;
        }
        case 'play:join': {
          if (session) return;
          const room = registry.get(msg.code);
          if (!room) {
            send({ t: 'refused', reason: 'Unknown room code' });
            return;
          }
          const res = room.join(msg.name, send);
          if (!res.ok) {
            send({ t: 'refused', reason: res.reason });
            return;
          }
          session = { kind: 'player', room, playerId: res.playerId };
          send({ t: 'playerWelcome', code: room.code, playerToken: res.playerToken });
          return;
        }
        case 'play:resume': {
          if (session) return;
          const room = registry.get(msg.code);
          if (!room) {
            send({ t: 'refused', reason: 'Unknown room code' });
            return;
          }
          const res = room.resumePlayer(msg.playerToken, send);
          if (!res.ok) {
            send({ t: 'refused', reason: res.reason });
            return;
          }
          session = { kind: 'player', room, playerId: res.playerId };
          send({ t: 'playerWelcome', code: room.code, playerToken: msg.playerToken });
          return;
        }
        case 'host:start':
        case 'host:advance': {
          if (session?.kind !== 'host') {
            send({ t: 'refused', reason: 'Only the host can do that' });
            return;
          }
          const room = session.room;
          const res =
            msg.t === 'host:start' ? room.start(room.hostToken) : room.advance(room.hostToken);
          if (!res.ok) send({ t: 'refused', reason: res.reason });
          return;
        }
        case 'host:newRoom': {
          if (session?.kind !== 'host') {
            send({ t: 'refused', reason: 'Only the host can do that' });
            return;
          }
          const old = session.room;
          if (old.phase !== 'winner') {
            send({ t: 'refused', reason: 'Not now' });
            return;
          }
          session = null;
          old.detachHost(send); // so the old room's 'closed' does not reach this socket
          old.close();
          hostSession(registry.create());
          return;
        }
        case 'play:guess':
          if (session?.kind === 'player') session.room.submit(session.playerId, msg.value);
          return;
      }
    };

    ws.on('message', (data) => {
      try {
        const msg = parse(data.toString());
        if (msg) handle(msg);
      } catch {
        // never throw out of the message handler
      }
    });

    ws.on('close', () => {
      const s = session;
      session = null;
      if (!s) return;
      if (s.kind === 'host') s.room.detachHost(send);
      else s.room.detachPlayer(s.playerId, send);
    });
    ws.on('error', () => {});
  });

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(port, resolve);
  });
  const actual = (http.address() as AddressInfo).port;

  return {
    url: `http://localhost:${actual}`,
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(heartbeat);
        for (const c of wss.clients) c.terminate();
        registry.closeAll();
        wss.close(() => {
          http.close(() => resolve());
          http.closeAllConnections();
        });
      }),
  };
}
