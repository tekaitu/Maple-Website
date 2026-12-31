import {FormEvent, useCallback, useEffect, useState} from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  BarChart3,
  Box,
  CheckCircle2,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  Gift,
  History,
  ImagePlus,
  Layers,
  PackageCheck,
  Plus,
  Power,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  COSMETIC_CATEGORY_LABELS,
  parseAndValidateBbmodel,
  type BbmodelSummary,
  type CosmeticCategory,
  type NormalizedBbmodel,
  type StoreCosmeticDto,
} from '../../../shared/bbmodel';
import {
  buildCanonicalCapeBbmodel,
  CAPE_DEFAULT_FRAME_TIME_MS,
  CAPE_MAX_FRAME_TIME_MS,
  CAPE_MIN_FRAME_TIME_MS,
  computeCapeFps,
  isGifBytes,
  validateCapePngBytes,
  type ValidatedCapePngResult,
} from '../../../shared/cape';
import {
  convertGifToCapeSpriteSheet,
  type ConvertedGifCapeResult,
} from '../../../shared/gifCape';
import {mapleApiRequest, usePlatform} from '../../context/PlatformContext';
import type {MapleUserRole, StoreCosmeticBundleItem} from '../../types/platform';
import {BbmodelViewer} from '../BbmodelViewer';
import {Cape3DViewer} from '../Cape3DViewer';
import {resolveStaffCapePreviewSources} from '../../lib/capeLoader';
import {
  CapePreview,
  renderCapeFrameZeroThumbnailDataUri,
} from '../CapePreview';
import {MapleShardIcon} from '../MapleShardIcon';
import {StaffCosmeticGrantsPanel} from './StaffCosmeticGrantsPanel';
import {CosmeticAnalyticsTab} from './cosmetics/CosmeticAnalyticsTab';
import {CosmeticCampaignsTab} from './cosmetics/CosmeticCampaignsTab';
import {CosmeticEditorModal} from './cosmetics/CosmeticEditorModal';
import {CosmeticRuntimePackageWorkspace} from './cosmetics/CosmeticRuntimePackageWorkspace';
import {runtimeDraftTypeMapping} from '../../../shared/cosmeticPackageDraft';
import {CosmeticHistoryTab} from './cosmetics/CosmeticHistoryTab';
import {CosmeticInventoryTab} from './cosmetics/CosmeticInventoryTab';

type CosmeticsSubTab =
  | 'catalog'
  | 'inventory'
  | 'campaigns'
  | 'grants'
  | 'analytics'
  | 'history';

interface StaffCosmeticsSectionProps {
  actorRole: MapleUserRole;
  onFeedback: (feedback: {ok: boolean; text: string} | null) => void;
  onOpenFeaturesTab?: () => void;
}

