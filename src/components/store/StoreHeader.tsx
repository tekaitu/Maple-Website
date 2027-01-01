import {ChevronDown, Menu, X} from 'lucide-react';
import {type MouseEvent as ReactMouseEvent, useEffect, useRef, useState} from 'react';
import type {StoreCategorySlug} from '../../../shared/storeSurface';
import {siteConfig} from '../../config/site';
import {usePlatform} from '../../context/PlatformContext';
import {getMainSiteAbsoluteUrl, getSupportAbsoluteUrl} from '../../lib/surface';
import {MapleLogo} from '../CirrusLogo';
import {HeaderAccountControls} from '../HeaderAccountControls';
import {HomeMenuPopover, HomeSubNavList} from '../HomeMenuPopover';
import {SupportMenuPopover, SupportSubNavList} from '../SupportMenuPopover';

export interface StoreHeaderNavItem {
  id: StoreCategorySlug;
  label: string;
}

interface StoreHeaderProps {
  activePage?: 'store' | 'shards' | 'maple_plus';
  activeCategory: StoreCategorySlug;
  onSelectCategory: (category: StoreCategorySlug) => void;
  onSelectShards?: () => void;
  navItems: StoreHeaderNavItem[];
  isDark: boolean;
  onToggleTheme: () => void;
}

const HOVER_CLOSE_DELAY_MS = 140;

