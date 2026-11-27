import {useEffect, useState} from 'react';
import {AnimatePresence, motion, useReducedMotion} from 'motion/react';
import {AlertTriangle, X} from 'lucide-react';

const AUTO_DISPERSE_MS = 5800;

export function AlphaNotice() {
  const [visible, setVisible] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    const showTimer = window.setTimeout(() => {
      setVisible(true);
    }, 350);

    const hideTimer = window.setTimeout(() => {
      setDismissed(true);
    }, 350 + AUTO_DISPERSE_MS);

    return () => {
      window.clearTimeout(showTimer);
      window.clearTimeout(hideTimer);
    };
  }, []);

  return (
    <div className="pointer-events-none fixed inset-x-0 top-18 z-50 flex justify-center px-4">
      <AnimatePresence>
        {visible && !dismissed && (
          <motion.aside
            aria-label="Early alpha development notice"
            initial={
              shouldReduceMotion
                ? {opacity: 0}
                : {opacity: 0, y: -44, scale: 0.94}
            }
            animate={{opacity: 1, y: 0, scale: 1}}
            exit={
              shouldReduceMotion
                ? {opacity: 0}
                : {opacity: 0, y: -22, scale: 1.06, filter: 'blur(8px)'}
            }
            transition={{duration: 0.42, ease: [0.16, 1, 0.3, 1]}}
            className="pointer-events-auto relative w-full max-w-md overflow-hidden rounded-full border border-[#E25303]/25 bg-white/90 px-4 py-2.5 text-slate-900 shadow-[0_18px_42px_rgba(15,23,42,0.12)] backdrop-blur-xl dark:border-white/[0.14] dark:bg-[#2E1001]/95 dark:text-white dark:shadow-[0_18px_42px_rgba(0,0,0,0.55)]"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              </div>

              <p className="min-w-0 flex-1 truncate text-xs font-medium text-slate-700 dark:text-[#F4D9CA]">
                <strong className="font-bold text-slate-950 dark:text-white">
                  Early Alpha:
                </strong>{' '}
                Maple Launcher is actively in development.
              </p>

              <button
                type="button"
                onClick={() => setDismissed(true)}
                aria-label="Dismiss notification"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-900/10 hover:text-slate-700 dark:text-[#C99B83] dark:hover:bg-white/10 dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            {/* Subtle auto-disperse countdown bar along bottom */}
            {!shouldReduceMotion && (
              <motion.span
                aria-hidden="true"
                initial={{scaleX: 1}}
                animate={{scaleX: 0}}
                transition={{duration: AUTO_DISPERSE_MS / 1000, ease: 'linear'}}
                className="absolute right-4 bottom-0 left-4 h-[2px] origin-left rounded-full bg-[#E25303] dark:bg-[#FF8A47]"
              />
            )}
          </motion.aside>
        )}
      </AnimatePresence>
    </div>
  );
}
