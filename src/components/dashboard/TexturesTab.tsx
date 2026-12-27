import {ArrowRight, Palette} from 'lucide-react';
import {usePlatform} from '../../context/PlatformContext';
import {DashboardSkinHero} from './DashboardSkinHero';

export function TexturesTab() {
  const {account, navigate} = usePlatform();
  const linkedMc = account?.linkedMinecraft;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      <div className="maple-dash-surface maple-widget-snow-cap flex min-h-[420px] flex-col items-center justify-center rounded-2xl border border-white/80 bg-gradient-to-b from-[#FFE9D8] via-[#FFD4B5] to-[#FABF96] p-6 ring-1 ring-slate-900/[0.08] lg:col-span-5 dark:border-white/[0.11] dark:bg-gradient-to-b dark:from-[#1B1D26] dark:via-[#14161D] dark:to-[#0E1015] dark:ring-white/[0.04]">
        {linkedMc?.currentUsername ? (
          <div className="h-[360px] w-full max-w-[300px]">
            <DashboardSkinHero
              minecraftUsername={linkedMc.currentUsername}
              minecraftUuid={linkedMc.minecraftUuid}
              displayName={linkedMc.currentUsername}
              equippedCape={null}
            />
          </div>
        ) : (
          <Palette className="h-12 w-12 text-[#E25303]/70 dark:text-[#FF9E61]" aria-hidden="true" />
        )}
      </div>

      <div className="maple-dash-surface maple-widget-snow-cap flex flex-col justify-between gap-5 rounded-2xl border border-white/80 bg-white/[0.97] p-6 ring-1 ring-slate-900/[0.08] lg:col-span-7 dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]">
        <div>
          <h2 className="font-mono text-sm font-bold tracking-wider text-slate-900 uppercase dark:text-[#F5F5F7]">
            Textures &amp; Skins
          </h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
            Your active Minecraft Java skin texture synced automatically from Mojang.
          </p>

          <div className="mt-5 rounded-xl border border-slate-900/[0.08] bg-slate-50 p-4 dark:border-white/[0.08] dark:bg-[#1B1D24]">
            <p className="font-mono text-[10.5px] font-bold tracking-wider text-slate-500 uppercase dark:text-zinc-400">
              Active Skin
            </p>
            <p className="mt-1 text-base font-bold text-slate-950 dark:text-white">
              {linkedMc?.currentUsername ?? 'No Minecraft account linked'}
            </p>
            <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
              Maple Client refreshes your skin texture automatically whenever you switch skins in the official Minecraft launcher or Minecraft.net.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => navigate('account', 'minecraft')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602]"
          >
            <span>Manage Minecraft Account</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
