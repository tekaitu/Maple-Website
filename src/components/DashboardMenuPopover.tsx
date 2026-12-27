import {
  Coins,
  Gift,
  LayoutGrid,
  LogIn,
  Palette,
  Share2,
  ShieldCheck,
  Smile,
  Sparkles,
  User,
  Users,
} from 'lucide-react';
import {
  type CSSProperties,
  type RefObject,
  useLayoutEffect,
  useState,
} from 'react';
import {createPortal} from 'react-dom';
import {usePlatform} from '../context/PlatformContext';
import type {DashboardTab} from '../lib/router';
import {getMainSiteAbsoluteUrl, getPanelAbsoluteUrl} from '../lib/surface';

export interface DashboardNavItemConfig {
  id: DashboardTab;
  label: string;
  icon: typeof Users;
}

export const DASHBOARD_NAV_ITEMS: DashboardNavItemConfig[] = [
  {id: 'overview', label: 'Overview', icon: LayoutGrid},
  {id: 'inventory', label: 'Cosmetics', icon: Sparkles},
  {id: 'emotes', label: 'Emotes', icon: Smile},
  {id: 'profile', label: 'Profile', icon: User},
  {id: 'textures', label: 'Textures', icon: Palette},
  {id: 'rewards', label: 'Rewards', icon: Gift},
  {id: 'shards', label: 'Maple Shards', icon: Coins},
  {id: 'friends', label: 'Friends', icon: Users},
  {id: 'social', label: 'Social', icon: Share2},
];

interface DashboardSubNavListProps {
  onSelect?: () => void;
  activeTab?: DashboardTab;
  showAdminLink?: boolean;
  compact?: boolean;
}

/**
 * Vertical hairline-rail list matching the Dashboard popup design:
 * Friends, Inventory, Trade (with live pending dot + count badge), My Listings.
 */
