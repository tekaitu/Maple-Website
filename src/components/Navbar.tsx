import {
  Bell,
  ChevronDown,
  Home,
  LayoutGrid,
  LifeBuoy,
  Lightbulb,
  Menu,
  Moon,
  MoreHorizontal,
  Plus,
  Search,
  ShoppingBag,
  Sun,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  FormEvent,
  MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  getUnreadAnnouncementIds,
  type CommunityAnnouncementDto,
} from '../../shared/announcements';
import {ExternalLinkType, siteConfig} from '../config/site';
import {usePlatform} from '../context/PlatformContext';
import {
  getMainSiteAbsoluteUrl,
  getStoreAbsoluteUrl,
  getSupportAbsoluteUrl,
} from '../lib/surface';
import {announceOverlayOpen, subscribeOverlayClose} from '../lib/overlayCoordination';
import {PageRoute} from '../lib/router';
import {teamMoodHoverProps} from '../lib/teamMoodBus';
import {AccountAvatar} from './AccountAvatar';
import {AnnouncementsPopover} from './AnnouncementsPopover';
import {MapleLogo} from './CirrusLogo';
import {EquippedBadgeEmblem, MaplePlusBadge} from './MaplePlusBadge';
import {MaplePlusMenuPopover} from './MaplePlusMenuPopover';
import {MapleShardIcon} from './MapleShardIcon';
import {ProfileMenuPopover} from './ProfileMenuPopover';
import {DashboardMenuPopover, DashboardSubNavList} from './DashboardMenuPopover';
import {HomeMenuPopover, HomeSubNavList} from './HomeMenuPopover';
import {SupportMenuPopover, SupportSubNavList} from './SupportMenuPopover';
import {MAPLE_ICON_SPECS, type OfficialMapleRoleIconKey} from '../../shared/mapleIcons';
import type {CSSProperties} from 'react';
import type {MapleAccount} from '../types/platform';

interface NavbarProps {
  onExternalAction: (type: ExternalLinkType) => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

interface PlayerLookupResult {
  username: string;
  uuid?: string;
  primaryRole?: {name?: string; colorHex?: string} | null;
}

const READ_ANNOUNCEMENTS_STORAGE_KEY = 'maple_read_announcement_ids_v1';

function readStoredAnnouncementIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(READ_ANNOUNCEMENTS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string'));
  } catch {
    return new Set();
  }
}

function writeStoredAnnouncementIds(ids: ReadonlySet<string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      READ_ANNOUNCEMENTS_STORAGE_KEY,
      JSON.stringify(Array.from(ids).slice(-100)),
    );
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

const REGULAR_ROLE_IDS = new Set([
  'player',
  'member',
  'regular',
  'regular_user',
  'default',
  'maple_plus',
]);

function parseHexRgb(rawHex: string | null | undefined): [number, number, number] | null {
  if (!rawHex) return null;
  const cleaned = rawHex.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(cleaned)) {
    return [
      parseInt(cleaned[0] + cleaned[0], 16),
      parseInt(cleaned[1] + cleaned[1], 16),
      parseInt(cleaned[2] + cleaned[2], 16),
    ];
  }
  if (/^[0-9a-f]{6}$/i.test(cleaned)) {
    return [
      parseInt(cleaned.slice(0, 2), 16),
      parseInt(cleaned.slice(2, 4), 16),
      parseInt(cleaned.slice(4, 6), 16),
    ];
  }
  return null;
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function shiftRgb(rgb: [number, number, number], delta: number): string {
  return `rgb(${clampByte(rgb[0] + delta)}, ${clampByte(rgb[1] + delta)}, ${clampByte(rgb[2] + delta)})`;
}

function resolveNavbarRoleBadge(
  account: MapleAccount | null,
): {label: string; colorHex: string} | null {
  if (!account) return null;

  if (account.teamRole?.label) {
    const rawColor = account.teamRole.colorHex?.trim() || '#EF4444';
    return {
      label: account.teamRole.label,
      colorHex: parseHexRgb(rawColor) ? rawColor : '#EF4444',
    };
  }

  const primary = account.primaryRole;
  const primaryId = primary?.id?.trim().toLowerCase() ?? '';
  const primarySlug = primary?.slug?.trim().toLowerCase() ?? '';

  if (
    primary &&
    primary.name &&
    !REGULAR_ROLE_IDS.has(primaryId) &&
    !REGULAR_ROLE_IDS.has(primarySlug)
  ) {
    const fallbackSpec =
      primaryId in MAPLE_ICON_SPECS
        ? MAPLE_ICON_SPECS[primaryId as OfficialMapleRoleIconKey].colorHex
        : '#E25303';
    const rawColor = primary.iconColorHex?.trim() || fallbackSpec;
    return {
      label: primary.name,
      colorHex: parseHexRgb(rawColor) ? rawColor : fallbackSpec,
    };
  }

  const secondary = account.secondaryRoles?.find((sr) => {
    const id = (sr.roleId || sr.id || '').trim().toLowerCase();
    const slug = (sr.slug || '').trim().toLowerCase();
    return Boolean(sr.name) && !REGULAR_ROLE_IDS.has(id) && !REGULAR_ROLE_IDS.has(slug);
  });
  if (secondary) {
    const secId = (secondary.roleId || secondary.id || '').trim().toLowerCase();
    const fallbackSpec =
      secId in MAPLE_ICON_SPECS
        ? MAPLE_ICON_SPECS[secId as OfficialMapleRoleIconKey].colorHex
        : '#E25303';
    const rawColor = secondary.iconColorHex?.trim() || fallbackSpec;
    return {
      label: secondary.name,
      colorHex: parseHexRgb(rawColor) ? rawColor : fallbackSpec,
    };
  }

  if (account.role === 'admin') {
    return {label: 'Admin', colorHex: '#EF4444'};
  }
  if (account.role === 'staff') {
    return {label: 'Staff', colorHex: '#E25303'};
  }
  if (account.role === 'moderator') {
    return {label: 'Moderator', colorHex: '#06B6D4'};
  }

  return null;
}

function buildRolePillAppearance(colorHex: string): {
  style: CSSProperties;
  isLight: boolean;
} {
  const rgb = parseHexRgb(colorHex) ?? [226, 83, 3];
  const [r, g, b] = rgb;
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const isLight = luminance > 0.68;

  return {
    isLight,
    style: {
      background: `linear-gradient(180deg, ${shiftRgb(rgb, 18)} 0%, rgb(${r}, ${g}, ${b}) 48%, ${shiftRgb(rgb, -68)} 100%)`,
      borderColor: `rgba(${clampByte(r + 65)}, ${clampByte(g + 65)}, ${clampByte(b + 65)}, 0.72)`,
      boxShadow: `0 6px 20px rgba(${r}, ${g}, ${b}, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.48)`,
      color: isLight ? '#141416' : '#FFFFFF',
    },
  };
}

