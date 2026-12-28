import {ChangeEvent, FormEvent, useCallback, useEffect, useState} from 'react';
import {
  Archive,
  ArchiveRestore,
  CalendarClock,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  History,
  ImagePlus,
  Plus,
  ShieldAlert,
  Upload,
  UserCheck,
  UserMinus,
  X,
} from 'lucide-react';
import {
  BADGE_ALLOWED_CATEGORIES,
  MAPLE_ICON_SPECS,
  validateBadgeAssociationInput,
  validateUploadedBadgeImageDataUri,
  type AllowedBadgeCategory,
  type MapleBadgeAssociationType,
} from '../../../shared/mapleIcons';
import {mapleApiRequest} from '../../context/PlatformContext';
import type {
  BadgeOwnershipHistoryDto,
  MapleUserRole,
  PartnerServerDto,
  StoreBadgeCatalogItem,
} from '../../types/platform';
import {EquippedBadgeEmblem, MapleAccountIcon, MaplePlusGoldTag} from '../MaplePlusBadge';

interface StaffBadgesSectionProps {
  actorRole: MapleUserRole;
  onFeedback: (feedback: {ok: boolean; text: string} | null) => void;
}

const CATEGORY_LABELS: Record<AllowedBadgeCategory, string> = {
  partner: 'Partner Server',
  event: 'Event / Campaign',
  special: 'Special',
  creator: 'Creator',
  community: 'Community',
  purchasable: 'Store Purchasable',
  earned: 'Earned',
};

