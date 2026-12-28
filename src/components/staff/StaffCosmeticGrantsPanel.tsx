import {FormEvent, useEffect, useState} from 'react';
import {AlertTriangle, Gift, Loader2, Search, ShieldCheck, Trash2, Users} from 'lucide-react';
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

interface GroupSummary {
  key: string;
  label: string;
  count: number;
  kind: 'special' | 'role';
}

interface StaffCosmeticGrantsPanelProps {
  cosmetics: StoreCosmeticDto[];
  isAdmin: boolean;
  onFeedback: (feedback: {ok: boolean; text: string} | null) => void;
}

const PAID_SOURCES = new Set(['tebex', 'shards_purchase', 'gift']);

const SOURCE_LABELS: Record<string, string> = {
  tebex: 'Tebex Purchase',
  shards_purchase: 'Maple Shards Purchase',
  gift: 'Player Gift',
  admin_grant: 'Staff Free Grant',
  free_campaign_claim: 'Free Claim',
  system_role: 'System Role',
  migration: 'Migration',
  partner_plugin: 'Partner Plugin',
};

type GrantsMode = 'single' | 'all' | 'users' | 'groups' | 'revoke';

export function StaffCosmeticGrantsPanel({
  cosmetics,
  isAdmin,
  onFeedback,
}: StaffCosmeticGrantsPanelProps) {
  const [mode, setMode] = useState<GrantsMode>('single');

  // Single-player state
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [player, setPlayer] = useState<LookupPlayer | null>(null);
  const [entitlements, setEntitlements] = useState<StaffEntitlementRow[]>([]);
  const [selectedCosmeticId, setSelectedCosmeticId] = useState(cosmetics[0]?.id ?? '');
  const [reason, setReason] = useState('');
  const [granting, setGranting] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  // Bulk grant / revoke state
  const [bulkCosmeticId, setBulkCosmeticId] = useState(cosmetics[0]?.id ?? '');
  const [bulkReason, setBulkReason] = useState('');
  const [bulkExpiresAt, setBulkExpiresAt] = useState('');
  const [bulkUsersText, setBulkUsersText] = useState('');
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [groupSummaries, setGroupSummaries] = useState<GroupSummary[]>([]);
  const [totalVerifiedPlayers, setTotalVerifiedPlayers] = useState<number | null>(null);
  const [confirmAllChecked, setConfirmAllChecked] = useState(false);
  const [allowPaidRevoke, setAllowPaidRevoke] = useState(false);
  const [confirmRevokeChecked, setConfirmRevokeChecked] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkSummary, setBulkSummary] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedCosmeticId && cosmetics.length > 0) {
      setSelectedCosmeticId(cosmetics[0].id);
    }
    if (!bulkCosmeticId && cosmetics.length > 0) {
      setBulkCosmeticId(cosmetics[0].id);
    }
  }, [cosmetics, selectedCosmeticId, bulkCosmeticId]);

  useEffect(() => {
    if (!isAdmin || (mode !== 'all' && mode !== 'groups')) return;
    let active = true;
    void (async () => {
      const res = await mapleApiRequest<{
        totalVerifiedPlayers?: number;
        groups?: GroupSummary[];
      }>('/api/v1/staff/cosmetics/grants/groups');
      if (!active || !res.ok) return;
      setTotalVerifiedPlayers(Number(res.data.totalVerifiedPlayers ?? 0));
      setGroupSummaries(Array.isArray(res.data.groups) ? res.data.groups : []);
    })();
    return () => {
      active = false;
    };
  }, [isAdmin, mode]);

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
        text: `Revoked grant for ${cosmeticNameById.get(row.itemKey) ?? row.itemKey}. Paid entitlements remain untouched.`,
      });
    } finally {
      setRevokingId(null);
    }
  };

  const handleBulkGrant = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !bulkCosmeticId) return;
    if (mode === 'all' && !confirmAllChecked) {
      onFeedback({ok: false, text: 'Please confirm granting to all verified players first.'});
      return;
    }

    const userQueries =
      mode === 'users'
        ? bulkUsersText
            .split(/[\n,;]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;

    if (mode === 'users' && (!userQueries || userQueries.length === 0)) {
      onFeedback({ok: false, text: 'Enter at least one player username, UUID, handle, or email.'});
      return;
    }
    if (mode === 'groups' && selectedGroups.length === 0) {
      onFeedback({ok: false, text: 'Select at least one group or role.'});
      return;
    }

    setBulkBusy(true);
    setBulkSummary(null);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{
        cosmeticName?: string;
        grantedCount?: number;
        skippedAlreadyOwnedCount?: number;
        notFoundTargets?: string[];
        error?: string;
      }>('/api/v1/staff/cosmetics/grants/bulk', {
        method: 'POST',
        body: JSON.stringify({
          cosmeticId: bulkCosmeticId,
          targetMode: mode,
          ...(userQueries ? {userQueries} : {}),
          ...(mode === 'groups' ? {groups: selectedGroups} : {}),
          ...(bulkExpiresAt.trim() ? {expiresAtIso: new Date(bulkExpiresAt).toISOString()} : {}),
          reason: bulkReason.trim() || `Bulk grant (${mode})`,
        }),
      });
      if (!res.ok) {
        onFeedback({ok: false, text: res.data?.error || 'Bulk grant failed.'});
        return;
      }
      const notFound = res.data.notFoundTargets ?? [];
      const summary = `Granted "${res.data.cosmeticName ?? ''}" to ${res.data.grantedCount ?? 0} player(s) (${res.data.skippedAlreadyOwnedCount ?? 0} already owned${notFound.length ? `, ${notFound.length} not found: ${notFound.slice(0, 5).join(', ')}` : ''}).`;
      setBulkSummary(summary);
      setConfirmAllChecked(false);
      onFeedback({ok: true, text: summary});
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkRevoke = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !bulkCosmeticId) return;
    if (!confirmRevokeChecked) {
      onFeedback({ok: false, text: 'Please confirm revoking grants before proceeding.'});
      return;
    }
    setBulkBusy(true);
    setBulkSummary(null);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{
        cosmeticName?: string;
        revokedCount?: number;
        protectedPaidCount?: number;
        error?: string;
      }>('/api/v1/staff/cosmetics/grants/revoke-bulk', {
        method: 'POST',
        body: JSON.stringify({
          cosmeticId: bulkCosmeticId,
          targetMode: 'all_grants',
          allowPaidRevoke,
          reason: bulkReason.trim() || 'Admin bulk grant revoke',
        }),
      });
      if (!res.ok) {
        onFeedback({ok: false, text: res.data?.error || 'Bulk revoke failed.'});
        return;
      }
      const summary = `Revoked ${res.data.revokedCount ?? 0} grant(s) for "${res.data.cosmeticName ?? ''}" (${res.data.protectedPaidCount ?? 0} paid grants protected).`;
      setBulkSummary(summary);
      setConfirmRevokeChecked(false);
      setAllowPaidRevoke(false);
      onFeedback({ok: true, text: summary});
    } finally {
      setBulkBusy(false);
    }
  };

  const cosmeticEntitlements = entitlements.filter((r) => r.entitlementType === 'cosmetic');

  const tabs: {id: GrantsMode; label: string}[] = [
    {id: 'single', label: 'Single Player'},
    {id: 'all', label: 'All Players'},
    {id: 'users', label: 'Selected Users'},
    {id: 'groups', label: 'Groups / Roles'},
    {id: 'revoke', label: 'Bulk Revoke'},
  ];

  return (
    <section className="rounded-2xl border border-slate-900/10 bg-white p-5 dark:border-white/10 dark:bg-[#17171B]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-950 dark:text-white">
            <Users className="h-4 w-4 text-[#E25303]" aria-hidden="true" />
            <span>Cosmetic Grants, Bulk Distribution &amp; Revocation</span>
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#A5A09B]">
            Grant cosmetics to individuals, selected lists, groups, or all verified players with full audit logs. Paid Tebex, Shards, and gift purchases are protected by default.
          </p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-1.5 border-b border-slate-900/10 pb-3 dark:border-white/10">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setMode(tab.id);
              setBulkSummary(null);
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              mode === tab.id
                ? 'bg-[#E25303] text-white'
                : 'border border-slate-900/10 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:hover:bg-[#1F1F25] dark:border-white/10 dark:bg-[#111114] dark:text-[#C7C2BC]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {mode === 'single' ? (
        <>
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
        </>
      ) : !isAdmin ? (
        <p className="mt-4 text-xs text-amber-700 dark:text-amber-300">
          Administrator authorization is required for bulk cosmetic grants and revocations.
        </p>
      ) : mode === 'revoke' ? (
        <form onSubmit={handleBulkRevoke} className="mt-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                Cosmetic to Revoke
              </label>
              <select
                value={bulkCosmeticId}
                onChange={(e) => setBulkCosmeticId(e.target.value)}
                className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#111114] dark:text-white"
              >
                {cosmetics.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                Audit Reason
              </label>
              <input
                type="text"
                value={bulkReason}
                onChange={(e) => setBulkReason(e.target.value)}
                placeholder="Reason recorded in audit logs"
                className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#111114] dark:text-white"
              />
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
            <input
              type="checkbox"
              checked={allowPaidRevoke}
              onChange={(e) => setAllowPaidRevoke(e.target.checked)}
            />
            <span>Override protection and also revoke paid purchases / gifts (dangerous)</span>
          </label>
          <label className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            <input
              type="checkbox"
              checked={confirmRevokeChecked}
              onChange={(e) => setConfirmRevokeChecked(e.target.checked)}
            />
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>I confirm revoking active grants for this cosmetic ({allowPaidRevoke ? 'including paid records' : 'free & admin grants only'}).</span>
          </label>
          <button
            type="submit"
            disabled={bulkBusy || !bulkCosmeticId || !confirmRevokeChecked}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
          >
            {bulkBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
            <span>Revoke Grants</span>
          </button>
          {bulkSummary && (
            <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium text-slate-800 dark:bg-[#111114] dark:text-[#D2CCC6]">
              {bulkSummary}
            </p>
          )}
        </form>
      ) : (
        <form onSubmit={handleBulkGrant} className="mt-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                Cosmetic
              </label>
              <select
                value={bulkCosmeticId}
                onChange={(e) => setBulkCosmeticId(e.target.value)}
                className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#111114] dark:text-white"
              >
                {cosmetics.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.isPublished ? '' : '(Draft)'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                Audit Reason
              </label>
              <input
                type="text"
                value={bulkReason}
                onChange={(e) => setBulkReason(e.target.value)}
                placeholder="e.g. Launch gift, community event"
                className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#111114] dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                Optional Expiry (blank = permanent)
              </label>
              <input
                type="datetime-local"
                value={bulkExpiresAt}
                onChange={(e) => setBulkExpiresAt(e.target.value)}
                className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#111114] dark:text-white"
              />
            </div>
          </div>

          {mode === 'users' && (
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                Players (usernames, UUIDs, Maple handles, or emails — comma or newline separated)
              </label>
              <textarea
                rows={4}
                value={bulkUsersText}
                onChange={(e) => setBulkUsersText(e.target.value)}
                placeholder="Steve&#10;Alex&#10;user@example.com"
                className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#111114] dark:text-white"
              />
            </div>
          )}

          {mode === 'groups' && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {groupSummaries.length === 0 ? (
                <p className="text-xs text-slate-500">Loading player groups…</p>
              ) : (
                groupSummaries.map((g) => {
                  const checked = selectedGroups.includes(g.key);
                  return (
                    <label
                      key={g.key}
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                        checked
                          ? 'border-[#E25303] bg-[#FFF5EE] text-[#9E3902] dark:bg-[#2A1A12] dark:text-[#F09A5A]'
                          : 'border-slate-900/10 bg-slate-50 text-slate-700 dark:border-white/10 dark:bg-[#111114] dark:text-[#C7C2BC]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 font-semibold">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSelectedGroups((prev) =>
                              e.target.checked
                                ? [...prev, g.key]
                                : prev.filter((k) => k !== g.key),
                            )
                          }
                        />
                        {g.label}
                      </span>
                      <span className="font-mono text-[11px] opacity-80">{g.count}</span>
                    </label>
                  );
                })
              )}
            </div>
          )}

          {mode === 'all' && (
            <label className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              <input
                type="checkbox"
                checked={confirmAllChecked}
                onChange={(e) => setConfirmAllChecked(e.target.checked)}
              />
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>
                I confirm granting this cosmetic to all{' '}
                <strong>{totalVerifiedPlayers ?? 'verified'}</strong> Minecraft player(s) (players who already own it are skipped automatically).
              </span>
            </label>
          )}

          <button
            type="submit"
            disabled={bulkBusy || !bulkCosmeticId || (mode === 'all' && !confirmAllChecked)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-50"
          >
            {bulkBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Gift className="h-3.5 w-3.5" />}
            <span>
              {mode === 'all'
                ? 'Grant to All Players'
                : mode === 'groups'
                  ? 'Grant to Selected Groups'
                  : 'Grant to Selected Players'}
            </span>
          </button>

          {bulkSummary && (
            <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 dark:bg-emerald-950/35 dark:text-emerald-200">
              {bulkSummary}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
