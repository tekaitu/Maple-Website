import {Check, ChevronDown, Globe, Search, X} from 'lucide-react';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import {
  filterIsoCountries,
  getIsoCountry,
} from '../../shared/countries';
import {CountryFlag} from './CountryFlag';

interface CountrySelectorProps {
  id?: string;
  value: string | null;
  onChange: (code: string | null) => void;
  disabled?: boolean;
  placeholder?: string;
  ariaLabel?: string;
}

export function CountrySelector({
  id,
  value,
  onChange,
  disabled = false,
  placeholder = 'Select a country (optional)',
  ariaLabel = 'Country',
}: CountrySelectorProps) {
  const generatedId = useId();
  const triggerId = id ?? `country-select-${generatedId}`;
  const listboxId = `${triggerId}-listbox`;

  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const selectedCountry = useMemo(() => getIsoCountry(value), [value]);
  const matches = useMemo(() => filterIsoCountries(query), [query]);

  useEffect(() => {
    if (!open) return;
    setActiveIndex(0);
    const focusTimer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 0);

    const handleOutside = (event: MouseEvent | TouchEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    const handleEsc = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        setQuery('');
      }
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const item = listRef.current.querySelector<HTMLElement>(
      `[data-country-idx="${activeIndex}"]`,
    );
    if (item && typeof item.scrollIntoView === 'function') {
      item.scrollIntoView({block: 'nearest'});
    }
  }, [activeIndex, open]);

  const handleSelect = (code: string | null) => {
    onChange(code);
    setOpen(false);
    setQuery('');
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => Math.min(prev + 1, Math.max(matches.length - 1, 0)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => Math.max(prev - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const chosen = matches[activeIndex];
      if (chosen) {
        handleSelect(chosen.code);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      setQuery('');
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="flex items-center gap-1.5">
        <button
          id={triggerId}
          type="button"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          aria-label={ariaLabel}
          onClick={() => setOpen((prev) => !prev)}
          className="flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-900/12 bg-white px-3 py-2.5 text-left text-sm text-slate-900 transition-colors hover:border-[#E25303]/45 focus:border-[#E25303] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/12 dark:bg-[#141416] dark:text-white dark:hover:border-[#F09A5A]/55 dark:focus:border-[#F09A5A]"
        >
          <span className="flex min-w-0 items-center gap-2.5">
            {selectedCountry ? (
              <>
                <CountryFlag code={selectedCountry.code} className="h-3.5 w-[21px]" />
                <span className="truncate font-medium">{selectedCountry.name}</span>
              </>
            ) : (
              <>
                <Globe className="h-4 w-4 shrink-0 text-slate-400 dark:text-[#7D7872]" aria-hidden="true" />
                <span className="truncate text-slate-500 dark:text-[#8E8882]">{placeholder}</span>
              </>
            )}
          </span>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform dark:text-[#8E8882] ${
              open ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {selectedCountry && !disabled && (
          <button
            type="button"
            onClick={() => handleSelect(null)}
            aria-label="Clear selected country"
            title="Clear selected country"
            className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border border-slate-900/12 bg-white text-slate-500 transition-colors hover:border-red-500/40 hover:text-red-600 dark:border-white/12 dark:bg-[#141416] dark:text-[#A5A09B] dark:hover:border-red-400/40 dark:hover:text-red-400"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute right-0 left-0 z-50 mt-2 overflow-hidden rounded-xl border border-slate-900/12 bg-white shadow-2xl dark:border-white/15 dark:bg-[#19191D]">
          <div className="border-b border-slate-900/10 p-2 dark:border-white/10">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-[#8E8882]"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Search country..."
                aria-label="Search countries"
                autoComplete="off"
                className="w-full rounded-lg border border-slate-900/12 bg-slate-50 py-2 pr-3 pl-8 text-xs text-slate-900 outline-none focus:border-[#E25303] focus:bg-white dark:border-white/12 dark:bg-[#141416] dark:text-white dark:focus:border-[#F09A5A] dark:focus:bg-[#141416]"
              />
            </div>
          </div>

          <div
            ref={listRef}
            id={listboxId}
            role="listbox"
            aria-label="Countries"
            className="max-h-60 overflow-y-auto overscroll-contain p-1"
          >
            <button
              type="button"
              role="option"
              aria-selected={selectedCountry === null}
              onClick={() => handleSelect(null)}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                selectedCountry === null
                  ? 'bg-[#FFF3EC] font-semibold text-slate-950 dark:bg-[#2E1406] dark:text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-[#A5A09B] dark:hover:bg-white/[0.06] dark:hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Globe className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                <span>No country selected</span>
              </span>
              {selectedCountry === null && <Check className="h-3.5 w-3.5 shrink-0 text-[#E25303] dark:text-[#F09A5A]" />}
            </button>

            {matches.length === 0 ? (
              <p className="px-3 py-5 text-center text-xs text-slate-500 dark:text-[#8E8882]">
                No countries match &ldquo;{query}&rdquo;.
              </p>
            ) : (
              matches.map((country, idx) => {
                const isSelected = selectedCountry?.code === country.code;
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={country.code}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-country-idx={idx}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleSelect(country.code)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                      isSelected
                        ? 'bg-[#FFF3EC] font-semibold text-slate-950 dark:bg-[#2E1406] dark:text-white'
                        : isActive
                          ? 'bg-slate-100 text-slate-950 dark:bg-white/[0.08] dark:text-white'
                          : 'text-slate-800 hover:bg-slate-100 dark:text-[#D2CCC6] dark:hover:bg-white/[0.06] dark:hover:text-white'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <CountryFlag code={country.code} className="h-3.5 w-[21px]" />
                      <span className="truncate">{country.name}</span>
                    </span>
                    {isSelected && (
                      <Check
                        className="h-3.5 w-3.5 shrink-0 text-[#E25303] dark:text-[#F09A5A]"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
