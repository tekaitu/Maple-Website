import crypto from 'node:crypto';
import type {MapleDatabase} from '../db/client.ts';
import {getAccountViewByUserId} from './accountRepo.ts';
import type {AccountView} from './accountRepo.ts';
import type {DiscordGuildJoinStatus} from './discordOAuth.ts';
import {generateRandomToken, sha256Hex} from '../utils/crypto.ts';

export const DISCORD_BOT_LINK_SESSION_TTL_MS = 10 * 60 * 1000;

type BotLinkSessionRow = {
  id: string;
  token_hash: string;
  discord_user_id: string;
  discord_username: string;
  discord_global_name: string;
  discord_avatar_url: string | null;
  guild_id: string | null;
  guild_member_verified: number | boolean;
  expires_at: string;
  consumed_at: string | null;
  consumed_by_user_id: string | null;
  created_at: string;
};

type SnapshotQueryRow = {
  user_id: string;
  handle: string;
  email_verified: number | boolean;
  role: string;
  account_status: string;
  beta_access: number | boolean;
  maple_plus: number | boolean | null;
  maple_plus_expires_at: string | null;
  shards_balance: number;
  pending_shards_balance: number;
  user_created_at: string;
  discord_user_id: string;
  discord_username: string;
  discord_global_name: string;
  discord_avatar_url: string | null;
  discord_linked_at: string;
  guild_member_verified: number | boolean;
  guilds_join_authorized: number | boolean;
  guild_join_status: string;
  minecraft_username: string | null;
  minecraft_uuid: string | null;
  minecraft_verified: number | boolean | null;
};

type RewardPaymentRow = {
  id: string;
  bundle_id: string;
  bundle_name: string;
  shards_amount: number;
  provider: string;
  status: string;
  shards_credited: number | boolean;
  notes: string | null;
  created_at: string;
};

export interface DiscordBotLinkSessionInspection {
  discordUserId: string;
  discordUsername: string;
  discordGlobalName: string;
  discordAvatarUrl: string | null;
  guildMemberVerified: boolean;
  expiresAtIso: string;
  alreadyLinkedToCurrentUser: boolean;
  alreadyLinkedToAnotherAccount: boolean;
  currentAccountHasDifferentDiscord: boolean;
}

export interface DiscordLinkedAccountSnapshot {
  userId: string;
  handle: string;
  emailVerified: boolean;
  role: 'player' | 'moderator' | 'staff' | 'admin';
  accountStatus: 'active' | 'suspended' | 'banned';
  betaAccess: boolean;
  maplePlusActive: boolean;
  maplePlusExpiresAtIso: string | null;
  shardsBalance: number;
  pendingShardsBalance: number;
  userCreatedAtIso: string;
  discordUserId: string;
  discordUsername: string;
  discordGlobalName: string;
  discordAvatarUrl: string | null;
  discordLinkedAtIso: string;
  guildMemberVerified: boolean;
  guildsJoinAuthorized: boolean;
  guildJoinStatus: DiscordGuildJoinStatus;
  minecraftUsername: string | null;
  minecraftUuid: string | null;
  minecraftVerified: boolean;
}

export interface DiscordLinkedRewardGrant {
  id: string;
  bundleId: string;
  bundleName: string;
  shardsAmount: number;
  provider: string;
  status: string;
  shardsCredited: boolean;
  notes: string | null;
  createdAtIso: string;
}

export interface DiscordEligibleRewardItem {
  title: string;
  status: 'unlocked' | 'active' | 'pending_link';
  detail: string;
}

export interface DiscordLinkedRewardsSnapshot {
  account: DiscordLinkedAccountSnapshot;
  recentCredits: DiscordLinkedRewardGrant[];
  eligibleRewards: DiscordEligibleRewardItem[];
}

function toBool(value: number | boolean | null | undefined): boolean {
  return value === true || value === 1;
}

function normalizeGuildJoinStatus(
  raw: string | null | undefined,
  guildMemberVerified: boolean,
): DiscordGuildJoinStatus {
  if (
    raw === 'joined' ||
    raw === 'already_member' ||
    raw === 'authorization_required' ||
    raw === 'failed'
  ) {
    return raw;
  }
  return guildMemberVerified ? 'already_member' : 'authorization_required';
}

