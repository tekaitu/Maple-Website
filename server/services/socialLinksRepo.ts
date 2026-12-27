import crypto from 'node:crypto';
import type {MapleDatabase} from '../db/client.ts';
import type {SocialPlatformId, UserSocialLinkDto} from '../../shared/socialLinks.ts';

interface UserSocialLinkRow extends Record<string, unknown> {
  id: string;
  user_id: string;
  platform: string;
  handle: string;
  profile_url: string;
  created_at: string;
  updated_at: string;
}

export async function listUserSocialLinks(
  db: MapleDatabase,
  userId: string,
): Promise<UserSocialLinkDto[]> {
  const rows = await db.queryAll<UserSocialLinkRow>(
    `SELECT id, user_id, platform, handle, profile_url, created_at, updated_at
     FROM user_social_links
     WHERE user_id = $1
     ORDER BY platform ASC`,
    [userId],
  );
  return rows.map((row) => ({
    platform: row.platform as SocialPlatformId,
    handle: row.handle,
    profileUrl: row.profile_url,
    updatedAtIso: row.updated_at,
  }));
}

export async function upsertUserSocialLink(
  db: MapleDatabase,
  input: {
    userId: string;
    platform: SocialPlatformId;
    handle: string;
    profileUrl: string;
  },
): Promise<UserSocialLinkDto> {
  const nowIso = new Date().toISOString();
  const existing = await db.queryOne<{id: string}>(
    `SELECT id FROM user_social_links WHERE user_id = $1 AND platform = $2 LIMIT 1`,
    [input.userId, input.platform],
  );

  if (existing) {
    await db.execute(
      `UPDATE user_social_links
       SET handle = $1, profile_url = $2, updated_at = $3
       WHERE id = $4`,
      [input.handle, input.profileUrl, nowIso, existing.id],
    );
  } else {
    const id = `soc_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    await db.execute(
      `INSERT INTO user_social_links (id, user_id, platform, handle, profile_url, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, input.userId, input.platform, input.handle, input.profileUrl, nowIso, nowIso],
    );
  }

  return {
    platform: input.platform,
    handle: input.handle,
    profileUrl: input.profileUrl,
    updatedAtIso: nowIso,
  };
}

export async function deleteUserSocialLink(
  db: MapleDatabase,
  userId: string,
  platform: SocialPlatformId,
): Promise<boolean> {
  const existing = await db.queryOne<{id: string}>(
    `SELECT id FROM user_social_links WHERE user_id = $1 AND platform = $2 LIMIT 1`,
    [userId, platform],
  );
  if (!existing) return false;
  await db.execute(
    `DELETE FROM user_social_links WHERE id = $1 AND user_id = $2`,
    [existing.id, userId],
  );
  return true;
}
