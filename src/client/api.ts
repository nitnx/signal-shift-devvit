import type { InitResponse, SubmitRequest, SubmitResponse } from '../shared/api';

async function json<T>(path: string, init?: RequestInit): Promise<T | null> {
  try {
    const res = await fetch(path, init);
    if (!res.ok) return null;
    const type = res.headers.get('content-type') ?? '';
    if (!type.includes('application/json')) return null; // e.g. vite dev server html fallback
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** null => no Devvit server reachable (offline preview): the UI falls back to local play. */
export const fetchInit = () => json<InitResponse>('/api/init');

export const submitScore = (body: SubmitRequest) =>
  json<SubmitResponse>('/api/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
