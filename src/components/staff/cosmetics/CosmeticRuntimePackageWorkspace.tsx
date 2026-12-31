import {useEffect, useMemo, useState} from 'react';
import {AlertTriangle, CheckCircle2, Clock3, GitCompareArrows, History, PackageCheck, RotateCcw, Save, ShieldCheck, X} from 'lucide-react';
import {compareRuntimePackageVersions, defaultCosmeticRuntimeDraftConfig, runtimeDraftTypeMapping, type CosmeticRuntimeDraftConfig} from '../../../../shared/cosmeticPackageDraft';
import type {StoreCosmeticDto} from '../../../../shared/bbmodel';
import {mapleApiRequest} from '../../../context/PlatformContext';

interface VersionRow {
  cosmeticId: string;
  packageVersion: string;
  schemaVersion: number;
  packageSha256: string;
  sourceSha256: string;
  createdAtIso: string;
  active: boolean;
  createdByUserId: string | null;
  createdByHandle: string | null;
}

interface SourceAssetRow {id: string; filename: string; sha256: string; byteLength: number; createdAtIso: string}
interface PackageEvent {id: string; eventType: 'published' | 'rollback'; packageVersion: string; previousPackageVersion: string | null; actorUserId: string | null; actorHandle: string | null; createdAtIso: string}
interface PackageDetails {
  package: Record<string, unknown>;
  packageSha256: string;
  createdAtIso: string;
  createdByHandle: string | null;
  validationStatus: 'valid' | 'invalid';
  validationIssues: string[];
  assets: Array<{id: string; role: string; contentType: string; byteLength: number; sha256: string; availability: 'available' | 'missing' | 'unverified'}>;
}
interface WorkspaceResponse {
  draft: {draft: CosmeticRuntimeDraftConfig; updatedAtIso: string; updatedByHandle: string | null} | null;
  sourceAssets: SourceAssetRow[];
  versions: VersionRow[];
  events: PackageEvent[];
}

interface CosmeticRuntimePackageWorkspaceProps {
  cosmetic: StoreCosmeticDto;
  onClose: () => void;
  onNotice: (notice: {ok: boolean; text: string}) => void;
  onChanged: () => void;
}

const label = 'block text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]';
const inputClass = 'mt-1 w-full rounded-lg border border-slate-900/15 bg-white px-2.5 py-2 text-xs text-slate-900 dark:border-white/15 dark:bg-[#141416] dark:text-white';
const vectorLabels = ['X', 'Y', 'Z'] as const;

