import {ReactNode} from 'react';
import {ExternalLinkType} from '../../config/site';
import {AccessibilityWidget} from '../AccessibilityWidget';
import {ActionNoticeModal} from '../ActionNoticeModal';
import {BackendActionModal} from '../BackendActionModal';
import {CustomStatusModal} from '../CustomStatusModal';
import {MapleContextMenu} from '../MapleContextMenu';
import {MaplePlusModal} from '../MaplePlusModal';
import {ScrollProgressBar} from '../ScrollProgressBar';
import {SupportFooter} from './SupportFooter';
import {SupportHeader} from './SupportHeader';

interface SupportShellProps {
  isDark: boolean;
  onToggleTheme: () => void;
  onExternalAction?: (type: ExternalLinkType) => void;
  activeModalLink: ExternalLinkType | null;
  onCloseModalLink: () => void;
  children: ReactNode;
}

export function SupportShell({
  isDark,
  onToggleTheme,
  activeModalLink,
  onCloseModalLink,
  children,
}: SupportShellProps) {
  return (
    <div
      id="maple-support-shell"
      className="flex min-h-screen flex-col bg-[radial-gradient(ellipse_at_top,#FFFFFF_0%,#FFF8F4_52%,#FDEEE4_100%)] text-slate-900 transition-colors duration-200 dark:bg-[radial-gradient(ellipse_at_top,#1B1412_0%,#111114_45%,#0D0D0F_100%)] dark:text-[#F5F3F1]"
    >
      <ScrollProgressBar />
      <SupportHeader isDark={isDark} onToggleTheme={onToggleTheme} />
      <main className="flex-1 pt-16">{children}</main>
      <SupportFooter />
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
