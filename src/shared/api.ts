export interface LeaderboardEntry {
  username: string;
  score: number;
  moves: number;
}

export interface InitResponse {
  username: string;
  date: string;
  streak: number;
  lastSolved: string | null;
  leaderboard: LeaderboardEntry[];
  /** Present when this user already solved today's daily on the server. */
  mine: LeaderboardEntry | null;
}

export interface SubmitRequest {
  date: string;
  rots: number[];
  moves: number;
}

export interface SubmitResponse {
  accepted: boolean;
  reason?: string;
  score: number;
  streak: number;
  position: number | null;
  leaderboard: LeaderboardEntry[];
}
