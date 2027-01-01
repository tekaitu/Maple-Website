import {ChevronRight} from 'lucide-react';
import type {ReactNode} from 'react';

interface PanelSurfaceProps {
  children: ReactNode;
  className?: string;
  as?: 'section' | 'article' | 'div';
  'aria-label'?: string;
}

/**
 * Single-elevation Maple Panel surface using crisp hairline boundaries without nested card chrome.
 */
export function PanelSurface({
  children,
  className = '',
  as = 'section',
  'aria-label': ariaLabel,
}: PanelSurfaceProps) {
  const Tag = as;
  return (
    <Tag
      aria-label={ariaLabel}
      className={`rounded-xl border border-slate-900/[0.08] bg-white dark:border-white/[0.09] dark:bg-[#141417] ${className}`.trim()}
    >
      {children}
    </Tag>
  );
}

interface PanelSectionHeaderProps {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  rightSlot?: ReactNode;
}

/**
 * Calm editorial section header using sentence-case typography and neutral affordances.
 */
export function PanelSectionHeader({
  title,
  description,
  actionLabel,
  onAction,
  rightSlot,
}: PanelSectionHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        <h2 className="font-display text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
          {title}
        </h2>
        {description && (
          <p className="mt-0.5 text-xs text-slate-500 dark:text-[#9A948E]">{description}</p>
        )}
      </div>

      {rightSlot ?? (
        actionLabel && onAction ? (
          <button
            type="button"
            onClick={onAction}
            className="inline-flex shrink-0 items-center gap-0.5 rounded-lg px-2 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-900/[0.04] hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 motion-reduce:transition-none dark:text-[#A5A09B] dark:hover:bg-white/[0.06] dark:hover:text-[#F5F3F1]"
          >
            <span>{actionLabel}</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : null
      )}
    </div>
  );
}

interface BentoGridProps {
  children: ReactNode;
  className?: string;
  'aria-label'?: string;
}

/**
 * Responsive 12-column grid container preserving clean editorial proportions.
 */
export function BentoGrid({
  children,
  className = '',
  'aria-label': ariaLabel,
}: BentoGridProps) {
  return (
    <div
      aria-label={ariaLabel}
      className={`grid grid-cols-1 gap-5 xl:grid-cols-12 ${className}`.trim()}
    >
      {children}
    </div>
  );
}
