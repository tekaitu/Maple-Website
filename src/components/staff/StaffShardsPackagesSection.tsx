import {FormEvent, useCallback, useEffect, useState} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Coins,
  Eye,
  EyeOff,
  ImagePlus,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {mapleApiRequest} from '../../context/PlatformContext';
import {clearPublicStoreCosmeticsCache} from '../../lib/publicStoreCatalog';
import {
  isInternalPackageImageUrl,
  readAndOptimizePackageImage,
} from '../../lib/shardPackageImage';
import type {ShardPackageAdminDto} from '../../types/platform';
import {ShardsBundleArtwork} from '../store/ShardsBundleArtwork';

interface StaffShardsPackagesSectionProps {
  onFeedback: (feedback: {ok: boolean; text: string} | null) => void;
}

interface PackageDraft {
  id: string;
  isNew: boolean;
  name: string;
  description: string;
  shardsAmount: string;
  bonusShards: string;
  priceUsd: string;
  imageUrl: string;
  isFeatured: boolean;
  isPublished: boolean;
  sortOrder: string;
  tebexPackageId: string;
}

function emptyDraft(): PackageDraft {
  return {
    id: '',
    isNew: true,
    name: '',
    description: '',
    shardsAmount: '1000',
    bonusShards: '0',
    priceUsd: '5.00',
    imageUrl: '',
    isFeatured: false,
    isPublished: false,
    sortOrder: '50',
    tebexPackageId: '',
  };
}

function draftFromPackage(pkg: ShardPackageAdminDto): PackageDraft {
  return {
    id: pkg.id,
    isNew: false,
    name: pkg.name,
    description: pkg.description,
    shardsAmount: String(pkg.shardsAmount),
    bonusShards: String(pkg.bonusShards),
    priceUsd: (pkg.priceCents / 100).toFixed(2),
    imageUrl: pkg.imageUrl ?? '',
    isFeatured: pkg.isFeatured,
    isPublished: pkg.isPublished,
    sortOrder: String(pkg.sortOrder),
    tebexPackageId: pkg.tebexPackageId ?? '',
  };
}

function formatUsd(cents: number): string {
  return `$${(Math.max(0, cents) / 100).toFixed(2)}`;
}

