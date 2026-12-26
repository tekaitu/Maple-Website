import {MouseEvent as ReactMouseEvent} from 'react';
import type {StoreCategorySlug} from '../../../shared/storeSurface';
import {buildStorePath} from '../../lib/router';
import {MapleShardIcon} from '../MapleShardIcon';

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
}

export function StoreHeader({
  activePage = 'store',
  activeCategory,
  onSelectCategory,
  onSelectShards,
  navItems,
}: StoreHeaderProps) {
  const handleCategoryClick = (
    event: ReactMouseEvent<HTMLAnchorElement>,
    category: StoreCategorySlug,
  ) => {
    event.preventDefault();
    onSelectCategory(category);
  };

  const handleShardsClick = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (!onSelectShards) return;
    event.preventDefault();
    onSelectShards();
  };

  const isShardsActive = activePage === 'shards';

  return (
    <div className="border-b border-slate-900/10 bg-[#FFF8F4]/70 backdrop-blur-sm dark:border-white/10 dark:bg-[#111114]/70">
      <div className="mx-auto flex h-12 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <span className="hidden shrink-0 whitespace-nowrap font-display text-xs font-extrabold tracking-[0.08em] text-slate-500 uppercase sm:inline dark:text-[#9A948E]">
          Maple Store
        </span>

        <nav
          aria-label="Store navigation"
          className="flex min-w-0 flex-1 items-center gap-4 overflow-x-auto [scrollbar-width:none] sm:justify-end sm:gap-5 [&::-webkit-scrollbar]:hidden"
        >
          {navItems.map((item) => {
            const active = activePage === 'store' && activeCategory === item.id;
            return (
              <a
                key={item.id}
                href={buildStorePath(item.id, undefined, true)}
                onClick={(e) => handleCategoryClick(e, item.id)}
                aria-current={active ? 'page' : undefined}
                className={`shrink-0 whitespace-nowrap text-sm transition-colors ${
                  active
                    ? 'font-semibold text-[#E25303] dark:text-[#F09A5A]'
                    : 'font-medium text-slate-600 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-white'
                }`}
              >
                {item.label}
              </a>
            );
          })}

          <span
            className="h-4 w-px shrink-0 bg-slate-900/12 dark:bg-white/15"
            aria-hidden="true"
          />

          <a
            href="/shards"
            onClick={handleShardsClick}
            aria-current={isShardsActive ? 'page' : undefined}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm transition-colors ${
              isShardsActive
                ? 'font-semibold text-[#E25303] dark:text-[#F09A5A]'
                : 'font-medium text-slate-600 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-white'
            }`}
          >
            <MapleShardIcon className="h-4 w-4 shrink-0" />
            <span>Shards</span>
          </a>
        </nav>
      </div>
    </div>
  );
}
