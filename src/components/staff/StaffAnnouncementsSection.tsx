import {FormEvent, useCallback, useEffect, useState} from 'react';
import {
  AlertTriangle,
  Bell,
  Calendar,
  ExternalLink,
  Megaphone,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  ANNOUNCEMENT_SEVERITIES,
  formatAnnouncementExpiry,
  isAnnouncementActiveAt,
  isExternalAnnouncementUrl,
  MAX_ANNOUNCEMENT_BODY_LENGTH,
  MAX_ANNOUNCEMENT_LINK_LABEL_LENGTH,
  MAX_ANNOUNCEMENT_TITLE_LENGTH,
  type AnnouncementSeverity,
  type CommunityAnnouncementDto,
} from '../../../shared/announcements';
import {mapleApiRequest} from '../../context/PlatformContext';
import {MapleSelect} from '../MapleSelect';

interface StaffAnnouncementsSectionProps {
  onFeedback: (feedback: {ok: boolean; text: string} | null) => void;
}

const inputClass =
  'w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] dark:border-white/12 dark:bg-[#141416] dark:text-[#F5F3F1] dark:focus:border-[#F09A5A]';

function severityVisuals(severity: AnnouncementSeverity) {
  switch (severity) {
    case 'warning':
      return {
        label: 'Alert',
        icon: AlertTriangle,
        chipClass:
          'border-red-500/30 bg-red-50 text-red-700 dark:border-red-400/30 dark:bg-red-950/45 dark:text-red-300',
        dotClass: 'bg-red-500',
      };
    case 'update':
      return {
        label: 'Update',
        icon: Sparkles,
        chipClass:
          'border-sky-500/30 bg-sky-50 text-sky-700 dark:border-sky-400/30 dark:bg-sky-950/45 dark:text-sky-300',
        dotClass: 'bg-sky-500',
      };
    case 'event':
      return {
        label: 'Event',
        icon: Calendar,
        chipClass:
          'border-amber-500/30 bg-amber-50 text-amber-800 dark:border-amber-400/30 dark:bg-amber-950/45 dark:text-amber-300',
        dotClass: 'bg-amber-500',
      };
    default:
      return {
        label: 'Info',
        icon: Megaphone,
        chipClass:
          'border-[#E25303]/25 bg-[#FFF3EC] text-[#B44100] dark:border-[#E47735]/35 dark:bg-[#E25303]/18 dark:text-[#F09A5A]',
        dotClass: 'bg-[#E25303] dark:bg-[#F09A5A]',
      };
  }
}

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

