import {useEffect, useState} from 'react';
import {AnimatePresence, motion, useReducedMotion} from 'motion/react';
import {AlertTriangle, X} from 'lucide-react';

export function AlphaNotice() {
  const [visible, setVisible] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setVisible(true);
    }, 350);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <AnimatePresence>
      {visible && !dismissed && (
        <motion.aside
          aria-label="Early alpha development notice"
          initial={shouldReduceMotion ? {opacity: 1} : {opacity: 0, y: 20, scale: 0.96}}
          animate={{opacity: 1, y: 0, scale: 1}}
          exit={shouldReduceMotion ? {opacity: 0} : {opacity: 0, y: 12, scale: 0.97}}
          transition={
            shouldReduceMotion
              ? {duration: 0.1}
              : {type: 'spring', stiffness: 320, damping: 24}
          }
          className="fixed right-3 bottom-3 left-3 z-40 rounded-lg border border-amber-400/35 bg-amber-950/35 px-3.5 py-2.5 backdrop-blur-md shadow-[0_14px_36px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(253,224,71,0.16)] sm:right-5 sm:bottom-5 sm:left-auto sm:max-w-xs"
        >
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded border border-amber-400/35 bg-amber-400/15 text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            </div>

            <div className="min-w-0 flex-1 text-xs leading-snug">
              <p className="font-display font-semibold text-amber-200">
                Early Alpha Notice
              </p>
              <p className="mt-0.5 text-amber-50/90">
                The Cirrus Launcher is barely in alpha and actively under development.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setDismissed(true)}
              aria-label="Dismiss notification"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-amber-200/80 transition-colors duration-150 hover:bg-amber-400/15 hover:text-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
