import {MouseEvent as ReactMouseEvent} from 'react';
import {ExternalLinkType, siteConfig} from '../config/site';
import {usePlatform} from '../context/PlatformContext';
import {ActionLink} from './ActionLink';
import {MapleLogo} from './CirrusLogo';

interface FooterProps {
  onExternalAction: (type: ExternalLinkType) => void;
}

export function Footer({onExternalAction}: FooterProps) {
  const {navigate, openShardsModal} = usePlatform();

  const handleAnchor = (event: ReactMouseEvent<HTMLAnchorElement>, hash: string) => {
    event.preventDefault();
    navigate('home', 'overview', hash);
  };

  return (
    <footer className="border-t border-[#E25303]/12 bg-white/75 py-12 backdrop-blur-xs dark:border-white/[0.08] dark:bg-[#190801]/80">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start justify-between gap-8 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <MapleLogo size="sm" />
            <div>
              <span className="block font-display text-sm font-bold text-slate-950 dark:text-white">
                {siteConfig.brand.name}
              </span>
              <span className="block text-xs text-slate-600 dark:text-[#E8C5B3]">
                Open-source performance client &amp; Maple Account platform.
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs font-semibold text-slate-600 dark:text-[#E8C5B3]">
            <a
              href="/#features"
              onClick={(e) => handleAnchor(e, '#features')}
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Features
            </a>
            <a
              href="/#download"
              onClick={(e) => handleAnchor(e, '#download')}
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Download
            </a>
            <button
              type="button"
              onClick={openShardsModal}
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Maple Shards
            </button>
            <a
              href="/store"
              onClick={(e) => {
                e.preventDefault();
                navigate('store');
              }}
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Store
            </a>
            <a
              href="/support"
              onClick={(e) => {
                e.preventDefault();
                navigate('support');
              }}
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Support
            </a>
            <a
              href="/account"
              onClick={(e) => {
                e.preventDefault();
                navigate('account');
              }}
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Account
            </a>
            <a
              href="/staff"
              onClick={(e) => {
                e.preventDefault();
                navigate('staff');
              }}
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Staff
            </a>
            <ActionLink
              linkType="discord"
              onMissingLink={onExternalAction}
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Discord
            </ActionLink>
          </div>
        </div>

        <div className="mt-8 flex flex-col justify-between gap-2 border-t border-slate-900/[0.06] pt-6 text-xs text-slate-500 sm:flex-row dark:border-white/[0.08] dark:text-[#C99B83]">
          <span>
            Not an official Minecraft product. Not approved by or associated with Mojang or
            Microsoft.
          </span>
          <span>
            Maple Shards is an internal platform virtual currency, not a cryptocurrency.
          </span>
        </div>
      </div>
    </footer>
  );
}
