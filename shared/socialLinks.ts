export type SocialPlatformId =
  | 'discord'
  | 'github'
  | 'gitlab'
  | 'spotify'
  | 'apple_music'
  | 'twitch'
  | 'youtube'
  | 'twitter'
  | 'tiktok'
  | 'reddit'
  | 'linkedin'
  | 'steam'
  | 'xbox'
  | 'epic_games'
  | 'chess'
  | 'crowdin'
  | 'bluesky'
  | 'roblox'
  | 'pinterest';

export interface SocialPlatformConfig {
  id: SocialPlatformId;
  label: string;
  color: string;
  placeholder: string;
  hint: string;
  allowedHosts: string[];
  handleRegex: RegExp;
  buildUrl: (handle: string) => string;
  /** If true, accepts either a handle/username or a direct https:// profile URL on allowedHosts. */
  allowDirectUrl: boolean;
}

export interface UserSocialLinkDto {
  platform: SocialPlatformId;
  handle: string;
  profileUrl: string;
  updatedAtIso: string;
}

export const SOCIAL_PLATFORMS: readonly SocialPlatformConfig[] = [
  {
    id: 'discord',
    label: 'Discord',
    color: '#5865F2',
    placeholder: 'username',
    hint: 'Enter your Discord username or link Discord in Account Settings.',
    allowedHosts: ['discord.com', 'discordapp.com', 'discord.gg'],
    handleRegex: /^[a-zA-Z0-9._]{2,32}$/,
    buildUrl: (handle) => `https://discord.com/users/${encodeURIComponent(handle)}`,
    allowDirectUrl: true,
  },
  {
    id: 'github',
    label: 'GitHub',
    color: '#E6EDF3',
    placeholder: 'octocat',
    hint: 'GitHub username or https://github.com/username',
    allowedHosts: ['github.com'],
    handleRegex: /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/,
    buildUrl: (handle) => `https://github.com/${encodeURIComponent(handle)}`,
    allowDirectUrl: true,
  },
  {
    id: 'gitlab',
    label: 'GitLab',
    color: '#FC6D26',
    placeholder: 'username',
    hint: 'GitLab username or https://gitlab.com/username',
    allowedHosts: ['gitlab.com'],
    handleRegex: /^[a-zA-Z0-9._-]{2,64}$/,
    buildUrl: (handle) => `https://gitlab.com/${encodeURIComponent(handle)}`,
    allowDirectUrl: true,
  },
  {
    id: 'spotify',
    label: 'Spotify',
    color: '#1DB954',
    placeholder: 'https://open.spotify.com/user/...',
    hint: 'Spotify username or open.spotify.com profile link',
    allowedHosts: ['open.spotify.com'],
    handleRegex: /^[a-zA-Z0-9._-]{1,64}$/,
    buildUrl: (handle) => `https://open.spotify.com/user/${encodeURIComponent(handle)}`,
    allowDirectUrl: true,
  },
  {
    id: 'apple_music',
    label: 'Apple Music',
    color: '#FA586A',
    placeholder: 'username or profile URL',
    hint: 'Apple Music handle or https://music.apple.com/profile/...',
    allowedHosts: ['music.apple.com'],
    handleRegex: /^@?[a-zA-Z0-9._-]{2,64}$/,
    buildUrl: (handle) => `https://music.apple.com/profile/${encodeURIComponent(handle.replace(/^@/, ''))}`,
    allowDirectUrl: true,
  },
  {
    id: 'twitch',
    label: 'Twitch',
    color: '#A970FF',
    placeholder: 'channelname',
    hint: 'Twitch channel name or https://twitch.tv/channel',
    allowedHosts: ['twitch.tv', 'www.twitch.tv'],
    handleRegex: /^[a-zA-Z0-9_]{3,25}$/,
    buildUrl: (handle) => `https://twitch.tv/${encodeURIComponent(handle.toLowerCase())}`,
    allowDirectUrl: true,
  },
  {
    id: 'youtube',
    label: 'YouTube',
    color: '#FF4E45',
    placeholder: '@channel',
    hint: 'YouTube handle (@channel) or channel URL',
    allowedHosts: ['youtube.com', 'www.youtube.com', 'youtu.be'],
    handleRegex: /^@?[a-zA-Z0-9._-]{2,64}$/,
    buildUrl: (handle) => {
      const clean = handle.startsWith('@') ? handle : `@${handle}`;
      return `https://www.youtube.com/${encodeURI(clean)}`;
    },
    allowDirectUrl: true,
  },
  {
    id: 'twitter',
    label: 'Twitter/X',
    color: '#9BAEC8',
    placeholder: '@handle',
    hint: 'X / Twitter handle or profile URL',
    allowedHosts: ['x.com', 'twitter.com', 'www.x.com', 'www.twitter.com'],
    handleRegex: /^@?[a-zA-Z0-9_]{1,15}$/,
    buildUrl: (handle) => `https://x.com/${encodeURIComponent(handle.replace(/^@/, ''))}`,
    allowDirectUrl: true,
  },
  {
    id: 'tiktok',
    label: 'TikTok',
    color: '#E5E7EB',
    placeholder: '@username',
    hint: 'TikTok handle (@username) or profile URL',
    allowedHosts: ['tiktok.com', 'www.tiktok.com'],
    handleRegex: /^@?[a-zA-Z0-9._]{2,24}$/,
    buildUrl: (handle) => `https://www.tiktok.com/@${encodeURIComponent(handle.replace(/^@/, ''))}`,
    allowDirectUrl: true,
  },
  {
    id: 'reddit',
    label: 'Reddit',
    color: '#FF6B3D',
    placeholder: 'u/username',
    hint: 'Reddit username or https://reddit.com/user/...',
    allowedHosts: ['reddit.com', 'www.reddit.com', 'old.reddit.com'],
    handleRegex: /^(?:u\/)?[a-zA-Z0-9_-]{3,20}$/i,
    buildUrl: (handle) => `https://www.reddit.com/user/${encodeURIComponent(handle.replace(/^u\//i, ''))}`,
    allowDirectUrl: true,
  },
  {
    id: 'linkedin',
    label: 'LinkedIn',
    color: '#3B82F6',
    placeholder: 'username',
    hint: 'LinkedIn profile slug or https://linkedin.com/in/...',
    allowedHosts: ['linkedin.com', 'www.linkedin.com'],
    handleRegex: /^[a-zA-Z0-9-]{3,100}$/,
    buildUrl: (handle) => `https://www.linkedin.com/in/${encodeURIComponent(handle)}`,
    allowDirectUrl: true,
  },
  {
    id: 'steam',
    label: 'Steam',
    color: '#66C0F4',
    placeholder: 'custom ID or profile URL',
    hint: 'Steam vanity ID or steamcommunity.com profile URL',
    allowedHosts: ['steamcommunity.com', 'www.steamcommunity.com'],
    handleRegex: /^[a-zA-Z0-9._-]{2,64}$/,
    buildUrl: (handle) =>
      /^\d{17}$/.test(handle)
        ? `https://steamcommunity.com/profiles/${encodeURIComponent(handle)}`
        : `https://steamcommunity.com/id/${encodeURIComponent(handle)}`,
    allowDirectUrl: true,
  },
  {
    id: 'xbox',
    label: 'Xbox',
    color: '#52B043',
    placeholder: 'Gamertag',
    hint: 'Your Xbox Gamertag',
    allowedHosts: ['xbox.com', 'www.xbox.com', 'account.xbox.com'],
    handleRegex: /^[a-zA-Z0-9 #]{2,20}$/,
    buildUrl: (handle) => `https://www.xbox.com/en-US/play/user/${encodeURIComponent(handle.replace(/\s+/g, ' ').trim())}`,
    allowDirectUrl: true,
  },
  {
    id: 'epic_games',
    label: 'Epic Games',
    color: '#E5E7EB',
    placeholder: 'Display Name',
    hint: 'Your Epic Games display name',
    allowedHosts: ['store.epicgames.com', 'epicgames.com', 'www.epicgames.com'],
    handleRegex: /^[a-zA-Z0-9._\- ]{3,32}$/,
    buildUrl: (handle) => `https://store.epicgames.com/en-US/u/${encodeURIComponent(handle.trim())}`,
    allowDirectUrl: true,
  },
  {
    id: 'chess',
    label: 'Chess.com',
    color: '#81B64C',
    placeholder: 'username',
    hint: 'Chess.com username or profile URL',
    allowedHosts: ['chess.com', 'www.chess.com'],
    handleRegex: /^[a-zA-Z0-9_-]{3,25}$/,
    buildUrl: (handle) => `https://www.chess.com/member/${encodeURIComponent(handle)}`,
    allowDirectUrl: true,
  },
  {
    id: 'crowdin',
    label: 'Crowdin',
    color: '#2ED1C6',
    placeholder: 'username',
    hint: 'Crowdin username or profile URL',
    allowedHosts: ['crowdin.com', 'www.crowdin.com'],
    handleRegex: /^[a-zA-Z0-9._-]{2,64}$/,
    buildUrl: (handle) => `https://crowdin.com/profile/${encodeURIComponent(handle)}`,
    allowDirectUrl: true,
  },
  {
    id: 'bluesky',
    label: 'Bluesky',
    color: '#38BDF8',
    placeholder: 'name.bsky.social',
    hint: 'Bluesky handle (e.g. name.bsky.social) or bsky.app URL',
    allowedHosts: ['bsky.app'],
    handleRegex: /^@?[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/,
    buildUrl: (handle) => `https://bsky.app/profile/${encodeURIComponent(handle.replace(/^@/, ''))}`,
    allowDirectUrl: true,
  },
  {
    id: 'roblox',
    label: 'Roblox',
    color: '#F1F5F9',
    placeholder: 'username or user ID',
    hint: 'Roblox username, numeric user ID, or roblox.com profile URL',
    allowedHosts: ['roblox.com', 'www.roblox.com'],
    handleRegex: /^[a-zA-Z0-9_]{3,20}$/,
    buildUrl: (handle) =>
      /^\d+$/.test(handle)
        ? `https://www.roblox.com/users/${encodeURIComponent(handle)}/profile`
        : `https://www.roblox.com/search/users?keyword=${encodeURIComponent(handle)}`,
    allowDirectUrl: true,
  },
  {
    id: 'pinterest',
    label: 'Pinterest',
    color: '#F87171',
    placeholder: 'username',
    hint: 'Pinterest username or profile URL',
    allowedHosts: ['pinterest.com', 'www.pinterest.com'],
    handleRegex: /^[a-zA-Z0-9_]{3,30}$/,
    buildUrl: (handle) => `https://www.pinterest.com/${encodeURIComponent(handle)}`,
    allowDirectUrl: true,
  },
] as const;

const PLATFORM_MAP = new Map<string, SocialPlatformConfig>(
  SOCIAL_PLATFORMS.map((p) => [p.id, p]),
);

export function getSocialPlatformConfig(platform: string | null | undefined): SocialPlatformConfig | null {
  if (!platform) return null;
  return PLATFORM_MAP.get(platform.trim().toLowerCase()) ?? null;
}

export function isValidSocialPlatformId(platform: string | null | undefined): platform is SocialPlatformId {
  return getSocialPlatformConfig(platform) !== null;
}

/**
 * Validates and normalizes user-submitted social handle or profile URL.
 * Strictly enforces https:// and platform hostname allowlists (never javascript:, data:, or arbitrary domains).
 */
export function validateAndNormalizeSocialLink(
  platform: string,
  rawInput: string,
): {ok: true; platform: SocialPlatformId; handle: string; profileUrl: string} | {ok: false; error: string} {
  const cfg = getSocialPlatformConfig(platform);
  if (!cfg) {
    return {ok: false, error: 'Unsupported social service.'};
  }
  if (typeof rawInput !== 'string') {
    return {ok: false, error: `Please enter a valid ${cfg.label} handle or profile URL.`};
  }
  const cleaned = rawInput.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!cleaned) {
    return {ok: false, error: `Please enter your ${cfg.label} handle or profile URL.`};
  }
  if (cleaned.length > 200) {
    return {ok: false, error: `${cfg.label} input must be 200 characters or fewer.`};
  }

  // Block dangerous URI schemes explicitly
  if (/^(javascript|data|vbscript|file|ftp|http):/i.test(cleaned)) {
    return {ok: false, error: `Only secure https:// ${cfg.label} links or plain handles are allowed.`};
  }

  // Direct URL path
  if (/^https:\/\//i.test(cleaned)) {
    if (!cfg.allowDirectUrl) {
      return {ok: false, error: `Please enter a ${cfg.label} username instead of a URL.`};
    }
    let parsed: URL;
    try {
      parsed = new URL(cleaned);
    } catch {
      return {ok: false, error: `That does not look like a valid ${cfg.label} URL.`};
    }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return {ok: false, error: `Only clean https:// ${cfg.label} URLs are allowed.`};
    }
    const host = parsed.hostname.toLowerCase();
    const allowed = cfg.allowedHosts.some((h) => host === h || host.endsWith(`.${h}`));
    if (!allowed) {
      return {
        ok: false,
        error: `Please provide a link on ${cfg.allowedHosts[0]} for ${cfg.label}.`,
      };
    }
    const segments = parsed.pathname.split('/').filter(Boolean);
    const derivedHandle = (segments[segments.length - 1] || segments[0] || host).slice(0, 64);
    return {
      ok: true,
      platform: cfg.id,
      handle: derivedHandle,
      profileUrl: parsed.toString(),
    };
  }

  // Handle / username path
  if (cleaned.includes('://') || cleaned.includes('\\') || cleaned.includes('<') || cleaned.includes('>')) {
    return {ok: false, error: `Please enter a valid ${cfg.label} username or https:// profile link.`};
  }
  if (!cfg.handleRegex.test(cleaned)) {
    return {ok: false, error: `Invalid ${cfg.label} handle format. ${cfg.hint}`};
  }
  const normalizedHandle =
    cfg.id === 'reddit' ? cleaned.replace(/^u\//i, '') : cleaned.trim();
  const profileUrl = cfg.buildUrl(normalizedHandle);
  return {
    ok: true,
    platform: cfg.id,
    handle: normalizedHandle,
    profileUrl,
  };
}
