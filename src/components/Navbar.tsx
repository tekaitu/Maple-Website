import {
  Download,
  Gauge,
  LayoutGrid,
  Menu,
  Moon,
  Rocket,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import {useState} from 'react';
import {ExternalLinkType, siteConfig} from '../config/site';
import {downloadLatestWindowsRelease} from '../lib/github';
import {ActionLink} from './ActionLink';
import {MapleLogo} from './CirrusLogo';
import {DiscordIcon} from './Icons';

interface NavbarProps {
  onExternalAction: (type: ExternalLinkType) => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

const navLinks = [
  {label: 'Features', href: '#features', icon: Sparkles},
  {label: 'Mods', href: '#mods', icon: LayoutGrid},
  {label: 'Performance', href: '#performance', icon: Gauge},
  {label: 'Launcher', href: '#launcher', icon: Rocket},
];

export function Navbar({onExternalAction, isDark, onToggleTheme}: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);

  const handleDirectDownload = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    setMobileOpen(false);
    try {
      await downloadLatestWindowsRelease();
    } finally {
      window.setTimeout(() => setIsDownloading(false), 900);
    }
  };

  return (
    <header className="sticky top-0 z-50 border-b border-[#E25303]/[0.12] bg-[#FFF5EE]/85 backdrop-blur-md transition-colors duration-200 dark:border-white/[0.14] dark:bg-[#2E1001]/85">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <a
          href="#home"
          className="flex shrink-0 items-center gap-2.5 text-slate-950 dark:text-white"
        >
          <MapleLogo size="md" />
          <span className="whitespace-nowrap font-display text-base font-extrabold tracking-[0.06em] uppercase">
            {siteConfig.brand.name}
          </span>
        </a>

        <nav className="hidden items-center gap-6 lg:flex">
          {navLinks.map((link) => {
            const Icon = link.icon;
            return (
              <a
                key={link.href}
                href={link.href}
                className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 text-sm font-medium text-slate-700 transition-colors hover:text-[#E25303] dark:text-[#F4D9CA] dark:hover:text-white"
              >
                <Icon className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
                <span>{link.label}</span>
              </a>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2.5 md:flex">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-900/[0.08] bg-white/85 text-slate-700 shadow-xs transition-all hover:bg-white hover:text-[#E25303] dark:border-white/[0.15] dark:bg-[#220B01]/80 dark:text-[#F4D9CA] dark:hover:bg-[#381402] dark:hover:text-white"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <ActionLink
            linkType="discord"
            onMissingLink={onExternalAction}
            aria-label="Join Maple Client Discord"
            title="Join Discord"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-900/[0.08] bg-white/85 text-[#E25303] shadow-xs transition-all hover:bg-white hover:text-[#C74602] dark:border-white/[0.15] dark:bg-[#220B01]/80 dark:text-[#FF9E66] dark:hover:bg-[#381402] dark:hover:text-white"
          >
            <DiscordIcon className="h-4 w-4" />
          </ActionLink>

          <button
            type="button"
            onClick={() => void handleDirectDownload()}
            disabled={isDownloading}
            className="inline-flex whitespace-nowrap shrink-0 cursor-pointer items-center gap-2 rounded-lg bg-[#E25303] px-4 py-2 text-sm font-semibold text-white shadow-[0_6px_18px_rgba(226,83,3,0.34),inset_0_1px_0_rgba(255,255,255,0.22)] transition-all hover:bg-[#C74602] disabled:cursor-wait disabled:opacity-85 dark:bg-white dark:text-black dark:shadow-[0_6px_18px_rgba(255,255,255,0.16)] dark:hover:bg-neutral-200"
          >
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{isDownloading ? 'Downloading...' : 'Download'}</span>
          </button>
        </div>

        <div className="flex items-center gap-2 md:hidden">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-900/[0.08] bg-white/85 text-slate-700 dark:border-white/[0.15] dark:bg-[#220B01]/80 dark:text-[#F4D9CA]"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <ActionLink
            linkType="discord"
            onMissingLink={onExternalAction}
            aria-label="Join Maple Client Discord"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-900/[0.08] bg-white/85 text-[#E25303] dark:border-white/[0.15] dark:bg-[#220B01]/80 dark:text-[#FF9E66]"
          >
            <DiscordIcon className="h-4 w-4" />
          </ActionLink>

          <button
            type="button"
            aria-label="Toggle navigation menu"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-900/[0.08] bg-white/85 text-slate-700 hover:text-slate-950 dark:border-white/[0.15] dark:bg-[#220B01]/80 dark:text-[#F4D9CA] dark:hover:text-white"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-slate-900/[0.08] bg-[#FFF5EE] px-4 py-4 dark:border-white/[0.12] dark:bg-[#2E1001] md:hidden">
          <nav className="flex flex-col gap-1.5">
            {navLinks.map((link) => {
              const Icon = link.icon;
              return (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-white/80 hover:text-[#E25303] dark:text-[#F4D9CA] dark:hover:bg-[#431802] dark:hover:text-white"
                >
                  <Icon className="h-4 w-4 opacity-75" aria-hidden="true" />
                  <span>{link.label}</span>
                </a>
              );
            })}
            <button
              type="button"
              onClick={() => void handleDirectDownload()}
              disabled={isDownloading}
              className="mt-2 inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#E25303] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#C74602] disabled:cursor-wait disabled:opacity-85 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{isDownloading ? 'Downloading...' : 'Download'}</span>
            </button>
          </nav>
        </div>
      )}
    </header>
  );
}
