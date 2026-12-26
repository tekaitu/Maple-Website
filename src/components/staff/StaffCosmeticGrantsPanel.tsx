import {FormEvent, useState} from 'react';
import {Gift, Loader2, Search, ShieldCheck, Trash2} from 'lucide-react';
import type {StoreCosmeticDto} from '../../../shared/bbmodel';
import {mapleApiRequest} from '../../context/PlatformContext';

interface StaffEntitlementRow {
  id: string;
  minecraftUuid: string;
  entitlementType: string;
  itemKey: string;
  source: string;
  status: 'active' | 'expired' | 'revoked';
  grantedByUserId: string | null;
  grantedAtIso: string;
  revokedAtIso: string | null;
  revokedReason: string | null;
  metadata: Record<string, unknown>;
}

interface LookupPlayer {
  minecraftUuid: string;
  username: string;
  handle: string | null;
}

interface StaffCosmeticGrantsPanelProps {
  cosmetics: StoreCosmeticDto[];
  isAdmin: boolean;
  onFeedback: (feedback: {ok: boolean; text: string} | null) => void;
}

const PAID_SOURCES = new Set(['tebex', 'shards_purchase', 'gift']);

const SOURCE_LABELS: Record<string, string> = {
  tebex: 'Tebex Purchase',
  shards_purchase: "Maple Shards Purchase",
  gift: 'Player Gift',
  admin_grant: 'Staff Free Grant',
  system_role: 'System Role',
  migration: 'Migration',
  partner_plugin: 'Partner Plugin',
};

