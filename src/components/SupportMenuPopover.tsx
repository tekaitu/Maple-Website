import {FilePlus2, Inbox, LifeBuoy} from 'lucide-react';
import {
  type CSSProperties,
  type RefObject,
  useLayoutEffect,
  useState,
} from 'react';
import {createPortal} from 'react-dom';
import {usePlatform} from '../context/PlatformContext';
import {getSupportAbsoluteUrl} from '../lib/surface';

export interface SupportNavItemConfig {
  subPath: '' | 'requests/new' | 'requests';
  label: string;
  icon: typeof LifeBuoy;
}

export const SUPPORT_NAV_ITEMS: SupportNavItemConfig[] = [
  {subPath: '', label: 'Help Center', icon: LifeBuoy},
  {subPath: 'requests/new', label: 'Submit a Support Request', icon: FilePlus2},
  {subPath: 'requests', label: 'My Requests', icon: Inbox},
];

interface SupportSubNavListProps {
  onSelect?: () => void;
  compact?: boolean;
}

/**
 * Vertical hairline-rail list matching DashboardMenuPopover:
 * Help Center, Submit a Support Request, My Requests.
 */
export function SupportSubNavList({
  onSelect,
  compact = false,
}: SupportSubNavListProps) {
  const {isSupportSurface, navigateSupport, route} = usePlatform();

  const handleSelect = (subPath: '' | 'requests/new' | 'requests') => {
    onSelect?.();
    if (isSupportSurface) {
      navigateSupport(subPath);
      return;
    }
    const targetPath = subPath ? `/${subPath}` : '/';
    window.location.assign(getSupportAbsoluteUrl(targetPath));
  };

  const isItemActive = (subPath: '' | 'requests/new' | 'requests') => {
    if (!isSupportSurface) return false;
    if (subPath === '') return route.supportView === 'home' || route.supportView === 'article';
    if (subPath === 'requests/new') return route.supportView === 'new_request';
    return route.supportView === 'my_requests' || route.supportView === 'request_detail';
  };

  return (
    <div
      className={`ml-[10px] flex flex-col gap-0.5 border-l-2 border-[#E25303]/22 pl-3.5 dark:border-white/[0.14] ${
        compact ? 'mt-1.5 py-0.5' : 'mt-2.5 py-1'
      }`}
    >
      {SUPPORT_NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = isItemActive(item.subPath);
        return (
          <button
            key={item.subPath || 'help-center'}
            type="button"
            role="menuitem"
            onClick={() => handleSelect(item.subPath)}
            className={`group flex w-full items-center gap-3 rounded-xl px-3 text-left font-medium transition-colors ${
              compact ? 'py-2 text-[14px]' : 'py-2.5 text-[14.5px]'
            } ${
              active
                ? 'bg-[#E25303]/14 text-[#C74602] dark:bg-[#E25303]/24 dark:text-[#F09A5A]'
                : 'text-slate-900 hover:bg-[#E25303]/[0.1] hover:text-[#C74602] dark:text-[#F0ECE8] dark:hover:bg-white/[0.1] dark:hover:text-white'
            }`}
          >
            <Icon
              className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                active
                  ? 'text-[#E25303] dark:text-[#F09A5A]'
                  : 'text-slate-600 group-hover:text-[#E25303] dark:text-[#B5AEA8] dark:group-hover:text-[#F09A5A]'
              }`}
              aria-hidden="true"
            />
            <span className={compact ? 'leading-snug' : 'whitespace-nowrap'}>
              {item.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

interface SupportMenuPopoverProps {
  onClose: () => void;
  anchorRef?: RefObject<HTMLElement | null>;
  className?: string;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}

const POPOVER_WIDTH = 304;
const VIEWPORT_MARGIN = 12;

export function SupportMenuPopover({
  onClose,
  anchorRef,
  className = '',
  onMouseEnter,
  onMouseLeave,
}: SupportMenuPopoverProps) {
  const [portalStyle, setPortalStyle] = useState<CSSProperties | null>(null);

  useLayoutEffect(() => {
    if (!anchorRef) return;
    const updatePosition = () => {
      const el = anchorRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const rawLeft = rect.left + rect.width / 2 - POPOVER_WIDTH / 2;
      const clampedLeft = Math.max(
        VIEWPORT_MARGIN,
        Math.min(rawLeft, window.innerWidth - POPOVER_WIDTH - VIEWPORT_MARGIN),
      );
      setPortalStyle({
        position: 'fixed',
        top: rect.bottom + 12,
        left: clampedLeft,
        width: POPOVER_WIDTH,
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
    'maple-popover-in overflow-hidden rounded-2xl border border-white/75 bg-white/58 p-4 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_22px_54px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.92)] dark:border-white/[0.16] dark:bg-[#19191D]/62 dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)]';

  const content = (
    <div
      role="menu"
      aria-label="Support menu"
      data-maple-popover="true"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={
        anchorRef
          ? (portalStyle ?? {visibility: 'hidden', position: 'fixed', top: 0, left: 0})
          : undefined
      }
      className={`${
        anchorRef
          ? 'z-[90]'
          : 'absolute top-[calc(100%+0.625rem)] left-1/2 z-[65] w-[304px] -translate-x-1/2'
      } ${glassSurfaceClass} ${className}`}
    >
      <div className="flex items-center gap-2.5 px-1">
        <LifeBuoy
          className="h-[20px] w-[20px] shrink-0 text-[#E25303] dark:text-[#F09A5A]"
          strokeWidth={2.2}
          aria-hidden="true"
        />
        <span className="font-display text-[17px] font-bold tracking-[-0.01em] text-slate-950 dark:text-[#F5F3F1]">
          Support
        </span>
      </div>

      <SupportSubNavList onSelect={onClose} />
    </div>
  );

  if (anchorRef && typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
}
