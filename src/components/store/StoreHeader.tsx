import {ArrowLeft} from 'lucide-react';
import {useMemo} from 'react';
import type {StoreCategorySlug} from '../../../shared/storeSurface';
import {siteConfig} from '../../config/site';
import {readRecentPage} from '../../lib/recentPage';
import {getMainSiteAbsoluteUrl} from '../../lib/surface';
import {MapleLogo} from '../CirrusLogo';
import {HeaderAccountControls} from '../HeaderAccountControls';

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
  const recentPage = useMemo(() => readRecentPage('Home'), []);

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
          <HeaderAccountControls
            surface="store"
            isDark={isDark}
            onToggleTheme={onToggleTheme}
          />
        </div>
      </div>
    </header>
  );
}
