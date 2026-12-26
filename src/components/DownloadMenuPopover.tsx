import {Bug, Clock, Download} from 'lucide-react';
import {
  type CSSProperties,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {createPortal} from 'react-dom';
import type {ExternalLinkType} from '../config/site';
import {
  DOWNLOAD_PLATFORMS,
  type DownloadPlatformId,
} from '../lib/downloadPlatforms';
import {ActionLink} from './ActionLink';
import {AppleIcon, DiscordIcon, LinuxIcon, WindowsIcon} from './Icons';

interface DownloadMenuPopoverProps {
  anchorRef: RefObject<HTMLElement | null>;
  latestTag: string | null;
  onClose: () => void;
  onExternalAction: (type: ExternalLinkType) => void;
}

const POPOVER_MAX_WIDTH = 396;
const VIEWPORT_MARGIN = 12;

function PlatformGlyph({id}: {id: DownloadPlatformId}) {
  if (id === 'windows') {
    return <WindowsIcon className="h-4 w-4" />;
  }
  if (id === 'macos') {
    return <AppleIcon className="h-4 w-4" />;
  }
  return <LinuxIcon className="h-4 w-4" />;
}

export function DownloadMenuPopover({
  anchorRef,
  latestTag,
  onClose,
  onExternalAction,
}: DownloadMenuPopoverProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [portalStyle, setPortalStyle] = useState<CSSProperties | null>(null);
  const [openUpward, setOpenUpward] = useState(false);

  useLayoutEffect(() => {
    const updatePosition = () => {
      const el = anchorRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const width = Math.min(POPOVER_MAX_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2);
      const rawLeft = rect.left + rect.width / 2 - width / 2;
      const clampedLeft = Math.max(
        VIEWPORT_MARGIN,
        Math.min(rawLeft, window.innerWidth - width - VIEWPORT_MARGIN),
      );
      const estimatedHeight = menuRef.current?.offsetHeight ?? 316;
      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const shouldOpenUp = spaceBelow < estimatedHeight && rect.top > estimatedHeight + 16;
      setOpenUpward(shouldOpenUp);
      setPortalStyle({
        position: 'fixed',
        width,
        left: clampedLeft,
        top: shouldOpenUp ? undefined : rect.bottom + 12,
        bottom: shouldOpenUp ? window.innerHeight - rect.top + 12 : undefined,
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

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (menuRef.current?.contains(target) || anchorRef.current?.contains(target)) {
        return;
      }
      onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        anchorRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [anchorRef, onClose]);

  const glassSurfaceClass = `${
    openUpward ? 'maple-popover-in-up' : 'maple-popover-in'
  } z-[90] overflow-hidden rounded-2xl border border-white/80 bg-white/78 p-4 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_22px_54px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.92)] dark:border-white/[0.16] dark:bg-[#19191D]/78 dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)]`;

  const content = (
    <div
      id="hero-download-menu"
      ref={menuRef}
      role="menu"
      aria-label="Download platforms"
      data-maple-popover="true"
      style={
        portalStyle ?? {
          visibility: 'hidden',
          position: 'fixed',
          top: 0,
          left: 0,
        }
      }
      className={glassSurfaceClass}
    >
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2.5">
          <Download
            className="h-[19px] w-[19px] shrink-0 text-[#E25303] dark:text-[#F09A5A]"
            strokeWidth={2.2}
            aria-hidden="true"
          />
          <span className="font-display text-[17px] font-bold tracking-[-0.01em] text-slate-950 dark:text-[#F5F3F1]">
            Downloads
          </span>
        </div>
        {latestTag && (
          <span className="rounded-md bg-[#E25303]/12 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#C74602] dark:bg-[#E25303]/24 dark:text-[#F09A5A]">
            {latestTag}
          </span>
        )}
      </div>

      <div className="mt-2.5 ml-[10px] flex flex-col gap-1 border-l-2 border-[#E25303]/22 py-1 pl-3.5 dark:border-white/[0.14]">
        {DOWNLOAD_PLATFORMS.map((platform) => {
          const isBeta = platform.status === 'beta_access';
          return (
            <button
              key={platform.id}
              type="button"
              role="menuitem"
              disabled
              aria-disabled="true"
              className="flex w-full cursor-not-allowed items-start justify-between gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.05]"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <span
                  className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                    isBeta
                      ? 'border-[#E25303]/22 bg-[#FFF3EC] text-[#E25303] dark:border-[#E47735]/30 dark:bg-[#E25303]/20 dark:text-[#F09A5A]'
                      : 'border-slate-900/10 bg-slate-100/90 text-slate-600 dark:border-amber-400/25 dark:bg-amber-500/12 dark:text-amber-300'
                  }`}
                >
                  <PlatformGlyph id={platform.id} />
                </span>
                <div className="min-w-0">
                  <div className="text-[14.5px] font-semibold leading-tight text-slate-950 dark:text-[#F5F3F1]">
                    {platform.name}
                  </div>
                  <div className="mt-0.5 text-[11.5px] leading-snug text-slate-600 dark:text-[#B5AEA8]">
                    {platform.subtitle}
                  </div>
                </div>
              </div>

              <span
                className={`mt-0.5 inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-[10.5px] font-semibold tracking-wide uppercase ${
                  isBeta
                    ? 'border-red-500/25 bg-red-50 text-red-700 dark:border-red-400/35 dark:bg-red-950/55 dark:text-red-300'
                    : 'border-amber-500/28 bg-amber-50 text-amber-800 dark:border-amber-400/32 dark:bg-amber-950/55 dark:text-amber-200'
                }`}
              >
                {isBeta ? (
                  <Bug className="h-3 w-3 shrink-0" aria-hidden="true" />
                ) : (
                  <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                )}
                <span>{platform.statusLabel}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-2 border-t border-slate-900/[0.08] pt-2.5 dark:border-white/[0.1]">
        <ActionLink
          linkType="discord"
          onMissingLink={onExternalAction}
          onClick={onClose}
          className="flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-[#C74602] transition-colors hover:bg-[#E25303]/[0.1] dark:text-[#F09A5A] dark:hover:bg-white/[0.08]"
        >
          <DiscordIcon className="h-3.5 w-3.5 shrink-0" />
          <span>Beta access & OS updates on Discord</span>
        </ActionLink>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
}
