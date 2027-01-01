import {
  getMainSiteAbsoluteUrl,
  getStoreAbsoluteUrl,
  getSupportAbsoluteUrl,
} from '../../lib/surface';
import {MapleLogo} from '../CirrusLogo';

export function PanelFooter() {
  return (
    <footer className="border-t border-slate-900/[0.08] bg-white py-7 dark:border-white/[0.08] dark:bg-[#111114]">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <MapleLogo size="sm" />
            <div>
              <span className="block font-display text-sm font-bold text-slate-950 dark:text-white">
                Maple Panel
              </span>
              <span className="block text-xs text-slate-500 dark:text-[#9A948E]">
                Internal staff operations console.
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs font-semibold text-slate-600 dark:text-[#A5A09B]">
            <a
              href={getMainSiteAbsoluteUrl('/')}
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Maple Client
            </a>
            <a
              href={getStoreAbsoluteUrl('/')}
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Store
            </a>
            <a
              href={getSupportAbsoluteUrl('/')}
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Support
            </a>
            <a
              href={getMainSiteAbsoluteUrl('/account')}
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Account
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