export function StaffAnnouncementsSection({onFeedback}: StaffAnnouncementsSectionProps) {
  const [announcements, setAnnouncements] = useState<CommunityAnnouncementDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [severity, setSeverity] = useState<AnnouncementSeverity>('info');
  const [linkLabel, setLinkLabel] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [expiresLocal, setExpiresLocal] = useState('');
  const [isActive, setIsActive] = useState(true);

  const [confirmDelete, setConfirmDelete] = useState<CommunityAnnouncementDto | null>(null);

  const loadAnnouncements = useCallback(async () => {
    setLoading(true);
    try {
      const res = await mapleApiRequest<{announcements?: CommunityAnnouncementDto[]}>(
        '/api/v1/staff/announcements',
      );
      if (!res.ok) {
        onFeedback({
          ok: false,
          text: res.data.error ?? 'Unable to load notifications.',
        });
        return;
      }
      setAnnouncements(res.data.announcements ?? []);
    } catch (error) {
      onFeedback({
        ok: false,
        text: error instanceof Error ? error.message : 'Unable to load notifications.',
      });
    } finally {
      setLoading(false);
    }
  }, [onFeedback]);

  useEffect(() => {
    void loadAnnouncements();
  }, [loadAnnouncements]);

  useEffect(() => {
    if (!confirmDelete) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && busyId !== confirmDelete.id) {
        setConfirmDelete(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmDelete, busyId]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setBody('');
    setSeverity('info');
    setLinkLabel('');
    setLinkUrl('');
    setExpiresLocal('');
    setIsActive(true);
  };

  const startEdit = (item: CommunityAnnouncementDto) => {
    setEditingId(item.id);
    setTitle(item.title);
    setBody(item.body);
    setSeverity(item.severity);
    setLinkLabel(item.linkLabel ?? '');
    setLinkUrl(item.linkUrl ?? '');
    setExpiresLocal(toDatetimeLocalValue(item.expiresAt));
    setIsActive(item.isActive);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    onFeedback(null);
    setSaving(true);
    try {
      let expiresAt: string | null = null;
      if (expiresLocal.trim()) {
        const parsed = new Date(expiresLocal);
        if (Number.isNaN(parsed.getTime())) {
          onFeedback({ok: false, text: 'Enter a valid expiration date and time.'});
          setSaving(false);
          return;
        }
        expiresAt = parsed.toISOString();
      }

      const payload = {
        title: title.trim(),
        body: body.trim(),
        severity,
        linkLabel: linkLabel.trim() || null,
        linkUrl: linkUrl.trim() || null,
        isActive,
        expiresAt,
      };

      if (editingId) {
        const res = await mapleApiRequest(
          `/api/v1/staff/announcements/${encodeURIComponent(editingId)}`,
          {
            method: 'PATCH',
            body: JSON.stringify(payload),
          },
        );
        if (!res.ok) {
          onFeedback({ok: false, text: res.data.error ?? 'Unable to update notification.'});
          return;
        }
        onFeedback({ok: true, text: 'Notification updated.'});
      } else {
        const res = await mapleApiRequest('/api/v1/staff/announcements', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          onFeedback({ok: false, text: res.data.error ?? 'Unable to send notification.'});
          return;
        }
        onFeedback({
          ok: true,
          text: isActive
            ? 'Notification sent to the community.'
            : 'Notification saved as paused draft.',
        });
      }
      resetForm();
      await loadAnnouncements();
    } catch (error) {
      onFeedback({
        ok: false,
        text: error instanceof Error ? error.message : 'Unable to save notification.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item: CommunityAnnouncementDto) => {
    setBusyId(item.id);
    onFeedback(null);
    try {
      const res = await mapleApiRequest(
        `/api/v1/staff/announcements/${encodeURIComponent(item.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({isActive: !item.isActive}),
        },
      );
      if (!res.ok) {
        onFeedback({
          ok: false,
          text: res.data.error ?? 'Unable to update notification status.',
        });
        return;
      }
      onFeedback({
        ok: true,
        text: !item.isActive
          ? `"${item.title}" is now live.`
          : `"${item.title}" has been paused.`,
      });
      await loadAnnouncements();
    } catch (error) {
      onFeedback({
        ok: false,
        text: error instanceof Error ? error.message : 'Unable to update notification status.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setBusyId(confirmDelete.id);
    onFeedback(null);
    try {
      const res = await mapleApiRequest(
        `/api/v1/staff/announcements/${encodeURIComponent(confirmDelete.id)}`,
        {method: 'DELETE'},
      );
      if (!res.ok) {
        onFeedback({
          ok: false,
          text: res.data.error ?? 'Unable to delete notification.',
        });
        return;
      }
      if (editingId === confirmDelete.id) {
        resetForm();
      }
      onFeedback({ok: true, text: `Deleted "${confirmDelete.title}".`});
      setConfirmDelete(null);
      await loadAnnouncements();
    } catch (error) {
      onFeedback({
        ok: false,
        text: error instanceof Error ? error.message : 'Unable to delete notification.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const liveCount = announcements.filter((a) => isAnnouncementActiveAt(a)).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-display text-xl font-extrabold text-slate-950 dark:text-[#F5F3F1]">
            <Bell className="h-5 w-5 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
            <span>Community Notifications</span>
          </h2>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-[#A5A09B]">
            Broadcast live notifications to everyone on Maple via the header bell popup.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded-lg border border-[#E25303]/20 bg-[#FFF3EC] px-2.5 py-1.5 text-xs font-semibold text-[#B44100] dark:border-[#E47735]/30 dark:bg-[#E25303]/16 dark:text-[#F09A5A]">
            {liveCount} live now
          </span>
          <button
            type="button"
            onClick={() => void loadAnnouncements()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-[#E25303]/45 hover:text-[#E25303] dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#D2CCC6] dark:hover:border-[#E47735]/50 dark:hover:text-[#F09A5A]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Compose / Edit Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-[#E25303]/14 bg-white p-5 shadow-xs dark:border-[#302A27] dark:bg-[#19191D]"
      >
        <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-900/[0.07] dark:border-white/[0.08]">
          <h3 className="text-sm font-bold text-slate-900 dark:text-[#F5F3F1]">
            {editingId ? 'Edit Notification' : 'Send New Notification'}
          </h3>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-[#A5A09B] dark:hover:bg-white/10 dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
              <span>Cancel edit</span>
            </button>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <label
              htmlFor="ann-title"
              className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
            >
              <span>Title</span>
              <span className="font-mono text-[10px] font-normal text-slate-400">
                {title.length}/{MAX_ANNOUNCEMENT_TITLE_LENGTH}
              </span>
            </label>
            <input
              id="ann-title"
              type="text"
              required
              maxLength={MAX_ANNOUNCEMENT_TITLE_LENGTH}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Maple Client 1.4.2 Update is Live"
              className={inputClass}
            />
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="ann-body"
              className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
            >
              <span>Message</span>
              <span className="font-mono text-[10px] font-normal text-slate-400">
                {body.length}/{MAX_ANNOUNCEMENT_BODY_LENGTH}
              </span>
            </label>
            <textarea
              id="ann-body"
              required
              rows={3}
              maxLength={MAX_ANNOUNCEMENT_BODY_LENGTH}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write the message everyone in the community will see..."
              className={`${inputClass} resize-y`}
            />
          </div>

          <div>
            <label
              htmlFor="ann-severity"
              className="mb-1 block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
            >
              Type
            </label>
            <MapleSelect
              id="ann-severity"
              value={severity}
              onChange={(val) => setSeverity(val as AnnouncementSeverity)}
              options={ANNOUNCEMENT_SEVERITIES.map((opt) => ({
                value: opt.value,
                label: `${opt.label} — ${opt.description}`,
              }))}
            />
          </div>

          <div>
            <label
              htmlFor="ann-expires"
              className="mb-1 block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
            >
              Expires at (optional)
            </label>
            <input
              id="ann-expires"
              type="datetime-local"
              value={expiresLocal}
              onChange={(e) => setExpiresLocal(e.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label
              htmlFor="ann-link-label"
              className="mb-1 block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
            >
              Button label (optional)
            </label>
            <input
              id="ann-link-label"
              type="text"
              maxLength={MAX_ANNOUNCEMENT_LINK_LABEL_LENGTH}
              value={linkLabel}
              onChange={(e) => setLinkLabel(e.target.value)}
              placeholder="e.g. Open Store"
              className={inputClass}
            />
          </div>

          <div>
            <label
              htmlFor="ann-link-url"
              className="mb-1 block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
            >
              Button link URL (optional)
            </label>
            <input
              id="ann-link-url"
              type="text"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://... or /dashboard/inventory"
              className={inputClass}
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-900/[0.07] dark:border-white/[0.08]">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-[#E25303]"
            />
            <span>Publish immediately to community</span>
          </label>

          <button
            type="submit"
            disabled={saving || !title.trim() || !body.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#C74602] disabled:opacity-60 dark:bg-[#C65A24] dark:hover:bg-[#E47735]"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {saving
                ? 'Saving...'
                : editingId
                  ? 'Save Changes'
                  : isActive
                    ? 'Send to Community'
                    : 'Save Draft'}
            </span>
          </button>
        </div>
      </form>

      {/* Existing Notifications List */}
      <div className="space-y-3">
        <h3 className="text-xs font-bold tracking-wider text-slate-500 uppercase dark:text-[#A5A09B]">
          All Notifications ({announcements.length})
        </h3>

        {loading ? (
          <div className="space-y-2.5">
            {[1, 2].map((n) => (
              <div
                key={n}
                className="h-24 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/[0.06]"
              />
            ))}
          </div>
        ) : announcements.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/60 px-6 py-12 text-center dark:border-[#302A27] dark:bg-[#19191D]/60">
            <Bell className="h-8 w-8 text-slate-400 opacity-70" aria-hidden="true" />
            <p className="mt-2.5 text-sm font-semibold text-slate-800 dark:text-[#F5F3F1]">
              No community notifications yet
            </p>
            <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-[#A5A09B]">
              Use the form above to send an announcement straight to every player&apos;s notification bell.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {announcements.map((item) => {
              const vis = severityVisuals(item.severity);
              const Icon = vis.icon;
              const isLive = isAnnouncementActiveAt(item);
              const expiryLabel = formatAnnouncementExpiry(item.expiresAt);
              const isExpired = expiryLabel === 'Expired';
              const isBusy = busyId === item.id;
              return (
                <article
                  key={item.id}
                  className="rounded-2xl border border-[#E25303]/14 bg-white p-4 shadow-xs dark:border-[#302A27] dark:bg-[#19191D]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${vis.chipClass}`}
                        >
                          <Icon className="h-3 w-3" aria-hidden="true" />
                          <span>{vis.label}</span>
                        </span>
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                            isLive
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-[#A5A09B]'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isLive ? 'bg-emerald-500' : 'bg-slate-400'
                            }`}
                          />
                          <span>{isLive ? 'Live' : isExpired ? 'Expired' : 'Paused'}</span>
                        </span>
                        {expiryLabel && !isExpired && (
                          <span className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                            · {expiryLabel}
                          </span>
                        )}
                      </div>

                      <h4 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                        {item.title}
                      </h4>
                      <p className="text-xs leading-relaxed whitespace-pre-wrap text-slate-600 dark:text-[#B8B2AC]">
                        {item.body}
                      </p>

                      {item.linkUrl && (
                        <a
                          href={item.linkUrl}
                          target={isExternalAnnouncementUrl(item.linkUrl) ? '_blank' : undefined}
                          rel={
                            isExternalAnnouncementUrl(item.linkUrl)
                              ? 'noopener noreferrer'
                              : undefined
                          }
                          className="inline-flex items-center gap-1 pt-0.5 text-xs font-semibold text-[#E25303] hover:underline dark:text-[#F09A5A]"
                        >
                          <span>{item.linkLabel || 'Learn more'}</span>
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      )}

                      <p className="pt-1 text-[11px] text-slate-400 dark:text-[#8E8882]">
                        Sent by {item.createdByHandle ?? 'Staff'} ·{' '}
                        {new Date(item.createdAt).toLocaleString()}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleActive(item)}
                        title={item.isActive ? 'Pause notification' : 'Publish notification'}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-900/10 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-[#E25303]/45 hover:text-[#E25303] disabled:opacity-50 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:border-[#E47735]/50 dark:hover:text-[#F09A5A]"
                      >
                        {item.isActive ? (
                          <>
                            <Pause className="h-3 w-3" aria-hidden="true" />
                            <span>Pause</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-3 w-3" aria-hidden="true" />
                            <span>Publish</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => startEdit(item)}
                        aria-label={`Edit ${item.title}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-900/10 text-slate-600 transition-colors hover:border-[#E25303]/45 hover:text-[#E25303] disabled:opacity-50 dark:border-[#302A27] dark:text-[#A5A09B] dark:hover:border-[#E47735]/50 dark:hover:text-[#F09A5A]"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDelete(item)}
                        aria-label={`Delete ${item.title}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-900/10 text-slate-500 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:border-[#302A27] dark:text-[#A5A09B] dark:hover:border-red-500/40 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Delete Confirmation Dialog */}
      {confirmDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm delete notification"
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget && busyId !== confirmDelete.id) {
              setConfirmDelete(null);
            }
          }}
        >
          <div className="w-full max-w-sm rounded-2xl border border-red-500/20 bg-white p-5 shadow-2xl dark:border-[#302A27] dark:bg-[#19191D]">
            <h3 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
              Delete notification?
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
              &ldquo;{confirmDelete.title}&rdquo; will be removed immediately for everyone.
            </p>
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={busyId === confirmDelete.id}
                onClick={() => setConfirmDelete(null)}
                className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:text-[#B8B2AC] dark:hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === confirmDelete.id}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{busyId === confirmDelete.id ? 'Deleting...' : 'Delete'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
