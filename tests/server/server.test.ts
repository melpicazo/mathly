import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { RoomRegistry } from '../../src/server/registry.js';
import { createServer } from '../../src/server/server.js';
import type { ServerMsg } from '../../src/shared/protocol.js';

type Srv = Awaited<ReturnType<typeof createServer>>;
let srv: Srv | undefined;
const socks: WebSocket[] = [];

afterEach(async () => {
  for (const s of socks.splice(0)) s.terminate();
  await srv?.close();
  srv = undefined;
});

interface Client {
  ws: WebSocket;
  msgs: ServerMsg[];
  send(m: unknown): void;
  next<T extends ServerMsg['t']>(t: T): Promise<Extract<ServerMsg, { t: T }>>;
}

function base(): string {
  return srv!.url.replace('localhost', '127.0.0.1');
}

async function connect(): Promise<Client> {
  const ws = new WebSocket(base().replace('http', 'ws') + '/ws');
  const msgs: ServerMsg[] = [];
  let cursor = 0;
  const waiters: (() => void)[] = [];
  ws.on('message', (d) => {
    msgs.push(JSON.parse(d.toString()));
    waiters.splice(0).forEach((w) => w());
  });
  socks.push(ws);
  await new Promise<void>((res, rej) => {
    ws.once('open', () => res());
    ws.once('error', rej);
  });
  return {
    ws,
    msgs,
    send: (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)),
    async next(t) {
      const deadline = Date.now() + 3000;
      for (;;) {
        while (cursor < msgs.length) {
          const m = msgs[cursor++]!;
          if (m.t === t) return m as never;
        }
        if (Date.now() > deadline) throw new Error(`timeout waiting for ${t}`);
        await new Promise<void>((r) => {
          waiters.push(r);
          setTimeout(r, 100);
        });
      }
    },
  };
}

async function hostRoom() {
  const host = await connect();
  host.send({ t: 'host:create' });
  const w = await host.next('hostWelcome');
  return { host, code: w.code, hostToken: w.hostToken };
}

describe('server', () => {
  it('host creates, players join, host starts', async () => {
    srv = await createServer(0);
    const { host, code } = await hostRoom();
    const p1 = await connect();
    const p2 = await connect();
    p1.send({ t: 'play:join', code: code.toLowerCase(), name: 'Ann' });
    p2.send({ t: 'play:join', code, name: 'Bob' });
    expect((await p1.next('playerWelcome')).code).toBe(code);
    await p2.next('playerWelcome');
    host.send({ t: 'host:start' });
    for (const p of [p1, p2]) {
      for (;;) {
        const v = await p.next('player');
        if (v.phase === 'countdown') {
          expect(v).not.toHaveProperty('tokens');
          break;
        }
      }
    }
  });

  it('malformed messages are ignored', async () => {
    srv = await createServer(0);
    const { code } = await hostRoom();
    const p = await connect();
    p.send('not json');
    p.send({ t: 'nope' });
    p.send({ t: 'play:join' });
    p.send({ t: 'play:join', code, name: 42 });
    p.send({ t: 'play:join', code, name: 'Ann' });
    await p.next('playerWelcome');
    expect(p.msgs.some((m) => m.t === 'refused')).toBe(false);
  });

  it('a player socket cannot start', async () => {
    srv = await createServer(0);
    const { code } = await hostRoom();
    const p = await connect();
    p.send({ t: 'play:join', code, name: 'Ann' });
    await p.next('playerWelcome');
    p.send({ t: 'host:start' });
    expect((await p.next('refused')).reason).toBe('Only the host can do that');
  });

  it('unknown room code is refused', async () => {
    srv = await createServer(0);
    const p = await connect();
    p.send({ t: 'play:join', code: 'ZZZZ', name: 'Ann' });
    expect((await p.next('refused')).reason).toBe('Unknown room code');
    const h = await connect();
    h.send({ t: 'host:resume', code: 'ZZZZ', hostToken: 'x' });
    expect((await h.next('refused')).reason).toBe('Unknown room code');
  });

  it('a player who dropped in the lobby is told to join again', async () => {
    srv = await createServer(0);
    const { code } = await hostRoom();
    const p = await connect();
    p.send({ t: 'play:join', code, name: 'Ann' });
    const { playerToken } = await p.next('playerWelcome');
    p.ws.terminate();
    await new Promise((r) => setTimeout(r, 100));
    const p2 = await connect();
    p2.send({ t: 'play:resume', code, playerToken });
    expect((await p2.next('refused')).reason).toBe('You left the lobby — join again');
  });

  it('host can resume and newRoom is refused outside winner', async () => {
    srv = await createServer(0);
    const { host, code, hostToken } = await hostRoom();
    host.send({ t: 'host:newRoom' });
    expect((await host.next('refused')).reason).toBe('Not now');
    const h2 = await connect();
    h2.send({ t: 'host:resume', code, hostToken });
    const v = await h2.next('host');
    expect(v.code).toBe(code);
  });

  it('serves static routes', async () => {
    srv = await createServer(0);
    const play = await fetch(base() + '/play');
    expect(play.status).toBe(200);
    expect(play.headers.get('content-type')).toContain('text/html');
    expect((await fetch(base() + '/')).status).toBe(200);
    expect((await fetch(base() + '/nope')).status).toBe(404);
    expect((await fetch(base() + '/assets/..%2f..%2fpackage.json')).status).toBe(404);
    expect((await fetch(base() + '/assets/%2e%2e/%2e%2e/package.json')).status).toBe(404);
    expect((await fetch(base() + '/assets/..%2f..%2fsrc%2fserver%2fmain.js')).status).toBe(404);
  });

  it('a socket can start over after its room closes', async () => {
    const registry = new RoomRegistry();
    srv = await createServer(0, registry);
    const { host, code } = await hostRoom();
    registry.get(code)!.close();
    await host.next('closed');
    host.send({ t: 'host:create' });
    expect((await host.next('hostWelcome')).code).not.toBe(code);
  });

  it('host:newRoom from winner closes the old room and phones can rejoin', async () => {
    const registry = new RoomRegistry();
    srv = await createServer(0, registry);
    const { host, code } = await hostRoom();
    const p = await connect();
    p.send({ t: 'play:join', code, name: 'Ann' });
    await p.next('playerWelcome');
    registry.get(code)!._phase = 'winner';
    host.send({ t: 'host:newRoom' });
    const w = await host.next('hostWelcome');
    expect(w.code).not.toBe(code);
    expect(host.msgs.some((m) => m.t === 'closed')).toBe(false);
    await p.next('closed');
    p.send({ t: 'play:join', code: w.code, name: 'Ann' });
    expect((await p.next('playerWelcome')).code).toBe(w.code);
  });
});

describe('heartbeat', () => {
  it('terminates a socket that never pongs', async () => {
    srv = await createServer(0, undefined, { heartbeatMs: 50 });
    const ws = new WebSocket(base().replace('http', 'ws') + '/ws', { autoPong: false });
    socks.push(ws);
    await new Promise<void>((res, rej) => {
      ws.once('open', () => res());
      ws.once('error', rej);
    });
    await new Promise<void>((res, rej) => {
      ws.once('close', () => res());
      setTimeout(() => rej(new Error('not terminated')), 2000);
    });
  });
});
