import {
  Bell,
  Boxes,
  Bug,
  ExternalLink,
  HelpCircle,
  LifeBuoy,
  Menu,
  Moon,
  Rocket,
  Shield,
  ShoppingBag,
  SlidersHorizontal,
  Sun,
  User,
  X,
} from 'lucide-react';
import {
  ComponentType,
  MouseEvent as ReactMouseEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import {ExternalLinkType, siteConfig} from '../config/site';
import {usePlatform} from '../context/PlatformContext';
import {announceOverlayOpen, subscribeOverlayClose} from '../lib/overlayCoordination';
import {PageRoute} from '../lib/router';
import {AccountAvatar} from './AccountAvatar';
import {ActionLink} from './ActionLink';
import {MapleLogo} from './CirrusLogo';
import {DiscordIcon} from './Icons';
import {EquippedBadgeEmblem, MapleAccountIcon, MaplePlusBadge} from './MaplePlusBadge';
import {MapleShardIcon} from './MapleShardIcon';

interface NavbarProps {
  onExternalAction: (type: ExternalLinkType) => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

const NAV_LINKS: {
  label: string;
  hash: string;
  icon: ComponentType<{className?: string}>;
}[] = [
  {label: 'Features', hash: '#features', icon: SlidersHorizontal},
  {label: 'Mods', hash: '#mods', icon: Boxes},
  {label: 'Launcher', hash: '#launcher', icon: Rocket},
  {label: 'Discord', hash: '#discord', icon: DiscordIcon},
  {label: 'FAQ', hash: '#faq', icon: HelpCircle},
];

const REBRAND_ANNOUNCEMENT_EXPIRES_AT = Date.parse('2026-11-29T23:59:59-08:00');
const BETA_ANNOUNCEMENT_EXPIRES_AT = Date.parse('2026-12-26T23:59:59-08:00');

export function Navbar({onExternalAction, isDark, onToggleTheme}: NavbarProps) {
  const {route, navigate, account, openMaplePlusModal} = usePlatform();
  const isStaff =
    account !== null &&
    (account.role === 'admin' || account.role === 'staff' || account.role === 'moderator');
  const isMaplePlusSubscriber = Boolean(account?.maplePlus || account?.maplePlusActive);
  const displayUsername = account
    ? account.linkedMinecraft?.currentUsername ??
      account.linkedDiscord?.globalName ??
      account.handle
    : null;
  const [mobileOpen, setMobileOpen] = useState(false);
  const [announcementOpen, setAnnouncementOpen] = useState(false);
  const [hasReadAnnouncement, setHasReadAnnouncement] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const notificationRef = useRef<HTMLDivElement | null>(null);

  const nowMs = Date.now();
  const hasActiveRebrandAnnouncement = nowMs < REBRAND_ANNOUNCEMENT_EXPIRES_AT;
  const rebrandDaysRemaining = hasActiveRebrandAnnouncement
    ? Math.max(1, Math.ceil((REBRAND_ANNOUNCEMENT_EXPIRES_AT - nowMs) / 86_400_000))
    : 0;

  const hasActiveBetaAnnouncement = nowMs < BETA_ANNOUNCEMENT_EXPIRES_AT;
  const betaDaysRemaining = hasActiveBetaAnnouncement
    ? Math.max(1, Math.ceil((BETA_ANNOUNCEMENT_EXPIRES_AT - nowMs) / 86_400_000))
    : 0;

  const hasAnyActiveAnnouncement =
    hasActiveBetaAnnouncement || hasActiveRebrandAnnouncement;

  useEffect(() => {
    let rafId = 0;
    const syncScroll = () => {
      rafId = 0;
      setIsScrolled(window.scrollY > 40);
    };
    const onScroll = () => {
      if (rafId === 0) {
        rafId = window.requestAnimationFrame(syncScroll);
      }
    };
    syncScroll();
    window.addEventListener('scroll', onScroll, {passive: true});
    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
    };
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

    announceOverlayOpen('navbar-announcement');
    const unsubOverlay = subscribeOverlayClose('navbar-announcement', () => {
      setAnnouncementOpen(false);
    });

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      unsubOverlay();
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [announcementOpen]);

  useEffect(() => {
    if (!mobileOpen) return;
    announceOverlayOpen('navbar-mobile');
    const unsubOverlay = subscribeOverlayClose('navbar-mobile', () => {
      setMobileOpen(false);
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      unsubOverlay();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileOpen]);

  const handleAnchorClick = (
    event: ReactMouseEvent<HTMLAnchorElement>,
    hash: string,
  ) => {
    event.preventDefault();
    setMobileOpen(false);
    setAnnouncementOpen(false);
    navigate('home', 'overview', hash);
  };

  const handleRouteClick = (
    event: ReactMouseEvent<HTMLAnchorElement>,
    targetRoute: PageRoute,
  ) => {
    event.preventDefault();
    setMobileOpen(false);
    setAnnouncementOpen(false);
    navigate(targetRoute);
  };

  const toggleAnnouncement = () => {
    setAnnouncementOpen((prev) => {
      const next = !prev;
      if (next) {
        setMobileOpen(false);
        setHasReadAnnouncement(true);
      }
      return next;
    });
  };

  return (
    <header
      className={`fixed z-40 transition-all duration-200 ${
        isScrolled
          ? 'top-3 left-1/2 w-fit max-w-[calc(100vw-1.25rem)] -translate-x-1/2 rounded-full border border-white/65 bg-white/55 shadow-[0_12px_36px_rgba(15,23,42,0.14),inset_0_1px_0_rgba(255,255,255,0.85)] ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 dark:border-white/[0.16] dark:bg-[#141416]/80 dark:ring-white/[0.06] dark:shadow-[0_16px_44px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.16)]'
          : 'top-0 right-0 left-0 border-b border-[#E25303]/12 bg-[#FFF3EC]/85 backdrop-blur-md dark:border-white/[0.1] dark:bg-[#0D0D0F]/90'
      }`}
    >
      <div
        ref={notificationRef}
        className={`relative flex items-center justify-between transition-all duration-200 ${
          isScrolled
            ? 'h-12 gap-2 px-2 sm:gap-2.5 sm:px-2.5'
            : 'mx-auto h-16 max-w-7xl gap-3 px-4 sm:px-6 lg:px-8'
        }`}
      >
        <a
          href="/"
          onClick={(event) => handleRouteClick(event, 'home')}
          aria-label={siteConfig.brand.name}
          className={`flex shrink-0 items-center text-slate-950 dark:text-white ${
            isScrolled
              ? 'h-8 w-8 justify-center rounded-full border border-white/70 bg-white/65 shadow-xs transition-transform hover:scale-105 dark:border-white/18 dark:bg-white/[0.1]'
              : 'gap-2'
          }`}
        >
          <MapleLogo size={isScrolled ? 'sm' : 'lg'} />
          {!isScrolled && (
            <span className="whitespace-nowrap font-display text-base font-extrabold tracking-[0.05em] uppercase">
              {siteConfig.brand.shortName}
              <span className="hidden xl:inline"> Client</span>
            </span>
          )}
        </a>

        {isScrolled && (
          <span
            aria-hidden="true"
            className="hidden h-5 w-px shrink-0 bg-slate-900/12 lg:block dark:bg-white/16"
          />
        )}

        {/* Top selecting bar: full text at top, minimizes smoothly into compact glass dock icons on scroll */}
        <nav
          className={`hidden items-center lg:flex ${
            isScrolled ? 'gap-1' : 'gap-4 xl:gap-6'
          }`}
          aria-label="Main navigation"
        >
          {NAV_LINKS.map((item) => {
            const Icon = item.icon;
            return (
              <a
                key={item.hash}
                href={`/${item.hash}`}
                onClick={(event) => handleAnchorClick(event, item.hash)}
                aria-label={item.label}
                title={item.label}
                className={`group relative shrink-0 transition-colors duration-150 ${
                  isScrolled
                    ? 'inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-700 hover:bg-white/65 hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:bg-white/[0.12] dark:hover:text-[#F09A5A]'
                    : 'whitespace-nowrap text-sm font-medium text-slate-700 hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:text-white'
                }`}
              >
                {isScrolled ? (
                  <>
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    <span
                      role="tooltip"
                      className="pointer-events-none invisible absolute top-full left-1/2 z-50 mt-2.5 -translate-x-1/2 whitespace-nowrap rounded-lg border border-white/60 bg-white/85 px-2.5 py-1 text-[11px] font-semibold text-slate-900 opacity-0 shadow-lg backdrop-blur-xl transition-opacity duration-150 group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100 dark:border-white/18 dark:bg-[#202024]/95 dark:text-white"
                    >
                      {item.label}
                    </span>
                  </>
                ) : (
                  <span>{item.label}</span>
                )}
              </a>
            );
          })}

          <a
            href="/store"
            onClick={(event) => handleRouteClick(event, 'store')}
            aria-current={route.page === 'store' ? 'page' : undefined}
            aria-label="Store"
            title="Store"
            className={`group relative shrink-0 transition-colors duration-150 ${
              isScrolled
                ? `inline-flex h-8 w-8 items-center justify-center rounded-full ${
                    route.page === 'store'
                      ? 'bg-[#E25303]/16 text-[#E25303] dark:bg-[#C65A24]/20 dark:text-[#F09A5A]'
                      : 'text-slate-700 hover:bg-white/65 hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:bg-white/[0.12] dark:hover:text-[#F09A5A]'
                  }`
                : `whitespace-nowrap text-sm ${
                    route.page === 'store'
                      ? 'font-semibold text-[#E25303] dark:text-[#F09A5A]'
                      : 'font-medium text-slate-700 hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:text-white'
                  }`
            }`}
          >
            {isScrolled ? (
              <>
                <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                <span
                  role="tooltip"
                  className="pointer-events-none invisible absolute top-full left-1/2 z-50 mt-2.5 -translate-x-1/2 whitespace-nowrap rounded-lg border border-white/60 bg-white/85 px-2.5 py-1 text-[11px] font-semibold text-slate-900 opacity-0 shadow-lg backdrop-blur-xl transition-opacity duration-150 group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100 dark:border-white/18 dark:bg-[#202024]/95 dark:text-white"
                >
                  Store
                </span>
              </>
            ) : (
              <span>Store</span>
            )}
          </a>

          <a
            href="/shards"
            onClick={(event) => handleRouteClick(event, 'shards')}
            aria-current={route.page === 'shards' ? 'page' : undefined}
            aria-label="Shards"
            title="Shards"
            className={`group relative shrink-0 transition-colors duration-150 ${
              isScrolled
                ? `inline-flex h-8 w-8 items-center justify-center rounded-full ${
                    route.page === 'shards'
                      ? 'bg-[#E25303]/16 text-[#E25303] dark:bg-[#C65A24]/20 dark:text-[#F09A5A]'
                      : 'text-slate-700 hover:bg-white/65 hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:bg-white/[0.12] dark:hover:text-[#F09A5A]'
                  }`
                : `whitespace-nowrap text-sm ${
                    route.page === 'shards'
                      ? 'font-semibold text-[#E25303] dark:text-[#F09A5A]'
                      : 'font-medium text-slate-700 hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:text-white'
                  }`
            }`}
          >
            {isScrolled ? (
              <>
                <MapleShardIcon className="h-4 w-4" />
                <span
                  role="tooltip"
                  className="pointer-events-none invisible absolute top-full left-1/2 z-50 mt-2.5 -translate-x-1/2 whitespace-nowrap rounded-lg border border-white/60 bg-white/85 px-2.5 py-1 text-[11px] font-semibold text-slate-900 opacity-0 shadow-lg backdrop-blur-xl transition-opacity duration-150 group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100 dark:border-white/18 dark:bg-[#202024]/95 dark:text-white"
                >
                  Shards
                </span>
              </>
            ) : (
              <span>Shards</span>
            )}
          </a>

          <a
            href="/support"
            onClick={(event) => handleRouteClick(event, 'support')}
            aria-current={route.page === 'support' ? 'page' : undefined}
            aria-label="Support"
            title="Support"
            className={`group relative shrink-0 transition-colors duration-150 ${
              isScrolled
                ? `inline-flex h-8 w-8 items-center justify-center rounded-full ${
                    route.page === 'support'
                      ? 'bg-[#E25303]/16 text-[#E25303] dark:bg-[#C65A24]/20 dark:text-[#F09A5A]'
                      : 'text-slate-700 hover:bg-white/65 hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:bg-white/[0.12] dark:hover:text-[#F09A5A]'
                  }`
                : `whitespace-nowrap text-sm ${
                    route.page === 'support'
                      ? 'font-semibold text-[#E25303] dark:text-[#F09A5A]'
                      : 'font-medium text-slate-700 hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:text-white'
                  }`
            }`}
          >
            {isScrolled ? (
              <>
                <LifeBuoy className="h-4 w-4" aria-hidden="true" />
                <span
                  role="tooltip"
                  className="pointer-events-none invisible absolute top-full left-1/2 z-50 mt-2.5 -translate-x-1/2 whitespace-nowrap rounded-lg border border-white/60 bg-white/85 px-2.5 py-1 text-[11px] font-semibold text-slate-900 opacity-0 shadow-lg backdrop-blur-xl transition-opacity duration-150 group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100 dark:border-white/18 dark:bg-[#202024]/95 dark:text-white"
                >
                  Support
                </span>
              </>
            ) : (
              <span>Support</span>
            )}
          </a>

          {isStaff && (
            <a
              href="/staff"
              onClick={(event) => handleRouteClick(event, 'staff')}
              aria-current={route.page === 'staff' ? 'page' : undefined}
              aria-label="Panel"
              title="Panel"
              className={`group relative shrink-0 transition-colors duration-150 ${
                isScrolled
                  ? `inline-flex h-8 w-8 items-center justify-center rounded-full ${
                      route.page === 'staff'
                        ? 'bg-[#E25303]/16 text-[#E25303] dark:bg-[#C65A24]/20 dark:text-[#F09A5A]'
                        : 'text-slate-700 hover:bg-white/65 hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:bg-white/[0.12] dark:hover:text-[#F09A5A]'
                    }`
                  : `whitespace-nowrap text-sm ${
                      route.page === 'staff'
                        ? 'font-semibold text-[#E25303] dark:text-[#F09A5A]'
                        : 'font-medium text-slate-700 hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:text-white'
                    }`
              }`}
            >
              {isScrolled ? (
                <>
                  <Shield className="h-4 w-4" aria-hidden="true" />
                  <span
                    role="tooltip"
                    className="pointer-events-none invisible absolute top-full left-1/2 z-50 mt-2.5 -translate-x-1/2 whitespace-nowrap rounded-lg border border-white/60 bg-white/85 px-2.5 py-1 text-[11px] font-semibold text-slate-900 opacity-0 shadow-lg backdrop-blur-xl transition-opacity duration-150 group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100 dark:border-white/18 dark:bg-[#202024]/95 dark:text-white"
                  >
                    Panel
                  </span>
                </>
              ) : (
                <span>Panel</span>
              )}
            </a>
          )}
        </nav>

        {isScrolled && (
          <span
            aria-hidden="true"
            className="hidden h-5 w-px shrink-0 bg-slate-900/12 lg:block dark:bg-white/16"
          />
        )}

        {/* Side Utilities: Bell, Theme, Maple Leaf's, Maple+, and Account */}
        <div className="hidden items-center gap-1.5 lg:flex">
          <button
            type="button"
            onClick={toggleAnnouncement}
            aria-expanded={announcementOpen}
            aria-label="Open announcements"
            title="Announcements"
            className={`relative inline-flex shrink-0 items-center justify-center border transition-colors ${
              isScrolled
                ? 'h-8 w-8 rounded-full border-white/65 bg-white/50 text-slate-700 hover:bg-white/80 hover:text-[#E25303] dark:border-white/15 dark:bg-white/[0.08] dark:text-[#D2CCC6] dark:hover:bg-white/[0.16] dark:hover:text-white'
                : 'h-9 w-9 rounded-lg border-slate-900/10 bg-white/85 text-slate-700 shadow-xs hover:bg-white hover:text-[#E25303] dark:border-[#302A27] dark:bg-[#19191D]/95 dark:text-[#D2CCC6] dark:hover:bg-[#202024] dark:hover:text-white'
            }`}
          >
            <Bell className="h-4 w-4" />
            {hasAnyActiveAnnouncement && !hasReadAnnouncement && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white dark:ring-[#141416]"
              />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className={`inline-flex shrink-0 items-center justify-center border transition-colors ${
              isScrolled
                ? 'h-8 w-8 rounded-full border-white/65 bg-white/50 text-slate-700 hover:bg-white/80 hover:text-[#E25303] dark:border-white/15 dark:bg-white/[0.08] dark:text-[#D2CCC6] dark:hover:bg-white/[0.16] dark:hover:text-white'
                : 'h-9 w-9 rounded-lg border-slate-900/10 bg-white/85 text-slate-700 shadow-xs hover:bg-white hover:text-[#E25303] dark:border-[#302A27] dark:bg-[#19191D]/95 dark:text-[#D2CCC6] dark:hover:bg-[#202024] dark:hover:text-white'
            }`}
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <a
            href="/shards"
            onClick={(event) => handleRouteClick(event, 'shards')}
            aria-current={route.page === 'shards' ? 'page' : undefined}
            aria-label="Maple Leaf's"
            title="Maple Leaf's"
            className={`group relative inline-flex shrink-0 items-center justify-center border transition-colors ${
              isScrolled
                ? `h-8 w-8 rounded-full ${
                    route.page === 'shards'
                      ? 'border-[#E25303]/45 bg-[#FFF3EC] dark:border-amber-400/45 dark:bg-amber-500/15'
                      : 'border-white/65 bg-white/50 hover:bg-white/80 dark:border-white/15 dark:bg-white/[0.08] dark:hover:bg-white/[0.16]'
                  }`
                : `h-9 w-9 rounded-lg shadow-xs ${
                    route.page === 'shards'
                      ? 'border-[#E25303]/45 bg-[#FFF3EC] dark:border-amber-400/45 dark:bg-amber-500/15'
                      : 'border-slate-900/10 bg-white/85 hover:bg-white dark:border-[#302A27] dark:bg-[#19191D]/95 dark:hover:bg-[#202024]'
                  }`
            }`}
          >
            <MapleShardIcon className="h-5 w-5" />
            <span
              role="tooltip"
              className="pointer-events-none invisible absolute top-full left-1/2 z-50 mt-2.5 -translate-x-1/2 whitespace-nowrap rounded-lg border border-white/60 bg-white/85 px-2.5 py-1 text-[11px] font-semibold text-slate-900 opacity-0 shadow-lg backdrop-blur-xl transition-opacity duration-150 group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100 dark:border-white/18 dark:bg-[#202024]/95 dark:text-white"
            >
              Maple Leaf&apos;s
            </span>
          </a>

          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              setAnnouncementOpen(false);
              openMaplePlusModal();
            }}
            aria-label={isMaplePlusSubscriber ? 'Maple+ Subscription' : 'Subscribe to Maple+'}
            title={isMaplePlusSubscriber ? 'Manage Maple+ Subscription' : 'Subscribe to Maple+'}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border font-bold transition-all ${
              isScrolled
                ? 'h-8 px-2.5 text-xs'
                : 'h-9 px-3 text-xs shadow-xs'
            } ${
              isMaplePlusSubscriber
                ? 'border-amber-500/55 bg-[#FFF0E6] text-[#B44100] hover:bg-[#FFE3D1] dark:border-amber-400/55 dark:bg-[#19191D] dark:text-amber-200 dark:hover:bg-[#202024]'
                : 'border-amber-500/40 bg-[#FFF0E6] text-[#B44100] hover:border-amber-500/70 hover:bg-[#FFE3D1] dark:border-amber-400/45 dark:bg-[#19191D] dark:text-amber-200 dark:hover:bg-[#202024]'
            }`}
          >
            <MaplePlusBadge sizeClassName={isScrolled ? 'h-5 w-5' : 'h-6 w-6'} />
            <span>{isMaplePlusSubscriber ? 'Maple+' : 'Subscribe'}</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('account')}
            aria-label={account ? `Account (${displayUsername})` : 'Sign in with Microsoft'}
            title={
              account
                ? `${displayUsername} · ${account.shardsBalance.toLocaleString()} Maple Leaf's`
                : 'Sign in with Microsoft'
            }
            className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden border transition-colors ${
              isScrolled
                ? `h-8 gap-1.5 rounded-full px-2.5 text-xs font-semibold ${
                    route.page === 'account'
                      ? 'border-[#E25303]/55 bg-[#FFF3EC]/85 text-[#E25303] dark:border-[#C65A24]/45 dark:bg-white/[0.16] dark:text-white'
                      : 'border-white/65 bg-white/55 text-slate-900 hover:border-[#E25303]/45 hover:bg-white/85 dark:border-white/16 dark:bg-white/[0.08] dark:text-white dark:hover:border-[#E47735]/55 dark:hover:bg-white/[0.16]'
                  }`
                : account
                  ? `h-9 gap-2 rounded-lg px-2.5 text-xs font-semibold shadow-xs ${
                      route.page === 'account'
                        ? 'border-[#E25303] bg-[#E25303] text-white dark:border-white dark:bg-white dark:text-black'
                        : 'border-slate-900/10 bg-white/85 text-slate-900 hover:bg-white hover:text-[#E25303] dark:border-[#302A27] dark:bg-[#19191D]/95 dark:text-white dark:hover:bg-[#202024]'
                    }`
                  : `h-9 w-9 rounded-lg shadow-xs ${
                      route.page === 'account'
                        ? 'border-[#E25303] bg-[#E25303] text-white dark:border-white dark:bg-white dark:text-black'
                        : 'border-slate-900/10 bg-white/85 text-slate-700 hover:bg-white hover:text-[#E25303] dark:border-[#302A27] dark:bg-[#19191D]/95 dark:text-[#D2CCC6] dark:hover:bg-[#202024] dark:hover:text-white'
                    }`
            }`}
          >
            {isScrolled ? (
              <>
                <AccountAvatar
                  account={account}
                  sizeClassName="h-5 w-5"
                  roundedClassName="rounded-full"
                  textSizeClassName="text-[10px]"
                  className={account ? '' : 'bg-slate-900/10 text-slate-700 dark:bg-white/14 dark:text-white'}
                  showOnlineDot={Boolean(account)}
                />
                <MapleAccountIcon
                  isMaplePlus={isMaplePlusSubscriber}
                  primaryRoleId={account?.primaryRole?.id}
                  iconColorHex={account?.mapleIcon?.colorHex}
                  iconAssetPath={account?.mapleIcon?.iconAssetPath}
                  source={account?.mapleIcon?.source}
                  sizeClassName="h-4 w-4"
                />
                <span className="max-w-[96px] truncate whitespace-nowrap">
                  {displayUsername ?? 'Sign in'}
                </span>
                {account?.equippedBadge && (
                  <EquippedBadgeEmblem badge={account.equippedBadge} sizeClassName="h-3.5 w-3.5" />
                )}
              </>
            ) : account ? (
              <>
                <AccountAvatar
                  account={account}
                  sizeClassName="h-6 w-6"
                  roundedClassName="rounded-md"
                  textSizeClassName="text-xs"
                />
                <MapleAccountIcon
                  isMaplePlus={isMaplePlusSubscriber}
                  primaryRoleId={account.primaryRole?.id}
                  iconColorHex={account.mapleIcon?.colorHex}
                  iconAssetPath={account.mapleIcon?.iconAssetPath}
                  source={account.mapleIcon?.source}
                  sizeClassName="h-4 w-4"
                />
                <span className="max-w-[96px] truncate whitespace-nowrap">
                  {displayUsername}
                </span>
                {account.equippedBadge && (
                  <EquippedBadgeEmblem badge={account.equippedBadge} sizeClassName="h-3.5 w-3.5" />
                )}
              </>
            ) : (
              <User className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Tablet & Mobile Controls */}
        <div className="flex items-center gap-1.5 lg:hidden">
          <button
            type="button"
            onClick={toggleAnnouncement}
            aria-expanded={announcementOpen}
            aria-label="Open announcements"
            className={`relative inline-flex h-8 w-8 items-center justify-center border ${
              isScrolled
                ? 'rounded-full border-white/65 bg-white/50 text-slate-700 dark:border-white/15 dark:bg-white/[0.08] dark:text-[#D2CCC6]'
                : 'rounded-lg border-slate-900/10 bg-white/85 text-slate-700 dark:border-[#302A27] dark:bg-[#19191D]/95 dark:text-[#D2CCC6]'
            }`}
          >
            <Bell className="h-4 w-4" />
            {hasAnyActiveAnnouncement && !hasReadAnnouncement && (
              <span
                aria-hidden="true"
                className="absolute top-1 right-1 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white dark:ring-[#19191D]"
              />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className={`inline-flex h-8 w-8 items-center justify-center border ${
              isScrolled
                ? 'rounded-full border-white/65 bg-white/50 text-slate-700 dark:border-white/15 dark:bg-white/[0.08] dark:text-[#D2CCC6]'
                : 'rounded-lg border-slate-900/10 bg-white/85 text-slate-700 dark:border-[#302A27] dark:bg-[#19191D]/95 dark:text-[#D2CCC6]'
            }`}
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <a
            href="/shards"
            onClick={(event) => handleRouteClick(event, 'shards')}
            aria-current={route.page === 'shards' ? 'page' : undefined}
            aria-label="Maple Leaf's"
            title="Maple Leaf's"
            className={`hidden h-8 w-8 shrink-0 items-center justify-center border sm:inline-flex ${
              isScrolled
                ? 'rounded-full border-white/65 bg-white/50 dark:border-white/15 dark:bg-white/[0.08]'
                : 'rounded-lg border-slate-900/10 bg-white/85 dark:border-[#302A27] dark:bg-[#19191D]/95'
            }`}
          >
            <MapleShardIcon className="h-5 w-5" />
          </a>

          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              openMaplePlusModal();
            }}
            aria-label={isMaplePlusSubscriber ? 'Maple+ Subscription' : 'Subscribe to Maple+'}
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border px-0 text-xs font-bold sm:w-auto sm:px-2.5 ${
              isMaplePlusSubscriber
                ? 'border-amber-500/55 bg-[#FFF0E6] text-[#B44100] dark:border-amber-400/55 dark:bg-[#19191D] dark:text-amber-200'
                : 'border-amber-500/40 bg-[#FFF0E6] text-[#B44100] dark:border-amber-400/45 dark:bg-[#19191D] dark:text-amber-200'
            }`}
          >
            <MaplePlusBadge sizeClassName="h-5 w-5" />
            <span className="hidden sm:inline">{isMaplePlusSubscriber ? 'Maple+' : 'Subscribe'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              navigate('account');
            }}
            aria-label={account ? `Account (${displayUsername})` : 'Sign in with Microsoft'}
            className={`relative inline-flex h-8 items-center justify-center gap-1.5 overflow-hidden border px-2 text-xs font-semibold ${
              isScrolled
                ? 'rounded-full border-white/65 bg-white/55 text-slate-900 dark:border-white/16 dark:bg-white/[0.08] dark:text-white'
                : 'rounded-lg border-slate-900/10 bg-white/85 text-slate-800 dark:border-[#302A27] dark:bg-[#19191D]/95 dark:text-[#D2CCC6]'
            }`}
          >
            {account ? (
              <>
                <AccountAvatar
                  account={account}
                  sizeClassName="h-5 w-5"
                  roundedClassName="rounded-full"
                  textSizeClassName="text-[10px]"
                />
                <MapleAccountIcon
                  isMaplePlus={isMaplePlusSubscriber}
                  primaryRoleId={account.primaryRole?.id}
                  iconColorHex={account.mapleIcon?.colorHex}
                  iconAssetPath={account.mapleIcon?.iconAssetPath}
                  source={account.mapleIcon?.source}
                  sizeClassName="h-4 w-4"
                />
                <span className="max-w-[72px] truncate whitespace-nowrap">
                  {displayUsername}
                </span>
                {account.equippedBadge && (
                  <EquippedBadgeEmblem badge={account.equippedBadge} sizeClassName="h-3.5 w-3.5" />
                )}
              </>
            ) : (
              <User className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            aria-label="Toggle navigation menu"
            onClick={() => setMobileOpen((prev) => !prev)}
            className={`inline-flex h-8 w-8 items-center justify-center border ${
              isScrolled
                ? 'rounded-full border-white/65 bg-white/50 text-slate-700 hover:text-slate-950 dark:border-white/15 dark:bg-white/[0.08] dark:text-[#D2CCC6] dark:hover:text-white'
                : 'rounded-lg border-slate-900/10 bg-white/85 text-slate-700 hover:text-slate-950 dark:border-[#302A27] dark:bg-[#19191D]/95 dark:text-[#D2CCC6] dark:hover:text-white'
            }`}
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>

        {/* Announcements Popover: 1-Month Red Beta Tester Announcement + Rebrand Notice */}
        {announcementOpen && (
          <div
            role="dialog"
            aria-label="Announcements"
            className={`absolute top-[calc(100%+0.625rem)] z-[55] rounded-2xl border p-4 text-slate-900 backdrop-blur-2xl backdrop-saturate-150 dark:text-white ${
              isScrolled
                ? 'left-1/2 w-[min(24rem,calc(100vw-1.5rem))] -translate-x-1/2 border-white/60 bg-white/82 shadow-[0_22px_56px_rgba(15,23,42,0.2)] sm:left-auto sm:right-0 sm:w-[400px] sm:translate-x-0 dark:border-white/16 dark:bg-[#19191D]/95 dark:shadow-[0_24px_60px_rgba(0,0,0,0.72)]'
                : 'right-4 left-4 border-red-500/25 bg-white/97 shadow-[0_22px_56px_rgba(15,23,42,0.18)] sm:left-auto sm:w-[420px] dark:border-red-400/25 dark:bg-[#19191D]/98 dark:shadow-[0_24px_60px_rgba(0,0,0,0.65)]'
            }`}
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-900/[0.08] pb-2.5 dark:border-white/[0.1]">
              <div className="flex items-center gap-2">
                <Bell className="h-3.5 w-3.5 text-red-600 dark:text-red-400" aria-hidden="true" />
                <span className="text-xs font-bold tracking-wide text-slate-950 uppercase dark:text-white">
                  Announcements
                </span>
                {hasActiveBetaAnnouncement && (
                  <span className="text-[11px] font-semibold text-red-600 dark:text-red-300">
                    · Ends in {betaDaysRemaining} {betaDaysRemaining === 1 ? 'day' : 'days'}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setAnnouncementOpen(false);
                  setHasReadAnnouncement(true);
                }}
                aria-label="Close announcements"
                className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-900/10 hover:text-slate-700 dark:text-[#A5A09B] dark:hover:bg-white/10 dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {hasActiveBetaAnnouncement ? (
              <div className="mt-3 rounded-xl border border-red-500/25 bg-red-50/90 p-3.5 dark:border-red-400/25 dark:bg-red-950/35">
                <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-950 dark:text-white">
                  <span className="inline-flex items-center gap-1.5">
                    <Bug className="h-3.5 w-3.5 text-red-600 dark:text-red-400" aria-hidden="true" />
                    <span>Beta Tester Applications Open</span>
                  </span>
                </div>

                <p className="mt-1.5 text-[13px] leading-relaxed text-slate-700 dark:text-[#D2CCC6]">
                  Want to unlock the Download button? Apply to become a{' '}
                  <strong className="font-semibold text-red-700 dark:text-red-300">
                    Beta Tester
                  </strong>{' '}
                  by opening a ticket in Discord{' '}
                  <a
                    href={siteConfig.links.discordSupportChannel}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-red-700 underline underline-offset-2 hover:text-red-800 dark:text-red-300"
                  >
                    #support
                  </a>
                  .
                </p>

                <div className="mt-3">
                  <a
                    href={siteConfig.links.discordSupportChannel}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-500"
                  >
                    <Bug className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Open Ticket in #support</span>
                    <ExternalLink className="h-3 w-3 opacity-85" aria-hidden="true" />
                  </a>
                </div>
              </div>
            ) : (
              <p className="mt-3 text-xs text-slate-500 dark:text-[#A5A09B]">
                No active announcements right now.
              </p>
            )}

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
                  <span className="text-[11px] font-medium text-[#E25303] dark:text-[#F09A5A]">
                    Ends in {rebrandDaysRemaining}{' '}
                    {rebrandDaysRemaining === 1 ? 'day' : 'days'}
                  </span>
                </div>

                <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                  We have officially rebranded from Cirrus Client to Maple Client with our new
                  maple orange visual identity.
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Mobile & Tablet Navigation Drawer */}
      {mobileOpen && (
        <div
          className={`relative z-[55] max-h-[calc(100dvh-5rem)] overflow-y-auto px-4 py-4 lg:hidden ${
            isScrolled
              ? 'mt-2 rounded-2xl border border-white/60 bg-white/90 shadow-2xl backdrop-blur-2xl backdrop-saturate-150 dark:border-white/16 dark:bg-[#19191D]/95'
              : 'border-t border-[#E25303]/12 bg-[#FFF3EC] dark:border-white/[0.08] dark:bg-[#0D0D0F]'
          }`}
        >
          <nav className="flex flex-col gap-1" aria-label="Mobile navigation">
            {NAV_LINKS.map((item) => {
              const Icon = item.icon;
              return (
                <a
                  key={item.hash}
                  href={`/${item.hash}`}
                  onClick={(event) => handleAnchorClick(event, item.hash)}
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-white/80 hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:bg-[#202024] dark:hover:text-white"
                >
                  <Icon className="h-4 w-4 shrink-0 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
                  <span>{item.label}</span>
                </a>
              );
            })}

            <a
              href="/store"
              onClick={(event) => handleRouteClick(event, 'store')}
              aria-current={route.page === 'store' ? 'page' : undefined}
              className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors hover:bg-white/80 hover:text-[#E25303] dark:hover:bg-[#202024] dark:hover:text-white ${
                route.page === 'store'
                  ? 'text-[#E25303] dark:text-[#F09A5A]'
                  : 'text-slate-700 dark:text-[#D2CCC6]'
              }`}
            >
              <ShoppingBag className="h-4 w-4 shrink-0 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
              <span>Store</span>
            </a>

            <a
              href="/shards"
              onClick={(event) => handleRouteClick(event, 'shards')}
              aria-current={route.page === 'shards' ? 'page' : undefined}
              className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors hover:bg-white/80 hover:text-[#E25303] dark:hover:bg-[#202024] dark:hover:text-white ${
                route.page === 'shards'
                  ? 'text-[#E25303] dark:text-[#F09A5A]'
                  : 'text-slate-700 dark:text-[#D2CCC6]'
              }`}
            >
              <MapleShardIcon className="h-5 w-5 shrink-0" />
              <span>Shards</span>
            </a>

            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                openMaplePlusModal();
              }}
              className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-amber-800 transition-colors hover:bg-white/80 dark:text-amber-300 dark:hover:bg-[#202024]"
            >
              <MaplePlusBadge sizeClassName="h-6 w-6" />
              <span>{isMaplePlusSubscriber ? 'Maple+ (Active)' : 'Subscribe to Maple+'}</span>
            </button>

            <a
              href="/support"
              onClick={(event) => handleRouteClick(event, 'support')}
              className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-white/80 hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:bg-[#202024] dark:hover:text-white"
            >
              <LifeBuoy className="h-4 w-4 shrink-0 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
              <span>Support</span>
            </a>

            {isStaff && (
              <a
                href="/staff"
                onClick={(event) => handleRouteClick(event, 'staff')}
                className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-white/80 hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:bg-[#202024] dark:hover:text-white"
              >
                <Shield className="h-4 w-4 shrink-0 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
                <span>Panel</span>
              </a>
            )}

            <ActionLink
              linkType="discord"
              onMissingLink={onExternalAction}
              className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-[#5865F2] transition-colors hover:bg-white/80 dark:text-indigo-300 dark:hover:bg-[#202024]"
            >
              <DiscordIcon className="h-4 w-4 shrink-0" />
              <span>Join Discord Server</span>
            </ActionLink>

            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                navigate('account');
              }}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#E25303] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
            >
              {account ? (
                <>
                  <AccountAvatar
                    account={account}
                    sizeClassName="h-5 w-5"
                    roundedClassName="rounded"
                    textSizeClassName="text-[10px]"
                  />
                  <MapleAccountIcon
                    isMaplePlus={isMaplePlusSubscriber}
                    primaryRoleId={account.primaryRole?.id}
                    iconColorHex={account.mapleIcon?.colorHex}
                    iconAssetPath={account.mapleIcon?.iconAssetPath}
                    source={account.mapleIcon?.source}
                    sizeClassName="h-5 w-5"
                  />
                </>
              ) : (
                <User className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {displayUsername ?? 'Sign in with Microsoft'}
              </span>
              {account?.equippedBadge && (
                <EquippedBadgeEmblem badge={account.equippedBadge} sizeClassName="h-4 w-4" />
              )}
            </button>
          </nav>
        </div>
      )}
    </header>
  );
}
