import {Link2, LogIn} from 'lucide-react';
import {useCallback, useState} from 'react';
import {DASHBOARD_NAV_ITEMS} from '../components/DashboardMenuPopover';
import {DashboardSnowLayer} from '../components/dashboard/DashboardSnowLayer';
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

  const sharpShellCard =
    'maple-dash-surface maple-widget-snow-cap rounded-2xl border border-white/80 bg-white/95 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 dark:border-white/[0.16] dark:bg-[#16161B]/95 dark:ring-white/[0.06]';

  return (
    <section className="relative min-h-[calc(100vh-4rem)] overflow-x-clip pb-14">
      {/* Ambient falling snow drifts strictly behind z-10 widgets, never inside them */}
      <DashboardSnowLayer />

      {/* Maple signature diagonal ember/peach header band */}
      <div className="relative z-10 border-b border-slate-900/[0.08] bg-gradient-to-br from-[#FFF1E6] via-[#FFE4D1] to-[#FFD8BE] dark:border-white/[0.08] dark:bg-gradient-to-br dark:from-[#2C160C] dark:via-[#1C1211] dark:to-[#0E0E11]">
        {/* Architectural diagonal light slices (subtle Maple styling with gentle drift) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <div className="maple-plane-drift absolute -top-24 right-[12%] h-[160%] w-[220px] bg-gradient-to-b from-[#E25303]/14 via-[#FF8A45]/8 to-transparent dark:from-[#E25303]/22 dark:via-[#C65A24]/8 dark:to-transparent" />
          <div className="absolute -top-20 right-[28%] h-[150%] w-[110px] rotate-[24deg] bg-white/35 dark:bg-white/[0.03]" />
          <div className="maple-plane-drift absolute -bottom-16 left-[6%] h-[140%] w-[260px] bg-gradient-to-t from-[#E25303]/10 to-transparent [animation-delay:-4s] dark:from-[#E25303]/14 dark:to-transparent" />
        </div>

        <div
          className={`relative mx-auto px-4 pt-6 pb-5 sm:px-6 sm:pt-7 sm:pb-5 lg:px-8 ${
            activeTab === 'friends' ? 'max-w-[1440px]' : 'max-w-7xl'
          }`}
        >
          <div>
            <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl dark:text-[#F5F3F1]">
              Dashboard
            </h1>
            <p className="mt-1.5 text-sm text-slate-700 dark:text-[#BEB7B0]">
              Your account at a glance — cosmetics, saved outfits, stats, and more.
            </p>
          </div>

          {/* Sharp dropdown-matched segmented tab bar */}
          <nav
            aria-label="Dashboard sections"
            className="maple-dash-surface maple-widget-snow-cap mt-6 flex items-center gap-1 rounded-2xl border border-white/80 bg-white/88 p-1.5 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 [scrollbar-width:none] sm:gap-1.5 dark:border-white/[0.16] dark:bg-[#141418]/92 dark:ring-white/[0.06]"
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
                        ? 'bg-[#E25303] text-white shadow-[0_6px_18px_rgba(226,83,3,0.34),inset_0_1px_0_rgba(255,255,255,0.28)] dark:bg-[#C65A24] dark:shadow-[0_6px_18px_rgba(198,90,36,0.32),inset_0_1px_0_rgba(255,255,255,0.22)]'
                        : 'text-slate-700 hover:bg-[#E25303]/[0.09] hover:text-[#C74602] dark:text-[#B5AEA8] dark:hover:bg-white/[0.08] dark:hover:text-[#F5F3F1]'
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
                          isActive ? 'bg-white' : 'animate-pulse bg-[#E25303] dark:bg-[#E47735]'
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
      <div
        className={`relative z-10 mx-auto px-4 pt-5 sm:px-6 lg:px-8 ${
          activeTab === 'friends' ? 'max-w-[1440px]' : 'max-w-7xl'
        }`}
      >
        {isLoadingAuth ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="h-[520px] animate-pulse rounded-2xl border border-white/60 bg-white/80 lg:col-span-4 dark:border-white/[0.12] dark:bg-[#19191D]/80" />
            <div className="flex flex-col gap-4 lg:col-span-5">
              <div className="h-60 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.12] dark:bg-[#19191D]/80" />
              <div className="grid grid-cols-2 gap-4">
                <div className="h-32 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.12] dark:bg-[#19191D]/80" />
                <div className="h-32 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.12] dark:bg-[#19191D]/80" />
              </div>
              <div className="h-28 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.12] dark:bg-[#19191D]/80" />
            </div>
            <div className="flex flex-col gap-4 lg:col-span-3">
              <div className="h-24 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.12] dark:bg-[#19191D]/80" />
              <div className="h-44 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.12] dark:bg-[#19191D]/80" />
              <div className="h-36 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.12] dark:bg-[#19191D]/80" />
              <div className="h-20 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.12] dark:bg-[#19191D]/80" />
            </div>
          </div>
        ) : !account ? (
          <div className={`flex flex-col items-center justify-center px-6 py-16 text-center ${sharpShellCard}`}>
            <LogIn className="maple-icon-float h-10 w-10 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
            <h2 className="mt-4 font-display text-xl font-bold text-slate-950 dark:text-[#F5F3F1]">
              Sign in to access your Dashboard
            </h2>
            <p className="mt-1.5 max-w-md text-sm text-slate-600 dark:text-[#A5A09B]">
              View your character, equip cosmetics, swap saved outfits, chat with friends, and trade with Maple players.
            </p>
            <button
              type="button"
              onClick={() => navigate('account')}
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-5 py-2.5 text-sm font-semibold text-white shadow-[0_6px_18px_rgba(226,83,3,0.3),inset_0_1px_0_rgba(255,255,255,0.25)] transition-colors hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#E47735]"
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
          <div className={`flex flex-col items-center justify-center px-6 py-16 text-center ${sharpShellCard}`}>
            <Link2 className="maple-icon-float h-10 w-10 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
            <h2 className="mt-4 font-display text-xl font-bold text-slate-950 dark:text-white">
              Link &amp; verify your Minecraft account
            </h2>
            <p className="mt-1.5 max-w-md text-sm text-slate-600 dark:text-[#A5A09B]">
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

