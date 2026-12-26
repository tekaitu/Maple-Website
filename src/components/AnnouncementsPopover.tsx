import {
  AlertTriangle,
  Bell,
  Calendar,
  ExternalLink,
  Megaphone,
  Sparkles,
  X,
} from 'lucide-react';
import {
  type CSSProperties,
  type RefObject,
  useLayoutEffect,
  useState,
} from 'react';
import {createPortal} from 'react-dom';
import {
  formatAnnouncementExpiry,
  isExternalAnnouncementUrl,
  type AnnouncementSeverity,
  type CommunityAnnouncementDto,
} from '../../shared/announcements';

interface AnnouncementsPopoverProps {
  announcements: CommunityAnnouncementDto[];
  loading: boolean;
  onClose: () => void;
  anchorRef?: RefObject<HTMLElement | null>;
}

const POPOVER_MAX_WIDTH = 392;
const VIEWPORT_MARGIN = 12;

function getSeverityMeta(severity: AnnouncementSeverity) {
  switch (severity) {
    case 'warning':
      return {
        label: 'Alert',
        icon: AlertTriangle,
        cardClass:
          'border-red-500/28 bg-red-500/[0.08] dark:border-red-400/28 dark:bg-red-500/[0.12]',
        badgeClass: 'text-red-700 dark:text-red-300',
        buttonClass:
          'bg-red-600 text-white hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-500',
      };
    case 'update':
      return {
        label: 'Update',
        icon: Sparkles,
        cardClass:
          'border-sky-500/24 bg-sky-500/[0.07] dark:border-sky-400/24 dark:bg-sky-500/[0.12]',
        badgeClass: 'text-sky-700 dark:text-sky-300',
        buttonClass:
          'bg-sky-600 text-white hover:bg-sky-700 dark:bg-sky-600 dark:hover:bg-sky-500',
      };
    case 'event':
      return {
        label: 'Event',
        icon: Calendar,
        cardClass:
          'border-amber-500/28 bg-amber-500/[0.09] dark:border-amber-400/25 dark:bg-amber-500/[0.12]',
        badgeClass: 'text-amber-800 dark:text-amber-300',
        buttonClass:
          'bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-600 dark:hover:bg-amber-500',
      };
    default:
      return {
        label: 'Info',
        icon: Megaphone,
        cardClass:
          'border-[#E25303]/22 bg-[#E25303]/[0.06] dark:border-[#E47735]/28 dark:bg-[#E25303]/[0.12]',
        badgeClass: 'text-[#C74602] dark:text-[#F09A5A]',
        buttonClass:
          'bg-[#E25303] text-white hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#E47735]',
      };
  }
}

function formatRelativeSentTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86_400);
  if (days < 7) return `${days}d ago`;
  return new Date(ms).toLocaleDateString();
}

/**
 * Portaled frosted-glass notifications popover anchored to the active Bell button.
 * Uses the exact same translucent backdrop-blur surface as DashboardMenuPopover & ProfileMenuPopover.
 */
