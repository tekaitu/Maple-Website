import {useCallback, useEffect, useState} from 'react';
import {AlertTriangle, CheckCircle2, Loader2, Shield, Trash2, Users} from 'lucide-react';
import type {StoreCosmeticDto} from '../../../../shared/bbmodel';
import {mapleApiRequest} from '../../../context/PlatformContext';

interface StaffCosmeticDistributionPanelProps {
  cosmetics: StoreCosmeticDto[];
  canEdit: boolean;
  onFeedback: (feedback: {ok: boolean; text: string}) => void;
  onRefreshCatalog: () => void;
}

interface GroupCounts {
  allVerified: number;
  maplePlus: number;
  roles: Array<{role: string; count: number}>;
}

interface OwnerRow {
  minecraftUuid: string;
  username: string;
  handle: string | null;
  grantId: string | null;
  source: string;
  grantKind: string | null;
  status: string;
  equipped: boolean;
  acquiredAtIso: string;
  expiresAtIso: string | null;
  protectedPaid: boolean;
}

interface DryRunPreview {
  targetedCount: number;
  wouldGrantCount: number;
  alreadyOwnedCount: number;
  unmatched: string[];
  expiresAtIso: string | null;
}

export function StaffCosmeticDistributionPanel({
  cosmetics,
  canEdit,
  onFeedback,
  onRefreshCatalog,
}: StaffCosmeticDistributionPanelProps) {
  const [selectedId, setSelectedId] = useState<string>(cosmetics[0]?.id ?? '');
  const [targetType, setTargetType] = useState<'single' | 'users' | 'group' | 'all'>('single');
  const [groupKey, setGroupKey] = useState<'all_verified' | 'maple_plus' | 'role'>('all_verified');
  const [roleName, setRoleName] = useState('player');
  const [identifiersText, setIdentifiersText] = useState('');
  const [durationDays, setDurationDays] = useState('');
  const [reason, setReason] = useState('');

  const [groups, setGroups] = useState<GroupCounts | null>(null);
  const [owners, setOwners] = useState<OwnerRow[]>([]);
  const [totalOwned, setTotalOwned] = useState(0);
  const [loadingOwners, setLoadingOwners] = useState(false);

  const [preview, setPreview] = useState<DryRunPreview | null>(null);
  const [busyPreview, setBusyPreview] = useState(false);
  const [busyGrant, setBusyGrant] = useState(false);
  const [revokingKey, setRevokingKey] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedId && cosmetics[0]?.id) {
      setSelectedId(cosmetics[0].id);
    }
  }, [cosmetics, selectedId]);

  const loadGroups = useCallback(async () => {
    const res = await mapleApiRequest<{groups: GroupCounts}>('/api/v1/staff/cosmetics/groups');
    if (res.ok) setGroups(res.data.groups);
  }, []);

  const loadOwners = useCallback(async (cosmeticId: string) => {
    if (!cosmeticId) return;
    setLoadingOwners(true);
    try {
      const res = await mapleApiRequest<{owners: OwnerRow[]; totalOwned: number}>(
        `/api/v1/staff/cosmetics/${encodeURIComponent(cosmeticId)}/owners?limit=100`,
      );
      if (res.ok) {
        setOwners(res.data.owners ?? []);
        setTotalOwned(res.data.totalOwned ?? 0);
      }
    } finally {
      setLoadingOwners(false);
    }
  }, []);

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  useEffect(() => {
    if (selectedId) {
      void loadOwners(selectedId);
      setPreview(null);
    }
  }, [selectedId, loadOwners]);

  const buildPayload = (dryRun: boolean) => ({
    targetType,
    groupKey: targetType === 'group' ? groupKey : undefined,
    roleName: targetType === 'group' && groupKey === 'role' ? roleName.trim() : undefined,
    identifiers:
      targetType === 'single' || targetType === 'users'
        ? identifiersText
            .split(/[\n,;]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        : [],
    durationDays: durationDays.trim() ? Math.max(1, Math.round(Number(durationDays) || 0)) : null,
    reason: reason.trim() || undefined,
    dryRun,
  });

  const handlePreview = async () => {
    if (!selectedId || !canEdit) return;
    setBusyPreview(true);
    try {
      const res = await mapleApiRequest<
        DryRunPreview & {ok?: boolean; error?: string}
      >(`/api/v1/staff/cosmetics/${encodeURIComponent(selectedId)}/grant`, {
        method: 'POST',
        body: JSON.stringify(buildPayload(true)),
      });
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not preview grant impact.'});
        return;
      }
      setPreview({
        targetedCount: res.data.targetedCount,
        wouldGrantCount: res.data.wouldGrantCount,
        alreadyOwnedCount: res.data.alreadyOwnedCount,
        unmatched: res.data.unmatched ?? [],
        expiresAtIso: res.data.expiresAtIso ?? null,
      });
    } finally {
      setBusyPreview(false);
    }
  };

  const handleExecuteGrant = async () => {
    if (!selectedId || !canEdit) return;
    setBusyGrant(true);
    try {
      const res = await mapleApiRequest<{
        grantedCount: number;
        alreadyOwnedCount: number;
        cosmeticName: string;
        unmatched?: string[];
        error?: string;
      }>(`/api/v1/staff/cosmetics/${encodeURIComponent(selectedId)}/grant`, {
        method: 'POST',
        body: JSON.stringify(buildPayload(false)),
      });
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Grant failed.'});
        return;
      }
      onFeedback({
        ok: true,
        text: `Granted "${res.data.cosmeticName}" to ${res.data.grantedCount} player(s) (${res.data.alreadyOwnedCount} already owned).`,
      });
      setPreview(null);
      setIdentifiersText('');
      onRefreshCatalog();
      await loadOwners(selectedId);
    } finally {
      setBusyGrant(false);
    }
  };

  const handleRevoke = async (owner: OwnerRow) => {
    if (!selectedId || !canEdit || owner.protectedPaid) return;
    setRevokingKey(owner.minecraftUuid);
    try {
      const res = await mapleApiRequest<{ok?: boolean; error?: string}>(
        `/api/v1/staff/cosmetics/${encodeURIComponent(selectedId)}/revoke`,
        {
          method: 'POST',
          body: JSON.stringify({
            minecraftUuid: owner.minecraftUuid,
            grantId: owner.grantId,
            reason: 'Revoked via Staff Distribution Panel',
          }),
        },
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not revoke ownership.'});
        return;
      }
      onFeedback({ok: true, text: `Revoked ownership from ${owner.username}.`});
      await loadOwners(selectedId);
    } finally {
      setRevokingKey(null);
    }
  };

  if (cosmetics.length === 0) {
    return (
      <div className="rounded-xl border border-slate-900/10 bg-white/95 p-8 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#19191D]/90 dark:text-[#A5A09B]">
        Create or upload a cosmetic first to use distribution &amp; bulk grants.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Bulk Grant Builder */}
      <div className="rounded-xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/12 dark:bg-[#19191D]/90">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#E25303]" />
            <div>
              <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                Grant Cosmetics (Single, Selected Users, Group, or All Players)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                Run a dry-run preview first to confirm exact recipients before granting. Existing owners are skipped automatically.
              </p>
            </div>
          </div>
          {groups && (
            <div className="flex items-center gap-3 font-mono text-[10px] text-slate-500 dark:text-[#A5A09B]">
              <span>Verified: {groups.allVerified}</span>
              <span>Maple+: {groups.maplePlus}</span>
            </div>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
              Cosmetic
            </label>
            <select
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
            >
              {cosmetics.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.isFree ? '(FREE)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
              Target Audience
            </label>
            <select
              value={targetType}
              onChange={(e) => {
                setTargetType(e.target.value as 'single' | 'users' | 'group' | 'all');
                setPreview(null);
              }}
              className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
            >
              <option value="single">Single Player</option>
              <option value="users">Selected Users (list)</option>
              <option value="group">Group (Maple+ / Role / Verified)</option>
              <option value="all">All Verified Players</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
              Duration Days (blank = Permanent)
            </label>
            <input
              type="number"
              min={1}
              value={durationDays}
              onChange={(e) => setDurationDays(e.target.value)}
              placeholder="Permanent"
              className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
            />
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
              Audit Reason
            </label>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Launch gift / Staff reward"
              className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
            />
          </div>
        </div>

        {targetType === 'group' && (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                Group
              </label>
              <select
                value={groupKey}
                onChange={(e) => {
                  setGroupKey(e.target.value as 'all_verified' | 'maple_plus' | 'role');
                  setPreview(null);
                }}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              >
                <option value="all_verified">All Verified Players ({groups?.allVerified ?? 0})</option>
                <option value="maple_plus">Maple+ Members ({groups?.maplePlus ?? 0})</option>
                <option value="role">Specific Role</option>
              </select>
            </div>
            {groupKey === 'role' && (
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                  Role Name
                </label>
                <input
                  value={roleName}
                  onChange={(e) => setRoleName(e.target.value)}
                  placeholder="player / staff / admin"
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                />
              </div>
            )}
          </div>
        )}

        {(targetType === 'single' || targetType === 'users') && (
          <div className="mt-3">
            <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
              {targetType === 'single'
                ? 'Player Username, Handle, Email, User ID, or Minecraft UUID'
                : 'Usernames, Handles, User IDs, or UUIDs (comma or newline separated)'}
            </label>
            <textarea
              rows={targetType === 'single' ? 1 : 3}
              value={identifiersText}
              onChange={(e) => {
                setIdentifiersText(e.target.value);
                setPreview(null);
              }}
              placeholder={targetType === 'single' ? 'Steve or UUID...' : 'PlayerOne\nPlayerTwo\n...'}
              className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
            />
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={!canEdit || busyPreview || busyGrant}
            onClick={() => void handlePreview()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/15 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-white/15 dark:bg-[#141416] dark:text-white"
          >
            {busyPreview && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>Preview Impact (Dry Run)</span>
          </button>

          {preview && (
            <button
              type="button"
              disabled={!canEdit || busyGrant || preview.wouldGrantCount === 0}
              onClick={() => void handleExecuteGrant()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-50"
            >
              {busyGrant ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              <span>Confirm &amp; Grant to {preview.wouldGrantCount} Player(s)</span>
            </button>
          )}
        </div>

        {preview && (
          <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-50/80 p-3 text-xs text-amber-950 dark:border-amber-400/25 dark:bg-amber-950/30 dark:text-amber-200">
            <div className="flex flex-wrap items-center gap-4 font-mono text-[11px] font-bold">
              <span>Targeted: {preview.targetedCount}</span>
              <span className="text-emerald-700 dark:text-emerald-300">Will grant: {preview.wouldGrantCount}</span>
              <span>Already owned (skipped): {preview.alreadyOwnedCount}</span>
              {preview.expiresAtIso && <span>Expires: {preview.expiresAtIso.slice(0, 10)}</span>}
            </div>
            {preview.unmatched.length > 0 && (
              <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>Unmatched identifiers: {preview.unmatched.join(', ')}</span>
              </p>
            )}
          </div>
        )}
      </div>

      {/* Current Owners & Safe Revocation */}
      <div className="rounded-xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/12 dark:bg-[#19191D]/90">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
              Current Owners ({totalOwned.toLocaleString()})
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
              Paid Tebex, Shards, and gift entitlements are protected from accidental revocation.
            </p>
          </div>
        </div>

        {loadingOwners ? (
          <p className="mt-4 text-xs text-slate-500 dark:text-[#A5A09B]">Loading owners…</p>
        ) : owners.length === 0 ? (
          <p className="mt-4 text-xs text-slate-500 dark:text-[#A5A09B]">
            No players currently own this cosmetic.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-900/10 text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:border-white/10 dark:text-[#A5A09B]">
                  <th className="py-2 pr-3">Player</th>
                  <th className="py-2 pr-3">Source</th>
                  <th className="py-2 pr-3">Equipped</th>
                  <th className="py-2 pr-3">Expires</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.06] dark:divide-white/[0.06]">
                {owners.map((owner) => (
                  <tr key={`${owner.minecraftUuid}-${owner.grantId ?? 'row'}`}>
                    <td className="py-2.5 pr-3">
                      <p className="font-semibold text-slate-950 dark:text-white">{owner.username}</p>
                      <p className="font-mono text-[10px] text-slate-500 dark:text-[#A5A09B]">
                        {owner.handle ? `@${owner.handle} · ` : ''}
                        {owner.minecraftUuid.slice(0, 12)}…
                      </p>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-700 dark:text-[#D2CCC6]">
                      {owner.grantKind ?? owner.source}
                    </td>
                    <td className="py-2.5 pr-3 text-[11px] text-slate-600 dark:text-[#A5A09B]">
                      {owner.equipped ? 'Equipped' : 'In locker'}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-600 dark:text-[#A5A09B]">
                      {owner.expiresAtIso ? owner.expiresAtIso.slice(0, 10) : 'Permanent'}
                    </td>
                    <td className="py-2.5 text-right">
                      {owner.protectedPaid ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/35 dark:text-emerald-300">
                          <Shield className="h-3 w-3" />
                          <span>Protected Paid</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={!canEdit || revokingKey === owner.minecraftUuid}
                          onClick={() => void handleRevoke(owner)}
                          className="inline-flex items-center gap-1 rounded-md border border-red-500/30 bg-red-50 px-2.5 py-1 text-[10px] font-bold text-red-700 hover:bg-red-100 disabled:opacity-50 dark:bg-red-950/35 dark:text-red-300"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Revoke</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