function normalizeRole(raw: string | undefined): DiscordLinkedAccountSnapshot['role'] {
  if (raw === 'admin' || raw === 'staff' || raw === 'moderator') return raw;
  return 'player';
}

function normalizeStatus(raw: string | undefined): DiscordLinkedAccountSnapshot['accountStatus'] {
  if (raw === 'suspended' || raw === 'banned') return raw;
  return 'active';
}

export async function createDiscordBotLinkSession(
  db: MapleDatabase,
  params: {
    discordUserId: string;
    username: string;
    globalName: string;
    avatarUrl: string | null;
    guildId: string | null;
    guildMemberVerified: boolean;
    ttlMs?: number;
  },
): Promise<{token: string; expiresAtIso: string}> {
  const token = generateRandomToken(32);
  const now = new Date();
  const nowIso = now.toISOString();
  const ttlMs = params.ttlMs ?? DISCORD_BOT_LINK_SESSION_TTL_MS;
  const expiresAtIso = new Date(now.getTime() + ttlMs).toISOString();
  const id = `dbl_${crypto.randomUUID().replace(/-/g, '')}`;

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE discord_bot_link_sessions
       SET expires_at = $1
       WHERE discord_user_id = $2 AND consumed_at IS NULL AND expires_at > $1`,
      [nowIso, params.discordUserId],
    );

    await tx.execute(
      `INSERT INTO discord_bot_link_sessions (
         id, token_hash, discord_user_id, discord_username, discord_global_name,
         discord_avatar_url, guild_id, guild_member_verified, expires_at,
         consumed_at, consumed_by_user_id, created_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NULL, NULL, $10)`,
      [
        id,
        sha256Hex(token),
        params.discordUserId,
        params.username,
        params.globalName,
        params.avatarUrl,
        params.guildId,
        params.guildMemberVerified ? 1 : 0,
        expiresAtIso,
        nowIso,
      ],
    );
  });

  return {token, expiresAtIso};
}

export async function inspectDiscordBotLinkSession(
  db: MapleDatabase,
  token: string,
  currentSessionUserId: string | null,
): Promise<
  | {ok: true; session: DiscordBotLinkSessionInspection}
  | {ok: false; status: number; error: string}
> {
  const trimmed = token.trim();
  if (trimmed.length < 20) {
    return {ok: false, status: 400, error: 'Invalid Discord linking session token.'};
  }

  const row = await db.queryOne<BotLinkSessionRow>(
    `SELECT * FROM discord_bot_link_sessions WHERE token_hash = $1`,
    [sha256Hex(trimmed)],
  );
  if (!row) {
    return {
      ok: false,
      status: 404,
      error: 'Discord linking session was not found. Run /link in Discord for a fresh link.',
    };
  }
  if (row.consumed_at) {
    return {
      ok: false,
      status: 410,
      error: 'This Discord linking session has already been used. Run /link again if needed.',
    };
  }
  if (Date.parse(row.expires_at) <= Date.now()) {
    return {
      ok: false,
      status: 410,
      error: 'This Discord linking session expired. Run /link in Discord for a new link.',
    };
  }

  const discordOwner = await db.queryOne<{user_id: string}>(
    `SELECT user_id FROM linked_discord_identities WHERE discord_user_id = $1`,
    [row.discord_user_id],
  );
  const currentUserDiscord = currentSessionUserId
    ? await db.queryOne<{discord_user_id: string}>(
        `SELECT discord_user_id FROM linked_discord_identities WHERE user_id = $1`,
        [currentSessionUserId],
      )
    : null;

  const alreadyLinkedToCurrentUser = Boolean(
    currentSessionUserId && discordOwner && discordOwner.user_id === currentSessionUserId,
  );
  const alreadyLinkedToAnotherAccount = Boolean(
    discordOwner && (!currentSessionUserId || discordOwner.user_id !== currentSessionUserId),
  );
  const currentAccountHasDifferentDiscord = Boolean(
    currentUserDiscord && currentUserDiscord.discord_user_id !== row.discord_user_id,
  );

  return {
    ok: true,
    session: {
      discordUserId: row.discord_user_id,
      discordUsername: row.discord_username,
      discordGlobalName: row.discord_global_name,
      discordAvatarUrl: row.discord_avatar_url,
      guildMemberVerified: toBool(row.guild_member_verified),
      expiresAtIso: row.expires_at,
      alreadyLinkedToCurrentUser,
      alreadyLinkedToAnotherAccount,
      currentAccountHasDifferentDiscord,
    },
  };
}

export async function completeDiscordBotLinkSession(
  db: MapleDatabase,
  params: {
    token: string;
    sessionUserId: string;
  },
): Promise<{ok: true; account: AccountView} | {ok: false; status: number; error: string}> {
  const trimmed = params.token.trim();
  if (trimmed.length < 20) {
    return {ok: false, status: 400, error: 'Invalid Discord linking session token.'};
  }

  const user = await db.queryOne<{id: string; account_status: string}>(
    `SELECT id, account_status FROM maple_users WHERE id = $1`,
    [params.sessionUserId],
  );
  if (!user) {
    return {ok: false, status: 404, error: 'Maple Account not found.'};
  }
  if (user.account_status !== 'active') {
    return {
      ok: false,
      status: 403,
      error: `Account linking is disabled because this Maple Account is ${user.account_status}.`,
    };
  }

  const tokenHash = sha256Hex(trimmed);
  const sessionRow = await db.queryOne<BotLinkSessionRow>(
    `SELECT * FROM discord_bot_link_sessions WHERE token_hash = $1`,
    [tokenHash],
  );
  if (!sessionRow) {
    return {
      ok: false,
      status: 404,
      error: 'Discord linking session not found. Run /link in Discord to start a new session.',
    };
  }
  if (sessionRow.consumed_at) {
    return {
      ok: false,
      status: 410,
      error: 'This Discord linking link was already used. Run /link in Discord for a new link.',
    };
  }
  if (Date.parse(sessionRow.expires_at) <= Date.now()) {
    return {
      ok: false,
      status: 410,
      error: 'This Discord linking session expired. Run /link in Discord to generate a fresh one.',
    };
  }

  const existingDiscordLink = await db.queryOne<{user_id: string}>(
    `SELECT user_id FROM linked_discord_identities WHERE discord_user_id = $1`,
    [sessionRow.discord_user_id],
  );
  const existingDiscordAuth = await db.queryOne<{user_id: string}>(
    `SELECT user_id FROM auth_identities WHERE provider = 'discord' AND provider_subject = $1`,
    [sessionRow.discord_user_id],
  );
  const existingOwnerId = existingDiscordLink?.user_id ?? existingDiscordAuth?.user_id ?? null;

  if (existingOwnerId && existingOwnerId !== params.sessionUserId) {
    return {
      ok: false,
      status: 409,
      error:
        'This Discord account is already linked to a different Maple Account. Run /unlink inside Discord first if you own it.',
    };
  }

  const currentUserDiscord = await db.queryOne<{
    id: string;
    discord_user_id: string;
    guild_member_verified: number | boolean;
    guilds_join_authorized: number | boolean;
    guild_join_status: string;
  }>(
    `SELECT id, discord_user_id, guild_member_verified, guilds_join_authorized, guild_join_status
     FROM linked_discord_identities
     WHERE user_id = $1`,
    [params.sessionUserId],
  );

  if (currentUserDiscord && currentUserDiscord.discord_user_id !== sessionRow.discord_user_id) {
    return {
      ok: false,
      status: 409,
      error:
        'Your Maple Account already has a different Discord account connected. Disconnect it first before linking another.',
    };
  }

  const nowIso = new Date().toISOString();
  const sessionGuildVerified = toBool(sessionRow.guild_member_verified);
  const mergedGuildVerified =
    sessionGuildVerified || toBool(currentUserDiscord?.guild_member_verified) ? 1 : 0;
  const mergedGuildJoinAuth = toBool(currentUserDiscord?.guilds_join_authorized) ? 1 : 0;
  const mergedGuildJoinStatus: DiscordGuildJoinStatus =
    mergedGuildVerified === 1
      ? currentUserDiscord?.guild_join_status === 'joined'
        ? 'joined'
        : 'already_member'
      : normalizeGuildJoinStatus(currentUserDiscord?.guild_join_status, false);

  try {
    await db.transaction(async (tx) => {
      const consumed = await tx.execute(
        `UPDATE discord_bot_link_sessions
         SET consumed_at = $1, consumed_by_user_id = $2
         WHERE token_hash = $3 AND consumed_at IS NULL AND expires_at > $1`,
        [nowIso, params.sessionUserId, tokenHash],
      );
      if (consumed.rowCount !== 1) {
        throw new Error('SESSION_ALREADY_CONSUMED');
      }

      if (currentUserDiscord) {
        await tx.execute(
          `UPDATE linked_discord_identities
           SET username = $1,
               global_name = $2,
               avatar_url = $3,
               guild_member_verified = $4,
               guilds_join_authorized = $5,
               guild_join_status = $6,
               guild_join_error = NULL,
               guild_join_updated_at = $7,
               updated_at = $8
           WHERE user_id = $9`,
          [
            sessionRow.discord_username,
            sessionRow.discord_global_name,
            sessionRow.discord_avatar_url,
            mergedGuildVerified,
            mergedGuildJoinAuth,
            mergedGuildJoinStatus,
            nowIso,
            nowIso,
            params.sessionUserId,
          ],
        );
      } else {
        await tx.execute(
          `INSERT INTO linked_discord_identities (
             id, user_id, discord_user_id, username, global_name, avatar_url,
             guild_member_verified, guilds_join_authorized, guild_join_status,
             guild_join_error, guild_join_updated_at, linked_at, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NULL, $10, $11, $12)`,
          [
            `dsc_${crypto.randomUUID().replace(/-/g, '')}`,
            params.sessionUserId,
            sessionRow.discord_user_id,
            sessionRow.discord_username,
            sessionRow.discord_global_name,
            sessionRow.discord_avatar_url,
            mergedGuildVerified,
            mergedGuildJoinAuth,
            mergedGuildJoinStatus,
            nowIso,
            nowIso,
            nowIso,
          ],
        );
      }
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'SESSION_ALREADY_CONSUMED') {
      return {
        ok: false,
        status: 410,
        error: 'This Discord linking session expired or was already consumed.',
      };
    }
    throw err;
  }

  const account = await getAccountViewByUserId(db, params.sessionUserId);
  if (!account) {
    return {ok: false, status: 404, error: 'Maple Account not found.'};
  }
  return {ok: true, account};
}

export async function getDiscordLinkedAccountSnapshot(
  db: MapleDatabase,
  discordUserId: string,
): Promise<DiscordLinkedAccountSnapshot | null> {
  const row = await db.queryOne<SnapshotQueryRow>(
    `SELECT
       u.id AS user_id,
       u.handle AS handle,
       u.email_verified AS email_verified,
       u.role AS role,
       u.account_status AS account_status,
       COALESCE(me.beta_access, 0) AS beta_access,
       me.maple_plus AS maple_plus,
       me.maple_plus_expires_at AS maple_plus_expires_at,
       COALESCE(me.shards_balance, 0) AS shards_balance,
       COALESCE(me.pending_shards_balance, 0) AS pending_shards_balance,
       u.created_at AS user_created_at,
       d.discord_user_id AS discord_user_id,
       d.username AS discord_username,
       d.global_name AS discord_global_name,
       d.avatar_url AS discord_avatar_url,
       d.linked_at AS discord_linked_at,
       d.guild_member_verified AS guild_member_verified,
       d.guilds_join_authorized AS guilds_join_authorized,
       d.guild_join_status AS guild_join_status,
       m.current_username AS minecraft_username,
       m.minecraft_uuid AS minecraft_uuid,
       m.ownership_verified AS minecraft_verified
     FROM linked_discord_identities d
     INNER JOIN maple_users u ON u.id = d.user_id
     LEFT JOIN linked_minecraft_identities m ON m.user_id = u.id
     LEFT JOIN minecraft_entitlements me ON me.minecraft_uuid = m.minecraft_uuid AND m.ownership_verified = 1
     WHERE d.discord_user_id = $1`,
    [discordUserId],
  );

  if (!row) return null;

  const guildMemberVerified = toBool(row.guild_member_verified);
  const minecraftVerified = Boolean(row.minecraft_username && toBool(row.minecraft_verified));
  const maplePlusExpiresAtIso = minecraftVerified ? (row.maple_plus_expires_at ?? null) : null;
  const maplePlusActive = Boolean(
    minecraftVerified &&
      toBool(row.maple_plus) &&
      (!maplePlusExpiresAtIso || Date.parse(maplePlusExpiresAtIso) > Date.now()),
  );
  return {
    userId: row.user_id,
    handle: row.handle,
    emailVerified: toBool(row.email_verified),
    role: normalizeRole(row.role),
    accountStatus: normalizeStatus(row.account_status),
    betaAccess: minecraftVerified && toBool(row.beta_access),
    maplePlusActive,
    maplePlusExpiresAtIso: maplePlusActive ? maplePlusExpiresAtIso : null,
    shardsBalance: minecraftVerified ? Number(row.shards_balance ?? 0) : 0,
    pendingShardsBalance: minecraftVerified ? Number(row.pending_shards_balance ?? 0) : 0,
    userCreatedAtIso: row.user_created_at,
    discordUserId: row.discord_user_id,
    discordUsername: row.discord_username,
    discordGlobalName: row.discord_global_name,
    discordAvatarUrl: row.discord_avatar_url,
    discordLinkedAtIso: row.discord_linked_at,
    guildMemberVerified,
    guildsJoinAuthorized: toBool(row.guilds_join_authorized),
    guildJoinStatus: normalizeGuildJoinStatus(row.guild_join_status, guildMemberVerified),
    minecraftUsername: row.minecraft_username ?? null,
    minecraftUuid: row.minecraft_uuid ?? null,
    minecraftVerified,
  };
}

export async function markDiscordGuildMemberVerified(
  db: MapleDatabase,
  discordUserId: string,
): Promise<void> {
  const nowIso = new Date().toISOString();
  await db.execute(
    `UPDATE linked_discord_identities
     SET guild_member_verified = 1,
         guild_join_status = CASE WHEN guild_join_status = 'joined' THEN 'joined' ELSE 'already_member' END,
         guild_join_error = NULL,
         guild_join_updated_at = $1,
         updated_at = $1
     WHERE discord_user_id = $2`,
    [nowIso, discordUserId],
  );
}

export async function getDiscordLinkedRewardsSnapshot(
  db: MapleDatabase,
  discordUserId: string,
): Promise<DiscordLinkedRewardsSnapshot | null> {
  const account = await getDiscordLinkedAccountSnapshot(db, discordUserId);
  if (!account) return null;

  const paymentRows =
    account.minecraftVerified && account.minecraftUuid
      ? await db.queryAll<RewardPaymentRow>(
          `SELECT id, bundle_id, bundle_name, shards_amount, provider, status, shards_credited, notes, created_at
           FROM payment_records
           WHERE minecraft_uuid = $1 AND status = 'completed'
           ORDER BY created_at DESC
           LIMIT 5`,
          [account.minecraftUuid.trim().toLowerCase().replace(/-/g, '')],
        )
      : [];

  const recentCredits: DiscordLinkedRewardGrant[] = paymentRows.map((row) => ({
    id: row.id,
    bundleId: row.bundle_id,
    bundleName: row.bundle_name,
    shardsAmount: Number(row.shards_amount ?? 0),
    provider: row.provider,
    status: row.status,
    shardsCredited: toBool(row.shards_credited),
    notes: row.notes,
    createdAtIso: row.created_at,
  }));

  const eligibleRewards: DiscordEligibleRewardItem[] = [
    {
      title: 'Discord Account & Guild Sync',
      status: account.guildMemberVerified ? 'unlocked' : 'active',
      detail: account.guildMemberVerified
        ? 'Verified Maple Discord member — synced for guild drops and announcements.'
        : 'Discord linked — run /verify inside the official Maple server to sync guild verification.',
    },
    {
      title: 'Minecraft Java Linked Perk',
      status: account.minecraftVerified ? 'unlocked' : 'pending_link',
      detail: account.minecraftVerified
        ? `Verified IGN: ${account.minecraftUsername} — eligible for in-client Maple Leaf's & cosmetics sync.`
        : 'Link your Microsoft / Minecraft Java account on mapleclient.net/account/minecraft to qualify.',
    },
    {
      title: 'Maple Closed Beta Access',
      status: account.betaAccess ? 'unlocked' : 'pending_link',
      detail: account.betaAccess
        ? 'Early build & Maple Client beta testing access is enabled on your account.'
        : 'Not enabled yet — keep an eye on official Discord events or staff waves.',
    },
    {
      title: 'Email Security Verification',
      status: account.emailVerified ? 'unlocked' : 'pending_link',
      detail: account.emailVerified
        ? "Verified Maple email — eligible for official event & Maple Leaf's notifications."
        : 'Verify your email in your Maple Account dashboard to receive reward alerts.',
    },
  ];

  return {
    account,
    recentCredits,
    eligibleRewards,
  };
}
