import {AlertTriangle, Check, Menu, Moon, Sun, X} from 'lucide-react';
import {useEffect, useState, type ReactNode} from 'react';
import {MapleLogo} from '../CirrusLogo';
import {DashboardSnowLayer} from '../dashboard/DashboardSnowLayer';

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

/* Shared Dashboard-matched design-system utility classes for Partnerships Hub */
export const mpInputClass =
  'w-full rounded-xl border border-slate-900/[0.12] bg-white/95 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-[border-color,box-shadow,background-color] duration-150 focus:border-[#E25303] focus:outline-none focus:ring-2 focus:ring-[#E25303]/15 disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/[0.12] dark:bg-[#101015] dark:text-[#F5F5F7] dark:placeholder:text-[#78726E] dark:focus:border-[#FF8A45] dark:focus:ring-[#FF8A45]/20';

export const mpSelectClass =
  'w-full rounded-xl border border-slate-900/[0.12] bg-white/95 px-3 py-2 text-sm text-slate-900 transition-[border-color,box-shadow,background-color] duration-150 focus:border-[#E25303] focus:outline-none focus:ring-2 focus:ring-[#E25303]/15 disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/[0.12] dark:bg-[#101015] dark:text-[#F5F5F7] dark:focus:border-[#FF8A45] dark:focus:ring-[#FF8A45]/20';

export const mpBtnPrimary =
  'inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#E25303] px-4 text-sm font-semibold text-white shadow-[0_6px_18px_rgba(226,83,3,0.32),inset_0_1px_0_rgba(255,255,255,0.26)] transition-all duration-150 hover:bg-[#C74602] hover:shadow-[0_8px_22px_rgba(226,83,3,0.40),inset_0_1px_0_rgba(255,255,255,0.30)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap';

export const mpBtnSecondary =
  'inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-900/[0.12] bg-white/95 px-4 text-sm font-semibold text-slate-800 shadow-[0_2px_8px_rgba(15,23,42,0.06)] transition-all duration-150 hover:bg-white hover:border-[#E25303]/35 hover:text-[#C74602] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/30 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap dark:border-white/[0.12] dark:bg-[#191920] dark:text-[#F5F5F7] dark:hover:bg-[#22222A] dark:hover:border-white/[0.20]';

export const mpBtnGhost =
  'inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-slate-600 transition-colors duration-150 hover:bg-[#E25303]/[0.08] hover:text-[#C74602] whitespace-nowrap dark:text-zinc-400 dark:hover:bg-white/[0.07] dark:hover:text-white';

export const mpSurface =
  'maple-dash-surface maple-widget-snow-cap rounded-2xl border border-white/80 bg-white/[0.97] ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]';

export const mpSurfaceSubtle =
  'rounded-2xl border border-slate-900/[0.08] bg-slate-50/90 dark:border-white/[0.08] dark:bg-[#101015]/90';

/* Signature glowing square LED dot-matrix backdrop + Dashboard parallax snowfall */
export function PartnershipsMatrixBackdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
      {/* Base canvas matching Dashboard light winter sky & attached Staff Hub obsidian */}
      <div className="absolute inset-0 bg-gradient-to-b from-[#DCE7F4] via-[#E9EFF6] to-[#F5EAE2] dark:bg-[#080605] dark:bg-none" />
      {/* Glowing terracotta/amber radial light field */}
      <div className="maple-matrix-glow absolute inset-0" />
      {/* Crisp repeating square LED matrix mask cutting the glow into glowing pixels */}
      <div className="maple-matrix-mask absolute inset-0 opacity-55 dark:opacity-95" />
      {/* Soft edge vignette fading dots smoothly to dark obsidian / cool sky at edges */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,rgba(220,231,244,0.78)_100%)] dark:bg-[radial-gradient(ellipse_at_center,transparent_36%,rgba(8,6,5,0.52)_80%,rgba(8,6,5,0.88)_100%)]" />
      {/* Maple Dashboard parallax snow canvas drifting gently over the matrix */}
      <DashboardSnowLayer />
    </div>
  );
}

