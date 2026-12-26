import {
  Archive,
  ArrowLeftRight,
  LayoutGrid,
  ShieldCheck,
  Tag,
  Users,
} from 'lucide-react';
import {usePlatform} from '../context/PlatformContext';
import type {DashboardTab} from '../lib/router';
import {getMainSiteAbsoluteUrl, getPanelAbsoluteUrl} from '../lib/surface';

export interface DashboardNavItemConfig {
  id: DashboardTab;
  label: string;
  icon: typeof Users;
}

export const DASHBOARD_NAV_ITEMS: DashboardNavItemConfig[] = [
  {id: 'friends', label: 'Friends', icon: Users},
  {id: 'inventory', label: 'Inventory', icon: Archive},
  {id: 'trade', label: 'Trade', icon: ArrowLeftRight},
  {id: 'listings', label: 'My Listings', icon: Tag},
];

interface DashboardSubNavListProps {
  onSelect?: () => void;
  activeTab?: DashboardTab;
  showAdminLink?: boolean;
  compact?: boolean;
}

/**
 * Vertical hairline-rail list matching the Dashboard popup reference design:
 * Friends (above Inventory), Inventory, Trade (with subtle orange dot when pending), My Listings.
 */
export function DashboardSubNavList({
  onSelect,
  activeTab,
  showAdminLink = false,
  compact = false,
}: DashboardSubNavListProps) {
  const {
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

  return (
    <div
      className={`ml-[10px] flex flex-col gap-0.5 border-l-2 border-slate-200 pl-3.5 dark:border-white/[0.14] ${
        compact ? 'mt-1.5 py-0.5' : 'mt-2.5 py-1'
      }`}
    >
      {DASHBOARD_NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const isActive = activeTab === item.id;
        const showPendingDot = item.id === 'trade' && pendingTradeCount > 0;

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
                ? 'bg-[#FFF3EC] text-[#E25303] dark:bg-[#E25303]/18 dark:text-[#F09A5A]'
                : 'text-slate-700 hover:bg-[#FFF3EC] hover:text-slate-950 dark:text-[#D9D4CF] dark:hover:bg-white/[0.08] dark:hover:text-white'
            }`}
          >
            <Icon
              className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                isActive
                  ? 'text-[#E25303] dark:text-[#F09A5A]'
                  : 'text-slate-500 group-hover:text-[#E25303] dark:text-[#9F9A94] dark:group-hover:text-[#F09A5A]'
              }`}
              aria-hidden="true"
            />
            <span className="truncate">{item.label}</span>
            {showPendingDot && (
              <span
                aria-label={`${pendingTradeCount} pending ${pendingTradeCount === 1 ? 'trade' : 'trades'}`}
                title={`${pendingTradeCount} pending incoming ${pendingTradeCount === 1 ? 'trade' : 'trades'}`}
                className="ml-auto h-2.5 w-2.5 shrink-0 rounded-full bg-[#FF6200] shadow-[0_0_0_2px_rgba(255,98,0,0.18)]"
              />
            )}
          </button>
        );
      })}

      {showAdminLink && (
        <>
          <div className="my-1.5 border-t border-slate-900/[0.08] dark:border-white/[0.1]" />
          <a
            href={getPanelAbsoluteUrl('/')}
            role="menuitem"
            onClick={() => onSelect?.()}
            className={`group flex w-full items-center gap-3 rounded-xl px-3 font-medium text-slate-600 transition-colors hover:bg-[#FFF3EC] hover:text-[#E25303] dark:text-[#B8B2AC] dark:hover:bg-white/[0.08] dark:hover:text-[#F09A5A] ${
              compact ? 'py-2 text-[13.5px]' : 'py-2 text-[14px]'
            }`}
          >
            <ShieldCheck
              className="h-[17px] w-[17px] shrink-0 text-slate-500 group-hover:text-[#E25303] dark:text-[#9F9A94] dark:group-hover:text-[#F09A5A]"
              aria-hidden="true"
            />
            <span>Admin Panel</span>
          </a>
        </>
      )}
    </div>
  );
}

interface DashboardMenuPopoverProps {
  onClose: () => void;
  showAdminLink?: boolean;
  className?: string;
}

export function DashboardMenuPopover({
  onClose,
  showAdminLink = false,
  className = '',
}: DashboardMenuPopoverProps) {
  const {route} = usePlatform();
  const activeTab = route.page === 'dashboard' ? route.dashboardTab : undefined;

  return (
    <div
      role="menu"
      aria-label="Dashboard menu"
      className={`absolute top-[calc(100%+0.625rem)] left-1/2 z-[65] w-[240px] -translate-x-1/2 overflow-hidden rounded-2xl border border-slate-900/[0.08] bg-[#FFF8F4] p-4 shadow-[0_18px_48px_rgba(15,23,42,0.16),0_4px_12px_rgba(15,23,42,0.06)] dark:border-white/[0.12] dark:bg-[#19191D] dark:shadow-[0_22px_56px_rgba(0,0,0,0.68)] ${className}`}
    >
      <div className="flex items-center gap-3 px-1">
        <LayoutGrid
          className="h-[21px] w-[21px] shrink-0 text-[#C8530E] dark:text-[#F09A5A]"
          strokeWidth={2.2}
          aria-hidden="true"
        />
        <span className="font-display text-[17px] font-semibold tracking-[-0.01em] text-slate-900 dark:text-white">
          Dashboard
        </span>
      </div>

      <DashboardSubNavList
        onSelect={onClose}
        activeTab={activeTab}
        showAdminLink={showAdminLink}
      />
    </div>
  );
}
