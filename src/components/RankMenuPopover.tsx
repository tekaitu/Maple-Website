import {
  Crown,
  Headset,
  LayoutGrid,
  ShieldCheck,
  SlidersHorizontal,
  SmilePlus,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  type CSSProperties,
  type RefObject,
  useLayoutEffect,
  useState,
} from 'react';
import {createPortal} from 'react-dom';
import {usePlatform} from '../context/PlatformContext';
import {
  getMainSiteAbsoluteUrl,
  getPanelAbsoluteUrl,
  getSupportAbsoluteUrl,
  openMaplePlusSection,
} from '../lib/surface';
import {MaplePlusBadge} from './MaplePlusBadge';

interface RankMenuPopoverProps {
  roleLabel: string;
  roleColorHex: string;
  onClose: () => void;
  anchorRef?: RefObject<HTMLElement | null>;
  className?: string;
}

const POPOVER_WIDTH = 288;
const VIEWPORT_MARGIN = 12;

export function RankMenuPopover({
  roleLabel,
  roleColorHex,
  onClose,
  anchorRef,
  className = '',
}: RankMenuPopoverProps) {
  const {
    account,
    supportAccess,
    navigate,
    navigateDashboard,
    openMaplePlusModal,
    openCustomStatusModal,
    isStoreSurface,
    isSupportSurface,
    isPanelSurface,
  } = usePlatform();
  const [portalStyle, setPortalStyle] = useState<CSSProperties | null>(null);

  useLayoutEffect(() => {
    if (!anchorRef) return;
    const updatePosition = () => {
      const el = anchorRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const rawLeft = rect.right - POPOVER_WIDTH;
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

  const isExternalSubdomain = isStoreSurface || isSupportSurface || isPanelSurface;
  const isMaplePlusSubscriber = Boolean(account?.maplePlus || account?.maplePlusActive);
  const canOpenStaffPanel = Boolean(
    supportAccess.isAdminPanelEligible ||
      account?.role === 'admin' ||
      account?.role === 'staff' ||
      account?.role === 'moderator' ||
      account?.primaryRole?.isStaffRole ||
      account?.teamRole,
  );
  const canOpenSupportConsole = Boolean(
    supportAccess.isSupportStaff || supportAccess.isAdminPanelEligible || canOpenStaffPanel,
  );

  const handleOpenDashboard = () => {
    onClose();
    if (isExternalSubdomain) {
      window.location.assign(getMainSiteAbsoluteUrl('/dashboard/overview'));
      return;
    }
    navigateDashboard('overview');
  };

  const handleOpenTeam = () => {
    onClose();
    if (isExternalSubdomain) {
      window.location.assign(getMainSiteAbsoluteUrl('/team'));
      return;
    }
    navigate('team');
  };

  const handleOpenMaplePlus = () => {
    onClose();
    openMaplePlusModal();
  };

  const handleOpenCustomStatus = () => {
    onClose();
    openCustomStatusModal();
  };

  const rowClass =
    'group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14px] font-medium text-slate-900 transition-colors hover:bg-[#E25303]/[0.1] hover:text-[#C74602] dark:text-[#F0ECE8] dark:hover:bg-white/[0.1] dark:hover:text-white';
  const iconClass =
    'h-[18px] w-[18px] shrink-0 text-slate-600 transition-colors group-hover:text-[#E25303] dark:text-[#B5AEA8] dark:group-hover:text-[#F09A5A]';

  const glassSurfaceClass =
    'maple-popover-in overflow-hidden rounded-2xl border border-white/75 bg-white/62 p-3.5 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_22px_54px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.92)] dark:border-white/[0.16] dark:bg-[#19191D]/68 dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)]';

  const content = (
    <div
      role="menu"
      aria-label={`${roleLabel} rank options`}
      data-maple-popover="true"
      style={
        anchorRef
          ? (portalStyle ?? {visibility: 'hidden', position: 'fixed', top: 0, left: 0})
          : undefined
      }
      className={`${
        anchorRef
          ? 'z-[90]'
          : 'absolute top-[calc(100%+0.625rem)] right-0 z-[65] w-[288px]'
      } ${glassSurfaceClass} ${className}`}
    >
      <div className="flex items-center justify-between gap-2 px-1.5 pb-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="h-3 w-3 shrink-0 rounded-full ring-2 ring-white/80 dark:ring-white/20"
            style={{backgroundColor: roleColorHex}}
          />
          <span className="truncate font-display text-[16px] font-bold tracking-[-0.01em] text-slate-950 dark:text-[#F5F3F1]">
            {roleLabel}
          </span>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-900/10 bg-white/60 px-2 py-0.5 text-[10px] font-bold tracking-wider text-slate-600 uppercase dark:border-white/12 dark:bg-white/[0.08] dark:text-[#D2CCC6]">
          <Crown className="h-3 w-3 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
          <span>Rank</span>
        </span>
      </div>

      <div className="border-t border-slate-900/[0.08] pt-2 dark:border-white/[0.1]">
        {canOpenStaffPanel && (
          <div className="mb-1 flex flex-col gap-0.5">
            <p className="px-3 pb-1 text-[10px] font-bold tracking-wider text-slate-500 uppercase dark:text-[#A5A09B]">
              Staff Panels
            </p>
            <a
              role="menuitem"
              href={getPanelAbsoluteUrl('/')}
              onClick={onClose}
              className={rowClass}
            >
              <ShieldCheck className={iconClass} aria-hidden="true" />
              <span>Staff Panel</span>
            </a>

            {canOpenSupportConsole && (
              <a
                role="menuitem"
                href={getSupportAbsoluteUrl('/agent')}
                onClick={onClose}
                className={rowClass}
              >
                <Headset className={iconClass} aria-hidden="true" />
                <span>Support Console</span>
              </a>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={handleOpenTeam}
              className={rowClass}
            >
              <Users className={iconClass} aria-hidden="true" />
              <span>Team Roster</span>
            </button>
          </div>
        )}

        <div className={`${canOpenStaffPanel ? 'mt-1 border-t border-slate-900/[0.08] pt-1.5 dark:border-white/[0.1]' : ''} flex flex-col gap-0.5`}>
          <button
            type="button"
            role="menuitem"
            onClick={handleOpenDashboard}
            className={rowClass}
          >
            <LayoutGrid className={iconClass} aria-hidden="true" />
            <span>Dashboard</span>
          </button>

          {isMaplePlusSubscriber ? (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={handleOpenCustomStatus}
                className={rowClass}
              >
                <SmilePlus className={iconClass} aria-hidden="true" />
                <span>Custom status</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={handleOpenMaplePlus}
                className={rowClass}
              >
                <SlidersHorizontal className={iconClass} aria-hidden="true" />
                <span>Manage Maple+ plan</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onClose();
                openMaplePlusSection(navigate, {isSupportSurface, isPanelSurface});
              }}
              className={rowClass}
            >
              <MaplePlusBadge sizeClassName="h-4 w-4 shrink-0" />
              <span className="flex-1">Maple+ perks</span>
              <Sparkles className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  if (anchorRef && typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
}
