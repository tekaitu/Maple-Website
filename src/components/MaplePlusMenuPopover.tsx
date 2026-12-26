import {
  BellOff,
  Clock,
  RefreshCw,
  SlidersHorizontal,
  SmilePlus,
  Sparkles,
} from 'lucide-react';
import {
  type CSSProperties,
  type RefObject,
  useLayoutEffect,
  useState,
} from 'react';
import {createPortal} from 'react-dom';
import {usePlatform} from '../context/PlatformContext';
import {MAPLE_PLUS_PLANS} from '../data/platformCatalog';
import {getMainSiteAbsoluteUrl} from '../lib/surface';
import {MaplePlusBadge} from './MaplePlusBadge';

interface MaplePlusMenuPopoverProps {
  onClose: () => void;
  anchorRef?: RefObject<HTMLElement | null>;
  className?: string;
}

const POPOVER_WIDTH = 304;
const VIEWPORT_MARGIN = 12;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

function formatRemainingTime(expiresAtIso: string | null | undefined): {
  headline: string;
  expiryDateLabel: string | null;
  progressPercent: number | null;
  expired: boolean;
} {
  if (!expiresAtIso) {
    return {
      headline: 'Active subscription',
      expiryDateLabel: null,
      progressPercent: null,
      expired: false,
    };
  }

  const expiresMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(expiresMs)) {
    return {
      headline: 'Active subscription',
      expiryDateLabel: null,
      progressPercent: null,
      expired: false,
    };
  }

  const expiryDateLabel = new Date(expiresMs).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const remainingMs = expiresMs - Date.now();
  if (remainingMs <= 0) {
    return {
      headline: 'Expired',
      expiryDateLabel,
      progressPercent: 0,
      expired: true,
    };
  }

  const totalDays = Math.floor(remainingMs / MS_PER_DAY);
  if (totalDays >= 30) {
    const months = Math.floor(totalDays / 30);
    const days = totalDays % 30;
    const monthPart = `${months} ${months === 1 ? 'month' : 'months'}`;
    const dayPart = days > 0 ? `, ${days} ${days === 1 ? 'day' : 'days'}` : '';
    return {
      headline: `${monthPart}${dayPart} left`,
      expiryDateLabel,
      progressPercent: null,
      expired: false,
    };
  }

  if (totalDays >= 1) {
    return {
      headline: `${totalDays} ${totalDays === 1 ? 'day' : 'days'} left`,
      expiryDateLabel,
      progressPercent: null,
      expired: false,
    };
  }

  const totalHours = Math.floor(remainingMs / MS_PER_HOUR);
  if (totalHours >= 1) {
    return {
      headline: `${totalHours} ${totalHours === 1 ? 'hour' : 'hours'} left`,
      expiryDateLabel,
      progressPercent: null,
      expired: false,
    };
  }

  return {
    headline: 'Less than 1 hour left',
    expiryDateLabel,
    progressPercent: null,
    expired: false,
  };
}

