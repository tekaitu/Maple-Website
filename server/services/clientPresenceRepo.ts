import type {MapleDatabase} from '../db/client.ts';
import {normalizeMinecraftUuid} from './minecraftOAuth.ts';

/**
 * Who is in Minecraft with Maple Client right now.
 *
 * This is separate from the friends presence in socialRepo.ts on purpose: it answers yes or no about a Minecraft UUID, for every
 * Maple player and not only for friends, so it holds nothing else. There is no server address, no name and no "last seen".
 * One row is one running game. A player is active while at least one of their rows has not expired.
 */

/** How often the client should report. */
export const CLIENT_PRESENCE_HEARTBEAT_SECONDS = 40;
/** Two missed reports are forgiven. After that a player whose game or computer crashed counts as gone. */
export const CLIENT_PRESENCE_TTL_MS = 100 * 1000;
export const MAX_CLIENT_PRESENCE_LOOKUP = 50;
const MAX_SESSIONS_PER_PLAYER = 5;
/** One report in this many also deletes what players who never came back left behind. */
const SWEEP_ONE_IN = 50;

export function normalizePresenceSessionId(raw: unknown): string | null {
  return typeof raw === 'string' && /^[0-9a-f]{32}$/.test(raw) ? raw : null;
}

/** `minecraftUuid` must come from a verified access token, never from what the client sent. */
export async function reportClientPresence(
  db: MapleDatabase,
  minecraftUuid: string,
  sessionId: string,
  nowMs = Date.now(),
  random: () => number = Math.random,
): Promise<{expiresAtIso: string}> {
  const nowIso = new Date(nowMs).toISOString();
  const expiresAtIso = new Date(nowMs + CLIENT_PRESENCE_TTL_MS).toISOString();
  await db.execute(
    `INSERT INTO maple_client_presence (minecraft_uuid, session_id, expires_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (minecraft_uuid, session_id) DO UPDATE SET expires_at = EXCLUDED.expires_at`,
    [minecraftUuid, sessionId, expiresAtIso],
  );
  // A player can't fill the table: only their newest sessions stay.
  await db.execute(
    `DELETE FROM maple_client_presence
     WHERE minecraft_uuid = $1 AND session_id <> $2 AND (expires_at <= $3 OR session_id NOT IN (
       SELECT session_id FROM maple_client_presence WHERE minecraft_uuid = $1 ORDER BY expires_at DESC LIMIT ${MAX_SESSIONS_PER_PLAYER}
     ))`,
    [minecraftUuid, sessionId, nowIso],
  );
  if (random() * SWEEP_ONE_IN < 1) {
    await db.execute(`DELETE FROM maple_client_presence WHERE expires_at <= $1`, [nowIso]);
  }
  return {expiresAtIso};
}

/** The other sessions of the player stay. */
export async function endClientPresence(db: MapleDatabase, minecraftUuid: string, sessionId: string): Promise<void> {
  await db.execute(`DELETE FROM maple_client_presence WHERE minecraft_uuid = $1 AND session_id = $2`, [
    minecraftUuid,
    sessionId,
  ]);
}

/** Those of the given players who are in game with Maple now. One query for the whole batch. */
export async function listActiveClientUuids(
  db: MapleDatabase,
  rawUuids: unknown[],
  nowMs = Date.now(),
): Promise<string[]> {
  const uuids = Array.from(
    new Set(
      rawUuids
        .filter((uuid): uuid is string => typeof uuid === 'string')
        .map((uuid) => normalizeMinecraftUuid(uuid))
        .filter((uuid) => /^[0-9a-f]{32}$/.test(uuid)),
    ),
  ).slice(0, MAX_CLIENT_PRESENCE_LOOKUP);
  if (uuids.length === 0) return [];
  const rows = await db.queryAll<{minecraft_uuid: string}>(
    `SELECT DISTINCT minecraft_uuid FROM maple_client_presence
     WHERE expires_at > $1 AND minecraft_uuid IN (${uuids.map((_, index) => `$${index + 2}`).join(', ')})`,
    [new Date(nowMs).toISOString(), ...uuids],
  );
  return rows.map((row) => row.minecraft_uuid);
}
