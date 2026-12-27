import {Check, ChevronDown} from 'lucide-react';
import {
  KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {announceOverlayOpen, subscribeOverlayClose} from '../lib/overlayCoordination';

export interface MapleSelectOption<T extends string = string> {
  value: T;
  label: string;
  disabled?: boolean;
}

interface MapleSelectProps<T extends string = string> {
  id?: string;
  value: T;
  onChange: (value: T) => void;
  options: MapleSelectOption<T>[];
  placeholder?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
  buttonClassName?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
}

export function MapleSelect<T extends string = string>({
  id,
  value,
  onChange,
  options,
  placeholder = 'Select an option…',
  disabled = false,
  size = 'md',
  className = '',
  buttonClassName = '',
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
}: MapleSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const generatedId = useId();
  const overlaySourceId = `select-${generatedId}`;
  const listboxId = `${id ?? generatedId}-listbox`;

  const selectedOption = options.find((opt) => opt.value === value);

  useLayoutEffect(() => {
    if (!open || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    setOpenUpward(spaceBelow < 230 && spaceAbove > spaceBelow);
  }, [open]);

  useEffect(() => {
    if (!open) return;

    announceOverlayOpen(overlaySourceId);
    const unsubOverlay = subscribeOverlayClose(overlaySourceId, () => {
      setOpen(false);
    });

    const currentIdx = options.findIndex((opt) => opt.value === value && !opt.disabled);
    setActiveIndex(currentIdx >= 0 ? currentIdx : options.findIndex((opt) => !opt.disabled));

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      unsubOverlay();
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, options, value, overlaySourceId]);

  useEffect(() => {
    if (!open || activeIndex < 0 || !listRef.current) return;
    const itemEl = listRef.current.querySelector<HTMLElement>(
      `[data-option-index="${activeIndex}"]`,
    );
    itemEl?.scrollIntoView({block: 'nearest'});
  }, [open, activeIndex]);

  const moveFocus = (delta: 1 | -1) => {
    if (options.length === 0) return;
    let next = activeIndex;
    for (let step = 0; step < options.length; step += 1) {
      next = (next + delta + options.length) % options.length;
      if (!options[next]?.disabled) {
        setActiveIndex(next);
        return;
      }
    }
  };

  const commitIndex = (idx: number) => {
    const opt = options[idx];
    if (!opt || opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
      } else {
        moveFocus(event.key === 'ArrowDown' ? 1 : -1);
      }
      return;
    }
    if (event.key === 'Home' && open) {
      event.preventDefault();
      const first = options.findIndex((o) => !o.disabled);
      if (first >= 0) setActiveIndex(first);
      return;
    }
    if (event.key === 'End' && open) {
      event.preventDefault();
      for (let i = options.length - 1; i >= 0; i -= 1) {
        if (!options[i]?.disabled) {
          setActiveIndex(i);
          break;
        }
      }
      return;
    }
    if ((event.key === 'Enter' || event.key === ' ') && open) {
      event.preventDefault();
      if (activeIndex >= 0) {
        commitIndex(activeIndex);
      }
    }
  };

  const sizeStyles =
    size === 'sm'
      ? 'rounded-lg px-2.5 py-1.5 text-xs'
      : 'rounded-xl px-3 py-2 text-sm';

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        id={id}
        ref={triggerRef}
        type="button"
        disabled={disabled}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
        className={`flex w-full items-center justify-between gap-2 border text-left transition-all duration-150 focus:outline-none disabled:cursor-not-allowed disabled:opacity-55 ${sizeStyles} ${
          open
            ? 'border-[#E25303] bg-white text-slate-950 ring-2 ring-[#E25303]/15 dark:border-[#FF8A45] dark:bg-[#191920] dark:text-white dark:ring-[#FF8A45]/20'
            : 'border-slate-900/12 bg-white/95 text-slate-950 hover:border-[#E25303]/45 hover:bg-white dark:border-white/[0.12] dark:bg-[#141418] dark:text-[#F5F5F7] dark:hover:border-[#E25303]/55 dark:hover:bg-[#1B1B22]'
        } ${buttonClassName}`}
      >
        <span className={`truncate ${selectedOption ? '' : 'text-slate-400 dark:text-[#8E8883]'}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform duration-150 dark:text-zinc-400 ${
            open ? 'rotate-180 text-[#E25303] dark:text-[#FF8A45]' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          id={listboxId}
          ref={listRef}
          role="listbox"
          className={`maple-scrollbar absolute right-0 left-0 z-[95] max-h-60 min-w-[11rem] overflow-y-auto rounded-2xl border border-slate-900/[0.10] bg-white/[0.98] p-1.5 shadow-[0_18px_42px_rgba(15,23,42,0.16)] backdrop-blur-xl dark:border-white/[0.12] dark:bg-[#16161C]/[0.98] dark:shadow-[0_22px_54px_rgba(0,0,0,0.72)] ${
            openUpward ? 'maple-popover-in-up bottom-full mb-1.5' : 'maple-popover-in top-full mt-1.5'
          }`}
        >
          {options.map((option, index) => {
            const isSelected = option.value === value;
            const isActive = index === activeIndex;
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={option.disabled}
                data-option-index={index}
                onMouseEnter={() => !option.disabled && setActiveIndex(index)}
                onClick={() => commitIndex(index)}
                className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                  size === 'sm' ? 'text-xs' : 'text-[13px]'
                } ${
                  isSelected
                    ? 'bg-[#E25303]/[0.10] font-semibold text-[#C74602] dark:bg-[#E25303]/[0.18] dark:text-[#FF9E66]'
                    : isActive
                      ? 'bg-slate-900/[0.05] text-slate-950 dark:bg-white/[0.07] dark:text-white'
                      : 'text-slate-700 hover:bg-slate-900/[0.04] dark:text-zinc-300 dark:hover:bg-white/[0.06]'
                }`}
              >
                <span className="truncate">{option.label}</span>
                {isSelected && (
                  <Check
                    className="h-3.5 w-3.5 shrink-0 text-[#E25303] dark:text-[#FF8A45]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
