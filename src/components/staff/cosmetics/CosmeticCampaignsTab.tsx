import {
  AlertCircle,
  Loader2,
  OctagonAlert,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import type {StoreCosmeticDto} from '../../../../shared/bbmodel';
import type {
  CampaignStatus,
  CampaignVisibility,
  CosmeticFieldErrorMap,
  StaffCampaignDto,
} from '../../../../shared/cosmeticManagement';
import {mapleApiRequest} from '../../../context/PlatformContext';

interface CosmeticCampaignsTabProps {
  cosmetics: StoreCosmeticDto[];
  onNotice: (type: 'success' | 'error', text: string) => void;
}

function toLocalDatetimeInput(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function localInputToIso(val: string): string | null {
  const trimmed = val.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

const STATUS_BADGE: Record<string, string> = {
  active: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  upcoming: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  paused: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  sold_out: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  closed: 'bg-slate-500/15 text-slate-700 dark:text-slate-300',
  ended: 'bg-slate-500/15 text-slate-700 dark:text-slate-300',
  draft: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
};

export function CosmeticCampaignsTab({cosmetics, onNotice}: CosmeticCampaignsTabProps) {
  const [campaigns, setCampaigns] = useState<StaffCampaignDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [editing, setEditing] = useState<StaffCampaignDto | 'new' | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<CosmeticFieldErrorMap>({});
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);

  // Campaign form state
  const [cosmeticId, setCosmeticId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<CampaignStatus>('draft');
  const [visibility, setVisibility] = useState<CampaignVisibility>('public');
  const [maxTotalClaims, setMaxTotalClaims] = useState('100');
  const [perAccountLimit, setPerAccountLimit] = useState('1');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [autoCloseAtLimit, setAutoCloseAtLimit] = useState(true);
  const [requiredRole, setRequiredRole] = useState('');
  const [requireVerifiedMinecraft, setRequireVerifiedMinecraft] = useState(true);
  const [requireMaplePlus, setRequireMaplePlus] = useState(false);
  const [retainAfterEnd, setRetainAfterEnd] = useState(true);
  const [allowedRolesText, setAllowedRolesText] = useState('');
  const [allowedUuidsText, setAllowedUuidsText] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const res = await mapleApiRequest<{campaigns?: StaffCampaignDto[]}>(
      '/api/v1/staff/cosmetics/campaigns',
    );
    setLoading(false);
    if (!res.ok) {
      setLoadError(res.data.error ?? 'Could not load free claim campaigns.');
      return;
    }
    setCampaigns(Array.isArray(res.data.campaigns) ? res.data.campaigns : []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    setEditing('new');
    setFormError(null);
    setFieldErrors({});
    setCosmeticId(cosmetics[0]?.id ?? '');
    setName('');
    setDescription('');
    setStatus('draft');
    setVisibility('public');
    setMaxTotalClaims('100');
    setPerAccountLimit('1');
    setStartsAt('');
    setEndsAt('');
    setAutoCloseAtLimit(true);
    setRequiredRole('');
    setRequireVerifiedMinecraft(true);
    setRequireMaplePlus(false);
    setRetainAfterEnd(true);
    setAllowedRolesText('');
    setAllowedUuidsText('');
  };

  const openEdit = (cmp: StaffCampaignDto) => {
    setEditing(cmp);
    setFormError(null);
    setFieldErrors({});
    setCosmeticId(cmp.cosmeticId);
    setName(cmp.name);
    setDescription(cmp.description);
    setStatus(cmp.status);
    setVisibility(cmp.visibility);
    setMaxTotalClaims(cmp.maxTotalClaims === null ? '' : String(cmp.maxTotalClaims));
    setPerAccountLimit(String(cmp.perAccountLimit));
    setStartsAt(toLocalDatetimeInput(cmp.startsAtIso));
    setEndsAt(toLocalDatetimeInput(cmp.endsAtIso));
    setAutoCloseAtLimit(cmp.autoCloseAtLimit);
    setRequiredRole(cmp.requiredRole ?? '');
    setRequireVerifiedMinecraft(cmp.requireVerifiedMinecraft);
    setRequireMaplePlus(cmp.requireMaplePlus);
    setRetainAfterEnd(cmp.retainAfterEnd);
    setAllowedRolesText((cmp.eligibilityRules.allowedRoles ?? []).join(', '));
    setAllowedUuidsText((cmp.eligibilityRules.allowedMinecraftUuids ?? []).join('\n'));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || !editing) return;
    setFormError(null);
    setFieldErrors({});

    const payload = {
      ...(editing === 'new' ? {cosmeticId} : {}),
      name: name.trim(),
      description: description.trim(),
      status,
      visibility,
      maxTotalClaims: maxTotalClaims.trim() ? Number(maxTotalClaims.trim()) : null,
      perAccountLimit: Number(perAccountLimit.trim() || '1'),
      startsAtIso: localInputToIso(startsAt),
      endsAtIso: localInputToIso(endsAt),
      autoCloseAtLimit,
      requiredRole: requiredRole.trim() || null,
      requireVerifiedMinecraft,
      requireMaplePlus,
      retainAfterEnd,
      eligibilityRules: {
        allowedRoles: allowedRolesText
          .split(',')
          .map((r) => r.trim())
          .filter(Boolean),
        allowedMinecraftUuids: allowedUuidsText
          .split(/[\n,\s]+/)
          .map((u) => u.trim())
          .filter(Boolean),
      },
    };

    submittingRef.current = true;
    setSaving(true);
    try {
      const isNew = editing === 'new';
      const url = isNew
        ? '/api/v1/staff/cosmetics/campaigns'
        : `/api/v1/staff/cosmetics/campaigns/${encodeURIComponent(editing.id)}`;
      const res = await mapleApiRequest<{
        campaign?: StaffCampaignDto;
        fieldErrors?: CosmeticFieldErrorMap;
      }>(url, {
        method: isNew ? 'POST' : 'PATCH',
        body: JSON.stringify(payload),
      });
      if (!res.ok || !res.data.campaign) {
        setFieldErrors((res.data as {fieldErrors?: CosmeticFieldErrorMap}).fieldErrors ?? {});
        setFormError(res.data.error ?? 'Could not save campaign.');
        return;
      }
      onNotice(
        'success',
        isNew ? `Created campaign "${res.data.campaign.name}".` : `Updated campaign "${res.data.campaign.name}".`,
      );
      setEditing(null);
      await load();
    } finally {
      setSaving(false);
      submittingRef.current = false;
    }
  };

  const handlePauseToggle = async (cmp: StaffCampaignDto, paused: boolean, emergency = false) => {
    setBusyId(cmp.id);
    const res = await mapleApiRequest<{campaign?: StaffCampaignDto}>(
      `/api/v1/staff/cosmetics/campaigns/${encodeURIComponent(cmp.id)}/pause`,
      {
        method: 'POST',
        body: JSON.stringify({
          paused,
          emergency,
          reason: emergency ? 'Emergency pause triggered from Staff Panel' : paused ? 'Paused by staff' : null,
        }),
      },
    );
    setBusyId(null);
    if (!res.ok) {
      onNotice('error', res.data.error ?? 'Failed to update campaign status.');
      return;
    }
    onNotice(
      'success',
      paused
        ? `${emergency ? 'Emergency paused' : 'Paused'} "${cmp.name}".`
        : `Resumed "${cmp.name}".`,
    );
    await load();
  };

  const inputClass = (key?: string) =>
    `w-full rounded-xl border bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-[#E25303] focus:outline-none dark:bg-[#0F0F13] dark:text-white ${
      key && fieldErrors[key] ? 'border-rose-500' : 'border-slate-900/15 dark:border-white/15'
    }`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
            Free Claim Campaigns
          </h3>
          <p className="text-xs text-slate-500 dark:text-[#9A948E]">
            Atomic server-enforced limited drops with scheduling, eligibility checks, and emergency pause.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-900/15 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#232329] dark:border-white/15 dark:bg-[#19191D] dark:text-[#D2CCC6]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={openCreate}
            disabled={cosmetics.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Campaign</span>
          </button>
        </div>
      </div>

      {loadError && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:bg-rose-950/45 dark:text-rose-200">
          {loadError}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-14 text-xs text-slate-500">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Loading campaigns…
        </div>
      ) : campaigns.length === 0 ? (
        <div className="rounded-2xl border border-slate-900/10 bg-white px-6 py-12 text-center text-xs text-slate-500 dark:border-white/10 dark:bg-[#19191D] dark:text-[#9A948E]">
          No free claim campaigns configured yet. Click <strong>New Campaign</strong> to create one.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {campaigns.map((cmp) => {
            const pct =
              cmp.maxTotalClaims && cmp.maxTotalClaims > 0
                ? Math.min(100, Math.round((cmp.claimedCount / cmp.maxTotalClaims) * 100))
                : 0;
            const isPaused = cmp.emergencyPaused || cmp.status === 'paused';
            return (
              <article
                key={cmp.id}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-900/10 bg-white p-5 dark:border-white/10 dark:bg-[#19191D]"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                            STATUS_BADGE[cmp.effectiveStatus] ?? STATUS_BADGE.draft
                          }`}
                        >
                          {cmp.emergencyPaused ? 'Emergency Paused' : cmp.effectiveStatus.replace('_', ' ')}
                        </span>
                        <span className="text-[11px] font-medium capitalize text-slate-500 dark:text-[#9A948E]">
                          {cmp.visibility}
                        </span>
                      </div>
                      <h4 className="mt-1.5 truncate font-display text-sm font-bold text-slate-950 dark:text-white">
                        {cmp.name}
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-[#9A948E]">
                        Cosmetic: <span className="font-semibold text-slate-700 dark:text-[#D2CCC6]">{cmp.cosmeticName ?? cmp.cosmeticId}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEdit(cmp)}
                      className="rounded-lg border border-slate-900/10 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-white/10 dark:text-[#C7C2BC] dark:hover:bg-white/10"
                      aria-label={`Edit ${cmp.name}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {cmp.description && (
                    <p className="mt-2 line-clamp-2 text-xs text-slate-600 dark:text-[#A5A09B]">
                      {cmp.description}
                    </p>
                  )}

                  {/* Progress / Capacity */}
                  <div className="mt-4 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                      <span className="text-slate-600 dark:text-[#C7C2BC]">
                        {cmp.claimedCount} claimed
                        {cmp.maxTotalClaims !== null ? ` of ${cmp.maxTotalClaims}` : ' (unlimited)'}
                      </span>
                      {cmp.remainingCount !== null && (
                        <span className="font-bold text-slate-900 dark:text-white">
                          {cmp.remainingCount} remaining
                        </span>
                      )}
                    </div>
                    {cmp.maxTotalClaims !== null && (
                      <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
                        <div
                          className="h-full rounded-full bg-[#E25303] transition-all"
                          style={{width: `${pct}%`}}
                        />
                      </div>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-[#9A948E]">
                    <span>Limit/account: {cmp.perAccountLimit}</span>
                    {cmp.requireVerifiedMinecraft && <span>Verified MC required</span>}
                    {cmp.requireMaplePlus && <span>Maple+ required</span>}
                    {cmp.requiredRole && <span>Role: {cmp.requiredRole}</span>}
                    {cmp.startsAtIso && <span>Starts {new Date(cmp.startsAtIso).toLocaleDateString()}</span>}
                    {cmp.endsAtIso && <span>Ends {new Date(cmp.endsAtIso).toLocaleDateString()}</span>}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-slate-900/10 pt-3 dark:border-white/10">
                  {isPaused ? (
                    <button
                      type="button"
                      disabled={busyId === cmp.id}
                      onClick={() => void handlePauseToggle(cmp, false)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 px-3 py-1.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-500/10 disabled:opacity-50 dark:text-emerald-300"
                    >
                      <Play className="h-3 w-3" />
                      <span>Resume</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={busyId === cmp.id}
                        onClick={() => void handlePauseToggle(cmp, true, false)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/35 px-3 py-1.5 text-[11px] font-semibold text-amber-700 hover:bg-amber-500/10 disabled:opacity-50 dark:text-amber-300"
                      >
                        <Pause className="h-3 w-3" />
                        <span>Pause</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === cmp.id}
                        onClick={() => void handlePauseToggle(cmp, true, true)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/35 px-3 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-500/10 disabled:opacity-50 dark:text-rose-300"
                      >
                        <OctagonAlert className="h-3 w-3" />
                        <span>Emergency Pause</span>
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Create / Edit Campaign Modal */}
      {editing && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => !saving && setEditing(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-5"
        >
          <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-900/15 bg-white shadow-2xl dark:border-white/15 dark:bg-[#16161B]"
          >
            <div className="flex items-center justify-between border-b border-slate-900/10 px-5 py-3.5 dark:border-white/10">
              <h4 className="font-display text-base font-bold text-slate-950 dark:text-white">
                {editing === 'new' ? 'Create Free Claim Campaign' : `Edit Campaign · ${editing.name}`}
              </h4>
              <button
                type="button"
                onClick={() => !saving && setEditing(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <div className="mx-5 mt-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/45 dark:text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {editing === 'new' && (
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Cosmetic *
                  </label>
                  <select
                    value={cosmeticId}
                    onChange={(e) => setCosmeticId(e.target.value)}
                    className={inputClass('cosmeticId')}
                  >
                    {cosmetics.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.isPublished ? 'Published' : c.isArchived ? 'Archived' : 'Draft'})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Campaign Name *
                  </label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Launch Celebration Drop"
                    className={inputClass('name')}
                  />
                  {fieldErrors.name && <p className="mt-1 text-[11px] text-rose-500">{fieldErrors.name}</p>}
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as CampaignStatus)}
                    className={inputClass()}
                  >
                    <option value="draft">Draft</option>
                    <option value="active">Active</option>
                    <option value="paused">Paused</option>
                    <option value="closed">Closed</option>
                    <option value="ended">Ended</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className={inputClass()}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Max Total Claims
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Unlimited"
                    value={maxTotalClaims}
                    onChange={(e) => setMaxTotalClaims(e.target.value)}
                    className={inputClass('maxTotalClaims')}
                  />
                  {fieldErrors.maxTotalClaims && (
                    <p className="mt-1 text-[11px] text-rose-500">{fieldErrors.maxTotalClaims}</p>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Per Account Limit *
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={perAccountLimit}
                    onChange={(e) => setPerAccountLimit(e.target.value)}
                    className={inputClass('perAccountLimit')}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Visibility
                  </label>
                  <select
                    value={visibility}
                    onChange={(e) => setVisibility(e.target.value as CampaignVisibility)}
                    className={inputClass()}
                  >
                    <option value="public">Public</option>
                    <option value="targeted">Targeted Allowlist</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Starts At
                  </label>
                  <input
                    type="datetime-local"
                    value={startsAt}
                    onChange={(e) => setStartsAt(e.target.value)}
                    className={inputClass('startsAtIso')}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Ends At
                  </label>
                  <input
                    type="datetime-local"
                    value={endsAt}
                    onChange={(e) => setEndsAt(e.target.value)}
                    className={inputClass('endsAtIso')}
                  />
                  {fieldErrors.endsAtIso && (
                    <p className="mt-1 text-[11px] text-rose-500">{fieldErrors.endsAtIso}</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Required Role (optional)
                  </label>
                  <input
                    value={requiredRole}
                    onChange={(e) => setRequiredRole(e.target.value)}
                    placeholder="e.g. creator, partner, admin"
                    className={inputClass()}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-4 pt-4">
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-[#D2CCC6]">
                    <input
                      type="checkbox"
                      checked={requireVerifiedMinecraft}
                      onChange={(e) => setRequireVerifiedMinecraft(e.target.checked)}
                    />
                    <span>Verified MC</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-[#D2CCC6]">
                    <input
                      type="checkbox"
                      checked={requireMaplePlus}
                      onChange={(e) => setRequireMaplePlus(e.target.checked)}
                    />
                    <span>Maple+ Only</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-[#D2CCC6]">
                    <input
                      type="checkbox"
                      checked={autoCloseAtLimit}
                      onChange={(e) => setAutoCloseAtLimit(e.target.checked)}
                    />
                    <span>Auto-close</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-[#D2CCC6]">
                    <input
                      type="checkbox"
                      checked={retainAfterEnd}
                      onChange={(e) => setRetainAfterEnd(e.target.checked)}
                    />
                    <span>Retain ownership</span>
                  </label>
                </div>
              </div>

              {visibility === 'targeted' && (
                <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-900/10 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-[#111116] sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                      Allowed Roles (comma-separated)
                    </label>
                    <input
                      value={allowedRolesText}
                      onChange={(e) => setAllowedRolesText(e.target.value)}
                      placeholder="staff, creator, partner"
                      className={inputClass()}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                      Allowed Minecraft UUIDs (one per line)
                    </label>
                    <textarea
                      rows={2}
                      value={allowedUuidsText}
                      onChange={(e) => setAllowedUuidsText(e.target.value)}
                      placeholder="uuid without or with dashes"
                      className={inputClass()}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-900/10 px-5 py-3.5 dark:border-white/10">
              <button
                type="button"
                disabled={saving}
                onClick={() => setEditing(null)}
                className="rounded-xl border border-slate-900/15 px-4 py-2 text-xs font-semibold text-slate-700 dark:border-white/15 dark:text-[#D2CCC6]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-60"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{saving ? 'Saving…' : editing === 'new' ? 'Create Campaign' : 'Save Campaign'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
