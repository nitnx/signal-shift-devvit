import type { IncomingMessage, ServerResponse } from 'node:http';
import { context, createServer, getServerPort, reddit, redis } from '@devvit/web/server';
import type { InitResponse, LeaderboardEntry, SubmitRequest, SubmitResponse } from '../shared/api';
import { generateDaily, nextStreak, propagate, scoreFor, utcDateString } from '../shared/puzzle';

const lbKey = (date: string) => `signalshift:lb:${date}`;
const movesKey = (date: string) => `signalshift:moves:${date}`;
const streakKey = (user: string) => `signalshift:streak:${user}`;

function send(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': String(Buffer.byteLength(payload)),
  });
  res.end(payload);
}

async function readJson<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as T;
}

async function currentUser(): Promise<string> {
  return (await reddit.getCurrentUsername()) ?? 'anonymous';
}

async function topEntries(date: string, count = 10): Promise<LeaderboardEntry[]> {
  const rows = await redis.zRange(lbKey(date), 0, count - 1, { by: 'rank', reverse: true });
  const out: LeaderboardEntry[] = [];
  for (const row of rows) {
    const moves = Number(await redis.hGet(movesKey(date), row.member));
    out.push({ username: row.member, score: row.score, moves: Number.isFinite(moves) ? moves : 0 });
  }
  return out;
}

async function myEntry(date: string, user: string): Promise<LeaderboardEntry | null> {
  const score = await redis.zScore(lbKey(date), user);
  if (score === undefined) return null;
  const moves = Number(await redis.hGet(movesKey(date), user));
  return { username: user, score, moves: Number.isFinite(moves) ? moves : 0 };
}

async function readStreak(user: string): Promise<{ count: number; last: string | null }> {
  const [count, last] = await Promise.all([
    redis.hGet(streakKey(user), 'count'),
    redis.hGet(streakKey(user), 'last'),
  ]);
  return { count: Number(count ?? 0) || 0, last: last ?? null };
}

async function handleInit(): Promise<InitResponse> {
  const date = utcDateString();
  const username = await currentUser();
  const streak = await readStreak(username);
  return {
    username,
    date,
    streak: streak.count,
    lastSolved: streak.last,
    leaderboard: await topEntries(date),
    mine: await myEntry(date, username),
  };
}

async function handleSubmit(body: SubmitRequest): Promise<SubmitResponse> {
  const date = utcDateString();
  const username = await currentUser();
  const streak = await readStreak(username);
  const reject = async (reason: string): Promise<SubmitResponse> => ({
    accepted: false,
    reason,
    score: 0,
    streak: streak.count,
    position: null,
    leaderboard: await topEntries(date),
  });

  if (body.date !== date) return reject('Only today\'s daily puzzle can be submitted.');
  const puzzle = generateDaily(date);
  if (!Array.isArray(body.rots) || body.rots.length !== puzzle.tiles.length) return reject('Bad board.');
  if (!body.rots.every((r) => Number.isInteger(r) && r >= 0 && r <= 3)) return reject('Bad board.');
  if (!propagate(puzzle, body.rots).solved) return reject('Board is not solved.');
  if (!Number.isInteger(body.moves) || body.moves < puzzle.par) return reject('Impossible move count.');

  const score = scoreFor(body.moves, puzzle.par);
  const prev = await redis.zScore(lbKey(date), username);
  if (prev === undefined || score > prev) {
    await redis.zAdd(lbKey(date), { member: username, score });
    await redis.hSet(movesKey(date), { [username]: String(body.moves) });
  }
  const count = nextStreak(streak.last, streak.count, date);
  await redis.hSet(streakKey(username), { count: String(count), last: date });

  const rank = await redis.zRank(lbKey(date), username);
  const total = await redis.zCard(lbKey(date));
  return {
    accepted: true,
    score: Math.max(score, prev ?? 0),
    streak: count,
    position: rank === undefined ? null : total - rank,
    leaderboard: await topEntries(date),
  };
}

async function createPost() {
  const date = utcDateString();
  return reddit.submitCustomPost({
    subredditName: context.subredditName,
    title: `SignalShift — Daily Circuit ${date} ⚡`,
  });
}

const server = createServer(async (req, res) => {
  try {
    const url = (req.url ?? '').split('?')[0];
    if (req.method === 'GET' && url === '/api/init') return send(res, 200, await handleInit());
    if (req.method === 'GET' && url === '/api/leaderboard') {
      return send(res, 200, { leaderboard: await topEntries(utcDateString()) });
    }
    if (req.method === 'POST' && url === '/api/submit') {
      return send(res, 200, await handleSubmit(await readJson<SubmitRequest>(req)));
    }
    if (req.method === 'POST' && url === '/internal/menu/post-create') {
      const post = await createPost();
      return send(res, 200, { navigateTo: `https://reddit.com/r/${context.subredditName}/comments/${post.id}` });
    }
    if (req.method === 'POST' && url === '/internal/on-app-install') {
      await createPost();
      return send(res, 200, { status: 'ok' });
    }
    return send(res, 404, { error: 'not found' });
  } catch (err) {
    console.error('SignalShift server error', err);
    return send(res, 500, { error: 'server error' });
  }
});

server.on('error', (err) => console.error(`server error; ${err.stack}`));
server.listen(getServerPort());
