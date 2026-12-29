import {Link2, LogIn} from 'lucide-react';
import {useCallback, useState} from 'react';
import {DASHBOARD_NAV_ITEMS} from '../components/DashboardMenuPopover';
import {DashboardSnowLayer} from '../components/dashboard/DashboardSnowLayer';
import {EmotesTab} from '../components/dashboard/EmotesTab';
import {FriendsTab} from '../components/dashboard/FriendsTab';
import {InventoryTab} from '../components/dashboard/InventoryTab';
import {ListingsTab} from '../components/dashboard/ListingsTab';
import {OverviewTab} from '../components/dashboard/OverviewTab';
import {ProfileTab} from '../components/dashboard/ProfileTab';
import {RewardsTab} from '../components/dashboard/RewardsTab';
import {ShardsTab} from '../components/dashboard/ShardsTab';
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
    'maple-dash-surface maple-widget-snow-cap rounded-2xl border border-slate-900/[0.08] bg-white/[0.97] ring-1 ring-slate-900/[0.04] dark:border-white/[0.1] dark:bg-[#19191D]/[0.96] dark:ring-white/[0.03]';

  const containerClass = 'relative mx-auto w-full max-w-[1600px] px-4 sm:px-6 lg:px-8';

  const handleMutated = () => {
    void refreshSession();
    void refreshPendingTradeCount();
  };

  return (
    <section className="relative isolate min-h-[calc(100vh-4rem)] overflow-x-clip bg-gradient-to-b from-[#FFF3EC] via-[#FFF8F4] to-[#FFE6D8]/60 pb-14 dark:bg-gradient-to-b dark:from-[#0D0D0F] dark:via-[#111114] dark:to-[#0D0D0F]">
      <DashboardSnowLayer interactiveSnowballs />

      <div className="relative z-10 border-b border-slate-900/[0.08] bg-gradient-to-br from-[#FFF3EC] via-[#FFF8F4] to-[#FFE6D8]/80 dark:border-white/[0.08] dark:bg-gradient-to-br dark:from-[#161210] dark:via-[#141416] dark:to-[#0D0D0F]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <div className="maple-plane-drift absolute -top-24 right-[12%] h-[160%] w-[240px] bg-gradient-to-b from-[#E25303]/10 via-[#F09A5A]/5 to-transparent dark:from-[#C65A24]/10 dark:via-white/[0.02] dark:to-transparent" />
          <div className="absolute -top-20 right-[28%] h-[150%] w-[120px] rotate-[24deg] bg-white/30 dark:bg-white/[0.015]" />
          <div className="maple-plane-drift absolute -bottom-16 left-[6%] h-[140%] w-[260px] bg-gradient-to-t from-[#E25303]/8 to-transparent [animation-delay:-4s] dark:from-white/[0.02] dark:to-transparent" />
        </div>

        <div className={`${containerClass} pt-6 pb-5 sm:pt-7`}>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl dark:text-[#F5F3F1]">
                Dashboard
              </h1>
              <p className="mt-1 text-sm text-slate-600 dark:text-[#A5A09B]">
                Your account at a glance — stats, cosmetics, rewards, and more
              </p>
            </div>
          </div>

          <nav
            aria-label="Dashboard sections"
            className="maple-dash-surface maple-widget-snow-cap mt-6 flex items-center gap-1 rounded-2xl border border-slate-900/[0.08] bg-white/[0.95] p-1.5 ring-1 ring-slate-900/[0.04] [scrollbar-width:none] sm:gap-1.5 dark:border-white/[0.1] dark:bg-[#19191D]/[0.96] dark:ring-white/[0.03]"
          >
            <div className="flex w-full items-center justify-between gap-1 overflow-x-auto [scrollbar-width:none] sm:gap-1.5 [&::-webkit-scrollbar]:hidden">
              {DASHBOARD_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive =
                  activeTab === item.id ||
                  (item.id === 'shards' && (activeTab === 'trade' || activeTab === 'listings' || activeTab === 'transactions')) ||
                  (item.id === 'profile' && (activeTab === 'social' || activeTab === 'textures'));
                const showDot = item.id === 'friends' && pendingTradeCount > 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => navigateDashboard(item.id)}
                    className={`group inline-flex flex-1 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-semibold transition-all ${
                      isActive
                        ? 'bg-[#E25303] text-white shadow-[0_6px_18px_rgba(226,83,3,0.3),inset_0_1px_0_rgba(255,255,255,0.22)] dark:bg-[#C65A24] dark:shadow-[0_6px_18px_rgba(198,90,36,0.28),inset_0_1px_0_rgba(255,255,255,0.18)]'
                        : 'text-slate-700 hover:bg-[#E25303]/[0.08] hover:text-[#C74602] dark:text-[#D2CCC6] dark:hover:bg-white/[0.07] dark:hover:text-[#F5F3F1]'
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

      <div className={`${containerClass} z-10 pt-6`}>
        {isLoadingAuth ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="h-[540px] animate-pulse rounded-2xl border border-white/60 bg-white/80 lg:col-span-4 dark:border-white/[0.09] dark:bg-[#141418]" />
            <div className="flex flex-col gap-4 lg:col-span-4">
              <div className="h-64 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.09] dark:bg-[#141418]" />
              <div className="grid grid-cols-2 gap-4">
                <div className="h-32 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.09] dark:bg-[#141418]" />
                <div className="h-32 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.09] dark:bg-[#141418]" />
              </div>
              <div className="h-32 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.09] dark:bg-[#141418]" />
            </div>
            <div className="flex flex-col gap-4 lg:col-span-4">
              <div className="h-24 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.09] dark:bg-[#141418]" />
              <div className="h-44 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.09] dark:bg-[#141418]" />
              <div className="h-44 animate-pulse rounded-2xl border border-white/60 bg-white/80 dark:border-white/[0.09] dark:bg-[#141418]" />
            </div>
          </div>
        ) : !account ? (
          <div className={`flex flex-col items-center justify-center px-6 py-16 text-center ${sharpShellCard}`}>
            <LogIn className="maple-icon-float h-10 w-10 text-[#E25303] dark:text-[#FF8A45]" aria-hidden="true" />
            <h2 className="mt-4 font-display text-xl font-bold text-slate-950 dark:text-[#F5F5F7]">
              Sign in to access your Dashboard
            </h2>
            <p className="mt-1.5 max-w-md text-sm text-slate-600 dark:text-zinc-400">
              View your character, equip animated capes and cosmetics, claim daily rewards, link your socials, and connect with Maple friends.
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
            onDataMutated={handleMutated}
          />
        ) : activeTab === 'profile' || activeTab === 'textures' ? (
          <ProfileTab onNavigateDashboardTab={navigateDashboard} />
        ) : activeTab === 'social' ? (
          <ProfileTab
            onNavigateDashboardTab={navigateDashboard}
            initialOpenSocialModal
          />
        ) : activeTab === 'rewards' ? (
          <RewardsTab onDataMutated={handleMutated} />
        ) : activeTab === 'shards' ? (
          <ShardsTab onNavigateDashboardTab={navigateDashboard} />
        ) : activeTab === 'transactions' ? (
          <TransactionsTab />
        ) : !isVerifiedMc ? (
          <div className={`flex flex-col items-center justify-center px-6 py-16 text-center ${sharpShellCard}`}>
            <Link2 className="maple-icon-float h-10 w-10 text-[#E25303] dark:text-[#FF8A45]" aria-hidden="true" />
            <h2 className="mt-4 font-display text-xl font-bold text-slate-950 dark:text-white">
              Link &amp; verify your Minecraft account
            </h2>
            <p className="mt-1.5 max-w-md text-sm text-slate-600 dark:text-zinc-400">
              Cosmetics, emotes, friends, trades, and listings require a Microsoft-verified Minecraft Java account.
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
        ) : activeTab === 'emotes' ? (
          <EmotesTab />
        ) : activeTab === 'trade' ? (
          <TradeTab
            myShardsBalance={account.shardsBalance}
            initialTarget={quickTradeTarget}
            onClearInitialTarget={handleClearQuickTrade}
            onTradesUpdated={handleMutated}
          />
        ) : (
          <ListingsTab onGoToInventory={() => navigateDashboard('inventory')} />
        )}
      </div>
    </section>
  );
}
