import {ReactNode} from 'react';
import type {StoreCategorySlug} from '../../../shared/storeSurface';
import {StoreFooter} from './StoreFooter';
import {StoreHeader, type StoreHeaderNavItem} from './StoreHeader';

interface StoreShellProps {
  activePage?: 'store' | 'shards';
  activeCategory: StoreCategorySlug;
  onSelectCategory: (category: StoreCategorySlug) => void;
  onSelectShards?: () => void;
  navItems: StoreHeaderNavItem[];
  isDark: boolean;
  onToggleTheme: () => void;
  children: ReactNode;
}

export function StoreShell({
  activePage = 'store',
  activeCategory,
  onSelectCategory,
  onSelectShards,
  navItems,
  isDark,
  onToggleTheme,
  children,
}: StoreShellProps) {
  return (
    <div
      id="maple-store-shell"
      className="flex min-h-screen flex-col bg-[radial-gradient(ellipse_at_top,#FFFFFF_0%,#FFF8F4_52%,#FDEEE4_100%)] text-slate-900 transition-colors duration-200 dark:bg-[radial-gradient(ellipse_at_top,#1B1412_0%,#111114_45%,#0D0D0F_100%)] dark:text-[#F5F3F1]"
    >
      <StoreHeader
        activePage={activePage}
        activeCategory={activeCategory}
        onSelectCategory={onSelectCategory}
        onSelectShards={onSelectShards}
        navItems={navItems}
        isDark={isDark}
        onToggleTheme={onToggleTheme}
      />
      <main className="flex-1">{children}</main>
      <StoreFooter onSelectShards={onSelectShards} />
    </div>
  );
}
