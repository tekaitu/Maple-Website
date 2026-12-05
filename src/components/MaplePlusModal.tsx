import {Check, Sparkles, X} from 'lucide-react';
import {useEffect, useState} from 'react';
import {siteConfig} from '../config/site';
import {MAPLE_PLUS_PERKS, MAPLE_PLUS_PLANS, formatUsdPrice} from '../data/platformCatalog';
import {usePlatform} from '../context/PlatformContext';
import type {MaplePlusPlanId} from '../types/platform';

export function MaplePlusModal() {
  const {
    account,
    capabilities,
    maplePlusModalOpen,
    closeMaplePlusModal,
    subscribeToMaplePlus,
    navigate,
  } = usePlatform();

  const [selectedPlanId, setSelectedPlanId] = useState<MaplePlusPlanId>('12m');
  const [submitting, setSubmitting] = useState(false);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ok: boolean; text: string} | null>(null);

  useEffect(() => {
    if (!maplePlusModalOpen) return;
    setFeedback(null);
    setCheckoutUrl(null);
    if (account?.maplePlusPlanId) {
      setSelectedPlanId(account.maplePlusPlanId);
    } else {
      setSelectedPlanId('12m');
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeMaplePlusModal();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [maplePlusModalOpen, account?.maplePlusPlanId, closeMaplePlusModal]);

  if (!maplePlusModalOpen) return null;

  const selectedPlan =
    MAPLE_PLUS_PLANS.find((plan) => plan.id === selectedPlanId) ?? MAPLE_PLUS_PLANS[2];
  const selectedProductId = `maple-plus-${selectedPlan.id}`;
  const isCheckoutReady = Boolean(capabilities.tebexProductAvailability?.[selectedProductId]);

  const handleSubscribe = async () => {
    setFeedback(null);
    setCheckoutUrl(null);
    if (!account) {
      closeMaplePlusModal();
      navigate('account', 'overview', '', '?returnTo=maple-plus');
      return;
    }

    setSubmitting(true);
    const res = await subscribeToMaplePlus(selectedPlan.id);
    setSubmitting(false);

    if (!res.ok || !res.checkoutUrl) {
      setFeedback({ok: false, text: res.error ?? 'Tebex checkout is not available right now.'});
      return;
    }

    setCheckoutUrl(res.checkoutUrl);
    setFeedback({
      ok: true,
      text: 'Tebex checkout ready. Complete payment on Tebex to activate Maple+ automatically.',
    });
    try {
      if (window.self === window.top) {
        window.location.assign(res.checkoutUrl);
      }
    } catch {
      // Embedded iframe: user can click the direct Tebex checkout link rendered below
    }
  };

  const activeExpiryLabel =
    account?.maplePlusActive && account.maplePlusExpiresAtIso
      ? new Date(account.maplePlusExpiresAtIso).toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })
      : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2A0E01]/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="maple-plus-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          closeMaplePlusModal();
        }
      }}
    >
      <div className="relative w-full max-w-2xl overflow-hidden rounded-2xl border border-[#F5DDD0] bg-[#FFF8F4] text-slate-900 shadow-2xl dark:border-[#4A1C08] dark:bg-[#1E0A02] dark:text-white">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#F5DDD0] bg-gradient-to-r from-[#FFF0E5] via-[#FFF8F4] to-[#FEF3C7]/60 px-6 py-4 dark:border-[#4A1C08] dark:from-[#2C1005] dark:via-[#1E0A02] dark:to-[#3A1905]">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-amber-500/40 bg-amber-500/15">
              <img
                src={siteConfig.assets.maplePlusIcon}
                alt="Maple+"
                className="block h-10 w-10 -translate-x-[1.5%] translate-y-[1.8%] scale-[1.65] object-contain object-center brightness-125 contrast-115 saturate-150 drop-shadow-[0_1px_2px_rgba(120,53,15,0.45)] dark:brightness-150 dark:drop-shadow-[0_0_6px_rgba(251,191,36,0.8)]"
              />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2
                  id="maple-plus-modal-title"
                  className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white"
                >
                  Maple+
                </h2>
                {(account?.maplePlus ?? account?.maplePlusActive) && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                    Active
                  </span>
                )}
              </div>
              <p className="text-xs text-[#6B3E26] dark:text-[#D9B8A6]">
                {activeExpiryLabel
                  ? `Active until ${activeExpiryLabel} — extending adds time onto your plan.`
                  : 'Unlock your exclusive golden icon, store discounts, and weekly perks.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeMaplePlusModal}
            aria-label="Close Maple+ modal"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#EAD4C6] bg-white/80 text-[#6B3E26] transition hover:bg-[#FFF0E5] dark:border-[#4A1C08] dark:bg-[#2C1005] dark:text-[#D9B8A6] dark:hover:bg-[#3B1708]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-5 p-6">
          {/* Vertical 3-card radio selector */}
          <div
            role="radiogroup"
            aria-label="Maple+ Subscription Plans"
            className="grid grid-cols-1 gap-3 sm:grid-cols-3"
          >
            {MAPLE_PLUS_PLANS.map((plan) => {
              const isSelected = plan.id === selectedPlan.id;
              return (
                <button
                  key={plan.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => setSelectedPlanId(plan.id)}
                  className={`flex h-full flex-col justify-between gap-4 rounded-xl border p-4 text-left transition-all ${
                    isSelected
                      ? 'border-amber-500 bg-amber-500/12 shadow-[0_0_0_1px_rgba(245,158,11,0.35)] dark:border-amber-400 dark:bg-amber-500/15'
                      : plan.popular
                        ? 'border-amber-500/45 bg-white/90 hover:border-amber-500 dark:border-amber-500/35 dark:bg-[#260E04] dark:hover:border-amber-400'
                        : 'border-[#EAD4C6] bg-white/85 hover:border-[#D99B72] dark:border-[#4A1C08] dark:bg-[#260E04]/80 dark:hover:border-[#7B3516]'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition ${
                          isSelected
                            ? 'border-amber-500 dark:border-amber-400'
                            : 'border-[#C69C84] dark:border-[#7B4B34]'
                        }`}
                      >
                        {isSelected && (
                          <span className="h-2.5 w-2.5 rounded-full bg-amber-500 dark:bg-amber-400" />
                        )}
                      </span>

                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        {plan.popular && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-extrabold tracking-wider text-amber-700 uppercase dark:bg-amber-500/25 dark:text-amber-300">
                            POPULAR
                          </span>
                        )}
                        {plan.discountBadge && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-amber-700 dark:bg-amber-500/25 dark:text-amber-300">
                            {plan.discountBadge}
                          </span>
                        )}
                      </div>
                    </div>

                    <div>
                      <p className="text-base font-extrabold text-slate-900 dark:text-white">
                        {plan.label}
                      </p>
                      {isSelected && (account?.maplePlus ?? account?.maplePlusActive) && (
                        <p className="mt-0.5 text-[11px] font-medium text-[#8C5A3E] dark:text-[#CFA38C]">
                          Selected
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="border-t border-[#EAD4C6]/70 pt-3 dark:border-white/[0.08]">
                    <div className="flex items-baseline gap-1">
                      <span
                        className={`text-xl font-extrabold tabular-nums ${
                          isSelected
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {formatUsdPrice(plan.monthlyPriceUsd)}
                      </span>
                      <span className="text-xs text-[#6B3E26] dark:text-[#CFA38C]">
                        / per month
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] tabular-nums text-[#8C5A3E] dark:text-[#B9876E]">
                      {formatUsdPrice(plan.totalPriceUsd)} total
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Perks */}
          <div className="rounded-xl border border-[#F0D9CB] bg-white/80 p-4 dark:border-[#4A1C08] dark:bg-[#260E04]/80">
            <div className="mb-2.5 flex items-center gap-1.5 text-xs font-extrabold tracking-wider text-[#E25303] uppercase dark:text-amber-300">
              <Sparkles className="h-3.5 w-3.5" />
              Maple+ Perks Included
            </div>
            <ul className="grid gap-2 sm:grid-cols-2">
              {MAPLE_PLUS_PERKS.map((perk) => (
                <li
                  key={perk}
                  className="flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-[#F5E0D5]"
                >
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#E25303]/15 text-[#E25303] dark:bg-amber-500/20 dark:text-amber-300">
                    <Check className="h-2.5 w-2.5 stroke-[3]" />
                  </span>
                  <span>{perk}</span>
                </li>
              ))}
            </ul>
          </div>

          {feedback && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                feedback.ok
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              }`}
            >
              <p>{feedback.text}</p>
              {checkoutUrl && (
                <a
                  href={checkoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#C74602]"
                >
                  Open Tebex Checkout →
                </a>
              )}
            </div>
          )}

          {/* Action CTA */}
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs text-[#6B3E26] dark:text-[#CFA38C]">
              Total due:{' '}
              <span className="font-extrabold tabular-nums text-slate-900 dark:text-white">
                {formatUsdPrice(selectedPlan.totalPriceUsd)}
              </span>{' '}
              ({selectedPlan.label})
            </div>
            <button
              type="button"
              onClick={handleSubscribe}
              disabled={submitting || (Boolean(account) && !isCheckoutReady)}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#E25303] to-amber-500 px-5 py-2.5 text-sm font-bold text-white shadow-md shadow-[#E25303]/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden">
                <img
                  src={siteConfig.assets.maplePlusIcon}
                  alt=""
                  aria-hidden="true"
                  className="block h-full w-full -translate-x-[1.5%] translate-y-[1.8%] scale-[1.65] object-contain object-center brightness-0 invert"
                />
              </span>
              {submitting
                ? 'Creating Checkout…'
                : !account
                  ? 'Sign In to Subscribe'
                  : !isCheckoutReady
                    ? 'Checkout Unavailable'
                    : (account.maplePlus ?? account.maplePlusActive)
                      ? `Extend via Tebex · ${formatUsdPrice(selectedPlan.totalPriceUsd)}`
                      : `Checkout via Tebex · ${formatUsdPrice(selectedPlan.totalPriceUsd)}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
