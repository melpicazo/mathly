import { networkInterfaces } from 'node:os';
import { createServer } from './server.js';

const parsed = Number.parseInt(process.env.PORT ?? '', 10);
const port = Number.isInteger(parsed) && parsed >= 0 && parsed < 65536 ? parsed : 3000;

const { url } = await createServer(port);
console.log(`Mathly running at ${url}`);
const actual = new URL(url).port;
for (const addrs of Object.values(networkInterfaces())) {
  for (const a of addrs ?? []) {
    if (a.family === 'IPv4' && !a.internal) {
      console.log(`Open this on the TV: http://${a.address}:${actual}`);
    }
  }
}