export function StaffShardsPackagesSection({onFeedback}: StaffShardsPackagesSectionProps) {
  const [packages, setPackages] = useState<ShardPackageAdminDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [draft, setDraft] = useState<PackageDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [processingImage, setProcessingImage] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [uploadedImageLabel, setUploadedImageLabel] = useState<string | null>(null);

  const openDraft = (nextDraft: PackageDraft) => {
    setModalError(null);
    setProcessingImage(false);
    setUploadedImageLabel(
      nextDraft.imageUrl && isInternalPackageImageUrl(nextDraft.imageUrl)
        ? 'Custom uploaded image saved'
        : null,
    );
    setDraft(nextDraft);
  };

  const closeDraft = () => {
    if (saving) return;
    setModalError(null);
    setProcessingImage(false);
    setUploadedImageLabel(null);
    setDraft(null);
  };

  const loadPackages = useCallback(async () => {
    setLoading(true);
    try {
      const res = await mapleApiRequest<{packages?: ShardPackageAdminDto[]; error?: string}>(
        '/api/v1/staff/shards-packages',
      );
      if (res.ok && Array.isArray(res.data.packages)) {
        setPackages(res.data.packages);
      } else {
        onFeedback({ok: false, text: res.data.error ?? 'Unable to load shard packages.'});
      }
    } finally {
      setLoading(false);
    }
  }, [onFeedback]);

  useEffect(() => {
    void loadPackages();
  }, [loadPackages]);

  const handleImageFileChange = async (file: File | null) => {
    if (!file) return;
    setModalError(null);
    setProcessingImage(true);
    try {
      const prepared = await readAndOptimizePackageImage(file);
      setUploadedImageLabel(prepared.label);
      setDraft((prev) => (prev ? {...prev, imageUrl: prepared.dataUrl} : prev));
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Could not process the selected image file.';
      setModalError(message);
      onFeedback({ok: false, text: message});
    } finally {
      setProcessingImage(false);
    }
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft || saving || processingImage) return;

    const priceNum = Number.parseFloat(draft.priceUsd);
    const priceCents = Math.round(priceNum * 100);
    const shardsAmount = Math.trunc(Number(draft.shardsAmount));
    const bonusShards = Math.trunc(Number(draft.bonusShards || '0'));
    const sortOrder = Math.trunc(Number(draft.sortOrder || '50'));

    if (!draft.name.trim()) {
      setModalError('Package name is required.');
      return;
    }
    if (!Number.isFinite(priceCents) || priceCents < 1) {
      setModalError('Enter a valid USD price (at least $0.01).');
      return;
    }
    if (!Number.isFinite(shardsAmount) || shardsAmount <= 0) {
      setModalError('Enter a valid positive shard amount.');
      return;
    }

    setSaving(true);
    setModalError(null);
    onFeedback(null);
    try {
      const payload = {
        ...(draft.isNew && draft.id.trim() ? {id: draft.id.trim().toLowerCase()} : {}),
        name: draft.name.trim(),
        description: draft.description.trim(),
        shardsAmount,
        bonusShards: Number.isFinite(bonusShards) && bonusShards >= 0 ? bonusShards : 0,
        priceCents,
        imageUrl: draft.imageUrl.trim() ? draft.imageUrl.trim() : null,
        isFeatured: draft.isFeatured,
        isPublished: draft.isPublished,
        sortOrder: Number.isFinite(sortOrder) ? sortOrder : 50,
        tebexPackageId: draft.tebexPackageId.trim() || null,
      };
      const res = await mapleApiRequest<{package?: ShardPackageAdminDto; error?: string}>(
        draft.isNew
          ? '/api/v1/staff/shards-packages'
          : `/api/v1/staff/shards-packages/${encodeURIComponent(draft.id)}`,
        {
          method: draft.isNew ? 'POST' : 'PUT',
          body: JSON.stringify(payload),
        },
      );
      if (!res.ok || !res.data.package) {
        const message =
          res.status === 413
            ? 'Image payload is too large for the server. Please upload a smaller image.'
            : res.data.error ?? 'Failed to save shard package.';
        setModalError(message);
        onFeedback({ok: false, text: message});
        return;
      }
      clearPublicStoreCosmeticsCache();
      onFeedback({
        ok: true,
        text: `${draft.isNew ? 'Created' : 'Saved'} "${res.data.package.name}" (${
          res.data.package.isPublished ? 'Published' : 'Draft'
        }).`,
      });
      setModalError(null);
      setUploadedImageLabel(null);
      setDraft(null);
      await loadPackages();
    } catch {
      const message = 'Network error while saving shard package. Please retry with a smaller image.';
      setModalError(message);
      onFeedback({ok: false, text: message});
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePublish = async (pkg: ShardPackageAdminDto) => {
    setBusyId(pkg.id);
    onFeedback(null);
    try {
      const nextPub = !pkg.isPublished;
      const res = await mapleApiRequest<{package?: ShardPackageAdminDto; error?: string}>(
        `/api/v1/staff/shards-packages/${encodeURIComponent(pkg.id)}/publish`,
        {
          method: 'PATCH',
          body: JSON.stringify({isPublished: nextPub}),
        },
      );
      if (!res.ok || !res.data.package) {
        onFeedback({ok: false, text: res.data.error ?? 'Unable to update publish status.'});
        return;
      }
      clearPublicStoreCosmeticsCache();
      setPackages((prev) =>
        prev.map((item) => (item.id === pkg.id ? res.data.package! : item)),
      );
      onFeedback({
        ok: true,
        text: `"${pkg.name}" is now ${nextPub ? 'published to the live Store' : 'hidden as a draft'}.`,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (pkg: ShardPackageAdminDto) => {
    setBusyId(pkg.id);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{ok?: boolean; error?: string}>(
        `/api/v1/staff/shards-packages/${encodeURIComponent(pkg.id)}`,
        {method: 'DELETE'},
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Unable to delete shard package.'});
        return;
      }
      clearPublicStoreCosmeticsCache();
      setPackages((prev) => prev.filter((item) => item.id !== pkg.id));
      onFeedback({ok: true, text: `Deleted "${pkg.name}".`});
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="maple-dash-surface flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/80 bg-white/[0.97] p-4 ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]">
        <div>
          <h2 className="flex items-center gap-2 font-display text-sm font-extrabold text-slate-950 dark:text-white">
            <Coins className="h-4 w-4 text-[#E25303] dark:text-[#F09A5A]" />
            Shard Packages
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-[#A5A09B]">
            Edit shard amounts, bonus shards, pricing, artwork, and publish status. Published packages appear live on the Shards page and checkout.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadPackages()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#1F1F25] dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => openDraft(emptyDraft())}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#C74602]"
          >
            <Plus className="h-3.5 w-3.5" />
            New Package
          </button>
        </div>
      </div>

      {loading ? (
        <div className="maple-dash-surface flex items-center justify-center rounded-2xl border border-white/80 bg-white/[0.97] py-12 text-xs text-slate-500 ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:text-[#A5A09B] dark:ring-white/[0.04]">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Loading shard packages…
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {packages.map((pkg) => {
            const isBusy = busyId === pkg.id;
            return (
              <div
                key={pkg.id}
                className={`maple-dash-surface flex flex-col justify-between rounded-2xl border p-4 ring-1 transition-all ${
                  pkg.isPublished
                    ? 'border-white/80 bg-white/[0.97] ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]'
                    : 'border-dashed border-amber-500/40 bg-amber-50/55 ring-amber-500/10 dark:border-amber-400/35 dark:bg-amber-950/20 dark:ring-amber-400/10'
                }`}
              >
                <div>
                  <ShardsBundleArtwork
                    bundleId={pkg.id}
                    bundleName={pkg.name}
                    imageUrl={pkg.imageUrl}
                    aspectClassName="aspect-[16/10]"
                    className="mb-3"
                  />
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-bold text-slate-950 dark:text-white">
                        {pkg.name}
                      </h3>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-[#8E8882]">
                        {pkg.id}
                      </p>
                    </div>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        pkg.isPublished
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {pkg.isPublished ? 'Published' : 'Draft'}
                    </span>
                  </div>

                  <div className="mt-2 flex items-baseline justify-between gap-2">
                    <p className="font-mono text-lg font-extrabold text-slate-950 dark:text-white">
                      {pkg.totalShards.toLocaleString()}
                      <span className="ml-1 font-sans text-[11px] font-semibold text-slate-500">
                        Shards
                      </span>
                    </p>
                    <p className="font-mono text-sm font-bold text-[#E25303] dark:text-[#F09A5A]">
                      {formatUsd(pkg.priceCents)}
                    </p>
                  </div>
                  {pkg.bonusShards > 0 && (
                    <p className="mt-0.5 font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                      {pkg.shardsAmount.toLocaleString()} base + {pkg.bonusShards.toLocaleString()} bonus
                    </p>
                  )}
                  <p className="mt-1.5 line-clamp-2 text-xs text-slate-600 dark:text-[#A5A09B]">
                    {pkg.description || 'No description set.'}
                  </p>
                  {pkg.isFeatured && (
                    <p className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#E25303] dark:text-[#F09A5A]">
                      <Star className="h-3 w-3" />
                      Featured / Popular
                    </p>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-900/10 pt-3 dark:border-white/10">
                  <button
                    type="button"
                    onClick={() => openDraft(draftFromPackage(pkg))}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-white/15 dark:bg-[#141416] dark:text-white dark:hover:bg-[#202024]"
                  >
                    <Pencil className="h-3 w-3" />
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleTogglePublish(pkg)}
                    className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors disabled:opacity-60 ${
                      pkg.isPublished
                        ? 'border border-amber-500/30 bg-amber-500/10 text-amber-800 hover:bg-amber-500/20 dark:text-amber-300'
                        : 'bg-emerald-600 text-white hover:bg-emerald-700'
                    }`}
                  >
                    {pkg.isPublished ? (
                      <>
                        <EyeOff className="h-3 w-3" />
                        Unpublish
                      </>
                    ) : (
                      <>
                        <Eye className="h-3 w-3" />
                        Publish
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleDelete(pkg)}
                    aria-label={`Delete ${pkg.name}`}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-rose-500/25 text-rose-600 hover:bg-rose-500/10 disabled:opacity-50 dark:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {draft && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) closeDraft();
          }}
        >
          <form
            onSubmit={handleSave}
            className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-900/15 bg-white p-6 shadow-2xl dark:border-white/15 dark:bg-[#19191D]"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-900/10 pb-3 dark:border-white/10">
              <h3 className="font-display text-base font-extrabold text-slate-950 dark:text-white">
                {draft.isNew ? 'Create Shard Package' : `Edit ${draft.name}`}
              </h3>
              <button
                type="button"
                onClick={closeDraft}
                aria-label="Close editor"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-900/12 text-slate-600 hover:bg-slate-100 dark:border-white/15 dark:text-[#A5A09B] dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {modalError && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-400/30 dark:bg-rose-950/40 dark:text-rose-200"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{modalError}</span>
              </div>
            )}

            <div className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                    Package Image Preview
                  </label>
                  <div className="mt-1.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <ShardsBundleArtwork
                      bundleId={draft.id || 'preview'}
                      bundleName={draft.name || 'Package preview'}
                      imageUrl={draft.imageUrl || null}
                      aspectClassName="aspect-[16/10]"
                    />
                    <div className="flex flex-col justify-between gap-2">
                      <label className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-900/15 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-white/15 dark:bg-[#141416] dark:text-white dark:hover:bg-[#202024] ${processingImage ? 'cursor-wait opacity-60' : 'cursor-pointer'}`}>
                        {processingImage ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ImagePlus className="h-3.5 w-3.5" />
                        )}
                        {processingImage ? 'Processing Image…' : 'Upload Image (PNG/JPG/WEBP)'}
                        <input
                          type="file"
                          disabled={processingImage || saving}
                          accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                          className="hidden"
                          onChange={(e) => {
                            const selected = e.target.files?.[0] ?? null;
                            e.target.value = '';
                            void handleImageFileChange(selected);
                          }}
                        />
                      </label>
                      <input
                        type="text"
                        value={
                          draft.imageUrl.startsWith('data:') || isInternalPackageImageUrl(draft.imageUrl)
                            ? ''
                            : draft.imageUrl
                        }
                        onChange={(e) => {
                          setModalError(null);
                          setUploadedImageLabel(null);
                          setDraft({...draft, imageUrl: e.target.value});
                        }}
                        placeholder="Or paste https:// image URL"
                        className="w-full rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                      />
                      {uploadedImageLabel && (
                        <p className="truncate text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                          {uploadedImageLabel}
                        </p>
                      )}
                      {draft.imageUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            setModalError(null);
                            setUploadedImageLabel(null);
                            setDraft({...draft, imageUrl: ''});
                          }}
                          className="self-start text-[11px] font-semibold text-rose-600 hover:underline dark:text-rose-400"
                        >
                          Reset to default artwork
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {draft.isNew && (
                  <div className="sm:col-span-2">
                    <label className="text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                      Package ID (optional slug)
                    </label>
                    <input
                      type="text"
                      value={draft.id}
                      onChange={(e) => setDraft({...draft, id: e.target.value})}
                      placeholder="e.g. bundle-25000"
                      className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 font-mono text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                    />
                  </div>
                )}

                <div className="sm:col-span-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                    Package Name
                  </label>
                  <input
                    type="text"
                    required
                    value={draft.name}
                    onChange={(e) => setDraft({...draft, name: e.target.value})}
                    placeholder="e.g. 6,000 Shards Pack"
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                    Price (USD)
                  </label>
                  <input
                    type="number"
                    required
                    step="0.01"
                    min="0.01"
                    value={draft.priceUsd}
                    onChange={(e) => setDraft({...draft, priceUsd: e.target.value})}
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 font-mono text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                    Shard Amount
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    step="1"
                    value={draft.shardsAmount}
                    onChange={(e) => setDraft({...draft, shardsAmount: e.target.value})}
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 font-mono text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                    Bonus Shards
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={draft.bonusShards}
                    onChange={(e) => setDraft({...draft, bonusShards: e.target.value})}
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 font-mono text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                    Sort Order
                  </label>
                  <input
                    type="number"
                    step="1"
                    value={draft.sortOrder}
                    onChange={(e) => setDraft({...draft, sortOrder: e.target.value})}
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 font-mono text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                    Description
                  </label>
                  <textarea
                    rows={2}
                    value={draft.description}
                    onChange={(e) => setDraft({...draft, description: e.target.value})}
                    placeholder="Shown on the Shards store card"
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                    Tebex Package ID (optional override)
                  </label>
                  <input
                    type="text"
                    value={draft.tebexPackageId}
                    onChange={(e) => setDraft({...draft, tebexPackageId: e.target.value})}
                    placeholder="Leave empty to use server environment mapping"
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 font-mono text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-5 sm:col-span-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800 dark:text-[#D2CCC6]">
                    <input
                      type="checkbox"
                      checked={draft.isFeatured}
                      onChange={(e) => setDraft({...draft, isFeatured: e.target.checked})}
                      className="h-4 w-4 rounded accent-[#E25303]"
                    />
                    Featured / Popular badge
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800 dark:text-[#D2CCC6]">
                    <input
                      type="checkbox"
                      checked={draft.isPublished}
                      onChange={(e) => setDraft({...draft, isPublished: e.target.checked})}
                      className="h-4 w-4 rounded accent-emerald-600"
                    />
                    Published on live Store
                  </label>
                </div>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2 border-t border-slate-900/10 pt-4 dark:border-white/10">
              <button
                type="button"
                disabled={saving}
                onClick={closeDraft}
                className="rounded-lg border border-slate-900/12 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:text-[#D2CCC6] dark:hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || processingImage}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-60"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                {processingImage ? 'Processing Image…' : draft.isPublished ? 'Save & Publish' : 'Save Draft'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