export function MaplePlusMenuPopover({
  onClose,
  anchorRef,
  className = '',
}: MaplePlusMenuPopoverProps) {
  const {
    account,
    openMaplePlusModal,
    openCustomStatusModal,
    navigate,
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

  const activePlan =
    MAPLE_PLUS_PLANS.find((plan) => plan.id === account?.maplePlusPlanId) ?? null;
  const remaining = formatRemainingTime(account?.maplePlusExpiresAtIso);

  let barWidthPct: number | null = remaining.progressPercent;
  if (barWidthPct === null && account?.maplePlusExpiresAtIso && activePlan) {
    const expiresMs = Date.parse(account.maplePlusExpiresAtIso);
    if (Number.isFinite(expiresMs)) {
      const planDurationMs = activePlan.months * 30.4375 * MS_PER_DAY;
      const pct = Math.max(4, Math.min(100, ((expiresMs - Date.now()) / planDurationMs) * 100));
      barWidthPct = Math.round(pct);
    }
  }

  const handleOpenPlanModal = () => {
    onClose();
    openMaplePlusModal();
  };

  const handleOpenCustomStatus = () => {
    onClose();
    openCustomStatusModal();
  };

  const handleManageAccount = () => {
    onClose();
    if (isStoreSurface || isSupportSurface || isPanelSurface) {
      window.location.assign(getMainSiteAbsoluteUrl('/account'));
      return;
    }
    navigate('account');
  };

  const glassSurfaceClass =
    'maple-popover-in overflow-hidden rounded-2xl border border-white/75 bg-white/58 p-4 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_22px_54px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.92)] dark:border-white/[0.16] dark:bg-[#19191D]/62 dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)]';

  const content = (
    <div
      role="menu"
      aria-label="Maple+ subscription menu"
      data-maple-popover="true"
      style={
        anchorRef
          ? (portalStyle ?? {visibility: 'hidden', position: 'fixed', top: 0, left: 0})
          : undefined
      }
      className={`${
        anchorRef
          ? 'z-[90]'
          : 'absolute top-[calc(100%+0.625rem)] right-0 z-[65] w-[304px]'
      } ${glassSurfaceClass} ${className}`}
    >
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2">
          <MaplePlusBadge sizeClassName="h-5 w-5" />
          <span className="font-display text-[17px] font-bold tracking-[-0.01em] text-slate-950 dark:text-[#F5F3F1]">
            Maple+
          </span>
        </div>
        <span className="inline-flex items-center rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold tracking-wider text-emerald-700 uppercase dark:text-emerald-300">
          {remaining.expired ? 'Expired' : 'Active'}
        </span>
      </div>

      <div className="mt-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.08] p-3 dark:border-amber-400/20 dark:bg-amber-500/[0.1]">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-200">
            <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Time remaining</span>
          </span>
          {activePlan && (
            <span className="font-medium text-amber-900/75 dark:text-amber-100/75">
              {activePlan.label}
            </span>
          )}
        </div>
        <p className="mt-1.5 font-display text-base font-extrabold tabular-nums text-slate-950 dark:text-white">
          {remaining.headline}
        </p>
        {remaining.expiryDateLabel && (
          <p className="mt-0.5 text-[11px] text-slate-600 dark:text-[#C4BDB6]">
            {remaining.expired ? 'Ended' : 'Renews / ends'} {remaining.expiryDateLabel}
          </p>
        )}
        {barWidthPct !== null && (
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-amber-900/12 dark:bg-white/12">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#E25303] to-amber-400 transition-all duration-300"
              style={{width: `${barWidthPct}%`}}
            />
          </div>
        )}
      </div>

      <div className="mt-3 ml-[10px] flex flex-col gap-0.5 border-l-2 border-[#E25303]/22 py-1 pl-3.5 dark:border-white/[0.14]">
        <button
          type="button"
          role="menuitem"
          onClick={handleOpenCustomStatus}
          className="group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14.5px] font-medium text-slate-900 transition-colors hover:bg-[#E25303]/[0.1] hover:text-[#C74602] dark:text-[#F0ECE8] dark:hover:bg-white/[0.1] dark:hover:text-white"
        >
          <SmilePlus
            className="h-[18px] w-[18px] shrink-0 text-slate-600 transition-colors group-hover:text-[#E25303] dark:text-[#B5AEA8] dark:group-hover:text-[#F09A5A]"
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1 truncate">Custom status</span>
          {account?.customStatus && (
            <span className="inline-flex max-w-[100px] items-center gap-1 rounded-full bg-slate-900/[0.06] px-2 py-0.5 text-[10.5px] font-semibold dark:bg-white/[0.1]">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full"
                style={{backgroundColor: account.customStatus.colorHex}}
              />
              <span className="truncate text-slate-700 dark:text-[#EAE6E2]">
                {account.customStatus.label}
              </span>
              {account.customStatus.muteNotifications && (
                <BellOff className="h-2.5 w-2.5 shrink-0 text-red-500 dark:text-red-400" aria-hidden="true" />
              )}
            </span>
          )}
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={handleOpenPlanModal}
          className="group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14.5px] font-medium text-slate-900 transition-colors hover:bg-[#E25303]/[0.1] hover:text-[#C74602] dark:text-[#F0ECE8] dark:hover:bg-white/[0.1] dark:hover:text-white"
        >
          <SlidersHorizontal
            className="h-[18px] w-[18px] shrink-0 text-slate-600 transition-colors group-hover:text-[#E25303] dark:text-[#B5AEA8] dark:group-hover:text-[#F09A5A]"
            aria-hidden="true"
          />
          <span className="whitespace-nowrap">Customize plan</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={handleOpenPlanModal}
          className="group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14.5px] font-medium text-slate-900 transition-colors hover:bg-[#E25303]/[0.1] hover:text-[#C74602] dark:text-[#F0ECE8] dark:hover:bg-white/[0.1] dark:hover:text-white"
        >
          <RefreshCw
            className="h-[18px] w-[18px] shrink-0 text-slate-600 transition-colors group-hover:text-[#E25303] dark:text-[#B5AEA8] dark:group-hover:text-[#F09A5A]"
            aria-hidden="true"
          />
          <span className="whitespace-nowrap">Change plan</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={handleManageAccount}
          className="group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14.5px] font-medium text-slate-900 transition-colors hover:bg-[#E25303]/[0.1] hover:text-[#C74602] dark:text-[#F0ECE8] dark:hover:bg-white/[0.1] dark:hover:text-white"
        >
          <Sparkles
            className="h-[18px] w-[18px] shrink-0 text-slate-600 transition-colors group-hover:text-[#E25303] dark:text-[#B5AEA8] dark:group-hover:text-[#F09A5A]"
            aria-hidden="true"
          />
          <span className="whitespace-nowrap">Account &amp; perks</span>
        </button>
      </div>
    </div>
  );

  if (anchorRef && typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
}
