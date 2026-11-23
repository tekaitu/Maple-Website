import {ExternalLinkType, siteConfig} from '../config/site';
import {ActionLink} from './ActionLink';
import {MapleLogo} from './CirrusLogo';

interface FooterProps {
  onExternalAction: (type: ExternalLinkType) => void;
}

export function Footer({onExternalAction}: FooterProps) {
  return (
    <footer className="border-t border-[#E25303]/[0.12] bg-white/45 py-12 backdrop-blur-xs dark:border-white/[0.12] dark:bg-[#220B01]/80">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start justify-between gap-8 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <MapleLogo size="sm" />
            <div>
              <span className="block font-display text-sm font-bold text-slate-950 dark:text-white">
                {siteConfig.brand.name}
              </span>
              <span className="block text-xs text-slate-600 dark:text-[#F4D9CA]">
                Built for performance and cleaner Minecraft customization.
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-xs font-semibold text-slate-600 dark:text-[#F4D9CA]">
            <a href="#mods" className="transition-colors hover:text-[#E25303] dark:hover:text-white">
              Mods
            </a>
            <a
              href="#performance"
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Performance
            </a>
            <a
              href="#reviews"
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Reviews
            </a>
            <a
              href="#launcher"
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Launcher
            </a>
            <a
              href="#download"
              className="transition-colors hover:text-[#E25303] dark:hover:text-white"
            >
              Download
            </a>
            <a href="#faq" className="transition-colors hover:text-[#E25303] dark:hover:text-white">
              FAQ
            </a>
            <a href="#team" className="transition-colors hover:text-[#E25303] dark:hover:text-white">
              Team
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

        <div className="mt-8 border-t border-slate-900/[0.07] pt-6 text-xs text-slate-500 dark:border-white/[0.1] dark:text-[#F4D9CA]/80">
          Not an official Minecraft product. Not approved by or associated with Mojang or
          Microsoft.
        </div>
      </div>
    </footer>
  );
}
