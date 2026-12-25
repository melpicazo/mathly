import type { ClientMsg, PlayerView, ServerMsg } from '../shared/protocol.js';
import { ServerClock } from './clock.js';
import { connectSocket, el, type Connection } from './dom.js';
import { renderFooter } from './footer.js';
import { formatEquation } from './results.js';
import { INITIAL_PAD, padAppend, padBackspace, padOnSubmit, padOnView, padOnWelcome, padValue, type PadState } from './pad.js';

const STORAGE_KEY = 'mathly.player';

const clock = new ServerClock();
const root = document.getElementById('root') as HTMLElement;
const banner = document.getElementById('banner') as HTMLElement;
renderFooter();

let conn: Connection | null = null;
let connected = false;
let resuming = false;
let view: PlayerView | null = null;
let intervalId = 0;
let prefillCode = ''; // code of a refused resume, offered back in the join form

// Pad state, kept across re-renders within one round's answer phase.
let pad: PadState = INITIAL_PAD;
let epoch = 0; // increments on every socket open

interface Creds {
  code: string;
  playerToken: string;
}

function loadCreds(): Creds | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Partial<Creds>;
    return typeof c.code === 'string' && typeof c.playerToken === 'string'
      ? { code: c.code, playerToken: c.playerToken }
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

function send(msg: ClientMsg): boolean {
  return conn?.send(msg) ?? false;
}

function connect(): void {
  conn = connectSocket({
    onOpen() {
      connected = true;
      epoch++;
      const creds = loadCreds();
      if (creds) {
        resuming = true;
        send({ t: 'play:resume', code: creds.code, playerToken: creds.playerToken });
        if (!view) render();
      } else {
        resuming = false;
        if (!view) render();
      }
      updateBanner();
    },
    onMessage,
    onClose() {
      connected = false;
      updateBanner();
    },
  });
}

function onMessage(msg: ServerMsg): void {
  switch (msg.t) {
    case 'playerWelcome':
      resuming = false;
      pad = padOnWelcome(pad, msg.code);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ code: msg.code, playerToken: msg.playerToken }));
      } catch {
        /* ignore */
      }
      return;
    case 'player':
      resuming = false;
      clock.sync(msg.serverNow);
      view = msg;
      render();
      return;
    case 'refused':
      if (resuming) {
        resuming = false;
        prefillCode = loadCreds()?.code ?? '';
        clearCreds();
        pad = INITIAL_PAD;
        view = null;
        render();
      }
      showJoinError(msg.reason);
      prefillCode = '';
      return;
    case 'closed':
      resuming = false;
      clearCreds();
      pad = INITIAL_PAD;
      view = null;
      render();
      return;
    default:
      return;
  }
}

function updateBanner(): void {
  let text = '';
  if (!connected) text = 'Reconnecting…';
  else if (view && !view.hostConnected) text = 'TV disconnected';
  else if (view?.paused) text = 'Paused';
  banner.textContent = text;
  banner.hidden = text === '';
}

function stopTimers(): void {
  clearInterval(intervalId);
  intervalId = 0;
}

function section(...children: Node[]): HTMLElement {
  const s = el('section', 'screen');
  s.append(...children);
  return s;
}

function render(): void {
  stopTimers();
  updateBanner();
  if (!view) {
    document.body.dataset.phase = connected && !resuming ? 'join' : 'connecting';
    if (!connected || resuming) {
      root.replaceChildren(el('p', 'status', 'Connecting…'));
    } else if (!root.querySelector('form.join')) {
      renderJoin();
    }
    return;
  }
  document.body.dataset.phase = view.phase;
  document.body.dataset.paused = String(view.paused);
  switch (view.phase) {
    case 'lobby':
      return renderLobby(view);
    case 'countdown':
      return renderWatch(view, 'Get ready');
    case 'scroll':
      return renderWatch(view, 'Watch the TV');
    case 'answer':
      return renderAnswer(view);
    case 'results':
      return renderResults(view);
    case 'winner':
      return renderWinner(view);
    default:
      root.replaceChildren(section(el('p', 'status', 'Room closed')));
  }
}

function renderJoin(): void {
  const form = el('form', 'join');
  const codeLabel = el('label', 'label', 'Room code');
  const code = el('input', 'field code-field');
  code.type = 'text';
  code.name = 'code';
  code.maxLength = 4;
  code.autocomplete = 'off';
  code.autocapitalize = 'characters';
  code.spellcheck = false;
  code.required = true;
  code.addEventListener('input', () => {
    code.value = code.value.toUpperCase();
  });
  code.value = prefillCode;
  codeLabel.append(code);
  const nameLabel = el('label', 'label', 'Your name');
  const name = el('input', 'field');
  name.type = 'text';
  name.name = 'name';
  name.maxLength = 12;
  name.autocomplete = 'off';
  name.required = true;
  nameLabel.append(name);
  const submit = el('button', 'action', 'Join');
  submit.type = 'submit';
  const error = el('p', 'join-error');
  error.id = 'join-error';
  error.setAttribute('role', 'alert');
  error.hidden = true;
  form.append(codeLabel, nameLabel, submit, error);
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    error.hidden = true;
    send({ t: 'play:join', code: code.value.trim().toUpperCase(), name: name.value.trim() });
  });
  root.replaceChildren(section(el('p', 'headline', 'Join a game'), form));
}

