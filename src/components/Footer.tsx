import {MouseEvent as ReactMouseEvent} from 'react';
import {ExternalLinkType, siteConfig} from '../config/site';
import {useAccessibility} from '../context/AccessibilityContext';
import {useHomepageConfig} from '../context/HomepageConfigContext';
import {usePlatform} from '../context/PlatformContext';
import {
  getPanelAbsoluteUrl,
  getStoreAbsoluteUrl,
  getSupportAbsoluteUrl,
} from '../lib/surface';
import {teamMoodHoverProps} from '../lib/teamMoodBus';
import {AccessibilityPersonIcon} from './AccessibilityWidget';
import {ActionLink} from './ActionLink';
import {MapleLogo} from './CirrusLogo';

interface FooterProps {
  onExternalAction: (type: ExternalLinkType) => void;
}

export function Footer({onExternalAction}: FooterProps) {
  const {account, navigate} = usePlatform();
  const {config} = useHomepageConfig();
  const {canUseAccessibility, activeCount, isPanelOpen, togglePanel, triggerRef} =
    useAccessibility();
  const isStaff =
    account !== null &&
    (account.role === 'admin' || account.role === 'staff' || account.role === 'moderator');

  const handleAnchor = (event: ReactMouseEvent<HTMLAnchorElement>, hash: string) => {
    event.preventDefault();
    navigate('home', 'overview', hash);
  };

  return (
    <footer className="border-t border-[#E25303]/12 bg-white/75 py-12 backdrop-blur-xs dark:border-[#302A27] dark:bg-[#141416]/90">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start justify-between gap-8 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <MapleLogo size="sm" />
            <div>
              <span className="block font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                {siteConfig.brand.name}
              </span>
              <span className="block text-xs text-slate-600 dark:text-[#A5A09B]">
                Open-source performance client &amp; Maple Account platform.
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs font-semibold text-slate-600 dark:text-[#A5A09B]">
            {config.visibility.showCoreFeatures && (
              <a
                href="/#features"
                onClick={(e) => handleAnchor(e, '#features')}
                className="transition-colors hover:text-[#E25303] dark:hover:text-[#F5F3F1]"
              >
                Features
              </a>
            )}
            {config.visibility.showDownload && (
              <a
                href="/#download"
                onClick={(e) => handleAnchor(e, '#download')}
                className="transition-colors hover:text-[#E25303] dark:hover:text-[#F5F3F1]"
              >
                Download
              </a>
            )}
            <a
              href={getStoreAbsoluteUrl('/shards')}
              className="transition-colors hover:text-[#E25303] dark:hover:text-[#F5F3F1]"
            >
              Shards
            </a>
            <a
              href={getStoreAbsoluteUrl('/')}
              {...teamMoodHoverProps('footer-store', 'money')}
              className="transition-colors hover:text-[#E25303] dark:hover:text-[#F5F3F1]"
            >
              Store
            </a>
            <a
              href={getSupportAbsoluteUrl('/')}
              className="transition-colors hover:text-[#E25303] dark:hover:text-[#F5F3F1]"
            >
              Support
            </a>
            <a
              href="/team"
              onClick={(e) => {
                e.preventDefault();
                navigate('team');
              }}
              className="transition-colors hover:text-[#E25303] dark:hover:text-[#F5F3F1]"
            >
              Team
            </a>
            <a
              href="/account"
              onClick={(e) => {
                e.preventDefault();
                navigate('account');
              }}
              className="transition-colors hover:text-[#E25303] dark:hover:text-[#F5F3F1]"
            >
              Account
            </a>
            {isStaff && (
              <a
                href={getPanelAbsoluteUrl('/')}
                className="transition-colors hover:text-[#E25303] dark:hover:text-[#F5F3F1]"
              >
                Panel
              </a>
            )}
            <ActionLink
              linkType="discord"
              onMissingLink={onExternalAction}
              {...teamMoodHoverProps('footer-discord', 'excited')}
              className="transition-colors hover:text-[#E25303] dark:hover:text-[#F5F3F1]"
            >
              Discord
            </ActionLink>
          </div>
        </div>

        <div className="mt-8 flex flex-col justify-between gap-3 border-t border-slate-900/[0.06] pt-6 text-xs text-slate-500 sm:flex-row sm:items-center dark:border-[#302A27] dark:text-[#A5A09B]">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
            <span>
              Not an official Minecraft product. Not approved by or associated with Mojang or
              Microsoft.
            </span>
            <span>
              Maple Shards are an internal platform virtual currency, not a cryptocurrency.
            </span>
          </div>

          {canUseAccessibility && (
            <button
              ref={triggerRef}
              type="button"
              onClick={togglePanel}
              aria-label={`Accessibility settings${activeCount > 0 ? ` (${activeCount} active)` : ''}`}
              aria-expanded={isPanelOpen}
              aria-controls="maple-accessibility-panel"
              aria-haspopup="dialog"
              className="inline-flex w-fit shrink-0 items-center gap-1 rounded-md border border-slate-900/12 bg-slate-100/80 px-2 py-0.5 text-[11px] font-medium text-slate-600 transition-colors hover:border-[#E25303]/40 hover:text-[#E25303] dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#A5A09B] dark:hover:border-[#E47735]/50 dark:hover:text-[#F5F3F1]"
            >
              <AccessibilityPersonIcon className="h-3 w-3 shrink-0" />
              <span>Accessibility</span>
            </button>
          )}
        </div>
      </div>
    </footer>
  );
}
