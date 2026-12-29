/** Playtime of one player, the same for the website and the launcher. */
export interface PlaytimeSummaryDto {
  totalSeconds: number;
  last7DaysSeconds: number;
  sessionCount: number;
  /** Null while nothing has been recorded. */
  trackedSinceIso: string | null;
  lastPlayedAtIso: string | null;
  lastPlayedVersion: string | null;
  lastServerAddress: string | null;
  playingNow: boolean;
  /** The days of the last 16 weeks (UTC) on which the player started a session. */
  days: Array<{date: string; seconds: number}>;
  versions: Array<{minecraftVersion: string; seconds: number}>;
  recentSessions: Array<{
    sessionId: string;
    minecraftVersion: string;
    loader: string;
    startedAtIso: string;
    seconds: number;
    playing: boolean;
    serverAddress: string | null;
  }>;
}

/** Such as "45m", "3h 20m" or "120h". */
export function formatPlaytime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes}m`;
  return hours >= 100 || minutes % 60 === 0 ? `${hours}h` : `${hours}h ${minutes % 60}m`;
}
