import {ArrowLeft, Check, CheckCircle2, LifeBuoy, Loader2, MessageSquareHeart} from 'lucide-react';
import {useMemo, useState} from 'react';
import {
  UNINSTALL_FEEDBACK_DETAILS_MAX_LENGTH,
  UNINSTALL_FEEDBACK_REASONS,
  type UninstallFeedbackReasonCode,
} from '../../shared/uninstallFeedback';
import {MapleLogo} from '../components/CirrusLogo';
import {usePlatform} from '../context/PlatformContext';

interface UninstallContextMetadata {
  clientVersion: string | null;
  launcherVersion: string | null;
  osPlatform: string | null;
  source: string;
}

function readUninstallQueryContext(): UninstallContextMetadata {
  if (typeof window === 'undefined') {
    return {
      clientVersion: null,
      launcherVersion: null,
      osPlatform: null,
      source: 'web',
    };
  }
  const params = new URLSearchParams(window.location.search);
  const sanitize = (raw: string | null, maxLen = 40): string | null => {
    if (!raw) return null;
    const cleaned = raw.trim().slice(0, maxLen);
    return cleaned.length > 0 ? cleaned : null;
  };
  const clientVersion = sanitize(params.get('clientVersion') || params.get('version'));
  const launcherVersion = sanitize(params.get('launcherVersion'));
  const osPlatform = sanitize(params.get('os') || params.get('osPlatform') || params.get('platform'), 32);
  const explicitSource = sanitize(params.get('source'), 32);
  const source = explicitSource ?? (clientVersion || launcherVersion || osPlatform ? 'uninstaller' : 'web');

  return {
    clientVersion,
    launcherVersion,
    osPlatform,
    source,
  };
}

