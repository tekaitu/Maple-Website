import * as FlagIcons from 'country-flag-icons/react/3x2';
import {Check, Globe} from 'lucide-react';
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
import {announceOverlayOpen, subscribeOverlayClose} from '../lib/overlayCoordination';

type FlagSvgComponent = ComponentType<SVGProps<SVGSVGElement> & {title?: string}>;
const FLAG_COMPONENTS = FlagIcons as unknown as Record<string, FlagSvgComponent | undefined>;

export interface SupportedLanguage {
  code: string;
  label: string;
  flagCode: string;
}

/**
 * Only English is enabled for now. Additional languages can be appended here later
 * without changing the trigger or popover structure.
 */
export const SUPPORTED_LANGUAGES: readonly SupportedLanguage[] = [
  {code: 'en', label: 'English', flagCode: 'US'},
] as const;

const POPOVER_WIDTH = 200;
const VIEWPORT_MARGIN = 12;

function LanguageFlag({flagCode, label}: {flagCode: string; label: string}) {
  const FlagComponent = FLAG_COMPONENTS[flagCode];
  if (!FlagComponent) return null;
  return (
    <FlagComponent
      aria-hidden="true"
      title={label}
      className="inline-block h-[14px] w-[20px] shrink-0 overflow-hidden rounded-[2px] ring-1 ring-black/10 dark:ring-white/15"
    />
  );
}

interface LanguageSwitcherPopoverProps {
  isScrolled?: boolean;
  onOpenPopover?: () => void;
  overlayId?: string;
}

export function LanguageSwitcherPopover({
  isScrolled = false,
  onOpenPopover,
  overlayId = 'navbar-language-desktop',
}: LanguageSwitcherPopoverProps) {
  const [selectedCode, setSelectedCode] = useState<string>('en');
  const [open, setOpen] = useState(false);
  const [portalStyle, setPortalStyle] = useState<CSSProperties | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const activeLanguage =
    SUPPORTED_LANGUAGES.find((lang) => lang.code === selectedCode) ?? SUPPORTED_LANGUAGES[0];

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
    announceOverlayOpen(overlayId);
    const unsubOverlay = subscribeOverlayClose(overlayId, () => {
      setOpen(false);
    });
    const onOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('[data-maple-popover="true"]')) return;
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
      unsubOverlay();
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, overlayId]);

  const menu =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label="Select language"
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
            className="maple-popover-in z-[90] rounded-2xl border border-white/80 bg-white/95 p-1.5 text-slate-900 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_22px_54px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.95)] dark:border-white/[0.16] dark:bg-[#19191D]/95 dark:text-[#F5F3F1] dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.14)]"
          >
            <div className="flex flex-col gap-0.5">
              {SUPPORTED_LANGUAGES.map((lang) => {
                const isSelected = lang.code === activeLanguage.code;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      setSelectedCode(lang.code);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition-colors ${
                      isSelected
                        ? 'bg-slate-900/[0.08] text-slate-950 dark:bg-white/[0.14] dark:text-white'
                        : 'text-slate-700 hover:bg-slate-900/[0.06] hover:text-slate-950 dark:text-[#E5DFD9] dark:hover:bg-white/[0.09] dark:hover:text-white'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <LanguageFlag flagCode={lang.flagCode} label={lang.label} />
                      <span>{lang.label}</span>
                    </span>
                    {isSelected && (
                      <Check
                        className="h-3.5 w-3.5 shrink-0 text-[#E25303] dark:text-[#F09A5A]"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
            <p className="mt-1 border-t border-slate-900/[0.08] px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-slate-500 dark:border-white/[0.08] dark:text-[#9A948E]">
              More languages coming soon
            </p>
          </div>,
          document.body,
        )
      : null;

  return (
    <div className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          const next = !open;
          if (next) onOpenPopover?.();
          setOpen(next);
        }}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={`Language: ${activeLanguage.label}`}
        title={`Language: ${activeLanguage.label}`}
        className={`inline-flex shrink-0 items-center justify-center rounded-full bg-transparent transition-colors ${
          isScrolled ? 'h-8 w-8' : 'h-9 w-9'
        } ${
          open
            ? 'bg-[#E25303]/12 text-[#E25303] dark:bg-white/[0.12] dark:text-[#F09A5A]'
            : 'text-slate-700 hover:bg-[#E25303]/[0.09] hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:bg-white/[0.09] dark:hover:text-white'
        }`}
      >
        <Globe className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>

      {menu}
    </div>
  );
}
