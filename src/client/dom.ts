import type { ServerMsg } from '../shared/protocol.js';

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export interface Connection {
  /** Returns false when the socket is not open and the message was dropped. */
  send(msg: unknown): boolean;
}

/** Opens /ws and reconnects 1 s after every close. */
export function connectSocket(handlers: {
  onOpen: () => void;
  onMessage: (msg: ServerMsg) => void;
  onClose: () => void;
}): Connection {
  let ws: WebSocket | null = null;
  const open = (): void => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const sock = new WebSocket(`${proto}://${location.host}/ws`);
    ws = sock;
    sock.addEventListener('open', handlers.onOpen);
    sock.addEventListener('message', (ev) => {
      let msg: ServerMsg;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMsg;
      } catch {
        return;
      }
      handlers.onMessage(msg);
    });
    sock.addEventListener('close', () => {
      if (ws !== sock) return;
      handlers.onClose();
      setTimeout(open, 1000);
    });
  };
  open();
  return {
    send(msg) {
      if (!ws || ws.readyState !== WebSocket.OPEN) return false;
      ws.send(JSON.stringify(msg));
      return true;
    },
  };
}
