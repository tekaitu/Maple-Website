import {usePlatform} from '../../context/PlatformContext';
import {buildSupportPath} from '../../lib/router';
import {
  getMainSiteAbsoluteUrl,
  getPanelAbsoluteUrl,
  getStoreAbsoluteUrl,
} from '../../lib/surface';
import {MapleLogo} from '../CirrusLogo';

export function SupportFooter() {
  const {account, navigateSupport} = usePlatform();
  const isStaff =
    account !== null &&
    (account.role === 'admin' || account.role === 'staff' || account.role === 'moderator');

  return (
    <footer className="border-t border-slate-900/10 bg-white/75 py-10 dark:border-white/10 dark:bg-[#111114]/90">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <MapleLogo size="sm" />
            <div>
              <span className="block font-display text-sm font-bold text-slate-950 dark:text-white">
                Maple Support
              </span>
              <span className="block text-xs text-slate-500 dark:text-[#9A948E]">
                Help Center, guides, and player support tickets.
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs font-semibold text-slate-600 dark:text-[#A5A09B]">
            <a
              href={buildSupportPath('requests/new', true)}
              onClick={(e) => {
                e.preventDefault();
                navigateSupport('requests/new');
              }}
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Submit Request
            </a>
            <a
              href={buildSupportPath('requests', true)}
              onClick={(e) => {
                e.preventDefault();
                navigateSupport('requests');
              }}
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              My Requests
            </a>
            <a
              href={getStoreAbsoluteUrl('/')}
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Store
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
            {isStaff && (
              <a
                href={getPanelAbsoluteUrl('/')}
                className="transition-colors hover:text-[#E25303] dark:hover:text-white"
              >
                Staff Panel
              </a>
            )}
          </div>
        </div>

        <p className="mt-6 border-t border-slate-900/[0.06] pt-5 text-xs text-slate-500 dark:border-white/10 dark:text-[#8C8680]">
          Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.
        </p>
      </div>
    </footer>
  );
}
