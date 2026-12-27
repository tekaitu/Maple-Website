import {Menu, Moon, Sun, X} from 'lucide-react';
import {useState, type ReactNode} from 'react';
import {MapleLogo} from '../CirrusLogo';

export interface PartnershipsNavItem {
  id: string;
  label: string;
  icon: ReactNode;
  group?: string;
}

interface PartnershipsShellProps {
  portalLabel: string;
  contextTitle?: string;
  contextSubtitle?: string;
  navItems: PartnershipsNavItem[];
  activeNavId: string;
  onSelectNav: (id: string) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  headerAction?: ReactNode;
  children: ReactNode;
}

export function PartnershipsShell({
  portalLabel,
  contextTitle,
  contextSubtitle,
  navItems,
  activeNavId,
  onSelectNav,
  isDark,
  onToggleTheme,
  headerAction,
  children,
}: PartnershipsShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const grouped: Array<{group: string; items: PartnershipsNavItem[]}> = [];
  for (const item of navItems) {
    const groupName = item.group ?? 'Portal';
    const existing = grouped.find((g) => g.group === groupName);
    if (existing) {
      existing.items.push(item);
    } else {
      grouped.push({group: groupName, items: [item]});
    }
  }

  return (
    <div
      id="maple-partnerships-shell"
      className="min-h-screen bg-[#FAF8F6] text-slate-900 transition-colors duration-150 dark:bg-[#0D0D0F] dark:text-[#F5F3F1]"
    >
      {/* Clean 3-zone enterprise top bar */}
      <header className="sticky top-0 z-40 h-14 border-b border-slate-900/10 bg-white/95 backdrop-blur-sm dark:border-[#302A27] dark:bg-[#111114]/95">
        <div className="flex h-full items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-900/10 text-slate-700 hover:bg-slate-100 lg:hidden dark:border-[#302A27] dark:text-[#D2CCC6] dark:hover:bg-white/[0.06]"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <div className="flex shrink-0 items-center gap-2.5 whitespace-nowrap">
              <MapleLogo size="sm" />
              <span className="font-display text-sm font-bold tracking-tight text-slate-950 dark:text-[#F5F3F1]">
                Maple Partnerships
              </span>
            </div>
            <span className="hidden h-4 w-px bg-slate-900/12 sm:block dark:bg-white/12" aria-hidden="true" />
            <span className="hidden truncate text-xs font-medium text-slate-500 sm:block dark:text-[#A5A09B]">
              {portalLabel}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {headerAction}
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:bg-white/[0.08] dark:hover:text-white"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      <div className="flex min-h-[calc(100vh-3.5rem)]">
        {/* Desktop Sidebar */}
        <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-900/10 bg-white dark:border-[#302A27] dark:bg-[#111114] lg:flex">
          {(contextTitle || contextSubtitle) && (
            <div className="border-b border-slate-900/8 px-5 py-4 dark:border-[#302A27]">
              {contextTitle && (
                <div className="truncate font-display text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                  {contextTitle}
                </div>
              )}
              {contextSubtitle && (
                <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500 tabular-nums dark:text-[#A5A09B]">
                  {contextSubtitle}
                </div>
              )}
            </div>
          )}

          <nav aria-label={portalLabel} className="flex-1 overflow-y-auto px-3 py-4">
            {grouped.map((g, gIdx) => (
              <div key={g.group} className={gIdx > 0 ? 'mt-5' : ''}>
                {grouped.length > 1 && (
                  <div className="mb-1.5 px-2.5 text-[11px] font-medium text-slate-400 dark:text-[#78726E]">
                    {g.group}
                  </div>
                )}
                <ul className="space-y-0.5">
                  {g.items.map((item) => {
                    const active = item.id === activeNavId;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => onSelectNav(item.id)}
                          aria-current={active ? 'page' : undefined}
                          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[#E25303]/[0.09] text-[#C74602] dark:bg-[#C65A24]/18 dark:text-[#F09A5A]'
                              : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-[#C8C2BC] dark:hover:bg-white/[0.06] dark:hover:text-white'
                          }`}
                        >
                          <span className="shrink-0 opacity-90">{item.icon}</span>
                          <span className="truncate">{item.label}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>

          <div className="border-t border-slate-900/8 px-5 py-3 text-[11px] text-slate-500 dark:border-[#302A27] dark:text-[#78726E]">
            Private Business Portal · Confidential
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 top-14 z-30 flex lg:hidden">
            <div
              className="fixed inset-0 top-14 bg-slate-950/40 backdrop-blur-[1px]"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-10 flex w-72 max-w-[82vw] flex-col border-r border-slate-900/10 bg-white dark:border-[#302A27] dark:bg-[#111114]">
              {(contextTitle || contextSubtitle) && (
                <div className="border-b border-slate-900/8 px-5 py-4 dark:border-[#302A27]">
                  {contextTitle && (
                    <div className="truncate font-display text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                      {contextTitle}
                    </div>
                  )}
                  {contextSubtitle && (
                    <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500 tabular-nums dark:text-[#A5A09B]">
                      {contextSubtitle}
                    </div>
                  )}
                </div>
              )}
              <nav className="flex-1 overflow-y-auto px-3 py-4">
                {grouped.map((g, gIdx) => (
                  <div key={g.group} className={gIdx > 0 ? 'mt-4' : ''}>
                    {grouped.length > 1 && (
                      <div className="mb-1.5 px-2.5 text-[11px] font-medium text-slate-400 dark:text-[#78726E]">
                        {g.group}
                      </div>
                    )}
                    <ul className="space-y-0.5">
                      {g.items.map((item) => {
                        const active = item.id === activeNavId;
                        return (
                          <li key={item.id}>
                            <button
                              type="button"
                              onClick={() => {
                                onSelectNav(item.id);
                                setMobileMenuOpen(false);
                              }}
                              aria-current={active ? 'page' : undefined}
                              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-left text-sm font-medium transition-colors ${
                                active
                                  ? 'bg-[#E25303]/[0.09] text-[#C74602] dark:bg-[#C65A24]/18 dark:text-[#F09A5A]'
                                  : 'text-slate-700 hover:bg-slate-100 dark:text-[#C8C2BC] dark:hover:bg-white/[0.06]'
                              }`}
                            >
                              <span className="shrink-0">{item.icon}</span>
                              <span className="truncate">{item.label}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </nav>
            </aside>
          </div>
        )}

        {/* Main Workspace Canvas */}
        <main className="min-w-0 flex-1 overflow-x-clip px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
          <div className="mx-auto w-full max-w-[1160px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
