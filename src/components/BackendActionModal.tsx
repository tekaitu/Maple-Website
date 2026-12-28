import {useEffect} from 'react';
import {AlertCircle, Lock, Server, X} from 'lucide-react';
import {usePlatform} from '../context/PlatformContext';
import {announceOverlayOpen} from '../lib/overlayCoordination';

export function BackendActionModal() {
  const {backendNotice, closeBackendNotice} = usePlatform();

  useEffect(() => {
    if (!backendNotice) return;
    announceOverlayOpen('modal');
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeBackendNotice();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [backendNotice, closeBackendNotice]);

  if (!backendNotice) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="backend-action-title"
      onClick={closeBackendNotice}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-900/12 bg-white p-6 text-slate-900 shadow-2xl dark:border-white/[0.15] dark:bg-[#0D0D0F] dark:text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-900/10 pb-4 dark:border-white/10">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-50 text-amber-600 dark:border-amber-400/25 dark:bg-amber-950/40 dark:text-amber-300">
              <Server className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                Server Integration Pending
              </p>
              <h3
                id="backend-action-title"
                className="mt-0.5 font-display text-lg font-bold text-slate-950 dark:text-white"
              >
                {backendNotice.title}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={closeBackendNotice}
            aria-label="Close server notice"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-900/10 bg-slate-100 text-slate-500 transition-colors hover:bg-slate-200 dark:hover:bg-[#2A2A31] hover:text-slate-900 dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
          {backendNotice.summary}
        </p>

        <div className="mt-4 rounded-xl border border-slate-900/10 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-[#141416]">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-[#A5A09B]">
            <Lock className="h-3.5 w-3.5 text-[#E25303] dark:text-[#FF9E66]" aria-hidden="true" />
            <span>Required Server Endpoint</span>
          </div>
          <code className="mt-1.5 block font-mono text-xs font-semibold text-[#E25303] dark:text-[#FF9E66]">
            {backendNotice.method} {backendNotice.endpoint}
          </code>
        </div>

        <ul className="mt-4 space-y-2 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
          {backendNotice.details.map((detail, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <AlertCircle
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E25303] dark:text-[#FF9E66]"
                aria-hidden="true"
              />
              <span>{detail}</span>
            </li>
          ))}
        </ul>

        <div className="mt-6 flex items-center justify-between gap-3 border-t border-slate-900/10 pt-4 dark:border-white/10">
          <span className="text-xs text-slate-500 dark:text-[#A5A09B]">
            No charge or fake balance change was made.
          </span>
          <button
            type="button"
            onClick={closeBackendNotice}
            className="rounded-lg bg-[#E25303] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
          >
            Understood
          </button>
        </div>
      </div>
    </div>
  );
}
