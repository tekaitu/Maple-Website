import {useEffect} from 'react';
import {Bug, ExternalLink, X} from 'lucide-react';
import {siteConfig} from '../config/site';
import {DiscordIcon} from './Icons';

interface BetaApplicationModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function BetaApplicationModal({isOpen, onClose}: BetaApplicationModalProps) {
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="beta-apply-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-emerald-500/25 bg-white p-6 text-slate-900 shadow-[0_24px_60px_rgba(15,23,42,0.28)] dark:border-emerald-400/25 dark:bg-[#220B02] dark:text-white dark:shadow-[0_24px_60px_rgba(0,0,0,0.65)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/12 text-emerald-600 dark:border-emerald-400/35 dark:bg-emerald-500/15 dark:text-emerald-400">
              <Bug className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-semibold tracking-wide text-emerald-600 uppercase dark:text-emerald-400">
                Beta Tester Access
              </p>
              <h3
                id="beta-apply-modal-title"
                className="mt-0.5 font-display text-lg font-bold text-slate-950 dark:text-white"
              >
                Apply to unlock client downloads
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close beta application modal"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-900/[0.06] hover:text-slate-800 dark:text-[#C99B83] dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-[#F4D9CA]">
          Maple Client downloads are currently restricted to approved{' '}
          <strong className="font-semibold text-emerald-700 dark:text-emerald-300">
            Beta Testers
          </strong>
          . Follow the quick steps below in our Discord server to apply:
        </p>

        <ol className="mt-4 space-y-2.5 rounded-xl border border-emerald-500/20 bg-emerald-50/70 p-4 text-sm text-slate-700 dark:border-emerald-400/20 dark:bg-emerald-950/35 dark:text-[#F4D9CA]">
          <li className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-bold text-white dark:bg-emerald-500 dark:text-slate-950">
              1
            </span>
            <span>
              Join the official Maple Client Discord server if you haven’t already.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-bold text-white dark:bg-emerald-500 dark:text-slate-950">
              2
            </span>
            <span>
              Jump straight into the{' '}
              <a
                href={siteConfig.links.discordSupportChannel}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-emerald-700 underline decoration-emerald-500/50 underline-offset-2 hover:text-emerald-800 dark:text-emerald-300 dark:hover:text-emerald-200"
              >
                #support
              </a>{' '}
              channel and{' '}
              <strong className="font-semibold text-slate-950 dark:text-white">
                open a ticket
              </strong>{' '}
              to apply for Beta Tester access.
            </span>
          </li>
        </ol>

        <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5">
          <a
            href={siteConfig.links.discord}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-900/[0.1] bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:border-[#5865F2] hover:bg-[#5865F2] hover:text-white dark:border-white/[0.15] dark:bg-[#381402] dark:text-[#F4D9CA] dark:hover:border-[#5865F2] dark:hover:bg-[#5865F2] dark:hover:text-white"
          >
            <DiscordIcon className="h-3.5 w-3.5" />
            <span>Join Discord Server</span>
          </a>

          <a
            href={siteConfig.links.discordSupportChannel}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white shadow-[0_8px_20px_rgba(16,185,129,0.28)] transition-colors hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
          >
            <Bug className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Open Ticket in #support</span>
            <ExternalLink className="h-3 w-3 opacity-85" aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );
}
