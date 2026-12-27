import {AlertTriangle, Check, Menu, Moon, Sun, X} from 'lucide-react';
import {useEffect, useState, type ReactNode} from 'react';
import {MapleLogo} from '../CirrusLogo';

export interface PartnershipsNavItem {
  id: string;
  label: string;
  icon: ReactNode;
  group?: string;
  count?: number;
  attention?: boolean;
}

export interface DossierChapterItem {
  id: string;
  index: string;
  label: string;
  shortLabel?: string;
  completed?: boolean;
  disabled?: boolean;
}

/* Shared design-system utility classes for Partnerships Hub */
export const mpInputClass =
  'w-full rounded-[10px] border border-slate-900/[0.12] bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-[border-color,box-shadow] duration-150 focus:border-[#E25303] focus:outline-none focus:ring-2 focus:ring-[#E25303]/15 disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/[0.10] dark:bg-[#141418] dark:text-[#F5F3F1] dark:placeholder:text-[#6B6561] dark:focus:border-[#E47735] dark:focus:ring-[#E47735]/20';

export const mpSelectClass =
  'w-full rounded-[10px] border border-slate-900/[0.12] bg-white px-3 py-2 text-sm text-slate-900 transition-[border-color,box-shadow] duration-150 focus:border-[#E25303] focus:outline-none focus:ring-2 focus:ring-[#E25303]/15 disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/[0.10] dark:bg-[#141418] dark:text-[#F5F3F1] dark:focus:border-[#E47735] dark:focus:ring-[#E47735]/20';

export const mpBtnPrimary =
  'inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-[10px] bg-[#E25303] px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#C74602] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/40 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap';

export const mpBtnSecondary =
  'inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-[10px] border border-slate-900/[0.12] bg-white px-4 text-sm font-semibold text-slate-800 transition-colors duration-150 hover:bg-slate-50 hover:border-slate-900/[0.20] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/30 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap dark:border-white/[0.10] dark:bg-[#19191D] dark:text-[#F5F3F1] dark:hover:bg-[#222228] dark:hover:border-white/[0.18]';

export const mpBtnGhost =
  'inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] px-3 text-xs font-semibold text-slate-600 transition-colors duration-150 hover:bg-slate-900/[0.05] hover:text-slate-950 whitespace-nowrap dark:text-[#A5A09B] dark:hover:bg-white/[0.06] dark:hover:text-[#F5F3F1]';

export const mpSurface =
  'rounded-[14px] border border-slate-900/[0.08] bg-white dark:border-white/[0.08] dark:bg-[#141418]';

export const mpSurfaceSubtle =
  'rounded-[14px] border border-slate-900/[0.07] bg-[#F5F2EE] dark:border-white/[0.07] dark:bg-[#111114]';

