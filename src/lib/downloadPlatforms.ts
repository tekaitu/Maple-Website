export type DownloadPlatformId = 'windows' | 'macos' | 'linux';

export type DownloadPlatformStatus = 'beta_access' | 'coming_soon' | 'available';

export interface DownloadPlatformInfo {
  id: DownloadPlatformId;
  name: string;
  subtitle: string;
  status: DownloadPlatformStatus;
  statusLabel: string;
  shortNote: string;
  cardDescription: string;
  buttonLabel: string;
  available: boolean;
}

export const BETA_DOWNLOAD_NOTICE =
  'Beta Tester access required — apply in Discord #support to unlock downloads.';

export const DOWNLOAD_PLATFORMS: readonly DownloadPlatformInfo[] = [
  {
    id: 'windows',
    name: 'Windows',
    subtitle: 'Windows 10 / 11 (64-bit)',
    status: 'beta_access',
    statusLabel: 'Beta Access',
    shortNote: 'Apply in Discord #support to unlock.',
    cardDescription:
      'Windows builds are currently open to approved Beta Testers. Apply in our Discord #support channel by opening a ticket to unlock your installer download.',
    buttonLabel: 'Download for Windows',
    available: false,
  },
  {
    id: 'macos',
    name: 'macOS',
    subtitle: 'Apple Silicon & Intel',
    status: 'beta_access',
    statusLabel: 'Beta Access',
    shortNote: 'Apply in Discord #support to unlock.',
    cardDescription:
      'macOS builds for Apple Silicon and Intel Macs are currently open to approved Beta Testers. Apply in our Discord #support channel by opening a ticket to unlock your installer download.',
    buttonLabel: 'Download for macOS',
    available: false,
  },
  {
    id: 'linux',
    name: 'Linux',
    subtitle: 'x86_64 Desktop Distributions',
    status: 'beta_access',
    statusLabel: 'Beta Access',
    shortNote: 'Apply in Discord #support to unlock.',
    cardDescription:
      'Linux builds are currently open to approved Beta Testers. Apply in our Discord #support channel by opening a ticket to unlock your download.',
    buttonLabel: 'Download for Linux',
    available: false,
  },
];

export function getDownloadPlatform(id: DownloadPlatformId): DownloadPlatformInfo {
  const match = DOWNLOAD_PLATFORMS.find((platform) => platform.id === id);
  if (!match) {
    throw new Error(`Unknown download platform: ${id}`);
  }
  return match;
}

export function getHeroDownloadButtonLabel(latestTag: string | null): string {
  return latestTag ? `Download for Windows (${latestTag})` : 'Download for Windows';
}
