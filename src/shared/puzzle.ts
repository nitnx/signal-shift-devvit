/**
 * SignalShift puzzle engine: deterministic generation, BFS signal propagation,
 * exact optimal solver (for Par), scoring and Wordle-style share text.
 * Pure TypeScript, no DOM / Node / Devvit dependencies, so it runs on the
 * client, in the Devvit server (score validation) and in unit tests.
 */

export const SIZE = 5;
export const CELLS = SIZE * SIZE;

/** Directions, clockwise: North, East, South, West. Port bit = 1 << dir. */
export const N = 0;
export const E = 1;
export const S = 2;
export const W = 3;
const DR = [-1, 0, 1, 0];
const DC = [0, 1, 0, -1];

export type TileType = 'straight' | 'elbow' | 'tee' | 'cross' | 'source' | 'sink' | 'relay';

/** Port masks at rotation 0. */
export const BASE_MASK: Record<TileType, number> = {
  straight: (1 << N) | (1 << S),
  elbow: (1 << N) | (1 << E),
  tee: (1 << N) | (1 << E) | (1 << W),
  cross: 15,
  source: 1 << N,
  sink: 1 << N,
  relay: (1 << N) | (1 << S), // locked straight pass-through
};

export interface Tile {
  type: TileType;
  /** Initial (scrambled) clockwise rotation, 0..3. */
  rot: number;
  /** Locked tiles cannot be rotated (source, sink, relay). */
  locked: boolean;
}

export interface Puzzle {
  seed: string;
  size: number;
  tiles: Tile[];
  source: number;
  sink: number;
  /** Minimum possible number of taps to solve (exact, from the solver). */
  par: number;
}

export interface Propagation {
  energized: boolean[];
  solved: boolean;
}

// ---------------------------------------------------------------------------
// Seeding
// ---------------------------------------------------------------------------

/** UTC calendar date as YYYY-MM-DD. */
export function utcDateString(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export function dailySeed(date: string): string {
  return `daily-${date}`;
}

export function practiceSeed(n: number): string {
  return `practice-${Math.abs(Math.floor(n)) % 1_000_000}`;
}

/** xmur3 string hash -> 32-bit seed. */
function hashSeed(str: string): number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^= h >>> 16) >>> 0;
}

/** mulberry32 PRNG. */
export function makeRng(seed: string): () => number {
  let a = hashSeed(seed);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Tile geometry
// ---------------------------------------------------------------------------

export function rotateMask(mask: number, times: number): number {
  let m = mask;
  for (let i = 0; i < ((times % 4) + 4) % 4; i++) m = ((m << 1) | (m >> 3)) & 15;
  return m;
}

export function tileMask(tile: Tile, rot: number): number {
  return rotateMask(BASE_MASK[tile.type], rot);
}

const opposite = (d: number) => (d + 2) % 4;

function neighbor(idx: number, dir: number, size = SIZE): number {
  const r = Math.floor(idx / size) + DR[dir];
  const c = (idx % size) + DC[dir];
  if (r < 0 || c < 0 || r >= size || c >= size) return -1;
  return r * size + c;
}

/** Find the rotation whose mask equals `mask` (smallest), or -1. */
function rotationFor(type: TileType, mask: number): number {
  for (let r = 0; r < 4; r++) if (rotateMask(BASE_MASK[type], r) === mask) return r;
  return -1;
}

// ---------------------------------------------------------------------------
// Signal propagation (BFS)
// ---------------------------------------------------------------------------

/** BFS from the source; two adjacent tiles connect when both face each other. */
export function propagate(puzzle: Puzzle, rots: readonly number[]): Propagation {
  const { tiles, size } = puzzle;
  const energized = new Array<boolean>(tiles.length).fill(false);
  const queue = [puzzle.source];
  energized[puzzle.source] = true;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    const mask = tileMask(tiles[cur], rots[cur]);
    for (let d = 0; d < 4; d++) {
      if (!(mask & (1 << d))) continue;
      const nb = neighbor(cur, d, size);
      if (nb < 0 || energized[nb]) continue;
      if (tileMask(tiles[nb], rots[nb]) & (1 << opposite(d))) {
        energized[nb] = true;
        queue.push(nb);
      }
    }
  }
  return { energized, solved: energized[puzzle.sink] };
}

