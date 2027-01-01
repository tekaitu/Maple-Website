import {ReactNode} from 'react';
import {PanelFooter} from './PanelFooter';
import {PanelHeader} from './PanelHeader';

interface PanelShellProps {
  isDark: boolean;
  onToggleTheme: () => void;
  children: ReactNode;
}

export function PanelShell({isDark, onToggleTheme, children}: PanelShellProps) {
  return (
    <div
      id="maple-panel-shell"
      className="flex min-h-screen flex-col bg-[#FCFBFA] text-[color:var(--maple-text-primary)] transition-colors duration-200 motion-reduce:transition-none dark:bg-[#0D0D0F] dark:text-[#F5F3F1]"
    >
      <PanelHeader isDark={isDark} onToggleTheme={onToggleTheme} />
      <main className="flex-1">{children}</main>
      <PanelFooter />
    </div>
  );
}
