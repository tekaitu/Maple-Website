import {
  AlertCircle,
  AlertTriangle,
  Box,
  CheckCircle2,
  Clock,
  DollarSign,
  FileCode2,
  Image as ImageIcon,
  Layers,
  Loader2,
  Save,
  ShieldCheck,
  StickyNote,
  X,
} from 'lucide-react';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  COSMETIC_CATEGORY_LABELS,
  parseAndValidateBbmodel,
  type CosmeticCategory,
  type StoreCosmeticDto,
} from '../../../../shared/bbmodel';
import {
  serializeCosmeticEditorDistributionDraft,
  validateAnimationMetadataDraft,
  type CosmeticAvailabilityMode,
  type CosmeticFieldErrorMap,
  type CosmeticOwnershipDurationType,
  type CosmeticPriceCurrency,
} from '../../../../shared/cosmeticManagement';
import {mapleApiRequest} from '../../../context/PlatformContext';
import {resolveStaffCapePreviewSources} from '../../../lib/capeLoader';
import {Cape3DViewer} from '../../Cape3DViewer';

type EditorTab = 'general' | 'pricing' | 'inventory' | 'scheduling' | 'ownership' | 'notes';
type SaveState = 'idle' | 'saving' | 'saved' | 'failed';

interface CosmeticEditorModalProps {
  mode: 'create' | 'edit';
  initialCosmetic: StoreCosmeticDto | null;
  onClose: () => void;
  onSaved: (cosmetic: StoreCosmeticDto, message: string, warnings?: string[]) => void;
}

const CATEGORIES: CosmeticCategory[] = [
  'cloaks',
  'wings',
  'hats',
  'back_items',
  'nametags',
  'pets',
  'other',
];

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

function parseStrictNonNegIntInput(raw: string, label: string, allowEmpty = false): {ok: true; value: number | null} | {ok: false; error: string} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return allowEmpty ? {ok: true, value: null} : {ok: false, error: `${label} is required.`};
  }
  if (!/^\d+$/.test(trimmed)) {
    return {ok: false, error: `${label} must be a whole number (0 or higher).`};
  }
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num > 10_000_000) {
    return {ok: false, error: `${label} is out of range.`};
  }
  return {ok: true, value: num};
}

function parseStrictUsdCents(raw: string): {ok: true; value: number | null} | {ok: false; error: string} {
  const trimmed = raw.trim();
  if (!trimmed) return {ok: true, value: null};
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) {
    return {ok: false, error: 'Enter a valid USD amount (e.g. 4.99).'};
  }
  const cents = Math.round(Number(trimmed) * 100);
  if (!Number.isFinite(cents) || cents < 0 || cents > 10_000_000) {
    return {ok: false, error: 'USD price is out of range.'};
  }
  return {ok: true, value: cents};
}

