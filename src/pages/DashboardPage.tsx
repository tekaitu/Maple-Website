import {Link2, LogIn} from 'lucide-react';
import {useCallback, useState} from 'react';
import {DASHBOARD_NAV_ITEMS} from '../components/DashboardMenuPopover';
import {DashboardSnowLayer} from '../components/dashboard/DashboardSnowLayer';
import {FriendsTab} from '../components/dashboard/FriendsTab';
import {InventoryTab} from '../components/dashboard/InventoryTab';
import {ListingsTab} from '../components/dashboard/ListingsTab';
import {OverviewTab} from '../components/dashboard/OverviewTab';
import {TradeTab} from '../components/dashboard/TradeTab';
import {TransactionsTab} from '../components/dashboard/TransactionsTab';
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

  const sharpShellCard =
    'maple-dash-surface maple-widget-snow-cap rounded-2xl border border-white/80 bg-white/[0.97] ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]';

  const containerClass = 'relative mx-auto w-full max-w-[1600px] px-4 sm:px-6 lg:px-8';

  return (
    <section className="relative isolate min-h-[calc(100vh-4rem)] overflow-x-clip bg-gradient-to-b from-[#DCE7F4] via-[#E9EFF6] to-[#F5EAE2] pb-14 dark:bg-gradient-to-b dark:from-[#080C14] dark:via-[#0A0D13] dark:to-[#0B0B0F]">
      {/* Ambient falling snow drifts strictly behind z-10 opaque widgets, never inside them */}
      <DashboardSnowLayer />

      {/* Sleek Maple header band — crisp frosted obsidian in dark mode, cool frosted sky-peach in light mode */}
      <div className="relative z-10 border-b border-slate-900/[0.08] bg-gradient-to-br from-[#D8E5F5] via-[#E9EFF8] to-[#F8E7DA] dark:border-white/[0.09] dark:bg-gradient-to-br dark:from-[#121926] dark:via-[#11141B] dark:to-[#0B0D13]">
        {/* Architectural diagonal sheen slices */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <div className="maple-plane-drift absolute -top-24 right-[12%] h-[160%] w-[240px] bg-gradient-to-b from-[#E25303]/14 via-[#FF8A45]/8 to-transparent dark:from-[#E25303]/12 dark:via-white/[0.025] dark:to-transparent" />
          <div className="absolute -top-20 right-[28%] h-[150%] w-[120px] rotate-[24deg] bg-white/35 dark:bg-white/[0.02]" />
          <div className="maple-plane-drift absolute -bottom-16 left-[6%] h-[140%] w-[260px] bg-gradient-to-t from-[#E25303]/10 to-transparent [animation-delay:-4s] dark:from-white/[0.03] dark:to-transparent" />
        </div>

        <div className={`${containerClass} pt-6 pb-5 sm:pt-7`}>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl dark:text-[#F5F5F7]">
                Dashboard
              </h1>
              <p className="mt-1 text-sm text-slate-700 dark:text-zinc-400">
                Your account at a glance — cosmetics, saved outfits, transactions, friends, and more.
              </p>
            </div>
          </div>

          {/* Sharp dropdown-matched segmented tab bar */}
          <nav
            aria-label="Dashboard sections"
            className="maple-dash-surface maple-widget-snow-cap mt-6 flex items-center gap-1 rounded-2xl border border-white/80 bg-white/[0.95] p-1.5 ring-1 ring-slate-900/[0.08] [scrollbar-width:none] sm:gap-1.5 dark:border-white/[0.11] dark:bg-[#141419]/[0.98] dark:ring-white/[0.04]"
          >
            <div className="flex w-full items-center gap-1 overflow-x-auto [scrollbar-width:none] sm:gap-1.5 [&::-webkit-scrollbar]:hidden">
              {DASHBOARD_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                const showDot = item.id === 'trade' && pendingTradeCount > 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => navigateDashboard(item.id)}
                    className={`group inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold transition-all ${
                      isActive
                        ? 'bg-[#E25303] text-white shadow-[0_6px_18px_rgba(226,83,3,0.34),inset_0_1px_0_rgba(255,255,255,0.28)] dark:bg-[#E25303] dark:shadow-[0_6px_18px_rgba(226,83,3,0.28),inset_0_1px_0_rgba(255,255,255,0.22)]'
                        : 'text-slate-700 hover:bg-[#E25303]/[0.09] hover:text-[#C74602] dark:text-zinc-300 dark:hover:bg-white/[0.07] dark:hover:text-white'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 transition-transform duration-200 group-hover:scale-110 ${
                        item.id === 'inventory' && isActive ? 'maple-sparkle-twinkle' : ''
                      }`}
                      aria-hidden="true"
                    />
                    <span>{item.label}</span>
                    {showDot && (
                      <span
                        aria-label={`${pendingTradeCount} pending incoming ${pendingTradeCount === 1 ? 'trade' : 'trades'}`}
                        className={`h-2 w-2 rounded-full ${
                          isActive ? 'bg-white' : 'animate-pulse bg-[#E25303] dark:bg-[#FF8A45]'
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </nav>
        </div>
      </div>

      {/* Dashboard Body (sits cleanly above snow layer at z-10) */}
      <div className={`${containerClass} z-10 pt-6`}>
        {isLoadingAuth ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="h-[540px] animate-pulse rounded-2xl border border-white/60 bg-white/80 lg:col-span-4 xl:col-span-3 dark:border-white/[0.09] dark:bg-[#141418]" />
            <div className="flex flex-col gap-4 lg:col-span-5 xl:col-span-6">
              <div className="h-64 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.09] dark:bg-[#141418]" />
              <div className="grid grid-cols-3 gap-4">
                <div className="h-32 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.09] dark:bg-[#141418]" />
                <div className="h-32 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.09] dark:bg-[#141418]" />
                <div className="h-32 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.09] dark:bg-[#141418]" />
              </div>
              <div className="h-36 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.09] dark:bg-[#141418]" />
            </div>
            <div className="flex flex-col gap-4 lg:col-span-3">
              <div className="h-24 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.09] dark:bg-[#141418]" />
              <div className="h-36 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.09] dark:bg-[#141418]" />
              <div className="h-44 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.09] dark:bg-[#141418]" />
              <div className="h-20 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.09] dark:bg-[#141418]" />
            </div>
          </div>
        ) : !account ? (
          <div className={`flex flex-col items-center justify-center px-6 py-16 text-center ${sharpShellCard}`}>
            <LogIn className="maple-icon-float h-10 w-10 text-[#E25303] dark:text-[#FF8A45]" aria-hidden="true" />
            <h2 className="mt-4 font-display text-xl font-bold text-slate-950 dark:text-[#F5F5F7]">
              Sign in to access your Dashboard
            </h2>
            <p className="mt-1.5 max-w-md text-sm text-slate-600 dark:text-zinc-400">
              View your character, equip cosmetics, swap saved outfits, check transactions, chat with friends, and trade with Maple players.
            </p>
            <button
              type="button"
              onClick={() => navigate('account')}
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-5 py-2.5 text-sm font-semibold text-white shadow-[0_6px_18px_rgba(226,83,3,0.3),inset_0_1px_0_rgba(255,255,255,0.25)] transition-colors hover:bg-[#C74602]"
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
        ) : activeTab === 'transactions' ? (
          <TransactionsTab />
        ) : !isVerifiedMc ? (
          <div className={`flex flex-col items-center justify-center px-6 py-16 text-center ${sharpShellCard}`}>
            <Link2 className="maple-icon-float h-10 w-10 text-[#E25303] dark:text-[#FF8A45]" aria-hidden="true" />
            <h2 className="mt-4 font-display text-xl font-bold text-slate-950 dark:text-white">
              Link &amp; verify your Minecraft account
            </h2>
            <p className="mt-1.5 max-w-md text-sm text-slate-600 dark:text-zinc-400">
              Cosmetics, saved outfits, friends, trades, and listings require a Microsoft-verified Minecraft Java account.
            </p>
            <button
              type="button"
              onClick={() => navigate('account', 'minecraft')}
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-5 py-2.5 text-sm font-semibold text-white shadow-[0_6px_18px_rgba(226,83,3,0.3),inset_0_1px_0_rgba(255,255,255,0.25)] transition-colors hover:bg-[#C74602]"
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
