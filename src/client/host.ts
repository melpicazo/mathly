import type { ClientMsg, HostView, ServerMsg } from '../shared/protocol.js';
import { VIEWPORT_SLOTS } from '../game/difficulty.js';
import { ServerClock } from './clock.js';
import { formatResultRow } from './results.js';
import { tokenSlot } from './scroll.js';

const STORAGE_KEY = 'mathly.host';

const clock = new ServerClock();
const root = document.getElementById('root') as HTMLElement;
const banner = document.getElementById('banner') as HTMLElement;
const notice = document.getElementById('notice') as HTMLElement;

let ws: WebSocket | null = null;
let connected = false;
let resuming = false;
let view: HostView | null = null;
let rafId = 0;
let intervalId = 0;
let noticeTimer = 0;

interface Creds {
  code: string;
  hostToken: string;
}

function loadCreds(): Creds | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Partial<Creds>;
    return typeof c.code === 'string' && typeof c.hostToken === 'string'
      ? { code: c.code, hostToken: c.hostToken }
      : null;
  } catch {
    return null;
  }
}

function clearCreds(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

function send(msg: ClientMsg): void {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function createRoom(): void {
  resuming = false;
  view = null;
  send({ t: 'host:create' });
}

function connect(): void {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const sock = new WebSocket(`${proto}://${location.host}/ws`);
  ws = sock;
  sock.addEventListener('open', () => {
    connected = true;
    updateBanner();
    const creds = loadCreds();
    if (creds) {
      resuming = true;
      send({ t: 'host:resume', code: creds.code, hostToken: creds.hostToken });
    } else {
      createRoom();
    }
  });
  sock.addEventListener('message', (ev) => {
    let msg: ServerMsg;
    try {
      msg = JSON.parse(String(ev.data)) as ServerMsg;
    } catch {
      return;
    }
    onMessage(msg);
  });
  sock.addEventListener('close', () => {
    if (ws !== sock) return;
    connected = false;
    updateBanner();
    setTimeout(connect, 1000);
  });
}

function onMessage(msg: ServerMsg): void {
  switch (msg.t) {
    case 'hostWelcome':
      resuming = false;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ code: msg.code, hostToken: msg.hostToken }));
      } catch {
        /* ignore */
      }
      return;
    case 'host':
      clock.sync(msg.serverNow);
      view = msg;
      render();
      return;
    case 'refused':
      if (resuming) {
        clearCreds();
        createRoom();
      } else {
        showNotice(msg.reason);
      }
      return;
    case 'closed':
      clearCreds();
      createRoom();
      return;
    default:
      return;
  }
}

function showNotice(text: string): void {
  notice.textContent = text;
  notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => {
    notice.hidden = true;
  }, 4000);
}

function updateBanner(): void {
  let text = '';
  if (!connected) text = 'Reconnecting…';
  else if (view?.paused) text = 'Paused';
  banner.textContent = text;
  banner.hidden = text === '';
}

