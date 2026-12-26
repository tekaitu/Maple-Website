import {FormEvent, useCallback, useEffect, useMemo, useState} from 'react';
import {
  Check,
  ExternalLink,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  getTeamDepartmentSpec,
  getTeamEmoteLabel,
  getTeamRoleSpec,
  normalizeTeamEmotePreference,
  TEAM_DEPARTMENTS,
  TEAM_EMOTE_OPTIONS,
  TEAM_ROLES,
  type TeamDepartmentKey,
  type TeamEmotePreference,
  type TeamMemberDto,
  type TeamRoleKey,
} from '../../../shared/teamRoster';
import {mapleApiRequest} from '../../context/PlatformContext';
import {getMainSiteAbsoluteUrl} from '../../lib/surface';
import type {MapleUserRole} from '../../types/platform';
import {CountryFlag} from '../CountryFlag';
import {CountrySelector} from '../CountrySelector';
import {MapleAccountIcon} from '../MaplePlusBadge';
import {MapleSelect} from '../MapleSelect';
import {StaffCountryFlagCard} from '../StaffCountryFlagCard';
import {TeamSkinHeadAvatar} from '../TeamSkinRender';

interface StaffTeamSectionProps {
  actorRole: MapleUserRole;
  onFeedback: (feedback: {ok: boolean; text: string} | null) => void;
}

const inputClass =
  'w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-[#E25303] focus:bg-white dark:border-white/12 dark:bg-[#19191D] dark:text-white dark:focus:border-[#F09A5A] dark:focus:bg-[#19191D]';

