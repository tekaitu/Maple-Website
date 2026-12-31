import {Bell, BellOff, Check, Trash2, X} from 'lucide-react';
import {FormEvent, useEffect, useState} from 'react';
import {createPortal} from 'react-dom';
import {usePlatform} from '../context/PlatformContext';
import {dashboardApiFetch} from '../lib/dashboardApi';
import {announceOverlayOpen, subscribeOverlayClose} from '../lib/overlayCoordination';
import {openMaplePlusSection} from '../lib/surface';
import {AccountAvatar} from './AccountAvatar';
import {MaplePlusBadge} from './MaplePlusBadge';

const MAX_STATUS_LENGTH = 40;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const COLOR_SWATCHES: {name: string; hex: string}[] = [
  {name: 'Emerald', hex: '#22C55E'},
  {name: 'Amber', hex: '#F59E0B'},
  {name: 'Red', hex: '#EF4444'},
  {name: 'Maple', hex: '#E25303'},
  {name: 'Sky', hex: '#38BDF8'},
  {name: 'Purple', hex: '#A855F7'},
  {name: 'Pink', hex: '#EC4899'},
  {name: 'Slate', hex: '#94A3B8'},
];

export const CUSTOM_STATUS_UPDATED_EVENT = 'maple:custom-status-updated';

