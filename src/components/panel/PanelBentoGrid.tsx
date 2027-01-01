import {ChevronRight} from 'lucide-react';
import type {ComponentType, ReactNode} from 'react';

interface BentoGridProps {
  children: ReactNode;
  className?: string;
  'aria-label'?: string;
}

/**
 * Asymmetric 12-column Bento Grid container built directly on Maple design tokens.
 */
export function BentoGrid({
  children,
  className = '',
  'aria-label': ariaLabel,
}: BentoGridProps) {
  return (
    <div
      aria-label={ariaLabel}
      className={`grid grid-cols-1 gap-4 md:grid-cols-12 ${className}`.trim()}
    >
      {children}
    </div>
  );
}

interface BentoCardProps {
  children: ReactNode;
  className?: string;
  accentTop?: boolean;
  as?: 'section' | 'article' | 'div';
  'aria-label'?: string;
}

/**
 * Single-elevation Bento surface with Maple hairline borders and reduced-motion-safe hover polish.
 */
export function BentoCard({
  children,
  className = '',
  accentTop = false,
  as = 'section',
  'aria-label': ariaLabel,
}: BentoCardProps) {
  const Tag = as;
  return (
    <Tag
      aria-label={ariaLabel}
      className={`group/bento relative flex flex-col overflow-hidden rounded-[var(--maple-web-radius-panel)] border border-[color:var(--maple-web-light-border)] bg-[color:var(--maple-web-light-surface)]/95 p-5 transition-[border-color,box-shadow] duration-200 ease-[var(--maple-web-motion-ease)] hover:border-[#E25303]/30 hover:shadow-[0_10px_28px_rgba(15,23,42,0.06)] motion-reduce:transition-none dark:border-[color:var(--maple-web-dark-border)] dark:bg-[color:var(--maple-web-dark-surface)]/95 dark:hover:border-[#E47735]/35 dark:hover:shadow-[0_14px_34px_rgba(0,0,0,0.42)] ${className}`.trim()}
    >
      {accentTop && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-[#E25303]/60 via-[#FF7B33]/40 to-transparent dark:from-[#E47735]/70 dark:via-[#C65A24]/35 dark:to-transparent"
        />
      )}
      {children}
    </Tag>
  );
}

interface BentoCardHeaderProps {
  icon: ComponentType<{className?: string}>;
  category: string;
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  rightSlot?: ReactNode;
}

export function BentoCardHeader({
  icon: Icon,
  category,
  title,
  actionLabel,
  onAction,
  rightSlot,
}: BentoCardHeaderProps) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-[color:var(--maple-web-light-border)] bg-[color:var(--maple-web-light-surface-elevated)] text-[#E25303] dark:border-[color:var(--maple-web-dark-border)] dark:bg-[color:var(--maple-web-dark-surface-elevated)] dark:text-[#F09A5A]">
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500 dark:text-[#A5A09B]">
            {category}
          </p>
          <h2 className="truncate font-display text-sm font-bold tracking-tight text-slate-950 dark:text-[#F5F3F1]">
            {title}
          </h2>
        </div>
      </div>

      {rightSlot ?? (
        actionLabel && onAction ? (
          <button
            type="button"
            onClick={onAction}
            className="inline-flex shrink-0 items-center gap-1 rounded-[10px] px-2 py-1 text-xs font-semibold text-[#E25303] transition-colors hover:bg-[#E25303]/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 motion-reduce:transition-none dark:text-[#F09A5A] dark:hover:bg-[#E47735]/[0.14]"
          >
            <span>{actionLabel}</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : null
      )}
    </div>
  );
}

interface BentoMetricProps {
  label: string;
  value: string | number;
  sublabel?: string;
  accent?: boolean;
  size?: 'hero' | 'default';
}

export function BentoMetric({
  label,
  value,
  sublabel,
  accent = false,
  size = 'default',
}: BentoMetricProps) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">{label}</p>
      <p
        className={`mt-1 font-mono font-extrabold tracking-tight tabular-nums ${
          size === 'hero' ? 'text-2xl sm:text-[28px] leading-tight' : 'text-xl leading-tight'
        } ${
          accent
            ? 'text-[#E25303] dark:text-[#F09A5A]'
            : 'text-slate-950 dark:text-[#F5F3F1]'
        }`}
      >
        {value}
      </p>
      {sublabel && (
        <p className="mt-1 text-xs text-slate-500 dark:text-[#A5A09B]">{sublabel}</p>
      )}
    </div>
  );
}

interface BentoLinkRowProps {
  icon: ComponentType<{className?: string}>;
  label: string;
  meta?: string;
  onClick: () => void;
}

export function BentoLinkRow({icon: Icon, label, meta, onClick}: BentoLinkRowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-2 text-left text-xs font-semibold text-slate-700 transition-colors hover:bg-[color:var(--maple-web-light-surface-elevated)] hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 motion-reduce:transition-none dark:text-[#D2CCC6] dark:hover:bg-[color:var(--maple-web-dark-surface-elevated)] dark:hover:text-white"
    >
      <span className="flex min-w-0 items-center gap-2">
        <Icon className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-[#8E8882]" />
        <span className="truncate">{label}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] font-medium tabular-nums text-slate-500 dark:text-[#A5A09B]">
        {meta && <span>{meta}</span>}
        <ChevronRight className="h-3.5 w-3.5 text-slate-400 dark:text-[#7A746E]" aria-hidden="true" />
      </span>
    </button>
  );
}

interface BentoKeyValueRowProps {
  label: string;
  value: string | number;
  tone?: 'default' | 'accent' | 'danger' | 'success';
}

export function BentoKeyValueRow({label, value, tone = 'default'}: BentoKeyValueRowProps) {
  const toneClass =
    tone === 'accent'
      ? 'text-[#E25303] dark:text-[#F09A5A]'
      : tone === 'danger'
        ? 'text-red-700 dark:text-red-300'
        : tone === 'success'
          ? 'text-emerald-700 dark:text-emerald-300'
          : 'text-slate-950 dark:text-[#F5F3F1]';

  return (
    <div className="flex items-center justify-between gap-3 py-1.5 text-xs">
      <span className="truncate text-slate-600 dark:text-[#A5A09B]">{label}</span>
      <span className={`shrink-0 font-mono font-bold tabular-nums ${toneClass}`}>{value}</span>
    </div>
  );
}