export function StaffCosmeticsSection({
  actorRole,
  onFeedback,
  onOpenFeaturesTab,
}: StaffCosmeticsSectionProps) {
  const {account, capabilities, refreshSession} = usePlatform();
  const verifiedLinkedMinecraft = account?.linkedMinecraft?.ownershipVerifiedViaMicrosoft
    ? {
        uuid: account.linkedMinecraft.minecraftUuid,
        username: account.linkedMinecraft.currentUsername,
      }
    : null;
  const [cosmetics, setCosmetics] = useState<StoreCosmeticDto[]>([]);
  const [bundles, setBundles] = useState<StoreCosmeticBundleItem[]>([]);
  const [activeSubTab, setActiveSubTab] = useState<CosmeticsSubTab>('catalog');
  const [editorTarget, setEditorTarget] = useState<{
    mode: 'create' | 'edit';
    cosmetic: StoreCosmeticDto | null;
  } | null>(null);
  const [runtimeWorkspaceTarget, setRuntimeWorkspaceTarget] = useState<StoreCosmeticDto | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | CosmeticCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'published' | 'disabled' | 'archived'>('all');
  const [runtimeStatuses, setRuntimeStatuses] = useState(new Map<string, {
    activePackageVersion: string | null;
    activePublishedAtIso: string | null;
    validationStatus: 'not_published' | 'valid' | 'invalid';
    assetAvailability: 'not_applicable' | 'available' | 'missing' | 'unverified';
  }>());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [togglingBeta, setTogglingBeta] = useState(false);

  const cosmeticsSectionState = capabilities.featureFlags?.beta_cosmetics_showcase;
  const cosmeticsSectionEnabled = cosmeticsSectionState ? cosmeticsSectionState.enabled : true;
  const cosmeticsSectionIsBeta = Boolean(cosmeticsSectionState?.isBeta);
  const canToggleBeta = actorRole === 'admin' || actorRole === 'staff';
  const isAdmin = actorRole === 'admin';

  // Upload / Edit Form State
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [categoryInput, setCategoryInput] = useState<CosmeticCategory>('cloaks');
  const [priceShardsInput, setPriceShardsInput] = useState('1000');
  const [originalPriceShardsInput, setOriginalPriceShardsInput] = useState('');
  const [priceUsdInput, setPriceUsdInput] = useState('');
  const [originalPriceUsdInput, setOriginalPriceUsdInput] = useState('');
  const [compatibilityInput, setCompatibilityInput] = useState('1.8.9 – 1.21.4+');
  const [descriptionInput, setDescriptionInput] = useState('');
  const [tebexIdInput, setTebexIdInput] = useState('');
  const [sortOrderInput, setSortOrderInput] = useState('50');
  const [isPublishedInput, setIsPublishedInput] = useState(true);
  const [previewDataInput, setPreviewDataInput] = useState<string | null>(null);
  const [thumbnailDataInput, setThumbnailDataInput] = useState<string | null>(null);
  const [animFrameWidthInput, setAnimFrameWidthInput] = useState('');
  const [animFrameHeightInput, setAnimFrameHeightInput] = useState('');
  const [animFrameCountInput, setAnimFrameCountInput] = useState('');
  const [animFrameTimeMsInput, setAnimFrameTimeMsInput] = useState('100');

  const [bbmodelFilename, setBbmodelFilename] = useState('');
  const [parsedModel, setParsedModel] = useState<NormalizedBbmodel | null>(null);
  const [modelSummary, setModelSummary] = useState<BbmodelSummary | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  // Direct Cape PNG / Animated Sprite Sheet Upload State
  const [uploadMode, setUploadMode] = useState<'bbmodel' | 'cape_png'>('cape_png');
  const [capeDataUri, setCapeDataUri] = useState<string | null>(null);
  const [capeFilename, setCapeFilename] = useState('');
  const [capeValidation, setCapeValidation] = useState<ValidatedCapePngResult | null>(null);
  const [capeLoopInput, setCapeLoopInput] = useState(true);
  const [capeGifConversion, setCapeGifConversion] = useState<ConvertedGifCapeResult | null>(null);
  const [inspectedStaffCape, setInspectedStaffCape] = useState<StoreCosmeticDto | null>(null);

  // Bundle form state
  const [showBundleForm, setShowBundleForm] = useState(false);
  const [bundleIdInput, setBundleIdInput] = useState('');
  const [bundleNameInput, setBundleNameInput] = useState('');
  const [bundleDescInput, setBundleDescInput] = useState('');
  const [bundleShardsInput, setBundleShardsInput] = useState('2500');
  const [bundleUsdInput, setBundleUsdInput] = useState('');
  const [bundleTebexInput, setBundleTebexInput] = useState('');
  const [bundleCosmeticIds, setBundleCosmeticIds] = useState<string[]>([]);
  const [bundleActiveInput, setBundleActiveInput] = useState(true);

  const loadCosmetics = useCallback(async () => {
    setLoading(true);
    try {
      const [cosRes, bunRes, packageRes] = await Promise.all([
        mapleApiRequest<{cosmetics: StoreCosmeticDto[]}>(
          '/api/v1/staff/cosmetics?includeArchived=true',
        ),
        mapleApiRequest<{bundles: StoreCosmeticBundleItem[]}>('/api/v1/staff/cosmetic-bundles'),
        mapleApiRequest<{statuses: Array<{
          cosmeticId: string;
          activePackageVersion: string | null;
          activePublishedAtIso: string | null;
          validationStatus: 'not_published' | 'valid' | 'invalid';
          assetAvailability: 'not_applicable' | 'available' | 'missing' | 'unverified';
        }>}>('/api/v1/staff/cosmetics/runtime-package-status'),
      ]);
      if (cosRes.ok) {
        setCosmetics(cosRes.data.cosmetics ?? []);
      }
      if (bunRes.ok && Array.isArray(bunRes.data.bundles)) {
        setBundles(bunRes.data.bundles);
      }
      if (packageRes.ok && Array.isArray(packageRes.data.statuses)) {
        setRuntimeStatuses(new Map(packageRes.data.statuses.map((status) => [status.cosmeticId, status])));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCosmetics();
  }, [loadCosmetics]);

  const resetForm = () => {
    setEditingId(null);
    setNameInput('');
    setCategoryInput('cloaks');
    setPriceShardsInput('1000');
    setOriginalPriceShardsInput('');
    setPriceUsdInput('');
    setOriginalPriceUsdInput('');
    setCompatibilityInput('1.8.9 – 1.21.4+');
    setDescriptionInput('');
    setTebexIdInput('');
    setSortOrderInput('50');
    setIsPublishedInput(true);
    setPreviewDataInput(null);
    setThumbnailDataInput(null);
    setAnimFrameWidthInput('');
    setAnimFrameHeightInput('');
    setAnimFrameCountInput('');
    setAnimFrameTimeMsInput('100');
    setBbmodelFilename('');
    setParsedModel(null);
    setModelSummary(null);
    setModelError(null);
    setUploadMode('cape_png');
    setCapeDataUri(null);
    setCapeFilename('');
    setCapeValidation(null);
    setCapeLoopInput(true);
    setCapeGifConversion(null);
  };

  const startEdit = (cosmetic: StoreCosmeticDto) => {
    setEditingId(cosmetic.id);
    setNameInput(cosmetic.name);
    setCategoryInput(cosmetic.category);
    setPriceShardsInput(String(cosmetic.priceShards));
    setOriginalPriceShardsInput(
      cosmetic.originalPriceShards ? String(cosmetic.originalPriceShards) : '',
    );
    setPriceUsdInput(
      cosmetic.priceUsdCents !== null ? (cosmetic.priceUsdCents / 100).toFixed(2) : '',
    );
    setOriginalPriceUsdInput(
      cosmetic.originalPriceUsdCents ? (cosmetic.originalPriceUsdCents / 100).toFixed(2) : '',
    );
    setCompatibilityInput(cosmetic.compatibility);
    setDescriptionInput(cosmetic.description);
    setTebexIdInput(cosmetic.tebexPackageId ?? '');
    setSortOrderInput(String(cosmetic.sortOrder));
    setIsPublishedInput(cosmetic.isPublished);
    setPreviewDataInput(null);
    setThumbnailDataInput(null);
    setAnimFrameWidthInput(
      cosmetic.animationMetadata ? String(cosmetic.animationMetadata.frameWidth) : '',
    );
    setAnimFrameHeightInput(
      cosmetic.animationMetadata ? String(cosmetic.animationMetadata.frameHeight) : '',
    );
    setAnimFrameCountInput(
      cosmetic.animationMetadata ? String(cosmetic.animationMetadata.frameCount) : '',
    );
    setAnimFrameTimeMsInput(
      cosmetic.animationMetadata ? String(cosmetic.animationMetadata.frameTimeMs) : '100',
    );
    setCapeLoopInput(cosmetic.animationMetadata ? cosmetic.animationMetadata.loop !== false : true);
    setBbmodelFilename(cosmetic.bbmodelFilename);
    setCapeDataUri(null);
    setCapeFilename('');
    setCapeValidation(null);
    setUploadMode(cosmetic.category === 'cloaks' ? 'cape_png' : 'bbmodel');
    if (cosmetic.category !== 'cloaks') {
      const recheck = parseAndValidateBbmodel(cosmetic.bbmodel);
      if (recheck.ok) {
        setParsedModel(recheck.model);
        setModelSummary(recheck.summary);
        setModelError(null);
      }
    } else {
      setParsedModel(null);
      setModelSummary(null);
      setModelError(null);
    }
    setShowForm(true);
  };

  const handleBbmodelFile = async (file: File | undefined) => {
    if (!file) return;
    setModelError(null);
    try {
      const rawText = await file.text();
      const check = parseAndValidateBbmodel(rawText);
      if (!check.ok) {
        setModelError(check.error);
        setParsedModel(null);
        setModelSummary(null);
        return;
      }
      setBbmodelFilename(file.name);
      setParsedModel(check.model);
      setModelSummary(check.summary);
      if (!nameInput.trim()) {
        const cleanFileTitle =
          check.model.name?.trim() ||
          file.name
            .replace(/\.bbmodel$/i, '')
            .replace(/\.json$/i, '')
            .replace(/[-_]+/g, ' ')
            .trim();
        if (cleanFileTitle) setNameInput(cleanFileTitle);
      }
    } catch {
      setModelError('Could not read the selected .bbmodel file.');
    }
  };

  const readImageFileAsDataUri = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') resolve(reader.result);
        else reject(new Error('Invalid image data.'));
      };
      reader.onerror = () => reject(new Error('Could not read image file.'));
      reader.readAsDataURL(file);
    });

  const handleCapePngFile = async (file: File | undefined) => {
    if (!file) return;
    setModelError(null);
    setCapeGifConversion(null);
    try {
      const arrayBuf = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuf);
      const isGifUpload =
        file.type === 'image/gif' ||
        file.name.toLowerCase().endsWith('.gif') ||
        isGifBytes(bytes);

      let resolvedDataUri: string;
      let resolvedFilename = file.name;
      let resolvedCheck: ValidatedCapePngResult;

      if (isGifUpload) {
        const converted = convertGifToCapeSpriteSheet(bytes, {
          overrideLoop: capeLoopInput,
        });
        if (!converted.ok) {
          setModelError(converted.error);
          setCapeDataUri(null);
          setCapeValidation(null);
          setCapeFilename('');
          return;
        }
        setCapeGifConversion(converted);
        resolvedDataUri = converted.pngDataUri;
        resolvedFilename = file.name.toLowerCase().endsWith('.gif')
          ? file.name.replace(/\.gif$/i, '.png')
          : `${file.name}.png`;
        resolvedCheck = {
          ok: true,
          format: converted.isAnimated ? 'animated_png_vertical' : 'static_png',
          isAnimated: converted.isAnimated,
          width: converted.width,
          height: converted.height,
          frameWidth: converted.frameWidth,
          frameHeight: converted.frameHeight,
          frameCount: converted.frameCount,
          frameTimeMs: converted.frameTimeMs,
          fps: converted.fps,
          loop: converted.loop,
          hasAlpha: converted.hasAlpha,
          byteLength: converted.outputPngBytes,
          animationMetadata: converted.animationMetadata,
          warnings: converted.warnings,
        };
      } else {
        const parsedFrameMs = Number(animFrameTimeMsInput);
        const check = validateCapePngBytes({
          bytes,
          contentType: file.type || null,
          filename: file.name,
          mode: 'auto',
          animationMetadata: {
            frameTimeMs:
              Number.isFinite(parsedFrameMs) &&
              parsedFrameMs >= CAPE_MIN_FRAME_TIME_MS &&
              parsedFrameMs <= CAPE_MAX_FRAME_TIME_MS
                ? Math.round(parsedFrameMs)
                : CAPE_DEFAULT_FRAME_TIME_MS,
            loop: capeLoopInput,
          },
        });
        if (!check.ok) {
          setModelError(check.error);
          setCapeDataUri(null);
          setCapeValidation(null);
          setCapeFilename('');
          return;
        }
        resolvedDataUri = await readImageFileAsDataUri(file);
        resolvedCheck = check;
      }

      setCapeDataUri(resolvedDataUri);
      setCapeFilename(resolvedFilename);
      setCapeValidation(resolvedCheck);
      if (resolvedCheck.isAnimated && resolvedCheck.animationMetadata) {
        setAnimFrameWidthInput(String(resolvedCheck.animationMetadata.frameWidth));
        setAnimFrameHeightInput(String(resolvedCheck.animationMetadata.frameHeight));
        setAnimFrameCountInput(String(resolvedCheck.animationMetadata.frameCount));
        setAnimFrameTimeMsInput(String(resolvedCheck.animationMetadata.frameTimeMs));
        setCapeLoopInput(resolvedCheck.animationMetadata.loop !== false);
      } else {
        setAnimFrameWidthInput('');
        setAnimFrameHeightInput('');
        setAnimFrameCountInput('');
      }
      const canonical = buildCanonicalCapeBbmodel({
        name: nameInput.trim() || resolvedFilename.replace(/\.(png|gif)$/i, ''),
        pngDataUri: resolvedDataUri,
        frameWidth: resolvedCheck.frameWidth,
        frameHeight: resolvedCheck.frameHeight,
        animated: resolvedCheck.isAnimated,
        textureName: resolvedFilename,
      });
      setParsedModel(canonical);
      setModelSummary({
        cubeCount: 1,
        textureCount: 1,
        resolution: canonical.resolution,
        dimensions: {width: 10, height: 16, depth: 1},
      });
      if (!nameInput.trim()) {
        const cleanTitle = file.name
          .replace(/\.(png|gif)$/i, '')
          .replace(/[-_]+/g, ' ')
          .trim();
        if (cleanTitle) setNameInput(cleanTitle);
      }
      // Auto-generate a crisp lightweight Frame-0 static thumbnail unless staff selected one manually.
      if (!thumbnailDataInput) {
        const autoThumb = await renderCapeFrameZeroThumbnailDataUri(
          resolvedDataUri,
          resolvedCheck.frameWidth,
          resolvedCheck.frameHeight,
          256,
        );
        if (autoThumb) {
          setThumbnailDataInput(autoThumb);
        }
      }
    } catch {
      setModelError('Could not read or convert the selected cape file.');
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const isDirectCapeUpload = categoryInput === 'cloaks' && uploadMode === 'cape_png' && Boolean(capeDataUri);
    const isEditingExistingCapeMetadata = Boolean(editingId) && categoryInput === 'cloaks';
    if (!isDirectCapeUpload && !isEditingExistingCapeMetadata && !parsedModel) {
      setModelError(
        categoryInput === 'cloaks' && uploadMode === 'cape_png'
          ? 'Upload a valid static PNG cape or animated vertical PNG sprite sheet before saving.'
          : 'Upload a valid Blockbench .bbmodel file before saving.',
      );
      return;
    }
    setBusy(true);
    onFeedback(null);
    try {
      const priceUsdNum = priceUsdInput.trim() ? Number(priceUsdInput.trim()) : null;
      const priceUsdCents =
        priceUsdNum !== null && Number.isFinite(priceUsdNum) && priceUsdNum >= 0
          ? Math.round(priceUsdNum * 100)
          : null;
      const origShardsNum = originalPriceShardsInput.trim()
        ? Number(originalPriceShardsInput.trim())
        : null;
      const originalPriceShards =
        origShardsNum !== null && Number.isFinite(origShardsNum) && origShardsNum > 0
          ? Math.round(origShardsNum)
          : null;
      const origUsdNum = originalPriceUsdInput.trim()
        ? Number(originalPriceUsdInput.trim())
        : null;
      const originalPriceUsdCents =
        origUsdNum !== null && Number.isFinite(origUsdNum) && origUsdNum > 0
          ? Math.round(origUsdNum * 100)
          : null;

      const payload: Record<string, unknown> = {
        name: nameInput.trim(),
        category: categoryInput,
        description: descriptionInput.trim(),
        priceShards: Math.max(0, Math.round(Number(priceShardsInput) || 0)),
        originalPriceShards,
        priceUsdCents,
        originalPriceUsdCents,
        compatibility: compatibilityInput.trim() || '1.8.9 – 1.21.4+',
        tebexPackageId: tebexIdInput.trim() || null,
        sortOrder: Math.max(0, Math.round(Number(sortOrderInput) || 50)),
        isPublished: isPublishedInput,
      };
      if (isDirectCapeUpload && capeDataUri) {
        payload.capeImageData = capeDataUri;
        payload.capeFilename = capeFilename || 'cape.png';
        payload.capeMode = capeValidation?.isAnimated ? 'animated' : 'static';
      } else if (parsedModel) {
        payload.bbmodel = parsedModel;
        payload.bbmodelFilename = bbmodelFilename || 'cosmetic.bbmodel';
      }
      if (previewDataInput) {
        payload.previewImageData = previewDataInput;
      }
      if (thumbnailDataInput) {
        payload.thumbnailImageData = thumbnailDataInput;
      }
      const fw = Number(animFrameWidthInput);
      const fh = Number(animFrameHeightInput);
      const fc = Number(animFrameCountInput);
      const ft = Number(animFrameTimeMsInput);
      if (
        animFrameWidthInput.trim() &&
        animFrameHeightInput.trim() &&
        animFrameCountInput.trim() &&
        Number.isFinite(fw) &&
        Number.isFinite(fh) &&
        Number.isFinite(fc) &&
        fw > 0 &&
        fh > 0 &&
        fc >= 2
      ) {
        const roundedCount = Math.round(fc);
        const roundedFt =
          Number.isFinite(ft) && ft >= CAPE_MIN_FRAME_TIME_MS && ft <= CAPE_MAX_FRAME_TIME_MS
            ? Math.round(ft)
            : CAPE_DEFAULT_FRAME_TIME_MS;
        // Preserve per-frame GIF delays unless staff explicitly changed average frameTimeMs.
        const preserveGifDelays =
          capeGifConversion &&
          capeGifConversion.frameCount === roundedCount &&
          capeGifConversion.frameTimeMs === roundedFt
            ? capeGifConversion.frameDelaysMs
            : undefined;
        payload.animationMetadata = {
          frameWidth: Math.round(fw),
          frameHeight: Math.round(fh),
          frameCount: roundedCount,
          frameTimeMs: roundedFt,
          ...(preserveGifDelays ? {frameDelaysMs: preserveGifDelays} : {}),
          loop: capeLoopInput,
        };
      }

      const url = editingId
        ? `/api/v1/staff/cosmetics/${encodeURIComponent(editingId)}`
        : '/api/v1/staff/cosmetics';
      const method = editingId ? 'PATCH' : 'POST';

      const res = await mapleApiRequest<{cosmetic?: StoreCosmeticDto; assetWarnings?: string[]}>(
        url,
        {
          method,
          body: JSON.stringify(payload),
        },
      );

      if (!res.ok || !res.data.cosmetic) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not save .bbmodel cosmetic.'});
        return;
      }

      const warningNote =
        res.data.assetWarnings && res.data.assetWarnings.length > 0
          ? ` (Note: ${res.data.assetWarnings[0]})`
          : '';
      onFeedback({
        ok: true,
        text:
          (editingId
            ? `Updated ${res.data.cosmetic.name} in the Store.`
            : `Uploaded & published ${res.data.cosmetic.name} (.bbmodel) to the Store.`) +
          warningNote,
      });
      resetForm();
      setShowForm(false);
      await loadCosmetics();
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePublished = async (cosmetic: StoreCosmeticDto) => {
    setBusy(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{cosmetic: StoreCosmeticDto}>(
        `/api/v1/staff/cosmetics/${encodeURIComponent(cosmetic.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({isPublished: !cosmetic.isPublished}),
        },
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not update publish status.'});
        return;
      }
      onFeedback({
        ok: true,
        text: `${res.data.cosmetic.name} is now ${res.data.cosmetic.isPublished ? 'published on /store' : 'hidden as draft'}.`,
      });
      await loadCosmetics();
    } finally {
      setBusy(false);
    }
  };

  const handleToggleArchived = async (cosmetic: StoreCosmeticDto) => {
    setBusy(true);
    onFeedback(null);
    try {
      const nextArchive = !cosmetic.isArchived;
      const res = await mapleApiRequest<{cosmetic?: StoreCosmeticDto}>(
        `/api/v1/staff/cosmetics/${encodeURIComponent(cosmetic.id)}/archive`,
        {
          method: 'POST',
          body: JSON.stringify({archive: nextArchive}),
        },
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not update archive status.'});
        return;
      }
      onFeedback({
        ok: true,
        text: `${cosmetic.name} has been ${nextArchive ? 'archived' : 'restored'}.`,
      });
      await loadCosmetics();
    } finally {
      setBusy(false);
    }
  };

  const handleReplaceTexture = async (cosmetic: StoreCosmeticDto, file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    onFeedback(null);
    try {
      let dataUri: string;
      let uploadName = file.name;
      let animationMetadata: StoreCosmeticDto['animationMetadata'] = undefined;
      let convertedFromGif = false;
      if (cosmetic.category === 'cloaks') {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const isGifUpload =
          file.type === 'image/gif' ||
          file.name.toLowerCase().endsWith('.gif') ||
          isGifBytes(bytes);
        if (isGifUpload) {
          const converted = convertGifToCapeSpriteSheet(bytes);
          if (!converted.ok) {
            onFeedback({ok: false, text: converted.error});
            return;
          }
          dataUri = converted.pngDataUri;
          uploadName = file.name.replace(/\.gif$/i, '.png');
          animationMetadata = converted.animationMetadata;
          convertedFromGif = true;
        } else {
          const check = validateCapePngBytes({
            bytes,
            contentType: file.type || null,
            filename: file.name,
            mode: 'auto',
            animationMetadata: cosmetic.animationMetadata ?? undefined,
          });
          if (!check.ok) {
            onFeedback({ok: false, text: check.error});
            return;
          }
          dataUri = await readImageFileAsDataUri(file);
          animationMetadata = check.animationMetadata;
        }
      } else {
        dataUri = await readImageFileAsDataUri(file);
      }
      const res = await mapleApiRequest<{cosmetic?: StoreCosmeticDto}>(
        `/api/v1/staff/cosmetics/${encodeURIComponent(cosmetic.id)}/texture`,
        {
          method: 'POST',
          body: JSON.stringify({
            textureIndex: 0,
            name: uploadName,
            dataUri,
            ...(cosmetic.category === 'cloaks'
              ? {
                  capeMode: animationMetadata ? 'animated' : 'static',
                  animationMetadata,
                }
              : {}),
          }),
        },
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not update texture image.'});
        return;
      }
      onFeedback({
        ok: true,
        text:
          cosmetic.category === 'cloaks'
            ? convertedFromGif
              ? `Converted GIF and updated PNG cape sprite for ${cosmetic.name}.`
              : `Updated cape PNG for ${cosmetic.name}.`
            : `Updated texture for ${cosmetic.name}.`,
      });
      await loadCosmetics();
    } catch {
      onFeedback({ok: false, text: 'Could not read texture image file.'});
    } finally {
      setBusy(false);
    }
  };

  const handleReplacePreview = async (cosmetic: StoreCosmeticDto, file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    onFeedback(null);
    try {
      const dataUri = await readImageFileAsDataUri(file);
      const res = await mapleApiRequest<{cosmetic?: StoreCosmeticDto}>(
        `/api/v1/staff/cosmetics/${encodeURIComponent(cosmetic.id)}/preview`,
        {
          method: 'POST',
          body: JSON.stringify({dataUri}),
        },
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not update preview image.'});
        return;
      }
      onFeedback({ok: true, text: `Updated custom preview image for ${cosmetic.name}.`});
      await loadCosmetics();
    } catch {
      onFeedback({ok: false, text: 'Could not read preview image file.'});
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (cosmetic: StoreCosmeticDto) => {
    setBusy(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{ok: boolean}>(
        `/api/v1/staff/cosmetics/${encodeURIComponent(cosmetic.id)}`,
        {method: 'DELETE', body: JSON.stringify({})},
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not delete cosmetic.'});
        return;
      }
      onFeedback({ok: true, text: `Deleted ${cosmetic.name} from Store catalog.`});
      await loadCosmetics();
    } finally {
      setBusy(false);
    }
  };

  const handleMakeFreePublic = async (cosmetic: StoreCosmeticDto) => {
    setBusy(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{cosmetic?: StoreCosmeticDto}>(
        `/api/v1/staff/cosmetics/${encodeURIComponent(cosmetic.id)}/make-free-public`,
        {method: 'POST', body: JSON.stringify({})},
      );
      if (!res.ok) {
        onFeedback({
          ok: false,
          text: res.data.error ?? 'Could not make cosmetic free for everyone.',
        });
        return;
      }
      onFeedback({
        ok: true,
        text: `"${cosmetic.name}" is now free and publicly claimable by everyone.`,
      });
      await loadCosmetics();
    } finally {
      setBusy(false);
    }
  };

  const handleDuplicate = async (cosmetic: StoreCosmeticDto) => {
    setBusy(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{cosmetic?: StoreCosmeticDto}>(
        `/api/v1/staff/cosmetics/${encodeURIComponent(cosmetic.id)}/duplicate`,
        {method: 'POST', body: JSON.stringify({})},
      );
      if (!res.ok || !res.data.cosmetic) {
        onFeedback({
          ok: false,
          text: res.data.error ?? 'Could not duplicate cosmetic.',
        });
        return;
      }
      onFeedback({
        ok: true,
        text: `Created draft copy "${res.data.cosmetic.name}".`,
      });
      await loadCosmetics();
    } finally {
      setBusy(false);
    }
  };

  const handleTabNotice = useCallback(
    (type: 'success' | 'error', text: string) => {
      onFeedback({ok: type === 'success', text});
    },
    [onFeedback],
  );

  const handleToggleBetaShowcase = async () => {
    if (!canToggleBeta) return;
    setTogglingBeta(true);
    onFeedback(null);
    try {
      const nextEnabled = !cosmeticsSectionEnabled;
      const res = await mapleApiRequest<{feature?: {isEnabled: boolean}}>(
        '/api/v1/staff/features/beta_cosmetics_showcase',
        {
          method: 'PATCH',
          body: JSON.stringify({isEnabled: nextEnabled}),
        },
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not update Store Cosmetics visibility.'});
        return;
      }
      await refreshSession();
      onFeedback({
        ok: true,
        text: nextEnabled
          ? 'Store Cosmetics are now visible to all visitors inside /store.'
          : 'Store Cosmetics have been hidden from visitors.',
      });
    } finally {
      setTogglingBeta(false);
    }
  };

  const handleSaveBundle = async (event: FormEvent) => {
    event.preventDefault();
    if (!isAdmin) return;
    setBusy(true);
    onFeedback(null);
    try {
      const usdNum = bundleUsdInput.trim() ? Number(bundleUsdInput.trim()) : null;
      const priceUsdCents =
        usdNum !== null && Number.isFinite(usdNum) && usdNum >= 0
          ? Math.round(usdNum * 100)
          : null;
      const res = await mapleApiRequest<{bundle?: StoreCosmeticBundleItem}>(
        '/api/v1/staff/cosmetic-bundles',
        {
          method: 'POST',
          body: JSON.stringify({
            id: bundleIdInput.trim() || undefined,
            name: bundleNameInput.trim(),
            description: bundleDescInput.trim(),
            tebexPackageId: bundleTebexInput.trim() || null,
            priceShards: Math.max(0, Math.round(Number(bundleShardsInput) || 0)),
            priceUsdCents,
            cosmeticIds: bundleCosmeticIds,
            isActive: bundleActiveInput,
          }),
        },
      );
      if (!res.ok || !res.data.bundle) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not save cosmetic bundle.'});
        return;
      }
      onFeedback({ok: true, text: `Saved cosmetic bundle ${res.data.bundle.name}.`});
      setShowBundleForm(false);
      setBundleIdInput('');
      setBundleNameInput('');
      setBundleDescInput('');
      setBundleCosmeticIds([]);
      await loadCosmetics();
    } finally {
      setBusy(false);
    }
  };

  const getCatalogStatus = (cosmetic: StoreCosmeticDto): 'draft' | 'published' | 'disabled' | 'archived' => {
    if (cosmetic.isArchived) return 'archived';
    if (cosmetic.manuallyDisabled) return 'disabled';
    return cosmetic.isPublished ? 'published' : 'draft';
  };
  const normalizedSearch = searchInput.trim().toLowerCase();
  const visibleCosmetics = cosmetics.filter((cosmetic) => {
    if (categoryFilter !== 'all' && cosmetic.category !== categoryFilter) return false;
    if (statusFilter !== 'all' && getCatalogStatus(cosmetic) !== statusFilter) return false;
    if (normalizedSearch && ![cosmetic.name, cosmetic.slug, cosmetic.id, cosmetic.description].some((value) => value.toLowerCase().includes(normalizedSearch))) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E25303]/25 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FFF3EC] text-[#E25303] dark:bg-[#141416] dark:text-[#F09A5A]">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-extrabold text-slate-950 dark:text-white">
                Store · Cosmetics Section
              </p>
              <span
                className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                  cosmeticsSectionEnabled
                    ? 'bg-emerald-600/12 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                    : 'bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-[#A5A09B]'
                }`}
              >
                {cosmeticsSectionEnabled ? 'Active in Store' : 'Hidden'}
              </span>
              {cosmeticsSectionIsBeta && (
                <span className="rounded-md border border-[#E25303]/30 bg-[#FFF3EC] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[#C74602] dark:border-[#F09A5A]/35 dark:bg-[#141416] dark:text-[#F09A5A]">
                  Beta
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-slate-600 dark:text-[#A5A09B]">
              {cosmeticsSectionEnabled
                ? 'Published cosmetics below appear directly inside /store for players.'
                : 'Store cosmetics are currently hidden from visitors.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenFeaturesTab && (
            <button
              type="button"
              onClick={onOpenFeaturesTab}
              className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:hover:bg-[#1F1F25] dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6]"
            >
              Sections &amp; Beta
            </button>
          )}

          <button
            type="button"
            data-testid="toggle-cosmetics-beta-quick"
            disabled={togglingBeta || !canToggleBeta}
            onClick={() => void handleToggleBetaShowcase()}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors disabled:opacity-50 ${
              cosmeticsSectionEnabled
                ? 'border border-red-500/35 bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/45 dark:text-red-300'
                : 'bg-[#E25303] text-white hover:bg-[#C74602] dark:bg-white dark:text-black'
            }`}
          >
            <Power className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {togglingBeta
                ? 'Updating…'
                : cosmeticsSectionEnabled
                  ? 'Hide from Store'
                  : 'Show in Store'}
            </span>
          </button>
        </div>
      </div>

      {/* Sub-tab Navigation */}
      <div
        role="tablist"
        aria-label="Cosmetics management sections"
        className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-900/10 bg-white/95 p-1.5 dark:border-white/12 dark:bg-[#19191D]/90"
      >
        {(
          [
            {id: 'catalog', label: 'Catalog', icon: Sparkles},
            {id: 'inventory', label: 'Inventory', icon: PackageCheck},
            {id: 'campaigns', label: 'Campaigns', icon: Gift},
            {id: 'grants', label: 'Grants & Bulk', icon: Users},
            {id: 'analytics', label: 'Analytics', icon: BarChart3},
            {id: 'history', label: 'History', icon: History},
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`cosmetics-subtab-${tab.id}`}
              onClick={() => setActiveSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:bg-white/10 dark:hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeSubTab === 'inventory' && (
        <CosmeticInventoryTab
          cosmetics={cosmetics}
          onRefresh={loadCosmetics}
          onNotice={handleTabNotice}
        />
      )}

      {activeSubTab === 'campaigns' && (
        <CosmeticCampaignsTab cosmetics={cosmetics} onNotice={handleTabNotice} />
      )}

      {activeSubTab === 'grants' && (
        <StaffCosmeticGrantsPanel
          cosmetics={cosmetics}
          isAdmin={isAdmin}
          onFeedback={onFeedback}
        />
      )}

      {activeSubTab === 'analytics' && <CosmeticAnalyticsTab />}

      {activeSubTab === 'history' && <CosmeticHistoryTab />}

      {activeSubTab === 'catalog' && (
      <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-extrabold text-slate-950 dark:text-white">
            Store Cosmetics (.bbmodel Pipeline)
          </h2>
          <p className="text-xs text-slate-600 dark:text-[#A5A09B]">
            Upload <code className="font-mono">.bbmodel</code> or cape PNG/GIF assets, control independent
            free claims &amp; store listing, and manage pricing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              aria-label="Search cosmetics"
              placeholder="Search cosmetics…"
              className="rounded-lg border border-slate-900/12 bg-white py-2 pl-8 pr-2.5 text-xs text-slate-800 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
            />
          </label>
          <select
            value={categoryFilter}
            onChange={(event) => setCategoryFilter(event.target.value as 'all' | CosmeticCategory)}
            aria-label="Filter cosmetics by type"
            className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
          >
            <option value="all">All Types</option>
            {Object.entries(COSMETIC_CATEGORY_LABELS).map(([category, categoryLabel]) => <option key={category} value={category}>{categoryLabel}</option>)}
          </select>
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
            aria-label="Filter cosmetics by status"
            className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
          >
            <option value="all">All Statuses</option>
            <option value="draft">Draft</option>
            <option value="published">Published</option>
            <option value="disabled">Disabled</option>
            <option value="archived">Archived</option>
          </select>

          <button
            type="button"
            onClick={() => setEditorTarget({mode: 'create', cosmetic: null})}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[#E25303] dark:border-white/15 dark:bg-[#19191D] dark:text-white"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New with Full Settings</span>
          </button>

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
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{showForm ? 'Cancel' : 'Upload Cosmetic'}</span>
          </button>
        </div>
      </div>

      {/* Upload / Edit .bbmodel Form */}
      {showForm && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="grid grid-cols-1 gap-5 rounded-xl border border-[#E25303]/30 bg-white p-5 lg:grid-cols-12 dark:border-white/15 dark:bg-[#19191D]"
        >
          <div className="space-y-3 lg:col-span-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-[#E25303] dark:text-[#F09A5A]">
                {categoryInput === 'cloaks' && uploadMode === 'cape_png'
                  ? 'Cape Preview'
                  : 'Cosmetic Preview'}
              </span>
              {categoryInput === 'cloaks' && (
                <div className="inline-flex rounded-lg border border-slate-900/12 bg-slate-100 p-0.5 text-[10px] font-bold dark:border-white/15 dark:bg-[#141416]">
                  <span className="rounded-md bg-[#E25303] px-2 py-0.5 text-white dark:bg-white dark:text-black">
                    Cape PNG / GIF
                  </span>
                </div>
              )}
            </div>

            {categoryInput === 'cloaks' && uploadMode === 'cape_png' ? (
              <>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragActive(false);
                    void handleCapePngFile(e.dataTransfer?.files?.[0]);
                  }}
                  className={`overflow-hidden rounded-xl border transition-colors ${
                    dragActive
                      ? 'border-[#E25303] bg-slate-200 dark:border-[#F09A5A] dark:bg-[#24242b]'
                      : 'border-slate-900/10 bg-[#1a1a1e] dark:border-white/12'
                  }`}
                >
                  {capeDataUri && capeValidation ? (
                    <Cape3DViewer
                      src={capeDataUri}
                      title={nameInput || capeFilename || 'Cape preview'}
                      linkedMinecraft={verifiedLinkedMinecraft}
                      compact={true}
                      initialAngle="back"
                      autoPlay={true}
                      showFlatSheetToggle={false}
                      showDiagnostics={true}
                      className="rounded-none border-0"
                      animationMetadata={
                        capeValidation.isAnimated
                          ? {
                              frameWidth: Number(animFrameWidthInput) || capeValidation.frameWidth,
                              frameHeight: Number(animFrameHeightInput) || capeValidation.frameHeight,
                              frameCount: Number(animFrameCountInput) || capeValidation.frameCount,
                              frameTimeMs: Math.max(
                                CAPE_MIN_FRAME_TIME_MS,
                                Math.min(
                                  CAPE_MAX_FRAME_TIME_MS,
                                  Number(animFrameTimeMsInput) || CAPE_DEFAULT_FRAME_TIME_MS,
                                ),
                              ),
                              ...(capeGifConversion &&
                              capeGifConversion.frameCount ===
                                (Number(animFrameCountInput) || capeValidation.frameCount) &&
                              capeGifConversion.frameTimeMs ===
                                (Number(animFrameTimeMsInput) || capeValidation.frameTimeMs)
                                ? {frameDelaysMs: capeGifConversion.frameDelaysMs}
                                : {}),
                              loop: capeLoopInput,
                            }
                          : null
                      }
                    />
                  ) : (
                    <div className="flex h-64 flex-col items-center justify-center p-4 text-center text-xs text-slate-300">
                      <Sparkles className="mb-2 h-8 w-8 text-[#F09A5A] opacity-80" aria-hidden="true" />
                      <p className="font-semibold text-white">
                        Drop a static PNG, vertical PNG sprite sheet, or animated GIF cape
                      </p>
                      <p className="mt-1 max-w-[270px] text-[11px] text-[#A5A09B]">
                        Static 2:1 PNG (64×32, 128×64…), stacked vertical PNG frames (64×128, 64×256…), or GIF auto-converted to lossless PNG sprite sheet with frame timing & transparency preserved. Max 3 MB.
                      </p>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#E25303]/45 bg-[#FFF7F2] px-3 py-2 text-xs font-bold text-[#E25303] transition-colors hover:bg-[#FFEFE5] dark:border-[#F09A5A]/45 dark:bg-[#141416] dark:text-[#F09A5A]">
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{capeDataUri ? 'Replace PNG / GIF' : 'Choose PNG / GIF'}</span>
                    <input
                      type="file"
                      accept="image/png,image/gif"
                      onChange={(e) => {
                        void handleCapePngFile(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                      className="sr-only"
                    />
                  </label>

                  <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-900/15 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-100 dark:hover:bg-[#1F1F25] dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6]">
                    <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{thumbnailDataInput ? 'Thumbnail Ready' : 'Custom Thumbnail'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          void readImageFileAsDataUri(file).then(setThumbnailDataInput);
                        }
                        e.target.value = '';
                      }}
                      className="sr-only"
                    />
                  </label>
                </div>

                {capeValidation && (
                  <p className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                    {capeGifConversion ? 'Converted GIF → ' : 'Validated '}
                    {capeValidation.isAnimated ? 'animated PNG sprite' : 'static PNG cape'}:{' '}
                    {capeValidation.width}×{capeValidation.height}px
                    {capeValidation.isAnimated
                      ? ` · ${capeValidation.frameCount} frames (${capeValidation.frameWidth}×${capeValidation.frameHeight})`
                      : ''}
                    {capeValidation.hasAlpha ? ' · alpha preserved' : ' · opaque PNG'}
                    {capeValidation.isAnimated
                      ? ` · ${computeCapeFps(Number(animFrameTimeMsInput) || capeValidation.frameTimeMs)} FPS`
                      : ''}
                    {capeGifConversion
                      ? ` · ${Math.max(1, Math.round(capeGifConversion.outputPngBytes / 1024))} KB PNG (${Math.max(1, Math.round(capeGifConversion.decodedBytes / 1024))} KB decoded)`
                      : ''}
                  </p>
                )}
                {capeValidation?.warnings.map((w) => (
                  <p key={w} className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    {w}
                  </p>
                ))}
              </>
            ) : (
              <>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragActive(false);
                    void handleBbmodelFile(e.dataTransfer?.files?.[0]);
                  }}
                  className={`overflow-hidden rounded-xl border transition-colors ${
                    dragActive
                      ? 'border-[#E25303] bg-slate-200 dark:border-[#F09A5A] dark:bg-[#24242b]'
                      : 'border-slate-900/10 bg-gradient-to-b from-slate-100 to-slate-200 dark:border-white/12 dark:from-[#1f1f24] dark:to-[#131317]'
                  }`}
                >
                  {parsedModel ? (
                    <BbmodelViewer
                      model={parsedModel}
                      title={nameInput || bbmodelFilename || 'Preview'}
                      interactive={true}
                      autoRotate={false}
                      showControlsHint={true}
                      className="h-64 w-full"
                    />
                  ) : (
                    <div className="flex h-64 flex-col items-center justify-center p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                      <Box className="mb-2 h-8 w-8 opacity-60" aria-hidden="true" />
                      <p className="font-semibold text-slate-800 dark:text-white">
                        Select or drop a Blockbench .bbmodel file
                      </p>
                      <p className="mt-1 text-[11px]">
                        Supports cubes, box UVs, meshes, outliner rotations, and embedded textures in
                        real colors.
                      </p>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#E25303]/45 bg-[#FFF7F2] px-3 py-2 text-xs font-bold text-[#E25303] transition-colors hover:bg-[#FFEFE5] dark:border-[#F09A5A]/45 dark:bg-[#141416] dark:text-[#F09A5A]">
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{parsedModel ? 'Replace .bbmodel' : 'Choose .bbmodel'}</span>
                    <input
                      type="file"
                      accept=".bbmodel,.json,application/json,text/plain"
                      onChange={(e) => {
                        void handleBbmodelFile(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                      className="sr-only"
                    />
                  </label>

                  <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-900/15 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-100 dark:hover:bg-[#1F1F25] dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6]">
                    <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{previewDataInput ? 'Preview Selected' : 'Preview Image'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          void readImageFileAsDataUri(file).then(setPreviewDataInput);
                        }
                        e.target.value = '';
                      }}
                      className="sr-only"
                    />
                  </label>

                  <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-900/15 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-100 dark:hover:bg-[#1F1F25] dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6]">
                    <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{thumbnailDataInput ? 'Thumbnail Selected' : 'Store Thumbnail'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          void readImageFileAsDataUri(file).then(setThumbnailDataInput);
                        }
                        e.target.value = '';
                      }}
                      className="sr-only"
                    />
                  </label>
                </div>

                {modelSummary && (
                  <p className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                    Validated .bbmodel: {modelSummary.cubeCount}{' '}
                    {modelSummary.cubeCount === 1 ? 'element' : 'elements'} ·{' '}
                    {modelSummary.textureCount}{' '}
                    {modelSummary.textureCount === 1 ? 'texture' : 'textures'} · UV{' '}
                    {modelSummary.resolution.width}x{modelSummary.resolution.height}
                  </p>
                )}
              </>
            )}

            {modelError && (
              <p className="text-xs font-semibold text-red-600 dark:text-red-300">{modelError}</p>
            )}
          </div>

          <div className="space-y-3 lg:col-span-7">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-extrabold text-slate-950 dark:text-white">
                {editingId ? 'Edit Cosmetic Details' : 'New Store Cosmetic Details'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  resetForm();
                }}
                aria-label="Close cosmetic form"
                className="rounded p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                  Cosmetic Name
                </label>
                <input
                  required
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Cosmetic display name"
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                  Category
                </label>
                <select
                  value={categoryInput}
                  onChange={(e) => setCategoryInput(e.target.value as CosmeticCategory)}
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                >
                  {(Object.keys(COSMETIC_CATEGORY_LABELS) as CosmeticCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {COSMETIC_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                  Price (Maple Shards)
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  value={priceShardsInput}
                  onChange={(e) => setPriceShardsInput(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                  Original Price (Maple Shards, Optional)
                </label>
                <input
                  type="number"
                  min={0}
                  value={originalPriceShardsInput}
                  onChange={(e) => setOriginalPriceShardsInput(e.target.value)}
                  placeholder="Optional strikethrough"
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                  Price (USD $)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={priceUsdInput}
                  onChange={(e) => setPriceUsdInput(e.target.value)}
                  placeholder="Optional (e.g. 8.75)"
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                  Original Price (USD $, Optional)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={originalPriceUsdInput}
                  onChange={(e) => setOriginalPriceUsdInput(e.target.value)}
                  placeholder="Optional (e.g. 12.50)"
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                  Compatibility
                </label>
                <input
                  value={compatibilityInput}
                  onChange={(e) => setCompatibilityInput(e.target.value)}
                  placeholder="1.8.9 – 1.21.4+"
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                  Tebex Package ID (Optional)
                </label>
                <input
                  value={tebexIdInput}
                  onChange={(e) => setTebexIdInput(e.target.value)}
                  placeholder="Optional Tebex ID"
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                Store Description
              </label>
              <textarea
                required
                rows={3}
                value={descriptionInput}
                onChange={(e) => setDescriptionInput(e.target.value)}
                placeholder="Describe this cosmetic, its animations, and visual style for players..."
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>

            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                    Frame W (px)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={animFrameWidthInput}
                    onChange={(e) => setAnimFrameWidthInput(e.target.value)}
                    placeholder="64"
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                    Frame H (px)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={animFrameHeightInput}
                    onChange={(e) => setAnimFrameHeightInput(e.target.value)}
                    placeholder="32"
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                    Frames
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={128}
                    value={animFrameCountInput}
                    onChange={(e) => setAnimFrameCountInput(e.target.value)}
                    placeholder="Optional"
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                    Frame ms
                  </label>
                  <input
                    type="number"
                    min={CAPE_MIN_FRAME_TIME_MS}
                    max={CAPE_MAX_FRAME_TIME_MS}
                    value={animFrameTimeMsInput}
                    onChange={(e) => setAnimFrameTimeMsInput(e.target.value)}
                    placeholder="100"
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={capeLoopInput}
                    onChange={(e) => setCapeLoopInput(e.target.checked)}
                  />
                  <span>Loop animation</span>
                </label>
                {Number(animFrameTimeMsInput) >= CAPE_MIN_FRAME_TIME_MS &&
                  Number(animFrameCountInput) >= 2 && (
                    <span className="font-mono">
                      ≈ {computeCapeFps(Number(animFrameTimeMsInput))} FPS
                    </span>
                  )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                <input
                  type="checkbox"
                  checked={isPublishedInput}
                  onChange={(e) => setIsPublishedInput(e.target.checked)}
                />
                <span>Published on public /store showcase</span>
              </label>

              <button
                type="submit"
                disabled={busy || (!parsedModel && !capeDataUri)}
                className="rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
              >
                {busy
                  ? 'Saving…'
                  : editingId
                    ? 'Save Cosmetic Changes'
                    : categoryInput === 'cloaks' && uploadMode === 'cape_png'
                      ? 'Upload & Publish Cape'
                      : 'Upload & Publish Cosmetic'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Cosmetics Catalog List */}
      {loading ? (
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-8 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#19191D]/90 dark:text-[#A5A09B]">
          Loading store cosmetics…
        </div>
      ) : visibleCosmetics.length === 0 ? (
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-8 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#19191D]/90 dark:text-[#A5A09B]">
          No cosmetics in this view yet. Click &ldquo;Upload Cosmetic&rdquo; to add one.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleCosmetics.map((cos) => (
            <div
              key={cos.id}
              className="flex flex-col justify-between overflow-hidden rounded-xl border border-slate-900/10 bg-white/95 dark:border-white/12 dark:bg-[#19191D]/90"
            >
              <div>
                <div className="relative border-b border-slate-900/10 bg-gradient-to-b from-slate-100 to-slate-200 dark:border-white/10 dark:from-[#1f1f24] dark:to-[#131317]">
                  {(() => {
                    const capeSources =
                      cos.category === 'cloaks'
                        ? resolveStaffCapePreviewSources({
                            id: cos.id,
                            isPublished: cos.isPublished,
                            isAnimated: cos.isAnimated,
                            animationSpriteUrl: cos.animationSpriteUrl,
                            textureUrl: cos.textureUrl,
                            thumbnailUrl: cos.thumbnailUrl,
                            previewImageUrl: cos.previewImageUrl ?? cos.previewUrl,
                            embeddedTextureSource: cos.bbmodel.textures?.[0]?.source,
                          })
                        : null;
                    return capeSources && capeSources.src ? (
                      <div className="relative">
                        <CapePreview
                          src={capeSources.src}
                          fallbackSrcs={capeSources.fallbackSrcs}
                          alt={cos.name}
                          animationMetadata={cos.animationMetadata ?? null}
                          face="back"
                          playing={Boolean(cos.isAnimated)}
                          showTransparencyGrid={true}
                          className="h-44 w-full p-3"
                        />
                      <button
                        type="button"
                        onClick={() => setInspectedStaffCape(cos)}
                        className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-md border border-white/20 bg-[#101014]/90 px-2 py-1 text-[10px] font-semibold text-white transition-colors hover:border-[#E25303] hover:bg-[#E25303]"
                        title={`Inspect ${cos.name} on 3D Minecraft character`}
                      >
                        <Box className="h-3 w-3" aria-hidden="true" />
                        <span>Preview 3D</span>
                      </button>
                    </div>
                  ) : (
                    <BbmodelViewer
                      model={cos.bbmodel}
                      title={cos.name}
                      interactive={true}
                      autoRotate={false}
                      className="h-44 w-full"
                    />
                  );
                  })()}
                  <span
                    className={`absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                      cos.isArchived
                        ? 'bg-amber-600 text-white'
                        : cos.manuallyDisabled
                          ? 'bg-rose-600 text-white'
                          : cos.isPublished
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-700 text-white'
                    }`}
                  >
                    {cos.isArchived ? (
                      <span>Archived</span>
                    ) : cos.manuallyDisabled ? (
                      <span>Disabled</span>
                    ) : cos.isPublished ? (
                      <>
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        <span>Live</span>
                      </>
                    ) : (
                      <span>Draft</span>
                    )}
                  </span>
                  <div className="absolute top-2.5 left-2.5 flex items-center gap-1">
                    <span
                      className={`rounded-md px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${
                        cos.storageBackend === 'r2'
                          ? 'bg-sky-600 text-white'
                          : cos.storageBackend === 'hybrid'
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-900/75 text-white'
                      }`}
                    >
                      {cos.storageBackend === 'r2'
                        ? 'R2'
                        : cos.storageBackend === 'hybrid'
                          ? 'Hybrid'
                          : 'DB'}
                    </span>
                    {cos.isAnimated && (
                      <span className="rounded-md bg-[#E25303] px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
                        Animated
                      </span>
                    )}
                  </div>
                </div>

                <div className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wide text-[#E25303] dark:text-[#F09A5A]">
                        {COSMETIC_CATEGORY_LABELS[cos.category]}
                      </p>
                      <h3 className="font-display text-sm font-extrabold text-slate-950 dark:text-white">
                        {cos.name}
                      </h3>
                    </div>
                    <span className="font-mono text-[11px] font-bold text-[#E25303] dark:text-amber-300">
                      {cos.isFree || (cos.priceShards === 0 && !cos.priceUsdCents && !cos.tebexPackageId) ? (
                        <span className="text-emerald-600 dark:text-emerald-400">FREE</span>
                      ) : (
                        <>
                          <MapleShardIcon className="mr-1 inline h-3.5 w-3.5" />
                          {cos.priceShards.toLocaleString()}
                        </>
                      )}
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap gap-1">
                    {cos.publicClaimEnabled && (
                      <span className="rounded bg-emerald-600/12 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                        {cos.claimVisibility === 'targeted' ? 'Free · Targeted' : 'Free · Public'}
                      </span>
                    )}
                    {cos.storeListed === false && (
                      <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-white/10 dark:text-[#D2CCC6]">
                        Unlisted
                      </span>
                    )}
                    {cos.autoGrantOnEligible && (
                      <span className="rounded bg-sky-600/12 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 dark:bg-sky-500/20 dark:text-sky-300">
                        Auto-grant
                      </span>
                    )}
                    {cos.manuallyDisabled && (
                      <span className="rounded bg-rose-600/12 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
                        Paused
                      </span>
                    )}
                  </div>

                  <p className="mt-1.5 line-clamp-2 text-xs text-slate-600 dark:text-[#A5A09B]">
                    {cos.description}
                  </p>
                  <p className="mt-2 font-mono text-[10px] text-slate-500 dark:text-[#A5A09B]">
                    {cos.bbmodelFilename} · {cos.cubeCount} elements · {cos.textureCount} textures
                  </p>
                  <div className="mt-2 rounded-lg border border-slate-900/8 bg-slate-50 px-2.5 py-2 text-[10px] dark:border-white/8 dark:bg-[#141416]">
                    {(() => {
                      const packageStatus = runtimeStatuses.get(cos.id);
                      const typeSupported = runtimeDraftTypeMapping(cos.category) !== null;
                      const packageRenderable = typeSupported && packageStatus?.validationStatus === 'valid' && packageStatus.assetAvailability === 'available';
                      return <>
                        <p className={packageRenderable ? 'font-semibold text-emerald-700 dark:text-emerald-300' : 'font-semibold text-amber-800 dark:text-amber-300'}>
                          {packageRenderable ? 'Pinned client package verified' : typeSupported ? 'Not verified renderable by pinned client' : 'Type not supported by pinned client package v1'}
                        </p>
                        <p className="mt-1 text-slate-600 dark:text-[#A5A09B]">
                          Active package: {packageStatus?.activePackageVersion ? <code className="font-mono">{packageStatus.activePackageVersion.slice(0, 22)}{packageStatus.activePackageVersion.length > 22 ? '…' : ''}</code> : 'none'}
                          {' · '}validation: {packageStatus?.validationStatus ?? 'unknown'}
                          {' · '}R2 assets: {packageStatus?.assetAvailability ?? 'not checked'}
                        </p>
                        {packageStatus?.activePublishedAtIso && <p className="mt-1 text-slate-500 dark:text-[#A5A09B]">Package published {new Date(packageStatus.activePublishedAtIso).toLocaleString()}</p>}
                        <p className="mt-1 text-slate-500 dark:text-[#A5A09B]">Catalog updated {new Date(cos.updatedAtIso).toLocaleString()}</p>
                      </>;
                    })()}
                  </div>
                  {cos.compatibilityWarnings && cos.compatibilityWarnings.length > 0 && (
                    <div
                      title={cos.compatibilityWarnings.map((w) => w.message).join(' | ')}
                      className="mt-2 inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                    >
                      <AlertTriangle className="h-3 w-3" />
                      <span>
                        {cos.compatibilityWarnings.length} model notice
                        {cos.compatibilityWarnings.length === 1 ? '' : 's'}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-2 border-t border-slate-900/10 px-4 py-2.5 dark:border-white/10">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleTogglePublished(cos)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-900/12 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:hover:bg-[#1F1F25] dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6]"
                  >
                    {cos.isPublished ? (
                      <>
                        <EyeOff className="h-3 w-3" />
                        <span>Hide</span>
                      </>
                    ) : (
                      <>
                        <Eye className="h-3 w-3" />
                        <span>Publish</span>
                      </>
                    )}
                  </button>

                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setRuntimeWorkspaceTarget(cos)}
                      className="inline-flex items-center gap-1 rounded-lg border border-sky-600/30 bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-100 dark:bg-sky-950/30 dark:text-sky-300"
                      title="Inspect package versions, dependencies, history, and compatibility"
                    >
                      <PackageCheck className="h-3 w-3" />
                      <span>Runtime Package</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setEditorTarget({mode: 'edit', cosmetic: cos})}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E25303]/35 bg-[#FFF3EC] px-2 py-1 text-[11px] font-semibold text-[#C74602] hover:bg-[#FFE5D6] dark:border-[#F09A5A]/35 dark:bg-[#231914] dark:text-[#F09A5A]"
                      title="Open full distribution, inventory, schedule, and pricing settings"
                    >
                      <SlidersHorizontal className="h-3 w-3" />
                      <span>Full Settings</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleMakeFreePublic(cos)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
                      title="One-click: make free and publicly claimable by everyone"
                    >
                      <Gift className="h-3 w-3" />
                      <span>Make Free</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDuplicate(cos)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-900/12 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:hover:bg-[#1F1F25] dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6]"
                      title="Duplicate as a new draft"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => startEdit(cos)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-900/12 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#E25303] dark:border-white/15 dark:bg-[#141416] dark:text-white"
                      title="Edit model files or quick details"
                    >
                      <Edit3 className="h-3 w-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleToggleArchived(cos)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-900/12 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6]"
                    >
                      {cos.isArchived ? (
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
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Delete ${cos.name}`}
                      onClick={() => void handleDelete(cos)}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-300"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 text-[10px]">
                  <label className="cursor-pointer rounded border border-slate-900/12 bg-slate-50 px-2 py-0.5 font-semibold text-slate-600 hover:text-slate-950 dark:border-white/12 dark:bg-[#141416] dark:text-[#A5A09B] dark:hover:text-white">
                    {cos.category === 'cloaks' ? 'Replace PNG / GIF' : 'Replace Texture'}
                    <input
                      type="file"
                      accept={
                        cos.category === 'cloaks'
                          ? 'image/png,image/gif'
                          : 'image/png,image/jpeg,image/webp'
                      }
                      className="sr-only"
                      onChange={(e) => {
                        void handleReplaceTexture(cos, e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <label className="cursor-pointer rounded border border-slate-900/12 bg-slate-50 px-2 py-0.5 font-semibold text-slate-600 hover:text-slate-950 dark:border-white/12 dark:bg-[#141416] dark:text-[#A5A09B] dark:hover:text-white">
                    Upload Thumbnail
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      onChange={(e) => {
                        void handleReplacePreview(cos, e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Cosmetic Bundles Section */}
      <div className="rounded-xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/12 dark:bg-[#19191D]/90">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#E25303]" />
            <div>
              <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                Cosmetic Bundles
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                Group multiple cosmetics into a single store bundle.
              </p>
            </div>
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowBundleForm((p) => !p)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:hover:bg-[#1F1F25] dark:border-white/15 dark:bg-[#141416] dark:text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{showBundleForm ? 'Cancel' : 'New Bundle'}</span>
            </button>
          )}
        </div>

        {showBundleForm && isAdmin && (
          <form onSubmit={(e) => void handleSaveBundle(e)} className="mt-4 space-y-3 border-t border-slate-900/10 pt-4 dark:border-white/10">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <input
                required
                value={bundleNameInput}
                onChange={(e) => setBundleNameInput(e.target.value)}
                placeholder="Bundle display name"
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
              <input
                type="number"
                min={0}
                value={bundleShardsInput}
                onChange={(e) => setBundleShardsInput(e.target.value)}
                placeholder="Price (Maple Shards)"
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
              <input
                type="number"
                step="0.01"
                min={0}
                value={bundleUsdInput}
                onChange={(e) => setBundleUsdInput(e.target.value)}
                placeholder="Optional USD ($)"
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
              <input
                value={bundleTebexInput}
                onChange={(e) => setBundleTebexInput(e.target.value)}
                placeholder="Optional Tebex Package ID"
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
              <input
                value={bundleIdInput}
                onChange={(e) => setBundleIdInput(e.target.value)}
                placeholder="Optional Bundle ID slug"
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                <input
                  type="checkbox"
                  checked={bundleActiveInput}
                  onChange={(e) => setBundleActiveInput(e.target.checked)}
                />
                <span>Active in Store</span>
              </label>
            </div>
            <textarea
              rows={2}
              value={bundleDescInput}
              onChange={(e) => setBundleDescInput(e.target.value)}
              placeholder="Bundle description..."
              className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
            />
            <div>
              <p className="text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Included Cosmetics
              </p>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {cosmetics.map((c) => {
                  const checked = bundleCosmeticIds.includes(c.id);
                  return (
                    <label
                      key={c.id}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1 text-xs dark:border-white/15 dark:bg-[#141416] dark:text-white"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setBundleCosmeticIds((prev) =>
                            checked ? prev.filter((id) => id !== c.id) : [...prev, c.id],
                          )
                        }
                      />
                      <span>{c.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602] dark:bg-white dark:text-black"
            >
              Save Cosmetic Bundle
            </button>
          </form>
        )}

        {bundles.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500 dark:text-[#A5A09B]">
            No cosmetic bundles configured yet.
          </p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            {bundles.map((b) => (
              <div
                key={b.id}
                className="flex items-start justify-between gap-2 rounded-lg border border-slate-900/10 bg-slate-50 p-3 text-xs dark:border-white/10 dark:bg-[#141416]"
              >
                <div>
                  <p className="font-bold text-slate-950 dark:text-white">{b.name}</p>
                  <p className="mt-0.5 text-[11px] text-slate-600 dark:text-[#A5A09B]">
                    {b.cosmeticIds.length} cosmetic{b.cosmeticIds.length === 1 ? '' : 's'} ·{' '}
                    {b.priceShards.toLocaleString()} Maple Shards
                    {b.priceUsdCents ? ` / $${(b.priceUsdCents / 100).toFixed(2)}` : ''}
                  </p>
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setBundleIdInput(b.id);
                      setBundleNameInput(b.name);
                      setBundleDescInput(b.description);
                      setBundleShardsInput(String(b.priceShards));
                      setBundleUsdInput(b.priceUsdCents ? (b.priceUsdCents / 100).toFixed(2) : '');
                      setBundleTebexInput(b.tebexPackageId ?? '');
                      setBundleCosmeticIds(b.cosmeticIds);
                      setBundleActiveInput(b.isActive);
                      setShowBundleForm(true);
                    }}
                    className="rounded border border-slate-900/12 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 dark:border-white/15 dark:bg-[#202024] dark:text-white"
                  >
                    Edit
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {inspectedStaffCape && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`3D preview of ${inspectedStaffCape.name}`}
          onClick={() => setInspectedStaffCape(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#16161B] text-white shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[#F09A5A]">
                  {COSMETIC_CATEGORY_LABELS[inspectedStaffCape.category] ??
                    inspectedStaffCape.category}
                  {inspectedStaffCape.isAnimated ? ' · Animated' : ' · Static'}
                </p>
                <h3 className="truncate font-display text-base font-bold text-white">
                  {inspectedStaffCape.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectedStaffCape(null)}
                aria-label="Close 3D preview"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/12 text-[#A5A09B] transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-y-auto p-4">
              {(() => {
                const inspectedSources = resolveStaffCapePreviewSources({
                  id: inspectedStaffCape.id,
                  isPublished: inspectedStaffCape.isPublished,
                  isAnimated: inspectedStaffCape.isAnimated,
                  animationSpriteUrl: inspectedStaffCape.animationSpriteUrl,
                  textureUrl: inspectedStaffCape.textureUrl,
                  thumbnailUrl: inspectedStaffCape.thumbnailUrl,
                  previewImageUrl:
                    inspectedStaffCape.previewImageUrl ?? inspectedStaffCape.previewUrl,
                  embeddedTextureSource: inspectedStaffCape.bbmodel.textures?.[0]?.source,
                });
                return (
                  <Cape3DViewer
                    src={inspectedSources.src}
                    fallbackSrcs={inspectedSources.fallbackSrcs}
                    title={inspectedStaffCape.name}
                    linkedMinecraft={verifiedLinkedMinecraft}
                    animationMetadata={inspectedStaffCape.animationMetadata ?? null}
                    initialAngle="back"
                    autoPlay={true}
                    showFlatSheetToggle={false}
                    showDiagnostics={true}
                  />
                );
              })()}
            </div>
          </div>
        </div>
      )}

      </>
      )}

      {editorTarget && (
        <CosmeticEditorModal
          mode={editorTarget.mode}
          initialCosmetic={editorTarget.cosmetic}
          onClose={() => setEditorTarget(null)}
          onSaved={async (_cosmetic, message, warnings) => {
            setEditorTarget(null);
            onFeedback({
              ok: true,
              text:
                warnings && warnings.length > 0
                  ? `${message} (${warnings.length} notice${warnings.length === 1 ? '' : 's'})`
                  : message,
            });
            await loadCosmetics();
          }}
        />
      )}

      {runtimeWorkspaceTarget && (
        <CosmeticRuntimePackageWorkspace
          cosmetic={runtimeWorkspaceTarget}
          onClose={() => setRuntimeWorkspaceTarget(null)}
          onNotice={onFeedback}
          onChanged={() => { void loadCosmetics(); }}
        />
      )}
    </div>
  );
}
