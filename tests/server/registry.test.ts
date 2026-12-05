import { afterEach, describe, expect, it } from 'vitest';
import { RoomRegistry } from '../../src/server/registry.js';

const CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/;
const rooms: { close(): void }[] = [];
afterEach(() => {
  for (const r of rooms.splice(0)) r.close();
});

describe('RoomRegistry', () => {
  it('codes use the alphabet and are unique', () => {
    const seq = [0, 0, 0, 0, 0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5];
    let i = 0;
    const reg = new RoomRegistry(() => seq[i++ % seq.length]!);
    const a = reg.create();
    const b = reg.create();
    rooms.push(a, b);
    expect(a.code).toBe('AAAA');
    expect(a.code).toMatch(CODE_RE);
    expect(b.code).toMatch(CODE_RE);
    expect(b.code).not.toBe(a.code);
  });

  it('get normalises case and whitespace', () => {
    const reg = new RoomRegistry(() => 0.1);
    const room = reg.create();
    rooms.push(room);
    expect(reg.get(` ${room.code.toLowerCase()} `)).toBe(room);
  });

  it('closeAll closes every room', () => {
    const reg = new RoomRegistry();
    const a = reg.create();
    const b = reg.create();
    reg.closeAll();
    expect(a.phase).toBe('closed');
    expect(b.phase).toBe('closed');
    expect(reg.get(a.code)).toBeUndefined();
  });

  it('a closed room is removed', () => {
    const reg = new RoomRegistry();
    const room = reg.create();
    room.close();
    expect(reg.get(room.code)).toBeUndefined();
  });
});
