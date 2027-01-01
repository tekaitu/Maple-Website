import {ReactNode} from 'react';
import type {StoreCategorySlug} from '../../../shared/storeSurface';
import {ExternalLinkType} from '../../config/site';
import {getSupportAbsoluteUrl} from '../../lib/surface';
import {AccessibilityWidget} from '../AccessibilityWidget';
import {ActionNoticeModal} from '../ActionNoticeModal';
import {BackendActionModal} from '../BackendActionModal';
import {CustomStatusModal} from '../CustomStatusModal';
import {MapleContextMenu} from '../MapleContextMenu';
import {MaplePlusModal} from '../MaplePlusModal';
import {ScrollProgressBar} from '../ScrollProgressBar';
import {DashboardSnowLayer} from '../dashboard/DashboardSnowLayer';
import {StoreCartProvider} from '../../context/StoreCartContext';
import {StoreCartDrawer} from './StoreCartDrawer';
import {StoreFooter} from './StoreFooter';
import {StoreHeader, type StoreHeaderNavItem} from './StoreHeader';

interface StoreShellProps {
  activePage?: 'store' | 'shards' | 'maple_plus';
  activeCategory: StoreCategorySlug;
  onSelectCategory: (category: StoreCategorySlug) => void;
  onSelectShards?: () => void;
  navItems: StoreHeaderNavItem[];
  isDark: boolean;
  onToggleTheme: () => void;
  onExternalAction?: (type: ExternalLinkType) => void;
  activeModalLink: ExternalLinkType | null;
  onCloseModalLink: () => void;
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
  activeModalLink,
  onCloseModalLink,
  children,
}: StoreShellProps) {
  return (
    <StoreCartProvider>
      <div
        id="maple-store-shell"
        className="relative isolate flex min-h-screen flex-col overflow-x-clip bg-gradient-to-b from-[#FFF3EC] via-[#FFF8F4] to-[#FFE6D8]/60 text-slate-900 transition-colors duration-200 dark:bg-gradient-to-b dark:from-[#0D0D0F] dark:via-[#111114] dark:to-[#0D0D0F] dark:text-[#F5F3F1]"
      >
        <DashboardSnowLayer interactiveSnowballs />
        <ScrollProgressBar />
        <StoreHeader
          activePage={activePage}
          activeCategory={activeCategory}
          onSelectCategory={onSelectCategory}
          onSelectShards={onSelectShards}
          navItems={navItems}
          isDark={isDark}
          onToggleTheme={onToggleTheme}
        />
        <main className="relative z-10 flex-1 pb-24">{children}</main>
        <StoreFooter onSelectShards={onSelectShards} />
        <a
          href={getSupportAbsoluteUrl('/')}
          aria-label="Need help? Visit Maple Support"
          className="fixed right-4 bottom-4 z-40 inline-flex items-center gap-1.5 rounded-full border border-slate-900/10 bg-white/95 py-1.5 pr-2.5 pl-2 text-[11.5px] font-medium text-slate-600 shadow-sm backdrop-blur-md transition-colors duration-150 hover:border-slate-900/20 hover:bg-white hover:text-slate-900 sm:right-5 sm:bottom-5 dark:border-white/10 dark:bg-[#1E1E23]/95 dark:text-[#B8B5BF] dark:hover:border-white/20 dark:hover:bg-[#24242A] dark:hover:text-[#F5F3F1]"
        >
          <span
            aria-hidden="true"
            className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-500 text-[10px] font-bold leading-none text-white dark:bg-[#9C99A6] dark:text-[#1E1E23]"
          >
            ?
          </span>
          <span>Need help?</span>
        </a>
        <StoreCartDrawer />
        <MaplePlusModal />
        <CustomStatusModal />
        <BackendActionModal />
        <ActionNoticeModal
          activeLinkType={activeModalLink}
          onClose={onCloseModalLink}
        />
        <AccessibilityWidget />
        <MapleContextMenu isDark={isDark} onToggleTheme={onToggleTheme} />
      </div>
    </StoreCartProvider>
  );
}
