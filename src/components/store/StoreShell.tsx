import {ReactNode} from 'react';
import type {StoreCategorySlug} from '../../../shared/storeSurface';
import {ExternalLinkType} from '../../config/site';
import {getSupportAbsoluteUrl} from '../../lib/surface';
import {AccessibilityWidget} from '../AccessibilityWidget';
import {ActionNoticeModal} from '../ActionNoticeModal';
import {BackendActionModal} from '../BackendActionModal';
import {MapleContextMenu} from '../MapleContextMenu';
import {MaplePlusModal} from '../MaplePlusModal';
import {Navbar} from '../Navbar';
import {ScrollProgressBar} from '../ScrollProgressBar';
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
  onExternalAction: (type: ExternalLinkType) => void;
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
  onExternalAction,
  activeModalLink,
  onCloseModalLink,
  children,
}: StoreShellProps) {
  return (
    <div
      id="maple-store-shell"
      className="flex min-h-screen flex-col bg-[radial-gradient(ellipse_at_top,#FFFFFF_0%,#FFF8F4_52%,#FDEEE4_100%)] text-slate-900 transition-colors duration-200 dark:bg-[radial-gradient(ellipse_at_top,#1B1412_0%,#111114_45%,#0D0D0F_100%)] dark:text-[#F5F3F1]"
    >
      <ScrollProgressBar />
      <Navbar
        onExternalAction={onExternalAction}
        isDark={isDark}
        onToggleTheme={onToggleTheme}
      />
      <div className="pt-16">
        <StoreHeader
          activePage={activePage}
          activeCategory={activeCategory}
          onSelectCategory={onSelectCategory}
          onSelectShards={onSelectShards}
          navItems={navItems}
        />
      </div>
      <main className="flex-1">{children}</main>
      <div className="border-t border-slate-900/[0.06] px-4 py-5 text-center dark:border-white/10">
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