export function CustomStatusModal() {
  const {
    account,
    customStatusModalOpen,
    closeCustomStatusModal,
    navigate,
    isSupportSurface,
    isPanelSurface,
    refreshSession,
  } = usePlatform();

  const isMaplePlusSubscriber = Boolean(account?.maplePlus || account?.maplePlusActive);
  const existingStatus = account?.customStatus ?? null;

  const [label, setLabel] = useState('');
  const [colorHex, setColorHex] = useState('#22C55E');
  const [hexDraft, setHexDraft] = useState('#22C55E');
  const [muteNotifications, setMuteNotifications] = useState(false);
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!customStatusModalOpen) return;
    const initialColor =
      existingStatus?.colorHex && HEX_COLOR_RE.test(existingStatus.colorHex)
        ? existingStatus.colorHex.toUpperCase()
        : '#22C55E';
    setLabel(existingStatus?.label ?? '');
    setColorHex(initialColor);
    setHexDraft(initialColor);
    setMuteNotifications(Boolean(existingStatus?.muteNotifications));
    setError(null);
    setSaving(false);
    setClearing(false);
  }, [
    customStatusModalOpen,
    existingStatus?.label,
    existingStatus?.colorHex,
    existingStatus?.muteNotifications,
  ]);

  useEffect(() => {
    if (!customStatusModalOpen) return;
    announceOverlayOpen('custom-status-modal');
    const unsub = subscribeOverlayClose('custom-status-modal', () => {
      closeCustomStatusModal();
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving && !clearing) {
        closeCustomStatusModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      unsub();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [customStatusModalOpen, closeCustomStatusModal, saving, clearing]);

  if (!customStatusModalOpen || typeof document === 'undefined') {
    return null;
  }

  const displayUsername = account
    ? account.linkedMinecraft?.currentUsername ??
      account.linkedDiscord?.globalName ??
      account.handle
    : 'Player';

  const trimmedLabel = label.trim();
  const previewLabel = trimmedLabel || 'Your custom status';
  const normalizedHex = HEX_COLOR_RE.test(colorHex) ? colorHex.toUpperCase() : '#22C55E';

  const applyColor = (next: string) => {
    const upper = next.toUpperCase();
    setColorHex(upper);
    setHexDraft(upper);
  };

  const handleHexInputChange = (value: string) => {
    const raw = value.trim();
    const withHash = raw && !raw.startsWith('#') ? `#${raw}` : raw;
    setHexDraft(withHash.slice(0, 7));
    if (HEX_COLOR_RE.test(withHash)) {
      setColorHex(withHash.toUpperCase());
    }
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (!isMaplePlusSubscriber || saving || clearing) return;
    if (!trimmedLabel) {
      setError('Enter a status name.');
      return;
    }
    if (trimmedLabel.length > MAX_STATUS_LENGTH) {
      setError(`Status name must be ${MAX_STATUS_LENGTH} characters or fewer.`);
      return;
    }
    const candidateHex = hexDraft.trim();
    if (!HEX_COLOR_RE.test(candidateHex)) {
      setError('Enter a valid hex color like #22C55E.');
      return;
    }

    setSaving(true);
    setError(null);
    const res = await dashboardApiFetch('/api/v1/account/custom-status', {
      method: 'PUT',
      body: JSON.stringify({
        label: trimmedLabel,
        colorHex: candidateHex.toUpperCase(),
        muteNotifications,
      }),
    });
    setSaving(false);

    if (!res.ok) {
      setError(res.data.error ?? 'Could not save custom status.');
      return;
    }

    await refreshSession();
    window.dispatchEvent(new CustomEvent(CUSTOM_STATUS_UPDATED_EVENT));
    closeCustomStatusModal();
  };

  const handleClear = async () => {
    if (saving || clearing) return;
    setClearing(true);
    setError(null);
    const res = await dashboardApiFetch('/api/v1/account/custom-status', {
      method: 'DELETE',
    });
    setClearing(false);

    if (!res.ok) {
      setError(res.data.error ?? 'Could not clear custom status.');
      return;
    }

    await refreshSession();
    window.dispatchEvent(new CustomEvent(CUSTOM_STATUS_UPDATED_EVENT));
    closeCustomStatusModal();
  };

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="custom-status-modal-title"
      data-maple-popover="true"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-xs dark:bg-black/45"
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving && !clearing) {
          closeCustomStatusModal();
        }
      }}
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-white/75 bg-white/58 p-5 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_22px_54px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.92)] sm:p-6 dark:border-white/[0.16] dark:bg-[#19191D]/62 dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <MaplePlusBadge sizeClassName="h-4 w-4" />
              <h2
                id="custom-status-modal-title"
                className="font-display text-lg font-extrabold tracking-[-0.01em] text-slate-950 dark:text-white"
              >
                Custom status
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-[#B5AEA8]">
              Visible to everyone in the Friends Zone and inside Maple Client.
            </p>
          </div>
          <button
            type="button"
            disabled={saving || clearing}
            onClick={closeCustomStatusModal}
            aria-label="Close custom status dialog"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-900/[0.06] hover:text-slate-900 disabled:opacity-50 dark:text-[#A5A09B] dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {!isMaplePlusSubscriber ? (
          <div className="mt-5 rounded-2xl border border-amber-500/30 bg-amber-500/[0.08] p-4 text-center dark:border-amber-400/25 dark:bg-amber-500/[0.1]">
            <p className="text-sm font-bold text-amber-900 dark:text-amber-200">
              Maple+ perk
            </p>
            <p className="mt-1 text-xs text-amber-900/80 dark:text-amber-100/80">
              Subscribe to Maple+ to create custom statuses with colors and Do not disturb mode.
            </p>
            <button
              type="button"
              onClick={() => {
                closeCustomStatusModal();
                openMaplePlusSection(navigate, {isSupportSurface, isPanelSurface});
              }}
              className="mt-4 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#E25303] to-[#C74602] px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:brightness-110"
            >
              <MaplePlusBadge sizeClassName="h-3.5 w-3.5" />
              <span>View Maple+ plans</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleSave} className="mt-5 flex flex-col gap-4">
            {/* Live Preview */}
            <div className="flex items-center gap-3 rounded-2xl border border-slate-900/[0.08] bg-white/45 px-3.5 py-3 dark:border-white/[0.1] dark:bg-white/[0.05]">
              <AccountAvatar
                account={account}
                sizeClassName="h-10 w-10"
                roundedClassName="rounded-xl"
                showOnlineDot
                customStatusColorHex={normalizedHex}
                customStatusLabel={previewLabel}
                muteNotifications={muteNotifications}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-slate-950 dark:text-white">
                  {displayUsername}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <span
                    className="inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
                    style={{
                      borderColor: `${normalizedHex}55`,
                      backgroundColor: `${normalizedHex}1C`,
                      color: normalizedHex,
                    }}
                  >
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{backgroundColor: normalizedHex}}
                    />
                    <span className="truncate">{previewLabel}</span>
                    {muteNotifications && (
                      <BellOff
                        className="h-3 w-3 shrink-0"
                        aria-label="Notifications muted"
                      />
                    )}
                  </span>
                </div>
              </div>
            </div>

            {/* Status Name */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label
                  htmlFor="custom-status-name"
                  className="text-xs font-bold tracking-wide text-slate-700 uppercase dark:text-[#CFC9C3]"
                >
                  Status name
                </label>
                <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#9A948E]">
                  {label.length}/{MAX_STATUS_LENGTH}
                </span>
              </div>
              <input
                id="custom-status-name"
                type="text"
                value={label}
                maxLength={MAX_STATUS_LENGTH}
                onChange={(event) => {
                  setLabel(event.target.value);
                  if (error) setError(null);
                }}
                placeholder="e.g. Grinding Bedwars, Recording, Busy"
                autoFocus
                className="h-11 w-full rounded-xl border border-[#E25303]/18 bg-[#FFF8F4] px-3.5 text-sm text-slate-950 placeholder:text-slate-400 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1] dark:placeholder:text-[#7E7872] dark:focus:border-[#F09A5A]"
              />
            </div>

            {/* Status Color */}
            <div>
              <span className="mb-2 block text-xs font-bold tracking-wide text-slate-700 uppercase dark:text-[#CFC9C3]">
                Color
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {COLOR_SWATCHES.map((swatch) => {
                  const selected = normalizedHex === swatch.hex;
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      title={swatch.name}
                      aria-label={`Select ${swatch.name} color`}
                      aria-pressed={selected}
                      onClick={() => applyColor(swatch.hex)}
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition-transform hover:scale-110 ${
                        selected
                          ? 'ring-2 ring-slate-900 ring-offset-2 ring-offset-white dark:ring-white dark:ring-offset-[#19191D]'
                          : 'ring-1 ring-black/10 dark:ring-white/15'
                      }`}
                      style={{backgroundColor: swatch.hex}}
                    >
                      {selected && (
                        <Check className="h-3.5 w-3.5 text-white drop-shadow" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="mt-2.5 flex items-center gap-2.5">
                <label className="relative inline-flex h-9 w-11 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-slate-900/12 dark:border-white/15">
                  <input
                    type="color"
                    value={normalizedHex}
                    onChange={(event) => applyColor(event.target.value)}
                    aria-label="Pick custom status color"
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                  <span
                    className="h-full w-full"
                    style={{backgroundColor: normalizedHex}}
                    aria-hidden="true"
                  />
                </label>
                <input
                  type="text"
                  value={hexDraft}
                  onChange={(event) => handleHexInputChange(event.target.value)}
                  maxLength={7}
                  aria-label="Hex color code"
                  placeholder="#22C55E"
                  className="h-9 w-28 rounded-xl border border-slate-900/12 bg-white px-3 font-mono text-xs font-semibold uppercase text-slate-900 focus:border-[#E25303] focus:outline-none dark:border-white/14 dark:bg-[#141416] dark:text-[#F5F3F1] dark:focus:border-[#F09A5A]"
                />
              </div>
            </div>

            {/* Do Not Disturb Toggle */}
            <button
              type="button"
              role="switch"
              aria-checked={muteNotifications}
              onClick={() => setMuteNotifications((prev) => !prev)}
              className={`flex w-full items-center justify-between gap-3 rounded-2xl border p-3.5 text-left transition-colors ${
                muteNotifications
                  ? 'border-red-500/35 bg-red-500/[0.08] dark:border-red-400/30 dark:bg-red-500/[0.12]'
                  : 'border-slate-900/10 bg-slate-50/80 hover:bg-slate-100/80 dark:border-white/10 dark:bg-white/[0.04] dark:hover:bg-white/[0.07]'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <span
                  className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                    muteNotifications
                      ? 'bg-red-500/20 text-red-600 dark:text-red-300'
                      : 'bg-slate-900/[0.06] text-slate-600 dark:bg-white/[0.08] dark:text-[#B5AEA8]'
                  }`}
                >
                  {muteNotifications ? (
                    <BellOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Bell className="h-4 w-4" aria-hidden="true" />
                  )}
                </span>
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    Do not disturb
                  </p>
                  <p className="text-[11.5px] leading-snug text-slate-600 dark:text-[#A5A09B]">
                    Mute notification alerts while this status is active.
                  </p>
                </div>
              </div>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  muteNotifications ? 'bg-red-500' : 'bg-slate-300 dark:bg-white/20'
                }`}
              >
                <span
                  className={`inline-block h-4.5 w-4.5 rounded-full bg-white shadow transition-transform ${
                    muteNotifications ? 'translate-x-[22px]' : 'translate-x-[3px]'
                  }`}
                />
              </span>
            </button>

            {error && (
              <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300">
                {error}
              </p>
            )}

            <div className="mt-1 flex items-center justify-between gap-2 border-t border-slate-900/[0.08] pt-4 dark:border-white/[0.08]">
              <div>
                {existingStatus && (
                  <button
                    type="button"
                    disabled={saving || clearing}
                    onClick={() => void handleClear()}
                    className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-red-600 transition-colors hover:bg-red-500/10 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-500/15"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{clearing ? 'Clearing...' : 'Clear status'}</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving || clearing}
                  onClick={closeCustomStatusModal}
                  className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-900/[0.06] hover:text-slate-900 disabled:opacity-50 dark:text-[#B5AEA8] dark:hover:bg-white/[0.08] dark:hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || clearing || !trimmedLabel}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#E25303] to-[#C74602] px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:brightness-110 disabled:opacity-50"
                >
                  <span>{saving ? 'Saving...' : 'Save status'}</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
