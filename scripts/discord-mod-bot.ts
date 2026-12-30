import 'dotenv/config';
import {isValidDiscordSnowflake} from '../shared/moderation.ts';

/**
 * Controlled Discord Gateway v10 worker bridge for Maple Moderation.
 *
 * Uses Node.js 22+ built-in WebSocket and fetch (zero extra dependencies).
 * Strictly scoped to a single guild (DISCORD_TEST_GUILD_ID takes precedence
 * over DISCORD_GUILD_ID). Never prints secret values.
 *
 * Usage:
 *   npm run discord:mod-bot -- --check      # print safe SET/MISSING env status
 *   npm run discord:mod-bot -- --dry-run    # observe events without mutating Discord
 *   npm run discord:mod-bot                 # forward events to Maple backend API
 */

const DISCORD_GATEWAY_URL = 'wss://gateway.discord.gg/?v=10&encoding=json';
const GATEWAY_INTENTS =
  (1 << 0) | // GUILDS
  (1 << 1) | // GUILD_MEMBERS (privileged intent)
  (1 << 9) | // GUILD_MESSAGES
  (1 << 15); // MESSAGE_CONTENT (privileged intent)

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const dryRun =
  args.includes('--dry-run') ||
  (process.env.DISCORD_MOD_DRY_RUN ?? '').trim().toLowerCase() === 'true';

function envSet(name: string): boolean {
  return Boolean((process.env[name] ?? '').trim());
}

function cleanVal(name: string): string | null {
  const v = (process.env[name] ?? '').trim();
  return v ? v : null;
}

function printEnvChecklist(): void {
  const items: Array<[string, string]> = [
    ['DISCORD_BOT_TOKEN', envSet('DISCORD_BOT_TOKEN') ? 'SET' : 'MISSING'],
    ['DISCORD_BOT_SECRET', envSet('DISCORD_BOT_SECRET') ? 'SET' : 'MISSING'],
    ['DISCORD_TEST_GUILD_ID', envSet('DISCORD_TEST_GUILD_ID') ? 'SET' : 'MISSING (falls back to DISCORD_GUILD_ID)'],
    ['DISCORD_GUILD_ID', envSet('DISCORD_GUILD_ID') ? 'SET' : 'MISSING'],
    ['MAPLE_API_BASE_URL', envSet('MAPLE_API_BASE_URL') ? 'SET' : 'DEFAULT (http://localhost:3000)'],
    ['DISCORD_MOD_DRY_RUN', dryRun ? 'ACTIVE (dry-run)' : 'OFF'],
  ];
  console.info('Maple Moderation Bot — Environment Check:');
  for (const [key, state] of items) {
    console.info(`  ${key}: ${state}`);
  }
}

function getAllowedGuildId(): string | null {
  const testGuild = cleanVal('DISCORD_TEST_GUILD_ID');
  if (testGuild && isValidDiscordSnowflake(testGuild)) return testGuild;
  const prodGuild = cleanVal('DISCORD_GUILD_ID');
  if (prodGuild && isValidDiscordSnowflake(prodGuild)) return prodGuild;
  return null;
}

function buildAvatarUrl(user: {id?: string; avatar?: string | null} | undefined): string | null {
  if (!user?.id || !user.avatar) return null;
  return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`;
}

async function forwardEvent(
  apiBase: string,
  botSecret: string,
  path: string,
  payload: Record<string, unknown>,
  eventLabel: string,
): Promise<void> {
  if (dryRun) {
    console.info(
      `[Maple Mod Bot DRY-RUN] ${eventLabel} guild=${String(payload.guildId ?? '')} member=${String(payload.memberId ?? '')} (skipped backend dispatch)`,
    );
    return;
  }

  try {
    const res = await fetch(`${apiBase}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${botSecret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      console.warn(
        `[Maple Mod Bot] ${eventLabel} forward failed (HTTP ${res.status}): ${body.slice(0, 200)}`,
      );
      return;
    }
    const json = (await res.json().catch(() => ({}))) as {
      matched?: boolean;
      assigned?: boolean;
      caseRecord?: {caseCode?: string};
    };
    if (json.caseRecord?.caseCode) {
      console.info(`[Maple Mod Bot] ${eventLabel} -> created case ${json.caseRecord.caseCode}`);
    }
  } catch (err) {
    console.warn(
      `[Maple Mod Bot] ${eventLabel} network error:`,
      err instanceof Error ? err.message : String(err),
    );
  }
}

