import {getMainSiteAbsoluteUrl, getSupportAbsoluteUrl} from '../../lib/surface';
import {MapleLogo} from '../CirrusLogo';

interface StoreFooterProps {
  onSelectShards?: () => void;
}

export function StoreFooter({onSelectShards}: StoreFooterProps = {}) {
  return (
    <footer className="relative z-10 mt-12 border-t border-slate-900/[0.08] bg-[#FFF8F4]/75 pt-12 pb-8 backdrop-blur-xl dark:border-white/[0.09] dark:bg-[#0D0D10]/82">
      <div className="w-full px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <MapleLogo size="sm" />
          <div>
            <span className="block font-display text-sm font-bold text-slate-950 dark:text-white">
              Maple Store
            </span>
            <span className="block text-xs text-slate-500 dark:text-[#9A948E]">
              Official cosmetics for Maple Client.
            </span>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-start justify-between gap-4 border-t border-slate-900/[0.06] pt-6 sm:flex-row sm:items-center dark:border-white/10">
          <p className="text-xs text-slate-500 dark:text-[#8C8680]">
            Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.
          </p>

          <nav
            aria-label="Store footer links"
            className="flex flex-wrap items-center gap-5 text-xs font-semibold text-slate-600 dark:text-[#A5A09B]"
          >
            <a
              href="/shards"
              onClick={(e) => {
                if (!onSelectShards) return;
                e.preventDefault();
                onSelectShards();
              }}
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Shards
            </a>
            <a
              href={getMainSiteAbsoluteUrl('/')}
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Maple Client
            </a>
            <a
              href={getMainSiteAbsoluteUrl('/account')}
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Account
            </a>
            <a
              href={getSupportAbsoluteUrl('/')}
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Support
            </a>
          </nav>
        </div>
      </div>
    </footer>
  );
}
