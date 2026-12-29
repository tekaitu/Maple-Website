import {
  BadgeCheck,
  Eye,
  EyeOff,
  Gauge,
  ImagePlus,
  LayoutTemplate,
  MessageSquareQuote,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import {ChangeEvent, useCallback, useEffect, useRef, useState} from 'react';
import {
  DEFAULT_HOMEPAGE_CONFIG,
  HOMEPAGE_IMAGE_MAX_BYTES,
  deriveAuthorInitials,
  type CompetitorLogoKey,
  type FpsCompetitorEntry,
  type FpsRigBenchmarkEntry,
  type HomepageAssetSlot,
  type HomepageConfigDto,
  type HomepageCopy,
  type HomepageSectionVisibility,
  type PlayerFeedbackReviewEntry,
} from '../../../shared/homepageConfig';
import {useHomepageConfig} from '../../context/HomepageConfigContext';
import {mapleApiRequest} from '../../context/PlatformContext';
import type {MapleUserRole} from '../../types/platform';

interface StaffHomepageSectionProps {
  actorRole: MapleUserRole;
  onFeedback: (feedback: {ok: boolean; text: string} | null) => void;
}

type EditorTab = 'sections' | 'images' | 'copy' | 'fps' | 'reviews';

const VISIBILITY_CONTROLS: ReadonlyArray<{
  key: keyof HomepageSectionVisibility;
  label: string;
  description: string;
}> = [
  {key: 'showHeroPreview', label: 'Hero Preview Frame', description: 'Show the large client frame below the hero download button.'},
  {key: 'showModsMarquee', label: 'Mods Showcase Bar', description: 'Show the scrolling row of featured mods.'},
  {key: 'showFpsComparison', label: 'FPS Comparison & Benchmarks', description: 'Show the vs-client FPS showdown and hardware benchmark cards (OFF by default).'},
  {key: 'showReviews', label: 'Player Reviews', description: 'Show feedback-sourced player review cards (OFF by default).'},
  {key: 'showLauncher', label: 'Launcher Showcase', description: 'Show the Maple Launcher section and preview frame.'},
  {key: 'showCoreFeatures', label: 'Core Features Grid', description: 'Show the 6-card Core Features section (hidden by default).'},
  {key: 'showShowcase', label: 'HUD & Interface Showcase', description: 'Show the Clean HUD & Interface section and image frame.'},
  {key: 'showCommunityStats', label: 'Community Stats', description: 'Show community counters and stats.'},
  {key: 'showDownload', label: 'Download Cards', description: 'Show Windows, macOS, and Linux beta access download cards.'},
  {key: 'showStorePreview', label: 'Store Preview', description: 'Show the cosmetics store preview section.'},
  {key: 'showDiscord', label: 'Discord Community', description: 'Show the Discord invite card section.'},
  {key: 'showFaq', label: 'FAQ Accordion', description: 'Show frequently asked questions.'},
];

const IMAGE_SLOTS: ReadonlyArray<{
  slot: HomepageAssetSlot;
  assetKey: 'heroBackdropImageUrl' | 'heroImageUrl' | 'showcaseImageUrl' | 'launcherImageUrl';
  label: string;
  hint: string;
}> = [
  {
    slot: 'heroBackdrop',
    assetKey: 'heroBackdropImageUrl',
    label: 'Hero Background Image',
    hint: 'Full-width atmospheric backdrop behind the MAPLE reveal text and preview frame (PNG, JPEG, or WebP, max 5 MB).',
  },
  {
    slot: 'hero',
    assetKey: 'heroImageUrl',
    label: 'Hero Preview Image',
    hint: 'Displayed in the main Maple Client preview frame at the top of the homepage (PNG, JPEG, or WebP, max 5 MB).',
  },
  {
    slot: 'showcase',
    assetKey: 'showcaseImageUrl',
    label: 'HUD & Interface Image',
    hint: 'Displayed in the Clean HUD and Interface showcase section (PNG, JPEG, or WebP, max 5 MB).',
  },
  {
    slot: 'launcher',
    assetKey: 'launcherImageUrl',
    label: 'Launcher Preview Image',
    hint: 'Displayed in the Maple Launcher section frame (PNG, JPEG, or WebP, max 5 MB).',
  },
];

const COPY_FIELDS: ReadonlyArray<{
  group: string;
  fields: ReadonlyArray<{key: keyof HomepageCopy; label: string; multiline?: boolean}>;
}> = [
  {
    group: 'Hero',
    fields: [
      {key: 'heroTitlePrefix', label: 'Title Prefix'},
      {key: 'heroTitleHighlight', label: 'Title Highlight'},
      {key: 'heroSubtitle', label: 'Subtitle', multiline: true},
      {key: 'heroNote', label: 'Footnote under Download Button'},
      {key: 'heroFrameLabel', label: 'Preview Frame Label'},
    ],
  },
  {
    group: 'HUD & Interface Showcase',
    fields: [
      {key: 'showcaseEyebrow', label: 'Eyebrow'},
      {key: 'showcaseTitle', label: 'Heading'},
      {key: 'showcaseSubtitle', label: 'Description', multiline: true},
    ],
  },
  {
    group: 'Launcher',
    fields: [
      {key: 'launcherTitlePrefix', label: 'Title Prefix'},
      {key: 'launcherTitleHighlight', label: 'Title Highlight'},
      {key: 'launcherSubtitle', label: 'Description', multiline: true},
    ],
  },
  {
    group: 'FPS Comparison',
    fields: [
      {key: 'fpsTitlePrefix', label: 'Title Prefix'},
      {key: 'fpsTitleHighlight', label: 'Title Highlight'},
      {key: 'fpsSubtitle', label: 'Subtitle', multiline: true},
      {key: 'fpsFootnote', label: 'Footnote', multiline: true},
    ],
  },
  {
    group: 'Player Reviews',
    fields: [
      {key: 'reviewsEyebrow', label: 'Eyebrow'},
      {key: 'reviewsTitle', label: 'Heading'},
      {key: 'reviewsSubtitle', label: 'Description', multiline: true},
    ],
  },
];

const INPUT_CLASS =
  'w-full rounded-lg border border-slate-900/15 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 transition-colors hover:border-slate-900/30 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141418] dark:text-white dark:placeholder:text-[#7E7872] dark:hover:border-white/30 dark:focus:border-[#F09A5A]';

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

export function StaffHomepageSection({actorRole, onFeedback}: StaffHomepageSectionProps) {
  const {setConfigLocal} = useHomepageConfig();
  const canEdit = actorRole === 'admin' || actorRole === 'staff';

  const [tab, setTab] = useState<EditorTab>('sections');
  const [draft, setDraft] = useState<HomepageConfigDto>(DEFAULT_HOMEPAGE_CONFIG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<HomepageAssetSlot | null>(null);

  const fileInputRefs = useRef<Partial<Record<HomepageAssetSlot, HTMLInputElement | null>>>({});

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await mapleApiRequest<{config?: HomepageConfigDto}>('/api/v1/staff/homepage-config');
      if (res.ok && res.data.config) {
        setDraft(res.data.config);
        setConfigLocal(res.data.config);
      } else {
        onFeedback({ok: false, text: res.data.error ?? 'Could not load homepage settings.'});
      }
    } finally {
      setLoading(false);
    }
  }, [onFeedback, setConfigLocal]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const saveConfig = async (next: HomepageConfigDto, successMessage: string) => {
    if (!canEdit) return;
    setSaving(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{config?: HomepageConfigDto}>('/api/v1/staff/homepage-config', {
        method: 'PATCH',
        body: JSON.stringify({
          visibility: next.visibility,
          copy: next.copy,
          fpsCompetitors: next.fpsCompetitors,
          fpsRigBenchmarks: next.fpsRigBenchmarks,
          reviews: next.reviews,
        }),
      });
      if (res.ok && res.data.config) {
        setDraft(res.data.config);
        setConfigLocal(res.data.config);
        onFeedback({ok: true, text: successMessage});
      } else {
        onFeedback({ok: false, text: res.data.error ?? 'Failed to save homepage settings.'});
      }
    } finally {
      setSaving(false);
    }
  };

  const handleUploadSlot = async (slot: HomepageAssetSlot, event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !canEdit) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      onFeedback({ok: false, text: 'Please select a PNG, JPEG, or WebP image.'});
      return;
    }
    if (file.size > HOMEPAGE_IMAGE_MAX_BYTES) {
      onFeedback({ok: false, text: 'Image must be 5 MB or smaller.'});
      return;
    }
    setUploadingSlot(slot);
    onFeedback(null);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await mapleApiRequest<{config?: HomepageConfigDto}>(
        `/api/v1/staff/homepage-config/assets/${slot}`,
        {
          method: 'POST',
          body: JSON.stringify({dataUrl}),
        },
      );
      if (res.ok && res.data.config) {
        setDraft(res.data.config);
        setConfigLocal(res.data.config);
        onFeedback({ok: true, text: `Updated ${slot} preview image.`});
      } else {
        onFeedback({ok: false, text: res.data.error ?? 'Failed to upload image.'});
      }
    } catch {
      onFeedback({ok: false, text: 'Could not read the selected image file.'});
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleRemoveSlot = async (slot: HomepageAssetSlot) => {
    if (!canEdit) return;
    setUploadingSlot(slot);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{config?: HomepageConfigDto}>(
        `/api/v1/staff/homepage-config/assets/${slot}`,
        {method: 'DELETE'},
      );
      if (res.ok && res.data.config) {
        setDraft(res.data.config);
        setConfigLocal(res.data.config);
        onFeedback({ok: true, text: `Removed ${slot} preview image.`});
      } else {
        onFeedback({ok: false, text: res.data.error ?? 'Failed to remove image.'});
      }
    } finally {
      setUploadingSlot(null);
    }
  };

  const addCompetitor = () => {
    const id = `comp-${Date.now().toString(36)}`;
    const nextItem: FpsCompetitorEntry = {
      id,
      name: '',
      mapleFps: 300,
      competitorFps: 200,
      logoKey: 'generic',
      feedbackRef: '',
      sourceLabel: 'Player Feedback',
      verifiedFromFeedback: true,
    };
    setDraft((prev) => ({...prev, fpsCompetitors: [...prev.fpsCompetitors, nextItem]}));
  };

  const updateCompetitor = (index: number, patch: Partial<FpsCompetitorEntry>) => {
    setDraft((prev) => ({
      ...prev,
      fpsCompetitors: prev.fpsCompetitors.map((item, i) => (i === index ? {...item, ...patch} : item)),
    }));
  };

  const removeCompetitor = (index: number) => {
    setDraft((prev) => ({
      ...prev,
      fpsCompetitors: prev.fpsCompetitors.filter((_, i) => i !== index),
    }));
  };

  const addRigBenchmark = () => {
    const id = `rig-${Date.now().toString(36)}`;
    const nextItem: FpsRigBenchmarkEntry = {
      id,
      tierLabel: '',
      otherName: '',
      mapleFps: 300,
      otherFps: 200,
      maxFps: 360,
      logoKey: 'generic',
      cpu: '',
      gpu: '',
      feedbackRef: '',
      sourceLabel: 'Player Feedback',
      verifiedFromFeedback: true,
    };
    setDraft((prev) => ({...prev, fpsRigBenchmarks: [...prev.fpsRigBenchmarks, nextItem]}));
  };

  const updateRigBenchmark = (index: number, patch: Partial<FpsRigBenchmarkEntry>) => {
    setDraft((prev) => ({
      ...prev,
      fpsRigBenchmarks: prev.fpsRigBenchmarks.map((item, i) => (i === index ? {...item, ...patch} : item)),
    }));
  };

  const removeRigBenchmark = (index: number) => {
    setDraft((prev) => ({
      ...prev,
      fpsRigBenchmarks: prev.fpsRigBenchmarks.filter((_, i) => i !== index),
    }));
  };

  const addReview = () => {
    const id = `rev-${Date.now().toString(36)}`;
    const nextItem: PlayerFeedbackReviewEntry = {
      id,
      author: '',
      lines: [''],
      highlight: 'Verified Feedback',
      avatarInitials: 'MP',
      avatarUrl: '',
      screenshotUrl: '',
      feedbackRef: '',
      sourceLabel: 'Player Feedback',
      verifiedFromFeedback: true,
    };
    setDraft((prev) => ({...prev, reviews: [...prev.reviews, nextItem]}));
  };

  const updateReview = (index: number, patch: Partial<PlayerFeedbackReviewEntry>) => {
    setDraft((prev) => ({
      ...prev,
      reviews: prev.reviews.map((item, i) => {
        if (i !== index) return item;
        const merged = {...item, ...patch};
        if (patch.author !== undefined) {
          merged.avatarInitials = deriveAuthorInitials(patch.author);
        }
        return merged;
      }),
    }));
  };

  const removeReview = (index: number) => {
    setDraft((prev) => ({
      ...prev,
      reviews: prev.reviews.filter((_, i) => i !== index),
    }));
  };

  const tabs: ReadonlyArray<{id: EditorTab; label: string; icon: typeof LayoutTemplate}> = [
    {id: 'sections', label: 'Sections', icon: Eye},
    {id: 'images', label: 'Images', icon: ImagePlus},
    {id: 'copy', label: 'Text Copy', icon: Type},
    {id: 'fps', label: `FPS Data (${draft.fpsCompetitors.length + draft.fpsRigBenchmarks.length})`, icon: Gauge},
    {id: 'reviews', label: `Reviews (${draft.reviews.length})`, icon: MessageSquareQuote},
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
        <div>
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-slate-950 dark:text-white">
            <LayoutTemplate className="h-5 w-5 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
            Homepage Editor
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-[#A5A09B]">
            Control section visibility, preview images, copy, feedback-sourced FPS benchmarks, and reviews.
            {draft.updatedByHandle ? ` Last updated by ${draft.updatedByHandle}.` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadConfig()}
            disabled={loading || saving}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/15 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-white/15 dark:bg-[#141418] dark:text-[#D2CCC6] dark:hover:bg-[#232329]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Reload
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={() => void saveConfig(draft, 'Homepage settings saved.')}
              disabled={loading || saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black dark:hover:bg-white/90"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          )}
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-900/10 bg-white/95 p-1.5 dark:border-white/12 dark:bg-[#19191D]/90">
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                  : 'text-slate-700 hover:bg-slate-100 dark:text-[#D2CCC6] dark:hover:bg-[#232329]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </div>

      {!canEdit && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
          Read-only view. Only Staff and Admin roles can update homepage settings or upload images.
        </div>
      )}

      {tab === 'sections' && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {VISIBILITY_CONTROLS.map((ctrl) => {
            const enabled = draft.visibility[ctrl.key];
            return (
              <div
                key={ctrl.key}
                className="flex items-center justify-between gap-4 rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-950 dark:text-white">{ctrl.label}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-[#A5A09B]">
                    {ctrl.description}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!canEdit || saving}
                  aria-pressed={enabled}
                  aria-label={`Toggle ${ctrl.label}`}
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      visibility: {...prev.visibility, [ctrl.key]: !prev.visibility[ctrl.key]},
                    }))
                  }
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                    enabled
                      ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                      : 'border-slate-900/15 bg-slate-100 text-slate-600 dark:border-white/15 dark:bg-white/[0.06] dark:text-[#A5A09B]'
                  }`}
                >
                  {enabled ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                  {enabled ? 'Shown' : 'Hidden'}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'images' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {IMAGE_SLOTS.map((item) => {
            const url = draft.assets[item.assetKey];
            const busy = uploadingSlot === item.slot;
            return (
              <div
                key={item.slot}
                className="flex flex-col justify-between gap-4 rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90"
              >
                <div>
                  <h3 className="text-xs font-bold text-slate-950 dark:text-white">{item.label}</h3>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">{item.hint}</p>

                  <div className="mt-3 overflow-hidden rounded-lg border border-dashed border-slate-900/15 bg-slate-50 dark:border-white/15 dark:bg-[#121216]">
                    {url ? (
                      <img
                        src={url}
                        alt={item.label}
                        className="aspect-[16/10] w-full object-cover"
                      />
                    ) : (
                      <div className="flex aspect-[16/10] flex-col items-center justify-center gap-1.5 text-[11px] text-slate-500 dark:text-[#8E8882]">
                        <ImagePlus className="h-5 w-5 opacity-60" aria-hidden="true" />
                        <span>Empty frame</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    ref={(el) => {
                      fileInputRefs.current[item.slot] = el;
                    }}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => void handleUploadSlot(item.slot, e)}
                  />
                  <button
                    type="button"
                    disabled={!canEdit || busy}
                    onClick={() => fileInputRefs.current[item.slot]?.click()}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#E25303] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black dark:hover:bg-white/90"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    {busy ? 'Uploading...' : url ? 'Replace' : 'Upload'}
                  </button>
                  {url && (
                    <button
                      type="button"
                      disabled={!canEdit || busy}
                      aria-label={`Remove ${item.label}`}
                      onClick={() => void handleRemoveSlot(item.slot)}
                      className="inline-flex items-center justify-center rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-500/20 disabled:opacity-50 dark:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'copy' && (
        <div className="space-y-4">
          {COPY_FIELDS.map((group) => (
            <div
              key={group.group}
              className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90"
            >
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#E25303] dark:text-[#F09A5A]">
                {group.group}
              </h3>
              <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                {group.fields.map((field) => (
                  <label
                    key={field.key}
                    className={`block space-y-1 ${field.multiline ? 'md:col-span-2' : ''}`}
                  >
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-[#D2CCC6]">
                      {field.label}
                    </span>
                    {field.multiline ? (
                      <textarea
                        rows={2}
                        disabled={!canEdit}
                        value={draft.copy[field.key]}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            copy: {...prev.copy, [field.key]: e.target.value},
                          }))
                        }
                        className={INPUT_CLASS}
                      />
                    ) : (
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={draft.copy[field.key]}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            copy: {...prev.copy, [field.key]: e.target.value},
                          }))
                        }
                        className={INPUT_CLASS}
                      />
                    )}
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'fps' && (
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-slate-950 dark:text-white">
                  Head-to-Head Client Comparisons
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                  Empty by default. Add only verified comparisons sourced from real player feedback.
                </p>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={addCompetitor}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-900/15 px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-white/15 dark:text-white dark:hover:bg-[#25252B]"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add Client
                </button>
              )}
            </div>

            {draft.fpsCompetitors.length === 0 ? (
              <p className="mt-3 rounded-lg border border-dashed border-slate-900/15 px-4 py-6 text-center text-xs text-slate-500 dark:border-white/15 dark:text-[#8E8882]">
                No client comparisons added yet.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                {draft.fpsCompetitors.map((item, idx) => (
                  <div
                    key={item.id}
                    className="grid grid-cols-1 gap-2 rounded-lg border border-slate-900/10 bg-slate-50/70 p-3 sm:grid-cols-6 dark:border-white/10 dark:bg-[#141418]"
                  >
                    <input
                      type="text"
                      placeholder="Client name"
                      disabled={!canEdit}
                      value={item.name}
                      onChange={(e) => updateCompetitor(idx, {name: e.target.value})}
                      className={INPUT_CLASS}
                    />
                    <input
                      type="number"
                      min={1}
                      placeholder="Maple FPS"
                      disabled={!canEdit}
                      value={item.mapleFps}
                      onChange={(e) => updateCompetitor(idx, {mapleFps: Number(e.target.value)})}
                      className={INPUT_CLASS}
                    />
                    <input
                      type="number"
                      min={1}
                      placeholder="Other FPS"
                      disabled={!canEdit}
                      value={item.competitorFps}
                      onChange={(e) => updateCompetitor(idx, {competitorFps: Number(e.target.value)})}
                      className={INPUT_CLASS}
                    />
                    <select
                      disabled={!canEdit}
                      value={item.logoKey}
                      onChange={(e) => updateCompetitor(idx, {logoKey: e.target.value as CompetitorLogoKey})}
                      className={INPUT_CLASS}
                    >
                      <option value="generic">Initials Badge</option>
                      <option value="lunar">Lunar Client</option>
                      <option value="feather">Feather Client</option>
                      <option value="optifine">OptiFine</option>
                    </select>
                    <input
                      type="text"
                      placeholder="Feedback Ref (optional)"
                      disabled={!canEdit}
                      value={item.feedbackRef ?? ''}
                      onChange={(e) => updateCompetitor(idx, {feedbackRef: e.target.value})}
                      className={INPUT_CLASS}
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={!canEdit}
                        aria-label={`Remove ${item.name || 'competitor'}`}
                        onClick={() => removeCompetitor(idx)}
                        className="inline-flex items-center justify-center rounded-lg border border-red-500/30 bg-red-500/10 p-2 text-red-700 hover:bg-red-500/20 dark:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-slate-950 dark:text-white">
                  Hardware Rig Benchmarks
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                  Submitted rig comparisons shown below the head-to-head showdown.
                </p>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={addRigBenchmark}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-900/15 px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-white/15 dark:text-white dark:hover:bg-[#25252B]"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add Rig
                </button>
              )}
            </div>

            {draft.fpsRigBenchmarks.length === 0 ? (
              <p className="mt-3 rounded-lg border border-dashed border-slate-900/15 px-4 py-6 text-center text-xs text-slate-500 dark:border-white/15 dark:text-[#8E8882]">
                No hardware rig benchmarks added yet.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                {draft.fpsRigBenchmarks.map((rig, idx) => (
                  <div
                    key={rig.id}
                    className="space-y-2 rounded-lg border border-slate-900/10 bg-slate-50/70 p-3 dark:border-white/10 dark:bg-[#141418]"
                  >
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                      <input
                        type="text"
                        placeholder="Rig tier label"
                        disabled={!canEdit}
                        value={rig.tierLabel}
                        onChange={(e) => updateRigBenchmark(idx, {tierLabel: e.target.value})}
                        className={INPUT_CLASS}
                      />
                      <input
                        type="text"
                        placeholder="Compared client"
                        disabled={!canEdit}
                        value={rig.otherName}
                        onChange={(e) => updateRigBenchmark(idx, {otherName: e.target.value})}
                        className={INPUT_CLASS}
                      />
                      <input
                        type="number"
                        min={1}
                        placeholder="Maple FPS"
                        disabled={!canEdit}
                        value={rig.mapleFps}
                        onChange={(e) => updateRigBenchmark(idx, {mapleFps: Number(e.target.value)})}
                        className={INPUT_CLASS}
                      />
                      <input
                        type="number"
                        min={1}
                        placeholder="Other FPS"
                        disabled={!canEdit}
                        value={rig.otherFps}
                        onChange={(e) => updateRigBenchmark(idx, {otherFps: Number(e.target.value)})}
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                      <input
                        type="text"
                        placeholder="CPU"
                        disabled={!canEdit}
                        value={rig.cpu}
                        onChange={(e) => updateRigBenchmark(idx, {cpu: e.target.value})}
                        className={INPUT_CLASS}
                      />
                      <input
                        type="text"
                        placeholder="GPU"
                        disabled={!canEdit}
                        value={rig.gpu}
                        onChange={(e) => updateRigBenchmark(idx, {gpu: e.target.value})}
                        className={INPUT_CLASS}
                      />
                      <input
                        type="text"
                        placeholder="Feedback Ref (optional)"
                        disabled={!canEdit}
                        value={rig.feedbackRef ?? ''}
                        onChange={(e) => updateRigBenchmark(idx, {feedbackRef: e.target.value})}
                        className={INPUT_CLASS}
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={!canEdit}
                          aria-label={`Remove ${rig.tierLabel || 'rig benchmark'}`}
                          onClick={() => removeRigBenchmark(idx)}
                          className="inline-flex items-center justify-center rounded-lg border border-red-500/30 bg-red-500/10 p-2 text-red-700 hover:bg-red-500/20 dark:text-red-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'reviews' && (
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-slate-950 dark:text-white">
                Feedback-Sourced Player Reviews
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                Empty by default. Add reviews taken from actual player feedback submissions.
              </p>
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={addReview}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-900/15 px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-white/15 dark:text-white dark:hover:bg-[#25252B]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Review
              </button>
            )}
          </div>

          {draft.reviews.length === 0 ? (
            <p className="mt-3 rounded-lg border border-dashed border-slate-900/15 px-4 py-6 text-center text-xs text-slate-500 dark:border-white/15 dark:text-[#8E8882]">
              No reviews added yet. Enable Player Reviews in the Sections tab once entries are ready.
            </p>
          ) : (
            <div className="mt-3 space-y-3">
              {draft.reviews.map((review, idx) => (
                <div
                  key={review.id}
                  className="space-y-2 rounded-lg border border-slate-900/10 bg-slate-50/70 p-3 dark:border-white/10 dark:bg-[#141418]"
                >
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      type="text"
                      placeholder="Author name"
                      disabled={!canEdit}
                      value={review.author}
                      onChange={(e) => updateReview(idx, {author: e.target.value})}
                      className={INPUT_CLASS}
                    />
                    <input
                      type="text"
                      placeholder="Highlight tag (e.g. +200 FPS)"
                      disabled={!canEdit}
                      value={review.highlight}
                      onChange={(e) => updateReview(idx, {highlight: e.target.value})}
                      className={INPUT_CLASS}
                    />
                    <input
                      type="text"
                      placeholder="Feedback Ref (optional)"
                      disabled={!canEdit}
                      value={review.feedbackRef ?? ''}
                      onChange={(e) => updateReview(idx, {feedbackRef: e.target.value})}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <textarea
                    rows={2}
                    placeholder="Player feedback lines (one per line)"
                    disabled={!canEdit}
                    value={review.lines.join('\n')}
                    onChange={(e) => updateReview(idx, {lines: e.target.value.split('\n')})}
                    className={INPUT_CLASS}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() =>
                        updateReview(idx, {verifiedFromFeedback: !review.verifiedFromFeedback})
                      }
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold ${
                        review.verifiedFromFeedback
                          ? 'border-[#E25303]/35 bg-[#E25303]/10 text-[#E25303] dark:text-[#F09A5A]'
                          : 'border-slate-900/15 text-slate-600 dark:border-white/15 dark:text-[#A5A09B]'
                      }`}
                    >
                      <BadgeCheck className="h-3 w-3" aria-hidden="true" />
                      {review.verifiedFromFeedback ? 'Verified feedback' : 'Mark verified'}
                    </button>
                    <button
                      type="button"
                      disabled={!canEdit}
                      aria-label={`Remove review by ${review.author || 'player'}`}
                      onClick={() => removeReview(idx)}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-500/20 dark:text-red-300"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
