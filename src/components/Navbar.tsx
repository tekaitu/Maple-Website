import {
  Bell,
  Bug,
  Download,
  ExternalLink,
  Gauge,
  LayoutGrid,
  Menu,
  Moon,
  Rocket,
  Sparkles,
  Sun,
  Users,
  X,
} from 'lucide-react';
import {MouseEvent as ReactMouseEvent, useEffect, useRef, useState} from 'react';
import {ExternalLinkType, siteConfig} from '../config/site';
import {smoothScrollToHash} from '../lib/smoothScroll';
import {ActionLink} from './ActionLink';
import {MapleLogo} from './CirrusLogo';
import {DiscordIcon} from './Icons';

const BETA_DOWNLOAD_NOTICE =
  'Beta Tester access required — apply in Discord #support to unlock downloads.';

interface NavbarProps {
  onExternalAction: (type: ExternalLinkType) => void;
  onApplyBeta: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

const navLinks = [
  {label: 'Features', href: '#features', icon: Sparkles},
  {label: 'Mods', href: '#mods', icon: LayoutGrid},
  {label: 'Performance', href: '#performance', icon: Gauge},
  {label: 'Launcher', href: '#launcher', icon: Rocket},
  {label: 'Team', href: '#team', icon: Users},
];

// Auto-deletes after a few days (Nov 29, 2026)
const REBRAND_ANNOUNCEMENT_EXPIRES_AT = Date.parse('2026-11-29T23:59:59-08:00');

export function Navbar({
  onExternalAction,
  onApplyBeta,
  isDark,
  onToggleTheme,
}: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [announcementOpen, setAnnouncementOpen] = useState(false);
  const [hasReadAnnouncement, setHasReadAnnouncement] = useState(false);
  const [activeHref, setActiveHref] = useState<string>('#home');
  const notificationRef = useRef<HTMLDivElement | null>(null);

  const nowMs = Date.now();
  const hasActiveRebrandAnnouncement = nowMs < REBRAND_ANNOUNCEMENT_EXPIRES_AT;
  const daysRemaining = hasActiveRebrandAnnouncement
    ? Math.max(1, Math.ceil((REBRAND_ANNOUNCEMENT_EXPIRES_AT - nowMs) / 86_400_000))
    : 0;

  useEffect(() => {
    const popupTimer = window.setTimeout(() => {
      setAnnouncementOpen(true);
    }, 450);

    return () => window.clearTimeout(popupTimer);
  }, []);

  useEffect(() => {
    if (!announcementOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAnnouncementOpen(false);
      }
    };

    const handlePointerDown = (event: MouseEvent) => {
      if (
        notificationRef.current &&
        !notificationRef.current.contains(event.target as Node)
      ) {
        setAnnouncementOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [announcementOpen]);

  useEffect(() => {
    const sectionIds = ['home', ...navLinks.map((link) => link.href.slice(1))];

    const updateActiveSection = () => {
      const headerHeight = notificationRef.current?.offsetHeight ?? 64;
      const probeY = window.scrollY + headerHeight + 80;
      let currentHref = '#home';

      for (const id of sectionIds) {
        const el = document.getElementById(id);
        if (!el) continue;
        const top = el.getBoundingClientRect().top + window.scrollY;
        if (probeY >= top) {
          currentHref = `#${id}`;
        }
      }

      setActiveHref(currentHref);
    };

    updateActiveSection();
    window.addEventListener('scroll', updateActiveSection, {passive: true});
    return () => window.removeEventListener('scroll', updateActiveSection);
  }, []);

  const handleNavClick = (
    event: ReactMouseEvent<HTMLAnchorElement>,
    href: string
  ) => {
    if (!href.startsWith('#')) return;
    const targetId = href.slice(1);
    const targetElement = document.getElementById(targetId);
    if (!targetElement) return;

    const headerHeight = notificationRef.current?.offsetHeight ?? 64;
    if (!smoothScrollToHash(href, headerHeight + 8)) return;

    event.preventDefault();
    setMobileOpen(false);
    setAnnouncementOpen(false);
    setActiveHref(href);
  };

  const toggleAnnouncement = () => {
    setAnnouncementOpen((prev) => {
      const next = !prev;
      if (next) setHasReadAnnouncement(true);
      return next;
    });
  };

  return (
    <header className="sticky top-0 z-50 border-b border-[#E25303]/[0.12] bg-[#FFF5EE]/85 backdrop-blur-md transition-colors duration-200 dark:border-white/[0.14] dark:bg-[#2E1001]/85">
      <div
        ref={notificationRef}
        className="relative mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8"
      >
        <a
          href="#home"
          onClick={(event) => handleNavClick(event, '#home')}
          className="flex shrink-0 items-center gap-2.5 text-slate-950 dark:text-white"
        >
          <MapleLogo size="lg" />
          <span className="whitespace-nowrap font-display text-base font-extrabold tracking-[0.06em] uppercase">
            {siteConfig.brand.name}
          </span>
        </a>

        <nav className="hidden items-center gap-5 lg:flex" aria-label="Main navigation">
          {navLinks.map((link) => {
            const Icon = link.icon;
            const isActive = activeHref === link.href;
            return (
              <a
                key={link.href}
                href={link.href}
                onClick={(event) => handleNavClick(event, link.href)}
                aria-current={isActive ? 'location' : undefined}
                className={`inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'text-[#E25303] dark:text-white'
                    : 'text-slate-700 hover:text-[#E25303] dark:text-[#F4D9CA] dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
                <span>{link.label}</span>
              </a>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          <button
            type="button"
            onClick={toggleAnnouncement}
            aria-expanded={announcementOpen}
            aria-label="Open announcements"
            title="Announcements"
            className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-900/[0.08] bg-white/85 text-slate-700 shadow-xs transition-all hover:bg-white hover:text-[#E25303] dark:border-white/[0.15] dark:bg-[#220B01]/80 dark:text-[#F4D9CA] dark:hover:bg-[#381402] dark:hover:text-white"
          >
            <Bell className="h-4 w-4" />
            {!hasReadAnnouncement && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[#E25303] ring-2 ring-white dark:bg-[#FF9E66] dark:ring-[#220B01]"
              />
            )}
          </button>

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
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-900/[0.08] bg-white/85 text-[#E25303] shadow-xs transition-all hover:border-[#5865F2] hover:bg-[#5865F2] hover:text-white dark:border-white/[0.15] dark:bg-[#220B01]/80 dark:text-[#F4D9CA] dark:hover:border-[#5865F2] dark:hover:bg-[#5865F2] dark:hover:text-white"
          >
            <DiscordIcon className="h-4 w-4" />
          </ActionLink>

          <button
            type="button"
            onClick={onApplyBeta}
            className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-600 hover:text-white dark:border-emerald-400/35 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-500 dark:hover:text-slate-950"
          >
            <Bug className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Apply for Beta</span>
          </button>

          <span
            title={BETA_DOWNLOAD_NOTICE}
            className="group/dl relative inline-flex cursor-not-allowed"
          >
            <button
              type="button"
              disabled
              aria-disabled="true"
              className="pointer-events-none inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white opacity-60 shadow-[0_6px_18px_rgba(226,83,3,0.28)] dark:bg-white dark:text-black dark:shadow-[0_6px_18px_rgba(255,255,255,0.12)]"
            >
              <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Download</span>
            </button>
            <span
              role="tooltip"
              className="pointer-events-none invisible absolute top-full right-0 z-50 mt-2 w-64 rounded-xl border border-[#E25303]/20 bg-white px-3 py-2 text-center text-xs font-medium leading-snug text-slate-800 opacity-0 shadow-xl transition-all duration-150 group-hover/dl:visible group-hover/dl:opacity-100 dark:border-white/[0.16] dark:bg-[#220B02] dark:text-[#FCEFE8]"
            >
              {BETA_DOWNLOAD_NOTICE}
            </span>
          </span>
        </div>

        <div className="flex items-center gap-2 md:hidden">
          <button
            type="button"
            onClick={toggleAnnouncement}
            aria-expanded={announcementOpen}
            aria-label="Open announcements"
            className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-900/[0.08] bg-white/85 text-slate-700 dark:border-white/[0.15] dark:bg-[#220B01]/80 dark:text-[#F4D9CA]"
          >
            <Bell className="h-4 w-4" />
            {!hasReadAnnouncement && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[#E25303] ring-2 ring-white dark:bg-[#FF9E66] dark:ring-[#220B01]"
              />
            )}
          </button>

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
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-900/[0.08] bg-white/85 text-[#E25303] transition-all hover:border-[#5865F2] hover:bg-[#5865F2] hover:text-white dark:border-white/[0.15] dark:bg-[#220B01]/80 dark:text-[#F4D9CA] dark:hover:border-[#5865F2] dark:hover:bg-[#5865F2] dark:hover:text-white"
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

        {/* Announcements Popover (auto-pops up on load to announce Beta Tester applications) */}
        {announcementOpen && (
          <div
            role="dialog"
            aria-label="Announcements"
            className="absolute top-[calc(100%+0.5rem)] right-4 left-4 z-50 rounded-2xl border border-[#E25303]/25 bg-white/97 p-4 text-slate-900 shadow-[0_22px_56px_rgba(15,23,42,0.2)] backdrop-blur-xl sm:left-auto sm:w-[420px] dark:border-white/[0.18] dark:bg-[#220B02]/97 dark:text-white dark:shadow-[0_24px_60px_rgba(0,0,0,0.65)]"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-900/[0.08] pb-2.5 dark:border-white/[0.1]">
              <div className="flex items-center gap-2">
                <Bell className="h-3.5 w-3.5 text-[#E25303] dark:text-[#FF9E66]" aria-hidden="true" />
                <span className="text-xs font-bold tracking-wide text-slate-900 uppercase dark:text-white">
                  Announcements
                </span>
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                  Beta Open
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  setAnnouncementOpen(false);
                  setHasReadAnnouncement(true);
                }}
                aria-label="Close announcements"
                className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-900/[0.06] hover:text-slate-900 dark:text-[#C99B83] dark:hover:bg-white/[0.1] dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Beta Tester Access Announcement */}
            <div className="mt-3 rounded-xl border border-emerald-500/25 bg-emerald-50/75 p-3.5 dark:border-emerald-400/25 dark:bg-emerald-950/35">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-950 dark:text-white">
                  <Bug className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>Want to unlock the Download button?</span>
                </span>
              </div>

              <p className="mt-1.5 text-[13px] leading-relaxed text-slate-700 dark:text-[#F4D9CA]">
                Apply to become a{' '}
                <strong className="font-semibold text-emerald-700 dark:text-emerald-300">
                  Beta Tester
                </strong>{' '}
                to get download access! Head straight to our Discord{' '}
                <a
                  href={siteConfig.links.discordSupportChannel}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center rounded bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/25 dark:bg-emerald-500/20 dark:text-emerald-300 dark:hover:bg-emerald-500/35"
                >
                  #support
                </a>{' '}
                channel and{' '}
                <strong className="font-semibold text-slate-950 dark:text-white">
                  open a ticket
                </strong>
                .
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <a
                  href={siteConfig.links.discordSupportChannel}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
                >
                  <Bug className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Open Ticket in #support</span>
                  <ExternalLink className="h-3 w-3 opacity-85" aria-hidden="true" />
                </a>

                <button
                  type="button"
                  onClick={() => {
                    setAnnouncementOpen(false);
                    setHasReadAnnouncement(true);
                    onApplyBeta();
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 dark:border-emerald-400/25 dark:bg-[#220B02] dark:text-emerald-300 dark:hover:bg-emerald-950/60"
                >
                  <span>Apply Details</span>
                </button>
              </div>
            </div>

            {hasActiveRebrandAnnouncement && (
              <div className="mt-3 border-t border-slate-900/[0.08] pt-3 dark:border-white/[0.1]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-slate-950 dark:text-white">
                    <img
                      src="/assets/aistudio/cirrus-logo.png"
                      alt="Cirrus logo"
                      className="h-4 w-4 shrink-0 object-contain invert select-none dark:invert-0"
                      draggable={false}
                    />
                    <span>Cirrus Client becomes</span>
                    <img
                      src={siteConfig.assets.logoMark}
                      alt="Maple logo"
                      className="h-5 w-5 shrink-0 scale-[1.35] object-contain select-none"
                      draggable={false}
                    />
                    <span>Maple Client</span>
                  </div>
                  <span className="rounded bg-[#FFF1E8] px-1.5 py-0.5 text-[10px] font-semibold text-[#E25303] dark:bg-[#381402] dark:text-[#FFB58A]">
                    Deletes in {daysRemaining} {daysRemaining === 1 ? 'day' : 'days'}
                  </span>
                </div>

                <p className="mt-2 text-xs leading-relaxed text-slate-700 dark:text-[#F4D9CA]">
                  <span className="mr-1.5 inline-block rounded bg-[#5865F2]/15 px-1.5 py-0.5 font-semibold text-[#5865F2] dark:bg-[#5865F2]/30 dark:text-[#C7CEFF]">
                    @everyone
                  </span>
                  We’re officially rebranding! Say goodbye to Cirrus and hello to Maple Client.
                  Same great features, brand new identity. Let us know what you think of the new
                  name/logo and give us ideas in{' '}
                  <ActionLink
                    linkType="discord"
                    onMissingLink={onExternalAction}
                    className="inline-flex items-center rounded bg-[#5865F2]/15 px-1.5 py-0.5 font-semibold text-[#5865F2] transition-colors hover:bg-[#5865F2]/25 dark:bg-[#5865F2]/30 dark:text-[#C7CEFF] dark:hover:bg-[#5865F2]/45"
                  >
                    💡・suggestions
                  </ActionLink>
                  .
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {mobileOpen && (
        <div className="border-t border-slate-900/[0.08] bg-[#FFF5EE] px-4 py-4 dark:border-white/[0.12] dark:bg-[#2E1001] md:hidden">
          <nav className="flex flex-col gap-1.5" aria-label="Mobile navigation">
            {navLinks.map((link) => {
              const Icon = link.icon;
              const isActive = activeHref === link.href;
              return (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={(event) => handleNavClick(event, link.href)}
                  aria-current={isActive ? 'location' : undefined}
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-white/90 text-[#E25303] dark:bg-[#431802] dark:text-white'
                      : 'text-slate-700 hover:bg-white/80 hover:text-[#E25303] dark:text-[#F4D9CA] dark:hover:bg-[#431802] dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 opacity-75" aria-hidden="true" />
                  <span>{link.label}</span>
                </a>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onApplyBeta();
              }}
              className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-600 hover:text-white dark:border-emerald-400/35 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-500 dark:hover:text-slate-950"
            >
              <Bug className="h-4 w-4" aria-hidden="true" />
              <span>Apply for Beta Tester</span>
            </button>
            <span
              title={BETA_DOWNLOAD_NOTICE}
              className="group/dl relative mt-1.5 flex w-full cursor-not-allowed"
            >
              <button
                type="button"
                disabled
                aria-disabled="true"
                className="pointer-events-none inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#E25303] px-4 py-2.5 text-sm font-semibold text-white opacity-60 dark:bg-white dark:text-black"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Download</span>
              </button>
              <span
                role="tooltip"
                className="pointer-events-none invisible absolute top-full left-1/2 z-50 mt-2 w-64 -translate-x-1/2 rounded-xl border border-[#E25303]/20 bg-white px-3 py-2 text-center text-xs font-medium leading-snug text-slate-800 opacity-0 shadow-xl transition-all duration-150 group-hover/dl:visible group-hover/dl:opacity-100 dark:border-white/[0.16] dark:bg-[#220B02] dark:text-[#FCEFE8]"
              >
                {BETA_DOWNLOAD_NOTICE}
              </span>
            </span>
          </nav>
        </div>
      )}
    </header>
  );
}
