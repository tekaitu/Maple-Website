import {ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState} from 'react';
import {ImagePlus, Pencil, Plus, Star, Trash2, Upload, X} from 'lucide-react';
import {
  SERVER_BANNER_BEST_HEIGHT,
  SERVER_BANNER_BEST_WIDTH,
  inspectServerBanner,
  normalizeServerAddress,
  type ServerBannerDto,
} from '../../../shared/serverBanner';
import {mapleApiRequest} from '../../context/PlatformContext';
import type {MapleUserRole, PartnerServerDto} from '../../types/platform';

interface StaffServerBannersPanelProps {
  actorRole: MapleUserRole;
  partners: PartnerServerDto[];
  onFeedback: (feedback: {ok: boolean; text: string} | null) => void;
}

interface ChosenPicture {
  dataUrl: string;
  width: number;
  height: number;
}

const INPUT_CLASS =
  'mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white';
const LABEL_CLASS = 'block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]';
const SMALL_BUTTON_CLASS =
  'inline-flex items-center gap-1 rounded border border-slate-900/12 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 disabled:opacity-50 dark:border-white/15 dark:bg-[#141416] dark:text-white';

/** Reads the file and makes sure that both the game's rules and the browser accept it. */
async function readPicture(file: File): Promise<ChosenPicture> {
  const checked = inspectServerBanner(new Uint8Array(await file.arrayBuffer()));
  if (!checked.ok) throw new Error(checked.error);
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read this file.'));
    reader.readAsDataURL(file);
  });
  const image = new Image();
  image.src = dataUrl;
  await image.decode().catch(() => {
    throw new Error('This image is damaged. Save it again and retry.');
  });
  return {dataUrl, width: checked.image.width, height: checked.image.height};
}

/** The middle of the picture at half its brightness, as the game draws it. */
function BannerRowPreview({src, name, isPartner}: {src: string; name: string; isPartner: boolean}) {
  return (
    <div
      className="relative w-full overflow-hidden bg-black"
      style={{aspectRatio: `${SERVER_BANNER_BEST_WIDTH} / ${SERVER_BANNER_BEST_HEIGHT}`}}
    >
      <img src={src} alt="" className="absolute inset-0 h-full w-full object-cover brightness-50" />
      <div className="absolute inset-0 flex flex-col justify-center gap-0.5 px-[12%] font-mono text-[10px] leading-tight sm:text-xs">
        <span className="flex items-center gap-1 text-white">
          <span className="truncate">{name}</span>
          {isPartner && <Star className="h-3 w-3 shrink-0 fill-[#FFC83D] text-[#FFC83D]" aria-label="Maple partner" />}
        </span>
        <span className="truncate text-[#AAAAAA]">The server&apos;s own description</span>
      </div>
    </div>
  );
}

