import { randomUUID } from 'node:crypto';
import type { Rand } from '../game/rand.js';
import { Room } from './room.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export class RoomRegistry {
  private readonly rooms = new Map<string, Room>();
  private readonly rand: Rand;

  constructor(rand: Rand = Math.random) {
    this.rand = rand;
  }

  create(): Room {
    let code: string;
    do {
      code = '';
      for (let i = 0; i < 4; i++) code += ALPHABET[Math.floor(this.rand() * ALPHABET.length)];
    } while (this.rooms.has(code));
    const room = new Room(code, randomUUID(), {
      onClose: () => {
        if (this.rooms.get(code) === room) this.rooms.delete(code);
      },
    });
    this.rooms.set(code, room);
    return room;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code.trim().toUpperCase());
  }

  closeAll(): void {
    for (const room of [...this.rooms.values()]) room.close();
  }
}
