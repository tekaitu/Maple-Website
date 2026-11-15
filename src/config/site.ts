export type ExternalLinkType = 'windowsDownload' | 'githubReleases' | 'githubRepo' | 'discord';

const sanitizeUrl = (value: string | undefined): string | null => {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
};

const DEFAULT_GITHUB_REPO = 'https://github.com/tekaitu/Cirrus-Client';
const DEFAULT_GITHUB_RELEASES = 'https://github.com/tekaitu/Cirrus-Client/releases';

export const siteConfig = {
  name: 'Cirrus Client',
  tagline: 'A Better Way to Experience Minecraft.',
  description:
    'Built around performance, clean customization, and a modern interface that stays out of your way.',
  links: {
    windowsDownload:
      sanitizeUrl(import.meta.env.VITE_WINDOWS_DOWNLOAD_URL) ?? DEFAULT_GITHUB_RELEASES,
    githubReleases:
      sanitizeUrl(import.meta.env.VITE_GITHUB_RELEASES_URL) ?? DEFAULT_GITHUB_RELEASES,
    githubRepo:
      sanitizeUrl(import.meta.env.VITE_GITHUB_REPO_URL) ?? DEFAULT_GITHUB_REPO,
    discord: sanitizeUrl(import.meta.env.VITE_DISCORD_INVITE_URL),
    discordGuildId: '1570898740896731186',
  },
  envVarNames: {
    windowsDownload: 'VITE_WINDOWS_DOWNLOAD_URL',
    githubReleases: 'VITE_GITHUB_RELEASES_URL',
    githubRepo: 'VITE_GITHUB_REPO_URL',
    discord: 'VITE_DISCORD_INVITE_URL',
  } satisfies Record<ExternalLinkType, string>,
  assets: {
    logoMark: '/assets/aistudio/2fcbd221-c65f-4236-b58e-d26608e451a0_7617f9d4.png',
    wordmarkBanner: '/assets/aistudio/a67adfd5-be68-49ec-88a5-c77a408dae38_8213d798.png',
    websiteBackground: '/assets/aistudio/2026-09-11_09.32.41_9d95d84b.webp',
    clientPreview: '/assets/aistudio/2026-11-14_13.55.07_a3e02b1a.png',
  },
} as const;

export const getGitHubRepoSlug = (): string | null => {
  const candidate = siteConfig.links.githubRepo ?? siteConfig.links.githubReleases;
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.hostname !== 'github.com' && parsed.hostname !== 'www.github.com') {
      return null;
    }
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length >= 2) {
      return `${segments[0]}/${segments[1].replace(/\.git$/, '')}`;
    }
    return null;
  } catch {
    return null;
  }
};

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
    title: 'Performance-Focused Experience',
    description:
      'Engineered to keep frame pacing steady and cut unnecessary overhead so Minecraft stays responsive in busy worlds and multiplayer lobbies.',
    detail: 'Lightweight runtime architecture without bloated background services.',
    spanWide: true,
  },
  {
    id: 'hud',
    index: '02',
    title: 'Customizable HUD',
    description:
      'Arrange, resize, and toggle on-screen elements cleanly so you only see the information you actually use.',
    detail: 'Snap-aligned layout positioning with instant visibility toggles.',
  },
  {
    id: 'mod-menu',
    index: '03',
    title: 'Advanced Mod Menu',
    description:
      'Browse, search, and configure built-in modules inside an organized overlay designed for quick mid-game adjustments.',
    detail: 'Structured categories and per-module settings in one place.',
  },
  {
    id: 'configs',
    index: '04',
    title: 'Personalized Configurations',
    description:
      'Keep dedicated configuration profiles for different servers or playstyles and switch between them whenever you need.',
    detail: 'Portable profile management for your HUD and module preferences.',
  },
  {
    id: 'interface',
    index: '05',
    title: 'Clean & Modern Interface',
    description:
      'A restrained dark interface built with clear hierarchy, legible typography, and responsive controls instead of visual noise.',
    detail: 'Consistent design language across both the launcher and in-game menus.',
    spanWide: true,
  },
  {
    id: 'updates',
    index: '06',
    title: 'Easy Installation & Updates',
    description:
      'Get started quickly with the Windows release packaged on GitHub Releases and stay current with straightforward updates.',
    detail: 'Direct Windows installer distribution via GitHub Releases.',
  },
];

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

export const FAQS: FaqItem[] = [
  {
    id: 'what-is-cirrus',
    question: 'What is Cirrus Client?',
    answer:
      'Cirrus Client is a Minecraft client focused on performance, customization, and a clean, modern user experience. It brings together a customizable HUD, an organized mod menu, and profile-based configurations in a streamlined interface.',
  },
  {
    id: 'supported-versions',
    question: 'Which Minecraft versions are supported?',
    answer:
      'Supported Minecraft: Java Edition versions are listed directly with each release notes entry on GitHub Releases. Check the latest Windows release or join the official Discord server for up-to-date version compatibility.',
  },
  {
    id: 'how-to-install',
    question: 'How do I install it?',
    answer:
      'Click the Windows download button in the Download section to get the latest stable Windows release from GitHub Releases. Run the installer, follow the setup steps, sign in with your Minecraft account, and launch the game.',
  },
  {
    id: 'is-it-free',
    question: 'Is Cirrus Client free?',
    answer:
      'Yes. Cirrus Client is free to download and use on Windows.',
  },
  {
    id: 'linux-support',
    question: 'When will Linux support arrive?',
    answer:
      'Native Linux support is currently in active development. We do not have a confirmed release date yet—progress updates and release announcements will be shared on GitHub Releases and in the Cirrus Client Discord.',
  },
];