export function StoreHeader({
  activePage = 'store',
  onSelectCategory,
  isDark,
  onToggleTheme,
}: StoreHeaderProps) {
  const {navigateStore} = usePlatform();
  const [openMenu, setOpenMenu] = useState<'home' | 'support' | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileExpanded, setMobileExpanded] = useState<'home' | 'support' | null>(null);
  const [accountCloseSignal, setAccountCloseSignal] = useState(0);

  const homeAnchorRef = useRef<HTMLDivElement | null>(null);
  const supportAnchorRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleClose = () => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpenMenu(null);
      closeTimerRef.current = null;
    }, HOVER_CLOSE_DELAY_MS);
  };

  const openHoverMenu = (menu: 'home' | 'support') => {
    clearCloseTimer();
    setAccountCloseSignal((prev) => prev + 1);
    setOpenMenu(menu);
  };

  useEffect(() => {
    return () => clearCloseTimer();
  }, []);

  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('[data-maple-popover="true"]')) return;
      if (
        homeAnchorRef.current?.contains(target) ||
        supportAnchorRef.current?.contains(target)
      ) {
        return;
      }
      setOpenMenu(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu]);

  const handleStoreLogoClick = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    setOpenMenu(null);
    setMobileOpen(false);
    onSelectCategory('all');
    navigateStore('all');
  };

  const isStoreLinkActive = activePage === 'store' || activePage === 'shards' || activePage === 'maple_plus';

  const navLinkClass = (active: boolean) =>
    `inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[13px] transition-colors ${
      active
        ? 'bg-[#E25303]/12 font-semibold text-[#C74602] dark:bg-white/[0.09] dark:text-[#F09A5A]'
        : 'font-medium text-slate-700 hover:bg-slate-900/[0.05] hover:text-slate-950 dark:text-[#CFC9C2] dark:hover:bg-white/[0.07] dark:hover:text-white'
    }`;

  return (
    <header className="sticky top-0 z-50 border-b border-slate-900/[0.08] bg-[#FFF8F4]/88 backdrop-blur-xl transition-colors dark:border-white/[0.09] dark:bg-[#0D0D10]/88">
      <div className="flex h-16 w-full items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Left: Store brand mark + Store-ordered top navigation (distinct from main site centered bar) */}
        <div className="flex min-w-0 items-center gap-3 lg:gap-5">
          <a
            href="/"
            onClick={handleStoreLogoClick}
            aria-label={`${siteConfig.brand.shortName} Store`}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-slate-950 transition-opacity hover:opacity-85 dark:text-white"
          >
            <MapleLogo size="md" />
            <span className="font-display text-sm font-extrabold tracking-[0.05em] uppercase sm:text-[15px]">
              {siteConfig.brand.shortName}
              <span className="ml-1.5 font-sans text-xs font-semibold tracking-normal text-[#E25303] normal-case dark:text-[#F09A5A]">
                Store
              </span>
            </span>
          </a>

          <span
            className="hidden h-5 w-px shrink-0 bg-slate-900/12 lg:inline-block dark:bg-white/14"
            aria-hidden="true"
          />

          <nav
            aria-label="Site navigation"
            className="hidden items-center gap-1 lg:flex"
          >
            <a
              href="/"
              onClick={handleStoreLogoClick}
              aria-current={isStoreLinkActive ? 'page' : undefined}
              className={navLinkClass(isStoreLinkActive)}
            >
              <span>Store</span>
            </a>

            <div
              ref={homeAnchorRef}
              className="relative shrink-0"
              onMouseEnter={() => openHoverMenu('home')}
              onMouseLeave={scheduleClose}
            >
              <button
                type="button"
                aria-expanded={openMenu === 'home'}
                aria-haspopup="menu"
                onClick={() => {
                  clearCloseTimer();
                  setAccountCloseSignal((prev) => prev + 1);
                  setOpenMenu((prev) => (prev === 'home' ? null : 'home'));
                }}
                className={navLinkClass(openMenu === 'home')}
              >
                <span>Home</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 opacity-70 transition-transform duration-150 ${
                    openMenu === 'home' ? 'rotate-180 opacity-100' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {openMenu === 'home' && (
                <HomeMenuPopover
                  anchorRef={homeAnchorRef}
                  onClose={() => setOpenMenu(null)}
                  onMouseEnter={clearCloseTimer}
                  onMouseLeave={scheduleClose}
                />
              )}
            </div>

            <a
              href={getMainSiteAbsoluteUrl('/team')}
              className={navLinkClass(false)}
            >
              <span>Team</span>
            </a>

            <div
              ref={supportAnchorRef}
              className="relative shrink-0"
              onMouseEnter={() => openHoverMenu('support')}
              onMouseLeave={scheduleClose}
            >
              <button
                type="button"
                aria-expanded={openMenu === 'support'}
                aria-haspopup="menu"
                onClick={() => {
                  clearCloseTimer();
                  setAccountCloseSignal((prev) => prev + 1);
                  setOpenMenu((prev) => (prev === 'support' ? null : 'support'));
                }}
                className={navLinkClass(openMenu === 'support')}
              >
                <span>Support</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 opacity-70 transition-transform duration-150 ${
                    openMenu === 'support' ? 'rotate-180 opacity-100' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {openMenu === 'support' && (
                <SupportMenuPopover
                  anchorRef={supportAnchorRef}
                  onClose={() => setOpenMenu(null)}
                  onMouseEnter={clearCloseTimer}
                  onMouseLeave={scheduleClose}
                />
              )}
            </div>

            <a
              href={getSupportAbsoluteUrl('/requests/new')}
              className={navLinkClass(false)}
            >
              <span>Feedback</span>
            </a>
          </nav>
        </div>

        {/* Right: Account controls + compact mobile nav toggle */}
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <HeaderAccountControls
            surface="store"
            isDark={isDark}
            onToggleTheme={onToggleTheme}
            onOpenPopover={() => setOpenMenu(null)}
            closeSignal={accountCloseSignal}
          />

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-700 transition-colors hover:bg-slate-900/[0.06] hover:text-slate-950 lg:hidden dark:text-[#CFC9C2] dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            {mobileOpen ? (
              <X className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="border-t border-slate-900/[0.08] bg-[#FFF8F4]/98 px-4 py-3 lg:hidden dark:border-white/[0.09] dark:bg-[#0D0D10]/98"
        >
          <div className="flex flex-col gap-1">
            <a
              href="/"
              onClick={handleStoreLogoClick}
              className={`rounded-xl px-3 py-2 text-sm ${
                isStoreLinkActive
                  ? 'bg-[#E25303]/12 font-semibold text-[#C74602] dark:bg-white/[0.09] dark:text-[#F09A5A]'
                  : 'font-medium text-slate-800 hover:bg-slate-900/[0.05] dark:text-[#E7E2DC] dark:hover:bg-white/[0.07]'
              }`}
            >
              Store
            </a>

            <div>
              <button
                type="button"
                aria-expanded={mobileExpanded === 'home'}
                onClick={() =>
                  setMobileExpanded((prev) => (prev === 'home' ? null : 'home'))
                }
                className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm font-medium text-slate-800 hover:bg-slate-900/[0.05] dark:text-[#E7E2DC] dark:hover:bg-white/[0.07]"
              >
                <span>Home</span>
                <ChevronDown
                  className={`h-4 w-4 opacity-70 transition-transform ${
                    mobileExpanded === 'home' ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
              {mobileExpanded === 'home' && (
                <HomeSubNavList compact onSelect={() => setMobileOpen(false)} />
              )}
            </div>

            <a
              href={getMainSiteAbsoluteUrl('/team')}
              className="rounded-xl px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-900/[0.05] dark:text-[#E7E2DC] dark:hover:bg-white/[0.07]"
            >
              Team
            </a>

            <div>
              <button
                type="button"
                aria-expanded={mobileExpanded === 'support'}
                onClick={() =>
                  setMobileExpanded((prev) => (prev === 'support' ? null : 'support'))
                }
                className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm font-medium text-slate-800 hover:bg-slate-900/[0.05] dark:text-[#E7E2DC] dark:hover:bg-white/[0.07]"
              >
                <span>Support</span>
                <ChevronDown
                  className={`h-4 w-4 opacity-70 transition-transform ${
                    mobileExpanded === 'support' ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
              {mobileExpanded === 'support' && (
                <SupportSubNavList compact onSelect={() => setMobileOpen(false)} />
              )}
            </div>

            <a
              href={getSupportAbsoluteUrl('/requests/new')}
              className="rounded-xl px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-900/[0.05] dark:text-[#E7E2DC] dark:hover:bg-white/[0.07]"
            >
              Feedback
            </a>
          </div>
        </nav>
      )}
    </header>
  );
}
