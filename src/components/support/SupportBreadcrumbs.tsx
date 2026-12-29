import {ChevronRight} from 'lucide-react';

export interface SupportBreadcrumbItem {
  label: string;
  onClick?: () => void;
  href?: string;
}

interface SupportBreadcrumbsProps {
  items: SupportBreadcrumbItem[];
  className?: string;
}

/**
 * Accessible Help Center breadcrumb trail (`Support Home > Category > Article`)
 * so members can jump directly back to any parent section without dead-end "Back" buttons.
 */
export function SupportBreadcrumbs({items, className = ''}: SupportBreadcrumbsProps) {
  if (items.length === 0) return null;

  return (
    <nav aria-label="Breadcrumb" className={`min-w-0 ${className}`}>
      <ol className="flex flex-wrap items-center gap-y-1.5 text-[13px] leading-snug sm:text-sm">
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1;
          const isInteractive = !isLast && Boolean(item.onClick || item.href);
          return (
            <li key={`${item.label}-${idx}`} className="inline-flex min-w-0 items-center">
              {idx > 0 && (
                <ChevronRight
                  className="mx-2 h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-[#8E8782]"
                  aria-hidden="true"
                />
              )}
              {isInteractive ? (
                item.href && !item.onClick ? (
                  <a
                    href={item.href}
                    className="font-medium text-slate-700 underline decoration-slate-400/75 underline-offset-[4px] transition-colors hover:text-[#E25303] hover:decoration-[#E25303] dark:text-[#D9D4CF] dark:decoration-[#A5A09B]/65 dark:hover:text-[#F09A5A] dark:hover:decoration-[#F09A5A]"
                  >
                    {item.label}
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={item.onClick}
                    className="cursor-pointer text-left font-medium text-slate-700 underline decoration-slate-400/75 underline-offset-[4px] transition-colors hover:text-[#E25303] hover:decoration-[#E25303] dark:text-[#D9D4CF] dark:decoration-[#A5A09B]/65 dark:hover:text-[#F09A5A] dark:hover:decoration-[#F09A5A]"
                  >
                    {item.label}
                  </button>
                )
              ) : (
                <span
                  aria-current={isLast ? 'page' : undefined}
                  className={
                    isLast
                      ? 'max-w-[260px] truncate font-bold text-slate-950 sm:max-w-md dark:text-[#F5F3F1]'
                      : 'font-medium text-slate-600 dark:text-[#A5A09B]'
                  }
                  title={isLast ? item.label : undefined}
                >
                  {item.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
