import crypto from 'node:crypto';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {unlinkDiscordIdentity} from './accountRepo.ts';
import {
  createDiscordBotLinkSession,
  getDiscordLinkedAccountSnapshot,
  getDiscordLinkedRewardsSnapshot,
  markDiscordGuildMemberVerified,
} from './discordBotRepo.ts';
import {removeMapleDiscordRoles, syncMapleDiscordRoles} from './discordOAuth.ts';
import {verifyDiscordBotLinkCode} from './staffRepo.ts';
import {
  getActiveShardsDiscount,
  MAPLE_SHARDS_BUNDLES,
  calculateDiscountedUsd,
  formatUsdPrice,
} from '../../src/data/platformCatalog.ts';

export const DISCORD_INTERACTION_TYPE = {
  PING: 1,
  APPLICATION_COMMAND: 2,
  MESSAGE_COMPONENT: 3,
} as const;

export const DISCORD_CALLBACK_TYPE = {
  PONG: 1,
  CHANNEL_MESSAGE_WITH_SOURCE: 4,
  UPDATE_MESSAGE: 7,
} as const;

export const DISCORD_EPHEMERAL_FLAG = 64;
const MAPLE_BRAND_COLOR = 0xe25303;
const MAPLE_SUCCESS_COLOR = 0x10b981;
const MAPLE_WARNING_COLOR = 0xf59e0b;
const MAPLE_DANGER_COLOR = 0xef4444;

const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
const DISCORD_SNOWFLAKE_REGEX = /^\d{15,22}$/;
const MAX_SIGNATURE_AGE_SECONDS = 300;

export interface DiscordSlashCommandOptionDefinition {
  name: string;
  description: string;
  type: number;
  required?: boolean;
  min_length?: number;
  max_length?: number;
}

export interface DiscordSlashCommandDefinition {
  name: string;
  description: string;
  type: 1;
  options?: DiscordSlashCommandOptionDefinition[];
}

export const DISCORD_SLASH_COMMANDS: DiscordSlashCommandDefinition[] = [
  {
    name: 'link',
    type: 1,
    description: 'Link your Discord account using a code from mapleclient.net or a private browser link.',
    options: [
      {
        name: 'code',
        description: 'Optional 10-minute code from mapleclient.net/account/discord (e.g. MPL-1A2B3C)',
        type: 3,
        required: false,
        min_length: 6,
        max_length: 32,
      },
    ],
  },
  {
    name: 'unlink',
    type: 1,
    description: 'Unlink your Discord account from your Maple Client profile (with confirmation).',
  },
  {
    name: 'profile',
    type: 1,
    description: 'View your linked Maple Account summary, balance, and verified connections.',
  },
  {
    name: 'rewards',
    type: 1,
    description: "View your verified Maple Leaf's balance, grants, and eligible account rewards.",
  },
  {
    name: 'verify',
    type: 1,
    description: 'Check whether your Discord, Maple Email, and Minecraft Java links are verified.',
  },
];

export interface DiscordInteractionUser {
  id: string;
  username: string;
  global_name?: string | null;
  avatar?: string | null;
}

export interface DiscordInteractionOption {
  name?: string;
  type?: number;
  value?: unknown;
  options?: DiscordInteractionOption[] | null;
}

export interface DiscordInteractionPayload {
  id?: string;
  type: number;
  guild_id?: string | null;
  member?: {
    user?: DiscordInteractionUser;
  } | null;
  user?: DiscordInteractionUser | null;
  data?: {
    id?: string;
    name?: string;
    custom_id?: string;
    component_type?: number;
    options?: DiscordInteractionOption[] | null;
  } | null;
}

export interface DiscordInteractionResponse {
  status: number;
  body: Record<string, unknown>;
}

export interface DiscordCommandRegistrationResult {
  ok: true;
  scope: 'guild' | 'global';
  endpoint: string;
  commandsCount: number;
  commandNames: string[];
}

