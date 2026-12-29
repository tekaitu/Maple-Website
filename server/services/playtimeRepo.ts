import type {PlaytimeSummaryDto} from '../../shared/playtime.ts';
import type {MapleDatabase, SqlExecutor} from '../db/client.ts';
import {getSocialPrivacySettings} from './socialRepo.ts';

/**
 * How long a player was in Minecraft with Maple Client: the one source for the website and the launcher.
 *
 * One row is one start of the game. The launcher sends the state of a session, never a difference, so a report that arrives twice
 * or late changes nothing. Partner campaigns keep their own table (`partner_player_sessions`), filled by the partner's server.
 *
 * The launcher runs on the player's computer, so these numbers can't be proven. They are for display only and must not unlock
 * rewards. What is checked: the player (from the token), that a session fits between its start and now, and that no minute of a
 * player counts twice.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** How often the launcher should report while the game runs. */
export const PLAYTIME_REPORT_SECONDS = 5 * 60;
/** Without a report for this long, a session that never ended counts as over. */
export const PLAYTIME_OPEN_MS = 12 * 60 * 1000;
export const MAX_PLAYTIME_BATCH = 25;
const MAX_SESSION_SECONDS = 24 * 60 * 60;
/** How late a session that was played offline may arrive. */
const MAX_AGE_MS = 60 * DAY_MS;
const CLOCK_TOLERANCE_MS = 2 * 60 * 1000;
const MAX_NEW_SESSIONS_PER_DAY = 200;
const RECENT_SESSIONS = 10;
const HISTORY_DAYS = 16 * 7;

export interface PlaySessionReport {
  sessionId: string;
  minecraftVersion: string;
  loader: 'vanilla' | 'fabric';
  startedAtMs: number;
  playedSeconds: number;
  ended: boolean;
  serverAddress: string | null;
}

interface SessionRow extends Record<string, unknown> {
  session_id: string;
  minecraft_version: string;
  loader: string;
  started_at: string;
  played_until: string;
  played_seconds: number;
  counted_seconds: number;
  ended: number;
  server_address: string | null;
  reported_at: string;
}

const iso = (ms: number) => new Date(ms).toISOString();

/**
 * Reads one session as the launcher sent it. `clockOffsetMs` is what the player's clock is behind the website's, so that a wrong
 * clock on their computer doesn't move or refuse their sessions. Null when the session can't be true.
 */
export function readPlaySession(raw: unknown, clockOffsetMs: number, nowMs: number): PlaySessionReport | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const input = raw as Record<string, unknown>;
  const {sessionId, minecraftVersion, loader, startedAtMs, playedSeconds, serverAddress} = input;
  if (typeof sessionId !== 'string' || !/^[0-9a-f]{32}$/.test(sessionId)) return null;
  // Releases only, such as 1.8.9 or 26.1. Maple starts nothing else.
  if (typeof minecraftVersion !== 'string' || !/^\d{1,2}\.\d{1,2}(\.\d{1,2})?$/.test(minecraftVersion)) return null;
  if (loader !== 'vanilla' && loader !== 'fabric') return null;
  if (typeof startedAtMs !== 'number' || !Number.isFinite(startedAtMs)) return null;
  if (typeof playedSeconds !== 'number' || !Number.isFinite(playedSeconds) || playedSeconds < 0) return null;
  const claimed = Math.round(startedAtMs + clockOffsetMs);
  if (claimed < nowMs - MAX_AGE_MS || claimed > nowMs + CLOCK_TOLERANCE_MS) return null;
  const start = Math.min(claimed, nowMs);
  return {
    sessionId,
    minecraftVersion,
    loader,
    startedAtMs: start,
    // Nobody can have played longer than the time since they started.
    playedSeconds: Math.min(Math.floor(playedSeconds), MAX_SESSION_SECONDS, Math.floor((nowMs - start) / 1000)),
    ended: input.ended === true,
    serverAddress:
      typeof serverAddress === 'string' && /^[A-Za-z0-9._:-]{1,255}$/.test(serverAddress)
        ? serverAddress.toLowerCase()
        : null,
  };
}

