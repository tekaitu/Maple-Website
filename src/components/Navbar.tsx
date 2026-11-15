import {useState} from 'react';
import {Menu, X} from 'lucide-react';
import {ExternalLinkType} from '../config/site';
import {ActionLink} from './ActionLink';
import {CirrusLogo} from './CirrusLogo';
import {DiscordIcon} from './Icons';

interface NavbarProps {
  onExternalAction: (type: ExternalLinkType) => void;
}

const NAV_ITEMS = [
  {label: 'Home', href: '#home'},
  {label: '3D Stage', href: '#stage'},
  {label: 'Features', href: '#features'},
  {label: 'Download', href: '#download'},
  {label: 'Changelog', href: '#changelog'},
  {label: 'FAQ', href: '#faq'},
];

export function Navbar({onExternalAction}: NavbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleNavClick = () => {
    setMobileMenuOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#111214]/95">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Brand lockup */}
        <a
          href="#home"
          className="flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#246BFD]"
        >
          <CirrusLogo size="sm" />
          <span className="font-display text-base font-bold tracking-tight text-white">
            Cirrus Client
          </span>
        </a>

        {/* Zone 2: Primary navigation links */}
        <nav
          aria-label="Primary Navigation"
          className="hidden items-center gap-7 md:flex"
        >
          {NAV_ITEMS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="whitespace-nowrap shrink-0 text-sm font-medium text-[#A0A5B0] transition-colors duration-150 hover:text-white focus-visible:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#246BFD]"
            >
              {item.label}
            </a>
          ))}
        </nav>

        {/* Zone 3: Single primary action + mobile menu button */}
        <div className="flex shrink-0 items-center gap-3">
          <ActionLink
            linkType="discord"
            onMissingLink={onExternalAction}
            className="hidden whitespace-nowrap shrink-0 items-center gap-2 rounded-md border border-[#3B7DFF] bg-[#246BFD] px-4 py-2 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] transition-all duration-150 hover:bg-[#1455FF] active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B9DEFF] md:inline-flex"
          >
            <DiscordIcon className="h-4 w-4 shrink-0" />
            <span>Discord</span>
          </ActionLink>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-white/10 bg-[#191B20] text-white transition-colors duration-150 hover:border-white/20 md:hidden"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileMenuOpen && (
        <div className="border-t border-white/[0.08] bg-[#191B20] px-4 py-4 md:hidden">
          <nav aria-label="Mobile Navigation" className="flex flex-col gap-1">
            {NAV_ITEMS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={handleNavClick}
                className="rounded-md px-3 py-2.5 text-sm font-medium text-[#A0A5B0] transition-colors duration-150 hover:bg-[#202329] hover:text-white"
              >
                {item.label}
              </a>
            ))}
            <ActionLink
              linkType="discord"
              onMissingLink={(type) => {
                setMobileMenuOpen(false);
                onExternalAction(type);
              }}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-md border border-[#3B7DFF] bg-[#246BFD] px-4 py-2.5 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] transition-all duration-150 hover:bg-[#1455FF] active:translate-y-px"
            >
              <DiscordIcon className="h-4 w-4 shrink-0" />
              <span>Join Discord</span>
            </ActionLink>
          </nav>
        </div>
      )}
    </header>
  );
}