export function verifyDiscordRequestSignature(params: {
  publicKeyHex: string | null | undefined;
  signatureHex: string | null | undefined;
  timestamp: string | null | undefined;
  rawBody: string;
  nowMs?: number;
}): boolean {
  const {publicKeyHex, signatureHex, timestamp, rawBody} = params;
  if (!publicKeyHex || !signatureHex || !timestamp) return false;

  const cleanPub = publicKeyHex.trim();
  const cleanSig = signatureHex.trim();
  const cleanTs = timestamp.trim();

  if (!/^[0-9a-f]{64}$/i.test(cleanPub)) return false;
  if (!/^[0-9a-f]{128}$/i.test(cleanSig)) return false;
  if (!/^\d{9,13}$/.test(cleanTs)) return false;

  const tsSeconds = Number.parseInt(cleanTs, 10);
  const nowSeconds = Math.floor((params.nowMs ?? Date.now()) / 1000);
  if (!Number.isFinite(tsSeconds) || Math.abs(nowSeconds - tsSeconds) > MAX_SIGNATURE_AGE_SECONDS) {
    return false;
  }

  try {
    const derKey = Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(cleanPub, 'hex')]);
    const keyObject = crypto.createPublicKey({
      key: derKey,
      format: 'der',
      type: 'spki',
    });
    return crypto.verify(
      null,
      Buffer.from(`${cleanTs}${rawBody}`, 'utf8'),
      keyObject,
      Buffer.from(cleanSig, 'hex'),
    );
  } catch {
    return false;
  }
}

