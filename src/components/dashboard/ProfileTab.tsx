import {ArrowRight, Link2, Shield, User} from 'lucide-react';
import {usePlatform} from '../../context/PlatformContext';
import type {DashboardTab} from '../../lib/router';
import {AccountAvatar} from '../AccountAvatar';
import {MaplePlusBadge} from '../MaplePlusBadge';

interface ProfileTabProps {
  onNavigateDashboardTab: (tab: DashboardTab) => void;
}

export function ProfileTab({onNavigateDashboardTab}: ProfileTabProps) {
  const {account, navigate} = usePlatform();
  if (!account) return null;

  const linkedMc = account.linkedMinecraft;
  const linkedDiscord = account.linkedDiscord;
  const isMaplePlus = Boolean(account.maplePlus || account.maplePlusActive);

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      <div className="maple-dash-surface maple-widget-snow-cap flex flex-col gap-5 rounded-2xl border border-white/80 bg-white/[0.97] p-6 ring-1 ring-slate-900/[0.08] lg:col-span-7 dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]">
        <div className="flex flex-wrap items-center gap-4">
          <AccountAvatar
            account={account}
            sizeClassName="h-16 w-16"
            roundedClassName="rounded-2xl"
            textSizeClassName="text-2xl"
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate font-display text-2xl font-extrabold text-slate-950 dark:text-white">
                {linkedMc?.currentUsername ?? linkedDiscord?.globalName ?? account.handle}
              </h2>
              {isMaplePlus && <MaplePlusBadge sizeClassName="h-4 w-4" />}
            </div>
            <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-zinc-400">
              @{account.handle}
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('account', 'overview')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602]"
          >
            <User className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Account Settings</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-900/[0.08] bg-slate-50 p-4 dark:border-white/[0.08] dark:bg-[#1B1D24]">
            <p className="font-mono text-[10.5px] font-bold tracking-wider text-slate-500 uppercase dark:text-zinc-400">
              Minecraft Account
            </p>
            <p className="mt-1.5 text-sm font-bold text-slate-900 dark:text-white">
              {linkedMc?.currentUsername ?? 'Not linked'}
            </p>
            <button
              type="button"
              onClick={() => navigate('account', 'minecraft')}
              className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#C74602] hover:underline dark:text-[#FF9E61]"
            >
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{linkedMc ? 'Manage Minecraft' : 'Link Minecraft'}</span>
            </button>
          </div>

          <div className="rounded-xl border border-slate-900/[0.08] bg-slate-50 p-4 dark:border-white/[0.08] dark:bg-[#1B1D24]">
            <p className="font-mono text-[10.5px] font-bold tracking-wider text-slate-500 uppercase dark:text-zinc-400">
              Discord Account
            </p>
            <p className="mt-1.5 text-sm font-bold text-slate-900 dark:text-white">
              {linkedDiscord?.username ?? 'Not linked'}
            </p>
            <button
              type="button"
              onClick={() => navigate('account', 'discord')}
              className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#C74602] hover:underline dark:text-[#FF9E61]"
            >
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{linkedDiscord ? 'Manage Discord' : 'Link Discord'}</span>
            </button>
          </div>
        </div>
      </div>

      <div className="maple-dash-surface maple-widget-snow-cap flex flex-col justify-between gap-4 rounded-2xl border border-white/80 bg-white/[0.97] p-6 ring-1 ring-slate-900/[0.08] lg:col-span-5 dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]">
        <div>
          <h3 className="font-mono text-xs font-bold tracking-wider text-slate-600 uppercase dark:text-zinc-300">
            Quick Actions
          </h3>
          <div className="mt-3 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => onNavigateDashboardTab('social')}
              className="flex items-center justify-between rounded-xl border border-slate-900/[0.08] bg-slate-50 px-4 py-3 text-left text-xs font-bold text-slate-900 transition-colors hover:border-[#E25303]/40 dark:border-white/[0.09] dark:bg-[#1B1D24] dark:text-white"
            >
              <span>Connect Social Services</span>
              <ArrowRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onNavigateDashboardTab('inventory')}
              className="flex items-center justify-between rounded-xl border border-slate-900/[0.08] bg-slate-50 px-4 py-3 text-left text-xs font-bold text-slate-900 transition-colors hover:border-[#E25303]/40 dark:border-white/[0.09] dark:bg-[#1B1D24] dark:text-white"
            >
              <span>Manage Cosmetics &amp; Capes</span>
              <ArrowRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => navigate('account', 'security')}
              className="flex items-center justify-between rounded-xl border border-slate-900/[0.08] bg-slate-50 px-4 py-3 text-left text-xs font-bold text-slate-900 transition-colors hover:border-[#E25303]/40 dark:border-white/[0.09] dark:bg-[#1B1D24] dark:text-white"
            >
              <span className="inline-flex items-center gap-2">
                <Shield className="h-3.5 w-3.5 text-[#E25303] dark:text-[#FF9E61]" aria-hidden="true" />
                <span>Security &amp; Sessions</span>
              </span>
              <ArrowRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
