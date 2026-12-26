import {FormEvent, useCallback, useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Edit3,
  Info,
  Link2,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserSearch,
  Users,
  X,
} from 'lucide-react';
import {
  filterDiscordRoles,
  resolveAccessibleRoleColor,
  type DiscordMaplePanelRole,
  type DiscordMemberInspectionDto,
  type DiscordMemberLinkedAccountDto,
  type DiscordMemberRoleDto,
  type DiscordPanelPermissionRole,
  type DiscordRoleDto,
  type DiscordRoleFilterKey,
  type DiscordRoleStats,
} from '../../../shared/discordRoles';
import {mapleApiRequest} from '../../context/PlatformContext';
import type {IdentityRoleDto, MapleUserRole} from '../../types/platform';
import {MapleAccountIcon} from '../MaplePlusBadge';

interface DiscordRolesPanelProps {
  actorRole: MapleUserRole;
  identityRoles: IdentityRoleDto[];
  onFeedback: (feedback: {ok: boolean; text: string} | null) => void;
}

const FILTER_TABS: Array<{key: DiscordRoleFilterKey; label: string}> = [
  {key: 'all', label: 'All'},
  {key: 'mapped', label: 'Mapped'},
  {key: 'unmapped', label: 'Unmapped'},
  {key: 'has_icon', label: 'With Icon'},
  {key: 'hoisted', label: 'Hoisted'},
  {key: 'managed', label: 'Managed'},
];

const PANEL_ROLE_OPTIONS: Array<{value: '' | DiscordPanelPermissionRole; label: string}> = [
  {value: '', label: 'None (no staff permissions)'},
  {value: 'moderator', label: 'Moderator'},
  {value: 'staff', label: 'Staff'},
  {value: 'admin', label: 'Admin'},
];

const MAPLE_WEBSITE_ROLE_OPTIONS: Array<{value: DiscordMaplePanelRole; label: string}> = [
  {value: 'player', label: 'Player (no staff access)'},
  {value: 'moderator', label: 'Moderator'},
  {value: 'staff', label: 'Staff'},
  {value: 'admin', label: 'Admin'},
];

function useIsDarkMode(): boolean {
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : true,
  );
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const observer = new MutationObserver(() => {
      setIsDark(document.documentElement.classList.contains('dark'));
    });
    observer.observe(document.documentElement, {attributes: true, attributeFilter: ['class']});
    return () => observer.disconnect();
  }, []);
  return isDark;
}

function DiscordRoleVisual({
  role,
  sizeClass = 'h-6 w-6',
}: {
  role: Pick<DiscordRoleDto, 'name' | 'colorHex' | 'iconUrl' | 'unicodeEmoji'>;
  sizeClass?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [role.iconUrl]);

  const tintHex = role.colorHex ?? '#99AAB5';

  if (role.iconUrl && !imgFailed) {
    return (
      <img
        src={role.iconUrl}
        alt={`${role.name} role icon`}
        loading="lazy"
        onError={() => setImgFailed(true)}
        className={`${sizeClass} shrink-0 rounded object-contain select-none`}
        draggable={false}
      />
    );
  }

  if (role.unicodeEmoji) {
    return (
      <span
        aria-label={`${role.name} emoji`}
        className={`${sizeClass} inline-flex shrink-0 items-center justify-center rounded text-base leading-none select-none`}
      >
        {role.unicodeEmoji}
      </span>
    );
  }

  return (
    <span
      className={`${sizeClass} inline-flex shrink-0 items-center justify-center rounded`}
      style={{backgroundColor: `${tintHex}1F`, color: tintHex}}
      aria-hidden="true"
    >
      <Shield className="h-3.5 w-3.5 fill-current/25" />
    </span>
  );
}

function DiscordMemberAvatar({
  displayName,
  avatarUrl,
  sizeClass = 'h-11 w-11',
}: {
  displayName: string;
  avatarUrl: string;
  sizeClass?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  if (!imgFailed && avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={`${displayName} Discord avatar`}
        loading="lazy"
        onError={() => setImgFailed(true)}
        className={`${sizeClass} shrink-0 rounded-full border border-slate-900/10 object-cover dark:border-white/15`}
        draggable={false}
      />
    );
  }

  const initial = (displayName.trim()[0] ?? '?').toUpperCase();
  return (
    <span
      aria-label={`${displayName} avatar placeholder`}
      className={`${sizeClass} inline-flex shrink-0 items-center justify-center rounded-full border border-slate-900/10 bg-[#5865F2]/15 text-sm font-bold text-[#5865F2] dark:border-white/15 dark:text-[#A5B4FC]`}
    >
      {initial}
    </span>
  );
}

function DiscordMemberRoleChip({
  role,
  isDark,
}: {
  role: DiscordMemberRoleDto;
  isDark: boolean;
}) {
  const displayColor = resolveAccessibleRoleColor(role.colorHex, isDark ? 'dark' : 'light');
  const borderHex = role.colorHex ?? (role.imported ? '#99AAB5' : '#64748B');
  return (
    <span
      title={
        role.imported
          ? `${role.name} (ID: ${role.discordRoleId}, pos ${role.position})`
          : `Unimported role (ID: ${role.discordRoleId}) — run Import / Sync Roles to load metadata`
      }
      className="inline-flex items-center gap-1.5 rounded-md border bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-900 dark:bg-[#141416] dark:text-[#EAE6E2]"
      style={{borderColor: `${borderHex}4D`}}
    >
      <DiscordRoleVisual role={role} sizeClass="h-4 w-4" />
      <span
        className="h-2 w-2 shrink-0 rounded-full"
        style={{backgroundColor: borderHex}}
        aria-hidden="true"
      />
      <span style={displayColor ? {color: displayColor} : undefined}>
        {role.imported ? role.name : `Unimported (${role.discordRoleId.slice(-6)})`}
      </span>
    </span>
  );
}

