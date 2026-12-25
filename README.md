# Mathly

A party game for a room full of friends. The TV shows a math equation scrolling
by, one token at a time; everyone guesses the answer on their phone. The
furthest-off guesses lose points, and the last player standing wins.

## Requirements

- Node 22 or newer

## Run

```sh
npm install
npm start
```

`npm start` builds the client bundles and runs the server. Everything it needs is
in `dependencies`, so a production install (`npm install --omit=dev`) works too.

The server listens on port 3000; set the `PORT` environment variable to change
it (`PORT=8080 npm start`). On startup it logs the local URL plus every network
address of your computer.

1. Open `http://<your LAN IP>:3000` on the TV (use the "Open this on the TV"
   address from the server log, not `localhost`).
2. Players open `/play` on the same address (for example
   `http://<your LAN IP>:3000/play`) on their phones, which must be on the same
   network, and enter the room code shown on the TV.

## Test

```sh
npm test
npm run typecheck
```
