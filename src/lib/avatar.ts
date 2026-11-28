import type {MapleAccount} from '../types/platform';

export type ResolvedAvatarKind = 'minecraft' | 'discord' | 'initial' | 'guest';

export interface ResolvedAccountAvatar {
  kind: ResolvedAvatarKind;
  src: string | null;
  fallbackDiscordSrc: string | null;
  initial: string;
  alt: string;
}

export function extractEmailOrHandleInitial(
  email: string | null | undefined,
  handle: string | null | undefined,
): string {
  const source = (email?.trim() || handle?.trim() || 'M').trim();
  const match = source.match(/[A-Za-z0-9]/);
  return (match ? match[0] : source[0] || 'M').toUpperCase();
}

/**
 * Resolves avatar display priority:
 * 1. Linked Minecraft Java skin head (highest priority)
 * 2. Linked Discord profile picture
 * 3. First letter of account email (e.g. Gmail initial) / handle
 */
export function resolveAccountAvatar(
  account: Pick<MapleAccount, 'email' | 'handle' | 'linkedMinecraft' | 'linkedDiscord'> | null,
): ResolvedAccountAvatar {
  if (!account) {
    return {
      kind: 'guest',
      src: null,
      fallbackDiscordSrc: null,
      initial: 'M',
      alt: 'Sign in',
    };
  }

  const initial = extractEmailOrHandleInitial(account.email, account.handle);
  const mcUrl = account.linkedMinecraft?.skinPreviewUrl?.trim() || null;
  const discordUrl = account.linkedDiscord?.avatarUrl?.trim() || null;

  if (mcUrl) {
    return {
      kind: 'minecraft',
      src: mcUrl,
      fallbackDiscordSrc: discordUrl,
      initial,
      alt: account.linkedMinecraft?.currentUsername || `@${account.handle}`,
    };
  }

  if (discordUrl) {
    return {
      kind: 'discord',
      src: discordUrl,
      fallbackDiscordSrc: null,
      initial,
      alt: account.linkedDiscord?.globalName || account.linkedDiscord?.username || `@${account.handle}`,
    };
  }

  return {
    kind: 'initial',
    src: null,
    fallbackDiscordSrc: null,
    initial,
    alt: account.email || `@${account.handle}`,
  };
}