export function AnnouncementsPopover({
  announcements,
  loading,
  onClose,
  anchorRef,
}: AnnouncementsPopoverProps) {
  const [portalStyle, setPortalStyle] = useState<CSSProperties | null>(null);

  useLayoutEffect(() => {
    if (!anchorRef) return;
    const updatePosition = () => {
      const el = anchorRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const width = Math.min(POPOVER_MAX_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2);
      const rawLeft = rect.right - width;
      const clampedLeft = Math.max(
        VIEWPORT_MARGIN,
        Math.min(rawLeft, window.innerWidth - width - VIEWPORT_MARGIN),
      );
      setPortalStyle({
        position: 'fixed',
        top: Math.min(rect.bottom + 12, window.innerHeight - 160),
        left: clampedLeft,
        width,
        maxHeight: Math.max(220, window.innerHeight - rect.bottom - 28),
      });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [anchorRef]);

  const glassSurfaceClass =
    'maple-popover-in flex flex-col overflow-hidden rounded-2xl border border-white/75 bg-white/58 p-4 text-slate-900 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_22px_54px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.92)] dark:border-white/[0.16] dark:bg-[#19191D]/62 dark:text-[#F5F3F1] dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)]';

  const content = (
    <div
      role="dialog"
      aria-label="Notifications"
      data-maple-popover="true"
      style={
        anchorRef
          ? (portalStyle ?? {visibility: 'hidden', position: 'fixed', top: 0, left: 0})
          : undefined
      }
      className={`${
        anchorRef ? 'z-[95]' : 'absolute top-[calc(100%+0.625rem)] right-0 z-[65] w-[384px]'
      } ${glassSurfaceClass}`}
    >
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-900/[0.08] pb-2.5 dark:border-white/[0.12]">
        <div className="flex items-center gap-2">
          <Bell
            className="h-4 w-4 text-[#E25303] dark:text-[#F09A5A]"
            strokeWidth={2.2}
            aria-hidden="true"
          />
          <span className="font-display text-sm font-bold tracking-tight text-slate-950 dark:text-[#F5F3F1]">
            Notifications
          </span>
          {announcements.length > 0 && (
            <span className="rounded-full bg-[#E25303]/14 px-2 py-0.5 font-mono text-[10px] font-bold text-[#C74602] dark:bg-[#E25303]/28 dark:text-[#F09A5A]">
              {announcements.length}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close notifications"
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-900/10 hover:text-slate-900 dark:text-[#B5AEA8] dark:hover:bg-white/12 dark:hover:text-white"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="mt-3 flex-1 overflow-y-auto pr-0.5">
        {loading && announcements.length === 0 ? (
          <div className="space-y-2.5 py-1">
            <div className="h-20 animate-pulse rounded-xl bg-slate-900/[0.06] dark:bg-white/[0.08]" />
          </div>
        ) : announcements.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-3 py-7 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900/[0.06] text-slate-500 dark:bg-white/[0.08] dark:text-[#B5AEA8]">
              <Bell className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="mt-2.5 text-sm font-semibold text-slate-900 dark:text-[#F5F3F1]">
              You&apos;re all caught up
            </p>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-[#B5AEA8]">
              No notifications right now.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {announcements.map((item) => {
              const meta = getSeverityMeta(item.severity);
              const Icon = meta.icon;
              const expiry = formatAnnouncementExpiry(item.expiresAt);
              const external = isExternalAnnouncementUrl(item.linkUrl);
              return (
                <article
                  key={item.id}
                  className={`rounded-xl border p-3.5 backdrop-blur-sm ${meta.cardClass}`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                    <span className={`inline-flex items-center gap-1.5 ${meta.badgeClass}`}>
                      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{meta.label}</span>
                    </span>
                    <span className="text-slate-500 dark:text-[#B5AEA8]">
                      {expiry && expiry !== 'Expired'
                        ? expiry
                        : formatRelativeSentTime(item.createdAt)}
                    </span>
                  </div>

                  <h4 className="mt-1.5 font-display text-[13px] font-bold text-slate-950 dark:text-[#F5F3F1]">
                    {item.title}
                  </h4>

                  <p className="mt-1 text-xs leading-relaxed whitespace-pre-wrap text-slate-700 dark:text-[#DCD6D0]">
                    {item.body}
                  </p>

                  {item.linkUrl && (
                    <div className="mt-2.5">
                      <a
                        href={item.linkUrl}
                        target={external ? '_blank' : undefined}
                        rel={external ? 'noopener noreferrer' : undefined}
                        onClick={() => onClose()}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold shadow-2xs transition-colors ${meta.buttonClass}`}
                      >
                        <span>{item.linkLabel || 'Learn more'}</span>
                        {external && <ExternalLink className="h-3 w-3 opacity-85" aria-hidden="true" />}
                      </a>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  if (anchorRef && typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
}