// ---------------------------------------------------------------------------
// Solver (exact minimum taps)
// ---------------------------------------------------------------------------

export interface Solution {
  moves: number;
  /** Taps needed per tile index (0 for untouched tiles). */
  taps: number[];
  /** Cell indices of the routed path, source -> sink. */
  path: number[];
}

/** Minimum clockwise taps so the tile exposes all `need` ports; Infinity if impossible. */
function tapsToExpose(tile: Tile, currentRot: number, need: number): number {
  for (let k = 0; k < 4; k++) {
    if ((tileMask(tile, currentRot + k) & need) === need) return tile.locked && k > 0 ? Infinity : k;
  }
  return Infinity;
}

/**
 * Exhaustive branch-and-bound over simple source->sink routes. Only the tiles on
 * the route matter, so the optimum over routes is the optimum over boards.
 */
export function solve(puzzle: Puzzle, rots: readonly number[] = puzzle.tiles.map((t) => t.rot)): Solution | null {
  const { tiles, size, source, sink } = puzzle;
  let best = null as Solution | null;
  const visited = new Array<boolean>(tiles.length).fill(false);
  const path: number[] = [];
  const taps: number[] = [];

  const dfs = (cell: number, inDir: number, cost: number): void => {
    if (best && cost >= best.moves) return;
    visited[cell] = true;
    path.push(cell);
    if (cell === sink) {
      const k = tapsToExpose(tiles[cell], rots[cell], 1 << inDir);
      if (k !== Infinity && (!best || cost + k < best.moves)) {
        const t = new Array<number>(tiles.length).fill(0);
        path.forEach((p, i) => (t[p] = taps[i] ?? 0));
        t[cell] = k;
        best = { moves: cost + k, taps: t, path: [...path] };
      }
    } else {
      for (let out = 0; out < 4; out++) {
        if (out === inDir) continue;
        const nb = neighbor(cell, out, size);
        if (nb < 0 || visited[nb]) continue;
        const k = tapsToExpose(tiles[cell], rots[cell], (1 << inDir) | (1 << out));
        if (k === Infinity) continue;
        taps.push(k);
        dfs(nb, opposite(out), cost + k);
        taps.pop();
      }
    }
    path.pop();
    visited[cell] = false;
  };

  // The source is locked: it exits through its single fixed port.
  const srcMask = tileMask(tiles[source], rots[source]);
  for (let d = 0; d < 4; d++) {
    if (!(srcMask & (1 << d))) continue;
    const nb = neighbor(source, d, size);
    if (nb < 0) continue;
    visited[source] = true;
    path.push(source);
    taps.push(0);
    dfs(nb, opposite(d), 0);
    taps.pop();
    path.pop();
    visited[source] = false;
  }
  return best;
}

// ---------------------------------------------------------------------------
// Generator
// ---------------------------------------------------------------------------