function stopTimers(): void {
  cancelAnimationFrame(rafId);
  rafId = 0;
  clearInterval(intervalId);
  intervalId = 0;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function button(label: string, onClick: () => void, disabled = false): HTMLButtonElement {
  const b = el('button', 'action', label);
  b.type = 'button';
  b.disabled = disabled;
  b.addEventListener('click', onClick);
  return b;
}

function render(): void {
  stopTimers();
  updateBanner();
  if (!view) {
    document.body.dataset.phase = 'connecting';
    root.replaceChildren(el('p', 'status', 'Connecting…'));
    return;
  }
  document.body.dataset.phase = view.phase;
  document.body.dataset.paused = String(view.paused);
  switch (view.phase) {
    case 'lobby':
      return renderLobby(view);
    case 'scroll':
      return renderScroll(view);
    case 'answer':
      return renderAnswer(view);
    case 'results':
      return renderResults(view);
    case 'winner':
      return renderWinner(view);
    default:
      root.replaceChildren(el('p', 'status', 'Room closed'));
  }
}

function section(...children: Node[]): HTMLElement {
  const s = el('section', 'screen');
  s.append(...children);
  return s;
}

function renderLobby(v: HostView): void {
  const names = el('ul', 'player-list');
  for (const p of v.players) {
    const li = el('li', 'player', p.name);
    if (!p.connected) li.classList.add('offline');
    names.append(li);
  }
  root.replaceChildren(
    section(
      el('p', 'label', 'Join at'),
      el('p', 'join-url', `${location.origin}/play`),
      el('p', 'label', 'Room code'),
      el('p', 'room-code', v.code),
      el('p', 'label', `Players (${v.players.length})`),
      names,
      button('Start', () => send({ t: 'host:start' }), v.players.length < 2),
    ),
  );
}

function renderScroll(v: HostView): void {
  const sc = v.scroll;
  if (!sc) return;
  const viewport = el('div', 'viewport');
  const tokens: HTMLElement[] = sc.tokens.map((tok) => {
    const t = el('span', 'token', tok);
    t.style.width = `${100 / VIEWPORT_SLOTS}%`;
    viewport.append(t);
    return t;
  });
  root.replaceChildren(
    section(
      el('p', 'round', `Round ${v.round}`),
      el('p', 'alive', `${v.alive} alive`),
      viewport,
    ),
  );
  const place = (): void => {
    const elapsed = v.paused ? sc.elapsedMs : clock.now() - sc.startedAt;
    tokens.forEach((t, i) => {
      const slot = tokenSlot(i, elapsed, sc.secondsPerSlot);
      t.style.left = `${(slot / VIEWPORT_SLOTS) * 100}%`;
      t.style.visibility = slot > -1 && slot < VIEWPORT_SLOTS ? 'visible' : 'hidden';
    });
  };
  place();
  if (v.paused) return;
  const frame = (): void => {
    place();
    rafId = requestAnimationFrame(frame);
  };
  rafId = requestAnimationFrame(frame);
}

function renderAnswer(v: HostView): void {
  const a = v.answer;
  if (!a) return;
  const count = el('p', 'countdown');
  root.replaceChildren(
    section(
      el('p', 'round', `Round ${v.round}`),
      el('p', 'label', 'Guess now!'),
      count,
      el('p', 'locked', `${a.lockedCount} of ${v.alive} locked in`),
    ),
  );
  const tick = (): void => {
    const secs = Math.max(0, Math.ceil((a.deadline - clock.now()) / 1000));
    count.textContent = String(secs);
  };
  tick();
  if (!v.paused) intervalId = window.setInterval(tick, 250);
}

function renderResults(v: HostView): void {
  const r = v.results;
  if (!r) return;
  const table = el('table', 'results');
  const head = el('tr');
  for (const h of ['Player', 'Guess', 'Damage', 'Score', '']) head.append(el('th', undefined, h));
  table.append(head);
  const rows = [...r.rows].sort((a, b) => b.score - a.score);
  for (const row of rows) {
    const f = formatResultRow(row);
    const tr = el('tr', f.eliminated ? 'result-row is-eliminated' : 'result-row');
    tr.append(
      el('td', 'name', f.name),
      el('td', 'guess', f.guess),
      el('td', 'damage', f.damage),
      el('td', 'score', f.score),
      el('td', 'status', f.eliminated ? 'Eliminated' : ''),
    );
    table.append(tr);
  }
  root.replaceChildren(
    section(
      el('p', 'label', `Round ${v.round} answer`),
      el('p', 'answer', String(r.answer)),
      table,
      button('Next round', () => send({ t: 'host:advance' })),
    ),
  );
}

function renderWinner(v: HostView): void {
  const names = el('ul', 'winner-list');
  for (const n of v.winners ?? []) names.append(el('li', 'winner', n));
  const label = (v.winners?.length ?? 0) > 1 ? 'Winners' : 'Winner';
  root.replaceChildren(
    section(el('p', 'label', label), names, button('New room', () => send({ t: 'host:newRoom' }))),
  );
}

render();
connect();
