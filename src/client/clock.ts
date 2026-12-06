/** Estimates server time from the serverNow carried by each view. */
export class ServerClock {
  private offset = 0;

  sync(serverNow: number): void {
    this.offset = serverNow - Date.now();
  }

  now(): number {
    return Date.now() + this.offset;
  }
}