export function StaffServerBannersPanel({actorRole, partners, onFeedback}: StaffServerBannersPanelProps) {
  const canEdit = actorRole === 'admin' || actorRole === 'staff';
  const [banners, setBanners] = useState<ServerBannerDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<ServerBannerDto | 'new' | null>(null);
  const [address, setAddress] = useState('');
  const [label, setLabel] = useState('');
  const [picture, setPicture] = useState<ChosenPicture | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const loadBanners = useCallback(async () => {
    const res = await mapleApiRequest<{banners?: ServerBannerDto[]}>('/api/v1/staff/server-banners');
    if (res.ok && Array.isArray(res.data.banners)) setBanners(res.data.banners);
    else onFeedback({ok: false, text: res.data.error ?? 'Could not load server banners.'});
    setLoading(false);
  }, [onFeedback]);

  // A partner that is added, published or archived changes who gets a star.
  useEffect(() => {
    void loadBanners();
  }, [loadBanners, partners]);

  const publishedPartners = partners.filter((partner) => partner.status === 'published');
  const partnerAddresses = new Set(publishedPartners.map((partner) => normalizeServerAddress(partner.minecraftAddress)));
  const withoutBanner = publishedPartners.filter(
    (partner) => !banners.some((banner) => banner.address === normalizeServerAddress(partner.minecraftAddress)),
  );
  const partnerName = (serverAddress: string | null) =>
    publishedPartners.find((partner) => normalizeServerAddress(partner.minecraftAddress) === serverAddress)?.name;

  const openForm = (banner: ServerBannerDto | null, prefilledAddress = '') => {
    setEditing(banner ?? 'new');
    setAddress(banner?.address ?? prefilledAddress);
    setLabel(banner?.label ?? '');
    setPicture(null);
    onFeedback(null);
  };

  const choosePicture = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    onFeedback(null);
    try {
      setPicture(await readPicture(file));
    } catch (error) {
      onFeedback({ok: false, text: error instanceof Error ? error.message : 'Could not read this file.'});
    }
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit || !editing) return;
    if (editing === 'new' && !picture) {
      onFeedback({ok: false, text: 'Choose a banner image.'});
      return;
    }
    setBusy(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{banners?: ServerBannerDto[]}>(
        editing === 'new'
          ? '/api/v1/staff/server-banners'
          : `/api/v1/staff/server-banners/${encodeURIComponent(editing.id)}`,
        {
          method: editing === 'new' ? 'POST' : 'PATCH',
          body: JSON.stringify({address, label, ...(picture ? {dataUrl: picture.dataUrl} : {})}),
        },
      );
      if (!res.ok || !res.data.banners) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not save the banner.'});
        return;
      }
      setBanners(res.data.banners);
      setEditing(null);
      onFeedback({ok: true, text: 'Banner saved. Players see it within about an hour.'});
    } finally {
      setBusy(false);
    }
  };

  const remove = async (banner: ServerBannerDto) => {
    if (!canEdit || !window.confirm(`Remove the banner of ${banner.address}?`)) return;
    setBusy(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{banners?: ServerBannerDto[]}>(
        `/api/v1/staff/server-banners/${encodeURIComponent(banner.id)}`,
        {method: 'DELETE', body: JSON.stringify({})},
      );
      if (!res.ok || !res.data.banners) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not remove the banner.'});
        return;
      }
      setBanners(res.data.banners);
      if (editing !== 'new' && editing?.id === banner.id) setEditing(null);
      onFeedback({ok: true, text: `Removed the banner of ${banner.address}.`});
    } finally {
      setBusy(false);
    }
  };

  const formAddress = normalizeServerAddress(address);
  const previewSrc = picture?.dataUrl ?? (editing && editing !== 'new' ? editing.imagePath : null);

  return (
    <section className="space-y-4" aria-labelledby="server-banners-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            id="server-banners-title"
            className="font-display text-base font-extrabold text-slate-950 dark:text-white"
          >
            Server List Banners
          </h2>
          <p className="text-xs text-slate-600 dark:text-[#A5A09B]">
            The picture behind a server in the game&apos;s server list. Any server can have one. Only published partners
            get a star.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => (editing ? setEditing(null) : openForm(null))}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-white dark:text-black"
          >
            {editing ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            <span>{editing ? 'Cancel' : 'Add Banner'}</span>
          </button>
        )}
      </div>

      {editing && canEdit && (
        <form
          onSubmit={(event) => void save(event)}
          className="space-y-4 rounded-xl border border-[#E25303]/30 bg-white p-5 dark:border-white/15 dark:bg-[#19191D]"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className={LABEL_CLASS}>
              Server Address
              <input
                required
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                list="server-banner-partners"
                placeholder="play.example.com"
                className={`${INPUT_CLASS} font-mono normal-case`}
              />
              <datalist id="server-banner-partners">
                {withoutBanner.map((partner) => (
                  <option key={partner.id} value={partner.minecraftAddress}>
                    {partner.name}
                  </option>
                ))}
              </datalist>
            </label>
            <label className={LABEL_CLASS}>
              Note for the Team (Optional)
              <input
                value={label}
                maxLength={80}
                onChange={(event) => setLabel(event.target.value)}
                className={`${INPUT_CLASS} normal-case`}
              />
            </label>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
            Use the address that players type. A server with two addresses needs a banner for each.
          </p>

          <div className="space-y-2">
            {previewSrc && (
              <BannerRowPreview
                src={previewSrc}
                name={partnerName(formAddress) ?? (address.trim() || 'Server name')}
                isPartner={partnerAddresses.has(formAddress)}
              />
            )}
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => fileInput.current?.click()} className={SMALL_BUTTON_CLASS}>
                <Upload className="h-3 w-3" />
                <span>{previewSrc ? 'Choose Another Image' : 'Choose Image'}</span>
              </button>
              <input
                ref={fileInput}
                type="file"
                accept="image/png,image/jpeg"
                aria-label="Banner image"
                onChange={(event) => void choosePicture(event)}
                className="hidden"
              />
              <span className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                {picture ? `${picture.width} x ${picture.height}. ` : ''}
                PNG or JPEG, up to 2 MB. Best size: {SERVER_BANNER_BEST_WIDTH} x {SERVER_BANNER_BEST_HEIGHT}. The game
                shows the middle and darkens it.
              </span>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
            >
              {busy ? 'Saving…' : 'Save Banner'}
            </button>
          </div>
        </form>
      )}

      {loading || banners.length === 0 ? (
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-6 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#19191D]/90 dark:text-[#A5A09B]">
          {loading ? 'Loading banners…' : 'No server has a banner yet.'}
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {banners.map((banner) => (
            <li
              key={banner.id}
              className="space-y-3 rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90"
            >
              <BannerRowPreview
                src={banner.imagePath}
                name={partnerName(banner.address) ?? banner.address}
                isPartner={banner.isPartner}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs font-bold text-slate-950 dark:text-white">{banner.address}</p>
                  <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                    {banner.isPartner ? 'Partner' : 'Not a partner'} · {banner.width} x {banner.height}
                    {banner.label ? ` · ${banner.label}` : ''}
                  </p>
                </div>
                {canEdit && (
                  <div className="flex items-center gap-1.5">
                    <button type="button" disabled={busy} onClick={() => openForm(banner)} className={SMALL_BUTTON_CLASS}>
                      <Pencil className="h-3 w-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void remove(banner)}
                      aria-label={`Remove the banner of ${banner.address}`}
                      className="inline-flex items-center gap-1 rounded border border-red-500/30 bg-red-50 px-2 py-1 text-[10px] font-semibold text-red-700 disabled:opacity-50 dark:bg-red-950/40 dark:text-red-300"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {canEdit && !loading && withoutBanner.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-[#A5A09B]">
          <span>Partners without a banner:</span>
          {withoutBanner.map((partner) => (
            <button
              key={partner.id}
              type="button"
              onClick={() => openForm(null, partner.minecraftAddress)}
              className={SMALL_BUTTON_CLASS}
            >
              <ImagePlus className="h-3 w-3" />
              <span>{partner.name}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
