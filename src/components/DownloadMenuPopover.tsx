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
  BETA_DOWNLOAD_NOTICE,
  DOWNLOAD_PLATFORMS,
  type DownloadPlatformId,
} from '../lib/downloadPlatforms';
import {AppleIcon, LinuxColorIcon, WindowsColorIcon} from './Icons';

interface DownloadMenuPopoverProps {
  anchorRef: RefObject<HTMLElement | null>;
  latestTag: string | null;
  onClose: () => void;
  onExternalAction: (type: ExternalLinkType) => void;
}

const MIN_MENU_WIDTH = 276;
const VIEWPORT_MARGIN = 12;

function RealSystemIcon({id}: {id: DownloadPlatformId}) {
  if (id === 'windows') {
    return <WindowsColorIcon className="h-[18px] w-[18px] shrink-0" />;
  }
  if (id === 'macos') {
    return (
      <AppleIcon className="h-[20px] w-[20px] shrink-0 text-[#1D1D1F]" />
    );
  }
  return <LinuxColorIcon className="h-[22px] w-[22px] shrink-0" />;
}

export function DownloadMenuPopover({
  anchorRef,
  latestTag: _latestTag,
  onClose,
  onExternalAction: _onExternalAction,
}: DownloadMenuPopoverProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [portalStyle, setPortalStyle] = useState<CSSProperties | null>(null);

  useLayoutEffect(() => {
    const updatePosition = () => {
      const el = anchorRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const maxWidth = window.innerWidth - VIEWPORT_MARGIN * 2;
      const width = Math.min(Math.max(rect.width, MIN_MENU_WIDTH), maxWidth);
      const rawLeft = rect.left + rect.width / 2 - width / 2;
      const clampedLeft = Math.max(
        VIEWPORT_MARGIN,
        Math.min(rawLeft, window.innerWidth - width - VIEWPORT_MARGIN),
      );
      setPortalStyle({
        position: 'fixed',
        top: rect.bottom + 6,
        left: clampedLeft,
        width,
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
      className="maple-dropdown-in z-[90] flex flex-col gap-0.5 rounded-xl border border-white/75 bg-white/60 p-1.5 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_18px_42px_rgba(15,23,42,0.16),inset_0_1px_0_rgba(255,255,255,0.92)] dark:border-white/70 dark:bg-white/68 dark:ring-white/25 dark:shadow-[0_20px_48px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.88)]"
    >
      {DOWNLOAD_PLATFORMS.map((platform) => {
        const isBeta = platform.status === 'beta_access';
        return (
          <div
            key={platform.id}
            role="menuitem"
            aria-disabled="true"
            title={isBeta ? undefined : `${platform.name} — Coming Soon`}
            className="flex w-full cursor-not-allowed items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-black/[0.05] dark:hover:bg-black/[0.06]"
          >
            <span className="flex min-w-0 items-center gap-2.5" title={isBeta ? BETA_DOWNLOAD_NOTICE : undefined}>
              <span className="flex h-6 w-6 shrink-0 items-center justify-center">
                <RealSystemIcon id={platform.id} />
              </span>
              <span className="truncate text-[14px] font-semibold text-slate-950">
                {platform.name}
              </span>
            </span>

            {isBeta ? (
              <span
                tabIndex={0}
                role="img"
                aria-label="Beta Testers"
                className="group/beta relative inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[#119256]/50"
              >
                <img
                  src="/assets/aistudio/image_7f367aa2.png"
                  alt="Beta Testers"
                  className="h-5 w-5 object-contain transition-transform duration-150 group-hover/beta:scale-110"
                  draggable={false}
                />
                <span
                  role="tooltip"
                  className="pointer-events-none invisible absolute bottom-full right-0 z-40 mb-1.5 whitespace-nowrap rounded-lg border border-slate-900/10 bg-slate-950 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-white opacity-0 shadow-lg transition-all duration-150 group-hover/beta:visible group-hover/beta:opacity-100 group-focus-visible/beta:visible group-focus-visible/beta:opacity-100 dark:border-white/15 dark:bg-black"
                >
                  Beta Testers
                </span>
              </span>
            ) : (
              <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md bg-slate-900/[0.1] px-2 py-0.5 text-[10.5px] font-semibold tracking-wide text-slate-800 uppercase">
                {platform.statusLabel}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
}
