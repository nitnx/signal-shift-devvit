import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LeaderboardEntry } from '../shared/api';
import {
  CELLS,
  formatShare,
  generateDaily,
  generatePractice,
  nextStreak,
  propagate,
  rankFor,
  scoreFor,
  utcDateString,
  type GameState,
  type Puzzle,
} from '../shared/puzzle';
import { fetchInit, submitScore } from './api';
import { TileView } from './TileView';
import {
  dailyKey,
  load,
  localBoardKey,
  localLeaderboard,
  save,
  STREAK_KEY,
  type DailyProgress,
  type StreakRecord,
} from './storage';

type Mode = 'daily' | 'practice';

const zeros = () => new Array<number>(CELLS).fill(0);

export function App() {
  const date = useMemo(() => utcDateString(), []);
  const [mode, setMode] = useState<Mode>('daily');
  const [practiceN, setPracticeN] = useState(() => Math.floor(Math.random() * 100000));
  const puzzle: Puzzle = useMemo(
    () => (mode === 'daily' ? generateDaily(date) : generatePractice(practiceN)),
    [mode, date, practiceN],
  );

  const [taps, setTaps] = useState<number[]>(() => load<DailyProgress>(dailyKey(date), { taps: zeros(), done: false }).taps);
  const [dailyDone, setDailyDone] = useState(() => load<DailyProgress>(dailyKey(date), { taps: zeros(), done: false }).done);
  const [streak, setStreak] = useState<StreakRecord>(() => load<StreakRecord>(STREAK_KEY, { count: 0, last: null }));
  const [board, setBoard] = useState<LeaderboardEntry[]>(() => localLeaderboard(date));
  const [online, setOnline] = useState(false);
  const [showResult, setShowResult] = useState(false);
  const [toast, setToast] = useState('');
  const [pulse, setPulse] = useState(-1);
  const submitted = useRef(false);

  // Practice mode keeps its own transient taps; daily taps are persisted.
  const [practiceTaps, setPracticeTaps] = useState<number[]>(zeros);
  const activeTaps = mode === 'daily' ? taps : practiceTaps;

  const rots = useMemo(() => puzzle.tiles.map((t, i) => (t.rot + activeTaps[i]) % 4), [puzzle, activeTaps]);
  const moves = activeTaps.reduce((a, b) => a + b, 0);
  const { energized, solved } = useMemo(() => propagate(puzzle, rots), [puzzle, rots]);
  const state: GameState = useMemo(() => ({ puzzle, rots, moves }), [puzzle, rots, moves]);

  // Connect to the Devvit server if present.
  useEffect(() => {
    let alive = true;
    fetchInit().then((init) => {
      if (!alive || !init) return;
      setOnline(true);
      setBoard(init.leaderboard);
      setStreak((s) => (init.streak >= s.count ? { count: init.streak, last: init.lastSolved } : s));
      if (init.mine && !load<DailyProgress>(dailyKey(date), { taps: zeros(), done: false }).done) {
        // Solved on another device/session: mark done (board stays as-is).
        setDailyDone(true);
      }
    });
    return () => {
      alive = false;
    };
  }, [date]);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 1800);
  }, []);

  const onTap = (i: number) => {
    if (puzzle.tiles[i].locked || solved || (mode === 'daily' && dailyDone)) return;
    setPulse(i);
    const bump = (t: number[]) => t.map((v, k) => (k === i ? v + 1 : v));
    if (mode === 'daily') {
      setTaps((t) => {
        const next = bump(t);
        save(dailyKey(date), { taps: next, done: false } satisfies DailyProgress);
        return next;
      });
    } else {
      setPracticeTaps(bump);
    }
  };

  // Completion handling.
  useEffect(() => {
    if (!solved) return;
    setShowResult(true);
    if (mode !== 'daily' || dailyDone || submitted.current) return;
    submitted.current = true;
    const count = nextStreak(streak.last, streak.count, date);
    const rec = { count, last: date };
    setStreak(rec);
    save(STREAK_KEY, rec);
    save(dailyKey(date), { taps, done: true } satisfies DailyProgress);
    setDailyDone(true);

    const mine: LeaderboardEntry = { username: 'you', score: scoreFor(moves, puzzle.par), moves };
    save(localBoardKey(date), [mine]);
    setBoard((b) => (online || b.length ? b : [mine]));
    submitScore({ date, rots, moves }).then((res) => {
      if (res?.accepted) {
        setOnline(true);
        setBoard(res.leaderboard);
        setStreak({ count: res.streak, last: date });
        save(STREAK_KEY, { count: res.streak, last: date });
      } else if (!res) {
        setBoard([mine]);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [solved]);

  const share = async () => {
    const label = mode === 'daily' ? date : `Practice #${practiceN}`;
    const text = formatShare({ state, label, streak: mode === 'daily' ? streak.count : 0 });
    try {
      await navigator.clipboard.writeText(text);
      flash('Copied to clipboard ✔');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        flash('Copied to clipboard ✔');
      } catch {
        flash('Copy failed — select the text manually');
      }
      ta.remove();
    }
  };

  const switchMode = (m: Mode) => {
    setMode(m);
    setShowResult(false);
  };

  const newPractice = () => {
    setPracticeN(Math.floor(Math.random() * 100000));
    setPracticeTaps(zeros());
    setShowResult(false);
  };

  const rank = rankFor(moves, puzzle.par);
  const score = scoreFor(moves, puzzle.par);
  const done = solved || (mode === 'daily' && dailyDone);

  return (
    <main className="app">
      <header className="top">
        <h1>
          Signal<span>Shift</span>
        </h1>
        <div className="tabs" role="tablist" aria-label="Game mode">
          <button role="tab" aria-selected={mode === 'daily'} onClick={() => switchMode('daily')}>
            Daily
          </button>
          <button role="tab" aria-selected={mode === 'practice'} onClick={() => switchMode('practice')}>
            Practice
          </button>
        </div>
      </header>

      <section className="hud" aria-live="polite">
        <div className="stat">
          <label>Moves</label>
          <b className={moves > puzzle.par ? 'over' : ''}>
            {moves}
            <small> / {puzzle.par} par</small>
          </b>
        </div>
        <div className="stat">
          <label>{mode === 'daily' ? date : `Seed #${practiceN}`}</label>
          <b className={done ? 'ok' : ''}>{done ? 'POWERED' : 'OFFLINE'}</b>
        </div>
        <div className="stat">
          <label>Streak</label>
          <b>🔥 {streak.count}</b>
        </div>
      </section>

      <div className={`grid ${done ? 'won' : ''}`} style={{ '--n': puzzle.size } as React.CSSProperties} role="grid">
        {puzzle.tiles.map((tile, i) => (
          <TileView
            key={`${puzzle.seed}-${i}`}
            tile={tile}
            index={i}
            angle={(tile.rot + activeTaps[i]) * 90}
            lit={energized[i]}
            pulse={pulse === i}
            disabled={done}
            onTap={onTap}
          />
        ))}
      </div>

      <p className="hint">
        {done ? 'Circuit complete!' : 'Tap a tile to rotate it. Connect the ⚡ source to the 🎯 sink.'}
      </p>

      <footer className="actions">
        {done ? (
          <>
            <button className="primary" onClick={() => setShowResult(true)}>
              Result
            </button>
            <button onClick={share}>Share Result</button>
          </>
        ) : null}
        {mode === 'practice' ? <button onClick={newPractice}>New Puzzle</button> : null}
      </footer>

      {showResult && done ? (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Result">
          <div className="card">
            <h2>{rank === 'PERFECT' ? '⚡ Perfect Circuit!' : 'Circuit Powered!'}</h2>
            <p className="big">{score} pts</p>
            <p>
              {moves} moves · par {puzzle.par} · {rank}
            </p>
            {mode === 'daily' ? <p>🔥 Daily streak: {streak.count}</p> : null}
            <pre className="share">{formatShare({ state, label: mode === 'daily' ? date : `Practice #${practiceN}`, streak: mode === 'daily' ? streak.count : 0 })}</pre>
            {mode === 'daily' && board.length ? (
              <ol className="board" aria-label="Today's leaderboard">
                {board.slice(0, 5).map((e, i) => (
                  <li key={e.username + i}>
                    <span>
                      {i + 1}. {e.username}
                    </span>
                    <span>
                      {e.score} · {e.moves}m
                    </span>
                  </li>
                ))}
              </ol>
            ) : null}
            <div className="actions">
              <button className="primary" onClick={share}>
                Share Result
              </button>
              {mode === 'daily' ? (
                <button
                  onClick={() => {
                    switchMode('practice');
                    newPractice();
                  }}
                >
                  Practice
                </button>
              ) : (
                <button onClick={newPractice}>New Puzzle</button>
              )}
              <button onClick={() => setShowResult(false)}>Close</button>
            </div>
          </div>
        </div>
      ) : null}

      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </main>
  );
}
