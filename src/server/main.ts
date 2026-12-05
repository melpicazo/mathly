import { createServer } from './server.js';

const { url } = await createServer(Number(process.env.PORT ?? 3000));
console.log(`Mathly running at ${url}`);
