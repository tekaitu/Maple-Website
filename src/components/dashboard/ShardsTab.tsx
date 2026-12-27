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
        <div className="maple-dash-surface maple-widget-snow-cap flex flex-col justify-between rounded-2xl border border-[#E25303]/25 bg-white/[0.97] p-6 ring-1 ring-slate-900/[0.04] md:col-span-5 dark:border-[#C65A24]/30 dark:bg-[#19191D]/[0.96] dark:ring-white/[0.03]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-[#A5A09B]">
              Maple Shards Balance
            </span>
            <MapleShardIcon className="h-6 w-6" />
          </div>
          <p className="mt-3 font-display text-5xl font-extrabold tabular-nums text-slate-950 dark:text-[#F5F3F1]">
            {(account?.shardsBalance ?? 0).toLocaleString()}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => navigate('shards')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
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
            className="maple-dash-surface maple-widget-snow-cap flex flex-col justify-between rounded-2xl border border-slate-900/[0.08] bg-white/[0.97] p-5 text-left ring-1 ring-slate-900/[0.04] transition-colors hover:border-[#E25303]/45 dark:border-white/[0.1] dark:bg-[#19191D]/[0.96] dark:ring-white/[0.03] dark:hover:border-[#E47735]/45"
          >
            <ArrowLeftRight className="h-6 w-6 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
            <div>
              <p className="mt-4 font-display text-lg font-bold text-slate-950 dark:text-[#F5F3F1]">
                Trade with Friends
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-[#A5A09B]">
                Swap owned cosmetics and Maple Shards directly with verified players.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateDashboardTab('listings')}
            className="maple-dash-surface maple-widget-snow-cap flex flex-col justify-between rounded-2xl border border-slate-900/[0.08] bg-white/[0.97] p-5 text-left ring-1 ring-slate-900/[0.04] transition-colors hover:border-[#E25303]/45 dark:border-white/[0.1] dark:bg-[#19191D]/[0.96] dark:ring-white/[0.03] dark:hover:border-[#E47735]/45"
          >
            <Tag className="h-6 w-6 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
            <div>
              <p className="mt-4 font-display text-lg font-bold text-slate-950 dark:text-[#F5F3F1]">
                My Listings
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-[#A5A09B]">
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