/* Reusable accessible confirmation modal (replaces abrupt destructive clicks) */
interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  tone?: 'danger' | 'primary';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  tone = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mp-confirm-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
    >
      <div className="w-full max-w-md rounded-[16px] border border-slate-900/[0.10] bg-white p-6 shadow-2xl dark:border-white/[0.10] dark:bg-[#17171B]">
        <div className="flex items-start gap-3">
          <div
            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${
              tone === 'danger'
                ? 'bg-red-500/10 text-red-600 dark:bg-red-500/15 dark:text-red-400'
                : 'bg-[#E25303]/10 text-[#C74602] dark:bg-[#C65A24]/20 dark:text-[#F09A5A]'
            }`}
          >
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2
              id="mp-confirm-title"
              className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]"
            >
              {title}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
              {description}
            </p>
          </div>
        </div>
        <div className="mt-6 flex items-center justify-end gap-2">
          <button type="button" disabled={busy} onClick={onCancel} className={mpBtnSecondary}>
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`inline-flex h-10 shrink-0 items-center justify-center rounded-[10px] px-4 text-sm font-semibold text-white transition-colors disabled:opacity-50 whitespace-nowrap ${
              tone === 'danger'
                ? 'bg-red-600 hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-500'
                : 'bg-[#E25303] hover:bg-[#C74602]'
            }`}
          >
            {busy ? 'Processing…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/* Crisp unboxed semantic status label with geometric indicator (never pill-boxed, never hue-only) */
export function StatusLabel({
  status,
  label,
  className = '',
}: {
  status: string;
  label?: string;
  className?: string;
}) {
  const normalized = status.toLowerCase();
  let dot = 'bg-slate-400 dark:bg-[#78726E]';
  let text = 'text-slate-700 dark:text-[#C8C2BC]';

  if (
    ['active', 'completed', 'accepted', 'maple_approved', 'resolved', 'clarified'].includes(
      normalized,
    )
  ) {
    dot = 'bg-emerald-600 dark:bg-emerald-400';
    text = 'text-emerald-800 dark:text-emerald-300';
  } else if (
    [
      'pending_approval',
      'pending_signatures',
      'negotiating',
      'changes_requested',
      'in_progress',
      'under_review',
      'submitted',
      'form_submitted',
      'open',
    ].includes(normalized)
  ) {
    dot = 'bg-amber-500 dark:bg-amber-400';
    text = 'text-amber-800 dark:text-amber-300';
  } else if (['rejected', 'revoked', 'expired', 'blocked', 'suspended'].includes(normalized)) {
    dot = 'bg-red-600 dark:bg-red-400';
    text = 'text-red-700 dark:text-red-300';
  }

  const display = label ?? status.replace(/_/g, ' ');
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium capitalize whitespace-nowrap ${text} ${className}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} aria-hidden="true" />
      <span>{display}</span>
    </span>
  );
}

/* Consistent editorial page header for Admin & Workspace views */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-900/[0.08] pb-5 dark:border-white/[0.08]">
      <div className="min-w-0 max-w-2xl">
        {eyebrow && (
          <div className="mb-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-[#C74602] dark:text-[#F09A5A]">
            {eyebrow}
          </div>
        )}
        <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-slate-950 text-balance sm:text-[28px] sm:leading-[1.15] dark:text-[#F5F3F1]">
          {title}
        </h1>
        {description && (
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/* =========================================================================
   1. EXECUTIVE ADMIN COMMAND SHELL
   ========================================================================= */
interface PartnershipsAdminShellProps {
  portalLabel: string;
  activeSectionLabel: string;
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
  activeSectionLabel,
  contextTitle,
  contextSubtitle,
  navItems,
  activeNavId,
  onSelectNav,
  isDark,
  onToggleTheme,
  headerAction,
  children,
}: PartnershipsAdminShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const grouped: Array<{group: string; items: PartnershipsNavItem[]}> = [];
  for (const item of navItems) {
    const groupName = item.group ?? 'Portal';
    const existing = grouped.find((g) => g.group === groupName);
    if (existing) existing.items.push(item);
    else grouped.push({group: groupName, items: [item]});
  }

  const renderNavList = (onPick?: () => void) => (
    <div className="space-y-5">
      {grouped.map((g) => (
        <div key={g.group}>
          {grouped.length > 1 && (
            <div className="mb-1.5 px-2.5 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-400 dark:text-[#6E6864]">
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
                      onPick?.();
                    }}
                    aria-current={active ? 'page' : undefined}
                    className={`group flex w-full items-center justify-between gap-2 rounded-[9px] px-2.5 py-[7px] text-left text-[13px] font-medium transition-colors duration-150 whitespace-nowrap ${
                      active
                        ? 'bg-[#E25303]/[0.09] text-[#B83E00] dark:bg-[#E47735]/[0.14] dark:text-[#F5A870]'
                        : 'text-slate-700 hover:bg-slate-900/[0.04] hover:text-slate-950 dark:text-[#B8B2AC] dark:hover:bg-white/[0.05] dark:hover:text-[#F5F3F1]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`shrink-0 transition-colors ${
                          active
                            ? 'text-[#E25303] dark:text-[#E47735]'
                            : 'text-slate-400 group-hover:text-slate-700 dark:text-[#6E6864] dark:group-hover:text-[#C8C2BC]'
                        }`}
                      >
                        {item.icon}
                      </span>
                      <span className="truncate">{item.label}</span>
                    </span>
                    {typeof item.count === 'number' && item.count > 0 && (
                      <span
                        className={`shrink-0 font-mono text-[11px] font-semibold tabular-nums ${
                          item.attention
                            ? 'text-[#C74602] dark:text-[#F09A5A]'
                            : 'text-slate-400 dark:text-[#78726E]'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );

  return (
    <div
      id="maple-partnerships-shell"
      className="min-h-screen bg-[#F9F7F4] text-slate-900 transition-colors duration-150 dark:bg-[#0C0C0E] dark:text-[#F5F3F1]"
    >
      {/* Slim Top Command Bar */}
      <header className="sticky top-0 z-40 h-14 border-b border-slate-900/[0.08] bg-white/95 backdrop-blur-md dark:border-white/[0.08] dark:bg-[#111114]/95">
        <div className="flex h-full items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px] border border-slate-900/[0.10] text-slate-700 hover:bg-slate-100 lg:hidden dark:border-white/[0.10] dark:text-[#D2CCC6] dark:hover:bg-white/[0.06]"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <div className="flex shrink-0 items-center gap-2.5 whitespace-nowrap">
              <MapleLogo size="sm" />
              <span className="font-display text-sm font-bold tracking-tight text-slate-950 dark:text-[#F5F3F1]">
                Maple Partnerships
              </span>
            </div>
            <span
              className="hidden h-4 w-px bg-slate-900/[0.12] sm:block dark:bg-white/[0.14]"
              aria-hidden="true"
            />
            <nav
              aria-label="Breadcrumb"
              className="hidden min-w-0 items-center gap-1.5 text-xs sm:flex"
            >
              <span className="truncate text-slate-500 dark:text-[#8E8883]">{portalLabel}</span>
              <span className="text-slate-300 dark:text-[#4B4541]" aria-hidden="true">
                /
              </span>
              <span className="truncate font-semibold text-slate-900 dark:text-[#F5F3F1]">
                {activeSectionLabel}
              </span>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {headerAction}
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px] border border-transparent text-slate-600 transition-colors hover:border-slate-900/[0.08] hover:bg-slate-900/[0.04] hover:text-slate-950 dark:text-[#A5A09B] dark:hover:border-white/[0.08] dark:hover:bg-white/[0.06] dark:hover:text-white"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      <div className="flex min-h-[calc(100vh-3.5rem)]">
        {/* Desktop Sidebar */}
        <aside className="hidden w-[248px] shrink-0 flex-col border-r border-slate-900/[0.08] bg-[#FCFBF9] dark:border-white/[0.07] dark:bg-[#101013] lg:flex">
          {(contextTitle || contextSubtitle) && (
            <div className="border-b border-slate-900/[0.07] px-5 py-4 dark:border-white/[0.06]">
              <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-400 dark:text-[#6E6864]">
                Signed in
              </div>
              {contextTitle && (
                <div className="mt-1 truncate font-display text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                  {contextTitle}
                </div>
              )}
              {contextSubtitle && (
                <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500 tabular-nums dark:text-[#8E8883]">
                  {contextSubtitle}
                </div>
              )}
            </div>
          )}

          <nav aria-label={portalLabel} className="flex-1 overflow-y-auto px-3 py-5">
            {renderNavList()}
          </nav>

          <div className="border-t border-slate-900/[0.07] px-5 py-3.5 font-mono text-[10px] uppercase tracking-[0.06em] text-slate-400 dark:border-white/[0.06] dark:text-[#635D59]">
            Internal Operations · Private
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 top-14 z-30 flex lg:hidden">
            <div
              className="fixed inset-0 top-14 bg-slate-950/45 backdrop-blur-[1px]"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-10 flex w-72 max-w-[82vw] flex-col border-r border-slate-900/[0.10] bg-white dark:border-white/[0.08] dark:bg-[#101013]">
              {(contextTitle || contextSubtitle) && (
                <div className="border-b border-slate-900/[0.07] px-5 py-4 dark:border-white/[0.06]">
                  {contextTitle && (
                    <div className="truncate font-display text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                      {contextTitle}
                    </div>
                  )}
                  {contextSubtitle && (
                    <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500 tabular-nums dark:text-[#8E8883]">
                      {contextSubtitle}
                    </div>
                  )}
                </div>
              )}
              <nav className="flex-1 overflow-y-auto px-3 py-4">
                {renderNavList(() => setMobileMenuOpen(false))}
              </nav>
            </aside>
          </div>
        )}

        {/* Main Command Canvas */}
        <main className="min-w-0 flex-1 overflow-x-clip px-4 py-6 sm:px-7 lg:px-10 lg:py-8">
          <div className="mx-auto w-full max-w-[1320px]">{children}</div>
        </main>
      </div>
    </div>
  );
}

/* =========================================================================
   2. EDITORIAL PRIVATE DOSSIER SHELL (Partner Invitation Portal)
   Deliberately distinct from the Admin Console: no sidebar, chaptered reading
   header, paper-grade margins, calm executive presence.
   ========================================================================= */
interface PartnerDossierShellProps {
  organizationName?: string;
  referenceCode?: string;
  status?: string;
  statusLabel?: string;
  chapters: DossierChapterItem[];
  activeChapterId: string;
  onSelectChapter: (id: string) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  headerAction?: ReactNode;
  children: ReactNode;
}

export function PartnerDossierShell({
  organizationName,
  referenceCode,
  status,
  statusLabel,
  chapters,
  activeChapterId,
  onSelectChapter,
  isDark,
  onToggleTheme,
  headerAction,
  children,
}: PartnerDossierShellProps) {
  return (
    <div
      id="maple-partnerships-dossier"
      className="flex min-h-screen flex-col bg-[#F9F7F4] text-slate-900 transition-colors duration-150 dark:bg-[#0C0C0E] dark:text-[#F5F3F1]"
    >
      {/* Executive Dossier Masthead */}
      <header className="sticky top-0 z-40 border-b border-slate-900/[0.08] bg-[#F9F7F4]/95 backdrop-blur-md dark:border-white/[0.08] dark:bg-[#0C0C0E]/95">
        <div className="mx-auto flex h-16 w-full max-w-[1160px] items-center justify-between gap-4 px-4 sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex shrink-0 items-center gap-2.5 whitespace-nowrap">
              <MapleLogo size="sm" />
              <div className="leading-none">
                <span className="font-display text-sm font-bold tracking-tight text-slate-950 dark:text-[#F5F3F1]">
                  Maple
                </span>
                <span className="ml-1.5 font-display text-sm font-normal text-slate-500 dark:text-[#8E8883]">
                  Partnerships
                </span>
              </div>
            </div>
            {(organizationName || referenceCode) && (
              <>
                <span
                  className="hidden h-4 w-px bg-slate-900/[0.14] md:block dark:bg-white/[0.14]"
                  aria-hidden="true"
                />
                <div className="hidden min-w-0 items-center gap-2.5 md:flex">
                  {organizationName && (
                    <span className="truncate text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                      {organizationName}
                    </span>
                  )}
                  {referenceCode && (
                    <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums dark:text-[#78726E]">
                      {referenceCode}
                    </span>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-3">
            {status && (
              <StatusLabel
                status={status}
                label={statusLabel}
                className="hidden sm:inline-flex"
              />
            )}
            {headerAction}
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px] text-slate-600 transition-colors hover:bg-slate-900/[0.05] hover:text-slate-950 dark:text-[#A5A09B] dark:hover:bg-white/[0.06] dark:hover:text-white"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Horizontal Chapter Navigation Strip */}
        <nav
          aria-label="Invitation Dossier Sections"
          className="border-t border-slate-900/[0.06] dark:border-white/[0.06]"
        >
          <div className="mx-auto flex w-full max-w-[1160px] items-center gap-1 overflow-x-auto px-4 sm:px-8">
            {chapters.map((ch) => {
              const active = ch.id === activeChapterId;
              return (
                <button
                  key={ch.id}
                  type="button"
                  disabled={ch.disabled}
                  onClick={() => onSelectChapter(ch.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex shrink-0 items-center gap-2 border-b-2 px-3 py-3 text-[13px] transition-colors duration-150 whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40 ${
                    active
                      ? 'border-[#E25303] font-semibold text-slate-950 dark:border-[#E47735] dark:text-[#F5F3F1]'
                      : 'border-transparent font-medium text-slate-500 hover:text-slate-900 dark:text-[#8E8883] dark:hover:text-[#E5E0DB]'
                  }`}
                >
                  <span
                    className={`font-mono text-[10px] tabular-nums ${
                      active ? 'text-[#C74602] dark:text-[#F09A5A]' : 'text-slate-400 dark:text-[#5F5955]'
                    }`}
                  >
                    {ch.completed ? (
                      <Check className="inline h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    ) : (
                      ch.index
                    )}
                  </span>
                  <span className="hidden sm:inline">{ch.label}</span>
                  <span className="sm:hidden">{ch.shortLabel ?? ch.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </header>

      {/* Editorial Reading Canvas */}
      <main className="mx-auto w-full max-w-[1160px] flex-1 px-4 py-8 sm:px-8 sm:py-12">
        {children}
      </main>

      {/* Quiet Confidential Colophon */}
      <footer className="border-t border-slate-900/[0.07] dark:border-white/[0.06]">
        <div className="mx-auto flex w-full max-w-[1160px] flex-wrap items-center justify-between gap-2 px-4 py-5 text-[11px] text-slate-500 sm:px-8 dark:text-[#78726E]">
          <span>Maple Partnerships · Confidential Invitation Dossier</span>
          <span className="font-mono tabular-nums">
            {referenceCode ? `Ref ${referenceCode} · ` : ''}Private access link · Not for redistribution
          </span>
        </div>
      </footer>
    </div>
  );
}

/* =========================================================================
   3. ACTIVE PARTNER WORKSPACE SHELL
   Dedicated collaboration product chrome with persistent relationship bar
   and clean section navigation rail.
   ========================================================================= */
interface PartnerWorkspaceShellProps {
  organizationName?: string;
  trackLabel?: string;
  status?: string;
  repHandle?: string | null;
  startDate?: string | null;
  renewalDate?: string | null;
  navItems: PartnershipsNavItem[];
  activeNavId: string;
  onSelectNav: (id: string) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  children: ReactNode;
}

export function PartnerWorkspaceShell({
  organizationName,
  trackLabel,
  status,
  repHandle,
  startDate,
  renewalDate,
  navItems,
  activeNavId,
  onSelectNav,
  isDark,
  onToggleTheme,
  children,
}: PartnerWorkspaceShellProps) {
  return (
    <div
      id="maple-partnerships-workspace"
      className="flex min-h-screen flex-col bg-[#F9F7F4] text-slate-900 transition-colors duration-150 dark:bg-[#0C0C0E] dark:text-[#F5F3F1]"
    >
      {/* Top Product Chrome */}
      <header className="sticky top-0 z-40 border-b border-slate-900/[0.08] bg-white/95 backdrop-blur-md dark:border-white/[0.08] dark:bg-[#111114]/95">
        <div className="mx-auto flex h-14 w-full max-w-[1240px] items-center justify-between gap-4 px-4 sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex shrink-0 items-center gap-2.5 whitespace-nowrap">
              <MapleLogo size="sm" />
              <span className="font-display text-sm font-bold tracking-tight text-slate-950 dark:text-[#F5F3F1]">
                Partner Workspace
              </span>
            </div>
            {organizationName && (
              <>
                <span
                  className="hidden h-4 w-px bg-slate-900/[0.12] sm:block dark:bg-white/[0.14]"
                  aria-hidden="true"
                />
                <span className="hidden truncate text-xs font-medium text-slate-700 sm:block dark:text-[#D2CCC6]">
                  {organizationName}
                </span>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-3">
            {status && <StatusLabel status={status} className="hidden sm:inline-flex" />}
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px] text-slate-600 transition-colors hover:bg-slate-900/[0.05] hover:text-slate-950 dark:text-[#A5A09B] dark:hover:bg-white/[0.06] dark:hover:text-white"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Relationship Context Strip */}
        {organizationName && (
          <div className="border-t border-slate-900/[0.06] bg-[#FCFBF9] dark:border-white/[0.06] dark:bg-[#101013]">
            <div className="mx-auto flex w-full max-w-[1240px] flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2 text-xs text-slate-600 sm:px-8 dark:text-[#8E8883]">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {trackLabel && (
                  <span className="font-medium text-slate-900 dark:text-[#E5E0DB]">{trackLabel}</span>
                )}
                {repHandle && (
                  <span>
                    Maple Lead:{' '}
                    <span className="font-medium text-slate-800 dark:text-[#D5CFC9]">
                      {repHandle}
                    </span>
                  </span>
                )}
                {startDate && (
                  <span>
                    Active since{' '}
                    <span className="font-mono text-slate-800 tabular-nums dark:text-[#D5CFC9]">
                      {startDate}
                    </span>
                  </span>
                )}
                {renewalDate && (
                  <span>
                    Renewal review{' '}
                    <span className="font-mono text-slate-800 tabular-nums dark:text-[#D5CFC9]">
                      {renewalDate}
                    </span>
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Section Tabs */}
        <nav
          aria-label="Workspace Sections"
          className="border-t border-slate-900/[0.06] dark:border-white/[0.06]"
        >
          <div className="mx-auto flex w-full max-w-[1240px] items-center gap-1 overflow-x-auto px-4 sm:px-8">
            {navItems.map((item) => {
              const active = item.id === activeNavId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectNav(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-[13px] transition-colors duration-150 whitespace-nowrap ${
                    active
                      ? 'border-[#E25303] font-semibold text-slate-950 dark:border-[#E47735] dark:text-[#F5F3F1]'
                      : 'border-transparent font-medium text-slate-500 hover:text-slate-900 dark:text-[#8E8883] dark:hover:text-[#E5E0DB]'
                  }`}
                >
                  <span
                    className={
                      active
                        ? 'text-[#E25303] dark:text-[#E47735]'
                        : 'text-slate-400 dark:text-[#6E6864]'
                    }
                  >
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                  {typeof item.count === 'number' && item.count > 0 && (
                    <span className="font-mono text-[11px] font-semibold text-[#C74602] tabular-nums dark:text-[#F09A5A]">
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-[1240px] flex-1 px-4 py-7 sm:px-8 sm:py-9">
        {children}
      </main>

      <footer className="border-t border-slate-900/[0.07] dark:border-white/[0.06]">
        <div className="mx-auto flex w-full max-w-[1240px] flex-wrap items-center justify-between gap-2 px-4 py-4 text-[11px] text-slate-500 sm:px-8 dark:text-[#78726E]">
          <span>Maple Partner Workspace · Confidential</span>
          <span>Direct collaboration channel</span>
        </div>
      </footer>
    </div>
  );
}
