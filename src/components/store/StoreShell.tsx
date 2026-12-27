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
    <div
      id="maple-store-shell"
      className="relative isolate flex min-h-screen flex-col overflow-x-clip bg-gradient-to-b from-[#FFF3EC] via-[#FFF8F4] to-[#FFE6D8]/60 text-slate-900 transition-colors duration-200 dark:bg-gradient-to-b dark:from-[#0D0D0F] dark:via-[#111114] dark:to-[#0D0D0F] dark:text-[#F5F3F1]"
    >
      <DashboardSnowLayer />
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
      <main className="relative z-10 flex-1">{children}</main>
      <div className="relative z-10 border-t border-slate-900/[0.06] px-4 py-5 text-center dark:border-white/10">
        <p className="text-xs text-slate-600 sm:text-sm dark:text-[#A5A09B]">
          Need assistance? Visit our{' '}
          <a
            href={getSupportAbsoluteUrl('/')}
            className="font-semibold text-[#E25303] transition-colors hover:underline dark:text-[#F09A5A]"
          >
            Help Center
          </a>
          .
        </p>
      </div>
      <StoreFooter onSelectShards={onSelectShards} />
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
  );
}