export function DashboardSubNavList({
  onSelect,
  activeTab,
  showAdminLink = false,
  compact = false,
}: DashboardSubNavListProps) {
  const {
    account,
    navigate,
    navigateDashboard,
    pendingTradeCount,
    isStoreSurface,
    isPanelSurface,
    isSupportSurface,
  } = usePlatform();

  const isExternalSubdomain = isStoreSurface || isPanelSurface || isSupportSurface;

  const handleSelectTab = (tab: DashboardTab) => {
    onSelect?.();
    if (isExternalSubdomain) {
      window.location.assign(getMainSiteAbsoluteUrl(`/dashboard/${tab}`));
      return;
    }
    navigateDashboard(tab);
  };

  const handleSignIn = () => {
    onSelect?.();
    if (isExternalSubdomain) {
      window.location.assign(getMainSiteAbsoluteUrl('/account'));
      return;
    }
    navigate('account', 'overview');
  };

  return (
    <div
      className={`ml-[10px] flex flex-col gap-0.5 border-l-2 border-[#E25303]/22 pl-3.5 dark:border-white/[0.14] ${
        compact ? 'mt-1.5 py-0.5' : 'mt-2.5 py-1'
      }`}
    >
      {DASHBOARD_NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const isActive = activeTab === item.id;
        const showPending = item.id === 'trade' && pendingTradeCount > 0;

        return (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            onClick={() => handleSelectTab(item.id)}
            className={`group flex w-full items-center gap-3 rounded-xl px-3 text-left font-medium transition-colors ${
              compact ? 'py-2 text-[14px]' : 'py-2.5 text-[15px]'
            } ${
              isActive
                ? 'bg-[#E25303]/14 text-[#C74602] dark:bg-[#E25303]/24 dark:text-[#F09A5A]'
                : 'text-slate-900 hover:bg-[#E25303]/[0.1] hover:text-[#C74602] dark:text-[#F0ECE8] dark:hover:bg-white/[0.1] dark:hover:text-white'
            }`}
          >
            <Icon
              className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                isActive
                  ? 'text-[#E25303] dark:text-[#F09A5A]'
                  : 'text-slate-600 group-hover:text-[#E25303] dark:text-[#B5AEA8] dark:group-hover:text-[#F09A5A]'
              }`}
              aria-hidden="true"
            />
            <span className="truncate">{item.label}</span>
            {showPending && (
              <span
                aria-label={`${pendingTradeCount} pending ${pendingTradeCount === 1 ? 'trade' : 'trades'}`}
                title={`${pendingTradeCount} pending incoming ${pendingTradeCount === 1 ? 'trade' : 'trades'}`}
                className="ml-auto inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#E25303] px-1.5 font-mono text-[10px] font-bold tabular-nums text-white shadow-[0_2px_8px_rgba(226,83,3,0.4)] dark:bg-[#E47735]"
              >
                {pendingTradeCount > 9 ? '9+' : pendingTradeCount}
              </span>
            )}
          </button>
        );
      })}

      {showAdminLink && (
        <>
          <div className="my-1.5 border-t border-slate-900/[0.1] dark:border-white/[0.12]" />
          <a
            href={getPanelAbsoluteUrl('/')}
            role="menuitem"
            onClick={() => onSelect?.()}
            className={`group flex w-full items-center gap-3 rounded-xl px-3 font-medium text-slate-800 transition-colors hover:bg-[#E25303]/[0.1] hover:text-[#C74602] dark:text-[#D2CCC6] dark:hover:bg-white/[0.1] dark:hover:text-[#F09A5A] ${
              compact ? 'py-2 text-[13.5px]' : 'py-2 text-[14px]'
            }`}
          >
            <ShieldCheck
              className="h-[17px] w-[17px] shrink-0 text-slate-600 group-hover:text-[#E25303] dark:text-[#B5AEA8] dark:group-hover:text-[#F09A5A]"
              aria-hidden="true"
            />
            <span>Admin Panel</span>
          </a>
        </>
      )}

      {!account && (
        <>
          <div className="my-1.5 border-t border-slate-900/[0.1] dark:border-white/[0.12]" />
          <button
            type="button"
            role="menuitem"
            onClick={handleSignIn}
            className="flex w-full items-center gap-2.5 rounded-xl bg-[#E25303]/10 px-3 py-2 text-left text-[12.5px] font-semibold text-[#C74602] transition-colors hover:bg-[#E25303]/18 dark:bg-[#E25303]/20 dark:text-[#F09A5A] dark:hover:bg-[#E25303]/30"
          >
            <LogIn className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Sign in to sync</span>
          </button>
        </>
      )}
    </div>
  );
}

interface DashboardMenuPopoverProps {
  onClose: () => void;
  showAdminLink?: boolean;
  anchorRef?: RefObject<HTMLElement | null>;
  className?: string;
}

const POPOVER_WIDTH = 252;
const VIEWPORT_MARGIN = 12;

export function DashboardMenuPopover({
  onClose,
  showAdminLink = false,
  anchorRef,
  className = '',
}: DashboardMenuPopoverProps) {
  const {route, pendingTradeCount} = usePlatform();
  const activeTab = route.page === 'dashboard' ? route.dashboardTab : undefined;
  const [portalStyle, setPortalStyle] = useState<CSSProperties | null>(null);

  useLayoutEffect(() => {
    if (!anchorRef) return;

    const updatePosition = () => {
      const el = anchorRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const rawLeft = rect.left + rect.width / 2 - POPOVER_WIDTH / 2;
      const clampedLeft = Math.max(
        VIEWPORT_MARGIN,
        Math.min(rawLeft, window.innerWidth - POPOVER_WIDTH - VIEWPORT_MARGIN),
      );
      setPortalStyle({
        position: 'fixed',
        top: rect.bottom + 12,
        left: clampedLeft,
        width: POPOVER_WIDTH,
      });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [anchorRef]);

  const glassSurfaceClass =
    'maple-popover-in overflow-hidden rounded-2xl border border-white/75 bg-white/58 p-4 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_22px_54px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.92)] dark:border-white/[0.16] dark:bg-[#19191D]/62 dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)]';

  const content = (
    <div
      role="menu"
      aria-label="Dashboard menu"
      data-maple-popover="true"
      style={anchorRef ? (portalStyle ?? {visibility: 'hidden', position: 'fixed', top: 0, left: 0}) : undefined}
      className={`${
        anchorRef
          ? 'z-[90]'
          : 'absolute top-[calc(100%+0.625rem)] left-1/2 z-[65] w-[252px] -translate-x-1/2'
      } ${glassSurfaceClass} ${className}`}
    >
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2.5">
          <LayoutGrid
            className="h-[21px] w-[21px] shrink-0 text-[#E25303] dark:text-[#F09A5A]"
            strokeWidth={2.2}
            aria-hidden="true"
          />
          <span className="font-display text-[17px] font-bold tracking-[-0.01em] text-slate-950 dark:text-[#F5F3F1]">
            Dashboard
          </span>
        </div>
        {pendingTradeCount > 0 && (
          <span className="rounded-full bg-[#E25303]/14 px-2 py-0.5 font-mono text-[10px] font-bold text-[#C74602] dark:bg-[#E25303]/28 dark:text-[#F09A5A]">
            {pendingTradeCount} new
          </span>
        )}
      </div>

      <DashboardSubNavList
        onSelect={onClose}
        activeTab={activeTab}
        showAdminLink={showAdminLink}
      />
    </div>
  );

  if (anchorRef && typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
}
