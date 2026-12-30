import {ArrowLeft, CreditCard, ShoppingCart} from 'lucide-react';
import {useMemo, useState} from 'react';
import type {StoreCategorySlug} from '../../../shared/storeSurface';
import {siteConfig} from '../../config/site';
import {useStoreCart} from '../../context/StoreCartContext';
import {readRecentPage} from '../../lib/recentPage';
import {getMainSiteAbsoluteUrl} from '../../lib/surface';
import {MapleLogo} from '../CirrusLogo';
import {HeaderAccountControls} from '../HeaderAccountControls';
import {CurrencySwitcherPopover} from './CurrencySwitcherPopover';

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

export function StoreHeader({
  isDark,
  onToggleTheme,
}: StoreHeaderProps) {
  const {totalCount, openCart} = useStoreCart();
  const recentPage = useMemo(() => readRecentPage('Home'), []);

  const [accountCloseSignal, setAccountCloseSignal] = useState(0);
  const [currencyCloseSignal, setCurrencyCloseSignal] = useState(0);

  const handleOpenCart = (mode: 'cart' | 'checkout') => {
    setAccountCloseSignal((n) => n + 1);
    setCurrencyCloseSignal((n) => n + 1);
    openCart(mode);
  };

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
          <CurrencySwitcherPopover
            closeSignal={currencyCloseSignal}
            onOpenPopover={() => {
              setAccountCloseSignal((n) => n + 1);
            }}
          />

          <button
            type="button"
            onClick={() => handleOpenCart('cart')}
            aria-label={totalCount > 0 ? `Open cart (${totalCount} items)` : 'Open cart'}
            className="relative inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-900/[0.06] hover:text-slate-950 dark:text-[#C4BDB6] dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            <ShoppingCart className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Cart</span>
            {totalCount > 0 && (
              <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-md bg-[#E25303] px-1 font-mono text-[10px] font-bold leading-none tabular-nums text-white">
                {totalCount > 99 ? '99+' : totalCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleOpenCart('checkout')}
            aria-label="Open checkout"
            className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-900/[0.12] bg-slate-900/[0.04] px-2.5 text-xs font-semibold text-slate-800 transition-colors hover:border-slate-900/20 hover:bg-slate-900/[0.08] sm:px-3 dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-[#F0ECE7] dark:hover:border-white/20 dark:hover:bg-white/[0.12] dark:hover:text-white"
          >
            <CreditCard className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Checkout</span>
          </button>

          <HeaderAccountControls
            surface="store"
            isDark={isDark}
            onToggleTheme={onToggleTheme}
            onOpenPopover={() => {
              setCurrencyCloseSignal((n) => n + 1);
            }}
            closeSignal={accountCloseSignal}
          />
        </div>
      </div>
    </header>
  );
}
