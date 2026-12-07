import {FormEvent, useCallback, useEffect, useState} from 'react';
import {
  Box,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  Plus,
  Power,
  Sparkles,
  Trash2,
  Upload,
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
import {mapleApiRequest, usePlatform} from '../../context/PlatformContext';
import type {MapleUserRole} from '../../types/platform';
import {BbmodelViewer} from '../BbmodelViewer';
import {MapleShardIcon} from '../MapleShardIcon';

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
  const {capabilities, refreshSession} = usePlatform();
  const [cosmetics, setCosmetics] = useState<StoreCosmeticDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [togglingBeta, setTogglingBeta] = useState(false);

  const cosmeticsSectionState = capabilities.featureFlags?.beta_cosmetics_showcase;
  const cosmeticsSectionEnabled = cosmeticsSectionState ? cosmeticsSectionState.enabled : true;
  const cosmeticsSectionIsBeta = Boolean(cosmeticsSectionState?.isBeta);
  const canToggleBeta = actorRole === 'admin' || actorRole === 'staff';

  // Upload / Edit Form State
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [categoryInput, setCategoryInput] = useState<CosmeticCategory>('cloaks');
  const [priceShardsInput, setPriceShardsInput] = useState('1000');
  const [priceUsdInput, setPriceUsdInput] = useState('');
  const [compatibilityInput, setCompatibilityInput] = useState('1.8.9 – 1.21.4+');
  const [descriptionInput, setDescriptionInput] = useState('');
  const [tebexIdInput, setTebexIdInput] = useState('');
  const [sortOrderInput, setSortOrderInput] = useState('50');
  const [isPublishedInput, setIsPublishedInput] = useState(true);

  const [bbmodelFilename, setBbmodelFilename] = useState('');
  const [parsedModel, setParsedModel] = useState<NormalizedBbmodel | null>(null);
  const [modelSummary, setModelSummary] = useState<BbmodelSummary | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const loadCosmetics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await mapleApiRequest<{cosmetics: StoreCosmeticDto[]}>(
        '/api/v1/staff/cosmetics',
      );
      if (res.ok) {
        setCosmetics(res.data.cosmetics ?? []);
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
    setPriceUsdInput('');
    setCompatibilityInput('1.8.9 – 1.21.4+');
    setDescriptionInput('');
    setTebexIdInput('');
    setSortOrderInput('50');
    setIsPublishedInput(true);
    setBbmodelFilename('');
    setParsedModel(null);
    setModelSummary(null);
    setModelError(null);
  };

  const startEdit = (cosmetic: StoreCosmeticDto) => {
    setEditingId(cosmetic.id);
    setNameInput(cosmetic.name);
    setCategoryInput(cosmetic.category);
    setPriceShardsInput(String(cosmetic.priceShards));
    setPriceUsdInput(
      cosmetic.priceUsdCents !== null ? (cosmetic.priceUsdCents / 100).toFixed(2) : '',
    );
    setCompatibilityInput(cosmetic.compatibility);
    setDescriptionInput(cosmetic.description);
    setTebexIdInput(cosmetic.tebexPackageId ?? '');
    setSortOrderInput(String(cosmetic.sortOrder));
    setIsPublishedInput(cosmetic.isPublished);
    setBbmodelFilename(cosmetic.bbmodelFilename);
    const recheck = parseAndValidateBbmodel(cosmetic.bbmodel);
    if (recheck.ok) {
      setParsedModel(recheck.model);
      setModelSummary(recheck.summary);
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

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!parsedModel) {
      setModelError('Upload a valid Blockbench .bbmodel file before saving.');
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

      const payload = {
        name: nameInput.trim(),
        category: categoryInput,
        description: descriptionInput.trim(),
        priceShards: Math.max(0, Math.round(Number(priceShardsInput) || 0)),
        priceUsdCents,
        compatibility: compatibilityInput.trim() || '1.8.9 – 1.21.4+',
        tebexPackageId: tebexIdInput.trim() || null,
        sortOrder: Math.max(0, Math.round(Number(sortOrderInput) || 50)),
        isPublished: isPublishedInput,
        bbmodel: parsedModel,
        bbmodelFilename: bbmodelFilename || 'cosmetic.bbmodel',
      };

      const url = editingId
        ? `/api/v1/staff/cosmetics/${encodeURIComponent(editingId)}`
        : '/api/v1/staff/cosmetics';
      const method = editingId ? 'PATCH' : 'POST';

      const res = await mapleApiRequest<{cosmetic?: StoreCosmeticDto}>(url, {
        method,
        body: JSON.stringify(payload),
      });

      if (!res.ok || !res.data.cosmetic) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not save .bbmodel cosmetic.'});
        return;
      }

      onFeedback({
        ok: true,
        text: editingId
          ? `Updated ${res.data.cosmetic.name} in the Store.`
          : `Uploaded & published ${res.data.cosmetic.name} (.bbmodel) to the Store.`,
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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E25303]/25 bg-white/95 p-4 dark:border-white/12 dark:bg-[#2E1001]/90">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FFF3EC] text-[#E25303] dark:bg-[#160701] dark:text-[#F09A5A]">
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
                    : 'bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-[#C99B83]'
                }`}
              >
                {cosmeticsSectionEnabled ? 'Active in Store' : 'Hidden'}
              </span>
              {cosmeticsSectionIsBeta && (
                <span className="rounded-md border border-[#E25303]/30 bg-[#FFF3EC] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[#C74602] dark:border-[#F09A5A]/35 dark:bg-[#160701] dark:text-[#F09A5A]">
                  Beta
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-slate-600 dark:text-[#E8C5B3]">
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
              className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-white/15 dark:bg-[#160701] dark:text-[#F4D9CA]"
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-extrabold text-slate-950 dark:text-white">
            Store Cosmetics
          </h2>
          <p className="text-xs text-slate-600 dark:text-[#E8C5B3]">
            Upload cosmetic <code className="font-mono">.bbmodel</code> assets, preview their real
            colors live, and set the Maple Leaf&apos;s price &amp; description shown in the Store.
          </p>
        </div>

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

      {/* Upload / Edit .bbmodel Form */}
      {showForm && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="grid grid-cols-1 gap-5 rounded-xl border border-[#E25303]/30 bg-white p-5 lg:grid-cols-12 dark:border-white/15 dark:bg-[#2E1001]"
        >
          <div className="space-y-3 lg:col-span-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wide text-[#E25303] dark:text-[#FFB58A]">
                Cosmetic Preview
              </span>
              {bbmodelFilename && (
                <span className="font-mono text-[11px] text-slate-500 dark:text-[#C99B83]">
                  {bbmodelFilename}
                </span>
              )}
            </div>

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
                  ? 'border-[#E25303] bg-slate-200 dark:border-[#FFB58A] dark:bg-[#24242b]'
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

            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[#E25303]/45 bg-[#FFF7F2] px-4 py-2.5 text-xs font-bold text-[#E25303] transition-colors hover:bg-[#FFEFE5] dark:border-[#FF8A47]/45 dark:bg-[#190903] dark:text-[#FFB58A]">
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>{parsedModel ? 'Replace .bbmodel File' : 'Choose .bbmodel File'}</span>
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

            {modelSummary && (
              <p className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                Validated .bbmodel: {modelSummary.cubeCount}{' '}
                {modelSummary.cubeCount === 1 ? 'element' : 'elements'} ·{' '}
                {modelSummary.textureCount}{' '}
                {modelSummary.textureCount === 1 ? 'texture' : 'textures'} · UV{' '}
                {modelSummary.resolution.width}x{modelSummary.resolution.height}
              </p>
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
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                  Cosmetic Name
                </label>
                <input
                  required
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Cosmetic display name"
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                  Category
                </label>
                <select
                  value={categoryInput}
                  onChange={(e) => setCategoryInput(e.target.value as CosmeticCategory)}
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                >
                  {(Object.keys(COSMETIC_CATEGORY_LABELS) as CosmeticCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {COSMETIC_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                  Price (Maple Leaf&apos;s)
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  value={priceShardsInput}
                  onChange={(e) => setPriceShardsInput(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                  Optional Reference Price (USD $)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={priceUsdInput}
                  onChange={(e) => setPriceUsdInput(e.target.value)}
                  placeholder="Optional (e.g. 9.99)"
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                  Compatibility
                </label>
                <input
                  value={compatibilityInput}
                  onChange={(e) => setCompatibilityInput(e.target.value)}
                  placeholder="1.8.9 – 1.21.4+"
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                  Display Order
                </label>
                <input
                  type="number"
                  min={0}
                  value={sortOrderInput}
                  onChange={(e) => setSortOrderInput(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                Store Description
              </label>
              <textarea
                required
                rows={3}
                value={descriptionInput}
                onChange={(e) => setDescriptionInput(e.target.value)}
                placeholder="Describe this cosmetic, its animations, and visual style for players..."
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#F4D9CA]">
                <input
                  type="checkbox"
                  checked={isPublishedInput}
                  onChange={(e) => setIsPublishedInput(e.target.checked)}
                />
                <span>Published on public /store showcase</span>
              </label>

              <button
                type="submit"
                disabled={busy || !parsedModel}
                className="rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
              >
                {busy
                  ? 'Saving…'
                  : editingId
                    ? 'Save Cosmetic Changes'
                    : 'Upload & Publish Cosmetic'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Cosmetics Catalog List */}
      {loading ? (
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-8 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#2E1001]/90 dark:text-[#C99B83]">
          Loading store cosmetics…
        </div>
      ) : cosmetics.length === 0 ? (
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-8 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#2E1001]/90 dark:text-[#C99B83]">
          No cosmetics uploaded yet. Click &ldquo;Upload Cosmetic&rdquo; to add one.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {cosmetics.map((cos) => (
            <div
              key={cos.id}
              className="flex flex-col justify-between overflow-hidden rounded-xl border border-slate-900/10 bg-white/95 dark:border-white/12 dark:bg-[#2E1001]/90"
            >
              <div>
                <div className="relative border-b border-slate-900/10 bg-gradient-to-b from-slate-100 to-slate-200 dark:border-white/10 dark:from-[#1f1f24] dark:to-[#131317]">
                  <BbmodelViewer
                    model={cos.bbmodel}
                    title={cos.name}
                    interactive={true}
                    autoRotate={false}
                    className="h-44 w-full"
                  />
                  <span
                    className={`absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                      cos.isPublished
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-700 text-white'
                    }`}
                  >
                    {cos.isPublished ? (
                      <>
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        <span>Live</span>
                      </>
                    ) : (
                      <span>Draft</span>
                    )}
                  </span>
                </div>

                <div className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wide text-[#E25303] dark:text-[#FFB58A]">
                        {COSMETIC_CATEGORY_LABELS[cos.category]}
                      </p>
                      <h3 className="font-display text-sm font-extrabold text-slate-950 dark:text-white">
                        {cos.name}
                      </h3>
                    </div>
                    <span className="font-mono text-[11px] font-bold text-[#E25303] dark:text-amber-300">
                      <MapleShardIcon className="mr-1 inline h-3.5 w-3.5" />
                      {cos.priceShards.toLocaleString()}
                    </span>
                  </div>

                  <p className="mt-1.5 line-clamp-2 text-xs text-slate-600 dark:text-[#E8C5B3]">
                    {cos.description}
                  </p>
                  <p className="mt-2 font-mono text-[10px] text-slate-500 dark:text-[#C99B83]">
                    {cos.bbmodelFilename} · {cos.cubeCount} cubes
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-slate-900/10 px-4 py-2.5 dark:border-white/10">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleTogglePublished(cos)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-white/15 dark:bg-[#160701] dark:text-[#F4D9CA]"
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

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => startEdit(cos)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#E25303] dark:border-white/15 dark:bg-[#240B03] dark:text-white"
                  >
                    <Edit3 className="h-3 w-3" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Delete ${cos.name}`}
                    onClick={() => void handleDelete(cos)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-300"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