const PREVIEW_ROLE_OPTIONS = [
  {id: 'player', label: 'Regular User (Silver)', isMaplePlus: false},
  {id: 'maple_plus', label: '+Maple (Gold)', isMaplePlus: true},
  {id: 'owner', label: 'Owner (Red)', isMaplePlus: false},
  {id: 'admin', label: 'Admin (Red)', isMaplePlus: false},
  {id: 'development', label: 'Development (Blue)', isMaplePlus: false},
  {id: 'head', label: 'Head (Yellow)', isMaplePlus: false},
  {id: 'moderation', label: 'Moderation (Cyan)', isMaplePlus: false},
  {id: 'production', label: 'Production (Green)', isMaplePlus: false},
  {id: 'creator', label: 'Creator (Purple)', isMaplePlus: false},
  {id: 'partner', label: 'Partner (Magenta)', isMaplePlus: false},
  {id: 'booster', label: 'Booster (Pink)', isMaplePlus: false},
] as const;

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function StaffBadgesSection({actorRole, onFeedback}: StaffBadgesSectionProps) {
  const [badges, setBadges] = useState<StoreBadgeCatalogItem[]>([]);
  const [history, setHistory] = useState<BadgeOwnershipHistoryDto[]>([]);
  const [partners, setPartners] = useState<PartnerServerDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft' | 'archived'>('all');

  // 7-Step Create / Edit Form State
  const [showForm, setShowForm] = useState(false);
  const [editingBadgeId, setEditingBadgeId] = useState<string | null>(null);

  // Step 1: Identifier & Category
  const [idInput, setIdInput] = useState('');
  const [categoryInput, setCategoryInput] = useState<AllowedBadgeCategory>('partner');
  const [colorHexInput, setColorHexInput] = useState('#E25303');
  const [priorityInput, setPriorityInput] = useState('50');

  // Step 2: Uploaded Custom Badge Image (PNG/WEBP/JPEG/GIF)
  const [imageDataUriInput, setImageDataUriInput] = useState<string | null>(null);
  const [existingImagePreviewUrl, setExistingImagePreviewUrl] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [imageValidationError, setImageValidationError] = useState<string | null>(null);

  // Step 3: Name & Description
  const [nameInput, setNameInput] = useState('');
  const [descriptionInput, setDescriptionInput] = useState('');

  // Step 4: Mandatory Partner Server OR Event Association
  const [associationTypeInput, setAssociationTypeInput] =
    useState<MapleBadgeAssociationType>('partner_server');
  const [associatedPartnerIdInput, setAssociatedPartnerIdInput] = useState('');
  const [eventNameInput, setEventNameInput] = useState('');

  // Step 5: Unlock Criteria, Optional Deadline & Store Options
  const [acquisitionSourceInput, setAcquisitionSourceInput] = useState('partner_campaign');
  const [availabilityConditionInput, setAvailabilityConditionInput] = useState('');
  const [campaignDeadlineInput, setCampaignDeadlineInput] = useState('');
  const [isPurchasableInput, setIsPurchasableInput] = useState(false);
  const [isPublicInput, setIsPublicInput] = useState(true);
  const [isActiveInput, setIsActiveInput] = useState(true);
  const [tebexPackageIdInput, setTebexPackageIdInput] = useState('');
  const [priceShardsInput, setPriceShardsInput] = useState('0');
  const [priceUsdInput, setPriceUsdInput] = useState('0.00');

  // Step 6: Interactive Identity Preview
  const [previewRoleChoice, setPreviewRoleChoice] = useState<string>('player');

  // Grant / Revoke state (Published Badges Only)
  const [grantUuidInput, setGrantUuidInput] = useState('');
  const [grantBadgeIdInput, setGrantBadgeIdInput] = useState('');
  const [grantExpiresInput, setGrantExpiresInput] = useState('');
  const [grantReasonInput, setGrantReasonInput] = useState('');

  const isAdmin = actorRole === 'admin';
  const activePartners = partners.filter((p) => p.status !== 'archived');
  const publishedActiveBadges = badges.filter(
    (b) => !b.isArchived && b.isActive && b.isPublished !== false,
  );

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
        const publishable = badgesRes.data.badges.filter(
          (b) => !b.isArchived && b.isActive && b.isPublished !== false,
        );
        setGrantBadgeIdInput((prev) =>
          prev && publishable.some((b) => b.id === prev) ? prev : (publishable[0]?.id ?? ''),
        );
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
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const resetForm = () => {
    setEditingBadgeId(null);
    setIdInput('');
    setCategoryInput('partner');
    setColorHexInput('#E25303');
    setPriorityInput('50');
    setImageDataUriInput(null);
    setExistingImagePreviewUrl(null);
    setUploadedFileName(null);
    setImageValidationError(null);
    setNameInput('');
    setDescriptionInput('');
    setAssociationTypeInput('partner_server');
    setAssociatedPartnerIdInput(activePartners[0]?.id ?? '');
    setEventNameInput('');
    setAcquisitionSourceInput('partner_campaign');
    setAvailabilityConditionInput('');
    setCampaignDeadlineInput('');
    setIsPurchasableInput(false);
    setIsPublicInput(true);
    setIsActiveInput(true);
    setTebexPackageIdInput('');
    setPriceShardsInput('0');
    setPriceUsdInput('0.00');
  };

  const startCreate = () => {
    resetForm();
    if (activePartners.length === 0) {
      setAssociationTypeInput('event');
      setCategoryInput('event');
    }
    setShowForm(true);
  };

  const startEdit = (b: StoreBadgeCatalogItem) => {
    const safeCat: AllowedBadgeCategory = (
      BADGE_ALLOWED_CATEGORIES as readonly string[]
    ).includes(b.category)
      ? (b.category as AllowedBadgeCategory)
      : 'event';
    setEditingBadgeId(b.id);
    setIdInput(b.id);
    setCategoryInput(safeCat);
    setColorHexInput(b.colorHex);
    setPriorityInput(String(b.priority ?? 50));
    setImageDataUriInput(null);
    setExistingImagePreviewUrl(b.iconAssetUrl ?? b.previewImageUrl ?? null);
    setUploadedFileName(null);
    setImageValidationError(null);
    setNameInput(b.name);
    setDescriptionInput(b.description);
    const assocType: MapleBadgeAssociationType =
      b.associationType === 'partner_server' || b.associatedPartnerId ? 'partner_server' : 'event';
    setAssociationTypeInput(assocType);
    setAssociatedPartnerIdInput(b.associatedPartnerId ?? '');
    setEventNameInput(b.eventName ?? '');
    setAcquisitionSourceInput(b.acquisitionSource ?? 'partner_campaign');
    setAvailabilityConditionInput(b.availabilityCondition ?? '');
    setCampaignDeadlineInput(toDatetimeLocalValue(b.campaignDeadlineIso));
    setIsPurchasableInput(Boolean(b.isPurchasable));
    setIsPublicInput(b.isPublic !== false);
    setIsActiveInput(b.isActive !== false);
    setTebexPackageIdInput(b.tebexPackageId ?? '');
    setPriceShardsInput(String(b.priceShards ?? 0));
    setPriceUsdInput(((b.priceUsdCents ?? 0) / 100).toFixed(2));
    setShowForm(true);
  };

  const handleImageFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setImageValidationError(null);
    if (!file) return;

    const lowerType = file.type.toLowerCase();
    if (
      !['image/png', 'image/webp', 'image/jpeg', 'image/jpg', 'image/gif'].includes(lowerType)
    ) {
      setImageValidationError(
        'Only PNG, WEBP, JPEG, or GIF raster image files are allowed (SVG is blocked).',
      );
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setImageValidationError('Badge artwork must be 2 MB or smaller.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const check = validateUploadedBadgeImageDataUri(result);
      if (!check.ok) {
        setImageValidationError(check.error);
        return;
      }
      setImageDataUriInput(check.normalizedDataUri);
      setUploadedFileName(file.name);
    };
    reader.onerror = () => {
      setImageValidationError('Unable to read the selected image file.');
    };
    reader.readAsDataURL(file);
  };

  const saveBadgeWithPublishState = async (publishNow: boolean) => {
    if (!isAdmin) return;
    onFeedback(null);

    if (!idInput.trim()) {
      onFeedback({ok: false, text: 'Step 1 requires a badge ID slug.'});
      return;
    }
    if (!imageDataUriInput && !existingImagePreviewUrl) {
      onFeedback({
        ok: false,
        text: 'Step 2 requires uploading a custom badge image (PNG, WEBP, JPEG, or GIF).',
      });
      return;
    }
    if (nameInput.trim().length < 2 || descriptionInput.trim().length < 4) {
      onFeedback({
        ok: false,
        text: 'Step 3 requires a badge name and description (at least 4 characters).',
      });
      return;
    }

    const assocCheck = validateBadgeAssociationInput({
      associationType: associationTypeInput,
      associatedPartnerId:
        associationTypeInput === 'partner_server' ? associatedPartnerIdInput : null,
      eventName: associationTypeInput === 'event' ? eventNameInput : null,
    });
    if (!assocCheck.ok) {
      onFeedback({ok: false, text: `Step 4: ${assocCheck.error}`});
      return;
    }

    if (availabilityConditionInput.trim().length < 4) {
      onFeedback({
        ok: false,
        text: 'Step 5 requires clear unlock criteria / requirements (at least 4 characters).',
      });
      return;
    }

    setBusy(true);
    try {
      const usdNum = Number(priceUsdInput);
      const priceUsdCents = Number.isFinite(usdNum) && usdNum >= 0 ? Math.round(usdNum * 100) : 0;
      const deadlineIso = campaignDeadlineInput.trim()
        ? new Date(campaignDeadlineInput).toISOString()
        : null;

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
            iconKey: 'custom_upload',
            imageDataUri: imageDataUriInput,
            description: descriptionInput.trim(),
            acquisitionSource: acquisitionSourceInput.trim() || 'partner_campaign',
            availabilityCondition: availabilityConditionInput.trim(),
            associationType: assocCheck.associationType,
            associatedPartnerId: assocCheck.associatedPartnerId,
            eventName: assocCheck.eventName,
            campaignDeadlineIso: deadlineIso,
            tebexPackageId: tebexPackageIdInput.trim() || null,
            priceShards: Math.max(0, Math.round(Number(priceShardsInput) || 0)),
            priceUsdCents,
            priority: Math.round(Number(priorityInput) || 50),
            isPurchasable: isPurchasableInput,
            isPublic: isPublicInput,
            isPublished: publishNow,
            isActive: isActiveInput,
          }),
        },
      );
      if (!res.ok || !res.data.badge) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not save badge catalog item.'});
        return;
      }
      onFeedback({
        ok: true,
        text: publishNow
          ? `Published badge "${res.data.badge.name}" (${res.data.badge.id}).`
          : `Saved draft badge "${res.data.badge.name}" (${res.data.badge.id}).`,
      });
      resetForm();
      setShowForm(false);
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  const handleFormSubmit = (event: FormEvent) => {
    event.preventDefault();
    void saveBadgeWithPublishState(false);
  };

  const handleTogglePublish = async (badge: StoreBadgeCatalogItem) => {
    if (!isAdmin) return;
    setBusy(true);
    onFeedback(null);
    try {
      const nextPublish = badge.isPublished === false;
      const res = await mapleApiRequest<{badge?: StoreBadgeCatalogItem}>(
        `/api/v1/staff/badges/${encodeURIComponent(badge.id)}/publish`,
        {
          method: 'POST',
          body: JSON.stringify({publish: nextPublish}),
        },
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not update badge publish state.'});
        return;
      }
      onFeedback({
        ok: true,
        text: nextPublish
          ? `"${badge.name}" is now Published and eligible for Store/Client/Partner linking.`
          : `"${badge.name}" was unpublished back to Draft.`,
      });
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
    if (statusFilter === 'published') return !b.isArchived && b.isPublished !== false;
    if (statusFilter === 'draft') return !b.isArchived && b.isPublished === false;
    if (statusFilter === 'archived') return Boolean(b.isArchived);
    return true;
  });

  const livePreviewUrl = imageDataUriInput || existingImagePreviewUrl;
  const previewRoleOption =
    PREVIEW_ROLE_OPTIONS.find((r) => r.id === previewRoleChoice) ?? PREVIEW_ROLE_OPTIONS[0];
  const previewPrimaryRoleId =
    previewRoleOption.id === 'maple_plus' ? 'player' : previewRoleOption.id;
  const previewIconSpec =
    MAPLE_ICON_SPECS[
      (previewRoleOption.id === 'maple_plus'
        ? 'maple_plus'
        : previewRoleOption.id) as keyof typeof MAPLE_ICON_SPECS
    ] ?? MAPLE_ICON_SPECS.player;

  return (
    <div className="space-y-6">
      {!isAdmin && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:border-amber-400/25 dark:bg-amber-950/35 dark:text-amber-200">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>Badge creation, publishing, archiving, granting, and revoking require Administrator role.</span>
        </div>
      )}

      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-extrabold text-slate-950 dark:text-white">
            Player Badges Catalog (Partner &amp; Event Emblems)
          </h2>
          <p className="text-xs text-slate-600 dark:text-[#A5A09B]">
            Badges are optional Partner Server or Event emblems displayed <strong>after</strong> a
            player&apos;s username. Official Maple Icons are controlled separately under Roles &amp; Icons.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'all' | 'published' | 'draft' | 'archived')
            }
            aria-label="Filter badges by publish status"
            className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
          >
            <option value="all">All Badges ({badges.length})</option>
            <option value="published">Published</option>
            <option value="draft">Drafts</option>
            <option value="archived">Archived</option>
          </select>

          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                if (showForm) {
                  setShowForm(false);
                  resetForm();
                } else {
                  startCreate();
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-white dark:text-black"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{showForm ? 'Cancel' : 'Create Badge'}</span>
            </button>
          )}
        </div>
      </div>

      {/* 7-Step Manual Badge Creation / Edit Workflow */}
      {showForm && isAdmin && (
        <form
          onSubmit={handleFormSubmit}
          className="space-y-5 rounded-xl border border-[#E25303]/30 bg-white p-5 dark:border-white/15 dark:bg-[#19191D]"
        >
          <div className="flex items-center justify-between border-b border-slate-900/10 pb-3 dark:border-white/10">
            <div>
              <h3 className="font-display text-sm font-extrabold text-slate-950 dark:text-white">
                {editingBadgeId
                  ? `Edit Badge: ${editingBadgeId}`
                  : '7-Step Player Badge Creation Workflow'}
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                Every badge starts manually with uploaded artwork, clear partner/event attribution,
                and explicit publishing before players can earn or equip it.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              aria-label="Close badge workflow"
              className="rounded p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Step 1: Initiate Badge + Slug + Category */}
          <div className="rounded-xl border border-slate-900/10 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-[#141416]">
            <p className="text-xs font-bold text-slate-950 dark:text-white">
              Step 1 · Badge Identifier &amp; Category
            </p>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                  Badge ID (slug)
                </label>
                <input
                  required
                  disabled={Boolean(editingBadgeId)}
                  value={idInput}
                  onChange={(e) => setIdInput(e.target.value)}
                  placeholder="summer_smp_2026"
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 font-mono text-xs text-slate-950 disabled:opacity-60 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                  Category
                </label>
                <select
                  value={categoryInput}
                  onChange={(e) => setCategoryInput(e.target.value as AllowedBadgeCategory)}
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                >
                  {BADGE_ALLOWED_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                  Accent Hex
                </label>
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(colorHexInput) ? colorHexInput : '#E25303'}
                    onChange={(e) => setColorHexInput(e.target.value)}
                    className="h-8 w-10 cursor-pointer rounded border border-slate-900/12 bg-transparent"
                  />
                  <input
                    required
                    value={colorHexInput}
                    onChange={(e) => setColorHexInput(e.target.value)}
                    className="w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                  Priority
                </label>
                <input
                  type="number"
                  value={priorityInput}
                  onChange={(e) => setPriorityInput(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                />
              </div>
            </div>
          </div>

          {/* Step 2: Upload Custom Badge Artwork */}
          <div className="rounded-xl border border-slate-900/10 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-[#141416]">
            <p className="text-xs font-bold text-slate-950 dark:text-white">
              Step 2 · Upload Custom Badge Image (PNG, WEBP, JPEG, or GIF)
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
              Required custom artwork rendered after the player&apos;s username. Official Maple
              Icons and SVG files are rejected.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-dashed border-slate-900/20 bg-white dark:border-white/20 dark:bg-[#19191D]">
                {livePreviewUrl ? (
                  <img
                    src={livePreviewUrl}
                    alt="Uploaded badge preview"
                    className="h-11 w-11 rounded object-contain"
                  />
                ) : (
                  <ImagePlus className="h-5 w-5 text-slate-400" aria-hidden="true" />
                )}
              </div>

              <div className="flex-1 space-y-1.5">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-900/15 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:border-[#E25303] dark:border-white/15 dark:bg-[#19191D] dark:text-white">
                  <Upload className="h-3.5 w-3.5 text-[#E25303]" />
                  <span>
                    {uploadedFileName
                      ? `Selected: ${uploadedFileName}`
                      : existingImagePreviewUrl
                        ? 'Replace Badge Image'
                        : 'Upload Badge Image File'}
                  </span>
                  <input
                    type="file"
                    accept="image/png,image/webp,image/jpeg,image/gif"
                    onChange={handleImageFileChange}
                    className="sr-only"
                  />
                </label>
                {imageValidationError && (
                  <p className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                    {imageValidationError}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Step 3: Badge Name & Description */}
          <div className="rounded-xl border border-slate-900/10 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-[#141416]">
            <p className="text-xs font-bold text-slate-950 dark:text-white">
              Step 3 · Badge Name &amp; Description
            </p>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                  Display Name
                </label>
                <input
                  required
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Summer SMP Champion"
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                  Description (min 4 characters)
                </label>
                <input
                  required
                  value={descriptionInput}
                  onChange={(e) => setDescriptionInput(e.target.value)}
                  placeholder="Awarded to players who completed the Summer SMP tournament."
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                />
              </div>
            </div>
          </div>

          {/* Step 4: Mandatory Partner Server OR Event Association */}
          <div className="rounded-xl border border-slate-900/10 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-[#141416]">
            <p className="text-xs font-bold text-slate-950 dark:text-white">
              Step 4 · Partner Server or Event Association (Required)
            </p>
            <div className="mt-3 flex flex-wrap gap-3">
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-white">
                <input
                  type="radio"
                  name="badge-association-type"
                  checked={associationTypeInput === 'partner_server'}
                  onChange={() => setAssociationTypeInput('partner_server')}
                />
                <span>Partner Server</span>
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-white">
                <input
                  type="radio"
                  name="badge-association-type"
                  checked={associationTypeInput === 'event'}
                  onChange={() => setAssociationTypeInput('event')}
                />
                <span>Event / Campaign</span>
              </label>
            </div>

            <div className="mt-3">
              {associationTypeInput === 'partner_server' ? (
                <div>
                  <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                    Select Partner Server
                  </label>
                  <select
                    required
                    value={associatedPartnerIdInput}
                    onChange={(e) => setAssociatedPartnerIdInput(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                  >
                    <option value="">Choose a Partner Server…</option>
                    {activePartners.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.minecraftAddress})
                      </option>
                    ))}
                  </select>
                  {activePartners.length === 0 && (
                    <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
                      No active Partner Servers exist yet — switch to &ldquo;Event / Campaign&rdquo;
                      above or create a Partner Server first.
                    </p>
                  )}
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                    Event Name (min 2 characters)
                  </label>
                  <input
                    required
                    value={eventNameInput}
                    onChange={(e) => setEventNameInput(e.target.value)}
                    placeholder="Maple Winter Tournament 2026"
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Step 5: Earning Requirements, Optional Deadline & Store Options */}
          <div className="rounded-xl border border-slate-900/10 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-[#141416]">
            <p className="text-xs font-bold text-slate-950 dark:text-white">
              Step 5 · Unlock Criteria, Campaign Deadline &amp; Availability
            </p>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                  Unlock Criteria (min 4 chars)
                </label>
                <input
                  required
                  value={availabilityConditionInput}
                  onChange={(e) => setAvailabilityConditionInput(e.target.value)}
                  placeholder="Play 60 minutes on Partner SMP before event ends"
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                  Acquisition Source
                </label>
                <input
                  value={acquisitionSourceInput}
                  onChange={(e) => setAcquisitionSourceInput(e.target.value)}
                  placeholder="partner_campaign / event_reward / tebex"
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                  Campaign Deadline (Optional)
                </label>
                <input
                  type="datetime-local"
                  value={campaignDeadlineInput}
                  onChange={(e) => setCampaignDeadlineInput(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                />
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-700 dark:text-[#D2CCC6]">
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
                  checked={isActiveInput}
                  onChange={(e) => setIsActiveInput(e.target.checked)}
                />
                <span>Active</span>
              </label>
            </div>

            {isPurchasableInput && (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                    Price (Maple Shards)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={priceShardsInput}
                    onChange={(e) => setPriceShardsInput(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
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
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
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
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Step 6: Live Identity Lockup Preview */}
          <div className="rounded-xl border border-slate-900/10 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-[#141416]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-slate-950 dark:text-white">
                  Step 6 · Live Identity Lockup Preview
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                  Verify order: <strong>[Official Maple Icon]</strong> before username,{' '}
                  <strong>[Uploaded Badge]</strong> strictly after username.
                </p>
              </div>
              <select
                aria-label="Preview player primary role"
                value={previewRoleChoice}
                onChange={(e) => setPreviewRoleChoice(e.target.value)}
                className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
              >
                {PREVIEW_ROLE_OPTIONS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-900/10 bg-white px-4 py-3 dark:border-white/12 dark:bg-[#19191D]">
              <div className="inline-flex flex-wrap items-center gap-2">
                <MapleAccountIcon
                  primaryRoleId={previewPrimaryRoleId}
                  isMaplePlus={previewRoleOption.isMaplePlus}
                  iconAssetPath={previewIconSpec.assetPath}
                  source={
                    previewRoleOption.isMaplePlus
                      ? 'maple_plus'
                      : previewPrimaryRoleId === 'player'
                        ? 'default'
                        : 'primary_role'
                  }
                  roleTitle={previewIconSpec.label}
                  sizeClassName="h-5 w-5"
                />
                <span className="font-display text-sm font-bold text-slate-950 dark:text-white">
                  SampleMaplePlayer
                </span>
                {previewRoleOption.isMaplePlus && <MaplePlusGoldTag />}
                {livePreviewUrl ? (
                  <EquippedBadgeEmblem
                    badge={{
                      id: idInput.trim() || 'preview_badge',
                      name: nameInput.trim() || 'Preview Badge',
                      iconAssetUrl: livePreviewUrl,
                      previewImageUrl: livePreviewUrl,
                    }}
                    sizeClassName="h-5 w-5"
                  />
                ) : (
                  <span className="rounded border border-dashed border-slate-300 px-2 py-0.5 text-[10px] text-slate-400 dark:border-white/15">
                    Upload badge image in Step 2
                  </span>
                )}
              </div>

              <span className="font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                Icon: {previewIconSpec.label} ({previewIconSpec.colorName})
              </span>
            </div>
          </div>

          {/* Step 7: Explicit Save Draft vs Save & Publish */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-900/10 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-[#141416]">
            <p className="text-xs text-slate-600 dark:text-[#A5A09B]">
              <strong>Step 7 · Save or Publish:</strong> Draft badges stay hidden from Store,
              Client API, and Partner grants until explicitly published.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl border border-slate-900/15 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100 dark:hover:bg-[#232329] disabled:opacity-50 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
              >
                {busy ? 'Saving…' : 'Save as Draft'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void saveBadgeWithPublishState(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{busy ? 'Publishing…' : 'Save & Publish Badge'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Direct Admin Grant / Revoke (Published Badges Only) */}
      {isAdmin && (
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
          <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
            Grant or Revoke Published Badge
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
              {publishedActiveBadges.length === 0 ? (
                <option value="">No published badges yet</option>
              ) : (
                publishedActiveBadges.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.category})
                  </option>
                ))
              )}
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
          <div className="mt-3 flex flex-wrap items-center gap-2">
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
            {publishedActiveBadges.length === 0 && (
              <span className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                Create and publish at least one badge above before granting to players.
              </span>
            )}
          </div>
        </div>
      )}

      {/* Badge Catalog Grid or Clean Empty State */}
      {loading ? (
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-8 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#19191D]/90 dark:text-[#A5A09B]">
          Loading badges catalog…
        </div>
      ) : filteredBadges.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-900/15 bg-white/95 p-8 text-center dark:border-white/15 dark:bg-[#19191D]/90">
          <p className="font-display text-sm font-bold text-slate-950 dark:text-white">
            {badges.length === 0
              ? 'No player badges created yet'
              : 'No badges match the selected filter'}
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500 dark:text-[#A5A09B]">
            {badges.length === 0
              ? 'Badge catalogs start empty. Official Maple Icons are automatic under Roles & Icons; use the 7-step workflow above whenever staff want to create a custom Partner Server or Event badge.'
              : 'Switch the status filter or create a new badge using the button above.'}
          </p>
          {isAdmin && !showForm && badges.length === 0 && (
            <button
              type="button"
              onClick={startCreate}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602] dark:bg-white dark:text-black"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Create First Badge</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredBadges.map((b) => {
            const isPublished = b.isPublished !== false;
            return (
              <div
                key={b.id}
                className="flex flex-col justify-between rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-900/10 bg-slate-50 dark:border-white/15 dark:bg-[#141416]">
                        <EquippedBadgeEmblem
                          badge={{
                            id: b.id,
                            name: b.name,
                            iconAssetUrl: b.iconAssetUrl,
                            previewImageUrl: b.previewImageUrl,
                            eventName: b.eventName,
                            associatedPartnerName: b.associatedPartnerName,
                          }}
                          sizeClassName="h-8 w-8"
                        />
                      </div>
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
                          : isPublished && b.isActive
                            ? 'bg-emerald-600/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {b.isArchived
                        ? 'Archived'
                        : !isPublished
                          ? 'Draft'
                          : b.isActive
                            ? 'Published'
                            : 'Inactive'}
                    </span>
                  </div>

                  {b.description && (
                    <p className="mt-2.5 line-clamp-2 text-xs text-slate-600 dark:text-[#A5A09B]">
                      {b.description}
                    </p>
                  )}

                  <div className="mt-2 space-y-1 font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                    <p>
                      {b.associatedPartnerName
                        ? `Partner: ${b.associatedPartnerName}`
                        : b.eventName
                          ? `Event: ${b.eventName}`
                          : `Source: ${b.acquisitionSource ?? 'manual'}`}
                    </p>
                    {b.availabilityCondition && (
                      <p className="line-clamp-1 font-sans text-[11px]">
                        Criteria: {b.availabilityCondition}
                      </p>
                    )}
                    {b.campaignDeadlineIso && (
                      <p className="inline-flex items-center gap-1">
                        <CalendarClock className="h-3 w-3" />
                        <span>Ends {new Date(b.campaignDeadlineIso).toLocaleString()}</span>
                      </p>
                    )}
                  </div>
                </div>

                {isAdmin && (
                  <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-slate-900/10 pt-3 dark:border-white/10">
                    {!b.isArchived && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleTogglePublish(b)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#E25303] dark:border-white/15 dark:bg-[#141416] dark:text-white"
                      >
                        {isPublished ? (
                          <>
                            <EyeOff className="h-3 w-3" />
                            <span>Unpublish</span>
                          </>
                        ) : (
                          <>
                            <Eye className="h-3 w-3 text-emerald-600" />
                            <span>Publish</span>
                          </>
                        )}
                      </button>
                    )}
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
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:hover:bg-[#1F1F25] dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6]"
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
            );
          })}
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
