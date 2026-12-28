import {OFFICIAL_MAPLE_ICON_ASSETS} from '../../shared/mapleIcons';

export type ExternalLinkType =
  | 'windowsDownload'
  | 'githubReleases'
  | 'githubRepo'
  | 'discord';

const trimEnv = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const DEFAULT_DISCORD_INVITE = 'https://discord.gg/ZqUFRT67NS';
const DISCORD_GUILD_ID = '1569124808476856412';
const DISCORD_SUPPORT_CHANNEL_ID = '1573081972761432205';
const DISCORD_SUPPORT_CHANNEL_URL = `https://discord.com/channels/${DISCORD_GUILD_ID}/${DISCORD_SUPPORT_CHANNEL_ID}`;

export const siteConfig = {
  brand: {
    name: 'Maple Client',
    shortName: 'Maple',
  },
  assets: {
    logoMark: '/assets/aistudio/image_2026-11-23_185242642-removebg-preview_0f413fb0.webp',
    maplePlusIcon: OFFICIAL_MAPLE_ICON_ASSETS.maple_plus,
    mapleRegularIcon: OFFICIAL_MAPLE_ICON_ASSETS.regular_user,
    heroBackdrop: '/assets/aistudio/2026-09-11_09.32.41_9d95d84b.webp',
    heroClientScreenshot: '/assets/aistudio/image_ce167d97.png',
    clientUiScreenshot: '/assets/aistudio/light-1600x900-home_4eff5773.png',
    clientUiLightWide: '/assets/aistudio/light-1600x900-home_4eff5773.png',
    clientUiLightCompact: '/assets/aistudio/light-1366x768-home_f30ee180.png',
    clientUiDarkWide: '/assets/aistudio/dark-1600x900-home_c68f964a.png',
    clientUiDarkCompact: '/assets/aistudio/dark-1366x768-home_eeaff614.png',
    showcaseScreenshot: '/assets/aistudio/2026-12-08_17.45.52_6776e8bd.png',
    reviewFpsBoost: '/assets/aistudio/image_53fcc100.png',
    reviewLowRam: '/assets/aistudio/image_8135b0ad.png',
  },
  links: {
    windowsDownload: trimEnv(import.meta.env.VITE_WINDOWS_DOWNLOAD_URL),
    githubReleases: trimEnv(import.meta.env.VITE_GITHUB_RELEASES_URL),
    githubRepo: trimEnv(import.meta.env.VITE_GITHUB_REPO_URL),
    discord: trimEnv(import.meta.env.VITE_DISCORD_INVITE_URL) ?? DEFAULT_DISCORD_INVITE,
    discordGuildId: DISCORD_GUILD_ID,
    discordSupportChannelId: DISCORD_SUPPORT_CHANNEL_ID,
    discordSupportChannel: DISCORD_SUPPORT_CHANNEL_URL,
  },
  envVarNames: {
    windowsDownload: 'VITE_WINDOWS_DOWNLOAD_URL',
    githubReleases: 'VITE_GITHUB_RELEASES_URL',
    githubRepo: 'VITE_GITHUB_REPO_URL',
    discord: 'VITE_DISCORD_INVITE_URL',
  },
} as const;

export function getGitHubRepoSlug(): string | null {
  const url = siteConfig.links.githubRepo;
  if (!url) return null;
  const match = url.match(/github\.com\/([^/]+\/[^/?#]+)/i);
  return match ? match[1].replace(/\.git$/i, '') : null;
}

export interface FeatureItem {
  id: string;
  index: string;
  title: string;
  description: string;
  detail: string;
  spanWide?: boolean;
}

export const FEATURES: FeatureItem[] = [
  {
    id: 'performance',
    index: '01',
    title: 'Tuned Performance Pipeline',
    description:
      'Engineered to keep frame pacing smooth and responsive during intensive PvP, hub lobbies, and custom packs.',
    detail: 'Minimal overhead & clean tick execution',
    spanWide: true,
  },
  {
    id: 'hud',
    index: '02',
    title: 'Modular HUD Editor',
    description:
      'Snap, scale, and arrange FPS, Ping, Keystrokes, and Armor status overlays cleanly anywhere on your screen.',
    detail: 'Pixel-crisp alignment with live preview',
  },
  {
    id: 'mod-menu',
    index: '03',
    title: 'Structured Mod Menu',
    description:
      'Toggle modules and fine-tune visual or PvP settings inside a fast, distraction-free menu layout.',
    detail: 'Categorized tabs with instant toggles',
  },
  {
    id: 'configs',
    index: '04',
    title: 'All Minecraft Versions',
    description:
      'Save separate HUD layouts and module presets and launch seamlessly across every supported Minecraft version from 1.8.9 to 1.21.4+.',
    detail: 'Full legacy & modern version support',
  },
  {
    id: 'interface',
    index: '05',
    title: 'Maple Nametag Icons',
    description:
      'Spot other Maple Client players in-game with their official Maple Icon rendered before their nametag and optional equipped badge after it.',
    detail: 'Lightweight identity sync across sessions',
  },
  {
    id: 'updates',
    index: '06',
    title: 'Direct Release Delivery',
    description:
      'Verified builds and release changelogs delivered directly with instant one-click installer downloads.',
    detail: 'Verified Maple Client builds',
    spanWide: true,
  },
];

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

export const FAQS: FaqItem[] = [
  {
    id: 'versions',
    question: 'Which Minecraft versions does Maple Client support?',
    answer:
      'Maple Client supports all major Minecraft versions from classic 1.8.9 PvP through 1.12.2, 1.20.x, and the latest 1.21.4+ releases with unified HUD profiles and performance optimizations.',
  },
  {
    id: 'platform',
    question: 'Which operating systems are supported right now?',
    answer:
      'Maple Client builds for Windows 10 and Windows 11 (64-bit), macOS (Apple Silicon & Intel), and Linux (x86_64) are currently open to approved Beta Testers. Apply in our Discord #support channel to unlock your download.',
  },
  {
    id: 'launcher-status',
    question: 'What stage is the Maple Launcher currently in?',
    answer:
      'The standalone Maple Launcher is in early alpha and under active development. Official releases, changelogs, and bug fixes are shared directly here and in the community Discord.',
  },
  {
    id: 'open-source',
    question: 'How do updates and downloads work?',
    answer:
      'Clicking any Download button automatically fetches the latest verified Maple Client package directly for your machine without leaving this site.',
  },
  {
    id: 'support',
    question: 'How do I report a bug or request a module?',
    answer:
      'Join the Maple Client Discord server with screenshots, your Minecraft version, and steps to reproduce so our team can assist quickly.',
  },
];
