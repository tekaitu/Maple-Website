import {ExternalLinkType} from '../config/site';
import {ActionLink} from './ActionLink';
import {CirrusLogo} from './CirrusLogo';

interface FooterProps {
  onExternalAction: (type: ExternalLinkType) => void;
}

export function Footer({onExternalAction}: FooterProps) {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="border-t border-white/[0.08] bg-[#111214] py-12">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-8 md:flex-row md:items-center">
          <div>
            <a
              href="#home"
              className="inline-flex items-center gap-2.5 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#246BFD]"
            >
              <CirrusLogo size="sm" />
              <span className="font-display text-base font-bold tracking-tight text-white">
                Cirrus Client
              </span>
            </a>
            <p className="mt-2 max-w-sm text-sm text-[#A0A5B0]">
              A Better Way to Experience Minecraft.
            </p>
          </div>

          <nav aria-label="Footer Navigation" className="flex flex-wrap items-center gap-6 text-sm">
            <a
              href="#download"
              className="font-medium text-[#A0A5B0] transition-colors duration-150 hover:text-white"
            >
              Download
            </a>
            <a
              href="#changelog"
              className="font-medium text-[#A0A5B0] transition-colors duration-150 hover:text-white"
            >
              Changelog
            </a>
            <ActionLink
              linkType="githubRepo"
              onMissingLink={onExternalAction}
              className="font-medium text-[#A0A5B0] transition-colors duration-150 hover:text-white"
            >
              GitHub Repository
            </ActionLink>
            <ActionLink
              linkType="discord"
              onMissingLink={onExternalAction}
              className="font-medium text-[#A0A5B0] transition-colors duration-150 hover:text-white"
            >
              Discord
            </ActionLink>
          </nav>
        </div>

        <div className="mt-8 flex flex-col justify-between gap-4 border-t border-white/[0.06] pt-6 text-xs text-[#A0A5B0] sm:flex-row sm:items-center">
          <p>&copy; {currentYear} Cirrus Client. All rights reserved.</p>
          <p>
            Not an official Minecraft product. Not approved by or associated with Mojang or
            Microsoft.
          </p>
        </div>
      </div>
    </footer>
  );
}