export function CosmeticRuntimePackageWorkspace({cosmetic, onClose, onNotice, onChanged}: CosmeticRuntimePackageWorkspaceProps) {
  const mapping = runtimeDraftTypeMapping(cosmetic.category);
  const [workspace, setWorkspace] = useState<WorkspaceResponse | null>(null);
  const [draft, setDraft] = useState<CosmeticRuntimeDraftConfig | null>(null);
  const [selectedVersion, setSelectedVersion] = useState<string | null>(null);
  const [details, setDetails] = useState<PackageDetails | null>(null);
  const [compareVersion, setCompareVersion] = useState('');
  const [compareDetails, setCompareDetails] = useState<PackageDetails | null>(null);
  const [compilerResult, setCompilerResult] = useState<{modelSha256: string; textureSha256: string; compilerVersion: number} | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const refresh = async (preserveDraft = true) => {
    setLoading(true);
    try {
      const response = await mapleApiRequest<WorkspaceResponse>(`/api/v1/staff/cosmetics/${encodeURIComponent(cosmetic.id)}/runtime-packages/workspace`);
      if (!response.ok) {
        onNotice({ok: false, text: response.data.error ?? 'Could not load the runtime package workspace.'});
        return;
      }
      setWorkspace(response.data);
      if (!preserveDraft || !draft) {
        const saved = response.data.draft?.draft;
        const firstSource = response.data.sourceAssets[0]?.id ?? '';
        setDraft(saved ?? defaultCosmeticRuntimeDraftConfig(cosmetic.category, firstSource));
      }
      setSelectedVersion((current) => current && response.data.versions.some((v) => v.packageVersion === current)
        ? current
        : response.data.versions.find((v) => v.active)?.packageVersion ?? response.data.versions[0]?.packageVersion ?? null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void refresh(false); }, [cosmetic.id]);

  useEffect(() => {
    if (!selectedVersion) { setDetails(null); return; }
    let cancelled = false;
    void (async () => {
      const response = await mapleApiRequest<{version: PackageDetails}>(
        `/api/v1/staff/cosmetics/${encodeURIComponent(cosmetic.id)}/runtime-packages/versions/${encodeURIComponent(selectedVersion)}`,
      );
      if (!cancelled && response.ok) setDetails(response.data.version);
    })();
    return () => { cancelled = true; };
  }, [cosmetic.id, selectedVersion, workspace?.versions.length]);

  useEffect(() => {
    if (!compareVersion || compareVersion === selectedVersion) { setCompareDetails(null); return; }
    let cancelled = false;
    void (async () => {
      const response = await mapleApiRequest<{version: PackageDetails}>(
        `/api/v1/staff/cosmetics/${encodeURIComponent(cosmetic.id)}/runtime-packages/versions/${encodeURIComponent(compareVersion)}`,
      );
      if (!cancelled && response.ok) setCompareDetails(response.data.version);
    })();
    return () => { cancelled = true; };
  }, [cosmetic.id, compareVersion, selectedVersion]);

  const differences = useMemo(() => {
    if (!details || !compareDetails) return [];
    const left = details.package as Record<string, unknown>;
    const right = compareDetails.package as Record<string, unknown>;
    return compareRuntimePackageVersions(left, right).map((difference) => ({
      key: difference.key,
      selected: JSON.stringify(difference.selected),
      compared: JSON.stringify(difference.compared),
    }));
  }, [details, compareDetails]);

  const updateVector = (key: 'position' | 'rotationDegrees' | 'scale', index: number, value: string) => {
    if (!draft) return;
    const parsed = Number(value);
    const next = [...draft[key]] as [number, number, number];
    next[index] = Number.isFinite(parsed) ? parsed : 0;
    setDraft({...draft, [key]: next});
    setCompilerResult(null);
  };

  const saveDraft = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const response = await mapleApiRequest<{draft: CosmeticRuntimeDraftConfig}>(
        `/api/v1/staff/cosmetics/${encodeURIComponent(cosmetic.id)}/runtime-packages/draft`,
        {
        method: 'PUT',
        body: JSON.stringify({draft}),
        },
      );
      if (!response.ok) { onNotice({ok: false, text: response.data.error ?? 'Could not save package draft.'}); return; }
      setDraft(response.data.draft);
      onNotice({ok: true, text: 'Runtime package draft saved.'});
      await refresh(true);
    } finally { setBusy(false); }
  };

  const previewCompile = async () => {
    if (!draft) return;
    setBusy(true);
    setCompilerResult(null);
    try {
      const response = await mapleApiRequest<{modelSha256: string; textureSha256: string; compilerVersion: number}>(
        `/api/v1/staff/cosmetics/${encodeURIComponent(cosmetic.id)}/runtime-packages/preview`,
        {
        method: 'POST',
        body: JSON.stringify({draft}),
        },
      );
      if (!response.ok) { onNotice({ok: false, text: response.data.error ?? 'Maple-UI preview compilation failed.'}); return; }
      setCompilerResult(response.data);
      onNotice({ok: true, text: 'The pinned Maple-UI compiler accepted this draft. No R2 assets were uploaded.'});
    } finally { setBusy(false); }
  };

  const publish = async () => {
    if (!draft || !window.confirm(`Publish a new immutable Maple-UI runtime package version for ${cosmetic.name}?`)) return;
    setBusy(true);
    try {
      const response = await mapleApiRequest<{version: VersionRow}>(
        `/api/v1/staff/cosmetics/${encodeURIComponent(cosmetic.id)}/runtime-packages/publish-draft`,
        {
        method: 'POST',
        body: JSON.stringify({draft}),
        },
      );
      if (!response.ok) { onNotice({ok: false, text: response.data.error ?? 'Could not publish package.'}); return; }
      onNotice({ok: true, text: `Published immutable package ${response.data.version.packageVersion}.`});
      setCompilerResult(null);
      await refresh(true);
      onChanged();
    } finally { setBusy(false); }
  };

  const rollback = async (version: VersionRow) => {
    if (version.active || !window.confirm(`Make package ${version.packageVersion} active? Its immutable history will be kept.`)) return;
    setBusy(true);
    try {
      const response = await mapleApiRequest<{ok: true}>(
        `/api/v1/staff/cosmetics/${encodeURIComponent(cosmetic.id)}/runtime-packages/${encodeURIComponent(version.packageVersion)}/rollback`,
        {
        method: 'POST',
        body: JSON.stringify({}),
        },
      );
      if (!response.ok) { onNotice({ok: false, text: response.data.error ?? 'Could not roll back package.'}); return; }
      onNotice({ok: true, text: `Activated ${version.packageVersion}. The prior package versions remain in history.`});
      await refresh(true);
      onChanged();
    } finally { setBusy(false); }
  };

  const selectedRow = workspace?.versions.find((item) => item.packageVersion === selectedVersion) ?? null;
  const sourceAssetMissing = Boolean(draft?.sourceAssetId && workspace && !workspace.sourceAssets.some((asset) => asset.id === draft.sourceAssetId));

  return (
    <div className="fixed inset-0 z-[90] flex items-stretch justify-center bg-black/70 p-2 backdrop-blur-sm sm:p-5" role="dialog" aria-modal="true" aria-label={`${cosmetic.name} runtime package workspace`}>
      <div className="flex max-h-full w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-900/10 bg-[#F8F7F4] shadow-2xl dark:border-white/15 dark:bg-[#17171B]">
        <header className="flex items-start justify-between gap-4 border-b border-slate-900/10 bg-white px-5 py-4 dark:border-white/10 dark:bg-[#1D1D22]">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#E25303]">Runtime package workspace</p>
            <h2 className="mt-1 font-display text-lg font-extrabold text-slate-950 dark:text-white">{cosmetic.name}</h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-[#A5A09B]">Immutable Maple-UI v1 packages · category {cosmetic.category}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close package workspace" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:text-[#A5A09B] dark:hover:bg-white/10"><X className="h-4 w-4" /></button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          {loading && <p className="rounded-lg bg-white p-4 text-xs text-slate-600 dark:bg-[#202025] dark:text-[#A5A09B]">Loading package history and assets…</p>}
          {!loading && !mapping && (
            <div className="mb-4 flex gap-2 rounded-xl border border-amber-500/30 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/25 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p><strong>No package editor for this type yet.</strong> Pinned Maple-UI v1 is verified for static attachments only. This workspace keeps existing package history inspectable, but does not invent nametag presentation or pet following behavior.</p>
            </div>
          )}
          {mapping?.limitation && (
            <div className="mb-4 flex gap-2 rounded-xl border border-amber-500/30 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/25 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><p>{mapping.limitation}</p>
            </div>
          )}

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(360px,0.85fr)]">
            <section className="space-y-4">
              <div className="rounded-xl border border-slate-900/10 bg-white p-4 dark:border-white/10 dark:bg-[#202025]">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-950 dark:text-white">Type-aware static attachment</h3>
                    <p className="mt-1 text-[11px] text-slate-600 dark:text-[#A5A09B]">One compiled model and one atlas. Classic and Slim use the same model in the pinned contract.</p>
                  </div>
                  <span className="rounded-md bg-sky-600/10 px-2 py-1 text-[10px] font-bold text-sky-700 dark:text-sky-300">Maple-UI v1</span>
                </div>
                {mapping && draft && (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <label className={label}>Blockbench source
                      <select className={inputClass} value={draft.sourceAssetId} onChange={(event) => { setDraft({...draft, sourceAssetId: event.target.value}); setCompilerResult(null); }}>
                        <option value="">Choose tracked source…</option>
                        {workspace?.sourceAssets.map((asset) => <option key={asset.id} value={asset.id}>{asset.filename} · {asset.byteLength.toLocaleString()} bytes</option>)}
                      </select>
                    </label>
                    <div className={label}>Resolved attachment
                      <div className="mt-1 rounded-lg border border-slate-900/10 bg-slate-50 px-2.5 py-2 text-xs font-semibold normal-case text-slate-800 dark:border-white/10 dark:bg-[#17171B] dark:text-[#D2CCC6]">{mapping.packageCategory} / {mapping.subcategory} · anchor {mapping.anchor}</div>
                    </div>
                    {(['position', 'rotationDegrees', 'scale'] as const).map((key) => (
                      <fieldset key={key} className="rounded-lg border border-slate-900/10 p-2.5 dark:border-white/10">
                        <legend className="px-1 text-[10px] font-bold uppercase text-slate-500 dark:text-[#A5A09B]">{key === 'rotationDegrees' ? 'Rotation (degrees)' : key}</legend>
                        <div className="grid grid-cols-3 gap-2">
                          {vectorLabels.map((axis, index) => <label key={axis} className="text-[9px] font-semibold text-slate-500 dark:text-[#A5A09B]">{axis}<input className={inputClass} type="number" step="0.1" value={draft[key][index]} onChange={(event) => updateVector(key, index, event.target.value)} /></label>)}
                        </div>
                      </fieldset>
                    ))}
                    <div className="space-y-3">
                      <label className={label}>Render layer
                        <select className={inputClass} value={draft.renderLayer} onChange={(event) => { setDraft({...draft, renderLayer: event.target.value as CosmeticRuntimeDraftConfig['renderLayer']}); setCompilerResult(null); }}>
                          <option value="opaque">Opaque</option><option value="cutout">Cutout</option><option value="translucent">Translucent</option><option value="emissive">Emissive</option>
                        </select>
                      </label>
                      <label className={label}>Armor presentation
                        <select className={inputClass} value={draft.armorPolicy} onChange={(event) => { setDraft({...draft, armorPolicy: event.target.value as CosmeticRuntimeDraftConfig['armorPolicy']}); setCompilerResult(null); }}>
                          <option value="allow_under_armor">Allow under armor</option><option value="draw_over_armor">Draw over armor</option><option value="hide_when_armor">Hide when armor is worn</option>
                        </select>
                      </label>
                    </div>
                  </div>
                )}
                {mapping && sourceAssetMissing && <p className="mt-3 text-[11px] font-semibold text-amber-700 dark:text-amber-300">The saved source is no longer listed as a tracked Blockbench JSON object. Choose an available source before compiling.</p>}
                {mapping && workspace?.sourceAssets.length === 0 && <p className="mt-3 text-[11px] text-amber-700 dark:text-amber-300">No tracked Blockbench JSON sources were found. Existing compiled Maple model objects are intentionally excluded as compiler input.</p>}
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" disabled={busy || !mapping || !draft} onClick={() => void saveDraft()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/15 bg-white px-3 py-2 text-[11px] font-bold text-slate-700 disabled:opacity-50 dark:border-white/15 dark:bg-[#17171B] dark:text-white"><Save className="h-3.5 w-3.5" />Save draft</button>
                  <button type="button" disabled={busy || !mapping || !draft || sourceAssetMissing || !draft.sourceAssetId} onClick={() => void previewCompile()} className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3 py-2 text-[11px] font-bold text-white disabled:opacity-50"><ShieldCheck className="h-3.5 w-3.5" />{busy ? 'Working…' : 'Compile & validate'}</button>
                  <button type="button" disabled={busy || !mapping || !draft || !compilerResult} onClick={() => void publish()} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600/25 bg-emerald-600 px-3 py-2 text-[11px] font-bold text-white disabled:opacity-50"><PackageCheck className="h-3.5 w-3.5" />Publish immutable version</button>
                </div>
                <p className="mt-3 text-[10px] leading-relaxed text-slate-500 dark:text-[#A5A09B]">The compiler check uses the pinned Maple-UI executable and checks package v1 fields. Website has no Maple-UI renderer, so this screen cannot show a runtime-exact image. Existing player preview uses Blockbench geometry as an approximation and does not prove attachment/render behavior.</p>
                {compilerResult && <div className="mt-3 rounded-lg border border-emerald-500/25 bg-emerald-50 p-3 text-[10px] text-emerald-900 dark:bg-emerald-950/25 dark:text-emerald-200"><p className="font-bold"><CheckCircle2 className="mr-1 inline h-3.5 w-3.5" />Maple-UI compiler v{compilerResult.compilerVersion} validation passed</p><p className="mt-1 font-mono break-all">Model SHA-256: {compilerResult.modelSha256}</p><p className="mt-1 font-mono break-all">Texture SHA-256: {compilerResult.textureSha256}</p><p className="mt-1">No R2 objects were uploaded during this preview check.</p></div>}
              </div>

              <div className="rounded-xl border border-slate-900/10 bg-white p-4 dark:border-white/10 dark:bg-[#202025]">
                <div className="mb-3 flex items-center gap-2"><History className="h-4 w-4 text-[#E25303]" /><h3 className="text-sm font-bold text-slate-950 dark:text-white">Publishing history</h3></div>
                {workspace?.events.length ? <div className="space-y-2">{workspace.events.map((event) => <div key={event.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[10px] dark:bg-[#17171B]"><span className="font-bold text-slate-800 dark:text-[#D2CCC6]">{event.eventType === 'rollback' ? 'Rollback' : 'Published'} · <span className="font-mono">{event.packageVersion}</span></span><span className="text-slate-500 dark:text-[#A5A09B]">{event.actorHandle ?? (event.actorUserId ? `User ${event.actorUserId}` : 'Unknown administrator')} · {new Date(event.createdAtIso).toLocaleString()}</span></div>)}</div> : <p className="text-xs text-slate-500 dark:text-[#A5A09B]">No package publication or rollback events yet.</p>}
              </div>
            </section>

            <section className="space-y-4">
              <div className="rounded-xl border border-slate-900/10 bg-white p-4 dark:border-white/10 dark:bg-[#202025]">
                <h3 className="text-sm font-bold text-slate-950 dark:text-white">Published versions</h3>
                {!workspace?.versions.length ? <p className="mt-2 text-xs text-slate-500 dark:text-[#A5A09B]">No immutable runtime package versions have been published.</p> : <div className="mt-3 space-y-2">{workspace.versions.map((version) => <button key={version.packageVersion} type="button" onClick={() => setSelectedVersion(version.packageVersion)} className={`w-full rounded-lg border p-2.5 text-left ${version.packageVersion === selectedVersion ? 'border-[#E25303]/50 bg-[#FFF3EC] dark:bg-[#2a1e18]' : 'border-slate-900/10 bg-slate-50 dark:border-white/10 dark:bg-[#17171B]'}`}><div className="flex items-center justify-between gap-2"><span className="truncate font-mono text-[10px] font-bold text-slate-800 dark:text-[#D2CCC6]">{version.packageVersion}</span>{version.active && <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[9px] font-bold text-white">ACTIVE</span>}</div><p className="mt-1 text-[10px] text-slate-500 dark:text-[#A5A09B]">{version.createdByHandle ?? (version.createdByUserId ? `User ${version.createdByUserId}` : 'Unknown administrator')} · {new Date(version.createdAtIso).toLocaleString()}</p><p className="mt-1 truncate font-mono text-[9px] text-slate-500 dark:text-[#A5A09B]">SHA {version.packageSha256}</p></button>)}</div>}
              </div>

              {selectedRow && (
                <div className="rounded-xl border border-slate-900/10 bg-white p-4 dark:border-white/10 dark:bg-[#202025]">
                  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-bold text-slate-950 dark:text-white">Version inspection</h3>{!selectedRow.active && <button type="button" disabled={busy || !details || details.validationStatus !== 'valid' || details.assets.some((asset) => asset.availability !== 'available')} onClick={() => void rollback(selectedRow)} className="inline-flex items-center gap-1 rounded-lg border border-amber-600/30 px-2 py-1.5 text-[10px] font-bold text-amber-800 disabled:opacity-40 dark:text-amber-300"><RotateCcw className="h-3 w-3" />Safe rollback</button>}</div>
                  <p className="mt-1 break-all font-mono text-[10px] text-slate-600 dark:text-[#A5A09B]">{selectedRow.packageVersion}</p>
                  <p className="mt-1 text-[10px] text-slate-500 dark:text-[#A5A09B]">Published by {selectedRow.createdByHandle ?? (selectedRow.createdByUserId ? `User ${selectedRow.createdByUserId}` : 'Unknown administrator')} · {new Date(selectedRow.createdAtIso).toLocaleString()}</p>
                  {details && <>
                    <div className={`mt-3 rounded-lg px-2.5 py-2 text-[10px] font-bold ${details.validationStatus === 'valid' ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/25 dark:text-emerald-200' : 'bg-rose-50 text-rose-800 dark:bg-rose-950/25 dark:text-rose-200'}`}>{details.validationStatus === 'valid' ? 'Package schema and immutable digest valid' : 'Package validation failed'}{details.validationIssues.map((issue) => <p key={issue} className="mt-1 font-normal">{issue}</p>)}</div>
                    <div className="mt-3"><p className="mb-1 text-[10px] font-bold uppercase text-slate-500 dark:text-[#A5A09B]">Asset dependencies</p>{details.assets.map((asset) => <div key={asset.id} className="mb-1 rounded-lg border border-slate-900/10 p-2 text-[9px] dark:border-white/10"><div className="flex justify-between gap-2"><span className="font-bold">{asset.role} · {asset.availability}</span><span>{asset.byteLength.toLocaleString()} bytes</span></div><p className="mt-1 break-all font-mono text-slate-500 dark:text-[#A5A09B]">{asset.id} · {asset.contentType}</p><p className="mt-1 break-all font-mono text-slate-500 dark:text-[#A5A09B]">SHA {asset.sha256}</p></div>)}</div>
                    <label className={`${label} mt-3`}>Compare with
                      <select className={inputClass} value={compareVersion} onChange={(event) => setCompareVersion(event.target.value)}><option value="">Choose a version…</option>{workspace?.versions.filter((version) => version.packageVersion !== selectedVersion).map((version) => <option key={version.packageVersion} value={version.packageVersion}>{version.packageVersion}</option>)}</select>
                    </label>
                    {compareDetails && <div className="mt-3 rounded-lg border border-violet-500/20 bg-violet-50/50 p-2.5 dark:bg-violet-950/15"><p className="mb-2 flex items-center gap-1 text-[10px] font-bold text-violet-800 dark:text-violet-200"><GitCompareArrows className="h-3 w-3" />Package differences</p>{differences.length ? differences.map((diff) => <div key={diff.key} className="mb-2 text-[9px]"><p className="font-bold">{diff.key}</p><p className="mt-0.5 break-all text-slate-600 dark:text-[#A5A09B]">Selected: {diff.selected}</p><p className="mt-0.5 break-all text-slate-600 dark:text-[#A5A09B]">Compared: {diff.compared}</p></div>) : <p className="text-[9px] text-slate-600 dark:text-[#A5A09B]">No differences in the inspected type, part, variants, or compatibility fields.</p>}</div>}
                  </>}
                </div>
              )}
              <div className="rounded-xl border border-slate-900/10 bg-white p-3 text-[10px] text-slate-500 dark:border-white/10 dark:bg-[#202025] dark:text-[#A5A09B]"><Clock3 className="mr-1 inline h-3.5 w-3.5" />Saved draft {workspace?.draft ? `updated ${new Date(workspace.draft.updatedAtIso).toLocaleString()} by ${workspace.draft.updatedByHandle ?? 'Unknown administrator'}` : 'has not been created yet'}.</div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