/**
 * Stores the sessions of one player. `minecraftUuid` must come from a verified access token, never from what the launcher sent.
 * Answers with the ids that are settled, so that the launcher can forget them.
 */
export async function recordPlaySessions(
  db: MapleDatabase,
  minecraftUuid: string,
  reports: PlaySessionReport[],
  nowMs = Date.now(),
): Promise<string[]> {
  if (reports.length === 0) return [];
  // The server someone plays on follows their presence choice: "nobody" means that it is not stored at all.
  const keepServer = (await getSocialPrivacySettings(db, minecraftUuid)).presencePolicy !== 'nobody';
  const nowIso = iso(nowMs);
  return db.transaction(async (tx) => {
    if (tx.dialect === 'postgres') {
      // Two launchers of one player report one after the other, or overlapping time could count twice.
      await tx.execute(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`playtime:${minecraftUuid}`]);
    }
    const settled: string[] = [];
    let changedFrom = Infinity;
    for (const report of [...reports].sort((a, b) => a.startedAtMs - b.startedAtMs)) {
      const known = await tx.queryOne<SessionRow>(
        `SELECT * FROM maple_play_sessions WHERE minecraft_uuid = $1 AND session_id = $2`,
        [minecraftUuid, report.sessionId],
      );
      const server = keepServer ? report.serverAddress : null;
      if (!known) {
        const today = await tx.queryOne<{cnt: number | string}>(
          `SELECT COUNT(*) AS cnt FROM maple_play_sessions WHERE minecraft_uuid = $1 AND created_at > $2`,
          [minecraftUuid, iso(nowMs - DAY_MS)],
        );
        if (Number(today?.cnt ?? 0) >= MAX_NEW_SESSIONS_PER_DAY) continue;
        await tx.execute(
          `INSERT INTO maple_play_sessions (
             minecraft_uuid, session_id, minecraft_version, loader, started_at, played_until, played_seconds, counted_seconds,
             ended, server_address, reported_at, created_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8, $9, $10, $10)`,
          [
            minecraftUuid,
            report.sessionId,
            report.minecraftVersion,
            report.loader,
            iso(report.startedAtMs),
            iso(report.startedAtMs + report.playedSeconds * 1000),
            report.playedSeconds,
            report.ended ? 1 : 0,
            server,
            nowIso,
          ],
        );
        changedFrom = Math.min(changedFrom, report.startedAtMs);
      } else {
        // The first report fixes the start. Time only grows, so an old report that arrives late takes nothing away.
        const startMs = Date.parse(known.started_at);
        const seconds = Math.max(
          Number(known.played_seconds),
          Math.min(report.playedSeconds, Math.floor((nowMs - startMs) / 1000)),
        );
        await tx.execute(
          `UPDATE maple_play_sessions
           SET played_seconds = $3, played_until = $4, ended = $5, server_address = $6, reported_at = $7
           WHERE minecraft_uuid = $1 AND session_id = $2`,
          [
            minecraftUuid,
            report.sessionId,
            seconds,
            iso(startMs + seconds * 1000),
            report.ended || Number(known.ended) === 1 ? 1 : 0,
            keepServer ? (server ?? known.server_address) : null,
            nowIso,
          ],
        );
        changedFrom = Math.min(changedFrom, startMs);
      }
      settled.push(report.sessionId);
    }
    if (Number.isFinite(changedFrom)) await countEachMinuteOnce(tx, minecraftUuid, iso(changedFrom));
    return settled;
  });
}

/** When two sessions overlap, the shared time belongs to the one that started first. */
async function countEachMinuteOnce(tx: SqlExecutor, minecraftUuid: string, fromIso: string): Promise<void> {
  // A session lasts a day at most, so nothing older can reach into the changed ones.
  const rows = await tx.queryAll<SessionRow>(
    `SELECT * FROM maple_play_sessions
     WHERE minecraft_uuid = $1 AND started_at >= $2
     ORDER BY started_at, session_id`,
    [minecraftUuid, iso(Date.parse(fromIso) - MAX_SESSION_SECONDS * 1000)],
  );
  let countedUntil = 0;
  for (const row of rows) {
    const start = Date.parse(row.started_at);
    const end = Date.parse(row.played_until);
    const seconds = Math.max(0, Math.floor((end - Math.max(start, countedUntil)) / 1000));
    countedUntil = Math.max(countedUntil, end);
    if (row.started_at >= fromIso && seconds !== Number(row.counted_seconds)) {
      await tx.execute(
        `UPDATE maple_play_sessions SET counted_seconds = $3 WHERE minecraft_uuid = $1 AND session_id = $2`,
        [minecraftUuid, row.session_id, seconds],
      );
    }
  }
}

