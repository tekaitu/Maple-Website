import {Check, ChevronDown} from 'lucide-react';
import {useEffect, useId, useRef, useState} from 'react';

export interface MapleSelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
}

interface MapleSelectProps<T extends string = string> {
  id?: string;
  value: T;
  options: readonly MapleSelectOption<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
  buttonClassName?: string;
  ariaLabel?: string;
  'aria-label'?: string;
}

/**
 * Custom Maple frosted-glass dropdown select (replaces native OS <select>).
 */
export function MapleSelect<T extends string = string>({
  id,
  value,
  options,
  onChange,
  placeholder = 'Select an option',
  disabled = false,
  size = 'md',
  className = '',
  buttonClassName = '',
  ariaLabel,
  'aria-label': ariaLabelAttr,
}: MapleSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();

  const selected = options.find((opt) => opt.value === value) ?? null;
  const computedAriaLabel = ariaLabelAttr ?? ariaLabel;
  const sizeClass = size === 'sm' ? 'px-2.5 py-1.5 text-[11.5px]' : 'px-3 py-2 text-xs';

  const toggleOpen = () => {
    if (open) {
      setOpen(false);
      return;
    }

    const bounds = rootRef.current?.getBoundingClientRect();
    const estimatedHeight = Math.min(options.length * 44, 240);
    const spaceBelow = bounds ? window.innerHeight - bounds.bottom : window.innerHeight;
    const spaceAbove = bounds?.top ?? 0;
    setOpenUpward(spaceBelow < estimatedHeight + 6 && spaceAbove > spaceBelow);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={computedAriaLabel}
        onClick={toggleOpen}
        className={`flex w-full items-center justify-between gap-2 rounded-lg border border-slate-900/12 bg-white text-left font-medium text-slate-900 transition-colors hover:border-slate-900/22 focus:border-slate-900/35 focus:outline-none disabled:cursor-not-allowed disabled:opacity-55 dark:border-white/12 dark:bg-[#141416] dark:text-white dark:hover:border-white/25 dark:focus:border-white/35 ${sizeClass} ${buttonClassName}`}
      >
        <span className={selected ? 'truncate' : 'truncate text-slate-400 dark:text-[#7D7771]'}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform duration-150 dark:text-[#A5A09B] ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <ul
          id={listboxId}
          role="listbox"
          aria-labelledby={id}
          className={`absolute left-0 right-0 z-[95] max-h-60 overflow-y-auto rounded-xl border border-white/75 bg-white/72 p-1.5 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_18px_44px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.92)] dark:border-white/[0.16] dark:bg-[#19191D]/78 dark:ring-white/[0.06] dark:shadow-[0_22px_52px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)] ${
            openUpward ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          }`}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <li key={opt.value} role="option" aria-selected={isSelected}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                    isSelected
                      ? 'bg-slate-900/[0.07] font-semibold text-slate-950 dark:bg-white/[0.12] dark:text-white'
                      : 'text-slate-700 hover:bg-slate-900/[0.05] hover:text-slate-950 dark:text-[#D2CCC6] dark:hover:bg-white/[0.08] dark:hover:text-white'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate">{opt.label}</p>
                    {opt.description && (
                      <p className="truncate text-[10.5px] font-normal text-slate-500 dark:text-[#9A948E]">
                        {opt.description}
                      </p>
                    )}
                  </div>
                  {isSelected && (
                    <Check
                      className="h-3.5 w-3.5 shrink-0 text-[#E25303] dark:text-[#F09A5A]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
