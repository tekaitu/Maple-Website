import {LayoutGrid, Link2, LogIn} from 'lucide-react';
import {useCallback, useState} from 'react';
import {DASHBOARD_NAV_ITEMS} from '../components/DashboardMenuPopover';
import {FriendsTab} from '../components/dashboard/FriendsTab';
import {InventoryTab} from '../components/dashboard/InventoryTab';
import {ListingsTab} from '../components/dashboard/ListingsTab';
import {OverviewTab} from '../components/dashboard/OverviewTab';
import {TradeTab} from '../components/dashboard/TradeTab';
import {usePlatform} from '../context/PlatformContext';
import type {DashboardTab} from '../lib/router';

export function DashboardPage() {
  const {
    route,
    account,
    isLoadingAuth,
    navigate,
    navigateDashboard,
    pendingTradeCount,
    refreshPendingTradeCount,
    refreshSession,
  } = usePlatform();

  const activeTab: DashboardTab = route.dashboardTab ?? 'overview';
  const [quickTradeTarget, setQuickTradeTarget] = useState<{
    minecraftUuid: string;
    username: string;
  } | null>(null);

  const handleQuickTrade = useCallback(
    (player: {minecraftUuid: string; username: string}) => {
      setQuickTradeTarget(player);
      navigateDashboard('trade');
    },
    [navigateDashboard],
  );

  const handleClearQuickTrade = useCallback(() => {
    setQuickTradeTarget(null);
  }, []);

  const linkedMc = account?.linkedMinecraft;
  const isVerifiedMc = Boolean(
    linkedMc && linkedMc.ownershipVerifiedViaMicrosoft && linkedMc.minecraftUuid,
  );

  return (
    <section
      className={`mx-auto px-4 py-10 sm:px-6 lg:px-8 ${
        activeTab === 'friends' ? 'max-w-[1440px]' : 'max-w-7xl'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[#E25303]/16 bg-[#FFF3EC] text-[#E25303] shadow-xs dark:border-[#C65A24]/30 dark:bg-[#E25303]/18 dark:text-[#F09A5A]">
            <LayoutGrid className="h-5 w-5" strokeWidth={2.2} aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-950 dark:text-[#F5F3F1]">
              Dashboard
            </h1>
            <p className="text-sm text-slate-600 dark:text-[#A5A09B]">
              Manage your friends, cosmetics inventory, trades, and sale listings.
            </p>
          </div>
        </div>
      </div>

      {/* Section tabs mirroring the Dashboard popup order */}
      <div className="mt-6 flex flex-wrap gap-1.5 border-b border-[#E25303]/14 pb-3 dark:border-[#302A27]">
        {DASHBOARD_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          const showDot = item.id === 'trade' && pendingTradeCount > 0;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateDashboard(item.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
                isActive
                  ? 'bg-[#E25303] text-white shadow-xs dark:bg-[#C65A24]'
                  : 'text-slate-700 hover:bg-white/80 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:bg-white/[0.08] dark:hover:text-[#F5F3F1]'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{item.label}</span>
              {showDot && (
                <span
                  aria-label={`${pendingTradeCount} pending incoming ${pendingTradeCount === 1 ? 'trade' : 'trades'}`}
                  className={`h-2.5 w-2.5 rounded-full ${
                    isActive ? 'bg-white' : 'bg-[#E25303] dark:bg-[#E47735]'
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-6">
        {isLoadingAuth ? (
          <div className="h-64 animate-pulse rounded-2xl bg-white/70 dark:bg-[#19191D]/70" />
        ) : !account ? (
          <div className="flex flex-col items-center justify-center rounded-3xl border border-[#E25303]/14 bg-white px-6 py-16 text-center shadow-xs dark:border-[#302A27] dark:bg-[#19191D]">
            <LogIn className="h-10 w-10 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
            <h2 className="mt-4 font-display text-xl font-bold text-slate-950 dark:text-[#F5F3F1]">
              Sign in to access your Dashboard
            </h2>
            <p className="mt-1.5 max-w-md text-sm text-slate-600 dark:text-[#A5A09B]">
              View your friends list, chat, equip or sell owned cosmetics, and trade with other Maple players.
            </p>
            <button
              type="button"
              onClick={() => navigate('account')}
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#E47735]"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>Sign in</span>
            </button>
          </div>
        ) : activeTab === 'overview' ? (
          <OverviewTab
            onNavigateDashboardTab={navigateDashboard}
            onDataMutated={() => {
              void refreshSession();
              void refreshPendingTradeCount();
            }}
          />
        ) : !isVerifiedMc ? (
          <div className="flex flex-col items-center justify-center rounded-3xl border border-[#E25303]/14 bg-white px-6 py-16 text-center shadow-xs dark:border-[#302A27] dark:bg-[#19191D]">
            <Link2 className="h-10 w-10 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
            <h2 className="mt-4 font-display text-xl font-bold text-slate-950 dark:text-white">
              Link & verify your Minecraft account
            </h2>
            <p className="mt-1.5 max-w-md text-sm text-slate-600 dark:text-[#A5A09B]">
              Friends, cosmetic inventory, trades, and listings require a Microsoft-verified Minecraft Java account.
            </p>
            <button
              type="button"
              onClick={() => navigate('account', 'minecraft')}
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#C74602]"
            >
              <Link2 className="h-4 w-4" aria-hidden="true" />
              <span>Link Minecraft Account</span>
            </button>
          </div>
        ) : activeTab === 'friends' ? (
          <FriendsTab
            myMinecraftUuid={linkedMc!.minecraftUuid}
            onQuickTrade={handleQuickTrade}
          />
        ) : activeTab === 'inventory' ? (
          <InventoryTab
            onListingCreated={() => void refreshPendingTradeCount()}
            onInventoryChanged={() => void refreshSession()}
          />
        ) : activeTab === 'trade' ? (
          <TradeTab
            myShardsBalance={account.shardsBalance}
            initialTarget={quickTradeTarget}
            onClearInitialTarget={handleClearQuickTrade}
            onTradesUpdated={() => {
              void refreshPendingTradeCount();
              void refreshSession();
            }}
          />
        ) : (
          <ListingsTab onGoToInventory={() => navigateDashboard('inventory')} />
        )}
      </div>
    </section>
  );
}