export function DiscordRolesPanel({
  actorRole,
  identityRoles,
  onFeedback,
}: DiscordRolesPanelProps) {
  const isDark = useIsDarkMode();
  const isAdmin = actorRole === 'admin';

  const [configured, setConfigured] = useState(false);
  const [guildId, setGuildId] = useState<string | null>(null);
  const [roles, setRoles] = useState<DiscordRoleDto[]>([]);
  const [stats, setStats] = useState<DiscordRoleStats | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [memberNotice, setMemberNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);

  const [search, setSearch] = useState('');
  const [filterKey, setFilterKey] = useState<DiscordRoleFilterKey>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  // View switcher inside the existing DiscordRolesPanel
  const [panelView, setPanelView] = useState<'hierarchy' | 'members'>('hierarchy');

  // Mapping editor state
  const [editingRole, setEditingRole] = useState<DiscordRoleDto | null>(null);
  const [mapIdentityRoleId, setMapIdentityRoleId] = useState<string>('');
  const [mapPanelRole, setMapPanelRole] = useState<'' | DiscordPanelPermissionRole>('');
  const [mapAutoSync, setMapAutoSync] = useState(false);
  const [mapNotes, setMapNotes] = useState('');
  const [savingMap, setSavingMap] = useState(false);

  // Member lookup & inspection state
  const [memberQuery, setMemberQuery] = useState('');
  const [memberRoleFilter, setMemberRoleFilter] = useState('');
  const [members, setMembers] = useState<DiscordMemberInspectionDto[]>([]);
  const [memberSearchLoading, setMemberSearchLoading] = useState(false);
  const [memberSearchLoaded, setMemberSearchLoaded] = useState(false);
  const [memberSearchNotice, setMemberSearchNotice] = useState<string | null>(null);
  const [memberSearchError, setMemberSearchError] = useState<string | null>(null);
  const [memberSource, setMemberSource] = useState<string | null>(null);
  const [inspectingMemberId, setInspectingMemberId] = useState<string | null>(null);
  const [syncingMemberId, setSyncingMemberId] = useState<string | null>(null);
  const [syncingAllLinked, setSyncingAllLinked] = useState(false);

  // Explicit admin-only Maple role assignment modal state
  const [assigningMember, setAssigningMember] = useState<DiscordMemberInspectionDto | null>(null);
  const [assignPanelRole, setAssignPanelRole] = useState<DiscordMaplePanelRole>('player');
  const [assignIdentityRoleId, setAssignIdentityRoleId] = useState('');
  const [assignDiscordRoleContextId, setAssignDiscordRoleContextId] = useState('');
  const [assignReason, setAssignReason] = useState('');
  const [savingAssignment, setSavingAssignment] = useState(false);
  const [confirmRemoveAccess, setConfirmRemoveAccess] = useState(false);

  const identityRoleMap = useMemo(
    () => new Map(identityRoles.map((r) => [r.id, r])),
    [identityRoles],
  );

  const loadRoles = useCallback(async () => {
    setLoading(true);
    try {
      const res = await mapleApiRequest<{
        configured?: boolean;
        guildId?: string | null;
        roles?: DiscordRoleDto[];
        stats?: DiscordRoleStats;
        lastSyncedAt?: string | null;
      }>('/api/v1/staff/roles/discord');
      if (res.ok) {
        setConfigured(Boolean(res.data.configured));
        setGuildId(res.data.guildId ?? null);
        setRoles(Array.isArray(res.data.roles) ? res.data.roles : []);
        setStats(res.data.stats ?? null);
        setLastSyncedAt(res.data.lastSyncedAt ?? null);
      } else {
        onFeedback({ok: false, text: res.data.error ?? 'Could not load imported Discord roles.'});
      }
    } finally {
      setLoading(false);
    }
  }, [onFeedback]);

  useEffect(() => {
    void loadRoles();
  }, [loadRoles]);

  const runMemberSearch = useCallback(
    async (queryText: string, roleFilterId: string) => {
      setMemberSearchLoading(true);
      setMemberSearchError(null);
      setMemberSearchNotice(null);
      try {
        const qs = new URLSearchParams();
        if (queryText.trim()) qs.set('q', queryText.trim());
        if (roleFilterId.trim()) qs.set('roleId', roleFilterId.trim());
        qs.set('limit', '20');
        const res = await mapleApiRequest<{
          ok?: boolean;
          source?: string;
          notice?: string | null;
          members?: DiscordMemberInspectionDto[];
          error?: string;
          retryAfterSeconds?: number;
        }>(`/api/v1/staff/roles/discord/members/search?${qs.toString()}`);
        setMemberSearchLoaded(true);
        if (!res.ok) {
          setMembers([]);
          setMemberSource(null);
          setMemberSearchError(
            res.data.error ?? 'Could not search Discord members right now.',
          );
          return;
        }
        setMembers(Array.isArray(res.data.members) ? res.data.members : []);
        setMemberSource(res.data.source ?? null);
        setMemberSearchNotice(res.data.notice ?? null);
      } finally {
        setMemberSearchLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (panelView === 'members' && !memberSearchLoaded && !memberSearchLoading) {
      void runMemberSearch(memberQuery, memberRoleFilter);
    }
  }, [panelView, memberSearchLoaded, memberSearchLoading, memberQuery, memberRoleFilter, runMemberSearch]);

  const handleInspectSingleMember = async (discordUserId: string) => {
    if (inspectingMemberId) return;
    setInspectingMemberId(discordUserId);
    setMemberSearchError(null);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{
        ok?: boolean;
        member?: DiscordMemberInspectionDto;
        error?: string;
      }>(`/api/v1/staff/roles/discord/members/${encodeURIComponent(discordUserId)}`);
      if (!res.ok || !res.data.member) {
        onFeedback({
          ok: false,
          text: res.data.error ?? 'Could not retrieve live Discord roles for this member.',
        });
        return;
      }
      const fresh = res.data.member;
      setMembers((prev) => {
        const exists = prev.some((m) => m.discordUserId === fresh.discordUserId);
        if (exists) {
          return prev.map((m) => (m.discordUserId === fresh.discordUserId ? fresh : m));
        }
        return [fresh, ...prev];
      });
      onFeedback({
        ok: true,
        text: `Loaded ${fresh.roles.length} Discord role(s) for ${fresh.displayName}.`,
      });
    } finally {
      setInspectingMemberId(null);
    }
  };

  const handleSyncMemberFromDiscord = async (discordUserId: string) => {
    if (syncingMemberId) return;
    setSyncingMemberId(discordUserId);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{
        ok?: boolean;
        member?: DiscordMemberInspectionDto;
        changes?: string[];
        error?: string;
      }>(`/api/v1/staff/roles/discord/members/${encodeURIComponent(discordUserId)}/sync`, {
        method: 'POST',
      });
      if (!res.ok || !res.data.member) {
        onFeedback({
          ok: false,
          text: res.data.error ?? 'Could not sync roles from Discord for this member.',
        });
        return;
      }
      const fresh = res.data.member;
      setMembers((prev) =>
        prev.map((m) => (m.discordUserId === fresh.discordUserId ? fresh : m)),
      );
      const changed = res.data.changes ?? [];
      onFeedback({
        ok: true,
        text:
          changed.length > 0
            ? `Synced ${fresh.displayName} from Discord: ${changed.join(' · ')}`
            : `${fresh.displayName} is already in sync with Discord.`,
      });
    } finally {
      setSyncingMemberId(null);
    }
  };

  const handleSyncAllLinkedFromDiscord = async () => {
    if (syncingAllLinked || !isAdmin) return;
    setSyncingAllLinked(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{
        ok?: boolean;
        checkedCount?: number;
        updatedCount?: number;
        errorCount?: number;
        error?: string;
      }>('/api/v1/staff/roles/discord/sync-linked', {method: 'POST'});
      if (!res.ok) {
        onFeedback({
          ok: false,
          text: res.data.error ?? 'Could not sync linked members from Discord.',
        });
        return;
      }
      onFeedback({
        ok: true,
        text: `Checked ${res.data.checkedCount ?? 0} linked member(s): updated ${res.data.updatedCount ?? 0}${
          res.data.errorCount ? `, ${res.data.errorCount} skipped` : ''
        }.`,
      });
      await runMemberSearch(memberQuery, memberRoleFilter);
    } finally {
      setSyncingAllLinked(false);
    }
  };

  const handleJumpToMembersByRole = (roleId: string) => {
    setMemberRoleFilter(roleId);
    setPanelView('members');
    void runMemberSearch(memberQuery, roleId);
  };

  const openAssignmentModal = (member: DiscordMemberInspectionDto) => {
    setAssigningMember(member);
    // Always initialize from the member's CURRENT Maple role — never infer from Discord role names!
    setAssignPanelRole(member.linkedAccount?.panelRole ?? 'player');
    setAssignIdentityRoleId('');
    setAssignDiscordRoleContextId('');
    setAssignReason('');
    setConfirmRemoveAccess(false);
  };

  const closeAssignmentModal = () => {
    setAssigningMember(null);
    setSavingAssignment(false);
    setConfirmRemoveAccess(false);
  };

  const handleSaveMemberAssignment = async (event: FormEvent) => {
    event.preventDefault();
    if (!assigningMember || !isAdmin || savingAssignment || !assigningMember.linkedAccount) {
      return;
    }
    setSavingAssignment(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{
        ok?: boolean;
        linkedAccount?: DiscordMemberLinkedAccountDto;
        previousPanelRole?: DiscordMaplePanelRole;
        newPanelRole?: DiscordMaplePanelRole;
        identityRoleUpdated?: boolean;
        error?: string;
      }>(
        `/api/v1/staff/roles/discord/members/${encodeURIComponent(assigningMember.discordUserId)}/assign-role`,
        {
          method: 'POST',
          body: JSON.stringify({
            panelRole: assignPanelRole,
            primaryIdentityRoleId: assignIdentityRoleId || null,
            selectedDiscordRoleId: assignDiscordRoleContextId || null,
            reason: assignReason.trim() || null,
          }),
        },
      );
      if (!res.ok || !res.data.linkedAccount) {
        onFeedback({
          ok: false,
          text: res.data.error ?? 'Could not assign Maple role for this Discord member.',
        });
        return;
      }
      const updatedAccount = res.data.linkedAccount;
      setMembers((prev) =>
        prev.map((m) =>
          m.discordUserId === assigningMember.discordUserId
            ? {...m, linkedAccount: updatedAccount}
            : m,
        ),
      );
      onFeedback({
        ok: true,
        text: `Updated @${updatedAccount.handle} Maple website role to ${updatedAccount.panelRole.toUpperCase()}${res.data.identityRoleUpdated ? ' and updated Maple Identity Role' : ''}. Logged in audit log.`,
      });
      closeAssignmentModal();
    } finally {
      setSavingAssignment(false);
    }
  };

  const handleRemoveMemberPanelRole = async () => {
    if (!assigningMember || !isAdmin || savingAssignment || !assigningMember.linkedAccount) {
      return;
    }
    setSavingAssignment(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{
        ok?: boolean;
        linkedAccount?: DiscordMemberLinkedAccountDto;
        error?: string;
      }>(
        `/api/v1/staff/roles/discord/members/${encodeURIComponent(assigningMember.discordUserId)}/panel-role`,
        {
          method: 'DELETE',
          body: JSON.stringify({
            reason:
              assignReason.trim() ||
              'Removed Maple staff panel access via Discord Member Inspection',
          }),
        },
      );
      if (!res.ok || !res.data.linkedAccount) {
        onFeedback({
          ok: false,
          text: res.data.error ?? 'Could not remove Maple staff access.',
        });
        return;
      }
      const updatedAccount = res.data.linkedAccount;
      setMembers((prev) =>
        prev.map((m) =>
          m.discordUserId === assigningMember.discordUserId
            ? {...m, linkedAccount: updatedAccount}
            : m,
        ),
      );
      onFeedback({
        ok: true,
        text: `Removed staff panel access from @${updatedAccount.handle} (now Player). Logged in audit log.`,
      });
      closeAssignmentModal();
    } finally {
      setSavingAssignment(false);
    }
  };

  const handleImport = async () => {
    if (!isAdmin || importing) return;
    setImporting(true);
    onFeedback(null);
    setMemberNotice(null);
    try {
      const res = await mapleApiRequest<{
        ok?: boolean;
        guildId?: string;
        importedCount?: number;
        updatedCount?: number;
        missingCount?: number;
        iconsFound?: number;
        unicodeEmojiCount?: number;
        notice?: string | null;
        lastSyncedAt?: string;
        roles?: DiscordRoleDto[];
        stats?: DiscordRoleStats;
        error?: string;
      }>('/api/v1/staff/roles/discord/import', {
        method: 'POST',
      });
      if (!res.ok) {
        onFeedback({
          ok: false,
          text: res.data.error ?? 'Failed to import roles from Discord.',
        });
        return;
      }
      setRoles(Array.isArray(res.data.roles) ? res.data.roles : []);
      setStats(res.data.stats ?? null);
      setGuildId(res.data.guildId ?? guildId);
      setLastSyncedAt(res.data.lastSyncedAt ?? null);
      setMemberNotice(res.data.notice ?? null);
      const total = Array.isArray(res.data.roles) ? res.data.roles.length : 0;
      onFeedback({
        ok: true,
        text: `Imported ${total} Discord roles (${res.data.importedCount ?? 0} new, ${res.data.updatedCount ?? 0} updated, ${res.data.iconsFound ?? 0} icons). No permissions were auto-granted.`,
      });
    } finally {
      setImporting(false);
    }
  };

  const openEditor = (role: DiscordRoleDto) => {
    setEditingRole(role);
    setMapIdentityRoleId(role.mappedIdentityRoleId ?? '');
    setMapPanelRole(role.mappedPanelRole ?? '');
    setMapAutoSync(role.autoSyncEnabled);
    setMapNotes(role.notes ?? '');
  };

  const closeEditor = () => {
    setEditingRole(null);
    setSavingMap(false);
  };

  const handleSaveMapping = async (event: FormEvent) => {
    event.preventDefault();
    if (!editingRole || !isAdmin || savingMap) return;
    setSavingMap(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{role?: DiscordRoleDto; error?: string}>(
        `/api/v1/staff/roles/discord/${encodeURIComponent(editingRole.discordRoleId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            mappedIdentityRoleId: mapIdentityRoleId || null,
            mappedPanelRole: mapPanelRole || null,
            autoSyncEnabled: mapAutoSync,
            notes: mapNotes.trim() || null,
          }),
        },
      );
      if (!res.ok || !res.data.role) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not save role mapping.'});
        return;
      }
      const updated = res.data.role;
      setRoles((prev) =>
        prev.map((r) => (r.discordRoleId === updated.discordRoleId ? updated : r)),
      );
      onFeedback({
        ok: true,
        text: `Saved manual Maple mapping for Discord role "${updated.name}".`,
      });
      closeEditor();
    } finally {
      setSavingMap(false);
    }
  };

  const handleClearMapping = async () => {
    if (!editingRole || !isAdmin || savingMap) return;
    setSavingMap(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{role?: DiscordRoleDto; error?: string}>(
        `/api/v1/staff/roles/discord/${encodeURIComponent(editingRole.discordRoleId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            mappedIdentityRoleId: null,
            mappedPanelRole: null,
            autoSyncEnabled: false,
            notes: null,
          }),
        },
      );
      if (!res.ok || !res.data.role) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not clear role mapping.'});
        return;
      }
      const updated = res.data.role;
      setRoles((prev) =>
        prev.map((r) => (r.discordRoleId === updated.discordRoleId ? updated : r)),
      );
      onFeedback({ok: true, text: `Cleared Maple mapping for "${updated.name}".`});
      closeEditor();
    } finally {
      setSavingMap(false);
    }
  };

  const handleDeleteRole = async (discordRoleId: string, name: string) => {
    if (!isAdmin) return;
    onFeedback(null);
    const res = await mapleApiRequest<{ok?: boolean; error?: string}>(
      `/api/v1/staff/roles/discord/${encodeURIComponent(discordRoleId)}`,
      {method: 'DELETE'},
    );
    setPendingDeleteId(null);
    if (!res.ok) {
      onFeedback({ok: false, text: res.data.error ?? 'Could not remove imported role.'});
      return;
    }
    setRoles((prev) => prev.filter((r) => r.discordRoleId !== discordRoleId));
    onFeedback({ok: true, text: `Removed "${name}" from the imported roles list.`});
  };

  const handleCopyId = (roleId: string) => {
    navigator.clipboard?.writeText(roleId).catch(() => {});
    setCopiedId(roleId);
    window.setTimeout(() => {
      setCopiedId((cur) => (cur === roleId ? null : cur));
    }, 1500);
  };

  const filteredRoles = useMemo(
    () => filterDiscordRoles(roles, {search, filter: filterKey}),
    [roles, search, filterKey],
  );

  const computedStats: DiscordRoleStats = useMemo(() => {
    if (stats && roles.length === stats.total) return stats;
    let withIconOrEmoji = 0;
    let mapped = 0;
    let hoisted = 0;
    let managed = 0;
    let missing = 0;
    for (const r of roles) {
      if (r.iconUrl || r.unicodeEmoji) withIconOrEmoji += 1;
      if (r.mappedIdentityRoleId || r.mappedPanelRole) mapped += 1;
      if (r.hoist) hoisted += 1;
      if (r.managed) managed += 1;
      if (r.missingOnLastSync) missing += 1;
    }
    return {
      total: roles.length,
      withIconOrEmoji,
      mapped,
      unmapped: roles.length - mapped,
      hoisted,
      managed,
      missing,
    };
  }, [roles, stats]);

  return (
    <div className="space-y-4">
      {/* Header & Import Action Bar */}
      <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-extrabold text-slate-950 dark:text-white">
              Discord Role Hierarchy
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-[#A5A09B]">
              Import every role from your Discord server in hierarchy order, including icons,
              colors, emoji, Role IDs, and member counts.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-500 dark:text-[#8E8882]">
              <span>Server ID: {guildId ?? 'Not configured'}</span>
              {lastSyncedAt && (
                <span>Last synced: {new Date(lastSyncedAt).toLocaleString()}</span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadRoles()}
              disabled={loading || importing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:bg-[#222227]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => void handleImport()}
              disabled={!isAdmin || importing}
              title={
                !isAdmin
                  ? 'Admin access required to import roles'
                  : 'Fetch the complete role hierarchy from Discord'
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C74602] disabled:opacity-50"
            >
              <Download className={`h-3.5 w-3.5 ${importing ? 'animate-pulse' : ''}`} />
              <span>{importing ? 'Importing Roles…' : 'Import / Sync Roles'}</span>
            </button>
          </div>
        </div>

        {/* Manual-only safety notice */}
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-slate-900/8 bg-slate-50 px-3 py-2 text-[11px] text-slate-600 dark:border-white/8 dark:bg-[#141416] dark:text-[#A5A09B]">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E25303] dark:text-[#F09A5A]" />
          <span>
            Importing roles never grants website or Staff Panel permissions automatically. Use{' '}
            <strong className="font-semibold text-slate-900 dark:text-white">Edit</strong> on any
            role to assign a Maple role manually.
          </span>
        </div>

        {!configured && (
          <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Set <code>DISCORD_BOT_TOKEN</code> and <code>DISCORD_GUILD_ID</code> on the server to
              import live roles and icons from Discord.
            </span>
          </div>
        )}

        {memberNotice && (
          <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{memberNotice}</span>
          </div>
        )}

        {/* Quick Stats Strip */}
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-lg border border-slate-900/8 bg-slate-50/80 px-3 py-2 dark:border-white/8 dark:bg-[#141416]">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#8E8882]">
              Total Roles
            </p>
            <p className="mt-0.5 font-mono text-base font-bold text-slate-950 dark:text-white">
              {computedStats.total}
            </p>
          </div>
          <div className="rounded-lg border border-slate-900/8 bg-slate-50/80 px-3 py-2 dark:border-white/8 dark:bg-[#141416]">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#8E8882]">
              Icons &amp; Emoji
            </p>
            <p className="mt-0.5 font-mono text-base font-bold text-slate-950 dark:text-white">
              {computedStats.withIconOrEmoji}
            </p>
          </div>
          <div className="rounded-lg border border-slate-900/8 bg-slate-50/80 px-3 py-2 dark:border-white/8 dark:bg-[#141416]">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#8E8882]">
              Mapped
            </p>
            <p className="mt-0.5 font-mono text-base font-bold text-emerald-600 dark:text-emerald-400">
              {computedStats.mapped}
            </p>
          </div>
          <div className="rounded-lg border border-slate-900/8 bg-slate-50/80 px-3 py-2 dark:border-white/8 dark:bg-[#141416]">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#8E8882]">
              Unmapped
            </p>
            <p className="mt-0.5 font-mono text-base font-bold text-slate-700 dark:text-[#D2CCC6]">
              {computedStats.unmapped}
            </p>
          </div>
        </div>
      </div>

      {/* Sub-view Switcher: Complete Role Hierarchy vs Member Lookup & Assignment */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setPanelView('hierarchy')}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
            panelView === 'hierarchy'
              ? 'border-[#E25303]/45 bg-[#FFF3EC] text-[#C74602] dark:border-[#E25303]/55 dark:bg-[#2A1404] dark:text-[#F09A5A]'
              : 'border-slate-900/10 bg-white text-slate-600 hover:text-slate-950 dark:border-white/10 dark:bg-[#141416] dark:text-[#A5A09B] dark:hover:text-white'
          }`}
        >
          <Shield className="h-3.5 w-3.5" />
          <span>Role Hierarchy ({roles.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setPanelView('members')}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
            panelView === 'members'
              ? 'border-[#E25303]/45 bg-[#FFF3EC] text-[#C74602] dark:border-[#E25303]/55 dark:bg-[#2A1404] dark:text-[#F09A5A]'
              : 'border-slate-900/10 bg-white text-slate-600 hover:text-slate-950 dark:border-white/10 dark:bg-[#141416] dark:text-[#A5A09B] dark:hover:text-white'
          }`}
        >
          <UserSearch className="h-3.5 w-3.5" />
          <span>Member Lookup &amp; Assignment</span>
        </button>
      </div>

      {panelView === 'hierarchy' ? (
        <>
          {/* Search & Filter Row */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="relative min-w-[240px] flex-1 max-w-md">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search roles by name, ID, or emoji..."
            className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white dark:focus:bg-[#19191D]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_TABS.map((tab) => {
            const active = filterKey === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilterKey(tab.key)}
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                  active
                    ? 'border-[#E25303]/45 bg-[#FFF3EC] text-[#C74602] dark:border-[#E25303]/55 dark:bg-[#2A1404] dark:text-[#F09A5A]'
                    : 'border-slate-900/10 bg-white text-slate-600 hover:border-slate-900/20 hover:text-slate-950 dark:border-white/10 dark:bg-[#141416] dark:text-[#A5A09B] dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Discord-Style Role Hierarchy Table */}
      <div className="overflow-hidden rounded-xl border border-slate-900/10 bg-white/95 dark:border-white/12 dark:bg-[#19191D]/90">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-900/10 bg-slate-50/75 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-white/10 dark:bg-[#141416] dark:text-[#8E8882]">
                <th className="px-4 py-2.5">
                  Roles — Showing {filteredRoles.length} of {roles.length}
                </th>
                <th className="w-28 px-3 py-2.5 text-right">Members</th>
                <th className="w-60 px-4 py-2.5">Maple Mapping</th>
                <th className="w-44 px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900/8 dark:divide-white/[0.06]">
              {loading ? (
                <tr>
                  <td colSpan={4} className="px-4 py-12 text-center text-xs text-slate-500 dark:text-[#A5A09B]">
                    Loading Discord role hierarchy…
                  </td>
                </tr>
              ) : filteredRoles.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-12 text-center">
                    <Shield className="mx-auto mb-2 h-7 w-7 text-slate-400" aria-hidden="true" />
                    <p className="text-sm font-bold text-slate-950 dark:text-white">
                      {roles.length === 0 ? 'No Discord roles imported yet' : 'No matching roles'}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-[#A5A09B]">
                      {roles.length === 0
                        ? 'Click "Import / Sync Roles" to load the complete hierarchy from your Discord server.'
                        : 'Try clearing your search or selecting another filter.'}
                    </p>
                  </td>
                </tr>
              ) : (
                filteredRoles.map((role, index) => {
                  const displayColor = resolveAccessibleRoleColor(
                    role.colorHex,
                    isDark ? 'dark' : 'light',
                  );
                  const mappedIdentity = role.mappedIdentityRoleId
                    ? identityRoleMap.get(role.mappedIdentityRoleId)
                    : null;
                  const rankNumber = role.isEveryone ? '∞' : `#${index + 1}`;
                  const isConfirmingDelete = pendingDeleteId === role.discordRoleId;

                  return (
                    <tr
                      key={role.discordRoleId}
                      className={`group transition-colors hover:bg-slate-50/90 dark:hover:bg-[#222227]/70 ${
                        role.missingOnLastSync ? 'opacity-65' : ''
                      }`}
                    >
                      {/* Role visual + name + metadata */}
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-3">
                          <span
                            title={`Discord position ${role.position}`}
                            className="w-6 shrink-0 text-right font-mono text-[10px] font-semibold text-slate-400 dark:text-[#6F6A65]"
                          >
                            {rankNumber}
                          </span>

                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-900/8 bg-slate-100/80 dark:border-white/8 dark:bg-[#141416]">
                            <DiscordRoleVisual role={role} sizeClass="h-5 w-5" />
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className="h-2 w-2 shrink-0 rounded-full border border-black/10 dark:border-white/15"
                                style={{backgroundColor: role.colorHex ?? '#99AAB5'}}
                                title={role.colorHex ?? 'Default Discord color'}
                                aria-hidden="true"
                              />
                              <button
                                type="button"
                                onClick={() => openEditor(role)}
                                className="truncate text-left text-sm font-semibold hover:underline focus:outline-none text-slate-900 dark:text-white"
                                style={displayColor ? {color: displayColor} : undefined}
                              >
                                {role.name}
                              </button>
                              {role.hoist && (
                                <span className="rounded bg-slate-900/6 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-500 dark:bg-white/8 dark:text-[#A5A09B]">
                                  Hoisted
                                </span>
                              )}
                              {role.managed && (
                                <span className="rounded bg-indigo-500/12 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                                  Bot / Managed
                                </span>
                              )}
                              {role.missingOnLastSync && (
                                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                                  Missing
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-500 dark:text-[#7D7872]">
                              <span>ID: {role.discordRoleId}</span>
                              {role.colorHex && <span>{role.colorHex}</span>}
                              <span>pos {role.position}</span>
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Member count */}
                      <td className="px-3 py-2.5 text-right">
                        <span className="inline-flex items-center justify-end gap-1.5 font-mono text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                          <Users className="h-3.5 w-3.5 text-slate-400 dark:text-[#7D7872]" />
                          <span>
                            {role.memberCount !== null
                              ? role.memberCount.toLocaleString()
                              : '—'}
                          </span>
                        </span>
                      </td>

                      {/* Maple Mapping */}
                      <td className="px-4 py-2.5">
                        {!mappedIdentity && !role.mappedPanelRole ? (
                          <span className="text-[11px] text-slate-400 dark:text-[#6F6A65]">
                            Unmapped · No permissions
                          </span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {mappedIdentity && (
                              <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-900/10 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-900 dark:border-white/12 dark:bg-[#141416] dark:text-white">
                                <MapleAccountIcon
                                  primaryRoleId={mappedIdentity.id}
                                  iconAssetPath={mappedIdentity.iconAssetPath}
                                  iconColorHex={mappedIdentity.iconColorHex}
                                  source={mappedIdentity.id === 'player' ? 'default' : 'primary_role'}
                                  sizeClassName="h-5 w-5"
                                />
                                <span>{mappedIdentity.name}</span>
                              </span>
                            )}
                            {role.mappedPanelRole && (
                              <span className="rounded-md bg-[#E25303]/12 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[#C74602] dark:bg-[#E25303]/22 dark:text-[#F09A5A]">
                                {role.mappedPanelRole}
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="px-4 py-2.5">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => handleJumpToMembersByRole(role.discordRoleId)}
                            title="Inspect members with this Discord role"
                            aria-label={`Inspect members with ${role.name}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-900/10 bg-white text-slate-600 hover:border-[#E25303]/40 hover:text-[#E25303] dark:border-white/10 dark:bg-[#141416] dark:text-[#A5A09B] dark:hover:border-[#F09A5A]/50 dark:hover:text-[#F09A5A]"
                          >
                            <UserSearch className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleCopyId(role.discordRoleId)}
                            title="Copy Discord Role ID"
                            aria-label={`Copy ID for ${role.name}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-900/10 bg-white text-slate-600 hover:border-slate-900/20 hover:text-slate-950 dark:border-white/10 dark:bg-[#141416] dark:text-[#A5A09B] dark:hover:text-white"
                          >
                            {copiedId === role.discordRoleId ? (
                              <Check className="h-3.5 w-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditor(role)}
                            title={isAdmin ? 'Edit Maple role mapping' : 'View role details'}
                            aria-label={`Edit mapping for ${role.name}`}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-900/10 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:border-[#E25303]/40 hover:text-[#E25303] dark:border-white/10 dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:border-[#F09A5A]/50 dark:hover:text-[#F09A5A]"
                          >
                            <Edit3 className="h-3 w-3" />
                            <span>{isAdmin ? 'Edit' : 'View'}</span>
                          </button>

                          {isAdmin && (
                            isConfirmingDelete ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteRole(role.discordRoleId, role.name)}
                                  className="rounded-md bg-red-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-red-700"
                                >
                                  Remove
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPendingDeleteId(null)}
                                  className="rounded-md border border-slate-900/15 px-1.5 py-1 text-[10px] font-semibold text-slate-600 dark:border-white/15 dark:text-[#A5A09B]"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setPendingDeleteId(role.discordRoleId)}
                                title="Remove from imported list"
                                aria-label={`Remove ${role.name}`}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-900/10 bg-white text-slate-400 hover:border-red-500/35 hover:text-red-600 dark:border-white/10 dark:bg-[#141416] dark:text-[#7D7872] dark:hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
        </>
      ) : (
        <div className="space-y-4">
          {/* Member Search & Role Filter Card */}
          <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-sm font-extrabold text-slate-950 dark:text-white">
                  Individual Member Role Inspection
                </h3>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                  Search by exact Discord User ID (works without Server Members Intent) or username,
                  inspect every assigned role with its original icon and color, and filter by role.
                </p>
              </div>
              {memberSource && (
                <span className="shrink-0 rounded-md border border-slate-900/10 bg-slate-50 px-2 py-1 font-mono text-[10px] font-semibold uppercase text-slate-600 dark:border-white/10 dark:bg-[#141416] dark:text-[#A5A09B]">
                  {memberSource === 'discord_member_lookup'
                    ? 'Live ID Lookup'
                    : memberSource === 'discord_member_search'
                      ? 'Live Username Search'
                      : 'Linked Accounts'}
                </span>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runMemberSearch(memberQuery, memberRoleFilter);
              }}
              className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-12"
            >
              <div className="relative md:col-span-5">
                <label htmlFor="discord-member-search-input" className="sr-only">
                  Search Discord member by username or User ID
                </label>
                <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
                <input
                  id="discord-member-search-input"
                  type="text"
                  value={memberQuery}
                  onChange={(e) => setMemberQuery(e.target.value)}
                  placeholder="Discord User ID or username..."
                  className="w-full rounded-lg border border-slate-900/12 bg-white py-2 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white dark:focus:bg-[#19191D]"
                />
              </div>

              <div className="md:col-span-4">
                <label htmlFor="discord-member-role-filter" className="sr-only">
                  Filter members by Discord role
                </label>
                <select
                  id="discord-member-role-filter"
                  value={memberRoleFilter}
                  onChange={(e) => {
                    const nextRole = e.target.value;
                    setMemberRoleFilter(nextRole);
                    if (memberQuery.trim()) {
                      void runMemberSearch(memberQuery, nextRole);
                    }
                  }}
                  className="w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white dark:focus:bg-[#19191D]"
                >
                  <option value="">All Discord Roles</option>
                  {roles.map((r) => (
                    <option key={r.discordRoleId} value={r.discordRoleId}>
                      {r.name}
                      {r.isEveryone ? ' (default)' : ` (pos ${r.position})`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2 md:col-span-3">
                <button
                  type="submit"
                  disabled={memberSearchLoading}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-50"
                >
                  <Search className="h-3.5 w-3.5" />
                  <span>{memberSearchLoading ? 'Searching…' : 'Inspect'}</span>
                </button>
                {(memberQuery || memberRoleFilter) && (
                  <button
                    type="button"
                    onClick={() => {
                      setMemberQuery('');
                      setMemberRoleFilter('');
                      void runMemberSearch('', '');
                    }}
                    className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:bg-[#222227]"
                  >
                    Clear
                  </button>
                )}
              </div>
            </form>

            {isAdmin && (
              <div className="mt-2.5 flex justify-end">
                <button
                  type="button"
                  disabled={syncingAllLinked}
                  onClick={() => void handleSyncAllLinkedFromDiscord()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-500/20 disabled:opacity-50 dark:text-emerald-300"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncingAllLinked ? 'animate-spin' : ''}`} />
                  <span>{syncingAllLinked ? 'Syncing Linked…' : 'Sync All Linked (Discord → Web)'}</span>
                </button>
              </div>
            )}

            <div className="mt-3 flex items-start gap-2 rounded-lg border border-slate-900/8 bg-slate-50 px-3 py-2 text-[11px] text-slate-600 dark:border-white/8 dark:bg-[#141416] dark:text-[#A5A09B]">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E25303] dark:text-[#F09A5A]" />
              <span>
                Inspecting a member&apos;s Discord roles never grants Maple permissions. Only
                authorized Maple administrators can explicitly assign or remove Maple roles, and
                every change is written to the admin audit log.
              </span>
            </div>

            {memberSearchError && (
              <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-50 px-3 py-2 text-xs text-red-800 dark:bg-red-950/35 dark:text-red-300">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{memberSearchError}</span>
              </div>
            )}

            {memberSearchNotice && (
              <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{memberSearchNotice}</span>
              </div>
            )}
          </div>

          {/* Member Inspection Results */}
          <div className="space-y-3">
            {memberSearchLoading ? (
              <div className="rounded-xl border border-slate-900/10 bg-white/95 px-4 py-12 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#19191D]/90 dark:text-[#A5A09B]">
                Retrieving Discord member details…
              </div>
            ) : members.length === 0 ? (
              <div className="rounded-xl border border-slate-900/10 bg-white/95 px-4 py-12 text-center dark:border-white/12 dark:bg-[#19191D]/90">
                <UserSearch className="mx-auto mb-2 h-7 w-7 text-slate-400" aria-hidden="true" />
                <p className="text-sm font-bold text-slate-950 dark:text-white">
                  No matching Discord members
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-[#A5A09B]">
                  Enter an exact Discord User ID (15–22 digits) or username above to inspect live
                  roles.
                </p>
              </div>
            ) : (
              members.map((member) => {
                const isInspecting = inspectingMemberId === member.discordUserId;
                return (
                  <div
                    key={member.discordUserId}
                    className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <DiscordMemberAvatar
                          displayName={member.displayName}
                          avatarUrl={member.avatarUrl}
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate font-display text-sm font-extrabold text-slate-950 dark:text-white">
                              {member.displayName}
                            </span>
                            <span className="truncate font-mono text-xs text-slate-500 dark:text-[#A5A09B]">
                              @{member.username}
                            </span>
                            {member.isBot && (
                              <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-indigo-700 dark:text-indigo-300">
                                Bot
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-500 dark:text-[#8E8882]">
                            <span>ID: {member.discordUserId}</span>
                            <button
                              type="button"
                              onClick={() => handleCopyId(member.discordUserId)}
                              title="Copy Discord User ID"
                              aria-label={`Copy ID for ${member.username}`}
                              className="inline-flex items-center gap-1 rounded border border-slate-900/10 px-1.5 py-0.5 text-[10px] text-slate-600 hover:text-slate-950 dark:border-white/12 dark:text-[#A5A09B] dark:hover:text-white"
                            >
                              {copiedId === member.discordUserId ? (
                                <Check className="h-3 w-3 text-emerald-500" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                              <span>Copy</span>
                            </button>
                            {member.nickname &&
                              member.nickname !== member.username &&
                              member.nickname !== member.displayName && (
                                <span>Nick: {member.nickname}</span>
                              )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleInspectSingleMember(member.discordUserId)}
                          disabled={isInspecting}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:bg-[#222227]"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${isInspecting ? 'animate-spin' : ''}`} />
                          <span>{member.liveInspection ? 'Refresh Roles' : 'Inspect Live Roles'}</span>
                        </button>
                        {member.linkedAccount && (
                          <button
                            type="button"
                            onClick={() => void handleSyncMemberFromDiscord(member.discordUserId)}
                            disabled={syncingMemberId === member.discordUserId}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-500/20 disabled:opacity-50 dark:text-emerald-300"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${syncingMemberId === member.discordUserId ? 'animate-spin' : ''}`}
                            />
                            <span>Sync → Web</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openAssignmentModal(member)}
                          disabled={!isAdmin}
                          title={
                            isAdmin
                              ? 'Explicitly assign or remove a Maple website role'
                              : 'Admin authorization required to assign Maple roles'
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-50"
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          <span>Assign Maple Role</span>
                        </button>
                      </div>
                    </div>

                    {/* Linked Maple Account Summary */}
                    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-slate-900/8 bg-slate-50/80 px-3 py-2 text-xs dark:border-white/8 dark:bg-[#141416]">
                      <Link2 className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-[#8E8882]" />
                      {member.linkedAccount ? (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="font-semibold text-slate-950 dark:text-white">
                            Maple: @{member.linkedAccount.handle}
                          </span>
                          <span className="rounded bg-[#E25303]/12 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[#C74602] dark:bg-[#E25303]/22 dark:text-[#F09A5A]">
                            Panel: {member.linkedAccount.panelRole}
                          </span>
                          {member.linkedAccount.minecraftUsername ? (
                            <span className="text-slate-600 dark:text-[#A5A09B]">
                              MC: {member.linkedAccount.minecraftUsername}
                              {member.linkedAccount.primaryIdentityRoleName
                                ? ` · Identity: ${member.linkedAccount.primaryIdentityRoleName}`
                                : ''}
                            </span>
                          ) : (
                            <span className="text-slate-500 dark:text-[#8E8882]">
                              No Minecraft account linked
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-500 dark:text-[#8E8882]">
                          Not linked to a Maple website account yet (cannot assign Maple role until
                          the member links Discord).
                        </span>
                      )}
                    </div>

                    {/* Complete Assigned Discord Roles */}
                    <div className="mt-3">
                      <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8E8882]">
                        {member.liveInspection
                          ? `Assigned Discord Roles (${member.roles.length})`
                          : 'Discord Roles'}
                      </p>
                      {!member.liveInspection ? (
                        <p className="text-xs text-slate-500 dark:text-[#8E8882]">
                          Click <strong className="font-semibold">Inspect Live Roles</strong> to
                          fetch this member&apos;s complete Discord role list.
                        </p>
                      ) : member.roles.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-[#8E8882]">
                          No roles returned for this member.
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {member.roles.map((r) => (
                            <DiscordMemberRoleChip
                              key={r.discordRoleId}
                              role={r}
                              isDark={isDark}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Role Mapping Modal */}
      {editingRole && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="discord-role-modal-title"
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={closeEditor}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-900/12 bg-white p-5 shadow-2xl dark:border-white/14 dark:bg-[#19191D]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-900/10 pb-3 dark:border-white/10">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-900/10 bg-slate-100 dark:border-white/10 dark:bg-[#141416]">
                  <DiscordRoleVisual role={editingRole} sizeClass="h-7 w-7" />
                </div>
                <div className="min-w-0">
                  <h3
                    id="discord-role-modal-title"
                    className="truncate font-display text-base font-extrabold text-slate-950 dark:text-white"
                    style={{
                      color: resolveAccessibleRoleColor(
                        editingRole.colorHex,
                        isDark ? 'dark' : 'light',
                      ),
                    }}
                  >
                    {editingRole.name}
                  </h3>
                  <p className="font-mono text-[11px] text-slate-500 dark:text-[#8E8882]">
                    ID: {editingRole.discordRoleId} · pos {editingRole.position}
                    {editingRole.colorHex ? ` · ${editingRole.colorHex}` : ''}
                    {editingRole.memberCount !== null
                      ? ` · ${editingRole.memberCount.toLocaleString()} members`
                      : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeEditor}
                aria-label="Close mapping editor"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-900/10 text-slate-500 hover:text-slate-950 dark:border-white/10 dark:text-[#A5A09B] dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveMapping(e)} className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-800 dark:text-white">
                  Maple Identity Role (optional)
                </label>
                <select
                  value={mapIdentityRoleId}
                  onChange={(e) => setMapIdentityRoleId(e.target.value)}
                  disabled={!isAdmin || savingMap}
                  className="w-full rounded-lg border border-slate-900/15 bg-white px-3 py-2 text-xs font-semibold text-slate-950 focus:border-[#E25303] focus:outline-none disabled:opacity-60 dark:border-white/15 dark:bg-[#141416] dark:text-white dark:focus:bg-[#19191D]"
                >
                  <option value="">None (unmapped)</option>
                  {identityRoles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.iconColorName})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-800 dark:text-white">
                  Staff Panel Permission Role (optional)
                </label>
                <select
                  value={mapPanelRole}
                  onChange={(e) => setMapPanelRole(e.target.value as '' | DiscordPanelPermissionRole)}
                  disabled={!isAdmin || savingMap}
                  className="w-full rounded-lg border border-slate-900/15 bg-white px-3 py-2 text-xs font-semibold text-slate-950 focus:border-[#E25303] focus:outline-none disabled:opacity-60 dark:border-white/15 dark:bg-[#141416] dark:text-white dark:focus:bg-[#19191D]"
                >
                  {PANEL_ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value || 'none'} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                {mapPanelRole && (
                  <p className="mt-1.5 flex items-start gap-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                    <span>
                      Saving this mapping records your choice without automatically granting panel
                      access to existing members.
                    </span>
                  </p>
                )}
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-900/10 bg-slate-50 px-3 py-2 text-xs dark:border-white/10 dark:bg-[#141416]">
                <input
                  type="checkbox"
                  checked={mapAutoSync}
                  onChange={(e) => setMapAutoSync(e.target.checked)}
                  disabled={!isAdmin || savingMap}
                  className="h-4 w-4 rounded accent-[#E25303]"
                />
                <span className="text-slate-800 dark:text-[#D2CCC6]">
                  Mark eligible for future manual role sync (off by default)
                </span>
              </label>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-800 dark:text-white">
                  Admin Notes (optional)
                </label>
                <textarea
                  rows={2}
                  maxLength={240}
                  value={mapNotes}
                  onChange={(e) => setMapNotes(e.target.value)}
                  disabled={!isAdmin || savingMap}
                  placeholder="Optional internal note for this role mapping..."
                  className="w-full rounded-lg border border-slate-900/15 bg-white px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none disabled:opacity-60 dark:border-white/15 dark:bg-[#141416] dark:text-white dark:focus:bg-[#19191D]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-900/10 pt-3 dark:border-white/10">
                {isAdmin ? (
                  <button
                    type="button"
                    onClick={() => void handleClearMapping()}
                    disabled={savingMap || (!editingRole.mappedIdentityRoleId && !editingRole.mappedPanelRole && !editingRole.notes)}
                    className="rounded-lg border border-red-500/30 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-40 dark:bg-red-950/40 dark:text-red-300"
                  >
                    Clear Mapping
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-500 dark:text-[#8E8882]">
                    Read-only view (Admin required to edit)
                  </span>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={closeEditor}
                    className="rounded-lg border border-slate-900/12 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:text-[#D2CCC6] dark:hover:bg-[#222227]"
                  >
                    Close
                  </button>
                  {isAdmin && (
                    <button
                      type="submit"
                      disabled={savingMap}
                      className="rounded-lg bg-[#E25303] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-50"
                    >
                      {savingMap ? 'Saving…' : 'Save Mapping'}
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Explicit Admin-Only Maple Role Assignment Modal */}
      {assigningMember && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="discord-member-assign-modal-title"
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={closeAssignmentModal}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-900/12 bg-white p-5 shadow-2xl dark:border-white/14 dark:bg-[#19191D]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-900/10 pb-3 dark:border-white/10">
              <div className="flex min-w-0 items-center gap-3">
                <DiscordMemberAvatar
                  displayName={assigningMember.displayName}
                  avatarUrl={assigningMember.avatarUrl}
                  sizeClass="h-10 w-10"
                />
                <div className="min-w-0">
                  <h3
                    id="discord-member-assign-modal-title"
                    className="truncate font-display text-base font-extrabold text-slate-950 dark:text-white"
                  >
                    Assign Maple Role — {assigningMember.displayName}
                  </h3>
                  <p className="font-mono text-[11px] text-slate-500 dark:text-[#8E8882]">
                    @{assigningMember.username} · ID: {assigningMember.discordUserId}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeAssignmentModal}
                aria-label="Close role assignment dialog"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-900/10 text-slate-500 hover:text-slate-950 dark:border-white/10 dark:text-[#A5A09B] dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {!assigningMember.linkedAccount ? (
              <div className="mt-4 space-y-4">
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-50 px-3 py-2.5 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    This Discord member has not linked a Maple website account yet. Ask them to sign
                    in and link their Discord account before assigning a Maple role.
                  </span>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={closeAssignmentModal}
                    className="rounded-lg border border-slate-900/12 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:text-[#D2CCC6] dark:hover:bg-[#222227]"
                  >
                    Close
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={(e) => void handleSaveMemberAssignment(e)} className="mt-4 space-y-4">
                <div className="flex items-start gap-2 rounded-lg border border-slate-900/8 bg-slate-50 px-3 py-2 text-[11px] text-slate-600 dark:border-white/8 dark:bg-[#141416] dark:text-[#A5A09B]">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E25303] dark:text-[#F09A5A]" />
                  <span>
                    Discord roles never automatically map to Maple permissions. Choose the exact
                    Maple role for{' '}
                    <strong className="font-semibold text-slate-900 dark:text-white">
                      @{assigningMember.linkedAccount.handle}
                    </strong>{' '}
                    below. Every change is logged in the admin audit log.
                  </span>
                </div>

                <div>
                  <label
                    htmlFor="assign-maple-panel-role"
                    className="mb-1 block text-xs font-bold text-slate-800 dark:text-white"
                  >
                    Maple Website Role
                  </label>
                  <select
                    id="assign-maple-panel-role"
                    value={assignPanelRole}
                    onChange={(e) =>
                      setAssignPanelRole(e.target.value as DiscordMaplePanelRole)
                    }
                    disabled={!isAdmin || savingAssignment}
                    className="w-full rounded-lg border border-slate-900/15 bg-white px-3 py-2 text-xs font-semibold text-slate-950 focus:border-[#E25303] focus:outline-none disabled:opacity-60 dark:border-white/15 dark:bg-[#141416] dark:text-white dark:focus:bg-[#19191D]"
                  >
                    {MAPLE_WEBSITE_ROLE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="assign-maple-identity-role"
                    className="mb-1 block text-xs font-bold text-slate-800 dark:text-white"
                  >
                    Maple Identity Role (optional)
                  </label>
                  <select
                    id="assign-maple-identity-role"
                    value={assignIdentityRoleId}
                    onChange={(e) => setAssignIdentityRoleId(e.target.value)}
                    disabled={
                      !isAdmin ||
                      savingAssignment ||
                      !assigningMember.linkedAccount.minecraftUuid ||
                      !assigningMember.linkedAccount.ownershipVerified
                    }
                    className="w-full rounded-lg border border-slate-900/15 bg-white px-3 py-2 text-xs font-semibold text-slate-950 focus:border-[#E25303] focus:outline-none disabled:opacity-50 dark:border-white/15 dark:bg-[#141416] dark:text-white dark:focus:bg-[#19191D]"
                  >
                    <option value="">Keep unchanged</option>
                    {identityRoles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.iconColorName})
                      </option>
                    ))}
                  </select>
                  {(!assigningMember.linkedAccount.minecraftUuid ||
                    !assigningMember.linkedAccount.ownershipVerified) && (
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-[#8E8882]">
                      Requires a verified linked Minecraft account to change Maple Identity Role.
                    </p>
                  )}
                </div>

                {assigningMember.roles.length > 0 && (
                  <div>
                    <label
                      htmlFor="assign-discord-role-context"
                      className="mb-1 block text-xs font-bold text-slate-800 dark:text-white"
                    >
                      Reference Discord Role (audit log only, optional)
                    </label>
                    <select
                      id="assign-discord-role-context"
                      value={assignDiscordRoleContextId}
                      onChange={(e) => setAssignDiscordRoleContextId(e.target.value)}
                      disabled={!isAdmin || savingAssignment}
                      className="w-full rounded-lg border border-slate-900/15 bg-white px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none disabled:opacity-60 dark:border-white/15 dark:bg-[#141416] dark:text-white dark:focus:bg-[#19191D]"
                    >
                      <option value="">None specified</option>
                      {assigningMember.roles.map((r) => (
                        <option key={r.discordRoleId} value={r.discordRoleId}>
                          {r.imported ? r.name : `Unimported (${r.discordRoleId})`}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="assign-role-reason"
                    className="mb-1 block text-xs font-bold text-slate-800 dark:text-white"
                  >
                    Audit Reason (optional)
                  </label>
                  <textarea
                    id="assign-role-reason"
                    rows={2}
                    maxLength={240}
                    value={assignReason}
                    onChange={(e) => setAssignReason(e.target.value)}
                    disabled={!isAdmin || savingAssignment}
                    placeholder="Reason for assigning or removing this Maple role..."
                    className="w-full rounded-lg border border-slate-900/15 bg-white px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none disabled:opacity-60 dark:border-white/15 dark:bg-[#141416] dark:text-white dark:focus:bg-[#19191D]"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-900/10 pt-3 dark:border-white/10">
                  {assigningMember.linkedAccount.panelRole !== 'player' ? (
                    confirmRemoveAccess ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleRemoveMemberPanelRole()}
                          disabled={savingAssignment}
                          className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                        >
                          Confirm Removal
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveAccess(false)}
                          disabled={savingAssignment}
                          className="rounded-lg border border-slate-900/15 px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:border-white/15 dark:text-[#A5A09B]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveAccess(true)}
                        disabled={savingAssignment}
                        className="rounded-lg border border-red-500/30 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-40 dark:bg-red-950/40 dark:text-red-300"
                      >
                        Remove Staff Access
                      </button>
                    )
                  ) : (
                    <span className="text-[11px] text-slate-500 dark:text-[#8E8882]">
                      Currently a standard Player account
                    </span>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={closeAssignmentModal}
                      className="rounded-lg border border-slate-900/12 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:text-[#D2CCC6] dark:hover:bg-[#222227]"
                    >
                      Close
                    </button>
                    <button
                      type="submit"
                      disabled={savingAssignment}
                      className="rounded-lg bg-[#E25303] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-50"
                    >
                      {savingAssignment ? 'Saving…' : 'Save Role'}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
