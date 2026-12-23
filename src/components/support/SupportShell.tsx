import {ReactNode} from 'react';
import {SupportFooter} from './SupportFooter';
import {SupportHeader} from './SupportHeader';

interface SupportShellProps {
  isDark: boolean;
  onToggleTheme: () => void;
  children: ReactNode;
}

export function SupportShell({isDark, onToggleTheme, children}: SupportShellProps) {
  return (
    <div
      id="maple-support-shell"
      className="flex min-h-screen flex-col bg-[radial-gradient(ellipse_at_top,#FFFFFF_0%,#FFF8F4_52%,#FDEEE4_100%)] text-slate-900 transition-colors duration-200 dark:bg-[radial-gradient(ellipse_at_top,#1B1412_0%,#111114_45%,#0D0D0F_100%)] dark:text-[#F5F3F1]"
    >
      <SupportHeader isDark={isDark} onToggleTheme={onToggleTheme} />
      <main className="flex-1">{children}</main>
      <SupportFooter />
    </div>
  );
}
