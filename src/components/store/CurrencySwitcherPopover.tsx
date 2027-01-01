import * as FlagIcons from 'country-flag-icons/react/3x2';
import {ChevronDown} from 'lucide-react';
import {
  type CSSProperties,
  type ComponentType,
  type SVGProps,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {createPortal} from 'react-dom';
import {
  OTHER_STORE_CURRENCIES,
  POPULAR_STORE_CURRENCIES,
  type StoreCurrencyInfo,
} from '../../../shared/currencies';
import {useStoreCurrency} from '../../context/StoreCurrencyContext';

type FlagSvgComponent = ComponentType<SVGProps<SVGSVGElement> & {title?: string}>;
const FLAG_COMPONENTS = FlagIcons as unknown as Record<string, FlagSvgComponent | undefined>;

const POPOVER_WIDTH = 240;
const VIEWPORT_MARGIN = 12;

export function CurrencyFlag({
  flagCode,
  label,
  className = 'inline-block h-[14px] w-[20px] shrink-0 overflow-hidden rounded-[2px] ring-1 ring-black/10 dark:ring-white/15',
}: {
  flagCode: string;
  label: string;
  className?: string;
}) {
  const FlagComponent = FLAG_COMPONENTS[flagCode];
  if (!FlagComponent) return null;
  return <FlagComponent aria-label={label} aria-hidden="true" className={className} />;
}

interface CurrencySwitcherPopoverProps {
  onOpenPopover?: () => void;
  closeSignal?: number;
  variant?: 'header' | 'toolbar';
}

export function CurrencySwitcherPopover({
  onOpenPopover,
  closeSignal = 0,
  variant = 'header',
}: CurrencySwitcherPopoverProps) {
  const {currency, currencyInfo, setCurrency} = useStoreCurrency();
  const [open, setOpen] = useState(false);
  const [portalStyle, setPortalStyle] = useState<CSSProperties | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (closeSignal > 0) setOpen(false);
  }, [closeSignal]);

  useLayoutEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      const el = triggerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const rawLeft = rect.right - POPOVER_WIDTH;
      const clampedLeft = Math.max(
        VIEWPORT_MARGIN,
        Math.min(rawLeft, window.innerWidth - POPOVER_WIDTH - VIEWPORT_MARGIN),
      );
      setPortalStyle({
        position: 'fixed',
        top: rect.bottom + 8,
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
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const renderItem = (item: StoreCurrencyInfo) => {
    const active = item.code === currency;
    return (
      <button
        key={item.code}
        type="button"
        role="option"
        aria-selected={active}
        onClick={() => {
          setCurrency(item.code);
          setOpen(false);
        }}
        className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-semibold tracking-wide transition-colors ${
          active
            ? 'bg-slate-900/[0.09] text-slate-950 dark:bg-white/[0.15] dark:text-white'
            : 'text-slate-800 hover:bg-slate-900/[0.06] hover:text-slate-950 dark:text-[#F0ECE7] dark:hover:bg-white/[0.1] dark:hover:text-white'
        }`}
      >
        <CurrencyFlag flagCode={item.flagCode} label={item.label} />
        <span className="font-mono tabular-nums">{item.code}</span>
      </button>
    );
  };

  const menu =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label="Select store currency"
            data-maple-popover="true"
            style={
              portalStyle ?? {
                visibility: 'hidden',
                position: 'fixed',
                top: 0,
                left: 0,
                width: POPOVER_WIDTH,
              }
            }
            className="maple-popover-in z-[90] rounded-2xl border border-white/80 bg-white/95 p-2 text-slate-900 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_22px_54px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.95)] dark:border-white/[0.16] dark:bg-[#19191D]/95 dark:text-[#F5F3F1] dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.14)]"
          >
            <div role="group" aria-label="Popular currencies">
              <p className="px-2.5 pb-1 pt-0.5 text-[10px] font-semibold tracking-wider text-slate-500 uppercase dark:text-[#9A948E]">
                Popular
              </p>
              <div className="grid grid-cols-2 gap-0.5">
                {POPULAR_STORE_CURRENCIES.map(renderItem)}
              </div>
            </div>
            <div className="my-2 border-t border-slate-900/[0.08] dark:border-white/[0.1]" />
            <div role="group" aria-label="All currencies">
              <p className="px-2.5 pb-1 text-[10px] font-semibold tracking-wider text-slate-500 uppercase dark:text-[#9A948E]">
                All Currencies
              </p>
              <div className="grid grid-cols-2 gap-0.5">
                {OTHER_STORE_CURRENCIES.map(renderItem)}
              </div>
            </div>
          </div>,
          document.body,
        )
      : null;

  const isToolbar = variant === 'toolbar';

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) onOpenPopover?.();
        }}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={`Change currency (currently ${currency})`}
        title={`Currency: ${currencyInfo.label} (${currency})`}
        className={
          isToolbar
            ? `inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl border px-3 text-xs font-semibold transition-colors ${
                open
                  ? 'border-[#E25303]/45 bg-white text-slate-950 dark:border-white/25 dark:bg-[#202026] dark:text-white'
                  : 'border-slate-900/[0.12] bg-white/[0.95] text-slate-800 hover:border-slate-900/25 hover:bg-white dark:border-white/[0.12] dark:bg-[#17171B]/[0.95] dark:text-[#F0ECE7] dark:hover:border-white/22 dark:hover:bg-[#1E1E24]'
              }`
            : `inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-colors ${
                open
                  ? 'bg-slate-900/[0.08] text-slate-950 dark:bg-white/[0.12] dark:text-white'
                  : 'text-slate-700 hover:bg-slate-900/[0.06] hover:text-slate-950 dark:text-[#C4BDB6] dark:hover:bg-white/[0.08] dark:hover:text-white'
              }`
        }
      >
        <CurrencyFlag
          flagCode={currencyInfo.flagCode}
          label={currencyInfo.label}
          className={
            isToolbar
              ? 'inline-block h-[13px] w-[19px] shrink-0 overflow-hidden rounded-[2px] ring-1 ring-black/15 dark:ring-white/20'
              : 'inline-block h-[14px] w-[20px] shrink-0 overflow-hidden rounded-[2px] ring-1 ring-black/15 dark:ring-white/20'
          }
        />
        {isToolbar ? (
          <>
            <span>
              Currency:{' '}
              <span className="font-mono font-bold tabular-nums">{currency}</span>
            </span>
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 opacity-70 transition-transform ${open ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </>
        ) : (
          <span className="hidden font-mono text-[11px] font-bold tracking-tight tabular-nums sm:inline">
            {currency}
          </span>
        )}
      </button>

      {menu}
    </div>
  );
}
