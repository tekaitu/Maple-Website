import {Minus, Plus, RotateCcw, X} from 'lucide-react';
import {useEffect, useId, useRef, useState} from 'react';
import {useAccessibility} from '../context/AccessibilityContext';
import {announceOverlayOpen, subscribeOverlayClose} from '../lib/overlayCoordination';

export function AccessibilityPersonIcon({className = 'h-3.5 w-3.5'}: {className?: string}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="4.5" r="1.75" />
      <path d="M5 8.5h14" />
      <path d="M12 8.5v5.5" />
      <path d="M12 14l-3.5 6" />
      <path d="M12 14l3.5 6" />
    </svg>
  );
}

export function AccessibilityWidget() {
  const {
    canUseAccessibility,
    settings,
    activeCount,
    isPanelOpen,
    triggerRef,
    closePanel,
    updateSetting,
    resetAll,
  } = useAccessibility();

  const [announcement, setAnnouncement] = useState('');
  const panelRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const headingId = useId();
  const sliderId = useId();
  const highContrastId = useId();
  const highContrastDescId = useId();
  const reducedMotionId = useId();
  const reducedMotionDescId = useId();

  useEffect(() => {
    if (!isPanelOpen || !canUseAccessibility) return;

    announceOverlayOpen('accessibility');
    const unsubOverlay = subscribeOverlayClose('accessibility', () => {
      closePanel(false);
    });

    const focusTimer = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closePanel(true);
        return;
      }

      if (event.key === 'Tab' && panelRef.current) {
        const focusable = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.offsetParent !== null);

        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (
        panelRef.current &&
        !panelRef.current.contains(target) &&
        !(triggerRef.current && triggerRef.current.contains(target))
      ) {
        closePanel(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('mousedown', handlePointerDown);

    return () => {
      unsubOverlay();
      window.cancelAnimationFrame(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('mousedown', handlePointerDown);
    };
  }, [isPanelOpen, canUseAccessibility, closePanel, triggerRef]);

  if (!canUseAccessibility) {
    return null;
  }

  const handleScaleChange = (nextValue: number) => {
    const clamped = Math.min(200, Math.max(80, Math.round(nextValue / 10) * 10));
    updateSetting('textScale', clamped);
    setAnnouncement(`Text size set to ${clamped} percent.`);
  };

  const handleReset = () => {
    resetAll();
    setAnnouncement('Accessibility settings reset to default.');
  };

  return (
    <>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {isPanelOpen && (
        <div
          id="maple-accessibility-panel"
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={headingId}
          className="fixed right-3 bottom-4 z-[70] flex max-h-[calc(100vh-2rem)] w-[min(360px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-slate-900/15 bg-white text-slate-950 shadow-[0_24px_64px_rgba(15,23,42,0.28)] sm:right-6 sm:bottom-6 dark:border-white/20 dark:bg-[#202024] dark:text-white dark:shadow-[0_24px_64px_rgba(0,0,0,0.65)]"
        >
          <div className="flex items-center justify-between gap-3 border-b border-slate-900/10 bg-[#FFF8F3] px-4 py-3 dark:border-white/12 dark:bg-[#2B1004]">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#E25303] text-white">
                <AccessibilityPersonIcon className="h-4 w-4" />
              </span>
              <div>
                <h2
                  id={headingId}
                  className="font-display text-sm font-extrabold tracking-tight text-slate-950 dark:text-white"
                >
                  Accessibility
                </h2>
                <p className="text-[11px] text-slate-600 dark:text-[#A5A09B]">
                  {activeCount === 0
                    ? 'Default settings active'
                    : `${activeCount} custom setting${activeCount === 1 ? '' : 's'} active`}
                </p>
              </div>
            </div>

            <button
              ref={closeButtonRef}
              type="button"
              onClick={() => closePanel(true)}
              aria-label="Close accessibility settings"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-900/10 bg-white text-slate-700 transition-colors hover:bg-slate-100 dark:hover:bg-[#2A2A31] hover:text-slate-950 dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6] dark:hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-3 overflow-y-auto p-4">
            {/* 1. Text Size */}
            <div className="rounded-xl border border-slate-900/10 bg-slate-50/80 p-3.5 dark:border-white/12 dark:bg-[#2A1003]/85">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={sliderId}
                  className="text-xs font-semibold text-slate-950 dark:text-white"
                >
                  Text Size
                </label>
                <span className="font-mono text-xs font-bold tabular-nums text-[#E25303] dark:text-[#F09A5A]">
                  {settings.textScale}%
                </span>
              </div>
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleScaleChange(settings.textScale - 10)}
                  disabled={settings.textScale <= 80}
                  aria-label="Decrease text size"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-900/12 bg-white text-slate-800 hover:bg-slate-100 dark:hover:bg-[#2A2A31] disabled:opacity-40 dark:border-white/15 dark:bg-[#202024] dark:text-white"
                >
                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <input
                  id={sliderId}
                  type="range"
                  min={80}
                  max={200}
                  step={10}
                  value={settings.textScale}
                  aria-valuemin={80}
                  aria-valuemax={200}
                  aria-valuenow={settings.textScale}
                  aria-valuetext={`${settings.textScale} percent`}
                  onChange={(e) => handleScaleChange(Number(e.target.value))}
                  className="h-2 w-full cursor-pointer accent-[#E25303]"
                />
                <button
                  type="button"
                  onClick={() => handleScaleChange(settings.textScale + 10)}
                  disabled={settings.textScale >= 200}
                  aria-label="Increase text size"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-900/12 bg-white text-slate-800 hover:bg-slate-100 dark:hover:bg-[#2A2A31] disabled:opacity-40 dark:border-white/15 dark:bg-[#202024] dark:text-white"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-500 dark:text-[#A5A09B]">
                <span>80%</span>
                <span>100%</span>
                <span>200%</span>
              </div>
            </div>

            {/* 2. High Contrast */}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-900/10 bg-slate-50/80 px-3.5 py-2.5 dark:border-white/12 dark:bg-[#2A1003]/85">
              <div className="min-w-0">
                <label
                  htmlFor={highContrastId}
                  className="block cursor-pointer text-xs font-semibold text-slate-950 dark:text-white"
                >
                  High Contrast
                </label>
                <p
                  id={highContrastDescId}
                  className="mt-0.5 text-[11px] leading-snug text-slate-600 dark:text-[#A5A09B]"
                >
                  Improve text and background contrast.
                </p>
              </div>
              <button
                id={highContrastId}
                type="button"
                role="switch"
                aria-checked={settings.highContrast}
                aria-describedby={highContrastDescId}
                onClick={() => {
                  const next = !settings.highContrast;
                  updateSetting('highContrast', next);
                  setAnnouncement(`High contrast ${next ? 'enabled' : 'disabled'}.`);
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                  settings.highContrast
                    ? 'border-[#E25303] bg-[#E25303] dark:border-[#E47735] dark:bg-[#E47735]'
                    : 'border-slate-900/20 bg-slate-300/80 dark:border-white/25 dark:bg-white/15'
                }`}
              >
                <span className="sr-only">High Contrast</span>
                <span
                  aria-hidden="true"
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform dark:bg-slate-950 ${
                    settings.highContrast ? 'translate-x-5.5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* 3. Reduced Motion */}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-900/10 bg-slate-50/80 px-3.5 py-2.5 dark:border-white/12 dark:bg-[#2A1003]/85">
              <div className="min-w-0">
                <label
                  htmlFor={reducedMotionId}
                  className="block cursor-pointer text-xs font-semibold text-slate-950 dark:text-white"
                >
                  Reduced Motion
                </label>
                <p
                  id={reducedMotionDescId}
                  className="mt-0.5 text-[11px] leading-snug text-slate-600 dark:text-[#A5A09B]"
                >
                  Minimize animations and transitions.
                </p>
              </div>
              <button
                id={reducedMotionId}
                type="button"
                role="switch"
                aria-checked={settings.reducedMotion}
                aria-describedby={reducedMotionDescId}
                onClick={() => {
                  const next = !settings.reducedMotion;
                  updateSetting('reducedMotion', next);
                  setAnnouncement(`Reduced motion ${next ? 'enabled' : 'disabled'}.`);
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                  settings.reducedMotion
                    ? 'border-[#E25303] bg-[#E25303] dark:border-[#E47735] dark:bg-[#E47735]'
                    : 'border-slate-900/20 bg-slate-300/80 dark:border-white/25 dark:bg-white/15'
                }`}
              >
                <span className="sr-only">Reduced Motion</span>
                <span
                  aria-hidden="true"
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform dark:bg-slate-950 ${
                    settings.reducedMotion ? 'translate-x-5.5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* 4. Reset to Default */}
          <div className="border-t border-slate-900/10 bg-[#FFF8F3] px-4 py-3 dark:border-white/12 dark:bg-[#2B1004]">
            <button
              type="button"
              onClick={handleReset}
              disabled={activeCount === 0}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-900/15 bg-white px-4 py-2 text-xs font-bold text-slate-900 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/20 dark:bg-[#202024] dark:text-white dark:hover:bg-[#4B1B04]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset to Default</span>
            </button>
          </div>
        </div>
      )}
    </>
  );
}