function showJoinError(reason: string): void {
  const error = document.getElementById('join-error');
  if (!error) return;
  error.textContent = reason;
  error.hidden = false;
}

function scoreLine(v: PlayerView): HTMLElement {
  return el('p', 'score', `Score ${v.score}`);
}

function outScreen(v: PlayerView): void {
  root.replaceChildren(
    section(el('p', 'headline out', "You're out"), scoreLine(v), el('p', 'status', 'Watch the TV')),
  );
}

function renderLobby(v: PlayerView): void {
  root.replaceChildren(
    section(
      el('p', 'label', `Room ${v.code}`),
      el('p', 'headline', `Hi, ${v.name}`),
      el('p', 'status', 'Waiting for the host to start…'),
    ),
  );
}

function renderWatch(v: PlayerView, headline: string): void {
  if (v.out) return outScreen(v);
  root.replaceChildren(
    section(el('p', 'label', `Round ${v.round}`), el('p', 'headline', headline), scoreLine(v)),
  );
}

function renderAnswer(v: PlayerView): void {
  pad = padOnView(pad, v, epoch);
  if (v.out) return outScreen(v);
  const deadline = v.deadline ?? 0;
  const count = el('p', 'countdown');
  const tick = (): void => {
    const secs = Math.max(0, Math.ceil((deadline - clock.now()) / 1000));
    count.textContent = String(secs);
    if (secs === 0) {
      const area = root.querySelector('.pad-area');
      if (area) area.replaceWith(el('p', 'status pad-area', "Time's up"));
    }
  };
  if (pad.lockedIn) {
    root.replaceChildren(
      section(el('p', 'label', `Round ${v.round}`), el('p', 'headline', 'Locked in'), count, scoreLine(v)),
    );
  } else {
    const display = el('p', 'digits');
    const area = el('div', 'pad-area');
    const keys = el('div', 'pad');
    const refresh = (): void => {
      display.textContent = pad.digits === '' ? '—' : pad.digits;
      submit.disabled = v.paused || pad.digits === '';
    };
    const key = (label: string, onClick: () => void, cls = 'key'): HTMLButtonElement => {
      const b = el('button', cls, label);
      b.type = 'button';
      b.disabled = v.paused;
      b.addEventListener('click', onClick);
      return b;
    };
    const submit = el('button', 'key submit', 'Submit');
    submit.type = 'button';
    submit.addEventListener('click', () => {
      const value = padValue(pad.digits);
      if (value === null || v.paused) return;
      pad = padOnSubmit(pad, send({ t: 'play:guess', value }), epoch);
      render();
    });
    for (const d of ['1', '2', '3', '4', '5', '6', '7', '8', '9']) {
      keys.append(key(d, () => { pad = { ...pad, digits: padAppend(pad.digits, d) }; refresh(); }));
    }
    keys.append(
      key('⌫', () => { pad = { ...pad, digits: padBackspace(pad.digits) }; refresh(); }, 'key back'),
      key('0', () => { pad = { ...pad, digits: padAppend(pad.digits, '0') }; refresh(); }),
      submit,
    );
    area.append(keys);
    refresh();
    root.replaceChildren(
      section(el('p', 'label', `Round ${v.round}`), count, display, area),
    );
  }
  tick();
  if (!v.paused) intervalId = window.setInterval(tick, 250);
}

function equationLine(v: PlayerView, answer: number): HTMLElement[] {
  return v.equation ? [el('p', 'equation', formatEquation(v.equation, answer))] : [];
}

function renderResults(v: PlayerView): void {
  const r = v.result;
  if (!r) {
    // Knocked out in an earlier round: no row this round, but still show what was asked.
    root.replaceChildren(
      section(
        el('p', 'label', `Round ${v.round}`),
        ...(v.out ? [el('p', 'headline out', "You're out"), scoreLine(v)] : []),
        ...(v.equation ? [el('p', 'equation', v.equation.join(' '))] : []),
        el('p', 'status', 'Look at the TV'),
      ),
    );
    return;
  }
  const rows = el('dl', 'facts');
  const fact = (k: string, val: string): void => {
    rows.append(el('dt', undefined, k), el('dd', undefined, val));
  };
  fact('Your guess', r.guess === null ? 'No answer' : String(r.guess));
  fact('Answer', String(r.answer));
  if (r.damage !== null) fact('Damage', String(r.damage));
  fact('Score', String(r.score));
  root.replaceChildren(
    section(
      el('p', 'label', `Round ${v.round}`),
      el('p', r.out ? 'headline out' : 'headline', r.out ? "You're out" : 'Still in'),
      ...equationLine(v, r.answer),
      rows,
    ),
  );
}

function renderWinner(v: PlayerView): void {
  const names = el('ul', 'winner-list');
  for (const n of v.winners ?? []) names.append(el('li', 'winner', n));
  const label = (v.winners?.length ?? 0) > 1 ? 'Winners' : 'Winner';
  root.replaceChildren(section(el('p', 'label', label), names, scoreLine(v)));
}

render();
connect();
