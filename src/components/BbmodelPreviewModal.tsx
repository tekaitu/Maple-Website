import {Box, Upload, X} from 'lucide-react';
import {useEffect, useState, type DragEvent} from 'react';
import {
  parseAndValidateBbmodel,
  type BbmodelSummary,
  type NormalizedBbmodel,
} from '../../shared/bbmodel';
import {BbmodelViewer} from './BbmodelViewer';

interface BbmodelPreviewModalProps {
  open: boolean;
  onClose: () => void;
}

export function BbmodelPreviewModal({open, onClose}: BbmodelPreviewModalProps) {
  const [filename, setFilename] = useState('');
  const [model, setModel] = useState<NormalizedBbmodel | null>(null);
  const [summary, setSummary] = useState<BbmodelSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const rawText = await file.text();
      const result = parseAndValidateBbmodel(rawText);
      if (!result.ok) {
        setError(result.error);
        setModel(null);
        setSummary(null);
        return;
      }
      setFilename(file.name);
      setModel(result.model);
      setSummary(result.summary);
    } catch {
      setError('Could not read the selected .bbmodel file.');
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setDragActive(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      void handleFile(file);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="bbmodel-local-preview-title"
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-900/15 bg-white shadow-2xl dark:border-white/15 dark:bg-[#19191d]"
      >
        <div className="flex items-center justify-between border-b border-slate-900/10 px-5 py-3.5 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <Box className="h-4 w-4 text-[#E25303] dark:text-[#FFB58A]" aria-hidden="true" />
            <div>
              <h2
                id="bbmodel-local-preview-title"
                className="font-display text-base font-extrabold text-slate-950 dark:text-white"
              >
                Preview .bbmodel File
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Inspect your Blockbench model directly in 3D with its real uploaded colors
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close .bbmodel previewer"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`relative overflow-hidden rounded-xl border transition-colors ${
              dragActive
                ? 'border-[#E25303] bg-slate-200 dark:border-[#FFB58A] dark:bg-[#24242b]'
                : 'border-slate-900/10 bg-gradient-to-b from-slate-100 to-slate-200 dark:border-white/12 dark:from-[#1f1f24] dark:to-[#131317]'
            }`}
          >
            {model ? (
              <BbmodelViewer
                model={model}
                title={model.name || filename || 'Local .bbmodel Preview'}
                interactive={true}
                autoRotate={false}
                showControlsHint={true}
                className="h-80 w-full sm:h-96"
              />
            ) : (
              <div className="flex h-72 flex-col items-center justify-center p-6 text-center">
                <Box className="mb-3 h-10 w-10 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  Drop a Blockbench <code className="font-mono">.bbmodel</code> file here
                </p>
                <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
                  Accepts cubes, box UVs, meshes, outliner rotations, and embedded PNG/JPG/WEBP
                  textures without color tinting.
                </p>
              </div>
            )}
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-red-500/30 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 dark:bg-red-950/40 dark:text-red-300"
            >
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              {summary ? (
                <p
                  data-testid="bbmodel-local-summary"
                  className="font-mono text-xs text-slate-700 dark:text-slate-200"
                >
                  <span className="font-bold">{filename}</span> · {summary.cubeCount}{' '}
                  {summary.cubeCount === 1 ? 'element' : 'elements'} · {summary.textureCount}{' '}
                  texture{summary.textureCount === 1 ? '' : 's'} · UV {summary.resolution.width}x
                  {summary.resolution.height}
                </p>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No file selected yet
                </p>
              )}
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#C74602] dark:bg-white dark:text-black dark:hover:bg-slate-200">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{model ? 'Choose Another .bbmodel' : 'Choose .bbmodel File'}</span>
              <input
                type="file"
                data-testid="bbmodel-local-file-input"
                accept=".bbmodel,.json,application/json,text/plain"
                onChange={(e) => {
                  void handleFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
                className="sr-only"
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