/* Minimal centered floating gate card inspired by the attached Staff Hub login card */
export function MapleGateCard({
  title,
  description,
  footnote,
  icon,
  action,
  isDark,
  onToggleTheme,
}: {
  title: string;
  description: string;
  footnote?: string;
  icon?: ReactNode;
  action?: ReactNode;
  isDark?: boolean;
  onToggleTheme?: () => void;
}) {
  return (
    <div className="relative isolate flex min-h-screen items-center justify-center overflow-x-clip px-4 py-12">
      <PartnershipsMatrixBackdrop />
      {onToggleTheme && typeof isDark === 'boolean' && (
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          className="fixed right-5 top-5 z-20 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-900/[0.10] bg-white/85 text-slate-700 shadow-sm backdrop-blur-md transition-colors hover:bg-white dark:border-white/[0.12] dark:bg-[#141418]/90 dark:text-zinc-200 dark:hover:bg-[#1D1D24]"
        >
          {isDark ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
        </button>
      )}
      <div className="maple-hub-enter maple-dash-surface maple-widget-snow-cap relative z-10 w-full max-w-[420px] rounded-2xl border border-white/85 bg-white/[0.95] p-8 text-center ring-1 ring-slate-900/[0.08] backdrop-blur-xl sm:p-10 dark:border-white/[0.12] dark:bg-[#0E0E10]/[0.96] dark:ring-white/[0.04]">
        {/* Circular ringed dot emblem mirroring the attached Staff Hub card */}
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border-2 border-slate-900/[0.14] bg-white shadow-sm dark:border-white/[0.78] dark:bg-[#101013]">
          {icon ?? (
            <span
              aria-hidden="true"
              className="maple-dot-emblem-core h-3.5 w-3.5 rounded-full bg-[#E25303] dark:bg-[#F26612]"
            />
          )}
        </div>
        <h1 className="mt-6 font-display text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
          {title}
        </h1>
        <p className="mx-auto mt-2.5 max-w-[34ch] text-sm leading-relaxed text-slate-600 dark:text-zinc-400">
          {description}
        </p>
        {action && <div className="mt-7 flex justify-center">{action}</div>}
        {footnote && (
          <p className="mt-5 text-xs text-slate-500 dark:text-zinc-500">
            {footnote}
          </p>
        )}
      </div>
    </div>
  );
}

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
    <div className="maple-widget-enter flex flex-wrap items-end justify-between gap-4 border-b border-slate-900/[0.10] pb-5 dark:border-white/[0.10]">
      <div className="min-w-0 max-w-2xl">
        {eyebrow && (
          <div className="mb-1.5 inline-flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#C74602] dark:text-[#FF9E66]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#E25303] dark:bg-[#FF8A45]" aria-hidden="true" />
            <span>{eyebrow}</span>
          </div>
        )}
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-950 text-balance sm:text-3xl dark:text-white dark:drop-shadow-[0_2px_14px_rgba(0,0,0,0.85)]">
          {title}
        </h1>
        {description && (
          <p className="mt-1.5 text-sm leading-relaxed text-slate-700 dark:text-zinc-200/90 dark:drop-shadow-[0_1px_10px_rgba(0,0,0,0.95)]">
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
                    className={`group flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-[13px] font-semibold transition-all duration-150 whitespace-nowrap ${
                      active
                        ? 'bg-[#E25303] text-white shadow-[0_6px_18px_rgba(226,83,3,0.34),inset_0_1px_0_rgba(255,255,255,0.28)] dark:bg-[#E25303] dark:shadow-[0_6px_18px_rgba(226,83,3,0.28),inset_0_1px_0_rgba(255,255,255,0.22)]'
                        : 'text-slate-700 hover:bg-[#E25303]/[0.09] hover:text-[#C74602] dark:text-zinc-300 dark:hover:bg-white/[0.07] dark:hover:text-white'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`shrink-0 transition-transform duration-200 group-hover:scale-110 ${
                          active
                            ? 'text-white'
                            : 'text-slate-400 group-hover:text-[#E25303] dark:text-zinc-500 dark:group-hover:text-[#FF9E66]'
                        }`}
                      >
                        {item.icon}
                      </span>
                      <span className="truncate">{item.label}</span>
                    </span>
                    {typeof item.count === 'number' && item.count > 0 && (
                      <span
                        className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums ${
                          active
                            ? 'bg-white/25 text-white'
                            : item.attention
                              ? 'bg-[#E25303]/12 text-[#C74602] dark:bg-[#E25303]/22 dark:text-[#FF9E66]'
                              : 'text-slate-400 dark:text-zinc-500'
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
      className="relative isolate min-h-screen overflow-x-clip text-slate-900 transition-colors duration-150 dark:text-[#F5F5F7]"
    >
      <PartnershipsMatrixBackdrop />

      {/* Frosted Top Command Bar */}
      <header className="sticky top-0 z-40 h-14 border-b border-slate-900/[0.08] bg-white/80 backdrop-blur-xl dark:border-white/[0.09] dark:bg-[#0D0D10]/82">
        <div className="flex h-full items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-900/[0.10] bg-white/80 text-slate-700 hover:bg-white lg:hidden dark:border-white/[0.12] dark:bg-[#141418] dark:text-zinc-300 dark:hover:bg-[#1D1D24]"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <div className="flex shrink-0 items-center gap-2.5 whitespace-nowrap">
              <MapleLogo size="sm" />
              <span className="font-display text-sm font-bold tracking-tight text-slate-950 dark:text-[#F5F5F7]">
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
              <span className="truncate text-slate-500 dark:text-zinc-400">{portalLabel}</span>
              <span className="text-slate-300 dark:text-zinc-600" aria-hidden="true">
                /
              </span>
              <span className="truncate font-semibold text-slate-900 dark:text-white">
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
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-transparent text-slate-600 transition-colors hover:border-slate-900/[0.08] hover:bg-white/80 hover:text-slate-950 dark:text-zinc-400 dark:hover:border-white/[0.10] dark:hover:bg-white/[0.08] dark:hover:text-white"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      <div className="relative z-10 flex min-h-[calc(100vh-3.5rem)]">
        {/* Desktop Floating Frosted Sidebar */}
        <aside className="hidden w-[256px] shrink-0 flex-col border-r border-slate-900/[0.08] bg-white/75 backdrop-blur-xl dark:border-white/[0.08] dark:bg-[#0E0E12]/78 lg:flex">
          {(contextTitle || contextSubtitle) && (
            <div className="border-b border-slate-900/[0.07] px-5 py-4 dark:border-white/[0.07]">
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
        <main className="min-w-0 flex-1 overflow-x-clip px-4 py-7 sm:px-7 lg:px-10 lg:py-9">
          <div key={activeNavId} className="maple-hub-enter mx-auto w-full max-w-[1320px]">
            {children}
          </div>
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
      className="relative isolate flex min-h-screen flex-col overflow-x-clip text-slate-900 transition-colors duration-150 dark:text-[#F5F5F7]"
    >
      <PartnershipsMatrixBackdrop />

      {/* Executive Dossier Masthead */}
      <header className="sticky top-0 z-40 border-b border-slate-900/[0.08] bg-white/80 backdrop-blur-xl dark:border-white/[0.09] dark:bg-[#0D0D10]/82">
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

        {/* Dashboard-matched Pill Chapter Navigation Strip */}
        <nav aria-label="Invitation Dossier Sections" className="pb-3 pt-0.5">
          <div className="mx-auto w-full max-w-[1160px] px-4 sm:px-8">
            <div className="maple-dash-surface maple-widget-snow-cap flex items-center gap-1 overflow-x-auto rounded-2xl border border-white/80 bg-white/[0.95] p-1.5 ring-1 ring-slate-900/[0.08] [scrollbar-width:none] dark:border-white/[0.11] dark:bg-[#141419]/[0.98] dark:ring-white/[0.04] [&::-webkit-scrollbar]:hidden">
              {chapters.map((ch) => {
                const active = ch.id === activeChapterId;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    disabled={ch.disabled}
                    onClick={() => onSelectChapter(ch.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-[13px] font-semibold transition-all duration-150 whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40 ${
                      active
                        ? 'bg-[#E25303] text-white shadow-[0_6px_18px_rgba(226,83,3,0.34),inset_0_1px_0_rgba(255,255,255,0.28)]'
                        : 'text-slate-700 hover:bg-[#E25303]/[0.09] hover:text-[#C74602] dark:text-zinc-300 dark:hover:bg-white/[0.07] dark:hover:text-white'
                    }`}
                  >
                    <span
                      className={`font-mono text-[10px] tabular-nums ${
                        active ? 'text-white/90' : 'text-slate-400 dark:text-zinc-500'
                      }`}
                    >
                      {ch.completed ? (
                        <Check
                          className={`inline h-3 w-3 ${active ? 'text-white' : 'text-emerald-600 dark:text-emerald-400'}`}
                          aria-hidden="true"
                        />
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
          </div>
        </nav>
      </header>

      {/* Editorial Reading Canvas */}
      <main
        key={activeChapterId}
        className="maple-hub-enter relative z-10 mx-auto w-full max-w-[1160px] flex-1 px-4 py-8 sm:px-8 sm:py-11"
      >
        {children}
      </main>

      {/* Quiet Confidential Colophon */}
      <footer className="relative z-10 border-t border-slate-900/[0.07] bg-white/50 backdrop-blur-md dark:border-white/[0.07] dark:bg-[#0C0C10]/60">
        <div className="mx-auto flex w-full max-w-[1160px] flex-wrap items-center justify-between gap-2 px-4 py-5 text-[11px] text-slate-600 sm:px-8 dark:text-zinc-500">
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
      className="relative isolate flex min-h-screen flex-col overflow-x-clip text-slate-900 transition-colors duration-150 dark:text-[#F5F5F7]"
    >
      <PartnershipsMatrixBackdrop />

      {/* Top Product Chrome */}
      <header className="sticky top-0 z-40 border-b border-slate-900/[0.08] bg-white/80 backdrop-blur-xl dark:border-white/[0.09] dark:bg-[#0D0D10]/82">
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

        {/* Dashboard-matched Pill Section Tabs */}
        <nav aria-label="Workspace Sections" className="pb-3 pt-2">
          <div className="mx-auto w-full max-w-[1240px] px-4 sm:px-8">
            <div className="maple-dash-surface maple-widget-snow-cap flex items-center gap-1 overflow-x-auto rounded-2xl border border-white/80 bg-white/[0.95] p-1.5 ring-1 ring-slate-900/[0.08] [scrollbar-width:none] dark:border-white/[0.11] dark:bg-[#141419]/[0.98] dark:ring-white/[0.04] [&::-webkit-scrollbar]:hidden">
              {navItems.map((item) => {
                const active = item.id === activeNavId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectNav(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-[13px] font-semibold transition-all duration-150 whitespace-nowrap ${
                      active
                        ? 'bg-[#E25303] text-white shadow-[0_6px_18px_rgba(226,83,3,0.34),inset_0_1px_0_rgba(255,255,255,0.28)]'
                        : 'text-slate-700 hover:bg-[#E25303]/[0.09] hover:text-[#C74602] dark:text-zinc-300 dark:hover:bg-white/[0.07] dark:hover:text-white'
                    }`}
                  >
                    <span className={active ? 'text-white' : 'text-slate-400 dark:text-zinc-500'}>
                      {item.icon}
                    </span>
                    <span>{item.label}</span>
                    {typeof item.count === 'number' && item.count > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums ${
                          active
                            ? 'bg-white/25 text-white'
                            : 'bg-[#E25303]/12 text-[#C74602] dark:bg-[#E25303]/22 dark:text-[#FF9E66]'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </nav>
      </header>

      <main
        key={activeNavId}
        className="maple-hub-enter relative z-10 mx-auto w-full max-w-[1240px] flex-1 px-4 py-7 sm:px-8 sm:py-9"
      >
        {children}
      </main>

      <footer className="relative z-10 border-t border-slate-900/[0.07] bg-white/50 backdrop-blur-md dark:border-white/[0.07] dark:bg-[#0C0C10]/60">
        <div className="mx-auto flex w-full max-w-[1240px] flex-wrap items-center justify-between gap-2 px-4 py-4 text-[11px] text-slate-600 sm:px-8 dark:text-zinc-500">
          <span>Maple Partner Workspace · Confidential</span>
          <span>Direct collaboration channel</span>
        </div>
      </footer>
    </div>
  );
}
