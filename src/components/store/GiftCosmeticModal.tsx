import {FormEvent, useEffect, useState} from 'react';
import {AlertCircle, CheckCircle2, Gift, Loader2, Search, X} from 'lucide-react';
import {mapleApiRequest} from '../../context/PlatformContext';
import type {StoreCosmeticItem} from '../../types/platform';
import {MapleShardIcon} from '../MapleShardIcon';

interface RecipientPreview {
  minecraftUuid: string;
  username: string;
  mapleHandle: string | null;
  skinUrl: string;
  alreadyOwnsCosmetic: boolean;
  isSelf: boolean;
}

interface GiftCosmeticModalProps {
  cosmetic: StoreCosmeticItem;
  currentBalance: number;
  signedIn: boolean;
  onClose: () => void;
  onSignIn: () => void;
  onGiftSuccess: (message: string, newBalance: number) => void;
}

export function GiftCosmeticModal({
  cosmetic,
  currentBalance,
  signedIn,
  onClose,
  onSignIn,
  onGiftSuccess,
}: GiftCosmeticModalProps) {
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState('');
  const [searching, setSearching] = useState(false);
  const [recipient, setRecipient] = useState<RecipientPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `gift_${crypto.randomUUID()}`
      : `gift_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`,
  );

  useEffect(() => {
    setIdempotencyKey(
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `gift_${crypto.randomUUID()}`
        : `gift_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`,
    );
  }, [cosmetic.id]);

  const insufficientBalance = currentBalance < cosmetic.priceShards;
  const canSend =
    Boolean(recipient) &&
    !recipient?.isSelf &&
    !recipient?.alreadyOwnsCosmetic &&
    !insufficientBalance &&
    !sending;

  const handleLookup = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setError('Enter a verified Minecraft username, UUID, or Maple handle.');
      return;
    }
    setSearching(true);
    setError(null);
    setRecipient(null);
    try {
      const res = await mapleApiRequest<{recipient: RecipientPreview}>(
        `/api/v1/store/gift/recipient?query=${encodeURIComponent(trimmed)}&cosmeticId=${encodeURIComponent(cosmetic.id)}`,
      );
      if (!res.ok || !res.data?.recipient) {
        setError(res.data?.error || 'No verified Maple player found for that username or handle.');
        return;
      }
      setRecipient(res.data.recipient);
    } finally {
      setSearching(false);
    }
  };

  const handleConfirmGift = async () => {
    if (!recipient || !canSend) return;
    setSending(true);
    setError(null);
    try {
      const res = await mapleApiRequest<{
        ok: boolean;
        message: string;
        newBalance: number;
      }>(`/api/v1/store/cosmetics/${encodeURIComponent(cosmetic.id)}/gift`, {
        method: 'POST',
        body: JSON.stringify({
          recipient: recipient.minecraftUuid,
          message: message.trim() || undefined,
          idempotencyKey,
        }),
      });
      if (!res.ok || !res.data?.ok) {
        setError(res.data?.error || 'Could not complete gift delivery.');
        return;
      }
      onGiftSuccess(res.data.message, res.data.newBalance);
      onClose();
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Gift ${cosmetic.name}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-xs dark:bg-black/45"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-white/75 bg-white/58 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_22px_54px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.92)] dark:border-white/[0.16] dark:bg-[#19191D]/62 dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-900/[0.08] px-5 py-4 dark:border-white/[0.1]">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-[#E25303] dark:text-[#F09A5A]">
              Gift Cosmetic
            </p>
            <h2 className="truncate font-display text-base font-bold text-slate-950 dark:text-white">
              {cosmetic.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close gift dialog"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-900/12 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-white/12 dark:text-[#A5A09B] dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {!signedIn ? (
            <div className="space-y-3 text-center">
              <p className="text-xs text-slate-600 dark:text-[#A5A09B]">
                Sign in with your verified Maple account to gift cosmetics using Shards.
              </p>
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex min-h-[40px] w-full items-center justify-center rounded-xl bg-[#E25303] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#C74602]"
              >
                Sign In to Gift
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between rounded-xl border border-slate-900/[0.08] bg-white/45 px-3.5 py-2.5 text-xs dark:border-white/[0.1] dark:bg-white/[0.05]">
                <span className="text-slate-500 dark:text-[#9A948E]">Gift cost</span>
                <span className="inline-flex items-center gap-1.5 font-mono font-bold tabular-nums text-slate-950 dark:text-white">
                  <MapleShardIcon className="h-4 w-4" />
                  <span>{cosmetic.priceShards.toLocaleString()} Shards</span>
                </span>
              </div>

              <form onSubmit={handleLookup} className="space-y-2">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#C7C2BC]">
                  Recipient (Minecraft username, UUID, or Maple handle)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Enter username or handle…"
                    className="min-w-0 flex-1 rounded-xl border border-slate-900/12 bg-white/60 px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-black/30 dark:text-white"
                  />
                  <button
                    type="submit"
                    disabled={searching}
                    className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-900/15 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:border-white/15 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-100"
                  >
                    {searching ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Search className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Find</span>
                  </button>
                </div>
              </form>

              {recipient && (
                <div className="flex items-center gap-3 rounded-xl border border-slate-900/[0.08] bg-white/45 p-3 dark:border-white/[0.1] dark:bg-white/[0.05]">
                  <img
                    src={recipient.skinUrl}
                    alt={recipient.username}
                    className="h-10 w-10 rounded-lg border border-slate-900/10 object-cover [image-rendering:pixelated] dark:border-white/10"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-slate-950 dark:text-white">
                      {recipient.username}
                    </p>
                    <p className="truncate text-[11px] text-slate-500 dark:text-[#9A948E]">
                      {recipient.isSelf
                        ? 'This is your own account — use Unlock instead.'
                        : recipient.alreadyOwnsCosmetic
                          ? 'Already owns this cosmetic.'
                          : 'Eligible to receive gift'}
                    </p>
                  </div>
                  {!recipient.isSelf && !recipient.alreadyOwnsCosmetic ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
                  )}
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#C7C2BC]">
                  Optional note
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Enjoy your new cosmetic!"
                  className="mt-1 w-full rounded-xl border border-slate-900/12 bg-white/60 px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-black/30 dark:text-white"
                />
              </div>

              {insufficientBalance && (
                <p className="rounded-xl border border-amber-500/30 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                  You need {(cosmetic.priceShards - currentBalance).toLocaleString()} more Shards to send this gift.
                </p>
              )}

              {error && (
                <p className="rounded-xl border border-red-500/30 bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">
                  {error}
                </p>
              )}

              <button
                type="button"
                disabled={!canSend}
                onClick={() => void handleConfirmGift()}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#E25303] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#C74602] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {sending ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Gift className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {sending
                    ? 'Sending gift…'
                    : recipient && !recipient.isSelf && !recipient.alreadyOwnsCosmetic
                      ? `Gift to ${recipient.username}`
                      : 'Confirm Gift'}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