export function CosmeticEditorModal({
  mode,
  initialCosmetic,
  onClose,
  onSaved,
}: CosmeticEditorModalProps) {
  const isEdit = mode === 'edit' && initialCosmetic !== null;
  const [activeTab, setActiveTab] = useState<EditorTab>('general');
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [saveBanner, setSaveBanner] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<CosmeticFieldErrorMap>({});
  const [showUnsavedConfirm, setShowUnsavedConfirm] = useState(false);
  const submittingRef = useRef(false);

  // Core metadata
  const [name, setName] = useState(initialCosmetic?.name ?? '');
  const [category, setCategory] = useState<CosmeticCategory>(initialCosmetic?.category ?? 'cloaks');
  const [description, setDescription] = useState(initialCosmetic?.description ?? '');
  const [compatibility, setCompatibility] = useState(initialCosmetic?.compatibility ?? '1.8.9 – 1.21.4+');
  const [tebexPackageId, setTebexPackageId] = useState(initialCosmetic?.tebexPackageId ?? '');
  const [sortOrder, setSortOrder] = useState(String(initialCosmetic?.sortOrder ?? 50));
  const [isPublished, setIsPublished] = useState(initialCosmetic ? initialCosmetic.isPublished : false);
  const [isArchived, setIsArchived] = useState(Boolean(initialCosmetic?.isArchived));

  // Pricing
  const [isFree, setIsFree] = useState(Boolean(initialCosmetic?.isFree));
  const [priceCurrency, setPriceCurrency] = useState<CosmeticPriceCurrency>(
    initialCosmetic?.priceCurrency ?? 'LEAF',
  );
  const [priceShards, setPriceShards] = useState(String(initialCosmetic?.priceShards ?? 0));
  const [priceUsd, setPriceUsd] = useState(
    initialCosmetic?.priceUsdCents !== null && initialCosmetic?.priceUsdCents !== undefined
      ? (initialCosmetic.priceUsdCents / 100).toFixed(2)
      : '',
  );
  const [promoPriceShards, setPromoPriceShards] = useState(
    initialCosmetic?.promoPriceShards !== null && initialCosmetic?.promoPriceShards !== undefined
      ? String(initialCosmetic.promoPriceShards)
      : '',
  );
  const [promoPriceUsd, setPromoPriceUsd] = useState(
    initialCosmetic?.promoPriceUsdCents !== null && initialCosmetic?.promoPriceUsdCents !== undefined
      ? (initialCosmetic.promoPriceUsdCents / 100).toFixed(2)
      : '',
  );
  const [promoStartsAt, setPromoStartsAt] = useState(toLocalDatetimeInput(initialCosmetic?.promoStartsAtIso));
  const [promoEndsAt, setPromoEndsAt] = useState(toLocalDatetimeInput(initialCosmetic?.promoEndsAtIso));
  const [purchaseEnabled, setPurchaseEnabled] = useState(initialCosmetic?.purchaseEnabled !== false);
  const [giftable, setGiftable] = useState(Boolean(initialCosmetic?.giftable));

  // Inventory
  const [availabilityMode, setAvailabilityMode] = useState<CosmeticAvailabilityMode>(
    initialCosmetic?.availabilityMode ?? 'unlimited',
  );
  const [maxTotalPurchases, setMaxTotalPurchases] = useState(
    initialCosmetic?.maxTotalPurchases !== null && initialCosmetic?.maxTotalPurchases !== undefined
      ? String(initialCosmetic.maxTotalPurchases)
      : '',
  );
  const [maxPurchasesPerAccount, setMaxPurchasesPerAccount] = useState(
    String(initialCosmetic?.maxPurchasesPerAccount ?? 1),
  );
  const [maxTotalClaims, setMaxTotalClaims] = useState(
    initialCosmetic?.maxTotalClaims !== null && initialCosmetic?.maxTotalClaims !== undefined
      ? String(initialCosmetic.maxTotalClaims)
      : '',
  );
  const [autoCloseAtLimit, setAutoCloseAtLimit] = useState(initialCosmetic?.autoCloseAtLimit !== false);
  const [manuallyDisabled, setManuallyDisabled] = useState(Boolean(initialCosmetic?.manuallyDisabled));

  // Scheduling
  const [publishStartsAt, setPublishStartsAt] = useState(toLocalDatetimeInput(initialCosmetic?.publishStartsAtIso));
  const [publishEndsAt, setPublishEndsAt] = useState(toLocalDatetimeInput(initialCosmetic?.publishEndsAtIso));
  const [claimStartsAt, setClaimStartsAt] = useState(toLocalDatetimeInput(initialCosmetic?.claimStartsAtIso));
  const [claimEndsAt, setClaimEndsAt] = useState(toLocalDatetimeInput(initialCosmetic?.claimEndsAtIso));

  // Ownership
  const [equippable, setEquippable] = useState(initialCosmetic?.equippable !== false);
  const [allowDuplicateOwnership, setAllowDuplicateOwnership] = useState(
    Boolean(initialCosmetic?.allowDuplicateOwnership),
  );
  const [ownershipDurationType, setOwnershipDurationType] = useState<CosmeticOwnershipDurationType>(
    initialCosmetic?.ownershipDurationType ?? 'permanent',
  );
  const [ownershipDurationDays, setOwnershipDurationDays] = useState(
    initialCosmetic?.ownershipDurationDays !== null && initialCosmetic?.ownershipDurationDays !== undefined
      ? String(initialCosmetic.ownershipDurationDays)
      : '',
  );
  const [retainAfterCampaignEnd, setRetainAfterCampaignEnd] = useState(
    initialCosmetic?.retainAfterCampaignEnd !== false,
  );

  // Independent distribution & free claim controls (decoupled from store listing & checkout)
  const [publicClaimEnabled, setPublicClaimEnabled] = useState(
    initialCosmetic?.publicClaimEnabled !== undefined
      ? Boolean(initialCosmetic.publicClaimEnabled)
      : Boolean(initialCosmetic?.isFree),
  );
  const [storeListed, setStoreListed] = useState(initialCosmetic?.storeListed !== false);
  const [autoGrantOnEligible, setAutoGrantOnEligible] = useState(
    Boolean(initialCosmetic?.autoGrantOnEligible),
  );
  const [claimVisibility, setClaimVisibility] = useState<'public' | 'targeted'>(
    initialCosmetic?.claimVisibility === 'targeted' ? 'targeted' : 'public',
  );
  const [claimAllowedRolesText, setClaimAllowedRolesText] = useState(
    (initialCosmetic?.claimAllowedRoles ?? []).join(', '),
  );
  const [claimAllowedUuidsText, setClaimAllowedUuidsText] = useState(
    (initialCosmetic?.claimAllowedUuids ?? []).join('\n'),
  );
  const [claimRequireVerifiedMc, setClaimRequireVerifiedMc] = useState(
    initialCosmetic?.claimRequireVerifiedMc !== false,
  );
  const [claimRequireMaplePlus, setClaimRequireMaplePlus] = useState(
    Boolean(initialCosmetic?.claimRequireMaplePlus),
  );

  // Staff notes
  const [staffNotes, setStaffNotes] = useState(initialCosmetic?.staffNotes ?? '');

  // Asset uploads (ONLY sent when user explicitly uploads/replaces a file — fixes Root Cause #2!)
  const [uploadMode, setUploadMode] = useState<'keep' | 'cape' | 'bbmodel'>(isEdit ? 'keep' : 'cape');
  const [capeImageData, setCapeImageData] = useState<string | null>(null);
  const [capeFilename, setCapeFilename] = useState('');
  const [capeMode, setCapeMode] = useState<'auto' | 'static' | 'animated'>('auto');
  const [bbmodelJson, setBbmodelJson] = useState('');
  const [bbmodelFilename, setBbmodelFilename] = useState(initialCosmetic?.bbmodelFilename ?? '');
  const [previewImageData, setPreviewImageData] = useState<string | null | undefined>(undefined);
  const [thumbnailImageData, setThumbnailImageData] = useState<string | null | undefined>(undefined);

  // Animation metadata fields
  const [frameWidth, setFrameWidth] = useState(
    initialCosmetic?.animationMetadata ? String(initialCosmetic.animationMetadata.frameWidth) : '',
  );
  const [frameHeight, setFrameHeight] = useState(
    initialCosmetic?.animationMetadata ? String(initialCosmetic.animationMetadata.frameHeight) : '',
  );
  const [frameCount, setFrameCount] = useState(
    initialCosmetic?.animationMetadata ? String(initialCosmetic.animationMetadata.frameCount) : '',
  );
  const [frameTimeMs, setFrameTimeMs] = useState(
    initialCosmetic?.animationMetadata ? String(initialCosmetic.animationMetadata.frameTimeMs) : '',
  );
  const [animationTouched, setAnimationTouched] = useState(false);

  const initialSnapshotRef = useRef<string>('');
  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        name,
        category,
        description,
        compatibility,
        tebexPackageId,
        sortOrder,
        isPublished,
        isArchived,
        isFree,
        priceCurrency,
        priceShards,
        priceUsd,
        promoPriceShards,
        promoPriceUsd,
        promoStartsAt,
        promoEndsAt,
        purchaseEnabled,
        giftable,
        availabilityMode,
        maxTotalPurchases,
        maxPurchasesPerAccount,
        maxTotalClaims,
        autoCloseAtLimit,
        manuallyDisabled,
        publishStartsAt,
        publishEndsAt,
        claimStartsAt,
        claimEndsAt,
        equippable,
        allowDuplicateOwnership,
        ownershipDurationType,
        ownershipDurationDays,
        retainAfterCampaignEnd,
        distribution: serializeCosmeticEditorDistributionDraft({
          publicClaimEnabled,
          storeListed,
          autoGrantOnEligible,
          claimVisibility,
          claimAllowedRolesText,
          claimAllowedUuidsText,
          claimRequireVerifiedMc,
          claimRequireMaplePlus,
        }),
        staffNotes,
        hasNewCape: Boolean(capeImageData),
        hasNewBbmodel: Boolean(bbmodelJson),
        hasNewPreview: previewImageData !== undefined,
        hasNewThumb: thumbnailImageData !== undefined,
        animationTouched,
        frameWidth,
        frameHeight,
        frameCount,
        frameTimeMs,
      }),
    [
      name, category, description, compatibility, tebexPackageId, sortOrder,
      isPublished, isArchived, isFree, priceCurrency, priceShards, priceUsd,
      promoPriceShards, promoPriceUsd, promoStartsAt, promoEndsAt,
      purchaseEnabled, giftable, availabilityMode, maxTotalPurchases,
      maxPurchasesPerAccount, maxTotalClaims, autoCloseAtLimit, manuallyDisabled,
      publishStartsAt, publishEndsAt, claimStartsAt, claimEndsAt,
      equippable, allowDuplicateOwnership, ownershipDurationType,
      ownershipDurationDays, retainAfterCampaignEnd, staffNotes,
      publicClaimEnabled, storeListed, autoGrantOnEligible, claimVisibility,
      claimAllowedRolesText, claimAllowedUuidsText, claimRequireVerifiedMc,
      claimRequireMaplePlus,
      capeImageData, bbmodelJson, previewImageData, thumbnailImageData,
      animationTouched, frameWidth, frameHeight, frameCount, frameTimeMs,
    ],
  );

  useEffect(() => {
    if (!initialSnapshotRef.current) {
      initialSnapshotRef.current = currentSnapshot;
    }
  }, [currentSnapshot]);

  const isDirty = Boolean(initialSnapshotRef.current && currentSnapshot !== initialSnapshotRef.current);

  const attemptClose = () => {
    if (saveState === 'saving') return;
    if (isDirty) {
      setShowUnsavedConfirm(true);
      return;
    }
    onClose();
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        attemptClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleFileRead = (
    file: File,
    kind: 'cape' | 'bbmodel' | 'preview' | 'thumbnail',
  ) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) return;
      if (kind === 'cape') {
        setCapeImageData(result);
        setCapeFilename(file.name);
        setUploadMode('cape');
      } else if (kind === 'bbmodel') {
        setBbmodelJson(result);
        setBbmodelFilename(file.name);
        setUploadMode('bbmodel');
      } else if (kind === 'preview') {
        setPreviewImageData(result);
      } else if (kind === 'thumbnail') {
        setThumbnailImageData(result);
      }
      setFieldErrors((prev) => {
        const next = {...prev};
        delete next.asset;
        return next;
      });
    };
    if (kind === 'bbmodel') reader.readAsText(file);
    else reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;

    const errors: CosmeticFieldErrorMap = {};
    const cleanName = name.trim();
    if (cleanName.length < 2 || cleanName.length > 80) {
      errors.name = 'Name must be between 2 and 80 characters.';
    }
    const cleanDesc = description.trim();
    if (cleanDesc.length < 4 || cleanDesc.length > 600) {
      errors.description = 'Description must be between 4 and 600 characters.';
    }

    const shardsCheck = parseStrictNonNegIntInput(priceShards, "Maple Shards price", false);
    if (!shardsCheck.ok || shardsCheck.value === null) {
      errors.priceShards = shardsCheck.ok ? "Maple Shards price is required." : shardsCheck.error;
    }
    const usdCheck = parseStrictUsdCents(priceUsd);
    if (!usdCheck.ok) errors.priceUsdCents = usdCheck.error;

    const promoShardsCheck = parseStrictNonNegIntInput(promoPriceShards, "Promo Maple Shards price", true);
    if (!promoShardsCheck.ok) errors.promoPriceShards = promoShardsCheck.error;
    const promoUsdCheck = parseStrictUsdCents(promoPriceUsd);
    if (!promoUsdCheck.ok) errors.promoPriceUsdCents = promoUsdCheck.error;

    const sortCheck = parseStrictNonNegIntInput(sortOrder, 'Sort order', false);
    if (!sortCheck.ok || sortCheck.value === null || sortCheck.value > 9999) {
      errors.sortOrder = sortCheck.ok ? 'Sort order must be between 0 and 9999.' : sortCheck.error;
    }

    const maxPurchCheck = parseStrictNonNegIntInput(maxTotalPurchases, 'Max total purchases', true);
    if (!maxPurchCheck.ok) errors.maxTotalPurchases = maxPurchCheck.error;
    else if (maxPurchCheck.value !== null && maxPurchCheck.value < 1) {
      errors.maxTotalPurchases = 'Must be at least 1 or left blank for unlimited.';
    }

    const maxPerAcctCheck = parseStrictNonNegIntInput(maxPurchasesPerAccount, 'Max per account', false);
    if (!maxPerAcctCheck.ok || maxPerAcctCheck.value === null || maxPerAcctCheck.value < 1) {
      errors.maxPurchasesPerAccount = maxPerAcctCheck.ok ? 'Must be at least 1.' : maxPerAcctCheck.error;
    }

    const maxClaimsCheck = parseStrictNonNegIntInput(maxTotalClaims, 'Max total claims', true);
    if (!maxClaimsCheck.ok) errors.maxTotalClaims = maxClaimsCheck.error;
    else if (maxClaimsCheck.value !== null && maxClaimsCheck.value < 1) {
      errors.maxTotalClaims = 'Must be at least 1 or left blank for unlimited.';
    }

    if (ownershipDurationType === 'time_limited') {
      const daysCheck = parseStrictNonNegIntInput(ownershipDurationDays, 'Duration (days)', false);
      if (!daysCheck.ok || !daysCheck.value || daysCheck.value < 1 || daysCheck.value > 3650) {
        errors.ownershipDurationDays = 'Enter a whole number between 1 and 3650 days.';
      }
    }

    let resolvedAnimMeta: ReturnType<typeof validateAnimationMetadataDraft> | null = null;
    if (category === 'cloaks' && uploadMode === 'cape' && (animationTouched || (!isEdit && (frameWidth || frameHeight || frameCount)))) {
      resolvedAnimMeta = validateAnimationMetadataDraft({
        frameWidth,
        frameHeight,
        frameCount,
        frameTimeMs,
      });
      if (!resolvedAnimMeta.ok) {
        Object.assign(errors, resolvedAnimMeta.fieldErrors);
      }
    }

    if (!isEdit) {
      if (uploadMode === 'cape' && !capeImageData) {
        errors.asset = 'Upload a cape PNG file or switch to .bbmodel upload.';
      } else if (uploadMode === 'bbmodel') {
        if (!bbmodelJson.trim()) {
          errors.asset = 'Upload a .bbmodel JSON file.';
        } else {
          const parsed = parseAndValidateBbmodel(bbmodelJson);
          if (!parsed.ok) errors.asset = parsed.error;
        }
      }
    } else if (uploadMode === 'bbmodel' && bbmodelJson.trim()) {
      const parsed = parseAndValidateBbmodel(bbmodelJson);
      if (!parsed.ok) errors.asset = parsed.error;
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSaveState('failed');
      setSaveBanner(Object.values(errors)[0] ?? 'Please fix the highlighted fields.');
      if (errors.name || errors.description || errors.asset || errors.sortOrder || errors.frameWidth || errors.frameHeight || errors.frameCount || errors.frameTimeMs) {
        setActiveTab('general');
      } else if (errors.priceShards || errors.priceUsdCents || errors.promoPriceShards || errors.promoPriceUsdCents) {
        setActiveTab('pricing');
      } else if (errors.maxTotalPurchases || errors.maxPurchasesPerAccount || errors.maxTotalClaims) {
        setActiveTab('inventory');
      } else if (errors.ownershipDurationDays) {
        setActiveTab('ownership');
      }
      return;
    }

    const payload: Record<string, unknown> = {
      name: cleanName,
      category,
      description: cleanDesc,
      compatibility: compatibility.trim() || '1.8.9 – 1.21.4+',
      tebexPackageId: tebexPackageId.trim() || null,
      sortOrder: sortCheck.ok ? (sortCheck.value ?? 50) : 50,
      isPublished: isArchived ? false : isPublished,
      ...(isEdit ? {isArchived} : {}),
      priceShards: shardsCheck.ok ? (shardsCheck.value ?? 0) : 0,
      priceUsdCents: usdCheck.ok ? usdCheck.value : null,
      management: {
        isFree,
        priceCurrency,
        promoPriceShards: promoShardsCheck.ok ? promoShardsCheck.value : null,
        promoPriceUsdCents: promoUsdCheck.ok ? promoUsdCheck.value : null,
        promoStartsAtIso: localInputToIso(promoStartsAt),
        promoEndsAtIso: localInputToIso(promoEndsAt),
        purchaseEnabled,
        giftable,
        availabilityMode,
        maxTotalPurchases: maxPurchCheck.ok ? maxPurchCheck.value : null,
        maxPurchasesPerAccount: maxPerAcctCheck.ok && maxPerAcctCheck.value ? maxPerAcctCheck.value : 1,
        maxTotalClaims: maxClaimsCheck.ok ? maxClaimsCheck.value : null,
        autoCloseAtLimit,
        manuallyDisabled,
        publishStartsAtIso: localInputToIso(publishStartsAt),
        publishEndsAtIso: localInputToIso(publishEndsAt),
        claimStartsAtIso: localInputToIso(claimStartsAt),
        claimEndsAtIso: localInputToIso(claimEndsAt),
        equippable,
        allowDuplicateOwnership,
        ownershipDurationType,
        ownershipDurationDays:
          ownershipDurationType === 'time_limited' && ownershipDurationDays.trim()
            ? Number(ownershipDurationDays.trim())
            : null,
        retainAfterCampaignEnd,
        staffNotes,
        publicClaimEnabled,
        storeListed,
        autoGrantOnEligible,
        claimVisibility,
        claimAllowedRoles: claimAllowedRolesText
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean),
        claimAllowedUuids: claimAllowedUuidsText
          .split(/[\s,]+/)
          .map((s) => s.trim())
          .filter(Boolean),
        claimRequireVerifiedMc,
        claimRequireMaplePlus,
      },
    };

    // Only include heavy model/texture payloads when actually uploaded/replaced!
    if (category === 'cloaks' && uploadMode === 'cape' && capeImageData) {
      payload.capeImageData = capeImageData;
      payload.capeFilename = capeFilename || `${cleanName}.png`;
      payload.capeMode = capeMode;
    } else if (uploadMode === 'bbmodel' && bbmodelJson.trim()) {
      payload.bbmodelJson = bbmodelJson;
      payload.bbmodelFilename = bbmodelFilename || `${cleanName}.bbmodel`;
    }

    if (previewImageData !== undefined) {
      payload.previewImageData = previewImageData;
    }
    if (thumbnailImageData !== undefined) {
      payload.thumbnailImageData = thumbnailImageData;
    }
    if (category === 'cloaks' && uploadMode === 'cape' && resolvedAnimMeta && resolvedAnimMeta.ok) {
      payload.animationMetadata = resolvedAnimMeta.value;
    }

    submittingRef.current = true;
    setSaveState('saving');
    setSaveBanner(null);
    setFieldErrors({});

    try {
      const endpoint = isEdit
        ? `/api/v1/staff/cosmetics/${encodeURIComponent(initialCosmetic!.id)}`
        : '/api/v1/staff/cosmetics';
      const res = await mapleApiRequest<{
        cosmetic?: StoreCosmeticDto;
        assetWarnings?: string[];
        fieldErrors?: CosmeticFieldErrorMap;
      }>(endpoint, {
        method: isEdit ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });

      if (!res.ok || !res.data.cosmetic) {
        const serverFieldErrors =
          (res.data as {fieldErrors?: CosmeticFieldErrorMap}).fieldErrors ?? {};
        setFieldErrors(serverFieldErrors);
        setSaveState('failed');
        setSaveBanner(
          res.data.error ?? 'Save failed. Your changes were kept so you can fix and retry.',
        );
        return;
      }

      const saved = res.data.cosmetic;
      setSaveState('saved');
      const statusLabel = saved.isArchived
        ? 'archived'
        : saved.isPublished
          ? 'published'
          : 'saved as draft';
      const message = isEdit
        ? `Saved "${saved.name}" (${statusLabel}).`
        : `Created "${saved.name}" (${statusLabel}).`;
      initialSnapshotRef.current = currentSnapshot;
      onSaved(saved, message, res.data.assetWarnings);
    } catch {
      setSaveState('failed');
      setSaveBanner('Network error while saving. Your unsaved changes are preserved.');
    } finally {
      submittingRef.current = false;
    }
  };

  const previewSources = useMemo(() => {
    if (capeImageData) {
      return {src: capeImageData, fallbackSrcs: [] as string[]};
    }
    if (initialCosmetic) {
      return resolveStaffCapePreviewSources({
        isPublished: initialCosmetic.isPublished,
        isAnimated: Boolean(initialCosmetic.isAnimated),
        animationSpriteUrl: initialCosmetic.animationSpriteUrl ?? null,
        textureUrl: initialCosmetic.textureUrl ?? null,
        thumbnailUrl: initialCosmetic.thumbnailUrl ?? null,
        previewImageUrl: initialCosmetic.previewImageUrl ?? null,
        embeddedTextureSource: initialCosmetic.bbmodel?.textures?.[0]?.source ?? null,
      });
    }
    return {src: '', fallbackSrcs: [] as string[]};
  }, [capeImageData, initialCosmetic]);

  const draftBbmodel = useMemo(() => {
    if (uploadMode === 'bbmodel' && bbmodelJson.trim()) {
      const parsed = parseAndValidateBbmodel(bbmodelJson);
      return parsed.ok ? parsed.model : null;
    }
    return uploadMode === 'keep' ? initialCosmetic?.bbmodel ?? null : null;
  }, [bbmodelJson, initialCosmetic, uploadMode]);

  const previewAnimationMetadata = useMemo(() => {
    if (category !== 'cloaks' || uploadMode === 'bbmodel') return null;
    if (uploadMode === 'keep' || (!animationTouched && isEdit)) return initialCosmetic?.animationMetadata ?? null;
    const parsed = validateAnimationMetadataDraft({frameWidth, frameHeight, frameCount, frameTimeMs});
    return parsed.ok ? parsed.value : null;
  }, [animationTouched, category, frameCount, frameHeight, frameTimeMs, frameWidth, initialCosmetic, isEdit, uploadMode]);

  const showCapePreview = category === 'cloaks' && uploadMode !== 'bbmodel' && Boolean(previewSources.src);
  const showModelPreview = !showCapePreview && Boolean(draftBbmodel);

  const inputClass = (key?: string) =>
    `w-full rounded-xl border bg-slate-50 px-3 py-2 text-xs text-slate-900 transition-colors focus:border-[#E25303] focus:outline-none dark:bg-[#0F0F13] dark:text-white ${
      key && fieldErrors[key]
        ? 'border-rose-500 dark:border-rose-500'
        : 'border-slate-900/15 dark:border-white/15'
    }`;

  const tabs: {id: EditorTab; label: string; icon: React.ComponentType<{className?: string}>}[] = [
    {id: 'general', label: 'General & Assets', icon: Layers},
    {id: 'pricing', label: 'Pricing', icon: DollarSign},
    {id: 'inventory', label: 'Inventory', icon: Box},
    {id: 'scheduling', label: 'Scheduling', icon: Clock},
    {id: 'ownership', label: 'Ownership', icon: ShieldCheck},
    {id: 'notes', label: 'Notes & Preview', icon: StickyNote},
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEdit ? `Edit ${initialCosmetic?.name}` : 'Create cosmetic'}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-5"
      onClick={attemptClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-900/15 bg-white shadow-2xl dark:border-white/15 dark:bg-[#16161B]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-900/10 px-5 py-3.5 dark:border-white/10">
          <div className="min-w-0">
            <h3 className="truncate font-display text-base font-bold text-slate-950 dark:text-white">
              {isEdit ? `Edit Cosmetic · ${initialCosmetic?.name}` : 'New Cosmetic'}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-[#9A948E]">
              {isDirty ? 'Unsaved changes' : isEdit ? `ID: ${initialCosmetic?.id}` : 'Draft by default until you publish'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {saveState === 'saving' && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Saving…
              </span>
            )}
            {saveState === 'saved' && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Saved
              </span>
            )}
            <button
              type="button"
              onClick={attemptClose}
              aria-label="Close editor"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-900/10 text-slate-500 hover:bg-slate-100 dark:border-white/10 dark:text-[#B5AFA9] dark:hover:bg-white/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Tab Strip */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-900/10 bg-slate-50/70 px-4 py-2 dark:border-white/10 dark:bg-[#111116]">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#E25303] text-white'
                    : 'text-slate-600 hover:bg-slate-900/5 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:bg-white/10 dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Validation / Error Banner */}
        {saveBanner && (
          <div
            role="alert"
            className="mx-5 mt-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-500/40 dark:bg-rose-950/45 dark:text-rose-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{saveBanner}</span>
          </div>
        )}

        {/* Unsaved Close Confirmation */}
        {showUnsavedConfirm && (
          <div className="mx-5 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-400/35 dark:bg-amber-950/45 dark:text-amber-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span className="font-semibold">You have unsaved changes. Discard them?</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowUnsavedConfirm(false)}
                className="rounded-lg border border-current/25 px-3 py-1 font-semibold"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-rose-600 px-3 py-1 font-semibold text-white hover:bg-rose-700"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {activeTab === 'general' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Name *
                  </label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ember Sovereign Cape"
                    className={inputClass('name')}
                  />
                  {fieldErrors.name && <p className="mt-1 text-[11px] text-rose-500">{fieldErrors.name}</p>}
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => {
                      const nextCategory = e.target.value as CosmeticCategory;
                      setCategory(nextCategory);
                      if (nextCategory !== 'cloaks' && uploadMode === 'cape') setUploadMode('bbmodel');
                    }}
                    className={inputClass('category')}
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {COSMETIC_CATEGORY_LABELS[c]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                  Description *
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe this cosmetic for players..."
                  className={inputClass('description')}
                />
                {fieldErrors.description && (
                  <p className="mt-1 text-[11px] text-rose-500">{fieldErrors.description}</p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Compatibility
                  </label>
                  <input
                    value={compatibility}
                    onChange={(e) => setCompatibility(e.target.value)}
                    className={inputClass()}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Sort Order
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value)}
                    className={inputClass('sortOrder')}
                  />
                  {fieldErrors.sortOrder && (
                    <p className="mt-1 text-[11px] text-rose-500">{fieldErrors.sortOrder}</p>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Status
                  </label>
                  <select
                    value={isArchived ? 'archived' : isPublished ? 'published' : 'draft'}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'archived') {
                        setIsArchived(true);
                        setIsPublished(false);
                      } else if (val === 'published') {
                        setIsArchived(false);
                        setIsPublished(true);
                      } else {
                        setIsArchived(false);
                        setIsPublished(false);
                      }
                    }}
                    className={inputClass()}
                  >
                    <option value="draft">Draft (Hidden from Store)</option>
                    <option value="published">Published (Live in Store)</option>
                    {isEdit && <option value="archived">Archived</option>}
                  </select>
                </div>
              </div>

              {/* Asset Upload Selector */}
              <div className="rounded-xl border border-slate-900/10 bg-slate-50/60 p-4 dark:border-white/10 dark:bg-[#111116]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-white">Model & Texture Assets</span>
                  <div className="flex items-center gap-1">
                    {isEdit && (
                      <button
                        type="button"
                        onClick={() => setUploadMode('keep')}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                          uploadMode === 'keep'
                            ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                            : 'text-slate-600 dark:text-[#A5A09B]'
                        }`}
                      >
                        Keep Existing
                      </button>
                    )}
                    {category === 'cloaks' && (
                      <button
                        type="button"
                        onClick={() => setUploadMode('cape')}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                          uploadMode === 'cape'
                            ? 'bg-[#E25303] text-white'
                            : 'text-slate-600 dark:text-[#A5A09B]'
                        }`}
                      >
                        Cape PNG
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setUploadMode('bbmodel')}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                        uploadMode === 'bbmodel'
                          ? 'bg-[#E25303] text-white'
                          : 'text-slate-600 dark:text-[#A5A09B]'
                      }`}
                    >
                      .bbmodel JSON
                    </button>
                  </div>
                </div>

                {uploadMode === 'keep' && isEdit && (
                  <p className="mt-2 text-[11px] text-slate-500 dark:text-[#9A948E]">
                    Existing model, textures, and thumbnail will be preserved without re-uploading large assets.
                  </p>
                )}

                {uploadMode === 'cape' && (
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-900/20 bg-white px-3 py-2.5 text-xs text-slate-700 hover:border-[#E25303] dark:border-white/20 dark:bg-[#19191D] dark:text-[#D2CCC6]">
                      <ImageIcon className="h-4 w-4 text-[#E25303]" />
                      <span className="truncate">{capeFilename || 'Select Cape PNG (static or sprite sheet)'}</span>
                      <input
                        type="file"
                        accept="image/png"
                        className="sr-only"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleFileRead(f, 'cape');
                        }}
                      />
                    </label>
                    <select
                      value={capeMode}
                      onChange={(e) => setCapeMode(e.target.value as 'auto' | 'static' | 'animated')}
                      className={inputClass()}
                    >
                      <option value="auto">Auto-detect Static / Animated</option>
                      <option value="static">Force Static Cape</option>
                      <option value="animated">Force Animated Sprite Sheet</option>
                    </select>
                  </div>
                )}

                {uploadMode === 'bbmodel' && (
                  <label className="mt-3 flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-900/20 bg-white px-3 py-2.5 text-xs text-slate-700 hover:border-[#E25303] dark:border-white/20 dark:bg-[#19191D] dark:text-[#D2CCC6]">
                    <FileCode2 className="h-4 w-4 text-[#E25303]" />
                    <span className="truncate">{bbmodelFilename || 'Select .bbmodel JSON file'}</span>
                    <input
                      type="file"
                      accept=".bbmodel,.json,application/json"
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleFileRead(f, 'bbmodel');
                      }}
                    />
                  </label>
                )}

                {fieldErrors.asset && <p className="mt-2 text-[11px] text-rose-500">{fieldErrors.asset}</p>}

                {/* Optional Preview & Thumbnail replacements */}
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-900/15 bg-white px-3 py-2 text-[11px] text-slate-600 hover:border-[#E25303] dark:border-white/15 dark:bg-[#19191D] dark:text-[#A5A09B]">
                    <ImageIcon className="h-3.5 w-3.5" />
                    <span className="truncate">
                      {previewImageData ? 'New preview selected' : 'Replace store preview image (optional)'}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/webp,image/jpeg"
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleFileRead(f, 'preview');
                      }}
                    />
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-900/15 bg-white px-3 py-2 text-[11px] text-slate-600 hover:border-[#E25303] dark:border-white/15 dark:bg-[#19191D] dark:text-[#A5A09B]">
                    <ImageIcon className="h-3.5 w-3.5" />
                    <span className="truncate">
                      {thumbnailImageData ? 'New thumbnail selected' : 'Replace card thumbnail (optional)'}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/webp,image/jpeg"
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleFileRead(f, 'thumbnail');
                      }}
                    />
                  </label>
                </div>

                {/* Cape sprite metadata applies only to cape PNG uploads. */}
                {category === 'cloaks' && uploadMode === 'cape' && (
                <div className="mt-4 border-t border-slate-900/10 pt-3 dark:border-white/10">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                      Animated Sprite Configuration (leave blank for static)
                    </span>
                    {(frameWidth || frameHeight || frameCount || frameTimeMs) && (
                      <button
                        type="button"
                        onClick={() => {
                          setFrameWidth('');
                          setFrameHeight('');
                          setFrameCount('');
                          setFrameTimeMs('');
                          setAnimationTouched(true);
                        }}
                        className="text-[11px] font-semibold text-rose-600 hover:underline dark:text-rose-400"
                      >
                        Clear / Revert to Static
                      </button>
                    )}
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div>
                      <input
                        placeholder="Frame W (px)"
                        value={frameWidth}
                        onChange={(e) => {
                          setFrameWidth(e.target.value);
                          setAnimationTouched(true);
                        }}
                        className={inputClass('frameWidth')}
                      />
                      {fieldErrors.frameWidth && (
                        <p className="mt-0.5 text-[10px] text-rose-500">{fieldErrors.frameWidth}</p>
                      )}
                    </div>
                    <div>
                      <input
                        placeholder="Frame H (px)"
                        value={frameHeight}
                        onChange={(e) => {
                          setFrameHeight(e.target.value);
                          setAnimationTouched(true);
                        }}
                        className={inputClass('frameHeight')}
                      />
                      {fieldErrors.frameHeight && (
                        <p className="mt-0.5 text-[10px] text-rose-500">{fieldErrors.frameHeight}</p>
                      )}
                    </div>
                    <div>
                      <input
                        placeholder="Frames"
                        value={frameCount}
                        onChange={(e) => {
                          setFrameCount(e.target.value);
                          setAnimationTouched(true);
                        }}
                        className={inputClass('frameCount')}
                      />
                      {fieldErrors.frameCount && (
                        <p className="mt-0.5 text-[10px] text-rose-500">{fieldErrors.frameCount}</p>
                      )}
                    </div>
                    <div>
                      <input
                        placeholder="ms / frame"
                        value={frameTimeMs}
                        onChange={(e) => {
                          setFrameTimeMs(e.target.value);
                          setAnimationTouched(true);
                        }}
                        className={inputClass('frameTimeMs')}
                      />
                      {fieldErrors.frameTimeMs && (
                        <p className="mt-0.5 text-[10px] text-rose-500">{fieldErrors.frameTimeMs}</p>
                      )}
                    </div>
                  </div>
                </div>
                )}

                <div className="mt-4 overflow-hidden rounded-xl border border-slate-900/10 bg-[#121217] p-3 dark:border-white/10">
                  <p className="mb-2 text-[11px] font-semibold text-[#C7C2BC]">Draft player preview</p>
                  {showCapePreview ? (
                    <Cape3DViewer
                      mode="cape"
                      src={previewSources.src}
                      fallbackSrcs={previewSources.fallbackSrcs}
                      title={name || 'Draft Cape'}
                      animationMetadata={previewAnimationMetadata}
                      initialAngle="back"
                      autoPlay={true}
                      showFlatSheetToggle={true}
                      showDiagnostics={true}
                    />
                  ) : showModelPreview ? (
                    <Cape3DViewer
                      mode="bbmodel"
                      src=""
                      bbmodel={draftBbmodel}
                      cosmeticCategory={category}
                      title={name || 'Draft Cosmetic'}
                      initialAngle={category === 'hats' || category === 'nametags' ? 'front' : 'back'}
                      autoPlay={true}
                      showDiagnostics={true}
                      enableSkinSelector={true}
                    />
                  ) : (
                    <p className="flex min-h-28 items-center justify-center text-center text-[11px] text-[#A5A09B]">
                      Upload a supported asset to preview this cosmetic on a Minecraft player.
                    </p>
                  )}
                  {initialCosmetic?.runtimePackageVersion && uploadMode !== 'cape' && (
                    <p className="mt-2 rounded-lg border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-[10px] leading-relaxed text-amber-200">
                      Active runtime package {initialCosmetic.runtimePackageVersion}. This preview uses the catalog .bbmodel and does not verify the published Maple-UI package; changing this asset does not publish a new package revision.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'pricing' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-4">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-[#D2CCC6]">
                  <input
                    type="checkbox"
                    checked={isFree}
                    onChange={(e) => setIsFree(e.target.checked)}
                    className="rounded border-slate-400"
                  />
                  <span>Mark as Free Item</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-[#D2CCC6]">
                  <input
                    type="checkbox"
                    checked={purchaseEnabled}
                    onChange={(e) => setPurchaseEnabled(e.target.checked)}
                    className="rounded border-slate-400"
                  />
                  <span>Purchase Enabled</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-[#D2CCC6]">
                  <input
                    type="checkbox"
                    checked={giftable}
                    onChange={(e) => setGiftable(e.target.checked)}
                    className="rounded border-slate-400"
                  />
                  <span>Gift Eligible</span>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Primary Currency
                  </label>
                  <select
                    value={priceCurrency}
                    onChange={(e) => setPriceCurrency(e.target.value as CosmeticPriceCurrency)}
                    className={inputClass('priceCurrency')}
                  >
                    <option value="LEAF">Maple Shards</option>
                    <option value="USD">USD (Tebex)</option>
                    <option value="FREE">Free</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Price (Maple Shards) *
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={priceShards}
                    onChange={(e) => setPriceShards(e.target.value)}
                    className={inputClass('priceShards')}
                  />
                  {fieldErrors.priceShards && (
                    <p className="mt-1 text-[11px] text-rose-500">{fieldErrors.priceShards}</p>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Price (USD, optional)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="e.g. 4.99"
                    value={priceUsd}
                    onChange={(e) => setPriceUsd(e.target.value)}
                    className={inputClass('priceUsdCents')}
                  />
                  {fieldErrors.priceUsdCents && (
                    <p className="mt-1 text-[11px] text-rose-500">{fieldErrors.priceUsdCents}</p>
                  )}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                  Tebex Package ID (optional)
                </label>
                <input
                  value={tebexPackageId}
                  onChange={(e) => setTebexPackageId(e.target.value)}
                  placeholder="Optional Tebex package identifier"
                  className={inputClass()}
                />
              </div>

              <div className="rounded-xl border border-slate-900/10 bg-slate-50/60 p-4 dark:border-white/10 dark:bg-[#111116]">
                <h4 className="text-xs font-bold text-slate-900 dark:text-white">Promotional Pricing (optional)</h4>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                      Promo Price (Maple Shards)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="Leave empty for none"
                      value={promoPriceShards}
                      onChange={(e) => setPromoPriceShards(e.target.value)}
                      className={inputClass('promoPriceShards')}
                    />
                    {fieldErrors.promoPriceShards && (
                      <p className="mt-1 text-[11px] text-rose-500">{fieldErrors.promoPriceShards}</p>
                    )}
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                      Promo Price (USD)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="e.g. 2.99"
                      value={promoPriceUsd}
                      onChange={(e) => setPromoPriceUsd(e.target.value)}
                      className={inputClass('promoPriceUsdCents')}
                    />
                    {fieldErrors.promoPriceUsdCents && (
                      <p className="mt-1 text-[11px] text-rose-500">{fieldErrors.promoPriceUsdCents}</p>
                    )}
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                      Promo Starts At
                    </label>
                    <input
                      type="datetime-local"
                      value={promoStartsAt}
                      onChange={(e) => setPromoStartsAt(e.target.value)}
                      className={inputClass('promoStartsAtIso')}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                      Promo Ends At
                    </label>
                    <input
                      type="datetime-local"
                      value={promoEndsAt}
                      onChange={(e) => setPromoEndsAt(e.target.value)}
                      className={inputClass('promoEndsAtIso')}
                    />
                    {fieldErrors.promoEndsAtIso && (
                      <p className="mt-1 text-[11px] text-rose-500">{fieldErrors.promoEndsAtIso}</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'inventory' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Availability Mode
                  </label>
                  <select
                    value={availabilityMode}
                    onChange={(e) => setAvailabilityMode(e.target.value as CosmeticAvailabilityMode)}
                    className={inputClass()}
                  >
                    <option value="unlimited">Unlimited Supply</option>
                    <option value="limited">Limited Quantity</option>
                  </select>
                </div>
                <div className="flex flex-col justify-end gap-2 pb-1">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-[#D2CCC6]">
                    <input
                      type="checkbox"
                      checked={autoCloseAtLimit}
                      onChange={(e) => setAutoCloseAtLimit(e.target.checked)}
                    />
                    <span>Auto-close when limit reached</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                    <input
                      type="checkbox"
                      checked={manuallyDisabled}
                      onChange={(e) => setManuallyDisabled(e.target.checked)}
                    />
                    <span>Manually disable purchases &amp; claims</span>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Max Total Purchases
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Unlimited"
                    value={maxTotalPurchases}
                    onChange={(e) => setMaxTotalPurchases(e.target.value)}
                    className={inputClass('maxTotalPurchases')}
                  />
                  {isEdit && (
                    <p className="mt-1 text-[10px] text-slate-500 dark:text-[#9A948E]">
                      Purchased so far: {initialCosmetic?.purchasesCount ?? 0}
                    </p>
                  )}
                  {fieldErrors.maxTotalPurchases && (
                    <p className="mt-1 text-[11px] text-rose-500">{fieldErrors.maxTotalPurchases}</p>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Max Purchases / Account *
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={maxPurchasesPerAccount}
                    onChange={(e) => setMaxPurchasesPerAccount(e.target.value)}
                    className={inputClass('maxPurchasesPerAccount')}
                  />
                  {fieldErrors.maxPurchasesPerAccount && (
                    <p className="mt-1 text-[11px] text-rose-500">{fieldErrors.maxPurchasesPerAccount}</p>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Max Total Free Claims
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Unlimited"
                    value={maxTotalClaims}
                    onChange={(e) => setMaxTotalClaims(e.target.value)}
                    className={inputClass('maxTotalClaims')}
                  />
                  {isEdit && (
                    <p className="mt-1 text-[10px] text-slate-500 dark:text-[#9A948E]">
                      Claimed so far: {initialCosmetic?.claimsCount ?? 0}
                    </p>
                  )}
                  {fieldErrors.maxTotalClaims && (
                    <p className="mt-1 text-[11px] text-rose-500">{fieldErrors.maxTotalClaims}</p>
                  )}
                </div>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-[#9A948E]">
                Purchase limits and free-claim limits are tracked separately so promotional drops never exhaust paid store stock.
              </p>

              {/* Independent Distribution & Free Claim Controls */}
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-50/50 p-4 dark:border-emerald-400/25 dark:bg-[#111C18]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-emerald-950 dark:text-emerald-200">
                      Independent Distribution &amp; Free Claims
                    </h4>
                    <p className="mt-0.5 text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                      Free claiming works independently from store pricing, checkout, and store listing.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsFree(true);
                      setPriceCurrency('FREE');
                      setPriceShards('0');
                      setPriceUsd('');
                      setPublicClaimEnabled(true);
                      setClaimVisibility('public');
                      setClaimAllowedRolesText('');
                      setClaimAllowedUuidsText('');
                      setClaimRequireMaplePlus(false);
                      setMaxTotalClaims('');
                      setClaimStartsAt('');
                      setClaimEndsAt('');
                      setManuallyDisabled(false);
                      setAvailabilityMode('unlimited');
                      setOwnershipDurationType('permanent');
                    }}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                  >
                    Make Free for Everyone
                  </button>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-[#D2CCC6]">
                    <input
                      type="checkbox"
                      checked={publicClaimEnabled}
                      onChange={(e) => setPublicClaimEnabled(e.target.checked)}
                    />
                    <span>Enable direct free claiming</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-[#D2CCC6]">
                    <input
                      type="checkbox"
                      checked={storeListed}
                      onChange={(e) => setStoreListed(e.target.checked)}
                    />
                    <span>List in public store browse grid</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-[#D2CCC6]">
                    <input
                      type="checkbox"
                      checked={autoGrantOnEligible}
                      onChange={(e) => setAutoGrantOnEligible(e.target.checked)}
                    />
                    <span>Auto-grant when eligible player syncs</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-[#D2CCC6]">
                    <input
                      type="checkbox"
                      checked={claimRequireVerifiedMc}
                      onChange={(e) => setClaimRequireVerifiedMc(e.target.checked)}
                    />
                    <span>Require verified Minecraft account</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-[#D2CCC6]">
                    <input
                      type="checkbox"
                      checked={claimRequireMaplePlus}
                      onChange={(e) => setClaimRequireMaplePlus(e.target.checked)}
                    />
                    <span>Require active Maple+ membership</span>
                  </label>
                  <div>
                    <select
                      value={claimVisibility}
                      onChange={(e) => setClaimVisibility(e.target.value as 'public' | 'targeted')}
                      className={inputClass()}
                    >
                      <option value="public">Eligible: Everyone (Public)</option>
                      <option value="targeted">Eligible: Selected Roles / UUIDs</option>
                    </select>
                  </div>
                </div>

                {claimVisibility === 'targeted' && (
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                        Allowed Roles (comma-separated)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. admin, staff, partner"
                        value={claimAllowedRolesText}
                        onChange={(e) => setClaimAllowedRolesText(e.target.value)}
                        className={inputClass()}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                        Allowed Minecraft UUIDs (one per line)
                      </label>
                      <textarea
                        rows={2}
                        placeholder="UUIDs allowed to claim"
                        value={claimAllowedUuidsText}
                        onChange={(e) => setClaimAllowedUuidsText(e.target.value)}
                        className={inputClass()}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'scheduling' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-900/10 bg-slate-50/60 p-4 dark:border-white/10 dark:bg-[#111116]">
                <h4 className="text-xs font-bold text-slate-900 dark:text-white">Publish &amp; Purchase Window</h4>
                <div className="mt-3 space-y-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                      Publish Start
                    </label>
                    <input
                      type="datetime-local"
                      value={publishStartsAt}
                      onChange={(e) => setPublishStartsAt(e.target.value)}
                      className={inputClass('publishStartsAtIso')}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                      Publish End
                    </label>
                    <input
                      type="datetime-local"
                      value={publishEndsAt}
                      onChange={(e) => setPublishEndsAt(e.target.value)}
                      className={inputClass('publishEndsAtIso')}
                    />
                    {fieldErrors.publishEndsAtIso && (
                      <p className="mt-1 text-[11px] text-rose-500">{fieldErrors.publishEndsAtIso}</p>
                    )}
                  </div>
                </div>
              </div>
              <div className="rounded-xl border border-slate-900/10 bg-slate-50/60 p-4 dark:border-white/10 dark:bg-[#111116]">
                <h4 className="text-xs font-bold text-slate-900 dark:text-white">Free Claim Window</h4>
                <div className="mt-3 space-y-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                      Claim Start
                    </label>
                    <input
                      type="datetime-local"
                      value={claimStartsAt}
                      onChange={(e) => setClaimStartsAt(e.target.value)}
                      className={inputClass('claimStartsAtIso')}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                      Claim End
                    </label>
                    <input
                      type="datetime-local"
                      value={claimEndsAt}
                      onChange={(e) => setClaimEndsAt(e.target.value)}
                      className={inputClass('claimEndsAtIso')}
                    />
                    {fieldErrors.claimEndsAtIso && (
                      <p className="mt-1 text-[11px] text-rose-500">{fieldErrors.claimEndsAtIso}</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'ownership' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-5">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-[#D2CCC6]">
                  <input
                    type="checkbox"
                    checked={equippable}
                    onChange={(e) => setEquippable(e.target.checked)}
                  />
                  <span>Equippable in Maple Client</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-[#D2CCC6]">
                  <input
                    type="checkbox"
                    checked={allowDuplicateOwnership}
                    onChange={(e) => setAllowDuplicateOwnership(e.target.checked)}
                  />
                  <span>Allow Duplicate Ownership</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-[#D2CCC6]">
                  <input
                    type="checkbox"
                    checked={retainAfterCampaignEnd}
                    onChange={(e) => setRetainAfterCampaignEnd(e.target.checked)}
                  />
                  <span>Retain Granted Ownership After Campaign Ends</span>
                </label>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                    Ownership Duration
                  </label>
                  <select
                    value={ownershipDurationType}
                    onChange={(e) => setOwnershipDurationType(e.target.value as CosmeticOwnershipDurationType)}
                    className={inputClass()}
                  >
                    <option value="permanent">Permanent</option>
                    <option value="time_limited">Time-Limited</option>
                  </select>
                </div>
                {ownershipDurationType === 'time_limited' && (
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                      Duration (Days) *
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={ownershipDurationDays}
                      onChange={(e) => setOwnershipDurationDays(e.target.value)}
                      placeholder="e.g. 30"
                      className={inputClass('ownershipDurationDays')}
                    />
                    {fieldErrors.ownershipDurationDays && (
                      <p className="mt-1 text-[11px] text-rose-500">{fieldErrors.ownershipDurationDays}</p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'notes' && (
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C7C2BC]">
                  Internal Staff Notes (never visible to customers)
                </label>
                <textarea
                  rows={4}
                  value={staffNotes}
                  onChange={(e) => setStaffNotes(e.target.value)}
                  placeholder="Design notes, release instructions, campaign reminders..."
                  className={inputClass()}
                />
              </div>

            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-900/10 bg-slate-50/70 px-5 py-3.5 dark:border-white/10 dark:bg-[#111116]">
          <p className="text-[11px] text-slate-500 dark:text-[#9A948E]">
            Changes are only marked saved after server confirmation.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={attemptClose}
              disabled={saveState === 'saving'}
              className="rounded-xl border border-slate-900/15 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-white/15 dark:text-[#D2CCC6] dark:hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saveState === 'saving'}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60"
            >
              {saveState === 'saving' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              <span>{saveState === 'saving' ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Cosmetic'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