export function UninstallFeedbackPage() {
  const {navigate} = usePlatform();
  const contextMeta = useMemo(() => readUninstallQueryContext(), []);

  const [selectedReasons, setSelectedReasons] = useState<UninstallFeedbackReasonCode[]>([]);
  const [details, setDetails] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [submittingMode, setSubmittingMode] = useState<'submit' | 'skip' | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [completionState, setCompletionState] = useState<'submitted' | 'skipped' | null>(null);

  const toggleReason = (code: UninstallFeedbackReasonCode) => {
    setValidationError(null);
    setSelectedReasons((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code],
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingMode) return;

    if (selectedReasons.length === 0) {
      setValidationError('Select at least one reason above, or choose Skip to finish without submitting.');
      return;
    }

    setValidationError(null);
    setSubmittingMode('submit');

    try {
      const response = await fetch('/api/v1/feedback/uninstall', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          reasons: selectedReasons,
          details: details.trim() || undefined,
          skipped: false,
          clientVersion: contextMeta.clientVersion,
          launcherVersion: contextMeta.launcherVersion,
          osPlatform: contextMeta.osPlatform,
          source: contextMeta.source,
          website: honeypot || undefined,
        }),
      });

      if (response.status === 400) {
        const body = (await response.json().catch(() => ({}))) as {error?: string};
        setValidationError(body.error ?? 'Please check your feedback selection and try again.');
        return;
      }

      // 201 Created, 429 rate-limited, or temporary server outage: never trap an exiting user.
      setCompletionState('submitted');
    } catch {
      // Fail open if offline so an uninstaller/browser exit flow is never blocked.
      setCompletionState('submitted');
    } finally {
      setSubmittingMode(null);
    }
  };

  const handleSkip = async () => {
    if (submittingMode) return;
    setValidationError(null);
    setSubmittingMode('skip');

    try {
      await fetch('/api/v1/feedback/uninstall', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          reasons: [],
          skipped: true,
          clientVersion: contextMeta.clientVersion,
          launcherVersion: contextMeta.launcherVersion,
          osPlatform: contextMeta.osPlatform,
          source: contextMeta.source,
          website: honeypot || undefined,
        }),
      });
    } catch {
      // Ignore transient network errors when skipping
    } finally {
      setSubmittingMode(null);
      setCompletionState('skipped');
    }
  };

  return (
    <section className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-10 sm:px-6 sm:py-16">
      <div className="overflow-hidden rounded-3xl border border-[#F5DDD0] bg-white/95 shadow-xl shadow-[#E25303]/5 dark:border-[#3A1C10] dark:bg-[#191514]/95 dark:shadow-black/40">
        {/* Top brand bar */}
        <div className="border-b border-[#F5DDD0] bg-gradient-to-r from-[#FFF3EA] via-[#FFF8F4] to-[#FFFFFF] px-6 py-5 sm:px-8 dark:border-[#3A1C10] dark:from-[#261108] dark:via-[#1D1614] dark:to-[#191514]">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#FF6A1A] to-[#D94A00] text-white shadow-sm">
              <MapleLogo className="h-6 w-6" />
            </div>
            <div>
              <p className="text-xs font-extrabold tracking-wider text-[#E25303] uppercase dark:text-orange-400">
                Maple Client
              </p>
              <h1 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
                {completionState === 'submitted'
                  ? 'Thank you for your feedback.'
                  : completionState === 'skipped'
                    ? 'Uninstall feedback skipped.'
                    : "We're sorry to see you go."}
              </h1>
            </div>
          </div>
        </div>

        <div className="p-6 sm:p-8">
          {completionState ? (
            <div className="space-y-6">
              <div className="flex items-start gap-4 rounded-2xl border border-[#F0D9CB] bg-[#FFF8F4] p-5 dark:border-[#3A1C10] dark:bg-[#221815]">
                <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-5 w-5" />
                </span>
                <div className="space-y-1.5">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    {completionState === 'submitted'
                      ? 'Your anonymous notes have been recorded.'
                      : 'No feedback was submitted.'}
                  </h2>
                  <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    {completionState === 'submitted'
                      ? 'Our engineering and design teams review uninstall trends directly to make future releases faster, smoother, and more reliable. You are always welcome back anytime.'
                      : 'You can safely close this tab or return to Maple anytime. If you ran into a technical issue we can help resolve, our support team is happy to assist.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <button
                  type="button"
                  onClick={() => navigate('home')}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#EAD4C6] bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 transition hover:border-[#E25303]/45 hover:bg-[#FFF5EE] dark:border-[#3A2218] dark:bg-[#221C19] dark:text-slate-100 dark:hover:bg-[#2C1810]"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back to Maple Home
                </button>
                <button
                  type="button"
                  onClick={() => navigate('support')}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#E25303] px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#c84700]"
                >
                  <LifeBuoy className="h-4 w-4" />
                  Visit Maple Support
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6" noValidate>
              <div className="flex items-start gap-3 rounded-2xl border border-[#F5DDD0] bg-[#FFF8F4] px-4 py-3.5 text-sm text-[#5C3A28] dark:border-[#3A1C10] dark:bg-[#221713] dark:text-[#DFC4B6]">
                <MessageSquareHeart className="mt-0.5 h-5 w-5 shrink-0 text-[#E25303] dark:text-orange-400" />
                <p className="leading-relaxed">
                  Your optional feedback helps us improve performance, stability, and features across
                  Maple Client. Submissions are strictly anonymous—no personal or account details
                  are attached.
                </p>
              </div>

              {/* Honeypot field hidden from screen readers and human users */}
              <div className="sr-only" aria-hidden="true">
                <label htmlFor="uninstall-feedback-website">Leave this blank</label>
                <input
                  id="uninstall-feedback-website"
                  name="website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                />
              </div>

              <fieldset className="space-y-3">
                <legend className="text-sm font-bold text-slate-900 dark:text-white">
                  What made you decide to uninstall?{' '}
                  <span className="font-medium text-slate-500 dark:text-slate-400">
                    (Select all that apply)
                  </span>
                </legend>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {UNINSTALL_FEEDBACK_REASONS.map((reason) => {
                    const checked = selectedReasons.includes(reason.code);
                    return (
                      <label
                        key={reason.code}
                        className={`group flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-sm font-semibold transition-all focus-within:ring-2 focus-within:ring-[#E25303]/40 ${
                          checked
                            ? 'border-[#E25303] bg-[#FFF1E8] text-[#9A3400] shadow-xs dark:border-orange-500 dark:bg-[#2F1509] dark:text-orange-200'
                            : 'border-[#EAD4C6] bg-white text-slate-800 hover:border-[#D99B72] hover:bg-[#FFF9F5] dark:border-[#35241D] dark:bg-[#201B19] dark:text-slate-200 dark:hover:border-[#6B3B24] dark:hover:bg-[#271C17]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleReason(reason.code)}
                          className="sr-only"
                        />
                        <span
                          aria-hidden="true"
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                            checked
                              ? 'border-[#E25303] bg-[#E25303] text-white dark:border-orange-500 dark:bg-orange-500'
                              : 'border-[#C9AA97] bg-white dark:border-[#5C4438] dark:bg-[#171312]'
                          }`}
                        >
                          {checked && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                        </span>
                        <span className="leading-snug">{reason.label}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="uninstall-feedback-details"
                    className="text-sm font-bold text-slate-900 dark:text-white"
                  >
                    Additional details{' '}
                    <span className="font-medium text-slate-500 dark:text-slate-400">
                      (optional)
                    </span>
                  </label>
                  <span className="text-xs font-medium tabular-nums text-slate-500 dark:text-slate-400">
                    {details.length} / {UNINSTALL_FEEDBACK_DETAILS_MAX_LENGTH}
                  </span>
                </div>
                <textarea
                  id="uninstall-feedback-details"
                  rows={4}
                  maxLength={UNINSTALL_FEEDBACK_DETAILS_MAX_LENGTH}
                  value={details}
                  onChange={(e) => setDetails(e.target.value.slice(0, UNINSTALL_FEEDBACK_DETAILS_MAX_LENGTH))}
                  placeholder="Share any bugs, missing features, Minecraft version details, or performance issues you ran into (please avoid personal information)..."
                  className="w-full rounded-xl border border-[#EAD4C6] bg-white px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#E25303] focus:outline-none focus:ring-2 focus:ring-[#E25303]/20 dark:border-[#35241D] dark:bg-[#141110] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-orange-500"
                />
              </div>

              {validationError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300"
                >
                  {validationError}
                </div>
              )}

              <div className="flex flex-col-reverse gap-3 border-t border-[#F5DDD0] pt-5 sm:flex-row sm:items-center sm:justify-between dark:border-[#3A1C10]">
                <button
                  type="button"
                  onClick={handleSkip}
                  disabled={submittingMode !== null}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#EAD4C6] bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-[#FFF5EE] disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#35241D] dark:bg-[#201B19] dark:text-slate-300 dark:hover:bg-[#2B1F1A]"
                >
                  {submittingMode === 'skip' ? (
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Skipping…
                    </span>
                  ) : (
                    'Skip'
                  )}
                </button>

                <button
                  type="submit"
                  disabled={submittingMode !== null}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#E25303] to-[#F06418] px-6 py-2.5 text-sm font-bold text-white shadow-md shadow-[#E25303]/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submittingMode === 'submit' ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Submitting…
                    </>
                  ) : (
                    'Submit Feedback'
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
