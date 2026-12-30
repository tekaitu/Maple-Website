import {FormEvent, useState} from 'react';
import {CheckCircle2, Loader2, Shield, Sparkles, X} from 'lucide-react';
import type {StoreCosmeticDto} from '../../../../shared/bbmodel';
import {mapleApiRequest} from '../../../context/PlatformContext';

interface CosmeticAvailabilityModalProps {
  cosmetic: StoreCosmeticDto;
  canEdit: boolean;
  onClose: () => void;
  onUpdated: (updated: StoreCosmeticDto) => void;
  onFeedback: (feedback: {ok: boolean; text: string}) => void;
}

function toIsoInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 16);
}

function fromIsoInput(val: string): string | null {
  const trimmed = val.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function splitCsv(raw: string): string[] {
  return raw
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function CosmeticAvailabilityModal({
  cosmetic,
  canEdit,
  onClose,
  onUpdated,
  onFeedback,
}: CosmeticAvailabilityModalProps) {
  const [busy, setBusy] = useState(false);
  const [makingFree, setMakingFree] = useState(false);

  const [isFree, setIsFree] = useState(Boolean(cosmetic.isFree || cosmetic.priceCurrency === 'FREE'));
  const [priceShards, setPriceShards] = useState(String(cosmetic.priceShards ?? 0));
  const [priceUsd, setPriceUsd] = useState(
    cosmetic.priceUsdCents !== null && cosmetic.priceUsdCents !== undefined
      ? (cosmetic.priceUsdCents / 100).toFixed(2)
      : '',
  );
  const [purchaseEnabled, setPurchaseEnabled] = useState(
    cosmetic.purchaseEnabled ?? !cosmetic.isFree,
  );
  const [storeListed, setStoreListed] = useState(cosmetic.storeListed ?? true);
  const [visibilityMode, setVisibilityMode] = useState<'public' | 'unlisted' | 'hidden'>(
    cosmetic.visibilityMode ?? 'public',
  );
  const [isPublished, setIsPublished] = useState(Boolean(cosmetic.isPublished));
  const [manuallyDisabled, setManuallyDisabled] = useState(Boolean(cosmetic.manuallyDisabled));
  const [claimEnabled, setClaimEnabled] = useState(Boolean(cosmetic.claimEnabled));
  const [claimVisibility, setClaimVisibility] = useState<'public' | 'restricted' | 'disabled'>(() => {
    const raw = cosmetic.claimVisibility as string | undefined;
    if (raw === 'targeted' || raw === 'restricted') return 'restricted';
    if (raw === 'disabled') return 'disabled';
    return 'public';
  });
  const [claimEligibilityMode, setClaimEligibilityMode] = useState<'everyone' | 'restricted'>(
    cosmetic.claimEligibilityMode ?? 'everyone',
  );
  const [claimRequireVerifiedMinecraft, setClaimRequireVerifiedMinecraft] = useState(
    cosmetic.claimRequireVerifiedMinecraft ?? true,
  );
  const [claimRequireMaplePlus, setClaimRequireMaplePlus] = useState(
    Boolean(cosmetic.claimRequireMaplePlus),
  );
  const [allowedRoles, setAllowedRoles] = useState(
    (cosmetic.claimAllowedRoles ?? []).join(', '),
  );
  const [allowedUserIds, setAllowedUserIds] = useState(
    (cosmetic.claimAllowedUserIds ?? []).join(', '),
  );
  const [allowedUuids, setAllowedUuids] = useState(
    (cosmetic.claimAllowedMinecraftUuids ?? []).join(', '),
  );
  const [maxTotalClaims, setMaxTotalClaims] = useState(
    cosmetic.maxTotalClaims !== null && cosmetic.maxTotalClaims !== undefined
      ? String(cosmetic.maxTotalClaims)
      : '',
  );
  const [maxClaimsPerAccount, setMaxClaimsPerAccount] = useState(
    String(cosmetic.maxClaimsPerAccount ?? 1),
  );
  const [autoCloseAtLimit, setAutoCloseAtLimit] = useState(cosmetic.autoCloseAtLimit ?? true);
  const [autoGrantEnabled, setAutoGrantEnabled] = useState(Boolean(cosmetic.autoGrantEnabled));
  const [ownershipDurationType, setOwnershipDurationType] = useState<'permanent' | 'time_limited'>(
    cosmetic.ownershipDurationType ?? 'permanent',
  );
  const [ownershipDurationDays, setOwnershipDurationDays] = useState(
    cosmetic.ownershipDurationDays ? String(cosmetic.ownershipDurationDays) : '30',
  );
  const [publishStartsAt, setPublishStartsAt] = useState(toIsoInput(cosmetic.publishStartsAtIso));
  const [publishEndsAt, setPublishEndsAt] = useState(toIsoInput(cosmetic.publishEndsAtIso));
  const [claimStartsAt, setClaimStartsAt] = useState(toIsoInput(cosmetic.claimStartsAtIso));
  const [claimEndsAt, setClaimEndsAt] = useState(toIsoInput(cosmetic.claimEndsAtIso));
  const [staffNotes, setStaffNotes] = useState(cosmetic.staffNotes ?? '');

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    try {
      const parsedUsd = priceUsd.trim() ? Math.round(Number(priceUsd) * 100) : null;
      const res = await mapleApiRequest<{cosmetic: StoreCosmeticDto; error?: string}>(
        `/api/v1/staff/cosmetics/${encodeURIComponent(cosmetic.id)}/distribution`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            isFree,
            priceCurrency: isFree ? 'FREE' : parsedUsd && parsedUsd > 0 ? 'USD' : 'LEAF',
            priceShards: isFree ? 0 : Math.max(0, Math.round(Number(priceShards) || 0)),
            priceUsdCents: isFree ? null : parsedUsd && Number.isFinite(parsedUsd) ? parsedUsd : null,
            purchaseEnabled: isFree ? false : purchaseEnabled,
            storeListed,
            visibilityMode,
            isPublished,
            manuallyDisabled,
            claimEnabled,
            claimVisibility,
            claimEligibilityMode,
            claimRequireVerifiedMinecraft,
            claimRequireMaplePlus,
            claimAllowedRoles: splitCsv(allowedRoles),
            claimAllowedUserIds: splitCsv(allowedUserIds),
            claimAllowedMinecraftUuids: splitCsv(allowedUuids),
            maxTotalClaims: maxTotalClaims.trim() ? Math.max(0, Math.round(Number(maxTotalClaims) || 0)) : null,
            maxClaimsPerAccount: Math.max(1, Math.round(Number(maxClaimsPerAccount) || 1)),
            autoCloseAtLimit,
            autoGrantEnabled,
            ownershipDurationType,
            ownershipDurationDays:
              ownershipDurationType === 'time_limited'
                ? Math.max(1, Math.round(Number(ownershipDurationDays) || 30))
                : null,
            publishStartsAtIso: fromIsoInput(publishStartsAt),
            publishEndsAtIso: fromIsoInput(publishEndsAt),
            claimStartsAtIso: fromIsoInput(claimStartsAt),
            claimEndsAtIso: fromIsoInput(claimEndsAt),
            staffNotes,
          }),
        },
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not save availability settings.'});
        return;
      }
      onFeedback({
        ok: true,
        text: `Updated availability & distribution rules for "${res.data.cosmetic.name}".`,
      });
      onUpdated(res.data.cosmetic);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handleMakeFreeForEveryone = async () => {
    if (!canEdit) return;
    setMakingFree(true);
    try {
      const res = await mapleApiRequest<{cosmetic: StoreCosmeticDto; error?: string}>(
        `/api/v1/staff/cosmetics/${encodeURIComponent(cosmetic.id)}/remove-restrictions`,
        {method: 'POST'},
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not remove claim restrictions.'});
        return;
      }
      onFeedback({
        ok: true,
        text: `"${res.data.cosmetic.name}" is now Free for Everyone with unlimited public claiming.`,
      });
      onUpdated(res.data.cosmetic);
      onClose();
    } finally {
      setMakingFree(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Availability settings for ${cosmetic.name}`}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-900/15 bg-white shadow-2xl dark:border-white/15 dark:bg-[#16161B] dark:text-white"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-900/10 px-5 py-4 dark:border-white/10">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#E25303] dark:text-[#F09A5A]">
              Independent Availability &amp; Distribution
            </p>
            <h3 className="font-display text-lg font-extrabold text-slate-950 dark:text-white">
              {cosmetic.name}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-[#A5A09B]">
              Store listing, pricing, public claiming, eligibility, and delivery are configured independently.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close availability modal"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-900/12 text-slate-500 hover:bg-slate-100 dark:border-white/15 dark:text-[#A5A09B] dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSave(e)} className="overflow-y-auto p-5 space-y-5">
          {/* One-click Make Free for Everyone */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-50/70 p-3.5 dark:border-emerald-400/25 dark:bg-emerald-950/30">
            <div className="flex items-start gap-2.5">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div>
                <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                  Quick Unlock: Make Free for Everyone
                </p>
                <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                  Sets price to Free, enables unlimited public claim, clears role/user restrictions, and removes manual disables.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={!canEdit || makingFree || busy}
              onClick={() => void handleMakeFreeForEveryone()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {makingFree ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              <span>Make Free for Everyone</span>
            </button>
          </div>

          {/* 1. Pricing & Store Listing */}
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-900/10 bg-slate-50/70 p-4 sm:grid-cols-2 dark:border-white/10 dark:bg-[#111115]">
            <div className="sm:col-span-2">
              <p className="text-xs font-bold text-slate-950 dark:text-white">Pricing &amp; Store Listing</p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
              <input
                type="checkbox"
                checked={isFree}
                disabled={!canEdit}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setIsFree(checked);
                  if (checked) {
                    setPriceShards('0');
                    setPriceUsd('');
                    setPurchaseEnabled(false);
                  }
                }}
              />
              <span>Free Cosmetic (no payment or checkout required)</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
              <input
                type="checkbox"
                checked={storeListed}
                disabled={!canEdit}
                onChange={(e) => setStoreListed(e.target.checked)}
              />
              <span>Listed in Public Store Grid</span>
            </label>

            {!isFree && (
              <>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                    Shards Price
                  </label>
                  <input
                    type="number"
                    min={0}
                    disabled={!canEdit}
                    value={priceShards}
                    onChange={(e) => setPriceShards(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#1A1A20] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                    USD Price (optional)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    disabled={!canEdit}
                    value={priceUsd}
                    onChange={(e) => setPriceUsd(e.target.value)}
                    placeholder="e.g. 4.99"
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#1A1A20] dark:text-white"
                  />
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                  <input
                    type="checkbox"
                    checked={purchaseEnabled}
                    disabled={!canEdit}
                    onChange={(e) => setPurchaseEnabled(e.target.checked)}
                  />
                  <span>Purchase Enabled</span>
                </label>
              </>
            )}

            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                Visibility Mode
              </label>
              <select
                value={visibilityMode}
                disabled={!canEdit}
                onChange={(e) => setVisibilityMode(e.target.value as 'public' | 'unlisted' | 'hidden')}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:border-white/15 dark:bg-[#1A1A20] dark:text-white"
              >
                <option value="public">Public</option>
                <option value="unlisted">Unlisted (direct link / claimable off-store)</option>
                <option value="hidden">Hidden (admin/grant only)</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                <input
                  type="checkbox"
                  checked={isPublished}
                  disabled={!canEdit}
                  onChange={(e) => setIsPublished(e.target.checked)}
                />
                <span>Published</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
                <input
                  type="checkbox"
                  checked={manuallyDisabled}
                  disabled={!canEdit}
                  onChange={(e) => setManuallyDisabled(e.target.checked)}
                />
                <span>Manually Disabled</span>
              </label>
            </div>
          </div>

          {/* 2. Claiming & Delivery */}
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-900/10 bg-slate-50/70 p-4 sm:grid-cols-2 dark:border-white/10 dark:bg-[#111115]">
            <div className="sm:col-span-2 flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-950 dark:text-white">
                Free Claim &amp; Delivery Rules
              </p>
              <span className="font-mono text-[10px] text-slate-500 dark:text-[#A5A09B]">
                Current claims: {(cosmetic.claimsCount ?? 0).toLocaleString()}
                {cosmetic.maxTotalClaims ? ` / ${cosmetic.maxTotalClaims.toLocaleString()}` : ' / ∞'}
              </span>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
              <input
                type="checkbox"
                checked={claimEnabled}
                disabled={!canEdit}
                onChange={(e) => setClaimEnabled(e.target.checked)}
              />
              <span>Public Claim Enabled</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
              <input
                type="checkbox"
                checked={autoGrantEnabled}
                disabled={!canEdit}
                onChange={(e) => setAutoGrantEnabled(e.target.checked)}
              />
              <span>Auto-Grant to Eligible Players</span>
            </label>

            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                Claim Visibility
              </label>
              <select
                value={claimVisibility}
                disabled={!canEdit}
                onChange={(e) => setClaimVisibility(e.target.value as 'public' | 'restricted' | 'disabled')}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:border-white/15 dark:bg-[#1A1A20] dark:text-white"
              >
                <option value="public">Public</option>
                <option value="restricted">Restricted</option>
                <option value="disabled">Disabled</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                Audience / Eligibility
              </label>
              <select
                value={claimEligibilityMode}
                disabled={!canEdit}
                onChange={(e) => setClaimEligibilityMode(e.target.value as 'everyone' | 'restricted')}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:border-white/15 dark:bg-[#1A1A20] dark:text-white"
              >
                <option value="everyone">Everyone</option>
                <option value="restricted">Restricted to Selected Users / Roles</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                Total Claim Cap (blank = unlimited)
              </label>
              <input
                type="number"
                min={0}
                disabled={!canEdit}
                value={maxTotalClaims}
                onChange={(e) => setMaxTotalClaims(e.target.value)}
                placeholder="Unlimited"
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#1A1A20] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                Claims per Account
              </label>
              <input
                type="number"
                min={1}
                disabled={!canEdit}
                value={maxClaimsPerAccount}
                onChange={(e) => setMaxClaimsPerAccount(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#1A1A20] dark:text-white"
              />
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
              <input
                type="checkbox"
                checked={claimRequireVerifiedMinecraft}
                disabled={!canEdit}
                onChange={(e) => setClaimRequireVerifiedMinecraft(e.target.checked)}
              />
              <span>Require Verified Minecraft Account</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
              <input
                type="checkbox"
                checked={claimRequireMaplePlus}
                disabled={!canEdit}
                onChange={(e) => setClaimRequireMaplePlus(e.target.checked)}
              />
              <span>Require Maple+</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#D2CCC6] sm:col-span-2">
              <input
                type="checkbox"
                checked={autoCloseAtLimit}
                disabled={!canEdit}
                onChange={(e) => setAutoCloseAtLimit(e.target.checked)}
              />
              <span>Auto-close claims when total cap is reached</span>
            </label>

            {claimEligibilityMode === 'restricted' && (
              <>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                    Allowed Roles (comma-separated, e.g. admin, staff, partner)
                  </label>
                  <input
                    disabled={!canEdit}
                    value={allowedRoles}
                    onChange={(e) => setAllowedRoles(e.target.value)}
                    placeholder="admin, staff, vip"
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#1A1A20] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                    Allowed Maple User IDs
                  </label>
                  <textarea
                    rows={2}
                    disabled={!canEdit}
                    value={allowedUserIds}
                    onChange={(e) => setAllowedUserIds(e.target.value)}
                    placeholder="usr_..."
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#1A1A20] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                    Allowed Minecraft UUIDs
                  </label>
                  <textarea
                    rows={2}
                    disabled={!canEdit}
                    value={allowedUuids}
                    onChange={(e) => setAllowedUuids(e.target.value)}
                    placeholder="UUIDs (dashed or compact)"
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#1A1A20] dark:text-white"
                  />
                </div>
              </>
            )}
          </div>

          {/* 3. Ownership Duration & Scheduling */}
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-900/10 bg-slate-50/70 p-4 sm:grid-cols-2 dark:border-white/10 dark:bg-[#111115]">
            <div className="sm:col-span-2">
              <p className="text-xs font-bold text-slate-950 dark:text-white">Ownership Duration &amp; Schedule</p>
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                Ownership Type
              </label>
              <select
                value={ownershipDurationType}
                disabled={!canEdit}
                onChange={(e) => setOwnershipDurationType(e.target.value as 'permanent' | 'time_limited')}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:border-white/15 dark:bg-[#1A1A20] dark:text-white"
              >
                <option value="permanent">Permanent</option>
                <option value="time_limited">Time-Limited</option>
              </select>
            </div>
            {ownershipDurationType === 'time_limited' && (
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                  Duration (Days)
                </label>
                <input
                  type="number"
                  min={1}
                  disabled={!canEdit}
                  value={ownershipDurationDays}
                  onChange={(e) => setOwnershipDurationDays(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#1A1A20] dark:text-white"
                />
              </div>
            )}

            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                Claim Window Starts (UTC)
              </label>
              <input
                type="datetime-local"
                disabled={!canEdit}
                value={claimStartsAt}
                onChange={(e) => setClaimStartsAt(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#1A1A20] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                Claim Window Ends (UTC)
              </label>
              <input
                type="datetime-local"
                disabled={!canEdit}
                value={claimEndsAt}
                onChange={(e) => setClaimEndsAt(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#1A1A20] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                Publish Starts (UTC)
              </label>
              <input
                type="datetime-local"
                disabled={!canEdit}
                value={publishStartsAt}
                onChange={(e) => setPublishStartsAt(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#1A1A20] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                Publish Ends (UTC)
              </label>
              <input
                type="datetime-local"
                disabled={!canEdit}
                value={publishEndsAt}
                onChange={(e) => setPublishEndsAt(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#1A1A20] dark:text-white"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                Internal Staff Notes
              </label>
              <textarea
                rows={2}
                disabled={!canEdit}
                value={staffNotes}
                onChange={(e) => setStaffNotes(e.target.value)}
                placeholder="Optional distribution context for admins…"
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs text-slate-950 dark:border-white/15 dark:bg-[#1A1A20] dark:text-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-900/10 pt-4 dark:border-white/10">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
              <Shield className="h-3.5 w-3.5" />
              <span>Paid Tebex/Shards ownership records are always preserved.</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-900/12 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:text-[#D2CCC6] dark:hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canEdit || busy || makingFree}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-50"
              >
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Save Availability Rules</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