function resolveDiscordAvatarUrl(user: DiscordInteractionUser): string {
  if (user.avatar) {
    const ext = user.avatar.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${encodeURIComponent(user.id)}/${encodeURIComponent(user.avatar)}.${ext}?size=128`;
  }
  const idx = Number((BigInt(user.id) >> 22n) % 6n);
  return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
}

function extractVerifiedInteractionUser(
  payload: DiscordInteractionPayload,
): {
  discordUserId: string;
  username: string;
  globalName: string;
  avatarUrl: string;
} | null {
  const rawUser = payload.member?.user ?? payload.user ?? null;
  if (!rawUser || typeof rawUser.id !== 'string' || !DISCORD_SNOWFLAKE_REGEX.test(rawUser.id)) {
    return null;
  }
  const username =
    typeof rawUser.username === 'string' && rawUser.username.trim()
      ? rawUser.username.trim()
      : `user_${rawUser.id}`;
  const globalName =
    typeof rawUser.global_name === 'string' && rawUser.global_name.trim()
      ? rawUser.global_name.trim()
      : username;

  return {
    discordUserId: rawUser.id,
    username,
    globalName,
    avatarUrl: resolveDiscordAvatarUrl(rawUser),
  };
}

function ephemeralMessage(
  embed: Record<string, unknown>,
  components?: Record<string, unknown>[],
  responseType: number = DISCORD_CALLBACK_TYPE.CHANNEL_MESSAGE_WITH_SOURCE,
): DiscordInteractionResponse {
  return {
    status: 200,
    body: {
      type: responseType,
      data: {
        flags: DISCORD_EPHEMERAL_FLAG,
        embeds: [embed],
        ...(components ? {components} : {}),
      },
    },
  };
}

function buildMapleFooter() {
  return {
    text: 'Maple Client · mapleclient.net',
  };
}

async function checkOfficialGuildMembership(
  config: ServerConfig,
  payload: DiscordInteractionPayload,
  discordUserId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean | null> {
  if (
    payload.guild_id &&
    payload.guild_id === config.discord.guildId &&
    payload.member?.user?.id === discordUserId
  ) {
    return true;
  }

  if (!config.discord.botToken || !config.discord.guildId) {
    return null;
  }

  try {
    const endpoint = `https://discord.com/api/v10/guilds/${encodeURIComponent(
      config.discord.guildId,
    )}/members/${encodeURIComponent(discordUserId)}`;
    const res = await fetchImpl(endpoint, {
      method: 'GET',
      headers: {
        Authorization: `Bot ${config.discord.botToken}`,
      },
      signal: AbortSignal.timeout(1500),
    });
    if (res.status === 200) return true;
    if (res.status === 404) return false;
    return null;
  } catch {
    return null;
  }
}

export async function handleDiscordInteraction(deps: {
  config: ServerConfig;
  db: MapleDatabase;
  payload: DiscordInteractionPayload;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<DiscordInteractionResponse> {
  const {config, db, payload} = deps;
  const appBaseUrl = (deps.baseUrl ?? config.appUrl).replace(/\/+$/, '');
  const fetchImpl = deps.fetchImpl ?? fetch;

  if (payload.type === DISCORD_INTERACTION_TYPE.PING) {
    return {
      status: 200,
      body: {type: DISCORD_CALLBACK_TYPE.PONG},
    };
  }

  const invoker = extractVerifiedInteractionUser(payload);
  if (!invoker) {
    return ephemeralMessage({
      title: 'Unable to Verify Discord Identity',
      description: 'Discord did not include a valid authenticated user ID on this interaction.',
      color: MAPLE_DANGER_COLOR,
      footer: buildMapleFooter(),
    });
  }

  if (payload.type === DISCORD_INTERACTION_TYPE.MESSAGE_COMPONENT) {
    const customId = payload.data?.custom_id ?? '';

    if (customId.startsWith('maple_unlink_cancel:')) {
      const expectedDiscordId = customId.split(':')[1] ?? '';
      if (invoker.discordUserId !== expectedDiscordId) {
        return ephemeralMessage({
          title: 'Action Not Permitted',
          description: 'You cannot interact with another user’s unlink confirmation.',
          color: MAPLE_DANGER_COLOR,
          footer: buildMapleFooter(),
        });
      }

      return ephemeralMessage(
        {
          title: 'Unlink Cancelled',
          description: 'No changes were made. Your Discord account remains linked to Maple Client.',
          color: MAPLE_BRAND_COLOR,
          footer: buildMapleFooter(),
        },
        [],
        DISCORD_CALLBACK_TYPE.UPDATE_MESSAGE,
      );
    }

    if (customId.startsWith('maple_unlink_confirm:')) {
      const parts = customId.split(':');
      const expectedDiscordId = parts[1] ?? '';
      const expectedMapleUserId = parts[2] ?? '';

      if (
        !DISCORD_SNOWFLAKE_REGEX.test(expectedDiscordId) ||
        invoker.discordUserId !== expectedDiscordId
      ) {
        return ephemeralMessage({
          title: 'Permission Denied',
          description: 'You can only unlink your own Discord account.',
          color: MAPLE_DANGER_COLOR,
          footer: buildMapleFooter(),
        });
      }

      const snapshot = await getDiscordLinkedAccountSnapshot(db, invoker.discordUserId);
      if (!snapshot || snapshot.userId !== expectedMapleUserId) {
        return ephemeralMessage(
          {
            title: 'Already Unlinked',
            description:
              'This Discord account is not currently linked to that Maple Account. Nothing was changed.',
            color: MAPLE_WARNING_COLOR,
            footer: buildMapleFooter(),
          },
          [],
          DISCORD_CALLBACK_TYPE.UPDATE_MESSAGE,
        );
      }

      const unlinked = await unlinkDiscordIdentity(db, snapshot.userId);
      if (!unlinked.ok) {
        return ephemeralMessage(
          {
            title: 'Could Not Unlink Discord Account',
            description: unlinked.error,
            color: MAPLE_DANGER_COLOR,
            footer: buildMapleFooter(),
          },
          [],
          DISCORD_CALLBACK_TYPE.UPDATE_MESSAGE,
        );
      }

      await removeMapleDiscordRoles(config, {
        discordUserId: invoker.discordUserId,
        removeDiscordLinked: true,
        removeMinecraftLinked: true,
        removeMaplePlus: true,
        fetchImpl,
      }).catch(() => null);

      return ephemeralMessage(
        {
          title: 'Discord Account Unlinked',
          description: `Your Discord account (**@${invoker.username}**) has been disconnected from Maple Account **@${snapshot.handle}**.`,
          color: MAPLE_SUCCESS_COLOR,
          footer: buildMapleFooter(),
          timestamp: new Date().toISOString(),
        },
        [],
        DISCORD_CALLBACK_TYPE.UPDATE_MESSAGE,
      );
    }

    return ephemeralMessage({
      title: 'Unknown Button Action',
      description: 'That interaction button is no longer recognized.',
      color: MAPLE_WARNING_COLOR,
      footer: buildMapleFooter(),
    });
  }

  if (payload.type !== DISCORD_INTERACTION_TYPE.APPLICATION_COMMAND) {
    return {
      status: 400,
      body: {error: 'Unsupported Discord interaction type.'},
    };
  }

  const commandName = (payload.data?.name ?? '').toLowerCase();

  if (commandName === 'link') {
    const guildMemberCheck = await checkOfficialGuildMembership(
      config,
      payload,
      invoker.discordUserId,
      fetchImpl,
    );

    const findStringOption = (
      options: DiscordInteractionOption[] | null | undefined,
      targetName: string,
    ): string => {
      if (!Array.isArray(options)) return '';
      for (const opt of options) {
        if ((opt.name ?? '').toLowerCase() === targetName && typeof opt.value === 'string') {
          return opt.value.trim();
        }
        if (Array.isArray(opt.options)) {
          const nested = findStringOption(opt.options, targetName);
          if (nested) return nested;
        }
      }
      return '';
    };
    const rawCode = findStringOption(payload.data?.options, 'code');

    if (rawCode) {
      const result = await verifyDiscordBotLinkCode(db, {
        code: rawCode,
        discordUserId: invoker.discordUserId,
        username: invoker.username,
        globalName: invoker.globalName,
        avatarUrl: invoker.avatarUrl,
        guildMemberVerified: guildMemberCheck === true,
      });

      if (!result.ok) {
        return ephemeralMessage({
          title: 'Could Not Link Discord Account',
          description: result.error,
          color: result.status === 409 ? MAPLE_WARNING_COLOR : MAPLE_DANGER_COLOR,
          footer: buildMapleFooter(),
          timestamp: new Date().toISOString(),
        });
      }

      const roleOutcome = await syncMapleDiscordRoles(db, config, result.userId, {
        fetchImpl,
        timeoutMs: 1500,
      }).catch(() => null);

      const syncedRoles: string[] = [];
      if (roleOutcome?.discordLinkedAssigned) syncedRoles.push('Discord Linked');
      if (roleOutcome?.minecraftLinkedAssigned) syncedRoles.push('Minecraft Linked');
      if (roleOutcome?.maplePlusAssigned) syncedRoles.push('Maple+');

      const roleLine =
        syncedRoles.length > 0
          ? roleOutcome?.errors.length
            ? `• **Roles Synced:** ${syncedRoles.join(', ')}\n• **Role Sync Warning:** ${roleOutcome.errors[0]}`
            : `• **Roles Synced:** ${syncedRoles.join(', ')}`
          : roleOutcome?.errors.length
            ? `• **Role Sync Warning:** ${roleOutcome.errors[0]} Make sure the bot has **Manage Roles** above the target roles.`
            : result.guildMemberVerified && roleOutcome && !roleOutcome.attempted
              ? '• **Role Sync:** Linked! No matching Discord roles found yet (create roles named **Discord Linked**, **Minecraft Linked**, **Maple+** or configure role IDs, then run `/verify`).'
              : result.guildMemberVerified
                ? '• **Server Status:** Verified Member'
                : '• **Server Status:** Run `/verify` inside the official Maple server to sync roles';

      return ephemeralMessage({
        title: 'Discord Account Linked',
        description: `Your Discord account (**@${invoker.username}**) is now linked to Maple Account **@${result.handle}**.\n\n${roleLine}`,
        color: MAPLE_SUCCESS_COLOR,
        thumbnail: {url: invoker.avatarUrl},
        footer: buildMapleFooter(),
        timestamp: new Date().toISOString(),
      });
    }

    const existing = await getDiscordLinkedAccountSnapshot(db, invoker.discordUserId);
    const session = await createDiscordBotLinkSession(db, {
      discordUserId: invoker.discordUserId,
      username: invoker.username,
      globalName: invoker.globalName,
      avatarUrl: invoker.avatarUrl,
      guildId: payload.guild_id ?? null,
      guildMemberVerified: guildMemberCheck === true,
    });

    const linkUrl = `${appBaseUrl}/account/discord?discord_link_session=${encodeURIComponent(
      session.token,
    )}`;
    const expiresUnix = Math.floor(Date.parse(session.expiresAtIso) / 1000);

    const statusLine = existing
      ? `Currently linked to **@${existing.handle}**. Opening this link allows re-verifying that connection.`
      : 'Sign in to your **Maple Client** account in the browser to confirm and bind this Discord identity.';

    return ephemeralMessage(
      {
        title: 'Link Your Maple Client Account',
        description: `${statusLine}\n\n• **Discord User:** @${invoker.username}\n• **Security:** Single-use private session bound strictly to your Discord ID\n• **Expires:** <t:${expiresUnix}:R>\n\nClick **Link Maple Account** below to finish linking securely.`,
        color: MAPLE_BRAND_COLOR,
        thumbnail: {url: invoker.avatarUrl},
        footer: buildMapleFooter(),
        timestamp: new Date().toISOString(),
      },
      [
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 5,
              label: 'Link Maple Account',
              url: linkUrl,
            },
          ],
        },
      ],
    );
  }

  if (commandName === 'unlink') {
    const snapshot = await getDiscordLinkedAccountSnapshot(db, invoker.discordUserId);
    if (!snapshot) {
      return ephemeralMessage({
        title: 'No Maple Account Linked',
        description:
          'Your Discord account is not currently linked to any Maple Client account. Use `/link` whenever you want to connect one.',
        color: MAPLE_WARNING_COLOR,
        footer: buildMapleFooter(),
      });
    }

    return ephemeralMessage(
      {
        title: 'Confirm Discord Account Unlink',
        description: `Are you sure you want to disconnect **@${invoker.username}** from Maple Account **@${snapshot.handle}**?\n\nYou can re-link anytime with \`/link\` or from \`mapleclient.net/account/discord\`.`,
        color: MAPLE_WARNING_COLOR,
        footer: buildMapleFooter(),
      },
      [
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 4,
              label: 'Confirm Unlink',
              custom_id: `maple_unlink_confirm:${invoker.discordUserId}:${snapshot.userId}`,
            },
            {
              type: 2,
              style: 2,
              label: 'Cancel',
              custom_id: `maple_unlink_cancel:${invoker.discordUserId}`,
            },
          ],
        },
      ],
    );
  }

  if (commandName === 'profile') {
    const snapshot = await getDiscordLinkedAccountSnapshot(db, invoker.discordUserId);
    if (!snapshot) {
      return ephemeralMessage({
        title: 'Maple Profile Not Linked',
        description:
          'No Maple Client account is linked to this Discord account yet. Run `/link` to connect your Maple Account and view your profile.',
        color: MAPLE_WARNING_COLOR,
        footer: buildMapleFooter(),
      });
    }

    return ephemeralMessage({
      title: `Maple Profile · ${snapshot.minecraftUsername ? `${snapshot.minecraftUsername} (@${snapshot.handle})` : `@${snapshot.handle}`}`,
      color: MAPLE_BRAND_COLOR,
      thumbnail: {url: invoker.avatarUrl},
      fields: [
        {
          name: "Maple Leaf's",
          value: `${snapshot.shardsBalance.toLocaleString()} Maple Leaf's`,
          inline: true,
        },
        {
          name: 'Maple+ Status',
          value: snapshot.maplePlusActive ? 'Active' : 'Standard',
          inline: true,
        },
        {
          name: 'Account Status',
          value: `${snapshot.accountStatus.toUpperCase()} (${snapshot.role})`,
          inline: true,
        },
        {
          name: 'Beta Access',
          value: snapshot.betaAccess ? 'Granted' : 'Standard',
          inline: true,
        },
        {
          name: 'Minecraft Java',
          value: snapshot.minecraftVerified && snapshot.minecraftUsername
            ? `Verified (\`${snapshot.minecraftUsername}\`)`
            : 'Not Linked',
          inline: true,
        },
        {
          name: 'Email Status',
          value: snapshot.emailVerified ? 'Verified' : 'Pending Verification',
          inline: true,
        },
        {
          name: 'Server Verification',
          value: snapshot.guildMemberVerified ? 'Verified Member' : 'Not Synced',
          inline: true,
        },
      ],
      footer: buildMapleFooter(),
      timestamp: new Date().toISOString(),
    });
  }

  if (commandName === 'rewards') {
    const rewards = await getDiscordLinkedRewardsSnapshot(db, invoker.discordUserId);
    if (!rewards) {
      return ephemeralMessage({
        title: 'Link Required to View Rewards',
        description:
          "Run `/link` to connect your Discord account to your Maple Account so Maple Client can check your verified Maple Leaf's balance and eligible rewards.",
        color: MAPLE_WARNING_COLOR,
        footer: buildMapleFooter(),
      });
    }

    const discount = getActiveShardsDiscount();
    const featuredBundle = MAPLE_SHARDS_BUNDLES[1] ?? MAPLE_SHARDS_BUNDLES[0];
    const discountedSample = formatUsdPrice(
      calculateDiscountedUsd(featuredBundle.basePriceUsd, discount.activePercent),
    );

    const statusBadge = (status: 'unlocked' | 'active' | 'pending_link') =>
      status === 'unlocked' ? 'Unlocked' : status === 'active' ? 'Linked' : 'Action Available';

    const creditsSummary =
      rewards.recentCredits.length > 0
        ? rewards.recentCredits
            .map(
              (c) =>
                `• **${c.bundleName}** (+${c.shardsAmount.toLocaleString()} Maple Leaf's · ${
                  c.shardsCredited ? 'Credited' : 'Pending'
                })`,
            )
            .join('\n')
        : "No Maple Leaf's grants or bundle credits recorded yet.";

    return ephemeralMessage({
      title: `Maple Rewards & Maple Leaf's · @${rewards.account.handle}`,
      description: `All balances and reward eligibilities below are verified directly from your Maple Account database record.`,
      color: MAPLE_BRAND_COLOR,
      fields: [
        {
          name: 'Verified Balance',
          value: `**${rewards.account.shardsBalance.toLocaleString()}** Maple Leaf's` +
            (rewards.account.pendingShardsBalance > 0
              ? ` (${rewards.account.pendingShardsBalance.toLocaleString()} pending)`
              : ''),
          inline: true,
        },
        {
          name: 'Active Store Launch Window',
          value: `**${discount.activePercent}% OFF** (${discount.activePhase.label} · e.g. ${featuredBundle.name} at ${discountedSample})`,
          inline: true,
        },
        {
          name: 'Eligible Account Perks',
          value: rewards.eligibleRewards
            .map((item) => `• **${item.title}** [${statusBadge(item.status)}] — ${item.detail}`)
            .join('\n'),
          inline: false,
        },
        {
          name: 'Recent Verified Credits',
          value: creditsSummary,
          inline: false,
        },
      ],
      footer: buildMapleFooter(),
      timestamp: new Date().toISOString(),
    });
  }

  if (commandName === 'verify') {
    const liveGuildCheck = await checkOfficialGuildMembership(
      config,
      payload,
      invoker.discordUserId,
      fetchImpl,
    );

    let snapshot = await getDiscordLinkedAccountSnapshot(db, invoker.discordUserId);
    if (!snapshot) {
      return ephemeralMessage({
        title: 'Verification Status: Not Linked',
        description:
          `Discord user **@${invoker.username}** is **not** linked to any Maple Client account yet.\n\nRun \`/link\` to generate a private linking session and bind your account.`,
        color: MAPLE_DANGER_COLOR,
        footer: buildMapleFooter(),
        timestamp: new Date().toISOString(),
      });
    }

    if (liveGuildCheck === true) {
      if (!snapshot.guildMemberVerified) {
        await markDiscordGuildMemberVerified(db, invoker.discordUserId);
      }
      await syncMapleDiscordRoles(db, config, snapshot.userId, {
        fetchImpl,
        timeoutMs: 1500,
      }).catch(() => null);
      snapshot = (await getDiscordLinkedAccountSnapshot(db, invoker.discordUserId)) ?? snapshot;
    }

    const isServerVerified = snapshot.guildMemberVerified || liveGuildCheck === true;
    const isFullyVerified =
      snapshot.accountStatus === 'active' &&
      isServerVerified &&
      snapshot.emailVerified &&
      snapshot.minecraftVerified;

    return ephemeralMessage({
      title: isFullyVerified
        ? `Verification Status: Verified · @${snapshot.handle}`
        : `Verification Status: Linked (Partial) · @${snapshot.handle}`,
      color: isFullyVerified ? MAPLE_SUCCESS_COLOR : MAPLE_BRAND_COLOR,
      fields: [
        {
          name: 'Discord Link',
          value: `Linked to **@${snapshot.handle}**`,
          inline: true,
        },
        {
          name: 'Official Maple Server',
          value: isServerVerified ? 'Verified Member' : 'Not Synced / Auth Required',
          inline: true,
        },
        {
          name: 'Maple Email',
          value: snapshot.emailVerified ? 'Verified' : 'Not Verified',
          inline: true,
        },
        {
          name: 'Minecraft Java',
          value: snapshot.minecraftVerified && snapshot.minecraftUsername
            ? `Verified (\`${snapshot.minecraftUsername}\`)`
            : 'Not Linked',
          inline: true,
        },
      ],
      description: isFullyVerified
        ? 'All Maple Client account checks passed cleanly.'
        : 'You can finish any remaining verifications (Email, Minecraft Java, or `guilds.join`) at `mapleclient.net/account`.',
      footer: buildMapleFooter(),
      timestamp: new Date().toISOString(),
    });
  }

  return ephemeralMessage({
    title: 'Unknown Command',
    description: `Command \`/${commandName || 'unknown'}\` is not configured on this Maple Client backend.`,
    color: MAPLE_WARNING_COLOR,
    footer: buildMapleFooter(),
  });
}

