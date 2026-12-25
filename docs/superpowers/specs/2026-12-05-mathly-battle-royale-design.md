# Mathly battle royale

Mathly is a party game for a shared screen and a room of phones. One person opens the host page on a TV. Everyone else joins with a room code, watches a long arithmetic expression scroll by on the TV, and types the result on their phone. Players start at the same score. Each round, the further a guess is from the true result, the more that score drops. At zero, a player is out. The last player above zero wins.

The server is the referee. It writes every equation, owns the clock, and is the only judge of a guess. Phones do not receive the equation or the answer until the round is over.

## Match

A match is a sequence of rounds. Every player starts at a score of 50. The host starts the match from the lobby once at least two players have joined. The room then locks: no one else can join.

Each round has five phases.

1. **Countdown.** The TV counts down 5, 4, 3, 2, 1 with a beep on each number. The equation has not been sent to any client yet. Phones say to get ready.
2. **Scroll.** The TV scrolls one equation from right to left. Tokens sit in equal slots, so the viewport shows at most seven tokens and at most three operators: `N op N op N op N`. Tokens enter from the right and leave from the left. The TV shows the round number and how many players are still in. It does not show a running total, and it does not show anyone's guess.
3. **Answer.** When the last token has left the viewport, phones open a digit pad for 20 seconds. That window is always 20 seconds of unpaused time, except that it closes at once when every player still in has locked in a guess. The TV shows the countdown and how many answers are locked in. It does not show the guesses, the equation, or the answer.
4. **Results.** The TV shows the correct answer, the round's full equation, and, for every player who entered the round, their guess, the damage, the new score, and whether this round eliminated them. A blank is shown as no answer, with the score set to 0. The host chooses when to leave this screen. Advance is accepted only in this phase. Start is accepted only in the lobby.
5. **Next.** If two or more players still have a score above zero, the next round's countdown starts. If one player is above zero, the winner screen shows that player. If every player who was still in has hit zero, the winner screen shows the closest guess or guesses, using the tie rules below.

An eliminated player stays connected, sees that they are out, and does not receive another pad.

## Sound

Only the TV makes sound, and every sound is synthesised in the browser, so there are no audio files. The countdown beeps once per number, and a longer, higher tone marks the start of the scroll. During the scroll, a tick and a tock alternate, one per slot travelled, so the ticking speeds up each round exactly as the scroll does. It stops when the answer window opens. A victory chime plays once when the winner screen appears. The TV is silent while the round is paused or it is reconnecting.

Browsers block audio until the page has been clicked or a key pressed. Pressing Start does this. If the TV page is reloaded in the middle of a match, it stays silent until the next click or key press.

## Arithmetic

Equations use `+`, `−`, `×`, and `÷`, evaluated strictly left to right. There is no operator precedence. Every number in the equation is a single digit (0 through 9). Every number is an integer, and every prefix of the equation — the first number, and the result after each operation — is an integer from 0 up to the round's running-total cap inclusive. The cap is `min(20 + 10 × (round − 1), 110)`: 20 on round 1, 30 on round 2, and so on until it reaches 110 on round 10. The true answer is therefore always an integer from 0 to 110.

Division appears only when the current total is divisible by the divisor. The divisor is an integer greater than or equal to 2, and the quotient is at most 12, so every division is in the 12×12 times table. Multiplication uses an integer factor greater than or equal to 2, and only when the product is still within the cap and the total being multiplied is at most 12, so every product is in the 12×12 times table. Addition uses an integer of at least 1 and cannot push the total past the cap. Subtraction uses an integer of at least 1 and cannot push the total below 0. When the total is 0, multiplication and division are not offered, because both would leave it at 0.

The phone pad sends a whole number of at most four digits (0 through 9999). It has no minus key. A player may guess above 110. The pad does not send an empty value.

## Scoring and the winner

Damage is the absolute difference between the guess and the true answer. An exact answer deals 0. The new score is the old score minus the damage, and it cannot fall below 0. A player at 0 is eliminated.

If the answer window closes with no guess stored for a player, that player is blank. A blank sets their score to 0. In a wipe, a blank ranks further from the answer than every numeric guess.

If one round drops every player who was still in to 0, the smallest absolute miss wins. Equal misses share the win. Any submitted number beats a blank. If every player who was still in is blank, they share the win. Players eliminated on an earlier round are not part of that comparison.

The winner screen names every winner. From that screen the host can close the room and open a new one.

## Difficulty

Round 1 has four numbers and three operations. Each new round adds one number, up to a maximum of ten numbers. The target length on round `r` (starting at 1) is `min(3 + r, 10)` numbers.

Scroll speed is the time for one token to travel one slot, where a slot is one token wide and the viewport is seven slots. Round 1 takes 1.0 second per slot. Each new round multiplies that time by 0.85, and it never drops below 0.4 seconds per slot. The answer window opens when the elapsed scroll time reaches `(tokenCount + 7) × secondsPerSlot`. Pausing the clock freezes this elapsed time.

Operation mix, among operations that have at least one legal operand:

- Addition and subtraction each have weight 5 on every round.
- Multiplication and division each have weight `min(r - 1, 5)`. On round 1 that weight is 0, so they do not appear. The weight rises by one each round until it matches addition and subtraction.

The first number is chosen uniformly from 0 through 9. Each later operand is chosen uniformly from the legal set, and no operand is above 9:

- Addition: every integer from 1 through `min(9, cap − total)`.
- Subtraction: every integer from 1 through `min(9, total)`. If `total` is 0, subtraction has no legal operand.
- Multiplication: every integer from 2 through `min(9, floor(cap / total))`, and only when `total` is from 1 to 12 and that upper bound is at least 2.
- Division: every divisor `d` of `total` from 2 through 9 with `total / d` at most 12. If `total` is 0 or 1, or it has no such divisor, division has no legal operand.

