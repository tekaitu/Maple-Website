import {
  ArrowLeft,
  Bell,
  BellOff,
  ChevronDown,
  Layers,
  LogOut,
  Moon,
  Package,
  ReceiptText,
  Settings,
  Sun,
  User,
} from 'lucide-react';
import {
  type MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  type CommunityAnnouncementDto,
  getUnreadAnnouncementIds,
} from '../../../shared/announcements';
import type {StoreCategorySlug} from '../../../shared/storeSurface';
import {usePlatform} from '../../context/PlatformContext';
import {readRecentPage} from '../../lib/recentPage';
import {buildStorePath} from '../../lib/router';
import {getMainSiteAbsoluteUrl, getStoreAccountSignInUrl} from '../../lib/surface';
import {AccountAvatar} from '../AccountAvatar';
import {AnnouncementsPopover} from '../AnnouncementsPopover';
import {MaplePlusBadge} from '../MaplePlusBadge';
import {MapleShardIcon} from '../MapleShardIcon';

export interface StoreHeaderNavItem {
  id: StoreCategorySlug;
  label: string;
}

interface StoreHeaderProps {
  activePage?: 'store' | 'shards';
  activeCategory: StoreCategorySlug;
  onSelectCategory: (category: StoreCategorySlug) => void;
  onSelectShards?: () => void;
  navItems: StoreHeaderNavItem[];
  isDark: boolean;
  onToggleTheme: () => void;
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

export function StoreHeader({
  activePage = 'store',
  activeCategory,
  onSelectCategory,
  onSelectShards,
  isDark,
  onToggleTheme,
}: StoreHeaderProps) {
  const {account, openMaplePlusModal, signOut} = usePlatform();

  const recentPage = useMemo(() => readRecentPage('Home'), []);

  const [cosmeticsOpen, setCosmeticsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);

  const [announcements, setAnnouncements] = useState<CommunityAnnouncementDto[]>([]);
  const [announcementsLoading, setAnnouncementsLoading] = useState(true);
  const [readAnnouncementIds, setReadAnnouncementIds] = useState<Set<string>>(() =>
    readStoredAnnouncementIds(),
  );

  const cosmeticsRef = useRef<HTMLDivElement | null>(null);
  const profileRef = useRef<HTMLDivElement | null>(null);
  const bellRef = useRef<HTMLButtonElement | null>(null);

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
  const notificationsMuted = Boolean(account?.customStatus?.muteNotifications);
  const showUnreadDot = !notificationsMuted && unreadAnnouncementIds.length > 0;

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
      if (!changed) return prev;
      writeStoredAnnouncementIds(next);
      return next;
    });
  }, []);

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-maple-popover="true"]')) return;
      if (cosmeticsRef.current && !cosmeticsRef.current.contains(target)) {
        setCosmeticsOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(target)) {
        setProfileOpen(false);
      }
      if (bellRef.current && !bellRef.current.contains(target)) {
        setBellOpen(false);
      }
    };

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCosmeticsOpen(false);
        setProfileOpen(false);
        setBellOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  const handleCategorySelect = (
    event: ReactMouseEvent<HTMLAnchorElement | HTMLButtonElement>,
    category: StoreCategorySlug,
  ) => {
    event.preventDefault();
    setCosmeticsOpen(false);
    onSelectCategory(category);
  };

  const handleShardsClick = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (!onSelectShards) return;
    event.preventDefault();
    setCosmeticsOpen(false);
    setProfileOpen(false);
    setBellOpen(false);
    onSelectShards();
  };

  const handleToggleBell = () => {
    setBellOpen((prev) => {
      const next = !prev;
      if (next) {
        setCosmeticsOpen(false);
        setProfileOpen(false);
        markAnnouncementsRead(announcements);
      }
      return next;
    });
  };

  const handleSignInClick = () => {
    const returnPath =
      typeof window !== 'undefined'
        ? `${window.location.pathname}${window.location.search}`
        : '/store';
    window.location.assign(getStoreAccountSignInUrl(returnPath));
  };

  const handleLogout = async () => {
    setProfileOpen(false);
    await signOut();
  };

  const isStoreActive = activePage === 'store';
  const isShardsActive = activePage === 'shards';
  const displayName = account?.handle || account?.linkedMinecraft?.currentUsername || 'Account';

  return (
    <header className="sticky top-0 z-50 border-b border-slate-900/10 bg-[#FFF8F4]/85 backdrop-blur-xl transition-colors dark:border-white/10 dark:bg-[#111114]/85">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <a
          href={recentPage.url}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-medium text-slate-500 transition-colors hover:text-slate-900 sm:text-sm dark:text-[#9A948E] dark:hover:text-[#F5F3F1]"
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Back to {recentPage.label}</span>
          <span className="sm:hidden">Back</span>
        </a>

        <nav
          aria-label="Store navigation"
          className="flex items-center gap-1.5 sm:gap-2"
        >
          <div ref={cosmeticsRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setCosmeticsOpen((prev) => !prev);
                setProfileOpen(false);
                setBellOpen(false);
              }}
              aria-expanded={cosmeticsOpen}
              aria-haspopup="menu"
              className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors sm:px-3.5 sm:text-sm ${
                isStoreActive
                  ? 'bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/20 dark:text-[#F09A5A]'
                  : 'text-slate-700 hover:bg-slate-900/[0.06] hover:text-slate-950 dark:text-[#C4BDB6] dark:hover:bg-white/[0.08] dark:hover:text-white'
              }`}
            >
              <span>Cosmetics</span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${cosmeticsOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>

            {cosmeticsOpen && (
              <div
                role="menu"
                data-maple-popover="true"
                className="maple-popover-in absolute top-[calc(100%+0.5rem)] right-0 z-[70] w-52 overflow-hidden rounded-2xl border border-white/75 bg-white/80 p-1.5 text-slate-900 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_20px_50px_rgba(15,23,42,0.16)] sm:left-0 sm:right-auto dark:border-white/[0.16] dark:bg-[#19191D]/85 dark:text-[#F5F3F1] dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72)]"
              >
                <a
                  role="menuitem"
                  href={buildStorePath('all', undefined, true)}
                  onClick={(e) => handleCategorySelect(e, 'all')}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                    isStoreActive && activeCategory === 'all'
                      ? 'bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/22 dark:text-[#F09A5A]'
                      : 'text-slate-700 hover:bg-slate-900/[0.06] hover:text-slate-950 dark:text-[#DDD7D1] dark:hover:bg-white/[0.08] dark:hover:text-white'
                  }`}
                >
                  <Layers className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>All Categories</span>
                </a>
                <a
                  role="menuitem"
                  href={buildStorePath('bundles', undefined, true)}
                  onClick={(e) => handleCategorySelect(e, 'bundles')}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                    isStoreActive && activeCategory === 'bundles'
                      ? 'bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/22 dark:text-[#F09A5A]'
                      : 'text-slate-700 hover:bg-slate-900/[0.06] hover:text-slate-950 dark:text-[#DDD7D1] dark:hover:bg-white/[0.08] dark:hover:text-white'
                  }`}
                >
                  <Package className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Bundles</span>
                </a>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setCosmeticsOpen(false);
              setProfileOpen(false);
              setBellOpen(false);
              openMaplePlusModal();
            }}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-amber-500/10 hover:text-amber-700 sm:px-3.5 sm:text-sm dark:text-[#E5DFD9] dark:hover:bg-amber-400/15 dark:hover:text-amber-300"
          >
            <MaplePlusBadge sizeClassName="h-4 w-4" />
            <span className="hidden md:inline">Maple+ Subscription</span>
            <span className="md:hidden">Maple+</span>
          </button>

          <a
            href="/shards"
            onClick={handleShardsClick}
            aria-current={isShardsActive ? 'page' : undefined}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors sm:px-3.5 sm:text-sm ${
              isShardsActive
                ? 'bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/20 dark:text-[#F09A5A]'
                : 'text-slate-700 hover:bg-slate-900/[0.06] hover:text-slate-950 dark:text-[#C4BDB6] dark:hover:bg-white/[0.08] dark:hover:text-white'
            }`}
          >
            <MapleShardIcon className="h-4 w-4 shrink-0" />
            <span>Shards</span>
          </a>

          <span
            className="mx-0.5 hidden h-5 w-px shrink-0 bg-slate-900/12 sm:inline-block dark:bg-white/15"
            aria-hidden="true"
          />

          <button
            ref={bellRef}
            type="button"
            onClick={handleToggleBell}
            aria-label={notificationsMuted ? 'Notifications (muted)' : 'Notifications'}
            aria-expanded={bellOpen}
            className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-900/[0.06] hover:text-slate-950 dark:text-[#B8B1AA] dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            {notificationsMuted ? (
              <BellOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Bell className="h-4 w-4" aria-hidden="true" />
            )}
            {showUnreadDot && (
              <span
                className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-[#FFF8F4] dark:ring-[#111114]"
                aria-hidden="true"
              />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-900/[0.06] hover:text-slate-950 dark:text-[#B8B1AA] dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            {isDark ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          {!account ? (
            <button
              type="button"
              onClick={handleSignInClick}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#C74602] sm:text-sm"
            >
              <span>Sign in</span>
            </button>
          ) : (
            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((prev) => !prev);
                  setCosmeticsOpen(false);
                  setBellOpen(false);
                }}
                aria-expanded={profileOpen}
                aria-haspopup="menu"
                className="inline-flex shrink-0 items-center gap-2 rounded-full border border-slate-900/10 bg-white/80 py-1 pr-2.5 pl-1 text-xs font-semibold text-slate-900 transition-colors hover:bg-white sm:text-sm dark:border-white/12 dark:bg-[#1E1E22]/90 dark:text-[#F5F3F1] dark:hover:bg-[#27272C]"
              >
                <AccountAvatar
                  account={account}
                  sizeClassName="h-7 w-7"
                  roundedClassName="rounded-full"
                  showOnlineDot
                  customStatusColorHex={account.customStatus?.colorHex}
                  customStatusLabel={account.customStatus?.label}
                  muteNotifications={account.customStatus?.muteNotifications}
                />
                <span className="hidden max-w-[110px] truncate sm:inline">{displayName}</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform dark:text-[#A5A09B] ${
                    profileOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {profileOpen && (
                <div
                  role="menu"
                  data-maple-popover="true"
                  className="maple-popover-in absolute top-[calc(100%+0.5rem)] right-0 z-[70] w-52 overflow-hidden rounded-2xl border border-white/75 bg-white/80 p-1.5 text-slate-900 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_20px_50px_rgba(15,23,42,0.16)] dark:border-white/[0.16] dark:bg-[#19191D]/85 dark:text-[#F5F3F1] dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72)]"
                >
                  <a
                    role="menuitem"
                    href={getMainSiteAbsoluteUrl('/account')}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-900/[0.06] hover:text-slate-950 dark:text-[#DDD7D1] dark:hover:bg-white/[0.08] dark:hover:text-white"
                  >
                    <User className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>My Profile</span>
                  </a>
                  <a
                    role="menuitem"
                    href={getMainSiteAbsoluteUrl('/account/wallet')}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-900/[0.06] hover:text-slate-950 dark:text-[#DDD7D1] dark:hover:bg-white/[0.08] dark:hover:text-white"
                  >
                    <ReceiptText className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Transactions</span>
                  </a>
                  <a
                    role="menuitem"
                    href={getMainSiteAbsoluteUrl('/account/security')}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-900/[0.06] hover:text-slate-950 dark:text-[#DDD7D1] dark:hover:bg-white/[0.08] dark:hover:text-white"
                  >
                    <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Settings</span>
                  </a>
                  <div className="my-1 h-px bg-slate-900/[0.08] dark:bg-white/[0.1]" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleLogout()}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium text-red-600 transition-colors hover:bg-red-500/10 dark:text-red-400 dark:hover:bg-red-500/15"
                  >
                    <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Logout</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </nav>
      </div>

      {bellOpen && (
        <AnnouncementsPopover
          announcements={announcements}
          loading={announcementsLoading}
          onClose={() => {
            setBellOpen(false);
            markAnnouncementsRead(announcements);
          }}
          anchorRef={bellRef}
        />
      )}
    </header>
  );
}
