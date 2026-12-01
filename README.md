# ⚡ SignalShift

**A daily 5×5 neon circuit-routing puzzle for Reddit.** Built with [Devvit Web](https://developers.reddit.com/) (React + Vite + TypeScript) for Reddit's **Game of the Day Hackathon 2026**.

Every UTC day, every player gets the *same* scrambled circuit board. Rotate tiles to route power from the ⚡ source to the 🎯 sink in as few taps as possible, beat the Par, keep your streak alive and share a spoiler-free emoji grid.

## How to play

1. Open the SignalShift post. The board is a 5×5 grid of wiring tiles.
2. **Tap a tile to rotate it 90° clockwise.** Each tap is one move.
3. Tiles connected to the source **glow cyan** as the signal flows through them (live energized-path preview).
4. Power the 🎯 sink. The board turns emerald and you get your score.
5. Hit **Share Result** to copy a Wordle-style summary to your clipboard and paste it in the comments.

### Tiles

| Tile | Behaviour |
| --- | --- |
| Straight | Two opposite ports |
| Elbow | Two adjacent ports (a corner) |
| T-junction | Three ports |
| Cross | Four ports (rotation never matters) |
| ⚡ Source | Fixed signal origin (locked) |
| 🎯 Sink | Fixed target (locked) |
| Relay (square node) | A **locked** straight pass-through. You must route around or through it as-is |

Only tiles whose ports **face each other** connect. Signal is propagated with a breadth-first search from the source.

### Daily mechanics

- **Same puzzle for everyone.** The board is generated from the seed `daily-YYYY-MM-DD` (UTC date) with a seeded PRNG, so no server round-trip is needed to agree on the puzzle.
- **Guaranteed solvable.** The generator first builds a solved route from source to sink, then scrambles the rotatable tiles. An exact branch-and-bound solver then computes the minimum number of taps, which becomes the **Daily Par**. Puzzles that are already solved or too trivial are re-rolled (deterministically).
- **Score:** `1000 − 40 × (moves − par)`, floored at 100. Par or better = 1000. Ranks: `PERFECT` (≤ par), `GREAT` (≤ par+2), `GOOD` (≤ par+5), `SOLVED`.
- **Daily Streak 🔥:** solve the daily on consecutive UTC days to extend it. Miss a day and it resets to 1.
- **Practice Mode:** unlimited random puzzles (`practice-<n>` seeds), no streak or leaderboard impact.
- **Leaderboard:** the Devvit server stores each user's best score for the day in Redis (a sorted set). The server re-verifies the submitted board with the shared engine before accepting a score.
- **Offline preview:** if no Devvit server is reachable (e.g. `vite` dev preview or tests), the client falls back to local storage for progress, streak and a local leaderboard.

### Share format

```
SignalShift 2026-12-01 ⚡ 9/8 moves
GREAT · 960 pts · 🔥3

⚡🟩⬛⬛⬛
⬛🟩🟦🟩⬛
⬛⬛⬛🟩⬛
⬛⬛⬛🟩🟩
⬛⬛⬛⬛🎯
```

🟩 powered tile · 🟦 powered relay · ⬛ dark tile · ⚡ source · 🎯 sink.

## Project layout

```
devvit.json            Devvit Web config (post entrypoint, server, menu, triggers)
src/shared/puzzle.ts   Deterministic generator, BFS propagation, solver, scoring, share text
src/shared/api.ts      Client/server API types
src/server/index.ts    Devvit server: /api/init, /api/submit, /api/leaderboard, menu + install trigger
src/client/            React UI (mobile-first, dark slate + neon cyan/emerald)
tests/puzzle.test.ts   Vitest unit tests
```

## Development

```bash
npm install
npm test            # Vitest unit tests
npm run build       # typecheck + client bundle (dist/client) + server bundle (dist/server/index.cjs)
npm run dev         # local UI preview in a browser (offline fallback mode)
```

To run on Reddit (requires your own Reddit developer account):

```bash
npx devvit login
npx devvit upload
npx devvit playtest <your-test-subreddit>
```

Then use the subreddit menu **Create SignalShift daily post** (moderators) to publish a post. The app also creates one on install.

## License

[MIT](./LICENSE) © 2026 nitnx