The builder picks an operation by the weights above, then picks a legal operand. If the chosen operation has no legal operand, it is removed and the builder picks again. If no operation can be applied, that attempt ends.

The builder tries up to 20 times to hit the target length. If every attempt ends early, it keeps the earliest of the longest attempts. It never emits an expression whose prefixes leave 0 to the cap. There is no round cap: a new round starts whenever two or more players are still above 0. Production randomness is not seeded. Tests inject a random function.

## Rooms and the two clients

One Node process, written in TypeScript, serves both pages and holds every room in memory. There is no database. A room exists only on that process; running more than one server process is out of scope.

- The TV opens `/` and receives a room code plus a host token. The code is four characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`. The server draws again if the code is already in use.
- The TV shows the code and the join address, which is the site origin plus `/play`.
- A phone opens `/play`, enters the code and a name, and receives a player token.
- Names are trimmed, from 1 to 12 characters, and unique in the room without regard to case.
- A room holds at most 30 players.
- The host token and the player token are stored in the browser's local storage. They are not put in the URL and they are not shown on the TV.
- The same browser opening `/` again rejoins the live room instead of creating a new one. A new room is created only when no stored host room is live, or when the host explicitly starts a new room from the winner screen.

The phone during the scroll tells the player to watch the TV. When the answer window opens, it shows the pad. The player can change the digits until they submit or the deadline arrives. Submitting removes the pad. When the deadline arrives, the pad is removed if it is still up. While the TV is paused, the pad is disabled. After the round, the phone shows the round's equation (every phone, including players already out), that player's guess or "no answer", the correct answer, the damage, and whether they are still in. A blank has no numeric damage; the score is simply 0.

Only the host token can start the match and advance past results.

## Authority and messages

The server is the only component that knows the equation during the countdown. During the scroll, the host receives a scroll script: the tokens, the seconds per slot, and the server time at which the scroll started (or resumed). The TV animates from that clock. Player messages during the countdown, the scroll and the answer window say that a round is in progress, and during the answer phase they include the deadline. They do not include the tokens or the answer.

The server stores at most one guess per player per round, and only a guess that arrives while the answer window is open and the clock is not paused. Anything else is discarded: a second packet, a packet after the deadline, a packet while paused, a packet from an eliminated player, or a packet outside 0–9999.

Clients render countdowns from the server deadline. The server sends the deadline and its own clock at send time; the client counts down the difference.

An unknown code, a duplicate name, a 31st player, a join after the match has started, or a start with fewer than two players is refused with a short reason.

## Reconnect and room lifetime

If the host socket drops, the server pauses the countdown, the scroll or the answer clock and remembers the elapsed time. Phones are told that the TV is gone and cannot submit. The host page reconnects on its own and sends the room code with the host token.

- If the token matches during the countdown, it continues from the time that was left.
- If the token matches during the scroll, the server sends the same script and the milliseconds already played, and the TV seeks to that point.
- If the token matches during the answer window, the new deadline is now plus the time that was left. Phones that already submitted stay locked. The others get the pad back for the remainder.
- If the token matches in the lobby, on results, or on the winner screen, that screen is restored.

A different device does not have the token and cannot become the host. If the host token does not return within two minutes, the room closes and phones are sent back to the join screen.

A player refresh sends the player token and keeps the same seat for as long as the room exists. If they return before the deadline, they can still submit. If they do not, the missing guess is a blank. A player who disconnects in the lobby is removed, and that player token stops working; they join again with a name. A player who disconnects during a match keeps the seat until the round resolves.

A host disconnect starts a two-minute timer in every phase, including the lobby and the winner screen. If the host token returns in time, the timer is cancelled. If it does not, the room closes.

Restarting the server drops every room. A closed room sends every client back to the join page or the host page. A lobby whose host is still connected, but which has no players and no new join, expires after 30 minutes. The winner screen, while the host is still connected, expires after 10 minutes. When a room closes, the stored host token no longer rejoins it, so the next visit to `/` creates a new room.

## Tests

Generator tests, with an injected random function:

- Every prefix is an integer from 0 to the round's cap.
- Every division divides evenly, and no divisor is below 2.
- No multiplication factor is below 2, and a total of 0 is never followed by `×` or `÷`.
- Round 1 contains only `+` and `−`.
- Target length grows from 4 numbers to 10, and an attempt that cannot grow stays inside the band.
- The same seed produces the same equation.

Scoring tests:

- An exact answer deals 0 damage.
- A small miss subtracts the absolute difference.
- A miss that meets or exceeds the current score sets it to 0.
- A blank sets the score to 0 and ranks behind every numeric guess in a wipe.
- Equal closest misses share the win.
- A single player left above 0 wins.
- A wipe in which everyone is blank is a shared win.
- Players already eliminated are excluded from the wipe comparison.

Match tests:

- Player messages during scroll and answer omit the tokens and the answer.
- The server keeps one on-time guess and discards a second packet, a late packet, a packet while paused, and a packet from an eliminated player.
- The answer deadline is 20 seconds of unpaused time, and the window closes as soon as every player still in has locked in.
- Every round opens with a 5-second countdown, during which no client has the equation.
- Scroll duration is `(tokenCount + 7) × secondsPerSlot`, with the speed rule above.
- Only the host token can start or advance.
- A start with fewer than two players is refused.
- Reconnect with a player token restores the seat and the remaining answer time.
- A host drop pauses the clock; a host token reconnect seeks the scroll or restores the remaining countdown or answer time; two minutes without the host closes the room.

## Out of scope

Accounts, persistent match history, chat, power-ups, mid-round joining, more than one server process, and letting a phone display the equation.
