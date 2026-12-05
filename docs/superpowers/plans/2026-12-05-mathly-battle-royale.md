# Mathly Battle Royale Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the Mathly party game: a TV host page and phone player pages, refereed by one in-memory Node server.

**Architecture:** Pure game logic (`src/game/`: difficulty, equation builder, scoring) has no I/O and takes an injected random function. A `Room` class (`src/server/room.ts`) is the per-room state machine: it owns phases, timers and guesses, and pushes a full role-specific *view* to each connection on every change, so the "phones never see the equation" rule lives in one view builder. A thin WebSocket server (`src/server/server.ts`) authenticates sockets by token, routes messages to rooms, and serves two static pages whose TypeScript clients render views.

**Tech Stack:** Node 22, TypeScript 5 (ESM, strict), `ws` 8, `tsx` (run server), `esbuild` (bundle clients), `vitest` (tests, fake timers).

**Spec:** `docs/superpowers/specs/2026-12-05-mathly-battle-royale-design.md`

## Global Constraints

- One Node process, TypeScript, rooms in memory only. No database.
- Starting score `100`. Max players `30`. Min players to start `2`.
- Answer window `20_000` ms of unpaused time. Host grace `120_000` ms. Empty-lobby expiry `30 × 60_000` ms. Winner-screen expiry `10 × 60_000` ms.
- Viewport `7` slots. Speed: `1.2` s/slot on round 1, × `0.85` per round, floor `0.4`. Scroll duration `(tokenCount + 7) × secondsPerSlot`.
- Target numbers `min(3 + r, 12)`. Weights: `+`/`−` = 5; `×`/`÷` = `min(r − 1, 5)`. First number uniform in 0–20. 20 build attempts.
- Every prefix is an integer 0–100. Operators render as `+ − × ÷` (U+2212, U+00D7, U+00F7).
- Room code: 4 chars from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`. Names trimmed, 1–12 chars, unique case-insensitively.
- Guesses: integers 0–9999. Tokens live in `localStorage`, never in URLs or on the TV.
- Player views during scroll and answer never contain tokens or the answer.
- Production randomness unseeded (`Math.random`); tests inject a seeded function.

## Review Focus

1. **Non-integer or non-number guess** (`12.5`, `"42"`, `NaN`, `null`): discarded like an out-of-range packet; it does not use up the player's one guess. Test in Task 4.
2. **Malformed socket message** (non-JSON, unknown `t`, missing fields): ignored; the socket and room stay up. Test in Task 6.
3. **Room code typed in lowercase or with spaces** (`" ab2c "`): normalised to upper case and trimmed before lookup, so it joins. Test in Task 6.
4. **Host double-taps Advance**: the second message arrives during scroll and is refused; only one round starts. Test in Task 4.
5. **Name containing markup** (`<b>x</b>`): accepted as plain text and rendered with `textContent` on both pages, never `innerHTML`. Test in Task 3 (stored verbatim); clients in Tasks 7–8 use `textContent` only.

---

## File Structure

```
package.json, tsconfig.json, vitest.config.ts
src/game/rand.ts          Rand type, mulberry32 (tests + determinism)
src/game/difficulty.ts    constants and per-round difficulty formulas
src/game/equation.ts      Equation type, buildEquation, tokens
src/game/scoring.ts       resolveRound, pickWinners
src/shared/protocol.ts    client↔server message and view types (used by server and clients)
src/server/room.ts        Room state machine + view builders
src/server/registry.ts    RoomRegistry: codes, tokens, lookup
src/server/server.ts      http static + ws routing; createServer(port)
src/server/main.ts        entry: createServer(Number(process.env.PORT ?? 3000))
src/client/clock.ts       server-clock offset helper
src/client/host.ts        TV page logic
src/client/play.ts        phone page logic
public/host.html, public/play.html, public/style.css
public/assets/            esbuild output (gitignored)
tests/…                   mirrors src/
```

---

### Task 1: Project scaffold, difficulty, equation builder

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`, `src/game/rand.ts`, `src/game/difficulty.ts`, `src/game/equation.ts`
- Test: `tests/game/difficulty.test.ts`, `tests/game/equation.test.ts`