export function StaffCosmeticGrantsPanel({
  cosmetics,
  isAdmin,
  onFeedback,
}: StaffCosmeticGrantsPanelProps) {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [player, setPlayer] = useState<LookupPlayer | null>(null);
  const [entitlements, setEntitlements] = useState<StaffEntitlementRow[]>([]);
  const [selectedCosmeticId, setSelectedCosmeticId] = useState('');
  const [reason, setReason] = useState('');
  const [granting, setGranting] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const cosmeticNameById = new Map<string, string>();
  for (const c of cosmetics) {
    cosmeticNameById.set(c.id, c.name);
    cosmeticNameById.set(c.slug, c.name);
  }

  const handleLookup = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      onFeedback({ok: false, text: 'Enter a Minecraft username, UUID, Maple handle, or email.'});
      return;
    }
    setSearching(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{
        player: LookupPlayer;
        summary: {entitlements: StaffEntitlementRow[]};
      }>(`/api/v1/staff/entitlements/lookup?query=${encodeURIComponent(trimmed)}`);
      if (!res.ok || !res.data?.player) {
        setPlayer(null);
        setEntitlements([]);
        onFeedback({ok: false, text: res.data?.error || 'Player not found.'});
        return;
      }
      setPlayer(res.data.player);
      setEntitlements(res.data.summary?.entitlements ?? []);
      if (!selectedCosmeticId && cosmetics.length > 0) {
        setSelectedCosmeticId(cosmetics[0].id);
      }
    } finally {
      setSearching(false);
    }
  };

  const handleGrant = async (e: FormEvent) => {
    e.preventDefault();
    if (!player || !selectedCosmeticId) return;
    setGranting(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{
        entitlement: StaffEntitlementRow;
        summary: {entitlements: StaffEntitlementRow[]};
      }>('/api/v1/staff/entitlements/grant', {
        method: 'POST',
        body: JSON.stringify({
          minecraftUuid: player.minecraftUuid,
          entitlementType: 'cosmetic',
          itemKey: selectedCosmeticId,
          reason: reason.trim() || 'Free staff cosmetic grant',
        }),
      });
      if (!res.ok) {
        onFeedback({ok: false, text: res.data?.error || 'Unable to grant cosmetic.'});
        return;
      }
      setEntitlements(res.data?.summary?.entitlements ?? []);
      setReason('');
      onFeedback({
        ok: true,
        text: `Granted ${cosmeticNameById.get(selectedCosmeticId) ?? selectedCosmeticId} to ${player.username}.`,
      });
    } finally {
      setGranting(false);
    }
  };

  const handleRevoke = async (row: StaffEntitlementRow) => {
    if (!player) return;
    setRevokingId(row.id);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{
        summary: {entitlements: StaffEntitlementRow[]};
      }>(`/api/v1/staff/entitlements/${encodeURIComponent(row.id)}/revoke`, {
        method: 'POST',
        body: JSON.stringify({reason: 'Manual admin grant revoked from Staff Panel'}),
      });
      if (!res.ok) {
        onFeedback({ok: false, text: res.data?.error || 'Unable to revoke entitlement.'});
        return;
      }
      setEntitlements(res.data?.summary?.entitlements ?? []);
      onFeedback({
        ok: true,
        text: `Revoked staff grant for ${cosmeticNameById.get(row.itemKey) ?? row.itemKey}. Any paid entitlement remains untouched.`,
      });
    } finally {
      setRevokingId(null);
    }
  };

  const cosmeticEntitlements = entitlements.filter((r) => r.entitlementType === 'cosmetic');

  return (
    <section className="rounded-2xl border border-slate-900/10 bg-white p-5 dark:border-white/10 dark:bg-[#17171B]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-950 dark:text-white">
            <Gift className="h-4 w-4 text-[#E25303]" aria-hidden="true" />
            <span>Free Cosmetic Grants &amp; Audit</span>
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#A5A09B]">
            Grant a cosmetic directly to a player with an audit reason. Paid purchases and gifts are protected from manual revocation.
          </p>
        </div>
      </div>

      <form onSubmit={handleLookup} className="mt-4 flex flex-wrap gap-2">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Minecraft username, UUID, Maple handle, or email…"
          className="min-w-[220px] flex-1 rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#111114] dark:text-white"
        />
        <button
          type="submit"
          disabled={searching}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-900/12 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:border-white/15 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-100"
        >
          {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
          <span>Find Player</span>
        </button>
      </form>

      {player && (
        <div className="mt-5 space-y-4 border-t border-slate-900/10 pt-4 dark:border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <span className="font-bold text-slate-950 dark:text-white">{player.username}</span>
              {player.handle && (
                <span className="ml-2 text-slate-500 dark:text-[#9A948E]">@{player.handle}</span>
              )}
              <span className="ml-2 font-mono text-[11px] text-slate-400">{player.minecraftUuid}</span>
            </div>
          </div>

          {isAdmin ? (
            <form onSubmit={handleGrant} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <select
                value={selectedCosmeticId}
                onChange={(e) => setSelectedCosmeticId(e.target.value)}
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#111114] dark:text-white"
              >
                {cosmetics.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.isPublished ? '' : '(Draft)'}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Reason (e.g. Creator reward, giveaway)"
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#111114] dark:text-white"
              />
              <button
                type="submit"
                disabled={granting || !selectedCosmeticId}
                className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-60"
              >
                {granting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Gift className="h-3.5 w-3.5" />}
                <span>Grant Free Cosmetic</span>
              </button>
            </form>
          ) : (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              Only administrators can issue or revoke free cosmetic grants.
            </p>
          )}

          {cosmeticEntitlements.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-[#9A948E]">
              No cosmetic grants or purchases recorded for this player yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-900/[0.08] rounded-xl border border-slate-900/10 dark:divide-white/[0.08] dark:border-white/10">
              {cosmeticEntitlements.map((row) => {
                const isProtected = PAID_SOURCES.has(row.source);
                const label = cosmeticNameById.get(row.itemKey) ?? row.itemKey;
                const reasonText =
                  typeof row.metadata?.reason === 'string' ? row.metadata.reason : null;
                return (
                  <div
                    key={row.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-950 dark:text-white">
                        {label}
                        <span
                          className={`ml-2 text-[11px] font-medium ${
                            row.status === 'active'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {row.status}
                        </span>
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#9A948E]">
                        {SOURCE_LABELS[row.source] ?? row.source} ·{' '}
                        {new Date(row.grantedAtIso).toLocaleDateString()}
                        {reasonText ? ` · ${reasonText}` : ''}
                      </p>
                    </div>
                    {isProtected ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Protected
                      </span>
                    ) : row.status === 'active' && isAdmin ? (
                      <button
                        type="button"
                        disabled={revokingId === row.id}
                        onClick={() => void handleRevoke(row)}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 dark:text-red-300 dark:hover:bg-red-950/40"
                      >
                        {revokingId === row.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Trash2 className="h-3 w-3" />
                        )}
                        Revoke Grant
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