interface GatewayPayload {
  op: number;
  d: Record<string, unknown> | number | null;
  s: number | null;
  t: string | null;
}

function main(): void {
  printEnvChecklist();

  const rawToken = cleanVal('DISCORD_BOT_TOKEN');
  const botToken = rawToken ? rawToken.replace(/^Bot\s+/i, '').trim() : null;
  const botSecret = cleanVal('DISCORD_BOT_SECRET');
  const allowedGuildId = getAllowedGuildId();
  const apiBase = (cleanVal('MAPLE_API_BASE_URL') ?? 'http://localhost:3000').replace(/\/+$/, '');

  if (checkOnly) {
    const ready = Boolean(botToken && botSecret && allowedGuildId);
    console.info(
      ready
        ? 'Status: READY to connect to the scoped Discord guild.'
        : 'Status: NOT READY — set the MISSING environment variables above before starting the bot bridge.',
    );
    process.exit(0);
  }

  if (!botToken || !botSecret || !allowedGuildId) {
    console.error(
      'Cannot start Maple Moderation Bot bridge: DISCORD_BOT_TOKEN, DISCORD_BOT_SECRET, and a valid snowflake DISCORD_TEST_GUILD_ID (or DISCORD_GUILD_ID) are required.',
    );
    process.exit(1);
  }

  if (typeof WebSocket === 'undefined') {
    console.error('Node.js 22+ with global WebSocket support is required.');
    process.exit(1);
  }

  console.info(
    `[Maple Mod Bot] Starting gateway bridge scoped strictly to guild ${allowedGuildId} (${dryRun ? 'DRY-RUN' : 'LIVE'}) -> ${apiBase}`,
  );

  let ws: WebSocket | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSequence: number | null = null;
  let backoffMs = 1500;
  let shuttingDown = false;
  const channelNames = new Map<string, string>();

  const clearTimers = () => {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const sendHeartbeat = () => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({op: 1, d: lastSequence}));
    }
  };

  const scheduleReconnect = () => {
    if (shuttingDown) return;
    clearTimers();
    const wait = Math.min(30000, backoffMs);
    backoffMs = Math.min(30000, Math.round(backoffMs * 1.8));
    console.info(`[Maple Mod Bot] Reconnecting in ${Math.round(wait / 1000)}s...`);
    reconnectTimer = setTimeout(connect, wait);
  };

  const handleDispatch = (eventType: string, d: Record<string, unknown>) => {
    if (eventType === 'READY') {
      backoffMs = 1500;
      const user = (d.user ?? {}) as {username?: string};
      console.info(`[Maple Mod Bot] Connected as ${user.username ?? 'Maple Bot'}. Watching guild ${allowedGuildId}.`);
      return;
    }

    if (eventType === 'GUILD_CREATE' && String(d.id ?? '') === allowedGuildId) {
      const channels = Array.isArray(d.channels) ? d.channels : [];
      for (const ch of channels) {
        const c = ch as {id?: string; name?: string};
        if (c.id && c.name) channelNames.set(c.id, c.name);
      }
      console.info(`[Maple Mod Bot] Cached ${channelNames.size} channel names for guild ${allowedGuildId}.`);
      return;
    }

    if ((eventType === 'CHANNEL_CREATE' || eventType === 'CHANNEL_UPDATE') && String(d.guild_id ?? '') === allowedGuildId) {
      if (typeof d.id === 'string' && typeof d.name === 'string') {
        channelNames.set(d.id, d.name);
      }
      return;
    }

    const eventGuildId = typeof d.guild_id === 'string' ? d.guild_id : null;
    if (eventGuildId !== allowedGuildId) {
      return;
    }

    if (eventType === 'MESSAGE_CREATE') {
      const author = (d.author ?? {}) as {
        id?: string;
        username?: string;
        global_name?: string;
        avatar?: string | null;
        bot?: boolean;
      };
      if (author.bot || d.webhook_id) return;
      const member = (d.member ?? {}) as {nick?: string; roles?: string[]};
      const channelId = String(d.channel_id ?? '');
      void forwardEvent(
        apiBase,
        botSecret,
        '/api/v1/discord/bot/moderation/events/message',
        {
          guildId: eventGuildId,
          messageId: typeof d.id === 'string' ? d.id : null,
          channelId,
          channelName: channelNames.get(channelId) ?? null,
          memberId: String(author.id ?? ''),
          memberUsername: String(author.username ?? 'unknown'),
          memberDisplayName: member.nick || author.global_name || author.username || 'unknown',
          memberAvatarUrl: buildAvatarUrl(author),
          memberRoleIds: Array.isArray(member.roles) ? member.roles.map(String) : [],
          isBot: false,
          content: String(d.content ?? ''),
          timestampMs: typeof d.timestamp === 'string' ? Date.parse(d.timestamp) : Date.now(),
        },
        'MESSAGE_CREATE',
      );
      return;
    }

    if (eventType === 'GUILD_MEMBER_ADD') {
      const user = (d.user ?? {}) as {
        id?: string;
        username?: string;
        global_name?: string;
        avatar?: string | null;
        bot?: boolean;
      };
      if (user.bot) return;
      void forwardEvent(
        apiBase,
        botSecret,
        '/api/v1/discord/bot/moderation/events/member-join',
        {
          guildId: eventGuildId,
          memberId: String(user.id ?? ''),
          memberUsername: String(user.username ?? 'unknown'),
          memberDisplayName: (typeof d.nick === 'string' && d.nick) || user.global_name || user.username || 'unknown',
          memberAvatarUrl: buildAvatarUrl(user),
          isBot: false,
          isVerified: !d.pending,
          timestampMs: typeof d.joined_at === 'string' ? Date.parse(d.joined_at) : Date.now(),
        },
        'GUILD_MEMBER_ADD',
      );
      return;
    }

    if (eventType === 'GUILD_MEMBER_REMOVE') {
      const user = (d.user ?? {}) as {id?: string; username?: string; bot?: boolean};
      if (user.bot) return;
      void forwardEvent(
        apiBase,
        botSecret,
        '/api/v1/discord/bot/moderation/events/member-leave',
        {
          guildId: eventGuildId,
          memberId: String(user.id ?? ''),
          memberUsername: String(user.username ?? 'unknown'),
        },
        'GUILD_MEMBER_REMOVE',
      );
    }
  };

  const connect = () => {
    clearTimers();
    ws = new WebSocket(DISCORD_GATEWAY_URL);

    ws.addEventListener('message', (event) => {
      let payload: GatewayPayload;
      try {
        payload = JSON.parse(String(event.data)) as GatewayPayload;
      } catch {
        return;
      }
      if (typeof payload.s === 'number') {
        lastSequence = payload.s;
      }

      if (payload.op === 10 && payload.d && typeof payload.d === 'object') {
        const interval = Number((payload.d as {heartbeat_interval?: number}).heartbeat_interval ?? 41250);
        const jitter = Math.round(interval * Math.random());
        setTimeout(() => {
          sendHeartbeat();
          heartbeatTimer = setInterval(sendHeartbeat, interval);
        }, jitter);

        ws?.send(
          JSON.stringify({
            op: 2,
            d: {
              token: botToken,
              intents: GATEWAY_INTENTS,
              properties: {
                os: process.platform,
                browser: 'maple-mod-bot',
                device: 'maple-mod-bot',
              },
            },
          }),
        );
        return;
      }

      if (payload.op === 1) {
        sendHeartbeat();
        return;
      }

      if (payload.op === 7 || payload.op === 9) {
        console.warn(`[Maple Mod Bot] Gateway requested reconnect (op ${payload.op}).`);
        ws?.close();
        return;
      }

      if (payload.op === 0 && payload.t && payload.d && typeof payload.d === 'object') {
        handleDispatch(payload.t, payload.d as Record<string, unknown>);
      }
    });

    ws.addEventListener('close', (event) => {
      console.warn(`[Maple Mod Bot] Gateway closed (code ${event.code}).`);
      if (event.code === 4004) {
        console.error('[Maple Mod Bot] Authentication failed — check DISCORD_BOT_TOKEN.');
        process.exit(1);
      }
      if (event.code === 4014) {
        console.error(
          '[Maple Mod Bot] Disallowed intent — enable Server Members Intent and Message Content Intent in the Discord Developer Portal.',
        );
        process.exit(1);
      }
      scheduleReconnect();
    });

    ws.addEventListener('error', () => {
      console.warn('[Maple Mod Bot] Gateway WebSocket error.');
    });
  };

  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.info(`[Maple Mod Bot] Received ${signal}, shutting down cleanly...`);
    clearTimers();
    ws?.close(1000, 'Shutdown');
    setTimeout(() => process.exit(0), 250);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  connect();
}

main();