export async function registerDiscordSlashCommands(
  config: ServerConfig,
  options: {
    scope?: 'guild' | 'global';
    fetchImpl?: typeof fetch;
  } = {},
): Promise<DiscordCommandRegistrationResult> {
  if (!config.discord.clientId) {
    throw new Error('DISCORD_CLIENT_ID (or DISCORD_APPLICATION_ID) is required to register slash commands.');
  }
  if (!config.discord.botToken) {
    throw new Error('DISCORD_BOT_TOKEN is required to register Discord slash commands.');
  }

  const scope: 'guild' | 'global' =
    options.scope ?? (config.discord.guildId ? 'guild' : 'global');

  if (scope === 'guild' && !config.discord.guildId) {
    throw new Error('DISCORD_GUILD_ID is required for guild-scoped command registration.');
  }

  const endpoint =
    scope === 'guild'
      ? `https://discord.com/api/v10/applications/${encodeURIComponent(
          config.discord.clientId,
        )}/guilds/${encodeURIComponent(config.discord.guildId)}/commands`
      : `https://discord.com/api/v10/applications/${encodeURIComponent(
          config.discord.clientId,
        )}/commands`;

  const fetchImpl = options.fetchImpl ?? fetch;
  const res = await fetchImpl(endpoint, {
    method: 'PUT',
    headers: {
      Authorization: `Bot ${config.discord.botToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(DISCORD_SLASH_COMMANDS),
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const hint =
      res.status === 401
        ? ' Verify DISCORD_BOT_TOKEN is the active Bot Token (not Client Secret or Public Key) for DISCORD_CLIENT_ID; reset it in the Discord Developer Portal if needed and update your GitHub/Vercel secrets.'
        : '';
    throw new Error(
      `Discord command registration failed (HTTP ${res.status}): ${errText || 'Unknown Discord error'}${hint}`,
    );
  }

  const registered = (await res.json().catch(() => [])) as Array<{name?: string}>;
  return {
    ok: true,
    scope,
    endpoint,
    commandsCount: Array.isArray(registered) ? registered.length : DISCORD_SLASH_COMMANDS.length,
    commandNames: Array.isArray(registered)
      ? registered.map((item) => item.name ?? '').filter(Boolean)
      : DISCORD_SLASH_COMMANDS.map((c) => c.name),
  };
}
