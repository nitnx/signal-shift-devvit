import { describe, expect, it } from 'vitest';
import {
  CELLS,
  E,
  N,
  S,
  W,
  dailySeed,
  emojiGrid,
  formatShare,
  generateDaily,
  generatePractice,
  generatePuzzle,
  isSolved,
  newGame,
  nextStreak,
  propagate,
  rankFor,
  rotateMask,
  rotateTile,
  scoreFor,
  solve,
  utcDateString,
  type GameState,
  type Puzzle,
  type Tile,
} from '../src/shared/puzzle';

const bit = (d: number) => 1 << d;

/** Hand-built board: source (0) -> straight (1) -> sink (2), rest are dark filler. */
function lineBoard(rot: number): Puzzle {
  const filler: Tile = { type: 'elbow', rot: 0, locked: false };
  const tiles: Tile[] = Array.from({ length: CELLS }, () => ({ ...filler }));
  tiles[0] = { type: 'source', rot: E, locked: true };
  tiles[1] = { type: 'straight', rot, locked: false };
  tiles[2] = { type: 'sink', rot: W, locked: true };
  return { seed: 'test', size: 5, tiles, source: 0, sink: 2, par: 0 };
}

describe('deterministic seeding', () => {
  it('formats the UTC date and daily seed', () => {
    expect(utcDateString(new Date('2026-12-01T23:59:59Z'))).toBe('2026-12-01');
    expect(utcDateString(new Date('2026-12-02T00:00:00Z'))).toBe('2026-12-02');
    expect(dailySeed('2026-12-01')).toBe('daily-2026-12-01');
  });

  it('gives every player the identical puzzle for the same date', () => {
    const a = generateDaily('2026-12-01');
    const b = generateDaily('2026-12-01');
    expect(a).toEqual(b);
  });

  it('produces different puzzles on different days and practice seeds', () => {
    const days = new Set(
      ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map((d) => JSON.stringify(generateDaily(d).tiles)),
    );
    expect(days.size).toBe(4);
    expect(generatePractice(1)).not.toEqual(generatePractice(2));
    expect(generatePractice(7)).toEqual(generatePractice(7));
  });
});

describe('tile rotation', () => {
  it('rotates port masks clockwise', () => {
    expect(rotateMask(bit(N), 1)).toBe(bit(E));
    expect(rotateMask(bit(W), 1)).toBe(bit(N));
    expect(rotateMask(bit(N) | bit(E), 2)).toBe(bit(S) | bit(W));
    expect(rotateMask(15, 3)).toBe(15);
    expect(rotateMask(bit(N), 4)).toBe(bit(N));
  });

  it('counts a move for unlocked tiles and ignores locked tiles', () => {
    const state = newGame(lineBoard(0));
    const moved = rotateTile(state, 1);
    expect(moved.moves).toBe(1);
    expect(moved.rots[1]).toBe(1);
    expect(state.rots[1]).toBe(0); // immutable
    expect(rotateTile(state, 0)).toBe(state); // source is locked
    expect(rotateTile(state, 2).moves).toBe(0); // sink is locked
  });
});

describe('BFS signal propagation', () => {
  it('connects only when adjacent ports face each other', () => {
    const puzzle = lineBoard(0);
    // straight at rot 0 is N-S: signal from the source cannot enter.
    let p = propagate(puzzle, puzzle.tiles.map((t) => t.rot));
    expect(p.solved).toBe(false);
    expect(p.energized[0]).toBe(true);
    expect(p.energized[1]).toBe(false);
    // rot 1 is E-W: signal flows to the sink.
    const rots = puzzle.tiles.map((t) => t.rot);
    rots[1] = 1;
    p = propagate(puzzle, rots);
    expect(p.energized[1]).toBe(true);
    expect(p.solved).toBe(true);
  });

  it('reports solved state via isSolved after taps', () => {
    let state: GameState = newGame(lineBoard(0));
    expect(isSolved(state)).toBe(false);
    state = rotateTile(state, 1);
    expect(isSolved(state)).toBe(true);
  });
});

describe('guaranteed solvability', () => {
  const seeds = [
    ...Array.from({ length: 30 }, (_, i) => dailySeed(`2026-12-${String((i % 28) + 1).padStart(2, '0')}-${i}`)),
    ...Array.from({ length: 30 }, (_, i) => `practice-${i * 977}`),
  ];

  it('every generated puzzle starts unsolved and is solvable at exactly par', () => {
    for (const seed of seeds) {
      const puzzle = generatePuzzle(seed);
      expect(puzzle.tiles).toHaveLength(CELLS);
      expect(propagate(puzzle, puzzle.tiles.map((t) => t.rot)).solved).toBe(false);

      const sol = solve(puzzle);
      expect(sol, seed).not.toBeNull();
      expect(sol!.moves).toBe(puzzle.par);
      expect(puzzle.par).toBeGreaterThanOrEqual(4);

      // Applying the solver's taps really solves the board in `par` moves.
      let state = newGame(puzzle);
      sol!.taps.forEach((count, idx) => {
        for (let k = 0; k < count; k++) state = rotateTile(state, idx);
      });
      expect(state.moves).toBe(puzzle.par);
      expect(isSolved(state), seed).toBe(true);
    }
  });

  it('keeps source, sink and relays locked', () => {
    const puzzle = generateDaily('2026-12-01');
    for (const t of puzzle.tiles) {
      expect(t.locked).toBe(['source', 'sink', 'relay'].includes(t.type));
    }
  });
});

describe('scoring and streaks', () => {
  it('scores par as 1000 and penalises extra moves with a floor', () => {
    expect(scoreFor(10, 10)).toBe(1000);
    expect(scoreFor(8, 10)).toBe(1000);
    expect(scoreFor(15, 10)).toBe(800);
    expect(scoreFor(500, 10)).toBe(100);
    expect(rankFor(10, 10)).toBe('PERFECT');
    expect(rankFor(12, 10)).toBe('GREAT');
    expect(rankFor(15, 10)).toBe('GOOD');
    expect(rankFor(30, 10)).toBe('SOLVED');
  });

  it('extends, keeps and resets the daily streak', () => {
    expect(nextStreak(null, 0, '2026-12-01')).toBe(1);
    expect(nextStreak('2026-11-30', 4, '2026-12-01')).toBe(5);
    expect(nextStreak('2026-12-01', 5, '2026-12-01')).toBe(5);
    expect(nextStreak('2026-11-25', 9, '2026-12-01')).toBe(1);
  });
});

describe('emoji share grid', () => {
  it('renders a 5x5 grid with source, sink, lit and dark cells', () => {
    let state = newGame(lineBoard(0));
    let grid = emojiGrid(state).split('\n');
    expect(grid).toHaveLength(5);
    grid.forEach((row) => expect([...row]).toHaveLength(5));
    expect(grid[0].startsWith('⚡⬛')).toBe(true);

    state = rotateTile(state, 1);
    grid = emojiGrid(state).split('\n');
    expect(grid[0].startsWith('⚡🟩🎯')).toBe(true);
  });

  it('formats the full share text with moves, par, score and streak', () => {
    let state = newGame({ ...lineBoard(0), par: 1 });
    state = rotateTile(state, 1);
    const text = formatShare({ state, label: '2026-12-01', streak: 3 });
    const lines = text.split('\n');
    expect(lines[0]).toBe('SignalShift 2026-12-01 ⚡ 1/1 moves');
    expect(lines[1]).toBe('PERFECT · 1000 pts · 🔥3');
    expect(lines[2]).toBe('');
    expect(lines.slice(3)).toHaveLength(5);
  });
});