**Interfaces:**
- Produces:
  - `type Rand = () => number` (in `[0,1)`); `mulberry32(seed: number): Rand`
  - `START_SCORE=100, MAX_PLAYERS=30, MIN_PLAYERS=2, VIEWPORT_SLOTS=7, ANSWER_WINDOW_MS=20_000, HOST_GRACE_MS=120_000, LOBBY_IDLE_MS=1_800_000, WINNER_IDLE_MS=600_000`
  - `targetNumbers(round: number): number`, `secondsPerSlot(round: number): number`, `opWeights(round: number): Record<Op, number>`, `scrollDurationMs(tokenCount: number, sps: number): number`
  - `type Op = '+' | '−' | '×' | '÷'`; `interface Equation { numbers: number[]; ops: Op[]; answer: number }`
  - `buildEquation(round: number, rand: Rand): Equation`; `equationTokens(eq: Equation): string[]` (`[n0, op0, n1, …]` as strings); `prefixes(eq: Equation): number[]`

- [ ] **Step 0: Prerequisite.** Node is not installed on this machine. Ask the user to install Node 22 (e.g. `brew install node@22`), then confirm `node --version` prints `v22.x`.
- [ ] **Step 1: Scaffold.** `npm init -y`; set `"type": "module"`; install dev deps `typescript tsx vitest esbuild @types/node @types/ws` and dep `ws`. Scripts: `"test": "vitest run"`, `"build:client": "esbuild src/client/host.ts src/client/play.ts --bundle --format=esm --outdir=public/assets"`, `"start": "npm run build:client && tsx src/server/main.ts"`, `"typecheck": "tsc --noEmit"`. `tsconfig`: `strict`, `module`/`moduleResolution` `NodeNext`, `target ES2022`, `lib ["ES2022","DOM"]`. `.gitignore`: `node_modules`, `public/assets`.
- [ ] **Step 2: Write failing difficulty tests** (`tests/game/difficulty.test.ts`):

```ts
expect([1,2,9,10,50].map(targetNumbers)).toEqual([4,5,12,12,12]);
expect(secondsPerSlot(1)).toBeCloseTo(1.2);
expect(secondsPerSlot(2)).toBeCloseTo(1.02);
expect(secondsPerSlot(30)).toBe(0.4);
expect(opWeights(1)).toEqual({'+':5,'−':5,'×':0,'÷':0});
expect(opWeights(3)).toEqual({'+':5,'−':5,'×':2,'÷':2});
expect(opWeights(9)['×']).toBe(5);
expect(scrollDurationMs(7, 1.2)).toBeCloseTo(16_800);
```