function shuffle<T>(arr: T[], rng: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Randomised DFS for a self-avoiding path source -> sink with length in [min, max]. */
function findPath(source: number, sink: number, min: number, max: number, rng: () => number): number[] | null {
  const visited = new Array<boolean>(CELLS).fill(false);
  const path: number[] = [];
  let budget = 20000;
  const go = (cell: number): boolean => {
    if (budget-- <= 0) return false;
    visited[cell] = true;
    path.push(cell);
    if (cell === sink) {
      if (path.length >= min) return true;
    } else if (path.length < max) {
      for (const d of shuffle([0, 1, 2, 3], rng)) {
        const nb = neighbor(cell, d);
        if (nb >= 0 && !visited[nb] && go(nb)) return true;
      }
    }
    path.pop();
    visited[cell] = false;
    return false;
  };
  return go(source) ? path : null;
}

const manhattan = (a: number, b: number) =>
  Math.abs(Math.floor(a / SIZE) - Math.floor(b / SIZE)) + Math.abs((a % SIZE) - (b % SIZE));

function dirBetween(a: number, b: number): number {
  for (let d = 0; d < 4; d++) if (neighbor(a, d) === b) return d;
  throw new Error('cells are not adjacent');
}

/** Build the solved board (and the set of cells on the intended route). */
function buildSolvedBoard(rng: () => number): { tiles: Tile[]; source: number; sink: number } {
  let path: number[] | null = null;
  for (let attempt = 0; attempt < 200 && !path; attempt++) {
    const source = Math.floor(rng() * CELLS);
    let sink = Math.floor(rng() * CELLS);
    if (manhattan(source, sink) < 5) continue;
    const min = attempt < 100 ? 9 : 6;
    path = findPath(source, sink, min, 17, rng);
    if (path) sink = path[path.length - 1];
  }
  if (!path) path = [0, 1, 2, 3, 4, 9, 14, 19, 24]; // unreachable in practice, keeps the type total

  const tiles: Tile[] = new Array<Tile>(CELLS);
  const onPath = new Set(path);
  const last = path.length - 1;

  path.forEach((cell, i) => {
    if (i === 0) {
      tiles[cell] = { type: 'source', rot: dirBetween(cell, path[1]), locked: true };
    } else if (i === last) {
      tiles[cell] = { type: 'sink', rot: dirBetween(cell, path[i - 1]), locked: true };
    } else {
      const a = dirBetween(cell, path[i - 1]);
      const b = dirBetween(cell, path[i + 1]);
      const mask = (1 << a) | (1 << b);
      const straight = b === opposite(a);
      let type: TileType = straight ? 'straight' : 'elbow';
      let rot = rotationFor(type, mask);
      const roll = rng();
      if (roll < 0.06) {
        type = 'cross';
        rot = 0;
      } else if (roll < 0.2) {
        // Add a third port (prefer one that stays inside the grid) -> T-junction.
        const extras = shuffle([0, 1, 2, 3].filter((d) => !(mask & (1 << d))), rng);
        extras.sort((x, y) => Number(neighbor(cell, y) >= 0) - Number(neighbor(cell, x) >= 0));
        type = 'tee';
        rot = rotationFor('tee', mask | (1 << extras[0]));
      } else if (straight && roll < 0.4) {
        type = 'relay';
      }
      tiles[cell] = { type, rot, locked: type === 'relay' };
    }
  });

  const decoys: TileType[] = ['straight', 'straight', 'elbow', 'elbow', 'elbow', 'tee', 'cross'];
  for (let i = 0; i < CELLS; i++) {
    if (onPath.has(i)) continue;
    const type = decoys[Math.floor(rng() * decoys.length)];
    tiles[i] = { type, rot: Math.floor(rng() * 4), locked: false };
  }
  return { tiles, source: path[0], sink: path[last] };
}

/** Generate a guaranteed-solvable puzzle for a seed. Same seed -> identical puzzle. */
export function generatePuzzle(seed: string): Puzzle {
  const rng = makeRng(seed);
  const { tiles, source, sink } = buildSolvedBoard(rng);
  const base: Puzzle = { seed, size: SIZE, tiles, source, sink, par: 0 };
  const solvedRots = tiles.map((t) => t.rot);
  if (!propagate(base, solvedRots).solved) throw new Error('generator produced an unsolved base board');

  // Scramble every unlocked tile, re-rolling until the puzzle needs a real number of taps.
  for (let attempt = 0; attempt < 500; attempt++) {
    const scrambled = tiles.map((t) =>
      t.locked ? t : { ...t, rot: Math.floor(rng() * 4) },
    );
    const candidate: Puzzle = { ...base, tiles: scrambled };
    const sol = solve(candidate);
    const want = attempt < 200 ? 8 : attempt < 350 ? 6 : 4;
    if (sol && sol.moves >= want && !propagate(candidate, scrambled.map((t) => t.rot)).solved) {
      return { ...candidate, par: sol.moves };
    }
  }
  // Extremely unlikely fallback: rotate every unlocked path-capable tile by one.
  const scrambled = tiles.map((t) => (t.locked ? t : { ...t, rot: (t.rot + 1) % 4 }));
  const candidate: Puzzle = { ...base, tiles: scrambled };
  const sol = solve(candidate);
  if (!sol) throw new Error('generator failed to produce a solvable puzzle');
  return { ...candidate, par: sol.moves };
}

export const generateDaily = (date: string): Puzzle => generatePuzzle(dailySeed(date));
export const generatePractice = (n: number): Puzzle => generatePuzzle(practiceSeed(n));

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------

export interface GameState {
  puzzle: Puzzle;
  rots: number[];
  moves: number;
}

export function newGame(puzzle: Puzzle): GameState {
  return { puzzle, rots: puzzle.tiles.map((t) => t.rot), moves: 0 };
}

/** Rotate one tile 90 degrees clockwise. Locked tiles are ignored (no move counted). */
export function rotateTile(state: GameState, index: number): GameState {
  const tile = state.puzzle.tiles[index];
  if (!tile || tile.locked) return state;
  const rots = state.rots.slice();
  rots[index] = (rots[index] + 1) % 4;
  return { ...state, rots, moves: state.moves + 1 };
}

export function isSolved(state: GameState): boolean {
  return propagate(state.puzzle, state.rots).solved;
}

// ---------------------------------------------------------------------------
// Scoring, streaks and sharing
// ---------------------------------------------------------------------------

export type Rank = 'PERFECT' | 'GREAT' | 'GOOD' | 'SOLVED';

export function scoreFor(moves: number, par: number): number {
  const over = Math.max(0, moves - par);
  return Math.max(100, 1000 - over * 40);
}

export function rankFor(moves: number, par: number): Rank {
  const over = moves - par;
  if (over <= 0) return 'PERFECT';
  if (over <= 2) return 'GREAT';
  if (over <= 5) return 'GOOD';
  return 'SOLVED';
}

/** Next streak value after solving the daily puzzle on `today` (YYYY-MM-DD). */
export function nextStreak(lastSolved: string | null, streak: number, today: string): number {
  if (lastSolved === today) return streak;
  if (lastSolved) {
    const gap = Math.round((Date.parse(today) - Date.parse(lastSolved)) / 86_400_000);
    if (gap === 1) return streak + 1;
  }
  return 1;
}

const EMOJI = { source: '⚡', sink: '🎯', lit: '🟩', relay: '🟦', dark: '⬛' } as const;

/** 5x5 emoji grid of the final board: lit circuit = green, unpowered = black. */
export function emojiGrid(state: GameState): string {
  const { energized } = propagate(state.puzzle, state.rots);
  const rows: string[] = [];
  for (let r = 0; r < state.puzzle.size; r++) {
    let row = '';
    for (let c = 0; c < state.puzzle.size; c++) {
      const i = r * state.puzzle.size + c;
      const t = state.puzzle.tiles[i];
      if (t.type === 'source') row += EMOJI.source;
      else if (t.type === 'sink') row += EMOJI.sink;
      else if (!energized[i]) row += EMOJI.dark;
      else row += t.type === 'relay' ? EMOJI.relay : EMOJI.lit;
    }
    rows.push(row);
  }
  return rows.join('\n');
}

export interface ShareInput {
  state: GameState;
  /** Label such as "2026-12-01" for dailies or "Practice #123". */
  label: string;
  streak?: number;
}

/** Wordle-style shareable summary. */
export function formatShare({ state, label, streak = 0 }: ShareInput): string {
  const { moves, puzzle } = state;
  const score = scoreFor(moves, puzzle.par);
  const rank = rankFor(moves, puzzle.par);
  const head = `SignalShift ${label} ⚡ ${moves}/${puzzle.par} moves`;
  const stats = `${rank} · ${score} pts${streak > 0 ? ` · 🔥${streak}` : ''}`;
  return `${head}\n${stats}\n\n${emojiGrid(state)}`;
}