export function StaffTeamSection({actorRole, onFeedback}: StaffTeamSectionProps) {
  const [members, setMembers] = useState<TeamMemberDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [departmentFilter, setDepartmentFilter] = useState<'all' | TeamDepartmentKey>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Form state (shared for Add & Edit)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [minecraftUsername, setMinecraftUsername] = useState('');
  const [roleKey, setRoleKey] = useState<TeamRoleKey>('client_developer');
  const [emoteKey, setEmoteKey] = useState<TeamEmotePreference>('auto');
  const [title, setTitle] = useState('');
  const [countryCode, setCountryCode] = useState<string | null>(null);
  const [showCountryFlag, setShowCountryFlag] = useState(false);
  const [socialUrl, setSocialUrl] = useState('');
  const [sortOrder, setSortOrder] = useState('0');
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [updatingEmoteId, setUpdatingEmoteId] = useState<string | null>(null);

  const canEdit = actorRole === 'admin' || actorRole === 'staff';
  const isAdmin = actorRole === 'admin';

  const loadMembers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await mapleApiRequest<{members?: TeamMemberDto[]}>('/api/v1/staff/team');
      if (res.ok && Array.isArray(res.data.members)) {
        setMembers(res.data.members);
      } else {
        onFeedback({ok: false, text: res.data.error ?? 'Could not load the team list.'});
      }
    } catch {
      onFeedback({ok: false, text: 'Could not reach the server to load the team list.'});
    } finally {
      setLoading(false);
    }
  }, [onFeedback]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  const resetForm = () => {
    setEditingId(null);
    setDisplayName('');
    setMinecraftUsername('');
    setRoleKey('client_developer');
    setEmoteKey('auto');
    setTitle('');
    setCountryCode(null);
    setShowCountryFlag(false);
    setSocialUrl('');
    setSortOrder('0');
  };

  const startEdit = (member: TeamMemberDto) => {
    setEditingId(member.id);
    setDisplayName(member.displayName);
    setMinecraftUsername(member.minecraftUsername);
    setRoleKey(getTeamRoleSpec(member.roleKey).key);
    setEmoteKey(normalizeTeamEmotePreference(member.emoteKey));
    setTitle(member.title ?? '');
    setCountryCode(member.countryCode ?? null);
    setShowCountryFlag(Boolean(member.showCountryFlag));
    setSocialUrl(member.socialUrl ?? '');
    setSortOrder(String(member.sortOrder ?? 0));
    setConfirmRemoveId(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit || busy) return;

    const payload: Record<string, unknown> = {
      displayName: displayName.trim(),
      minecraftUsername: minecraftUsername.trim(),
      roleKey,
      emoteKey,
      title: title.trim() || null,
      socialUrl: socialUrl.trim() || null,
      sortOrder: Number.parseInt(sortOrder, 10) || 0,
    };
    if (isAdmin) {
      payload.countryCode = countryCode ?? null;
      payload.showCountryFlag = showCountryFlag;
    }

    setBusy(true);
    onFeedback(null);
    try {
      const url = editingId
        ? `/api/v1/staff/team/${encodeURIComponent(editingId)}`
        : '/api/v1/staff/team';
      const method = editingId ? 'PATCH' : 'POST';
      const res = await mapleApiRequest<{member?: TeamMemberDto}>(url, {
        method,
        body: JSON.stringify(payload),
      });
      if (!res.ok || !res.data.member) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not save team member.'});
        return;
      }
      const saved = res.data.member;
      setMembers((prev) =>
        editingId ? prev.map((m) => (m.id === saved.id ? saved : m)) : [...prev, saved],
      );
      const savedSpec = getTeamRoleSpec(saved.roleKey);
      onFeedback({
        ok: true,
        text: editingId
          ? `Updated ${saved.displayName}.`
          : `Added ${saved.displayName} to ${savedSpec.departmentLabel} · ${savedSpec.singularLabel}.`,
      });
      resetForm();
    } catch {
      onFeedback({ok: false, text: 'Network error while saving team member.'});
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (member: TeamMemberDto) => {
    if (!canEdit || busy) return;
    setBusy(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{ok?: boolean}>(
        `/api/v1/staff/team/${encodeURIComponent(member.id)}`,
        {method: 'DELETE'},
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not remove team member.'});
        return;
      }
      setMembers((prev) => prev.filter((m) => m.id !== member.id));
      if (editingId === member.id) resetForm();
      setConfirmRemoveId(null);
      onFeedback({ok: true, text: `Removed ${member.displayName} from the team list.`});
    } catch {
      onFeedback({ok: false, text: 'Network error while removing team member.'});
    } finally {
      setBusy(false);
    }
  };

  const handleQuickEmoteChange = async (
    member: TeamMemberDto,
    nextEmote: TeamEmotePreference,
  ) => {
    if (!canEdit || updatingEmoteId === member.id) return;
    setUpdatingEmoteId(member.id);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{member?: TeamMemberDto}>(
        `/api/v1/staff/team/${encodeURIComponent(member.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({emoteKey: nextEmote}),
        },
      );
      if (!res.ok || !res.data.member) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not update emote.'});
        return;
      }
      const saved = res.data.member;
      setMembers((prev) => prev.map((m) => (m.id === saved.id ? saved : m)));
      if (editingId === saved.id) {
        setEmoteKey(normalizeTeamEmotePreference(saved.emoteKey));
      }
      onFeedback({
        ok: true,
        text: `Set ${saved.displayName}'s emote to ${getTeamEmoteLabel(saved.emoteKey)}.`,
      });
    } catch {
      onFeedback({ok: false, text: 'Network error while updating emote.'});
    } finally {
      setUpdatingEmoteId(null);
    }
  };

  const departmentCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of members) {
      const deptKey = getTeamRoleSpec(m.roleKey).departmentKey;
      counts.set(deptKey, (counts.get(deptKey) ?? 0) + 1);
    }
    return counts;
  }, [members]);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...members]
      .filter((m) =>
        departmentFilter === 'all'
          ? true
          : getTeamRoleSpec(m.roleKey).departmentKey === departmentFilter,
      )
      .filter((m) => {
        if (!q) return true;
        const spec = getTeamRoleSpec(m.roleKey);
        return (
          m.displayName.toLowerCase().includes(q) ||
          m.minecraftUsername.toLowerCase().includes(q) ||
          (m.title ?? '').toLowerCase().includes(q) ||
          spec.label.toLowerCase().includes(q) ||
          spec.departmentLabel.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const ra = getTeamRoleSpec(a.roleKey);
        const rb = getTeamRoleSpec(b.roleKey);
        const da = getTeamDepartmentSpec(ra.departmentKey).order;
        const db = getTeamDepartmentSpec(rb.departmentKey).order;
        if (da !== db) return da - db;
        if (ra.order !== rb.order) return ra.order - rb.order;
        if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
        return a.displayName.localeCompare(b.displayName, undefined, {sensitivity: 'base'});
      });
  }, [members, departmentFilter, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/12 dark:bg-[#19191D]/90">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
            Team Page
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-[#A5A09B]">
            Add, edit, or remove people across Admin, Developer, Director, Supervision, and Production.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadMembers()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-[#E25303]/45 hover:text-[#E25303] disabled:opacity-50 dark:border-white/12 dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <a
            href={getMainSiteAbsoluteUrl('/team')}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602]"
          >
            <span>View Team Page</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {/* Personal Country Flag Preference (own account only) */}
      <StaffCountryFlagCard compact onSaved={() => void loadMembers()} />

      {/* Add / Edit Member Form */}
      {canEdit ? (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/12 dark:bg-[#19191D]/90"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-[#E25303] dark:text-[#F09A5A]" />
              <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                {editingId ? 'Edit Team Member' : 'Add Team Member'}
              </h3>
            </div>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-[#A5A09B] dark:hover:bg-white/10"
              >
                <X className="h-3.5 w-3.5" />
                <span>Cancel</span>
              </button>
            )}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                Display Name *
              </span>
              <input
                type="text"
                required
                maxLength={40}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="tekaitu"
                className={inputClass}
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                Minecraft Username *
              </span>
              <div className="flex items-center gap-2">
                <TeamSkinHeadAvatar
                  minecraftUsername={minecraftUsername}
                  displayName={displayName || minecraftUsername || 'Skin'}
                  sizeClassName="h-9 w-9"
                />
                <input
                  type="text"
                  required
                  maxLength={16}
                  value={minecraftUsername}
                  onChange={(e) => setMinecraftUsername(e.target.value)}
                  placeholder="Notch"
                  className={inputClass}
                />
              </div>
            </label>

            <div className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                Role *
              </span>
              <MapleSelect
                id="staff-team-role-select"
                value={roleKey}
                onChange={(next) => setRoleKey(next as TeamRoleKey)}
                options={TEAM_ROLES.map((r) => ({
                  value: r.key,
                  label: `${r.departmentLabel} — ${r.label}`,
                }))}
              />
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                Title (optional)
              </span>
              <input
                type="text"
                maxLength={60}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Client Developer"
                className={inputClass}
              />
            </label>

            {isAdmin && (
              <>
                <div className="block space-y-1 sm:col-span-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                    Country Flag (optional)
                  </span>
                  <CountrySelector
                    id="staff-team-country-select"
                    value={countryCode}
                    onChange={setCountryCode}
                  />
                </div>

                <label className="flex cursor-pointer items-center gap-2 pt-5 text-xs font-semibold text-slate-700 select-none sm:col-span-2 dark:text-[#D2CCC6]">
                  <input
                    type="checkbox"
                    checked={showCountryFlag}
                    onChange={(e) => setShowCountryFlag(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-900/20 accent-[#E25303] dark:border-white/25"
                  />
                  <span>Show country flag in the Staff List</span>
                </label>
              </>
            )}

            <label className="block space-y-1 sm:col-span-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                Social Link (optional)
              </span>
              <input
                type="url"
                maxLength={300}
                value={socialUrl}
                onChange={(e) => setSocialUrl(e.target.value)}
                placeholder="https://x.com/username"
                className={inputClass}
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                Order
              </span>
              <input
                type="number"
                min={0}
                max={9999}
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value)}
                className={inputClass}
              />
            </label>

            <div className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                Emote
              </span>
              <MapleSelect
                id="staff-team-emote-select"
                value={emoteKey}
                onChange={(next) => setEmoteKey(next)}
                options={TEAM_EMOTE_OPTIONS.map((opt) => ({
                  value: opt.key,
                  label: opt.label,
                }))}
              />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] disabled:opacity-50"
            >
              {editingId ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              <span>{busy ? 'Saving...' : editingId ? 'Save Changes' : 'Add to Team'}</span>
            </button>
          </div>
        </form>
      ) : (
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 text-xs text-slate-600 dark:border-white/12 dark:bg-[#19191D]/90 dark:text-[#A5A09B]">
          Only Staff and Admins can add, edit, or remove people from the Team page.
        </div>
      )}

      {/* List & Filters */}
      <div className="rounded-xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/12 dark:bg-[#19191D]/90">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setDepartmentFilter('all')}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                departmentFilter === 'all'
                  ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:bg-[#232329]'
              }`}
            >
              All ({members.length})
            </button>
            {TEAM_DEPARTMENTS.map((dept) => {
              const count = departmentCounts.get(dept.key) ?? 0;
              const active = departmentFilter === dept.key;
              return (
                <button
                  key={dept.key}
                  type="button"
                  onClick={() => setDepartmentFilter(dept.key)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:bg-[#232329]'
                  }`}
                >
                  <MapleAccountIcon
                    primaryRoleId={dept.iconRoleKey}
                    iconAssetPath={dept.iconAssetPath}
                    sizeClassName="h-5 w-5"
                  />
                  <span>
                    {dept.label} ({count})
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search team..."
              className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 outline-none focus:border-[#E25303] focus:bg-white dark:border-white/12 dark:bg-[#141416] dark:text-white dark:focus:border-[#F09A5A] dark:focus:bg-[#19191D]"
            />
          </div>
        </div>

        <div className="mt-4 divide-y divide-slate-900/[0.07] dark:divide-white/[0.08]">
          {loading ? (
            <p className="py-8 text-center text-xs text-slate-500 dark:text-[#9A948E]">
              Loading team members...
            </p>
          ) : filteredMembers.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500 dark:text-[#9A948E]">
              No team members match this filter.
            </p>
          ) : (
            filteredMembers.map((member) => {
              const spec = getTeamRoleSpec(member.roleKey);
              const isConfirming = confirmRemoveId === member.id;
              return (
                <div
                  key={member.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <TeamSkinHeadAvatar
                      minecraftUsername={member.minecraftUsername}
                      minecraftUuid={member.minecraftUuid}
                      displayName={member.displayName}
                      sizeClassName="h-10 w-10"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-display text-sm font-bold text-slate-950 dark:text-white">
                          {member.displayName}
                        </span>
                        {member.countryCode && member.showCountryFlag && (
                          <CountryFlag
                            code={member.countryCode}
                            className="h-3 w-[18px] shrink-0"
                          />
                        )}
                        <span className="inline-flex items-center gap-1 rounded-md border border-slate-900/10 bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 dark:border-white/10 dark:bg-[#141416] dark:text-[#D2CCC6]">
                          <MapleAccountIcon
                            primaryRoleId={spec.iconRoleKey}
                            iconAssetPath={spec.iconAssetPath}
                            sizeClassName="h-5 w-5"
                          />
                          {spec.departmentLabel} · {spec.singularLabel}
                        </span>
                      </div>
                      <p className="truncate text-xs text-slate-600 dark:text-[#9A948E]">
                        MC: {member.minecraftUsername}
                        {member.title ? ` · ${member.title}` : ''}
                        {` · Order ${member.sortOrder}`}
                        {` · Emote: ${getTeamEmoteLabel(member.emoteKey)}`}
                      </p>
                    </div>
                  </div>

                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isConfirming ? (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleRemove(member)}
                            className="rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                          >
                            Confirm Remove
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveId(null)}
                            className="rounded-lg border border-slate-900/12 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-white/12 dark:text-[#D2CCC6] dark:hover:bg-white/10"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <MapleSelect
                            size="sm"
                            aria-label={`Emote for ${member.displayName}`}
                            value={normalizeTeamEmotePreference(member.emoteKey)}
                            disabled={updatingEmoteId === member.id || busy}
                            onChange={(next) => void handleQuickEmoteChange(member, next)}
                            className="w-36"
                            options={TEAM_EMOTE_OPTIONS.map((opt) => ({
                              value: opt.key,
                              label: opt.label,
                            }))}
                          />
                          <button
                            type="button"
                            onClick={() => startEdit(member)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-900/12 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#E25303]/45 hover:text-[#E25303] dark:border-white/12 dark:text-[#D2CCC6] dark:hover:text-white"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveId(member.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-500/25 px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 dark:border-red-400/25 dark:text-red-400 dark:hover:bg-red-950/30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Remove</span>
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