- [ ] **Step 3: Write failing equation tests** (`tests/game/equation.test.ts`). Loop seeds 1..500 and rounds 1..15 with `mulberry32(seed)`:
  - `test('every prefix is an integer 0–100')` — `prefixes(eq).every(p => Number.isInteger(p) && p >= 0 && p <= 100)` and `prefixes(eq).at(-1) === eq.answer`.
  - `test('division is exact with divisor ≥ 2')` — for each `÷` at index i, `prefixes[i] % numbers[i+1] === 0` and `numbers[i+1] >= 2`.
  - `test('× factor ≥ 2 and 0 is never followed by × or ÷')`.
  - `test('round 1 uses only + and −')`.
  - `test('length hits the target')` — `numbers.length === targetNumbers(round)` and `ops.length === numbers.length - 1`. (`+` is legal below 100 and `−` above 0, so an attempt can never stall; the 20-attempt / earliest-longest fallback stays in code as the spec's guard but is unreachable.)
  - `test('first number is 0–20')`.
  - `test('same seed gives same equation')` — `buildEquation(5, mulberry32(42))` deep-equals a second call with a fresh `mulberry32(42)`.
  - `test('rand always 0 still builds')` — `buildEquation(1, () => 0)` equals `{ numbers: [0,1,1,1], ops: ['+','+','+'], answer: 3 }`.
- [ ] **Step 4: Run** `npm test` — Expected: FAIL (modules missing).
- [ ] **Step 5: Implement** `rand.ts`, `difficulty.ts`, `equation.ts`. Builder per spec "Difficulty": per attempt, start with `floor(rand()*21)`; while `numbers.length < target`, take ops with weight > 0, weighted-pick one, compute its legal operand list (spec's four rules); if empty remove it and repick; if no ops remain end the attempt; else pick operand uniformly. Up to 20 attempts; return the first that hits target, else the earliest with max length. Weighted pick: `r = rand() * sum(weights)`, walk cumulatively over ops in the order `+ − × ÷`; operand lists are ascending, picked at `floor(rand() * list.length)`.
- [ ] **Step 6: Run** `npm test && npm run typecheck` — Expected: all PASS, no type errors.
- [ ] **Step 7: Commit** `feat: equation builder and difficulty curve`.

---

### Task 2: Scoring and winners

**Files:**
- Create: `src/game/scoring.ts`
- Test: `tests/game/scoring.test.ts`

**Interfaces:**
- Produces:
  - `interface Entrant { id: string; score: number }`
  - `interface ResultRow { id: string; guess: number | null; damage: number | null; score: number; eliminated: boolean }`
  - `resolveRound(entrants: Entrant[], answer: number, guesses: ReadonlyMap<string, number>): ResultRow[]` — preserves entrant order; blank → `damage: null, score: 0`.
  - `pickWinners(rows: ResultRow[], answer: number): string[] | null` — `null` when ≥ 2 rows have `score > 0`.

- [ ] **Step 1: Write failing tests**:

```ts
const r = (g: Record<string, number>, scores: Record<string, number>, answer = 50) =>
  resolveRound(Object.entries(scores).map(([id, score]) => ({id, score})), answer, new Map(Object.entries(g)));

test('exact deals 0')            // r({a:50},{a:100}) → [{id:'a',guess:50,damage:0,score:100,eliminated:false}]
test('small miss subtracts')     // r({a:47},{a:100})[0] → damage 3, score 97
test('miss ≥ score sets 0')      // r({a:9999},{a:30})[0] → damage 9949, score 0, eliminated true
test('blank sets 0')             // r({},{a:100})[0] → guess null, damage null, score 0, eliminated true
test('one left wins')            // rows a:90 b:0 → pickWinners === ['a']
test('two left continue')        // a:90 b:5 → null
test('wipe: closest wins')       // a guess 60 score 5, b guess 45 score 2, answer 50 → ['b']
test('wipe: equal misses share') // a 45, b 55 → ['a','b']
test('wipe: blank ranks last')   // a guess 9999, b blank → ['a']
test('wipe: all blank share')    // a, b blank → ['a','b']
test('earlier eliminations excluded') // resolveRound only receives this round's entrants; a player out last round is absent from rows and from winners
```

- [ ] **Step 2: Run** `npx vitest run tests/game/scoring.test.ts` — FAIL.
- [ ] **Step 3: Implement** `resolveRound`, `pickWinners` in `src/game/scoring.ts`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat: round scoring and winner rules`.

---

### Task 3: Protocol types and Room lobby

**Files:**
- Create: `src/shared/protocol.ts`, `src/server/room.ts`
- Test: `tests/server/room.lobby.test.ts`, `tests/server/helpers.ts`

**Interfaces:**
- Produces (`src/shared/protocol.ts`):

```ts
type Phase = 'lobby' | 'scroll' | 'answer' | 'results' | 'winner' | 'closed';
type ClientMsg =
  | { t: 'host:create' } | { t: 'host:resume'; code: string; hostToken: string }
  | { t: 'host:start' } | { t: 'host:advance' } | { t: 'host:newRoom' }
  | { t: 'play:join'; code: string; name: string } | { t: 'play:resume'; code: string; playerToken: string }
  | { t: 'play:guess'; value: unknown };
type ServerMsg =
  | { t: 'hostWelcome'; code: string; hostToken: string }
  | { t: 'playerWelcome'; code: string; playerToken: string }
  | { t: 'refused'; reason: string }
  | { t: 'closed' }
  | HostView | PlayerView;
interface PlayerSummary { name: string; score: number; out: boolean; connected: boolean }
interface HostView { t: 'host'; code: string; phase: Phase; paused: boolean; serverNow: number; round: number;
  players: PlayerSummary[]; alive: number;
  scroll?: { tokens: string[]; secondsPerSlot: number; startedAt: number; elapsedMs: number };
  answer?: { deadline: number; lockedCount: number };
  results?: { answer: number; rows: (ResultRow & { name: string })[] };
  winners?: string[] }            // names
interface PlayerView { t: 'player'; code: string; name: string; phase: Phase; paused: boolean; hostConnected: boolean;
  serverNow: number; round: number; score: number; out: boolean;
  deadline?: number; submitted?: boolean;          // answer phase only
  result?: { guess: number | null; answer: number; damage: number | null; score: number; out: boolean };  // results/winner only
  winners?: string[] }
```

- Produces (`src/server/room.ts`):
  - `type Send = (msg: ServerMsg) => void`
  - `type Result = { ok: true } | { ok: false; reason: string }`
  - `interface RoomOptions { rand?: Rand; build?: (round: number) => Equation; onClose?: () => void }`
  - `class Room { constructor(code: string, hostToken: string, opts?: RoomOptions); readonly code; readonly hostToken; get phase(): Phase;`
    `attachHost(send: Send): void; detachHost(): void;`
    `join(name: string, send: Send): ({ ok: true; playerId: string; playerToken: string }) | { ok: false; reason: string };`
    `resumePlayer(playerToken: string, send: Send): ({ ok: true; playerId: string }) | { ok: false; reason: string };`
    `detachPlayer(playerId: string): void;`
    `start(hostToken: string): Result; advance(hostToken: string): Result; submit(playerId: string, value: unknown): boolean; close(): void }`
  - `hostView(room: Room, now: number): HostView`, `playerView(room: Room, playerId: string, now: number): PlayerView` — exported for tests; `Room` sends them after every state change.
- Refusal copy (exact): `'Unknown room code'`, `'Name must be 1–12 characters'`, `'Name already taken'`, `'Room is full'`, `'Match already started'`, `'Need at least two players'`, `'Only the host can do that'`, `'Not now'`.
- `tests/server/helpers.ts`: `makeRoom(opts?)` returns `{ room, host: ServerMsg[], players: Map<string, ServerMsg[]>, joinN(n): string[] /* playerIds */ }`, plus `last<T>(msgs, t)`; every Room test calls `vi.useFakeTimers({ now: 0 })`.

- [ ] **Step 1: Write failing tests:**
  - `join trims and accepts 1–12 chars` — `'  Ann  '` → ok, view name `'Ann'`; `''`, `'   '`, `'abcdefghijklm'` → `'Name must be 1–12 characters'`.
  - `names unique ignoring case` — `'ann'` after `'Ann'` → `'Name already taken'`.
  - `markup names are stored verbatim` — `'<b>x</b>'` ok; host view players[0].name === `'<b>x</b>'`.
  - `31st player refused` — `'Room is full'`.
  - `start needs host token and two players` — wrong token → `'Only the host can do that'`; 1 player → `'Need at least two players'`; 2 players → ok, phase `'scroll'`.
  - `join after start refused` — `'Match already started'`.
  - `advance refused in lobby` — `'Not now'`.
  - `lobby disconnect frees the seat` — `detachPlayer` in lobby removes player; `resumePlayer(oldToken)` → not ok; same name can join again.
  - `host view lists players` and each join pushes a new host view.
- [ ] **Step 2: Run** `npx vitest run tests/server/room.lobby.test.ts` — FAIL.
- [ ] **Step 3: Implement** protocol types and lobby half of `Room`. Player ids and tokens from `crypto.randomUUID()`. A `broadcast()` private method sends `hostView` to the host (if attached) and `playerView` to every attached player; call it after every mutation.
- [ ] **Step 4: Run** — PASS. **Step 5: Commit** `feat: room lobby and views`.

---

### Task 4: Room rounds — scroll, answer, results, next

**Files:**
- Modify: `src/server/room.ts`
- Test: `tests/server/room.round.test.ts`

**Interfaces:**
- Consumes: Task 1 `buildEquation`, `equationTokens`, `secondsPerSlot`, `scrollDurationMs`, `ANSWER_WINDOW_MS`; Task 2 `resolveRound`, `pickWinners`; Task 3 `Room`, views.
- Produces: phase transitions `scroll → answer` (timer), `answer → results` (deadline timer), `results → scroll | winner` (via `advance`). Default `build` is `round => buildEquation(round, opts.rand ?? Math.random)`.

- [ ] **Step 1: Write failing tests** (inject `build: () => ({ numbers: [10, 5], ops: ['+'], answer: 15 })` → 3 tokens; round 1 sps 1.2 → scroll 12_000 ms):
  - `scroll lasts (tokens+7)×sps` — after `start`, advance 11_999 ms → phase `'scroll'`; +1 ms → `'answer'`.
  - `host scroll view has the script` — `scroll.tokens` equals `['10','+','5']`, `secondsPerSlot` 1.2, `startedAt` 0.
  - `player views never leak` — for every player message received during scroll and answer, `JSON.stringify(msg)` contains neither `"tokens"` nor `"answer"` keys and has no `result`; answer-phase view has `deadline` = 12_000 + 20_000.
  - `answer window is 20 s` — at 31_999 phase `'answer'`, at 32_000 `'results'`.
  - `one guess per player` — `submit(a, 15)` → true; `submit(a, 14)` → false; results row for a has guess 15.
  - `late, scroll-time, and out-of-range guesses are discarded` — submit during scroll → false; `-1`, `10000` → false; after deadline → false.
  - `non-integer guesses are discarded and do not use the turn` (Review Focus 1) — `12.5`, `'15'`, `NaN`, `null` → false; then `15` → true.
  - `results then next round` — a guesses 15, b guesses 0 (damage 15) → both alive; `advance` → phase `'scroll'`, round 2, a fresh equation.
  - `double advance` (Review Focus 4) — second `advance` immediately after the first → `'Not now'`, round stays 2.
  - `eliminated player gets no pad and guesses are refused` — b blank in round 1 → out; in round 2 `submit(b, …)` → false; b's player view has `out: true` and no `deadline`.
  - `single survivor wins` — players `A`, `B`; A guesses 15, B blank → results rows show B `eliminated: true`; `advance` → phase `'winner'`, `winners: ['A']`.
  - `host resume restores lobby/results/winner` — detach and re-attach in each; the new host view has the same `phase` and data.
  - `wipe winner` — both blank → `advance` → `'winner'`, winners both names.
- [ ] **Step 2: Run** — FAIL. 
- [ ] **Step 3: Implement.** Keep `scrollStartedAt`, `elapsedBeforePause`, `deadline`, `remainingAtPause`, `guesses: Map`, `entrants` (alive ids at round start). One active `setTimeout` handle per room, cleared on every transition. `advance` from results computes `pickWinners(lastRows, answer)`: `null` → next round; otherwise winner phase.
- [ ] **Step 4: Run** — PASS. **Step 5: Commit** `feat: round lifecycle and guessing`.

---

### Task 5: Room disconnects, pause, reconnect, expiry

**Files:**
- Modify: `src/server/room.ts`
- Test: `tests/server/room.connect.test.ts`

**Interfaces:**
- Consumes: Tasks 3–4.
- Produces: `paused` in views is `true` exactly while the host is detached during scroll or answer; `close()` sends `{t:'closed'}` to every attached connection, sets phase `'closed'`, clears timers, calls `opts.onClose`.

- [ ] **Step 1: Write failing tests** (same injected 3-token equation):
  - `host drop pauses scroll and resume seeks` — detach at 5_000; advance 60_000 → still `'scroll'`, `paused` true; re-attach → host view `scroll.elapsedMs` 5_000, `startedAt` = now − 5_000; answer opens 7_000 ms later.
  - `host drop pauses answer and restores remaining` — detach at 20_000 (8_000 used); advance 30_000; re-attach → `deadline` = now + 12_000.
  - `guess while paused discarded`, and phones see `hostConnected: false`.
  - `submitted players stay locked after resume` — view `submitted: true`.
  - `two minutes without host closes the room` — detach in any phase (test lobby, answer, winner); advance 119_999 → open; +1 → every player got `{t:'closed'}`, `onClose` called. Re-attach before 120_000 cancels.
  - `player resume keeps seat and remaining time` — detach player at 15_000, `resumePlayer(token)` at 20_000 → view `deadline` 32_000, `submit` → true.
  - `disconnected player who never returns is blank` — score 0 in results.
  - `empty lobby expires after 30 min` — no players for 1_800_000 ms → closed; a join at 1_000_000 cancels; last player leaving re-arms it.
  - `winner screen expires after 10 min` with host connected.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** with a separate `hostGraceTimer` and `idleTimer` from the phase timer. **Step 4: Run** — PASS. **Step 5: Commit** `feat: host pause, reconnect and room expiry`.

---

### Task 6: Registry and WebSocket server

**Files:**
- Create: `src/server/registry.ts`, `src/server/server.ts`, `src/server/main.ts`
- Test: `tests/server/registry.test.ts`, `tests/server/server.test.ts`

**Interfaces:**
- Consumes: `Room`, `ClientMsg`, `ServerMsg`.
- Produces:
  - `class RoomRegistry { constructor(rand?: Rand); create(): Room; get(code: string): Room | undefined }` — `get` normalises with `.trim().toUpperCase()`; rooms remove themselves via `onClose`.
  - `createServer(port: number): Promise<{ url: string; close(): Promise<void> }>` — serves `GET /` → `public/host.html`, `GET /play` → `public/play.html`, `/assets/*` and `/style.css` from `public/`; WebSocket at path `/ws`.
- Socket session: unauthenticated until a `host:*` or `play:*` create/resume/join succeeds. `host:start`/`host:advance` call `room.start(session.hostToken)`; failures reply `{t:'refused', reason}`. `host:resume` with a bad code/token replies `{t:'refused', reason:'Unknown room code'}` (client then sends `host:create`). `host:newRoom` is accepted only in `'winner'`: close the old room, create a new one, reply `hostWelcome`. Socket `close` → `detachHost` / `detachPlayer`.

- [ ] **Step 1: Write failing tests:**
  - registry: `codes use the alphabet and are unique` — with a `rand` that returns 0 then 0.5, second create draws again on collision; codes match `/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/`.
  - registry: `get(' ab2c ')` finds room `AB2C` (Review Focus 3).
  - server (real port 0, `ws` client): host creates → `hostWelcome`; two players join → `playerWelcome`; host starts → each player's next view has phase `'scroll'` and no `tokens`.
  - server: `malformed messages are ignored` (Review Focus 2) — send `'not json'`, `{t:'nope'}`, `{t:'play:join'}`; then a valid join still succeeds on the same socket.
  - server: `a player socket cannot start` — `{t:'host:start'}` from a player session → `refused`.
  - server: `GET /play` returns 200 HTML.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** with `node:http` + `ws` `WebSocketServer({ server, path: '/ws' })`; parse with try/catch and a shape check per `t`. **Step 4: Run** `npm test && npm run typecheck` — PASS. **Step 5: Commit** `feat: websocket server and room registry`.

---

### Task 7: TV host page

**Files:**
- Create: `public/host.html`, `public/style.css`, `src/client/clock.ts`, `src/client/host.ts`
- Test: `tests/client/clock.test.ts`, `tests/client/scroll.test.ts`

**Interfaces:**
- Produces: `class ServerClock { sync(serverNow: number): void; now(): number }` (offset = `serverNow − Date.now()` at receipt); `tokenSlot(i: number, elapsedMs: number, sps: number): number` = `VIEWPORT_SLOTS + i − elapsedMs / (sps × 1000)` (left edge in slots; visible while in `(-1, 7)`).

- [ ] **Step 1: Failing tests** — `tokenSlot(0, 0, 1.2) === 7`; `tokenSlot(2, 12_000, 1.2) === -1` (last of 3 tokens leaves exactly at scroll end); `ServerClock` with `Date.now` faked to 1_000 and `sync(5_000)` → `now()` 5_000, then +250 ms → 5_250.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** `clock.ts`, then `host.ts`: on load read `localStorage['mathly.host']` (`{code, hostToken}`) → `host:resume`, else `host:create`; on `refused` during resume clear it and `host:create`; reconnect the socket with 1 s backoff. Render by `phase`: lobby (code, `location.origin + '/play'`, names, Start enabled at ≥ 2), scroll (`requestAnimationFrame` placing tokens with `tokenSlot` from `startedAt` + server clock; frozen at `elapsedMs` while `paused`; round number and alive count), answer (countdown from `deadline`, locked count), results (answer + rows table + Advance), winner (names + New room → `host:newRoom`). `closed` → clear storage, `host:create`. All player-supplied text via `textContent`.
- [ ] **Step 4: Run** `npm test && npm run build:client` — PASS, bundle builds. **Step 5: Commit** `feat: TV host page`.

---

### Task 8: Phone page and end-to-end check

**Files:**
- Create: `public/play.html`, `src/client/play.ts`

**Interfaces:**
- Consumes: `ServerClock`, protocol types.

- [ ] **Step 1: Implement** `play.ts`: on load, if `localStorage['mathly.player']` (`{code, playerToken}`) → `play:resume`, on `refused` clear and show join form (code + name inputs). Views: lobby (waiting), scroll ("Watch the TV"), answer with `!submitted && !out` → digit pad 0–9, backspace, Submit (max 4 digits, Submit disabled while empty or `paused`; countdown from `deadline`; pad hidden at deadline), submitted ("Locked in"), results (guess or "No answer", answer, damage unless blank, still in / out), out ("You're out"), winner (names), `hostConnected:false` banner ("TV disconnected"). `closed` → clear storage, show join form. `textContent` only.
- [ ] **Step 2: Build and run** `npm start`; open `http://localhost:3000/` in the browser pane and two `/play` tabs.
- [ ] **Step 3: Verify manually**, each observed: join two names; start; tokens scroll right→left with ≤ 7 visible; phones show "Watch the TV" then a pad; DevTools network frames on a phone contain no tokens/answer before results; a blank player drops to 0; advance continues or shows the winner; reload the TV mid-answer → countdown resumes; reload a phone mid-answer → pad returns; New room creates a new code.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — PASS. **Step 5: Commit** `feat: phone player page`.
