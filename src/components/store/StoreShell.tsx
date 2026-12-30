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
        <main className="relative z-10 flex-1 pb-6">{children}</main>
        <StoreFooter onSelectShards={onSelectShards} />
        <a
          href={getSupportAbsoluteUrl('/')}
          aria-label="Need help? Visit Maple Support"
          className="group fixed right-4 bottom-4 z-40 inline-flex items-center gap-2 rounded-full border border-slate-900/10 bg-white/95 py-2 pr-3.5 pl-2.5 text-[13px] font-medium text-slate-700 shadow-[0_8px_24px_rgba(15,23,42,0.14)] backdrop-blur-md transition-all duration-150 hover:-translate-y-0.5 hover:bg-white hover:text-slate-950 hover:shadow-[0_12px_28px_rgba(15,23,42,0.2)] sm:right-5 sm:bottom-5 dark:border-white/10 dark:bg-[#222227]/95 dark:text-[#C5C3CB] dark:shadow-[0_10px_28px_rgba(0,0,0,0.52)] dark:hover:border-white/20 dark:hover:bg-[#2B2B32] dark:hover:text-white"
        >
          <span
            aria-hidden="true"
            className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-slate-500 text-[11px] font-extrabold leading-none text-white transition-colors group-hover:bg-[#E25303] dark:bg-[#B4B2BC] dark:text-[#222227] dark:group-hover:bg-white dark:group-hover:text-[#18181B]"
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
