import {
  BookOpen,
  Bug,
  Cpu,
  CreditCard,
  Download,
  FileText,
  Gamepad2,
  Gauge,
  HelpCircle,
  Image as ImageIcon,
  KeyRound,
  Layers,
  LifeBuoy,
  Lock,
  MessageSquare,
  Receipt,
  Rocket,
  Settings,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Upload,
  UserCheck,
  Wrench,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {
  normalizeKbIconName,
  sanitizeKbImageUrl,
  SUPPORT_KB_ICON_OPTIONS,
  type SupportKbIconName,
} from '../../../shared/supportKbVisuals';
import {uploadSupportAttachment} from './SupportBadges';

export const KB_ICON_MAP: Record<SupportKbIconName, LucideIcon> = {
  BookOpen,
  Rocket,
  UserCheck,
  Cpu,
  ShoppingBag,
  Shield,
  ShieldCheck,
  Wrench,
  Sparkles,
  LifeBuoy,
  Download,
  Gauge,
  Bug,
  Receipt,
  HelpCircle,
  FileText,
  Settings,
  Layers,
  MessageSquare,
  Lock,
  CreditCard,
  Gamepad2,
  KeyRound,
  Zap,
};

export function getKbIconComponent(iconName: string | null | undefined): LucideIcon | null {
  const normalized = normalizeKbIconName(iconName);
  return normalized ? KB_ICON_MAP[normalized] : null;
}

export function getKbIconTileClasses(iconName: string | null | undefined): {
  tileClass: string;
  iconClass: string;
} {
  const normalized = normalizeKbIconName(iconName);
  switch (normalized) {
    case 'Rocket':
    case 'Download':
    case 'Zap':
      return {
        tileClass: 'bg-[#FFF3EB] border border-[#E25303]/15 dark:bg-[#2A201B] dark:border-[#F09A5A]/20',
        iconClass: 'text-[#E25303] dark:text-[#F09A5A]',
      };
    case 'UserCheck':
    case 'ShieldCheck':
    case 'KeyRound':
      return {
        tileClass: 'bg-[#EEF4FF] border border-blue-500/15 dark:bg-[#1B2230] dark:border-blue-400/20',
        iconClass: 'text-blue-600 dark:text-blue-400',
      };
    case 'Cpu':
    case 'Gauge':
      return {
        tileClass: 'bg-[#ECFDF5] border border-emerald-500/15 dark:bg-[#172824] dark:border-emerald-400/20',
        iconClass: 'text-emerald-600 dark:text-emerald-400',
      };
    case 'ShoppingBag':
    case 'Receipt':
    case 'CreditCard':
      return {
        tileClass: 'bg-[#FFF8EB] border border-amber-500/15 dark:bg-[#2A2317] dark:border-amber-400/20',
        iconClass: 'text-amber-600 dark:text-amber-400',
      };
    case 'Shield':
    case 'Lock':
      return {
        tileClass: 'bg-violet-50 border border-violet-500/15 dark:bg-violet-500/10 dark:border-violet-400/20',
        iconClass: 'text-violet-600 dark:text-violet-300',
      };
    case 'Wrench':
    case 'Settings':
    case 'Layers':
      return {
        tileClass: 'bg-cyan-50 border border-cyan-500/15 dark:bg-cyan-500/10 dark:border-cyan-400/20',
        iconClass: 'text-cyan-600 dark:text-cyan-300',
      };
    case 'Sparkles':
    case 'Gamepad2':
      return {
        tileClass: 'bg-pink-50 border border-pink-500/15 dark:bg-pink-500/10 dark:border-pink-400/20',
        iconClass: 'text-pink-600 dark:text-pink-300',
      };
    case 'Bug':
      return {
        tileClass: 'bg-rose-50 border border-rose-500/15 dark:bg-rose-500/10 dark:border-rose-400/20',
        iconClass: 'text-rose-600 dark:text-rose-300',
      };
    case 'LifeBuoy':
    case 'MessageSquare':
      return {
        tileClass: 'bg-orange-50 border border-orange-500/15 dark:bg-orange-500/10 dark:border-orange-400/20',
        iconClass: 'text-orange-600 dark:text-orange-300',
      };
    default:
      return {
        tileClass: 'bg-slate-100 border border-slate-900/10 dark:bg-white/[0.06] dark:border-white/10',
        iconClass: 'text-slate-700 dark:text-slate-200',
      };
  }
}

interface KbVisualPickerProps {
  idPrefix: string;
  label: string;
  iconName: string;
  imageUrl: string;
  onIconNameChange: (next: string) => void;
  onImageUrlChange: (next: string) => void;
  allowEmptyIcon?: boolean;
  articleId?: string;
}

export function KbVisualPicker({
  idPrefix,
  label,
  iconName,
  imageUrl,
  onIconNameChange,
  onImageUrlChange,
  allowEmptyIcon = false,
  articleId,
}: KbVisualPickerProps) {
  const [mode, setMode] = useState<'icon' | 'image'>(() => (imageUrl.trim() ? 'image' : 'icon'));
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setPreviewFailed(false);
  }, [imageUrl]);

  useEffect(() => {
    if (imageUrl.trim()) {
      setMode('image');
    }
  }, [imageUrl]);

  const safePreviewUrl = sanitizeKbImageUrl(imageUrl);
  const SelectedIcon = getKbIconComponent(iconName) ?? BookOpen;

  const handleFileSelected = async (file: File | null) => {
    if (!file) return;
    setUploadError(null);
    if (!file.type.startsWith('image/')) {
      setUploadError('Please select a PNG, JPG, WebP, or GIF image.');
      return;
    }
    setUploading(true);
    try {
      const res = await uploadSupportAttachment(file, articleId);
      if (!res.ok) {
        setUploadError(res.error);
        return;
      }
      onImageUrlChange(res.attachment.downloadUrl);
      setMode('image');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-2.5 rounded-lg border border-slate-900/10 bg-slate-50/70 p-3 dark:border-[#302A27] dark:bg-[#141416]/70">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold tracking-wide text-slate-700 uppercase dark:text-[#D2CCC6]">
          {label}
        </span>
        <div
          role="tablist"
          aria-label={`${label} type`}
          className="inline-flex rounded-lg border border-slate-900/10 bg-white p-0.5 dark:border-[#302A27] dark:bg-[#19191D]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'icon'}
            onClick={() => setMode('icon')}
            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
              mode === 'icon'
                ? 'bg-[#E25303] text-white dark:bg-[#C65A24]'
                : 'text-slate-600 hover:text-slate-900 dark:text-[#A5A09B] dark:hover:text-white'
            }`}
          >
            Icon
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'image'}
            onClick={() => setMode('image')}
            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
              mode === 'image'
                ? 'bg-[#E25303] text-white dark:bg-[#C65A24]'
                : 'text-slate-600 hover:text-slate-900 dark:text-[#A5A09B] dark:hover:text-white'
            }`}
          >
            Image
          </button>
        </div>
      </div>

      {mode === 'icon' ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-[#A5A09B]">
            <span className="inline-flex items-center gap-1.5">
              <SelectedIcon className="h-3.5 w-3.5 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
              <span>{iconName ? `Selected: ${iconName}` : 'Automatic icon'}</span>
            </span>
            {(imageUrl || (allowEmptyIcon && iconName)) && (
              <button
                type="button"
                onClick={() => {
                  onImageUrlChange('');
                  if (allowEmptyIcon) onIconNameChange('');
                }}
                className="text-[11px] font-medium text-slate-600 hover:text-[#E25303] dark:text-[#A5A09B] dark:hover:text-[#F09A5A]"
              >
                {allowEmptyIcon ? 'Use auto icon' : 'Clear custom image'}
              </button>
            )}
          </div>
          <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8">
            {SUPPORT_KB_ICON_OPTIONS.map((opt) => {
              const Icon = KB_ICON_MAP[opt.value];
              const isSelected = iconName === opt.value && !imageUrl.trim();
              return (
                <button
                  key={opt.value}
                  id={`${idPrefix}-icon-${opt.value}`}
                  type="button"
                  title={opt.label}
                  aria-label={`${opt.label} icon`}
                  aria-pressed={isSelected}
                  onClick={() => {
                    onIconNameChange(opt.value);
                    onImageUrlChange('');
                  }}
                  className={`flex flex-col items-center justify-center gap-0.5 rounded-lg border px-1 py-2 text-[10px] transition-colors ${
                    isSelected
                      ? 'border-[#E25303] bg-[#FFF3EB] text-[#C74602] dark:border-[#F09A5A] dark:bg-[#C65A24]/20 dark:text-[#F09A5A]'
                      : 'border-slate-900/10 bg-white text-slate-600 hover:border-slate-900/25 hover:text-slate-900 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#A5A09B] dark:hover:border-white/25 dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="max-w-full truncate leading-none">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              id={`${idPrefix}-image-url`}
              type="text"
              value={imageUrl}
              onChange={(e) => {
                setUploadError(null);
                onImageUrlChange(e.target.value);
              }}
              placeholder="https://... or /assets/... image URL"
              className="min-w-[180px] flex-1 rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#E25303]/45 hover:text-[#E25303] disabled:opacity-60 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#D2CCC6] dark:hover:text-[#F09A5A]"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{uploading ? 'Uploading…' : 'Upload'}</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              onChange={(e) => void handleFileSelected(e.target.files?.[0] ?? null)}
            />
          </div>

          {imageUrl.trim() && !safePreviewUrl && (
            <p className="text-[11px] font-medium text-red-600 dark:text-red-400">
              Enter a valid https://, http://, or relative / image URL.
            </p>
          )}
          {uploadError && (
            <p className="text-[11px] font-medium text-red-600 dark:text-red-400">{uploadError}</p>
          )}

          {safePreviewUrl && !previewFailed ? (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-900/10 bg-white p-2 dark:border-[#302A27] dark:bg-[#19191D]">
              <div className="flex min-w-0 items-center gap-2.5">
                <img
                  src={safePreviewUrl}
                  alt={`${label} preview`}
                  referrerPolicy="no-referrer"
                  onError={() => setPreviewFailed(true)}
                  className="h-12 w-12 shrink-0 rounded-lg border border-slate-900/10 bg-slate-50 object-contain dark:border-[#302A27] dark:bg-[#141416]"
                />
                <span className="truncate font-mono text-[11px] text-slate-600 dark:text-[#A5A09B]">
                  {safePreviewUrl}
                </span>
              </div>
              <button
                type="button"
                aria-label={`Remove ${label.toLowerCase()} image`}
                onClick={() => onImageUrlChange('')}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-lg border border-dashed border-slate-900/15 bg-white/60 px-3 py-2 text-[11px] text-slate-500 dark:border-[#302A27] dark:bg-[#19191D]/60 dark:text-[#A5A09B]">
              <ImageIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {previewFailed
                  ? 'Preview failed to load. Check the image URL or upload a file.'
                  : 'Upload a PNG/JPG/WebP/GIF or paste an image URL to override the icon.'}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
