import {FormEvent, useCallback, useEffect, useState} from 'react';
import {
  Clock,
  Crown,
  History,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {mapleApiRequest} from '../../context/PlatformContext';
import type {
  IdentityRoleDto,
  MapleUserRole,
  RoleAuditLogDto,
  RoleManagementPlayerDto,
} from '../../types/platform';
import {MapleAccountIcon, MaplePlusGoldTag} from '../MaplePlusBadge';
import {DiscordRolesPanel} from './DiscordRolesPanel';

interface StaffRolesSectionProps {
  actorRole: MapleUserRole;
  onFeedback: (feedback: {ok: boolean; text: string} | null) => void;
}

export function StaffRolesSection({actorRole, onFeedback}: StaffRolesSectionProps) {
  const [activeTab, setActiveTab] = useState<'discord' | 'players'>('discord');
  const [roles, setRoles] = useState<IdentityRoleDto[]>([]);
  const [players, setPlayers] = useState<RoleManagementPlayerDto[]>([]);
  const [selectedPlayer, setSelectedPlayer] = useState<RoleManagementPlayerDto | null>(null);
  const [auditLogs, setAuditLogs] = useState<RoleAuditLogDto[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Assignment forms
  const [primaryRoleInput, setPrimaryRoleInput] = useState('player');
  const [primaryReasonInput, setPrimaryReasonInput] = useState('');
  const [secondaryRoleInput, setSecondaryRoleInput] = useState('creator');
  const [secondaryExpiresInput, setSecondaryExpiresInput] = useState('');
  const [secondaryReasonInput, setSecondaryReasonInput] = useState('');

  const canManageRoles = actorRole === 'admin' || actorRole === 'staff' || actorRole === 'moderator';

  const loadCatalogAndLogs = useCallback(async () => {
    const [catalogRes, logsRes] = await Promise.all([
      mapleApiRequest<{roles?: IdentityRoleDto[]}>('/api/v1/roles/catalog'),
      mapleApiRequest<{logs?: RoleAuditLogDto[]}>('/api/v1/staff/roles/audit-logs?limit=40'),
    ]);
    if (catalogRes.ok && Array.isArray(catalogRes.data.roles)) {
      setRoles(catalogRes.data.roles);
    }
    if (logsRes.ok && Array.isArray(logsRes.data.logs)) {
      setAuditLogs(logsRes.data.logs);
    }
  }, []);

  const searchPlayers = useCallback(async (queryText: string) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (queryText.trim()) qs.set('q', queryText.trim());
      qs.set('limit', '40');
      const res = await mapleApiRequest<{players?: RoleManagementPlayerDto[]}>(
        `/api/v1/staff/roles/search?${qs.toString()}`,
      );
      if (res.ok && Array.isArray(res.data.players)) {
        setPlayers(res.data.players);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.all([loadCatalogAndLogs(), searchPlayers('')]);
  }, [loadCatalogAndLogs, searchPlayers]);

  const selectPlayer = async (uuid: string) => {
    setBusy(true);
    try {
      const res = await mapleApiRequest<{player?: RoleManagementPlayerDto}>(
        `/api/v1/staff/roles/players/${encodeURIComponent(uuid)}`,
      );
      if (res.ok && res.data.player) {
        setSelectedPlayer(res.data.player);
        setPrimaryRoleInput(res.data.player.primaryRole.id);
      } else {
        onFeedback({ok: false, text: res.data.error ?? 'Could not load player role profile.'});
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAssignPrimary = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedPlayer || !canManageRoles) return;
    setBusy(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{
        player?: RoleManagementPlayerDto;
        discordSync?: {synced?: boolean; note?: string | null};
      }>(
        `/api/v1/staff/roles/players/${encodeURIComponent(selectedPlayer.minecraftUuid)}/primary`,
        {
          method: 'PUT',
          body: JSON.stringify({
            roleId: primaryRoleInput,
            reason: primaryReasonInput.trim() || null,
          }),
        },
      );
      if (!res.ok || !res.data.player) {
        onFeedback({ok: false, text: res.data.error ?? 'Unable to assign primary role.'});
        return;
      }
      setSelectedPlayer(res.data.player);
      setPrimaryReasonInput('');
      const syncNote = res.data.discordSync?.note ? ` — Discord: ${res.data.discordSync.note}` : '';
      onFeedback({
        ok: true,
        text: `Updated Primary Role to ${res.data.player.primaryRole.name} (${res.data.player.mapleIcon.colorName} Maple Icon).${syncNote}`,
      });
      await Promise.all([loadCatalogAndLogs(), searchPlayers(searchQuery)]);
    } finally {
      setBusy(false);
    }
  };

  const handleAssignSecondary = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedPlayer || !canManageRoles) return;
    setBusy(true);
    onFeedback(null);
    try {
      const expiresAtIso = secondaryExpiresInput.trim()
        ? new Date(secondaryExpiresInput).toISOString()
        : null;
      const res = await mapleApiRequest<{
        player?: RoleManagementPlayerDto;
        discordSync?: {synced?: boolean; note?: string | null};
      }>(
        `/api/v1/staff/roles/players/${encodeURIComponent(selectedPlayer.minecraftUuid)}/secondary`,
        {
          method: 'POST',
          body: JSON.stringify({
            roleId: secondaryRoleInput,
            reason: secondaryReasonInput.trim() || null,
            expiresAtIso,
          }),
        },
      );
      if (!res.ok || !res.data.player) {
        onFeedback({ok: false, text: res.data.error ?? 'Unable to add secondary role.'});
        return;
      }
      setSelectedPlayer(res.data.player);
      setSecondaryReasonInput('');
      setSecondaryExpiresInput('');
      const syncNote = res.data.discordSync?.note ? ` — Discord: ${res.data.discordSync.note}` : '';
      onFeedback({
        ok: true,
        text: `Added secondary role to ${res.data.player.minecraftUsername ?? res.data.player.minecraftUuid}.${syncNote}`,
      });
      await Promise.all([loadCatalogAndLogs(), searchPlayers(searchQuery)]);
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeSecondary = async (roleId: string, roleName: string) => {
    if (!selectedPlayer || !canManageRoles) return;
    setBusy(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{
        player?: RoleManagementPlayerDto;
        discordSync?: {synced?: boolean; note?: string | null};
      }>(
        `/api/v1/staff/roles/players/${encodeURIComponent(selectedPlayer.minecraftUuid)}/secondary/${encodeURIComponent(roleId)}`,
        {
          method: 'DELETE',
          body: JSON.stringify({reason: 'Revoked from Staff Panel'}),
        },
      );
      if (!res.ok || !res.data.player) {
        onFeedback({ok: false, text: res.data.error ?? 'Unable to revoke secondary role.'});
        return;
      }
      setSelectedPlayer(res.data.player);
      const syncNote = res.data.discordSync?.note ? ` — Discord: ${res.data.discordSync.note}` : '';
      onFeedback({
        ok: true,
        text: `Revoked ${roleName} from ${res.data.player.minecraftUsername ?? res.data.player.minecraftUuid}.${syncNote}`,
      });
      await Promise.all([loadCatalogAndLogs(), searchPlayers(searchQuery)]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-900/10 pb-3 dark:border-white/10">
        <button
          type="button"
          onClick={() => setActiveTab('discord')}
          className={`rounded-lg border px-3.5 py-2 text-xs font-bold transition-colors ${
            activeTab === 'discord'
              ? 'border-[#E25303]/45 bg-[#E25303] text-white'
              : 'border-slate-900/10 bg-white text-slate-700 hover:text-slate-950 dark:border-white/12 dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:text-white'
          }`}
        >
          Discord Roles &amp; Import
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('players')}
          className={`rounded-lg border px-3.5 py-2 text-xs font-bold transition-colors ${
            activeTab === 'players'
              ? 'border-[#E25303]/45 bg-[#E25303] text-white'
              : 'border-slate-900/10 bg-white text-slate-700 hover:text-slate-950 dark:border-white/12 dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:text-white'
          }`}
        >
          Player Role Assignments
        </button>
      </div>

      {activeTab === 'discord' ? (
        <DiscordRolesPanel
          actorRole={actorRole}
          identityRoles={roles}
          onFeedback={onFeedback}
        />
      ) : (
        <>
          {/* Role Catalog Legend */}
          <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
            <h2 className="font-display text-sm font-extrabold text-slate-950 dark:text-white">
              Identity Roles &amp; Permanent Maple Icon Colors
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-[#A5A09B]">
              Primary Role controls the permanent Maple Leaf icon beside each verified player&apos;s IGN.
              Maple+ remains purely cosmetic (+Maple Gold indicator) and grants no staff permissions.
            </p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {roles.map((r) => (
            <div
              key={r.id}
              title={r.description}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-900/10 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-white/10 dark:bg-[#141416]"
            >
              <MapleAccountIcon
                primaryRoleId={r.id}
                iconAssetPath={r.iconAssetPath}
                iconColorHex={r.iconColorHex}
                source={r.id === 'player' ? 'default' : 'primary_role'}
                roleTitle={r.name}
                sizeClassName="h-5 w-5"
              />
              <span className="font-semibold text-slate-900 dark:text-white">{r.name}</span>
              <span className="font-mono text-[10px] text-slate-500 dark:text-[#A5A09B]">
                {r.iconColorName}
              </span>
              {r.isStaffRole && (
                <span className="rounded bg-[#E25303]/12 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-[#C74602] dark:bg-[#E25303]/25 dark:text-[#F09A5A]">
                  Staff
                </span>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Search & Selected Player Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void searchPlayers(searchQuery);
                }}
                placeholder="Search IGN, UUID, or @handle..."
                className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>
            <button
              type="button"
              onClick={() => void searchPlayers(searchQuery)}
              className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#232329] dark:border-white/15 dark:bg-[#19191D] dark:text-white"
            >
              Search
            </button>
          </div>

          <div className="max-h-[480px] divide-y divide-slate-900/10 overflow-y-auto rounded-xl border border-slate-900/10 bg-white/95 dark:divide-white/10 dark:border-white/12 dark:bg-[#19191D]/90">
            {loading ? (
              <p className="p-6 text-center text-xs text-slate-500 dark:text-[#A5A09B]">
                Loading verified Minecraft identities…
              </p>
            ) : players.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500 dark:text-[#A5A09B]">
                No matching verified Minecraft players found.
              </p>
            ) : (
              players.map((p) => {
                const isSelected = selectedPlayer?.minecraftUuid === p.minecraftUuid;
                return (
                  <button
                    key={p.minecraftUuid}
                    type="button"
                    onClick={() => void selectPlayer(p.minecraftUuid)}
                    className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs transition-colors ${
                      isSelected
                        ? 'bg-[#FFF3EC] dark:bg-[#2A1404]'
                        : 'hover:bg-slate-50 dark:hover:bg-[#202024]/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <MapleAccountIcon
                          primaryRoleId={p.primaryRole.id}
                          iconAssetPath={p.mapleIcon.iconAssetPath}
                          source={p.mapleIcon.source}
                          iconColorHex={p.mapleIcon.colorHex}
                          isMaplePlus={p.maplePlusActive}
                          roleTitle={p.primaryRole.name}
                          showRoleLabel
                          sizeClassName="h-5 w-5"
                        />
                        <span className="truncate font-bold text-slate-950 dark:text-white">
                          {p.minecraftUsername ?? 'Unresolved IGN'}
                        </span>
                        {p.maplePlusActive && <MaplePlusGoldTag />}
                      </div>
                      <p className="mt-0.5 truncate font-mono text-[10px] text-slate-500 dark:text-[#A5A09B]">
                        {p.mapleHandle ? `@${p.mapleHandle} · ` : ''}
                        {p.minecraftUuid}
                      </p>
                    </div>
                    <span
                      className="shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-bold"
                      style={{
                        borderColor: `${p.primaryRole.iconColorHex}55`,
                        color: p.primaryRole.iconColorHex === '#F4F4F5' ? undefined : p.primaryRole.iconColorHex,
                      }}
                    >
                      {p.primaryRole.name}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Selected Player Role Editor */}
        <div className="lg:col-span-7">
          {!selectedPlayer ? (
            <div className="flex h-full min-h-[280px] flex-col items-center justify-center rounded-xl border border-slate-900/10 bg-white/95 p-8 text-center dark:border-white/12 dark:bg-[#19191D]/90">
              <Crown className="mb-2 h-8 w-8 text-slate-400" aria-hidden="true" />
              <p className="text-sm font-bold text-slate-950 dark:text-white">
                Select a Verified Player
              </p>
              <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-[#A5A09B]">
                Choose a player from the directory to update their Primary Role (Maple Icon color) or
                manage time-limited Secondary Roles.
              </p>
            </div>
          ) : (
            <div className="space-y-5 rounded-xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/12 dark:bg-[#19191D]/90">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-900/10 pb-4 dark:border-white/10">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <MapleAccountIcon
                      primaryRoleId={selectedPlayer.primaryRole.id}
                      iconAssetPath={selectedPlayer.mapleIcon.iconAssetPath}
                      source={selectedPlayer.mapleIcon.source}
                      iconColorHex={selectedPlayer.mapleIcon.colorHex}
                      isMaplePlus={selectedPlayer.maplePlusActive}
                      roleTitle={selectedPlayer.primaryRole.name}
                      showRoleLabel
                      sizeClassName="h-6 w-6"
                    />
                    <h3 className="font-display text-lg font-extrabold text-slate-950 dark:text-white">
                      {selectedPlayer.minecraftUsername ?? 'Unknown IGN'}
                    </h3>
                    {selectedPlayer.maplePlusActive && <MaplePlusGoldTag />}
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                    UUID: {selectedPlayer.minecraftUuid}
                    {selectedPlayer.mapleHandle ? ` · Maple Handle: @${selectedPlayer.mapleHandle}` : ''}
                    {selectedPlayer.adminPermissionRole
                      ? ` · Panel Access: ${selectedPlayer.adminPermissionRole.toUpperCase()}`
                      : ''}
                  </p>
                </div>

                <div className="text-right text-xs">
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/10 bg-slate-50 px-2.5 py-1 font-semibold text-slate-800 dark:border-white/12 dark:bg-[#141416] dark:text-white">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#E25303]" />
                    <span>Primary: {selectedPlayer.primaryRole.name}</span>
                  </span>
                </div>
              </div>

              {/* Primary Role Form */}
              <form onSubmit={(e) => void handleAssignPrimary(e)} className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                  Assign Primary Role (Maple Icon Color)
                </h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <select
                    value={primaryRoleInput}
                    onChange={(e) => setPrimaryRoleInput(e.target.value)}
                    disabled={busy || !canManageRoles}
                    className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.iconColorName})
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={primaryReasonInput}
                    onChange={(e) => setPrimaryReasonInput(e.target.value)}
                    placeholder="Reason (optional)"
                    disabled={busy || !canManageRoles}
                    className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy || !canManageRoles}
                  className="rounded-lg bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
                >
                  {busy ? 'Saving…' : 'Update Primary Role'}
                </button>
              </form>

              {/* Secondary Roles List & Add Form */}
              <div className="space-y-3 border-t border-slate-900/10 pt-4 dark:border-white/10">
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                  Secondary Roles ({selectedPlayer.secondaryRoles.length})
                </h4>
                {selectedPlayer.secondaryRoles.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                    No active secondary roles assigned.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {selectedPlayer.secondaryRoles.map((sr) => (
                      <div
                        key={sr.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-900/10 bg-slate-50 px-3 py-2 text-xs dark:border-white/10 dark:bg-[#141416]"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <MapleAccountIcon
                              primaryRoleId={sr.roleId}
                              iconAssetPath={sr.iconAssetPath}
                              source="primary_role"
                              iconColorHex={sr.iconColorHex}
                              roleTitle={sr.name}
                              sizeClassName="h-5 w-5"
                            />
                            <span className="font-bold text-slate-950 dark:text-white">
                              {sr.name}
                            </span>
                            {sr.expiresAtIso && (
                              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-amber-700 dark:text-amber-300">
                                <Clock className="h-3 w-3" />
                                Exp {new Date(sr.expiresAtIso).toLocaleDateString()}
                              </span>
                            )}
                          </div>
                          {sr.reason && (
                            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                              {sr.reason}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={busy || !canManageRoles}
                          onClick={() => void handleRevokeSecondary(sr.roleId, sr.name)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50 dark:bg-red-950/40 dark:text-red-300"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Revoke</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={(e) => void handleAssignSecondary(e)}
                  className="grid grid-cols-1 gap-2.5 pt-2 sm:grid-cols-3"
                >
                  <select
                    value={secondaryRoleInput}
                    onChange={(e) => setSecondaryRoleInput(e.target.value)}
                    disabled={busy || !canManageRoles}
                    className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  >
                    {roles
                      .filter((r) => r.id !== 'player')
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                  </select>
                  <input
                    type="datetime-local"
                    value={secondaryExpiresInput}
                    onChange={(e) => setSecondaryExpiresInput(e.target.value)}
                    disabled={busy || !canManageRoles}
                    aria-label="Secondary role expiration"
                    className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                  <input
                    type="text"
                    value={secondaryReasonInput}
                    onChange={(e) => setSecondaryReasonInput(e.target.value)}
                    placeholder="Reason (optional)"
                    disabled={busy || !canManageRoles}
                    className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                  <button
                    type="submit"
                    disabled={busy || !canManageRoles}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E25303]/40 bg-[#FFF3EC] px-3 py-2 text-xs font-bold text-[#C74602] hover:bg-[#FFE6D8] disabled:opacity-50 sm:col-span-3 dark:border-[#F09A5A]/35 dark:bg-[#2A1404] dark:text-[#F09A5A]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Secondary Role</span>
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Role Audit Logs */}
      <div className="rounded-xl border border-slate-900/10 bg-white/95 dark:border-white/12 dark:bg-[#19191D]/90">
        <div className="flex items-center gap-2 border-b border-slate-900/10 px-4 py-3 dark:border-white/10">
          <History className="h-4 w-4 text-[#E25303]" />
          <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
            Recent Role Assignment Audit Log
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-900/10 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:text-[#A5A09B]">
              <tr>
                <th className="px-3.5 py-2.5">When</th>
                <th className="px-3.5 py-2.5">Player</th>
                <th className="px-3.5 py-2.5">Action</th>
                <th className="px-3.5 py-2.5">Role</th>
                <th className="px-3.5 py-2.5">Actor</th>
                <th className="px-3.5 py-2.5">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900/10 dark:divide-white/10">
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500 dark:text-[#A5A09B]">
                    No role changes logged yet.
                  </td>
                </tr>
              ) : (
                auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-[#202024]/50">
                    <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                      {new Date(log.createdAtIso).toLocaleString()}
                    </td>
                    <td className="px-3.5 py-2.5 font-semibold text-slate-950 dark:text-white">
                      {log.targetUsername ?? log.minecraftUuid.slice(0, 12)}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[11px] text-[#E25303] dark:text-[#F09A5A]">
                      {log.actionType}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-800 dark:text-[#D2CCC6]">
                      {log.previousRoleId ? `${log.previousRoleId} -> ${log.roleId}` : log.roleId}
                    </td>
                    <td className="px-3.5 py-2.5 text-slate-600 dark:text-[#A5A09B]">
                      @{log.actorHandle}
                    </td>
                    <td className="px-3.5 py-2.5 text-slate-600 dark:text-[#A5A09B]">
                      {log.reason ?? '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}
    </div>
  );
}
