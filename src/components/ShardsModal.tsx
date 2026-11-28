import {Award, Gift, HelpCircle, Sparkles, Trophy, Wallet, X} from 'lucide-react';
import {useEffect} from 'react';
import {MapleShardIcon} from './MapleShardIcon';
import {usePlatform} from '../context/PlatformContext';
import {MAPLE_SHARDS_BUNDLES} from '../data/platformCatalog';

const HOW_TO_GET_SHARDS = [
  {
    icon: Trophy,
    title: 'Community Events & Tournaments',
    body: 'Win official Maple Client tournaments, seasonal events, and Discord community contests.',
  },
  {
    icon: Gift,
    title: 'Official Bundles & Gift Codes',
    body: 'Receive Shards via verified staff-issued grants, supporter bundles, or creator gift drops.',
  },
  {
    icon: Award,
    title: 'Beta Testing & Bug Bounties',
    body: 'Approved Beta Testers who submit verified bug reports earn bonus Maple Shards rewards.',
  },
];

export function ShardsModal() {
  const {shardsModalOpen, closeShardsModal, account, navigate} = usePlatform();

  useEffect(() => {
    if (!shardsModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeShardsModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shardsModalOpen, closeShardsModal]);

  if (!shardsModalOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shards-modal-title"
      onClick={closeShardsModal}
    >
      <div
        className="relative max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#E25303]/25 bg-white p-6 text-slate-900 shadow-2xl dark:border-white/15 dark:bg-[#220B02] dark:text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-900/10 pb-4 dark:border-white/10">
          <div className="flex items-center gap-3">
            <MapleShardIcon className="h-9 w-9 shrink-0" />
            <div>
              <h2
                id="shards-modal-title"
                className="font-display text-lg font-extrabold tracking-tight text-slate-950 dark:text-white"
              >
                Maple Shards
              </h2>
              <p className="text-xs text-slate-600 dark:text-[#E8C5B3]">
                Internal platform virtual currency · Not a cryptocurrency
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeShardsModal}
            aria-label="Close Maple Shards window"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-900/10 hover:text-slate-900 dark:text-[#C99B83] dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Account Balance Card */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E25303]/25 bg-[#FFF3EC] p-4 dark:border-[#FF8A47]/25 dark:bg-[#381402]">
          <div>
            <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#E25303] dark:text-[#FFB58A]">
              <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{account ? `@${account.handle} Balance` : 'Maple Shards Wallet'}</span>
            </span>
            {account ? (
              <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-slate-950 dark:text-white">
                {account.shardsBalance.toLocaleString()} Shards
              </p>
            ) : (
              <p className="mt-1 text-xs font-medium text-slate-700 dark:text-[#F4D9CA]">
                Sign in with Email or Microsoft to track your live Shards balance.
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              closeShardsModal();
              navigate('account', account ? 'wallet' : 'overview');
            }}
            className="rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
          >
            {account ? 'Open Wallet' : 'Sign In'}
          </button>
        </div>

        {/* How to Get Maple Shards */}
        <div className="mt-5">
          <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#C99B83]">
            <Sparkles className="h-3.5 w-3.5 text-[#E25303] dark:text-[#FFB58A]" aria-hidden="true" />
            <span>How to Get Maple Shards</span>
          </h3>
          <div className="mt-2.5 grid grid-cols-1 gap-2.5">
            {HOW_TO_GET_SHARDS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="flex items-start gap-3 rounded-xl border border-slate-900/10 bg-slate-50/80 p-3 dark:border-white/10 dark:bg-[#190801]"
                >
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#E25303]/12 text-[#E25303] dark:bg-[#FF8A47]/15 dark:text-[#FFB58A]">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-950 dark:text-white">{item.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-[#E8C5B3]">
                      {item.body}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Bundle Allocations Overview */}
        <div className="mt-5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#C99B83]">
            Standard Bundle Tiers
          </h3>
          <div className="mt-2 divide-y divide-slate-900/10 rounded-xl border border-slate-900/10 bg-white dark:divide-white/10 dark:border-white/10 dark:bg-[#190801]">
            {MAPLE_SHARDS_BUNDLES.map((bundle) => (
              <div
                key={bundle.id}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
              >
                <div>
                  <span className="font-bold text-slate-950 dark:text-white">{bundle.name}</span>
                  <span className="ml-2 text-slate-500 dark:text-[#C99B83]">
                    {bundle.bonusShards > 0
                      ? `${bundle.baseShards.toLocaleString()} + ${bundle.bonusShards.toLocaleString()} bonus`
                      : `${bundle.baseShards.toLocaleString()} base`}
                  </span>
                </div>
                <span className="font-mono font-bold tabular-nums text-[#E25303] dark:text-[#FFB58A]">
                  {bundle.totalShards.toLocaleString()} Shards
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-900/10 pt-4 text-xs dark:border-white/10">
          <button
            type="button"
            onClick={() => {
              closeShardsModal();
              navigate('support');
            }}
            className="inline-flex items-center gap-1.5 font-semibold text-slate-600 transition-colors hover:text-[#E25303] dark:text-[#E8C5B3] dark:hover:text-white"
          >
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Need help with a Shards bundle? Contact Support</span>
          </button>

          <button
            type="button"
            onClick={closeShardsModal}
            className="rounded-lg border border-slate-900/12 bg-slate-100 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 dark:border-white/15 dark:bg-[#381402] dark:text-[#F4D9CA] dark:hover:bg-[#491B03]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