export async function getPlaytimeSummary(
  db: MapleDatabase,
  minecraftUuid: string,
  nowMs = Date.now(),
): Promise<PlaytimeSummaryDto> {
  const [totals, versions, recent, lastServer, days] = await Promise.all([
    db.queryOne<{total: number | string | null; week: number | string | null; cnt: number | string; since: string | null}>(
      `SELECT SUM(counted_seconds) AS total,
              SUM(CASE WHEN started_at >= $2 THEN counted_seconds ELSE 0 END) AS week,
              COUNT(*) AS cnt, MIN(started_at) AS since
       FROM maple_play_sessions WHERE minecraft_uuid = $1`,
      [minecraftUuid, iso(nowMs - 7 * DAY_MS)],
    ),
    db.queryAll<{minecraft_version: string; seconds: number | string}>(
      `SELECT minecraft_version, SUM(counted_seconds) AS seconds
       FROM maple_play_sessions WHERE minecraft_uuid = $1
       GROUP BY minecraft_version ORDER BY 2 DESC, 1`,
      [minecraftUuid],
    ),
    db.queryAll<SessionRow>(
      `SELECT * FROM maple_play_sessions WHERE minecraft_uuid = $1
       ORDER BY started_at DESC, session_id LIMIT ${RECENT_SESSIONS}`,
      [minecraftUuid],
    ),
    db.queryOne<{server_address: string}>(
      `SELECT server_address FROM maple_play_sessions
       WHERE minecraft_uuid = $1 AND server_address IS NOT NULL
       ORDER BY started_at DESC LIMIT 1`,
      [minecraftUuid],
    ),
    db.queryAll<{date: string; seconds: number | string}>(
      `SELECT SUBSTR(started_at, 1, 10) AS date, SUM(counted_seconds) AS seconds
       FROM maple_play_sessions WHERE minecraft_uuid = $1 AND started_at >= $2
       GROUP BY SUBSTR(started_at, 1, 10) ORDER BY 1`,
      [minecraftUuid, iso(nowMs - HISTORY_DAYS * DAY_MS)],
    ),
  ]);
  const isPlaying = (row: SessionRow) => Number(row.ended) === 0 && nowMs - Date.parse(row.reported_at) < PLAYTIME_OPEN_MS;
  const latest = recent[0];
  return {
    totalSeconds: Number(totals?.total ?? 0),
    last7DaysSeconds: Number(totals?.week ?? 0),
    sessionCount: Number(totals?.cnt ?? 0),
    trackedSinceIso: totals?.since ?? null,
    lastPlayedAtIso: latest?.played_until ?? null,
    lastPlayedVersion: latest?.minecraft_version ?? null,
    lastServerAddress: lastServer?.server_address ?? null,
    playingNow: recent.some(isPlaying),
    days: days.map((row) => ({date: row.date, seconds: Number(row.seconds)})),
    versions: versions.map((row) => ({minecraftVersion: row.minecraft_version, seconds: Number(row.seconds)})),
    recentSessions: recent.map((row) => ({
      sessionId: row.session_id,
      minecraftVersion: row.minecraft_version,
      loader: row.loader,
      startedAtIso: row.started_at,
      seconds: Number(row.counted_seconds),
      playing: isPlaying(row),
      serverAddress: row.server_address,
    })),
  };
}

export async function deletePlaytime(exec: SqlExecutor, minecraftUuid: string): Promise<void> {
  await exec.execute(`DELETE FROM maple_play_sessions WHERE minecraft_uuid = $1`, [minecraftUuid]);
}
