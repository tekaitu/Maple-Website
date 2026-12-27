import {ArrowLeftRight, ArrowRight, Tag} from 'lucide-react';
import {usePlatform} from '../../context/PlatformContext';
import type {DashboardTab} from '../../lib/router';
import {MapleShardIcon} from '../MapleShardIcon';
import {TransactionsTab} from './TransactionsTab';

export function ShardsTab({onNavigateDashboardTab}: {onNavigateDashboardTab: (tab: DashboardTab) => void}) {
  const {account, navigate} = usePlatform();

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        <div className="maple-dash-surface maple-widget-snow-cap flex flex-col justify-between rounded-2xl border border-amber-500/30 bg-gradient-to-br from-[#FFF6E5] to-[#FFE7BA] p-6 ring-1 ring-amber-500/15 md:col-span-5 dark:border-amber-400/25 dark:from-[#261E0D] dark:to-[#17130A]">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs font-bold tracking-wider text-amber-800 uppercase dark:text-amber-300">
              Maple Shards Balance
            </span>
            <MapleShardIcon className="h-6 w-6" />
          </div>
          <p className="mt-3 font-display text-5xl font-extrabold tabular-nums text-slate-950 dark:text-white">
            {(account?.shardsBalance ?? 0).toLocaleString()}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => navigate('shards')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-amber-400"
            >
              <span>Get Maple Shards</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:col-span-7">
          <button
            type="button"
            onClick={() => onNavigateDashboardTab('trade')}
            className="maple-dash-surface maple-widget-snow-cap flex flex-col justify-between rounded-2xl border border-white/80 bg-white/[0.97] p-5 text-left ring-1 ring-slate-900/[0.08] transition-colors hover:border-[#E25303]/40 dark:border-white/[0.11] dark:bg-[#141418] dark:ring-white/[0.04]"
          >
            <ArrowLeftRight className="h-6 w-6 text-[#E25303] dark:text-[#FF9E61]" aria-hidden="true" />
            <div>
              <p className="mt-4 font-display text-lg font-bold text-slate-950 dark:text-white">
                Trade with Friends
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
                Swap owned cosmetics and Maple Shards directly with verified players.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateDashboardTab('listings')}
            className="maple-dash-surface maple-widget-snow-cap flex flex-col justify-between rounded-2xl border border-white/80 bg-white/[0.97] p-5 text-left ring-1 ring-slate-900/[0.08] transition-colors hover:border-[#E25303]/40 dark:border-white/[0.11] dark:bg-[#141418] dark:ring-white/[0.04]"
          >
            <Tag className="h-6 w-6 text-[#E25303] dark:text-[#FF9E61]" aria-hidden="true" />
            <div>
              <p className="mt-4 font-display text-lg font-bold text-slate-950 dark:text-white">
                My Listings
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
                Manage cosmetics you have listed for sale for Maple Shards.
              </p>
            </div>
          </button>
        </div>
      </div>

      <TransactionsTab />
    </div>
  );
}
