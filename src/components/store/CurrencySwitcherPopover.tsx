import * as FlagIcons from 'country-flag-icons/react/3x2';
import {Globe} from 'lucide-react';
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
  STORE_CURRENCY_LEFT_COLUMN,
  STORE_CURRENCY_RIGHT_COLUMN,
  type StoreCurrencyInfo,
} from '../../../shared/currencies';
import {useStoreCurrency} from '../../context/StoreCurrencyContext';

type FlagSvgComponent = ComponentType<SVGProps<SVGSVGElement> & {title?: string}>;
const FLAG_COMPONENTS = FlagIcons as unknown as Record<string, FlagSvgComponent | undefined>;

const POPOVER_WIDTH = 240;
const VIEWPORT_MARGIN = 12;

function CurrencyFlag({flagCode, label}: {flagCode: string; label: string}) {
  const FlagComponent = FLAG_COMPONENTS[flagCode];
  if (!FlagComponent) return null;
  return (
    <FlagComponent
      aria-label={label}
      aria-hidden="true"
      className="inline-block h-[14px] w-[20px] shrink-0 overflow-hidden rounded-[2px] ring-1 ring-black/10 dark:ring-white/15"
    />
  );
}

interface CurrencySwitcherPopoverProps {
  onOpenPopover?: () => void;
  closeSignal?: number;
}

export function CurrencySwitcherPopover({
  onOpenPopover,
  closeSignal = 0,
}: CurrencySwitcherPopoverProps) {
  const {currency, setCurrency} = useStoreCurrency();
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
            <div className="grid grid-cols-2 gap-1">
              <div className="flex flex-col gap-0.5">
                {STORE_CURRENCY_LEFT_COLUMN.map(renderItem)}
              </div>
              <div className="flex flex-col gap-0.5">
                {STORE_CURRENCY_RIGHT_COLUMN.map(renderItem)}
              </div>
            </div>
          </div>,
          document.body,
        )
      : null;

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
        title={`Currency: ${currency}`}
        className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-colors ${
          open
            ? 'bg-slate-900/[0.08] text-slate-950 dark:bg-white/[0.12] dark:text-white'
            : 'text-slate-700 hover:bg-slate-900/[0.06] hover:text-slate-950 dark:text-[#C4BDB6] dark:hover:bg-white/[0.08] dark:hover:text-white'
        }`}
      >
        <Globe className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
        <span className="hidden font-mono text-[11px] font-bold tracking-tight sm:inline">
          {currency}
        </span>
      </button>

      {menu}
    </div>
  );
}
