import {FormEvent, useCallback, useEffect, useState} from 'react';
import {
  Archive,
  ArchiveRestore,
  Award,
  Edit3,
  History,
  Plus,
  ShieldAlert,
  UserCheck,
  UserMinus,
  X,
} from 'lucide-react';
import {mapleApiRequest} from '../../context/PlatformContext';
import type {
  BadgeCategory,
  BadgeOwnershipHistoryDto,
  MapleUserRole,
  PartnerServerDto,
  StoreBadgeCatalogItem,
} from '../../types/platform';

interface StaffBadgesSectionProps {
  actorRole: MapleUserRole;
  onFeedback: (feedback: {ok: boolean; text: string} | null) => void;
}

const BADGE_CATEGORY_OPTIONS: {value: BadgeCategory; label: string}[] = [
  {value: 'partner', label: 'Partner'},
  {value: 'event', label: 'Event'},
  {value: 'special', label: 'Special'},
  {value: 'creator', label: 'Creator'},
  {value: 'community', label: 'Community'},
  {value: 'purchasable', label: 'Purchasable'},
  {value: 'earned', label: 'Earned'},
  {value: 'subscription', label: 'Subscription'},
  {value: 'staff', label: 'Staff'},
];

export function StaffBadgesSection({actorRole, onFeedback}: StaffBadgesSectionProps) {
  const [badges, setBadges] = useState<StoreBadgeCatalogItem[]>([]);
  const [history, setHistory] = useState<BadgeOwnershipHistoryDto[]>([]);
  const [partners, setPartners] = useState<PartnerServerDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showArchivedFilter, setShowArchivedFilter] = useState<'all' | 'active' | 'archived'>('all');

  // Form state
  const [showForm, setShowForm] = useState(false);
  const [idInput, setIdInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [categoryInput, setCategoryInput] = useState<BadgeCategory>('earned');
  const [colorHexInput, setColorHexInput] = useState('#22C55E');
  const [iconKeyInput, setIconKeyInput] = useState('maple_star');
  const [iconAssetUrlInput, setIconAssetUrlInput] = useState('');
  const [previewImageUrlInput, setPreviewImageUrlInput] = useState('');
  const [descriptionInput, setDescriptionInput] = useState('');
  const [acquisitionSourceInput, setAcquisitionSourceInput] = useState('manual_grant');
  const [availabilityConditionInput, setAvailabilityConditionInput] = useState('');
  const [associatedPartnerIdInput, setAssociatedPartnerIdInput] = useState('');
  const [tebexPackageIdInput, setTebexPackageIdInput] = useState('');
  const [priceShardsInput, setPriceShardsInput] = useState('0');
  const [priceUsdInput, setPriceUsdInput] = useState('0.00');
  const [priorityInput, setPriorityInput] = useState('50');
  const [isPurchasableInput, setIsPurchasableInput] = useState(false);
  const [isPublicInput, setIsPublicInput] = useState(true);
  const [isPublishedInput, setIsPublishedInput] = useState(true);
  const [isActiveInput, setIsActiveInput] = useState(true);

  // Grant / Revoke state
  const [grantUuidInput, setGrantUuidInput] = useState('');
  const [grantBadgeIdInput, setGrantBadgeIdInput] = useState('');
  const [grantExpiresInput, setGrantExpiresInput] = useState('');
  const [grantReasonInput, setGrantReasonInput] = useState('');

  const isAdmin = actorRole === 'admin';

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [badgesRes, historyRes, partnersRes] = await Promise.all([
        mapleApiRequest<{badges?: StoreBadgeCatalogItem[]}>(
          '/api/v1/staff/badges?includeArchived=true',
        ),
        mapleApiRequest<{history?: BadgeOwnershipHistoryDto[]}>(
          '/api/v1/staff/badges/history?limit=50',
        ),
        mapleApiRequest<{servers?: PartnerServerDto[]}>(
          '/api/v1/staff/partners?includeArchived=true',
        ),
      ]);
      if (badgesRes.ok && Array.isArray(badgesRes.data.badges)) {
        setBadges(badgesRes.data.badges);
        if (!grantBadgeIdInput && badgesRes.data.badges.length > 0) {
          setGrantBadgeIdInput(badgesRes.data.badges[0].id);
        }
      }
      if (historyRes.ok && Array.isArray(historyRes.data.history)) {
        setHistory(historyRes.data.history);
      }
      if (partnersRes.ok && Array.isArray(partnersRes.data.servers)) {
        setPartners(partnersRes.data.servers);
      }
    } finally {
      setLoading(false);
    }
  }, [grantBadgeIdInput]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const resetForm = () => {
    setIdInput('');
    setNameInput('');
    setCategoryInput('earned');
    setColorHexInput('#22C55E');
    setIconKeyInput('maple_star');
    setIconAssetUrlInput('');
    setPreviewImageUrlInput('');
    setDescriptionInput('');
    setAcquisitionSourceInput('manual_grant');
    setAvailabilityConditionInput('');
    setAssociatedPartnerIdInput('');
    setTebexPackageIdInput('');
    setPriceShardsInput('0');
    setPriceUsdInput('0.00');
    setPriorityInput('50');
    setIsPurchasableInput(false);
    setIsPublicInput(true);
    setIsPublishedInput(true);
    setIsActiveInput(true);
  };

  const startEdit = (b: StoreBadgeCatalogItem) => {
    setIdInput(b.id);
    setNameInput(b.name);
    setCategoryInput(b.category);
    setColorHexInput(b.colorHex);
    setIconKeyInput(b.iconKey);
    setIconAssetUrlInput(b.iconAssetUrl ?? '');
    setPreviewImageUrlInput(b.previewImageUrl ?? '');
    setDescriptionInput(b.description);
    setAcquisitionSourceInput(b.acquisitionSource ?? 'manual_grant');
    setAvailabilityConditionInput(b.availabilityCondition ?? '');
    setAssociatedPartnerIdInput(b.associatedPartnerId ?? '');
    setTebexPackageIdInput(b.tebexPackageId ?? '');
    setPriceShardsInput(String(b.priceShards ?? 0));
    setPriceUsdInput(((b.priceUsdCents ?? 0) / 100).toFixed(2));
    setPriorityInput(String(b.priority ?? 50));
    setIsPurchasableInput(Boolean(b.isPurchasable));
    setIsPublicInput(b.isPublic !== false);
    setIsPublishedInput(b.isPublished !== false);
    setIsActiveInput(b.isActive !== false);
    setShowForm(true);
  };

  const handleSaveCatalogBadge = async (event: FormEvent) => {
    event.preventDefault();
    if (!isAdmin) return;
    setBusy(true);
    onFeedback(null);
    try {
      const usdNum = Number(priceUsdInput);
      const priceUsdCents = Number.isFinite(usdNum) && usdNum >= 0 ? Math.round(usdNum * 100) : 0;
      const res = await mapleApiRequest<{badge?: StoreBadgeCatalogItem}>(
        '/api/v1/staff/badges/catalog',
        {
          method: 'POST',
          body: JSON.stringify({
            id: idInput.trim(),
            name: nameInput.trim(),
            category: categoryInput,
            colorHex: colorHexInput.trim(),
            colorToken: categoryInput,
            iconKey: iconKeyInput.trim() || 'maple_star',
            iconAssetUrl: iconAssetUrlInput.trim() || null,
            previewImageUrl: previewImageUrlInput.trim() || null,
            description: descriptionInput.trim(),
            acquisitionSource: acquisitionSourceInput.trim() || 'manual_grant',
            availabilityCondition: availabilityConditionInput.trim() || null,
            associatedPartnerId: associatedPartnerIdInput.trim() || null,
            tebexPackageId: tebexPackageIdInput.trim() || null,
            priceShards: Math.max(0, Math.round(Number(priceShardsInput) || 0)),
            priceUsdCents,
            priority: Math.round(Number(priorityInput) || 50),
            isPurchasable: isPurchasableInput,
            isPublic: isPublicInput,
            isPublished: isPublishedInput,
            isActive: isActiveInput,
          }),
        },
      );
      if (!res.ok || !res.data.badge) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not save badge catalog item.'});
        return;
      }
      onFeedback({ok: true, text: `Saved badge ${res.data.badge.name} (${res.data.badge.id}).`});
      resetForm();
      setShowForm(false);
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  const handleToggleArchive = async (badge: StoreBadgeCatalogItem) => {
    if (!isAdmin) return;
    setBusy(true);
    onFeedback(null);
    try {
      const nextArchive = !badge.isArchived;
      const res = await mapleApiRequest<{badge?: StoreBadgeCatalogItem}>(
        `/api/v1/staff/badges/${encodeURIComponent(badge.id)}/archive`,
        {
          method: 'POST',
          body: JSON.stringify({archive: nextArchive}),
        },
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not update badge archive status.'});
        return;
      }
      onFeedback({
        ok: true,
        text: `${badge.name} has been ${nextArchive ? 'archived' : 'restored'}.`,
      });
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  const handleGrantOrRevoke = async (mode: 'grant' | 'revoke') => {
    if (!isAdmin || !grantUuidInput.trim() || !grantBadgeIdInput.trim()) return;
    setBusy(true);
    onFeedback(null);
    try {
      const url = mode === 'grant' ? '/api/v1/staff/badges/grant' : '/api/v1/staff/badges/revoke';
      const payload =
        mode === 'grant'
          ? {
              minecraftUuid: grantUuidInput.trim(),
              badgeId: grantBadgeIdInput.trim(),
              expiresAtIso: grantExpiresInput.trim()
                ? new Date(grantExpiresInput).toISOString()
                : null,
              reason: grantReasonInput.trim() || null,
            }
          : {
              minecraftUuid: grantUuidInput.trim(),
              badgeId: grantBadgeIdInput.trim(),
              reason: grantReasonInput.trim() || null,
            };
      const res = await mapleApiRequest<{ok?: boolean}>(url, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? `Unable to ${mode} badge.`});
        return;
      }
      onFeedback({
        ok: true,
        text: `${mode === 'grant' ? 'Granted' : 'Revoked'} badge ${grantBadgeIdInput} for ${grantUuidInput}.`,
      });
      setGrantReasonInput('');
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  const filteredBadges = badges.filter((b) => {
    if (showArchivedFilter === 'active') return !b.isArchived;
    if (showArchivedFilter === 'archived') return Boolean(b.isArchived);
    return true;
  });

  return (
    <div className="space-y-6">
      {!isAdmin && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:border-amber-400/25 dark:bg-amber-950/35 dark:text-amber-200">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>Catalog creation, archiving, granting, and revoking require Administrator role.</span>
        </div>
      )}

      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-extrabold text-slate-950 dark:text-white">
            Cosmetic Profile Badges
          </h2>
          <p className="text-xs text-slate-600 dark:text-[#A5A09B]">
            Players may equip at most one badge at a time across the Website, Launcher, and Mod.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={showArchivedFilter}
            onChange={(e) => setShowArchivedFilter(e.target.value as 'all' | 'active' | 'archived')}
            aria-label="Filter badges by archive status"
            className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
          >
            <option value="all">All Badges</option>
            <option value="active">Active Only</option>
            <option value="archived">Archived Only</option>
          </select>

          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                if (showForm) {
                  setShowForm(false);
                  resetForm();
                } else {
                  resetForm();
                  setShowForm(true);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-white dark:text-black"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{showForm ? 'Cancel' : 'New Badge'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Create / Edit Form */}
      {showForm && isAdmin && (
        <form
          onSubmit={(e) => void handleSaveCatalogBadge(e)}
          className="space-y-4 rounded-xl border border-[#E25303]/30 bg-white p-5 dark:border-white/15 dark:bg-[#19191D]"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-extrabold text-slate-950 dark:text-white">
              Create / Update Badge
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              className="rounded p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Badge ID (slug)
              </label>
              <input
                required
                value={idInput}
                onChange={(e) => setIdInput(e.target.value)}
                placeholder="winter-2026-champion"
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Display Name
              </label>
              <input
                required
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Winter Champion"
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Category
              </label>
              <select
                value={categoryInput}
                onChange={(e) => setCategoryInput(e.target.value as BadgeCategory)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              >
                {BADGE_CATEGORY_OPTIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Color Hex
              </label>
              <div className="mt-1 flex items-center gap-2">
                <input
                  type="color"
                  value={/^#[0-9a-fA-F]{6}$/.test(colorHexInput) ? colorHexInput : '#22C55E'}
                  onChange={(e) => setColorHexInput(e.target.value)}
                  className="h-8 w-10 cursor-pointer rounded border border-slate-900/12 bg-transparent"
                />
                <input
                  required
                  value={colorHexInput}
                  onChange={(e) => setColorHexInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Icon Key
              </label>
              <input
                value={iconKeyInput}
                onChange={(e) => setIconKeyInput(e.target.value)}
                placeholder="maple_star"
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Associated Partner Server
              </label>
              <select
                value={associatedPartnerIdInput}
                onChange={(e) => setAssociatedPartnerIdInput(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              >
                <option value="">None</option>
                {partners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.slug})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Price (Maple Leaf&apos;s)
              </label>
              <input
                type="number"
                min={0}
                value={priceShardsInput}
                onChange={(e) => setPriceShardsInput(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Price (USD $)
              </label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={priceUsdInput}
                onChange={(e) => setPriceUsdInput(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Tebex Package ID (Optional)
              </label>
              <input
                value={tebexPackageIdInput}
                onChange={(e) => setTebexPackageIdInput(e.target.value)}
                placeholder="Optional Tebex ID"
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Icon Asset URL (Optional)
              </label>
              <input
                value={iconAssetUrlInput}
                onChange={(e) => setIconAssetUrlInput(e.target.value)}
                placeholder="https://..."
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Preview Image URL (Optional)
              </label>
              <input
                value={previewImageUrlInput}
                onChange={(e) => setPreviewImageUrlInput(e.target.value)}
                placeholder="https://..."
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Priority
              </label>
              <input
                type="number"
                value={priorityInput}
                onChange={(e) => setPriorityInput(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Acquisition Source
              </label>
              <input
                value={acquisitionSourceInput}
                onChange={(e) => setAcquisitionSourceInput(e.target.value)}
                placeholder="manual_grant / partner_campaign / tebex"
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Availability Condition
              </label>
              <input
                value={availabilityConditionInput}
                onChange={(e) => setAvailabilityConditionInput(e.target.value)}
                placeholder="Play 60 min on Partner SMP..."
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
              Description
            </label>
            <textarea
              rows={2}
              value={descriptionInput}
              onChange={(e) => setDescriptionInput(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-4 text-xs text-slate-700 dark:text-[#D2CCC6]">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={isPurchasableInput}
                  onChange={(e) => setIsPurchasableInput(e.target.checked)}
                />
                <span>Purchasable in Store</span>
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={isPublicInput}
                  onChange={(e) => setIsPublicInput(e.target.checked)}
                />
                <span>Public Profile Visible</span>
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={isPublishedInput}
                  onChange={(e) => setIsPublishedInput(e.target.checked)}
                />
                <span>Published</span>
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={isActiveInput}
                  onChange={(e) => setIsActiveInput(e.target.checked)}
                />
                <span>Active</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
            >
              {busy ? 'Saving…' : 'Save Badge'}
            </button>
          </div>
        </form>
      )}

      {/* Direct Admin Grant / Revoke */}
      {isAdmin && (
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
          <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
            Grant or Revoke Player Badge
          </h3>
          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <input
              value={grantUuidInput}
              onChange={(e) => setGrantUuidInput(e.target.value)}
              placeholder="Minecraft UUID"
              className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
            />
            <select
              value={grantBadgeIdInput}
              onChange={(e) => setGrantBadgeIdInput(e.target.value)}
              className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
            >
              {badges.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.category})
                </option>
              ))}
            </select>
            <input
              type="datetime-local"
              value={grantExpiresInput}
              onChange={(e) => setGrantExpiresInput(e.target.value)}
              aria-label="Badge grant expiration"
              className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
            />
            <input
              value={grantReasonInput}
              onChange={(e) => setGrantReasonInput(e.target.value)}
              placeholder="Reason (optional)"
              className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
            />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || !grantUuidInput.trim() || !grantBadgeIdInput}
              onClick={() => void handleGrantOrRevoke('grant')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
            >
              <UserCheck className="h-3.5 w-3.5" />
              <span>Grant Badge</span>
            </button>
            <button
              type="button"
              disabled={busy || !grantUuidInput.trim() || !grantBadgeIdInput}
              onClick={() => void handleGrantOrRevoke('revoke')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-700 hover:bg-red-100 disabled:opacity-50 dark:bg-red-950/40 dark:text-red-300"
            >
              <UserMinus className="h-3.5 w-3.5" />
              <span>Revoke Badge</span>
            </button>
          </div>
        </div>
      )}

      {/* Badge Catalog Grid */}
      {loading ? (
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-8 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#19191D]/90 dark:text-[#A5A09B]">
          Loading badges catalog…
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredBadges.map((b) => (
            <div
              key={b.id}
              className="flex flex-col justify-between rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-900/10 dark:border-white/15"
                      style={{backgroundColor: `${b.colorHex}20`, color: b.colorHex}}
                    >
                      <Award className="h-4 w-4" />
                    </span>
                    <div>
                      <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                        {b.name}
                      </h3>
                      <p className="font-mono text-[10px] text-slate-500 dark:text-[#A5A09B]">
                        {b.id} · {b.category}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                      b.isArchived
                        ? 'bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-[#A5A09B]'
                        : b.isActive
                          ? 'bg-emerald-600/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {b.isArchived ? 'Archived' : b.isActive ? 'Active' : 'Inactive'}
                  </span>
                </div>

                {b.description && (
                  <p className="mt-2.5 line-clamp-2 text-xs text-slate-600 dark:text-[#A5A09B]">
                    {b.description}
                  </p>
                )}

                <p className="mt-2 font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                  {b.isPurchasable
                    ? `${b.priceShards.toLocaleString()} Maple Leaf's / $${(b.priceUsdCents / 100).toFixed(2)}`
                    : `Source: ${b.acquisitionSource ?? 'grant'}`}
                </p>
              </div>

              {isAdmin && (
                <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-900/10 pt-3 dark:border-white/10">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => startEdit(b)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#E25303] dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  >
                    <Edit3 className="h-3 w-3" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleToggleArchive(b)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6]"
                  >
                    {b.isArchived ? (
                      <>
                        <ArchiveRestore className="h-3 w-3" />
                        <span>Restore</span>
                      </>
                    ) : (
                      <>
                        <Archive className="h-3 w-3" />
                        <span>Archive</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Badge Ownership History */}
      <div className="rounded-xl border border-slate-900/10 bg-white/95 dark:border-white/12 dark:bg-[#19191D]/90">
        <div className="flex items-center gap-2 border-b border-slate-900/10 px-4 py-3 dark:border-white/10">
          <History className="h-4 w-4 text-[#E25303]" />
          <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
            Badge Ownership &amp; Equip History
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-900/10 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:text-[#A5A09B]">
              <tr>
                <th className="px-3.5 py-2.5">When</th>
                <th className="px-3.5 py-2.5">Player</th>
                <th className="px-3.5 py-2.5">Badge</th>
                <th className="px-3.5 py-2.5">Action</th>
                <th className="px-3.5 py-2.5">Actor</th>
                <th className="px-3.5 py-2.5">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900/10 dark:divide-white/10">
              {history.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500 dark:text-[#A5A09B]">
                    No badge history recorded yet.
                  </td>
                </tr>
              ) : (
                history.map((h) => (
                  <tr key={h.id} className="hover:bg-slate-50 dark:hover:bg-[#202024]/50">
                    <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                      {new Date(h.createdAtIso).toLocaleString()}
                    </td>
                    <td className="px-3.5 py-2.5 font-semibold text-slate-950 dark:text-white">
                      {h.minecraftUsername ?? h.minecraftUuid.slice(0, 12)}
                    </td>
                    <td className="px-3.5 py-2.5 text-slate-800 dark:text-[#D2CCC6]">
                      {h.badgeName ?? h.badgeId}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[11px] text-[#E25303] dark:text-[#F09A5A]">
                      {h.actionType}
                    </td>
                    <td className="px-3.5 py-2.5 text-slate-600 dark:text-[#A5A09B]">
                      {h.actorHandle ? `@${h.actorHandle}` : 'System'}
                    </td>
                    <td className="px-3.5 py-2.5 text-slate-600 dark:text-[#A5A09B]">
                      {h.reason ?? '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
