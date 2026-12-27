import {ArrowLeft, ChevronDown, Layers, Package} from 'lucide-react';
import {
  type MouseEvent as ReactMouseEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {StoreCategorySlug} from '../../../shared/storeSurface';
import {siteConfig} from '../../config/site';
import {usePlatform} from '../../context/PlatformContext';
import {readRecentPage} from '../../lib/recentPage';
import {buildStorePath} from '../../lib/router';
import {getMainSiteAbsoluteUrl} from '../../lib/surface';
import {MapleLogo} from '../CirrusLogo';
import {HeaderAccountControls} from '../HeaderAccountControls';
import {MaplePlusBadge} from '../MaplePlusBadge';
import {MapleShardIcon} from '../MapleShardIcon';
import {CurrencySwitcherPopover} from './CurrencySwitcherPopover';

export interface StoreHeaderNavItem {
  id: StoreCategorySlug;
  label: string;
}

interface StoreHeaderProps {
  activePage?: 'store' | 'shards';
  activeCategory: StoreCategorySlug;
  onSelectCategory: (category: StoreCategorySlug) => void;
  onSelectShards?: () => void;
  navItems: StoreHeaderNavItem[];
  isDark: boolean;
  onToggleTheme: () => void;
}

export function StoreHeader({
  activePage = 'store',
  activeCategory,
  onSelectCategory,
  onSelectShards,
  isDark,
  onToggleTheme,
}: StoreHeaderProps) {
  const {openMaplePlusModal} = usePlatform();

  const recentPage = useMemo(() => readRecentPage('Home'), []);

  const [cosmeticsOpen, setCosmeticsOpen] = useState(false);
  const [accountCloseSignal, setAccountCloseSignal] = useState(0);
  const [currencyCloseSignal, setCurrencyCloseSignal] = useState(0);

  const cosmeticsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-maple-popover="true"]')) return;
      if (cosmeticsRef.current && !cosmeticsRef.current.contains(target)) {
        setCosmeticsOpen(false);
      }
    };

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCosmeticsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  const handleCategorySelect = (
    event: ReactMouseEvent<HTMLAnchorElement | HTMLButtonElement>,
    category: StoreCategorySlug,
  ) => {
    event.preventDefault();
    setCosmeticsOpen(false);
    onSelectCategory(category);
  };

  const handleShardsClick = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (!onSelectShards) return;
    event.preventDefault();
    setCosmeticsOpen(false);
    setAccountCloseSignal((n) => n + 1);
    setCurrencyCloseSignal((n) => n + 1);
    onSelectShards();
  };

  const isStoreActive = activePage === 'store';
  const isShardsActive = activePage === 'shards';

  return (
    <header className="sticky top-0 z-50 border-b border-slate-900/[0.08] bg-[#FFF8F4]/85 backdrop-blur-xl transition-colors dark:border-white/[0.09] dark:bg-[#0D0D10]/82">
      <div className="flex h-16 w-full items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 shrink-0 items-center gap-3">
          <a
            href={recentPage.url}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-medium text-slate-500 transition-colors hover:text-slate-900 sm:text-sm dark:text-[#9A948E] dark:hover:text-[#F5F3F1]"
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Back to {recentPage.label}</span>
            <span className="sm:hidden">Back</span>
          </a>

          <span
            className="hidden h-5 w-px shrink-0 bg-slate-900/12 sm:inline-block dark:bg-white/15"
            aria-hidden="true"
          />

          <a
            href={getMainSiteAbsoluteUrl('/')}
            aria-label={siteConfig.brand.name}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-slate-950 transition-opacity hover:opacity-85 dark:text-white"
          >
            <MapleLogo size="md" />
            <span className="font-display text-sm font-extrabold tracking-[0.05em] uppercase sm:text-base">
              {siteConfig.brand.shortName}
              <span className="hidden md:inline"> Client</span>
            </span>
          </a>
        </div>

        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <nav
            aria-label="Store navigation"
            className="flex items-center gap-1.5 sm:gap-2"
          >
            <div ref={cosmeticsRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  const next = !cosmeticsOpen;
                  setCosmeticsOpen(next);
                  if (next) {
                    setAccountCloseSignal((n) => n + 1);
                    setCurrencyCloseSignal((n) => n + 1);
                  }
                }}
                aria-expanded={cosmeticsOpen}
                aria-haspopup="menu"
                className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors sm:px-3.5 sm:text-sm ${
                  isStoreActive
                    ? 'bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/20 dark:text-[#F09A5A]'
                    : 'text-slate-700 hover:bg-slate-900/[0.06] hover:text-slate-950 dark:text-[#C4BDB6] dark:hover:bg-white/[0.08] dark:hover:text-white'
                }`}
              >
                <span>Cosmetics</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${cosmeticsOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>

              {cosmeticsOpen && (
                <div
                  role="menu"
                  data-maple-popover="true"
                  className="maple-popover-in absolute top-[calc(100%+0.5rem)] right-0 z-[70] w-52 overflow-hidden rounded-2xl border border-white/75 bg-white/58 p-1.5 text-slate-900 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_22px_54px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.92)] sm:left-0 sm:right-auto dark:border-white/[0.16] dark:bg-[#19191D]/62 dark:text-[#F5F3F1] dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)]"
                >
                  <a
                    role="menuitem"
                    href={buildStorePath('all', undefined, true)}
                    onClick={(e) => handleCategorySelect(e, 'all')}
                    className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                      isStoreActive && activeCategory === 'all'
                        ? 'bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/22 dark:text-[#F09A5A]'
                        : 'text-slate-700 hover:bg-slate-900/[0.06] hover:text-slate-950 dark:text-[#DDD7D1] dark:hover:bg-white/[0.08] dark:hover:text-white'
                    }`}
                  >
                    <Layers className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>All Categories</span>
                  </a>
                  <a
                    role="menuitem"
                    href={buildStorePath('bundles', undefined, true)}
                    onClick={(e) => handleCategorySelect(e, 'bundles')}
                    className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                      isStoreActive && activeCategory === 'bundles'
                        ? 'bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/22 dark:text-[#F09A5A]'
                        : 'text-slate-700 hover:bg-slate-900/[0.06] hover:text-slate-950 dark:text-[#DDD7D1] dark:hover:bg-white/[0.08] dark:hover:text-white'
                    }`}
                  >
                    <Package className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Bundles</span>
                  </a>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setCosmeticsOpen(false);
                setAccountCloseSignal((n) => n + 1);
                setCurrencyCloseSignal((n) => n + 1);
                openMaplePlusModal();
              }}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-amber-500/10 hover:text-amber-700 sm:px-3.5 sm:text-sm dark:text-[#E5DFD9] dark:hover:bg-amber-400/15 dark:hover:text-amber-300"
            >
              <MaplePlusBadge sizeClassName="h-4 w-4" />
              <span className="hidden md:inline">Maple+ Subscription</span>
              <span className="md:hidden">Maple+</span>
            </button>

            <a
              href="/shards"
              onClick={handleShardsClick}
              aria-current={isShardsActive ? 'page' : undefined}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors sm:px-3.5 sm:text-sm ${
                isShardsActive
                  ? 'bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/20 dark:text-[#F09A5A]'
                  : 'text-slate-700 hover:bg-slate-900/[0.06] hover:text-slate-950 dark:text-[#C4BDB6] dark:hover:bg-white/[0.08] dark:hover:text-white'
              }`}
            >
              <MapleShardIcon className="h-4 w-4 shrink-0" />
              <span>Shards</span>
            </a>
          </nav>

          <CurrencySwitcherPopover
            closeSignal={currencyCloseSignal}
            onOpenPopover={() => {
              setCosmeticsOpen(false);
              setAccountCloseSignal((n) => n + 1);
            }}
          />

          <HeaderAccountControls
            surface="store"
            isDark={isDark}
            onToggleTheme={onToggleTheme}
            onOpenPopover={() => {
              setCosmeticsOpen(false);
              setCurrencyCloseSignal((n) => n + 1);
            }}
            closeSignal={accountCloseSignal}
          />
        </div>
      </div>
    </header>
  );
}