export function Navbar({onExternalAction: _onExternalAction, isDark, onToggleTheme}: NavbarProps) {
  const {
    route,
    navigate,
    navigateStore,
    isStoreSurface,
    isSupportSurface,
    isPanelSurface,
    account,
    supportAccess,
    openMaplePlusModal,
    pendingTradeCount,
  } = usePlatform();
  const isMainSite = !isStoreSurface && !isSupportSurface && !isPanelSurface;
  const isHomeActive = isMainSite && route.page === 'home';
  const isStoreActive = isStoreSurface || route.page === 'store' || route.page === 'shards';
  const isSupportActive = isSupportSurface || route.page === 'support';
  const isMaplePlusSubscriber = Boolean(account?.maplePlus || account?.maplePlusActive);
  const roleBadge = useMemo(() => resolveNavbarRoleBadge(account), [account]);
  const rolePillAppearance = useMemo(
    () => (roleBadge ? buildRolePillAppearance(roleBadge.colorHex) : null),
    [roleBadge],
  );
  const isStaff =
    (account !== null &&
      (account.role === 'admin' || account.role === 'staff' || account.role === 'moderator')) ||
    supportAccess.isAdminPanelEligible;
  const displayUsername = account
    ? account.linkedMinecraft?.currentUsername ??
      account.linkedDiscord?.globalName ??
      account.handle
    : null;

  const [mobileOpen, setMobileOpen] = useState(false);
  const [announcementOpen, setAnnouncementOpen] = useState(false);
  const [desktopProfileOpen, setDesktopProfileOpen] = useState(false);
  const [desktopPlanOpen, setDesktopPlanOpen] = useState(false);
  const [desktopHomeOpen, setDesktopHomeOpen] = useState(false);
  const [desktopDashboardOpen, setDesktopDashboardOpen] = useState(false);
  const [desktopSupportOpen, setDesktopSupportOpen] = useState(false);
  const [mobileHomeExpanded, setMobileHomeExpanded] = useState(false);
  const [mobileDashboardExpanded, setMobileDashboardExpanded] = useState(false);
  const [mobileSupportExpanded, setMobileSupportExpanded] = useState(false);
  const [mobileTopProfileOpen, setMobileTopProfileOpen] = useState(false);
  const [mobileDrawerProfileOpen, setMobileDrawerProfileOpen] = useState(false);
  const [announcements, setAnnouncements] = useState<CommunityAnnouncementDto[]>([]);
  const [announcementsLoading, setAnnouncementsLoading] = useState(true);
  const [readAnnouncementIds, setReadAnnouncementIds] = useState<Set<string>>(() =>
    readStoredAnnouncementIds(),
  );
  const [activeBellSource, setActiveBellSource] = useState<'desktop' | 'mobile' | 'drawer'>(
    'desktop',
  );
  const [isScrolled, setIsScrolled] = useState(false);

  const [playerQuery, setPlayerQuery] = useState('');
  const [playerSearchState, setPlayerSearchState] = useState<{
    loading: boolean;
    error: string | null;
    result: PlayerLookupResult | null;
  }>({loading: false, error: null, result: null});

  const headerContainerRef = useRef<HTMLDivElement | null>(null);
  const desktopBellRef = useRef<HTMLButtonElement | null>(null);
  const mobileBellRef = useRef<HTMLButtonElement | null>(null);
  const drawerBellRef = useRef<HTMLButtonElement | null>(null);
  const desktopProfileRef = useRef<HTMLDivElement | null>(null);
  const desktopPlanRef = useRef<HTMLDivElement | null>(null);
  const desktopHomeRef = useRef<HTMLDivElement | null>(null);
  const desktopDashboardRef = useRef<HTMLDivElement | null>(null);
  const desktopSupportRef = useRef<HTMLDivElement | null>(null);
  const mobileTopProfileRef = useRef<HTMLDivElement | null>(null);
  const mobileDrawerProfileRef = useRef<HTMLDivElement | null>(null);

  const fetchAnnouncements = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/announcements', {credentials: 'include'});
      if (!res.ok) return;
      const data = (await res.json()) as {announcements?: CommunityAnnouncementDto[]};
      if (Array.isArray(data.announcements)) {
        setAnnouncements(data.announcements);
      }
    } catch {
      // Keep existing state on transient network failure.
    } finally {
      setAnnouncementsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAnnouncements();
    const timer = window.setInterval(() => {
      void fetchAnnouncements();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [fetchAnnouncements]);

  const unreadAnnouncementIds = useMemo(
    () => getUnreadAnnouncementIds(announcements, readAnnouncementIds),
    [announcements, readAnnouncementIds],
  );
  const hasUnreadAnnouncements = unreadAnnouncementIds.length > 0;

  const markAnnouncementsRead = useCallback((items: ReadonlyArray<CommunityAnnouncementDto>) => {
    if (items.length === 0) return;
    setReadAnnouncementIds((prev) => {
      const next = new Set(prev);
      let changed = false;
      for (const item of items) {
        if (!next.has(item.id)) {
          next.add(item.id);
          changed = true;
        }
      }
      if (changed) {
        writeStoredAnnouncementIds(next);
        return next;
      }
      return prev;
    });
  }, []);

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
      if (event.key === 'Escape') setAnnouncementOpen(false);
    };
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('[data-maple-popover="true"]')) return;
      if (
        desktopBellRef.current?.contains(target) ||
        mobileBellRef.current?.contains(target) ||
        drawerBellRef.current?.contains(target)
      ) {
        return;
      }
      setAnnouncementOpen(false);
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
    if (!desktopProfileOpen) return;
    announceOverlayOpen('navbar-profile-desktop');
    const unsubOverlay = subscribeOverlayClose('navbar-profile-desktop', () => {
      setDesktopProfileOpen(false);
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDesktopProfileOpen(false);
    };
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('[data-maple-popover="true"]')) return;
      if (
        desktopProfileRef.current &&
        !desktopProfileRef.current.contains(event.target as Node)
      ) {
        setDesktopProfileOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      unsubOverlay();
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [desktopProfileOpen]);

  useEffect(() => {
    if (!desktopPlanOpen) return;
    announceOverlayOpen('navbar-plan-desktop');
    const unsubOverlay = subscribeOverlayClose('navbar-plan-desktop', () => {
      setDesktopPlanOpen(false);
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDesktopPlanOpen(false);
    };
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('[data-maple-popover="true"]')) return;
      if (
        desktopPlanRef.current &&
        !desktopPlanRef.current.contains(event.target as Node)
      ) {
        setDesktopPlanOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      unsubOverlay();
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [desktopPlanOpen]);

  useEffect(() => {
    if (!desktopHomeOpen) return;
    announceOverlayOpen('navbar-home-desktop');
    const unsubOverlay = subscribeOverlayClose('navbar-home-desktop', () => {
      setDesktopHomeOpen(false);
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDesktopHomeOpen(false);
    };
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('[data-maple-popover="true"]')) return;
      if (
        desktopHomeRef.current &&
        !desktopHomeRef.current.contains(event.target as Node)
      ) {
        setDesktopHomeOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      unsubOverlay();
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [desktopHomeOpen]);

  useEffect(() => {
    if (!desktopDashboardOpen) return;
    announceOverlayOpen('navbar-dashboard-desktop');
    const unsubOverlay = subscribeOverlayClose('navbar-dashboard-desktop', () => {
      setDesktopDashboardOpen(false);
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDesktopDashboardOpen(false);
    };
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('[data-maple-popover="true"]')) return;
      if (
        desktopDashboardRef.current &&
        !desktopDashboardRef.current.contains(event.target as Node)
      ) {
        setDesktopDashboardOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      unsubOverlay();
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [desktopDashboardOpen]);

  useEffect(() => {
    if (!desktopSupportOpen) return;
    announceOverlayOpen('navbar-support-desktop');
    const unsubOverlay = subscribeOverlayClose('navbar-support-desktop', () => {
      setDesktopSupportOpen(false);
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDesktopSupportOpen(false);
    };
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('[data-maple-popover="true"]')) return;
      if (
        desktopSupportRef.current &&
        !desktopSupportRef.current.contains(event.target as Node)
      ) {
        setDesktopSupportOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      unsubOverlay();
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [desktopSupportOpen]);

  useEffect(() => {
    if (!mobileTopProfileOpen) return;
    announceOverlayOpen('navbar-profile-mobile-top');
    const unsubOverlay = subscribeOverlayClose('navbar-profile-mobile-top', () => {
      setMobileTopProfileOpen(false);
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileTopProfileOpen(false);
    };
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('[data-maple-popover="true"]')) return;
      if (
        mobileTopProfileRef.current &&
        !mobileTopProfileRef.current.contains(event.target as Node)
      ) {
        setMobileTopProfileOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      unsubOverlay();
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [mobileTopProfileOpen]);

  useEffect(() => {
    if (!mobileDrawerProfileOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileDrawerProfileOpen(false);
    };
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('[data-maple-popover="true"]')) return;
      if (
        mobileDrawerProfileRef.current &&
        !mobileDrawerProfileRef.current.contains(event.target as Node)
      ) {
        setMobileDrawerProfileOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [mobileDrawerProfileOpen]);

  useEffect(() => {
    if (!mobileOpen) {
      setMobileDrawerProfileOpen(false);
      return;
    }
    announceOverlayOpen('navbar-mobile');
    const unsubOverlay = subscribeOverlayClose('navbar-mobile', () => {
      setMobileOpen(false);
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !mobileDrawerProfileOpen) {
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      unsubOverlay();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileOpen, mobileDrawerProfileOpen]);

  const handleRouteClick = (
    event: ReactMouseEvent<HTMLAnchorElement>,
    targetRoute: PageRoute,
  ) => {
    event.preventDefault();
    setMobileOpen(false);
    setAnnouncementOpen(false);
    setDesktopProfileOpen(false);
    setDesktopPlanOpen(false);
    setDesktopHomeOpen(false);
    setDesktopDashboardOpen(false);
    setDesktopSupportOpen(false);
    setMobileTopProfileOpen(false);
    setMobileDrawerProfileOpen(false);
    if (!isMainSite && (targetRoute === 'home' || targetRoute === 'team')) {
      window.location.assign(
        getMainSiteAbsoluteUrl(targetRoute === 'home' ? '/' : '/team'),
      );
      return;
    }
    navigate(targetRoute);
  };

  const toggleAnnouncement = (source: 'desktop' | 'mobile' | 'drawer' = 'desktop') => {
    setActiveBellSource(source);
    setAnnouncementOpen((prev) => {
      const next = !prev;
      if (next) {
        if (source !== 'drawer') {
          setMobileOpen(false);
        }
        setDesktopProfileOpen(false);
        setDesktopPlanOpen(false);
        setDesktopHomeOpen(false);
        setDesktopDashboardOpen(false);
        setDesktopSupportOpen(false);
        setMobileTopProfileOpen(false);
        markAnnouncementsRead(announcements);
        void fetchAnnouncements();
      }
      return next;
    });
  };

  const handlePlayerSearch = async (event: FormEvent) => {
    event.preventDefault();
    const cleaned = playerQuery.trim();
    if (!cleaned) {
      setPlayerSearchState({loading: false, error: null, result: null});
      return;
    }
    setPlayerSearchState({loading: true, error: null, result: null});
    try {
      const res = await fetch(`/api/v1/players/${encodeURIComponent(cleaned)}/profile`, {
        credentials: 'include',
      });
      if (!res.ok) {
        setPlayerSearchState({
          loading: false,
          error: 'Player not found.',
          result: null,
        });
        return;
      }
      const data = (await res.json()) as {
        profile?: {
          username?: string;
          minecraftUsername?: string;
          uuid?: string;
          minecraftUuid?: string;
          primaryRole?: {name?: string; colorHex?: string} | null;
        };
        username?: string;
        uuid?: string;
      };
      const profile = data.profile;
      const username =
        profile?.username ?? profile?.minecraftUsername ?? data.username ?? cleaned;
      setPlayerSearchState({
        loading: false,
        error: null,
        result: {
          username,
          uuid: profile?.uuid ?? profile?.minecraftUuid ?? data.uuid,
          primaryRole: profile?.primaryRole ?? null,
        },
      });
    } catch {
      setPlayerSearchState({
        loading: false,
        error: 'Unable to search players right now.',
        result: null,
      });
    }
  };

  const desktopLinkClass = (active: boolean) =>
    isScrolled
      ? `inline-flex h-8 w-8 items-center justify-center rounded-full ${
          active
            ? 'bg-[#E25303]/16 text-[#E25303] dark:bg-[#C65A24]/20 dark:text-[#F09A5A]'
            : 'text-slate-700 hover:bg-white/65 hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:bg-white/[0.12] dark:hover:text-[#F09A5A]'
        }`
      : `whitespace-nowrap text-sm ${
          active
            ? 'font-semibold text-[#E25303] dark:text-[#F09A5A]'
            : 'font-medium text-slate-700 hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:text-white'
        }`;

  const mobileNavRowClass = (active: boolean) =>
    `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-[15px] font-medium transition-colors ${
      active
        ? 'bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/20 dark:text-[#F09A5A]'
        : 'text-slate-900 hover:bg-white/75 hover:text-[#E25303] dark:text-[#E8E4DF] dark:hover:bg-white/[0.08] dark:hover:text-white'
    }`;

  return (
    <header
      className={`fixed z-40 transition-all duration-200 ${
        isScrolled
          ? 'top-3 left-1/2 w-fit max-w-[calc(100vw-1.25rem)] -translate-x-1/2 rounded-full border border-white/65 bg-white/55 shadow-[0_12px_36px_rgba(15,23,42,0.14),inset_0_1px_0_rgba(255,255,255,0.85)] ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 dark:border-white/[0.16] dark:bg-[#141416]/80 dark:ring-white/[0.06] dark:shadow-[0_16px_44px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.16)]'
          : 'top-0 right-0 left-0 border-b border-[#E25303]/12 bg-[#FFF3EC]/85 backdrop-blur-md dark:border-white/[0.1] dark:bg-[#0D0D0F]/90'
      }`}
    >
      <div
        ref={headerContainerRef}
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

        {/* Desktop top bar: all navigation options visible directly on PC (never in a mobile pop-out) */}
        <nav
          className={`hidden items-center lg:flex ${
            isScrolled ? 'gap-1' : 'gap-4 xl:gap-6'
          }`}
          aria-label="Main navigation"
        >
          <div ref={desktopHomeRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => {
                setAnnouncementOpen(false);
                setDesktopPlanOpen(false);
                setDesktopSupportOpen(false);
                setDesktopDashboardOpen(false);
                setDesktopProfileOpen(false);
                setDesktopHomeOpen((prev) => !prev);
              }}
              aria-expanded={desktopHomeOpen}
              aria-haspopup="menu"
              aria-label="Home"
              title="Home"
              className={`group relative inline-flex shrink-0 items-center gap-1 transition-colors duration-150 ${desktopLinkClass(
                isHomeActive || desktopHomeOpen,
              )}`}
            >
              {isScrolled ? (
                <>
                  <Home className="h-4 w-4" aria-hidden="true" />
                  <span
                    role="tooltip"
                    className="pointer-events-none invisible absolute top-full left-1/2 z-50 mt-2.5 -translate-x-1/2 whitespace-nowrap rounded-lg border border-white/60 bg-white/85 px-2.5 py-1 text-[11px] font-semibold text-slate-900 opacity-0 shadow-lg backdrop-blur-xl transition-opacity duration-150 group-hover:visible group-hover:opacity-100 dark:border-white/18 dark:bg-[#202024]/95 dark:text-white"
                  >
                    Home
                  </span>
                </>
              ) : (
                <>
                  <span>Home</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 opacity-70 transition-transform duration-200 ${
                      desktopHomeOpen ? 'rotate-180 opacity-100' : ''
                    }`}
                    aria-hidden="true"
                  />
                </>
              )}
            </button>

            {desktopHomeOpen && (
              <HomeMenuPopover
                anchorRef={desktopHomeRef}
                onClose={() => setDesktopHomeOpen(false)}
              />
            )}
          </div>

          <a
            href={getStoreAbsoluteUrl('/')}
            onClick={(event) => {
              if (isStoreSurface) {
                event.preventDefault();
                setDesktopHomeOpen(false);
                setDesktopSupportOpen(false);
                setDesktopDashboardOpen(false);
                setDesktopProfileOpen(false);
                navigateStore('all');
              }
            }}
            aria-current={isStoreActive ? 'page' : undefined}
            aria-label="Store"
            title="Store"
            {...teamMoodHoverProps('nav-store-desktop', 'money')}
            className={`group relative shrink-0 transition-colors duration-150 ${desktopLinkClass(isStoreActive)}`}
          >
            {isScrolled ? (
              <>
                <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                <span
                  role="tooltip"
                  className="pointer-events-none invisible absolute top-full left-1/2 z-50 mt-2.5 -translate-x-1/2 whitespace-nowrap rounded-lg border border-white/60 bg-white/85 px-2.5 py-1 text-[11px] font-semibold text-slate-900 opacity-0 shadow-lg backdrop-blur-xl transition-opacity duration-150 group-hover:visible group-hover:opacity-100 dark:border-white/18 dark:bg-[#202024]/95 dark:text-white"
                >
                  Store
                </span>
              </>
            ) : (
              <span>Store</span>
            )}
          </a>

          <div ref={desktopSupportRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => {
                setAnnouncementOpen(false);
                setDesktopPlanOpen(false);
                setDesktopHomeOpen(false);
                setDesktopDashboardOpen(false);
                setDesktopProfileOpen(false);
                setDesktopSupportOpen((prev) => !prev);
              }}
              aria-expanded={desktopSupportOpen}
              aria-haspopup="menu"
              aria-label="Support"
              title="Support"
              className={`group relative inline-flex shrink-0 items-center gap-1 transition-colors duration-150 ${desktopLinkClass(
                isSupportActive || desktopSupportOpen,
              )}`}
            >
              {isScrolled ? (
                <>
                  <LifeBuoy className="h-4 w-4" aria-hidden="true" />
                  <span
                    role="tooltip"
                    className="pointer-events-none invisible absolute top-full left-1/2 z-50 mt-2.5 -translate-x-1/2 whitespace-nowrap rounded-lg border border-white/60 bg-white/85 px-2.5 py-1 text-[11px] font-semibold text-slate-900 opacity-0 shadow-lg backdrop-blur-xl transition-opacity duration-150 group-hover:visible group-hover:opacity-100 dark:border-white/18 dark:bg-[#202024]/95 dark:text-white"
                  >
                    Support
                  </span>
                </>
              ) : (
                <>
                  <span>Support</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 opacity-70 transition-transform duration-200 ${
                      desktopSupportOpen ? 'rotate-180 opacity-100' : ''
                    }`}
                    aria-hidden="true"
                  />
                </>
              )}
            </button>

            {desktopSupportOpen && (
              <SupportMenuPopover
                anchorRef={desktopSupportRef}
                onClose={() => setDesktopSupportOpen(false)}
              />
            )}
          </div>

          <a
            href={getSupportAbsoluteUrl('/requests/new')}
            aria-label="Feedback"
            title="Feedback"
            className={`group relative shrink-0 transition-colors duration-150 ${desktopLinkClass(route.page === 'uninstall_feedback')}`}
          >
            {isScrolled ? (
              <>
                <Lightbulb className="h-4 w-4" aria-hidden="true" />
                <span
                  role="tooltip"
                  className="pointer-events-none invisible absolute top-full left-1/2 z-50 mt-2.5 -translate-x-1/2 whitespace-nowrap rounded-lg border border-white/60 bg-white/85 px-2.5 py-1 text-[11px] font-semibold text-slate-900 opacity-0 shadow-lg backdrop-blur-xl transition-opacity duration-150 group-hover:visible group-hover:opacity-100 dark:border-white/18 dark:bg-[#202024]/95 dark:text-white"
                >
                  Feedback
                </span>
              </>
            ) : (
              <span>Feedback</span>
            )}
          </a>

          <a
            href={getMainSiteAbsoluteUrl('/team')}
            onClick={(event) => handleRouteClick(event, 'team')}
            aria-current={route.page === 'team' ? 'page' : undefined}
            aria-label="Team"
            title="Team"
            className={`group relative shrink-0 transition-colors duration-150 ${desktopLinkClass(route.page === 'team')}`}
          >
            {isScrolled ? (
              <>
                <Users className="h-4 w-4" aria-hidden="true" />
                <span
                  role="tooltip"
                  className="pointer-events-none invisible absolute top-full left-1/2 z-50 mt-2.5 -translate-x-1/2 whitespace-nowrap rounded-lg border border-white/60 bg-white/85 px-2.5 py-1 text-[11px] font-semibold text-slate-900 opacity-0 shadow-lg backdrop-blur-xl transition-opacity duration-150 group-hover:visible group-hover:opacity-100 dark:border-white/18 dark:bg-[#202024]/95 dark:text-white"
                >
                  Team
                </span>
              </>
            ) : (
              <span>Team</span>
            )}
          </a>

          <div ref={desktopDashboardRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => {
                setAnnouncementOpen(false);
                setDesktopPlanOpen(false);
                setDesktopHomeOpen(false);
                setDesktopSupportOpen(false);
                setDesktopProfileOpen(false);
                setDesktopDashboardOpen((prev) => !prev);
              }}
              aria-expanded={desktopDashboardOpen}
              aria-haspopup="menu"
              aria-label="Dashboard"
              title="Dashboard"
              className={`group relative inline-flex shrink-0 items-center gap-1.5 transition-colors duration-150 ${desktopLinkClass(
                route.page === 'dashboard' || route.page === 'staff' || desktopDashboardOpen,
              )}`}
            >
              {isScrolled ? (
                <>
                  <LayoutGrid className="h-4 w-4 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
                  {pendingTradeCount > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute top-1 right-1 h-2 w-2 rounded-full bg-[#E25303] ring-2 ring-white dark:bg-[#E47735] dark:ring-[#141416]"
                    />
                  )}
                  <span
                    role="tooltip"
                    className="pointer-events-none invisible absolute top-full left-1/2 z-50 mt-2.5 -translate-x-1/2 whitespace-nowrap rounded-lg border border-white/60 bg-white/85 px-2.5 py-1 text-[11px] font-semibold text-slate-900 opacity-0 shadow-lg backdrop-blur-xl transition-opacity duration-150 group-hover:visible group-hover:opacity-100 dark:border-white/18 dark:bg-[#202024]/95 dark:text-white"
                  >
                    Dashboard
                  </span>
                </>
              ) : (
                <>
                  <LayoutGrid
                    className="h-4 w-4 text-[#E25303] dark:text-[#F09A5A]"
                    aria-hidden="true"
                  />
                  <span>Dashboard</span>
                  {pendingTradeCount > 0 && (
                    <span
                      aria-label={`${pendingTradeCount} pending incoming ${pendingTradeCount === 1 ? 'trade' : 'trades'}`}
                      className="h-2 w-2 rounded-full bg-[#E25303] dark:bg-[#E47735]"
                    />
                  )}
                  <ChevronDown
                    className={`h-3.5 w-3.5 opacity-70 transition-transform duration-200 ${
                      desktopDashboardOpen ? 'rotate-180 opacity-100' : ''
                    }`}
                    aria-hidden="true"
                  />
                </>
              )}
            </button>

            {desktopDashboardOpen && (
              <DashboardMenuPopover
                anchorRef={desktopDashboardRef}
                showAdminLink={isStaff}
                onClose={() => setDesktopDashboardOpen(false)}
              />
            )}
          </div>
        </nav>

        {isScrolled && (
          <span
            aria-hidden="true"
            className="hidden h-5 w-px shrink-0 bg-slate-900/12 lg:block dark:bg-white/16"
          />
        )}

        {/* Desktop Side Utilities: Borderless Bell, Theme, Maple+, and Profile Popover */}
        <div className="hidden items-center gap-1 lg:flex">
          <button
            ref={desktopBellRef}
            type="button"
            onClick={() => toggleAnnouncement('desktop')}
            aria-expanded={announcementOpen}
            aria-label="Open notifications"
            title="Notifications"
            className={`group relative inline-flex shrink-0 items-center justify-center rounded-full bg-transparent transition-colors ${
              isScrolled ? 'h-8 w-8' : 'h-9 w-9'
            } ${
              announcementOpen
                ? 'bg-[#E25303]/12 text-[#E25303] dark:bg-white/[0.12] dark:text-[#F09A5A]'
                : 'text-slate-700 hover:bg-[#E25303]/[0.09] hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:bg-white/[0.09] dark:hover:text-white'
            }`}
          >
            <Bell
              className={`maple-bell-icon h-[18px] w-[18px] ${
                hasUnreadAnnouncements ? 'maple-bell-unread' : ''
              }`}
            />
            {hasUnreadAnnouncements && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-[#FFF8F4] dark:ring-[#0D0D0F]"
              />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className={`inline-flex shrink-0 items-center justify-center rounded-full bg-transparent text-slate-700 transition-colors hover:bg-[#E25303]/[0.09] hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:bg-white/[0.09] dark:hover:text-white ${
              isScrolled ? 'h-8 w-8' : 'h-9 w-9'
            }`}
          >
            {isDark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
          </button>

          <div ref={desktopPlanRef} className="relative ml-1 shrink-0">
            {roleBadge && rolePillAppearance ? (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  setAnnouncementOpen(false);
                  setDesktopHomeOpen(false);
                  setDesktopDashboardOpen(false);
                  setDesktopSupportOpen(false);
                  setDesktopProfileOpen(false);
                  if (isMaplePlusSubscriber) {
                    setDesktopPlanOpen((prev) => !prev);
                  } else {
                    openMaplePlusModal();
                  }
                }}
                aria-expanded={isMaplePlusSubscriber ? desktopPlanOpen : undefined}
                aria-haspopup={isMaplePlusSubscriber ? 'menu' : undefined}
                aria-label={`${roleBadge.label}${isMaplePlusSubscriber ? ' — Maple+ subscription options' : ' — view Maple+ perks'}`}
                title={`${roleBadge.label}${isMaplePlusSubscriber ? ' · Manage Maple+ plan' : ''}`}
                style={rolePillAppearance.style}
                className={`maple-subscribe-btn inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border font-bold tracking-[-0.01em] transition-all duration-200 hover:-translate-y-px hover:brightness-110 active:translate-y-0 ${
                  isScrolled ? 'h-8 px-3 text-xs' : 'h-9 px-4 text-[13px]'
                }`}
              >
                <span className="relative z-[2] inline-flex items-center gap-1.5">
                  <img
                    src={siteConfig.assets.logoMark}
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                    className={`block shrink-0 scale-[1.48] object-contain select-none ${
                      isScrolled ? 'h-4 w-4' : 'h-[18px] w-[18px]'
                    } ${rolePillAppearance.isLight ? 'brightness-0' : 'brightness-0 invert'}`}
                  />
                  <span>{roleBadge.label}</span>
                </span>
              </button>
            ) : isMaplePlusSubscriber ? (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  setAnnouncementOpen(false);
                  setDesktopHomeOpen(false);
                  setDesktopDashboardOpen(false);
                  setDesktopSupportOpen(false);
                  setDesktopProfileOpen(false);
                  setDesktopPlanOpen((prev) => !prev);
                }}
                aria-expanded={desktopPlanOpen}
                aria-haspopup="menu"
                aria-label="Maple+ Subscription"
                title="Manage Maple+ Subscription"
                className={`maple-subscribe-btn inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#C88A04]/70 bg-gradient-to-r from-[#FFFDF5] via-[#FFF0C2] to-[#FFD87A] font-bold text-[#5E3A00] shadow-[0_6px_20px_rgba(217,145,10,0.28),inset_0_1px_0_rgba(255,255,255,0.92)] transition-all duration-200 hover:-translate-y-px hover:shadow-[0_10px_26px_rgba(217,145,10,0.42)] active:translate-y-0 dark:border-[#F6C860]/75 dark:from-[#FFF4D1] dark:via-[#FDE19A] dark:to-[#F3C454] dark:text-[#4A2B00] dark:shadow-[0_6px_24px_rgba(245,190,60,0.34),inset_0_1px_0_rgba(255,255,255,0.85)] ${
                  isScrolled ? 'h-8 px-3 text-xs' : 'h-9 px-3.5 text-[12.5px]'
                }`}
              >
                <span className="relative z-[2] inline-flex items-center gap-1.5">
                  <MaplePlusBadge
                    sizeClassName={isScrolled ? 'h-4 w-4' : 'h-[18px] w-[18px]'}
                  />
                  <span className="tracking-[-0.01em]">Maple+</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 opacity-80 transition-transform duration-200 ${
                      desktopPlanOpen ? 'rotate-180 opacity-100' : ''
                    }`}
                    aria-hidden="true"
                  />
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  setAnnouncementOpen(false);
                  setDesktopPlanOpen(false);
                  setDesktopHomeOpen(false);
                  setDesktopDashboardOpen(false);
                  setDesktopSupportOpen(false);
                  setDesktopProfileOpen(false);
                  openMaplePlusModal();
                }}
                aria-label="Subscribe to Maple+"
                title="Unlock perks with Maple+"
                className={`maple-subscribe-btn inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#C88A04]/55 bg-gradient-to-r from-[#FFFBF0] via-[#FFF0C6] to-[#FFDF91] font-bold text-[#6A4000] shadow-[0_6px_22px_rgba(217,145,10,0.24),inset_0_1px_0_rgba(255,255,255,0.92)] transition-all duration-200 hover:-translate-y-px hover:border-[#B87B00]/80 hover:shadow-[0_10px_28px_rgba(217,145,10,0.42),inset_0_1px_0_rgba(255,255,255,0.96)] active:translate-y-0 dark:border-[#F5C557]/70 dark:from-[#FFF2C9] dark:via-[#FDE094] dark:to-[#F2C150] dark:text-[#4A2B00] dark:shadow-[0_6px_24px_rgba(245,190,60,0.32),inset_0_1px_0_rgba(255,255,255,0.82)] dark:hover:shadow-[0_10px_32px_rgba(245,190,60,0.48)] ${
                  isScrolled ? 'h-8 px-3 text-xs' : 'h-9 px-3.5 text-[12.5px]'
                }`}
              >
                <span className="relative z-[2] inline-flex items-center gap-1.5">
                  <MaplePlusBadge
                    sizeClassName={isScrolled ? 'h-4 w-4' : 'h-[18px] w-[18px]'}
                  />
                  <span className="tracking-[-0.01em]">Subscribe</span>
                </span>
              </button>
            )}

            {desktopPlanOpen && isMaplePlusSubscriber && (
              <MaplePlusMenuPopover
                anchorRef={desktopPlanRef}
                onClose={() => setDesktopPlanOpen(false)}
              />
            )}
          </div>

          <div ref={desktopProfileRef} className="relative ml-1">
            <button
              type="button"
              onClick={() => {
                setAnnouncementOpen(false);
                setDesktopPlanOpen(false);
                setDesktopHomeOpen(false);
                setDesktopDashboardOpen(false);
                setDesktopSupportOpen(false);
                setDesktopProfileOpen((prev) => !prev);
              }}
              aria-expanded={desktopProfileOpen}
              aria-haspopup="menu"
              aria-label={account ? `Account menu (${displayUsername})` : 'Open account menu'}
              title={
                account
                  ? `${displayUsername} · ${account.shardsBalance.toLocaleString()} Maple Shards`
                  : 'Account menu'
              }
              className={`relative inline-flex shrink-0 items-center justify-center rounded-full transition-colors ${
                isScrolled
                  ? `h-8 gap-2 pr-3 pl-1.5 text-xs font-semibold ${
                      desktopProfileOpen || route.page === 'account'
                        ? 'bg-slate-900/12 text-slate-950 dark:bg-white/[0.2] dark:text-white'
                        : 'bg-slate-900/[0.06] text-slate-900 hover:bg-slate-900/[0.11] dark:bg-white/[0.12] dark:text-white dark:hover:bg-white/[0.18]'
                    }`
                  : account
                    ? `h-9 gap-2.5 pr-3.5 pl-1.5 text-xs font-semibold ${
                        desktopProfileOpen || route.page === 'account'
                          ? 'bg-slate-900/12 text-slate-950 dark:bg-white/[0.2] dark:text-white'
                          : 'bg-slate-900/[0.06] text-slate-900 hover:bg-slate-900/[0.11] dark:bg-white/[0.12] dark:text-white dark:hover:bg-white/[0.18]'
                      }`
                    : `h-9 w-9 bg-transparent ${
                        desktopProfileOpen || route.page === 'account'
                          ? 'bg-[#E25303]/12 text-[#E25303] dark:bg-white/[0.12] dark:text-white'
                          : 'text-slate-700 hover:bg-[#E25303]/[0.09] hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:bg-white/[0.09] dark:hover:text-white'
                      }`
              }`}
            >
              {isScrolled ? (
                <>
                  <AccountAvatar
                    account={account}
                    sizeClassName="h-5 w-5"
                    roundedClassName="rounded-md"
                    textSizeClassName="text-[10px]"
                    className={
                      account ? '' : 'bg-slate-900/10 text-slate-700 dark:bg-white/14 dark:text-white'
                    }
                    showOnlineDot={Boolean(account)}
                  />
                  <span className="max-w-[96px] truncate whitespace-nowrap">
                    {displayUsername ?? 'Account'}
                  </span>
                  {account?.equippedBadge && (
                    <EquippedBadgeEmblem badge={account.equippedBadge} sizeClassName="h-[18px] w-[18px]" />
                  )}
                </>
              ) : account ? (
                <>
                  <AccountAvatar
                    account={account}
                    sizeClassName="h-6 w-6"
                    roundedClassName="rounded-md"
                    textSizeClassName="text-xs"
                    showOnlineDot
                  />
                  <span className="max-w-[96px] truncate whitespace-nowrap">
                    {displayUsername}
                  </span>
                  {account.equippedBadge && (
                    <EquippedBadgeEmblem badge={account.equippedBadge} sizeClassName="h-[18px] w-[18px]" />
                  )}
                </>
              ) : (
                <User className="h-[18px] w-[18px]" aria-hidden="true" />
              )}
            </button>

            {desktopProfileOpen && (
              <ProfileMenuPopover
                anchorRef={desktopProfileRef}
                placement="down"
                onClose={() => setDesktopProfileOpen(false)}
              />
            )}
          </div>
        </div>

        {/* Mobile & Tablet Controls (< lg only) */}
        <div className="flex items-center gap-0.5 lg:hidden">
          <button
            ref={mobileBellRef}
            type="button"
            onClick={() => toggleAnnouncement('mobile')}
            aria-expanded={announcementOpen}
            aria-label="Open notifications"
            className="group relative inline-flex h-9 w-9 items-center justify-center rounded-full bg-transparent text-slate-700 transition-colors hover:bg-[#E25303]/[0.09] hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:bg-white/[0.09] dark:hover:text-white"
          >
            <Bell
              className={`maple-bell-icon h-[18px] w-[18px] ${
                hasUnreadAnnouncements ? 'maple-bell-unread' : ''
              }`}
            />
            {hasUnreadAnnouncements && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-[#FFF8F4] dark:ring-[#0D0D0F]"
              />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-transparent text-slate-700 transition-colors hover:bg-[#E25303]/[0.09] hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:bg-white/[0.09] dark:hover:text-white"
          >
            {isDark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
          </button>

          <div ref={mobileTopProfileRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                setAnnouncementOpen(false);
                setMobileTopProfileOpen((prev) => !prev);
              }}
              aria-expanded={mobileTopProfileOpen}
              aria-haspopup="menu"
              aria-label={account ? `Account menu (${displayUsername})` : 'Open account menu'}
              className={`relative inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-transparent px-2 text-xs font-semibold transition-colors ${
                mobileTopProfileOpen
                  ? 'bg-[#E25303]/12 text-[#E25303] dark:bg-white/[0.12] dark:text-white'
                  : 'text-slate-800 hover:bg-[#E25303]/[0.09] dark:text-[#D2CCC6] dark:hover:bg-white/[0.09] dark:hover:text-white'
              }`}
            >
              {account ? (
                <AccountAvatar
                  account={account}
                  sizeClassName="h-6 w-6"
                  roundedClassName="rounded-full"
                  textSizeClassName="text-[10px]"
                  showOnlineDot
                />
              ) : (
                <User className="h-[18px] w-[18px]" />
              )}
            </button>

            {mobileTopProfileOpen && (
              <ProfileMenuPopover
                anchorRef={mobileTopProfileRef}
                placement="down"
                onClose={() => setMobileTopProfileOpen(false)}
              />
            )}
          </div>

          <button
            type="button"
            aria-label="Toggle navigation menu"
            aria-expanded={mobileOpen}
            onClick={() => {
              setAnnouncementOpen(false);
              setMobileTopProfileOpen(false);
              setMobileOpen((prev) => !prev);
            }}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-transparent text-slate-700 transition-colors hover:bg-[#E25303]/[0.09] hover:text-slate-950 dark:text-[#D2CCC6] dark:hover:bg-white/[0.09] dark:hover:text-white"
          >
            {mobileOpen ? <X className="h-[18px] w-[18px]" /> : <Menu className="h-[18px] w-[18px]" />}
          </button>
        </div>

        {/* Frosted-Glass Portaled Notifications Popover */}
        {announcementOpen && (
          <AnnouncementsPopover
            announcements={announcements}
            loading={announcementsLoading}
            anchorRef={
              activeBellSource === 'mobile'
                ? mobileBellRef
                : activeBellSource === 'drawer'
                  ? drawerBellRef
                  : desktopBellRef
            }
            onClose={() => {
              markAnnouncementsRead(announcements);
              setAnnouncementOpen(false);
            }}
          />
        )}
      </div>

      {/* Mobile-only Pop-Out Menu matching the reference design (hidden on PC lg+) */}
      {mobileOpen && (
        <div
          className={`fixed inset-x-0 top-0 z-[60] flex max-h-[100dvh] flex-col overflow-y-auto bg-[#FFF8F4] px-4 pt-3 pb-5 shadow-2xl lg:hidden dark:bg-[#0D0D0F] ${
            isScrolled ? 'rounded-b-3xl border-b border-slate-900/10 dark:border-[#302A27]' : 'border-b border-[#E25303]/15 dark:border-[#302A27]'
          }`}
        >
          {/* Drawer top bar: Maple wordmark + Shards balance pill + Bell + Theme + Close */}
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E25303]/12 dark:border-white/10">
            <a
              href="/"
              onClick={(event) => handleRouteClick(event, 'home')}
              className="flex shrink-0 items-center gap-1.5 text-slate-950 dark:text-white"
            >
              <MapleLogo size="md" />
              <span className="font-display text-sm font-extrabold tracking-[0.05em] uppercase">
                {siteConfig.brand.shortName}
              </span>
            </a>

            <div className="flex items-center gap-1.5">
              <a
                href={getStoreAbsoluteUrl('/shards')}
                onClick={() => setMobileOpen(false)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#E25303]/22 bg-white px-2.5 text-xs font-semibold text-slate-900 shadow-xs transition-colors hover:border-[#E25303]/45 dark:border-white/14 dark:bg-[#19191D] dark:text-white"
              >
                <MapleShardIcon className="h-3.5 w-3.5 shrink-0" />
                <span className="tabular-nums">
                  {account ? `${account.shardsBalance.toLocaleString()} Shards` : 'Shards'}
                </span>
                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-[#E25303]/30 text-[#E25303] dark:border-white/20 dark:text-[#F09A5A]">
                  <Plus className="h-2.5 w-2.5" aria-hidden="true" />
                </span>
              </a>

              <button
                ref={drawerBellRef}
                type="button"
                onClick={() => toggleAnnouncement('drawer')}
                aria-label="Open notifications"
                className="group relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-transparent text-slate-700 transition-colors hover:bg-[#E25303]/[0.09] hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:bg-white/[0.09] dark:hover:text-white"
              >
                <Bell
                  className={`maple-bell-icon h-[18px] w-[18px] ${
                    hasUnreadAnnouncements ? 'maple-bell-unread' : ''
                  }`}
                />
                {hasUnreadAnnouncements && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1 right-1 h-2 w-2 rounded-full bg-red-500 ring-2 ring-[#FFF8F4] dark:ring-[#141416]"
                  />
                )}
              </button>

              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-transparent text-slate-700 transition-colors hover:bg-[#E25303]/[0.09] hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:bg-white/[0.09] dark:hover:text-white"
              >
                {isDark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
              </button>

              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-transparent text-slate-700 transition-colors hover:bg-[#E25303]/[0.09] hover:text-slate-950 dark:text-[#D2CCC6] dark:hover:bg-white/[0.09] dark:hover:text-white"
              >
                <X className="h-[18px] w-[18px]" />
              </button>
            </div>
          </div>

          {/* Search player input */}
          <form onSubmit={handlePlayerSearch} className="mt-3.5">
            <label htmlFor="mobile-player-search" className="sr-only">
              Search player
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-[#8E8882]"
                aria-hidden="true"
              />
              <input
                id="mobile-player-search"
                type="search"
                value={playerQuery}
                onChange={(e) => {
                  setPlayerQuery(e.target.value);
                  if (playerSearchState.error || playerSearchState.result) {
                    setPlayerSearchState({loading: false, error: null, result: null});
                  }
                }}
                placeholder="Search player..."
                className="h-11 w-full rounded-xl border border-[#E25303]/18 bg-white pr-4 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#E25303] focus:outline-none dark:border-white/14 dark:bg-[#19191D] dark:text-white dark:placeholder:text-[#8E8882]"
              />
            </div>
            {playerSearchState.loading && (
              <p className="mt-1.5 px-1 text-xs text-slate-500 dark:text-[#A5A09B]">Searching...</p>
            )}
            {playerSearchState.error && (
              <p className="mt-1.5 px-1 text-xs text-red-600 dark:text-red-400">
                {playerSearchState.error}
              </p>
            )}
            {playerSearchState.result && (
              <div className="mt-2 flex items-center justify-between rounded-xl border border-slate-900/10 bg-white px-3 py-2 text-xs dark:border-white/12 dark:bg-[#19191D]">
                <span className="font-semibold text-slate-900 dark:text-white">
                  {playerSearchState.result.username}
                </span>
                {playerSearchState.result.primaryRole?.name && (
                  <span className="text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                    {playerSearchState.result.primaryRole.name}
                  </span>
                )}
              </div>
            )}
          </form>

          {/* Navigation stack */}
          <nav className="mt-3.5 flex flex-col gap-1.5 pb-1" aria-label="Mobile navigation">
            <div className="flex flex-col">
              <button
                type="button"
                aria-expanded={mobileHomeExpanded}
                onClick={() => setMobileHomeExpanded((prev) => !prev)}
                className={mobileNavRowClass(isHomeActive)}
              >
                <Home className="h-[18px] w-[18px] shrink-0 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
                <span>Home</span>
                <ChevronDown
                  className={`ml-auto h-4 w-4 text-slate-400 transition-transform duration-200 dark:text-[#A5A09B] ${
                    mobileHomeExpanded ? 'rotate-180 text-[#E25303] dark:text-[#F09A5A]' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {mobileHomeExpanded && (
                <div className="maple-expand-in pl-3.5">
                  <HomeSubNavList
                    compact
                    onSelect={() => {
                      setMobileHomeExpanded(false);
                      setMobileOpen(false);
                    }}
                  />
                </div>
              )}
            </div>

            <a
              href={getStoreAbsoluteUrl('/')}
              onClick={(event) => {
                setMobileOpen(false);
                if (isStoreSurface) {
                  event.preventDefault();
                  navigateStore('all');
                }
              }}
              aria-current={isStoreActive ? 'page' : undefined}
              {...teamMoodHoverProps('nav-store-mobile', 'money')}
              className={mobileNavRowClass(isStoreActive)}
            >
              <ShoppingBag className="h-[18px] w-[18px] shrink-0 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
              <span>Store</span>
            </a>

            <div className="flex flex-col">
              <button
                type="button"
                aria-expanded={mobileSupportExpanded}
                onClick={() => setMobileSupportExpanded((prev) => !prev)}
                className={mobileNavRowClass(isSupportActive)}
              >
                <LifeBuoy className="h-[18px] w-[18px] shrink-0 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
                <span>Support</span>
                <ChevronDown
                  className={`ml-auto h-4 w-4 text-slate-400 transition-transform duration-200 dark:text-[#A5A09B] ${
                    mobileSupportExpanded ? 'rotate-180 text-[#E25303] dark:text-[#F09A5A]' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {mobileSupportExpanded && (
                <div className="maple-expand-in pl-3.5">
                  <SupportSubNavList
                    compact
                    onSelect={() => {
                      setMobileSupportExpanded(false);
                      setMobileOpen(false);
                    }}
                  />
                </div>
              )}
            </div>

            <a
              href={getSupportAbsoluteUrl('/requests/new')}
              onClick={() => setMobileOpen(false)}
              className={mobileNavRowClass(route.page === 'uninstall_feedback')}
            >
              <Lightbulb className="h-[18px] w-[18px] shrink-0 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
              <span>Feedback</span>
            </a>

            <a
              href={getMainSiteAbsoluteUrl('/team')}
              onClick={(event) => handleRouteClick(event, 'team')}
              aria-current={route.page === 'team' ? 'page' : undefined}
              className={mobileNavRowClass(route.page === 'team')}
            >
              <Users className="h-[18px] w-[18px] shrink-0 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
              <span>Team</span>
            </a>

            <div className="flex flex-col">
              <button
                type="button"
                aria-expanded={mobileDashboardExpanded}
                onClick={() => setMobileDashboardExpanded((prev) => !prev)}
                className={mobileNavRowClass(route.page === 'dashboard' || route.page === 'staff')}
              >
                <LayoutGrid
                  className="h-[18px] w-[18px] shrink-0 text-[#E25303] dark:text-[#F09A5A]"
                  aria-hidden="true"
                />
                <span>Dashboard</span>
                {pendingTradeCount > 0 && (
                  <span
                    aria-label={`${pendingTradeCount} pending incoming ${pendingTradeCount === 1 ? 'trade' : 'trades'}`}
                    className="h-2 w-2 rounded-full bg-[#E25303] dark:bg-[#E47735]"
                  />
                )}
                <ChevronDown
                  className={`ml-auto h-4 w-4 text-slate-400 transition-transform duration-200 dark:text-[#A5A09B] ${
                    mobileDashboardExpanded ? 'rotate-180 text-[#E25303] dark:text-[#F09A5A]' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {mobileDashboardExpanded && (
                <div className="maple-expand-in pl-3.5">
                  <DashboardSubNavList
                    compact
                    activeTab={route.page === 'dashboard' ? route.dashboardTab : undefined}
                    showAdminLink={isStaff}
                    onSelect={() => {
                      setMobileDashboardExpanded(false);
                      setMobileOpen(false);
                    }}
                  />
                </div>
              )}
            </div>
          </nav>

          {/* Bottom orange account bar with upward floating ProfileMenuPopover */}
          <div ref={mobileDrawerProfileRef} className="relative mt-6">
            {mobileDrawerProfileOpen && (
              <ProfileMenuPopover
                anchorRef={mobileDrawerProfileRef}
                placement="up"
                onClose={() => {
                  setMobileDrawerProfileOpen(false);
                  setMobileOpen(false);
                }}
              />
            )}

            <div className="flex w-full items-center justify-between gap-2 rounded-2xl bg-[#E25303] px-3 py-2.5 text-white shadow-[0_8px_24px_rgba(226,83,3,0.32)] dark:bg-[#C65A24]">
              <button
                type="button"
                onClick={() => {
                  setMobileDrawerProfileOpen(false);
                  setMobileOpen(false);
                  navigate('account');
                }}
                className="flex min-w-0 flex-1 items-center justify-center gap-2.5 text-left"
              >
                {account ? (
                  <AccountAvatar
                    account={account}
                    sizeClassName="h-7 w-7"
                    roundedClassName="rounded-md"
                    textSizeClassName="text-xs"
                    showOnlineDot
                  />
                ) : (
                  <User className="h-5 w-5 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate text-[15px] font-bold">
                  {displayUsername ?? 'Sign in with Microsoft'}
                </span>
                {account?.equippedBadge && (
                  <EquippedBadgeEmblem badge={account.equippedBadge} sizeClassName="h-5 w-5 shrink-0" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setMobileDrawerProfileOpen((prev) => !prev)}
                aria-expanded={mobileDrawerProfileOpen}
                aria-haspopup="menu"
                aria-label="Open account options"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/20 text-white transition-colors hover:bg-white/30"
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
