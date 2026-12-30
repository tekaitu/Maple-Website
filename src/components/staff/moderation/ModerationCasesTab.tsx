import {FormEvent, useCallback, useEffect, useState} from 'react';
import {CheckCircle2, Plus, RotateCcw, Search, Send} from 'lucide-react';
import type {IncidentActionKey} from '../../../../shared/moderation';
import {mapleApiRequest} from '../../../context/PlatformContext';
import {MapleSelect} from '../../MapleSelect';
import {
  DiscordIncidentEmbedPreview,
  caseStatusBadgeClass,
  hasModPerm,
  type ModerationActorSummary,
  type ModerationCaseDto,
  type ModerationCaseNoteDto,
} from './types';

interface Props {
  actor: ModerationActorSummary;
  initialCaseId?: string;
  onFeedback: (fb: {ok: boolean; text: string} | null) => void;
}

export function ModerationCasesTab({actor, initialCaseId, onFeedback}: Props) {
  const [cases, setCases] = useState<ModerationCaseDto[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const [selectedId, setSelectedId] = useState<string | null>(initialCaseId ?? null);
  const [detail, setDetail] = useState<{
    caseRecord: ModerationCaseDto;
    notes: ModerationCaseNoteDto[];
    relatedCases: ModerationCaseDto[];
  } | null>(null);
  const [noteText, setNoteText] = useState('');
  const [busy, setBusy] = useState(false);

  // Manual case creation
  const [showNew, setShowNew] = useState(false);
  const [newMemberId, setNewMemberId] = useState('');
  const [newMemberName, setNewMemberName] = useState('');
  const [newCategory, setNewCategory] = useState('custom_rules');
  const [newReason, setNewReason] = useState('');

  const loadCases = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (categoryFilter !== 'all') qs.set('category', categoryFilter);
      qs.set('limit', '50');
      const res = await mapleApiRequest<{cases?: ModerationCaseDto[]; total?: number}>(
        `/api/v1/staff/moderation/cases?${qs.toString()}`,
      );
      if (res.ok) {
        const list = res.data.cases ?? [];
        setCases(list);
        setTotal(res.data.total ?? list.length);
        if (!selectedId && list.length > 0) {
          setSelectedId(list[0].id);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, categoryFilter, selectedId]);

  const loadDetail = useCallback(async (id: string) => {
    const res = await mapleApiRequest<{
      caseRecord?: ModerationCaseDto;
      notes?: ModerationCaseNoteDto[];
      relatedCases?: ModerationCaseDto[];
    }>(`/api/v1/staff/moderation/cases/${encodeURIComponent(id)}`);
    if (res.ok && res.data.caseRecord) {
      setDetail({
        caseRecord: res.data.caseRecord,
        notes: res.data.notes ?? [],
        relatedCases: res.data.relatedCases ?? [],
      });
    }
  }, []);

  useEffect(() => {
    void loadCases();
  }, [loadCases]);

  useEffect(() => {
    if (initialCaseId) setSelectedId(initialCaseId);
  }, [initialCaseId]);

  useEffect(() => {
    if (selectedId) void loadDetail(selectedId);
    else setDetail(null);
  }, [selectedId, loadDetail]);

  const handleIncidentAction = async (action: IncidentActionKey, customTimeoutMinutes?: number) => {
    if (!detail) return;
    setBusy(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{ok?: boolean; message?: string; error?: string}>(
        `/api/v1/staff/moderation/cases/${encodeURIComponent(detail.caseRecord.id)}/action`,
        {
          method: 'POST',
          body: JSON.stringify({action, customTimeoutMinutes}),
        },
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.message || res.data.error || 'Action rejected.'});
        return;
      }
      onFeedback({ok: true, text: res.data.message || 'Action applied.'});
      await Promise.all([loadDetail(detail.caseRecord.id), loadCases()]);
    } finally {
      setBusy(false);
    }
  };

  const handleResolve = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      const res = await mapleApiRequest(
        `/api/v1/staff/moderation/cases/${encodeURIComponent(detail.caseRecord.id)}/resolve`,
        {method: 'POST', body: JSON.stringify({})},
      );
      if (!res.ok) onFeedback({ok: false, text: res.data.error || 'Could not resolve case.'});
      else {
        onFeedback({ok: true, text: `Case ${detail.caseRecord.caseCode} resolved.`});
        await Promise.all([loadDetail(detail.caseRecord.id), loadCases()]);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleReverse = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      const res = await mapleApiRequest<{message?: string; error?: string}>(
        `/api/v1/staff/moderation/cases/${encodeURIComponent(detail.caseRecord.id)}/reverse`,
        {method: 'POST', body: JSON.stringify({reason: 'Reversed via staff panel'})},
      );
      if (!res.ok) onFeedback({ok: false, text: res.data.error || res.data.message || 'Could not reverse case.'});
      else {
        onFeedback({ok: true, text: res.data.message || 'Case reversed.'});
        await Promise.all([loadDetail(detail.caseRecord.id), loadCases()]);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAddNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !noteText.trim()) return;
    setBusy(true);
    try {
      const res = await mapleApiRequest(
        `/api/v1/staff/moderation/cases/${encodeURIComponent(detail.caseRecord.id)}/notes`,
        {method: 'POST', body: JSON.stringify({content: noteText.trim()})},
      );
      if (!res.ok) onFeedback({ok: false, text: res.data.error || 'Could not add note.'});
      else {
        setNoteText('');
        await loadDetail(detail.caseRecord.id);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreateManualCase = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await mapleApiRequest<{caseRecord?: ModerationCaseDto; error?: string}>(
        '/api/v1/staff/moderation/cases',
        {
          method: 'POST',
          body: JSON.stringify({
            memberId: newMemberId.trim(),
            memberUsername: newMemberName.trim() || undefined,
            category: newCategory,
            reason: newReason.trim(),
            actionTaken: 'warning',
          }),
        },
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error || 'Could not create case.'});
        return;
      }
      setShowNew(false);
      setNewMemberId('');
      setNewMemberName('');
      setNewReason('');
      if (res.data.caseRecord) setSelectedId(res.data.caseRecord.id);
      onFeedback({ok: true, text: `Created manual case ${res.data.caseRecord?.caseCode}.`});
      await loadCases();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 max-w-xs">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search case ID, member, reason..."
              className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 focus:border-[#E25303] focus:outline-none dark:border-white/12 dark:bg-[#141416] dark:text-white"
            />
          </div>
          <MapleSelect
            size="sm"
            className="w-36"
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              {value: 'all', label: 'All Statuses'},
              {value: 'open', label: 'Open'},
              {value: 'escalated', label: 'Escalated'},
              {value: 'actioned', label: 'Actioned'},
              {value: 'resolved', label: 'Resolved'},
              {value: 'dismissed', label: 'Dismissed'},
              {value: 'reversed', label: 'Reversed'},
            ]}
          />
          <MapleSelect
            size="sm"
            className="w-44"
            value={categoryFilter}
            onChange={setCategoryFilter}
            options={[
              {value: 'all', label: 'All Categories'},
              {value: 'inappropriate_language', label: 'Inappropriate Language'},
              {value: 'insults_harassment', label: 'Insults & Harassment'},
              {value: 'spam_expressions', label: 'Spam Expressions'},
              {value: 'advertising', label: 'Advertising'},
              {value: 'suspicious_links', label: 'Suspicious Links'},
              {value: 'links', label: 'Link Protection'},
              {value: 'spam', label: 'Spam Protection'},
              {value: 'mentions', label: 'Mention Protection'},
              {value: 'account', label: 'Account Protection'},
              {value: 'custom_rules', label: 'Custom Rules'},
            ]}
          />
        </div>
        {hasModPerm(actor, 'mod.action_warn') && (
          <button
            type="button"
            onClick={() => setShowNew((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#c84902] dark:bg-white dark:text-black"
          >
            <Plus className="h-3.5 w-3.5" />
            New Case
          </button>
        )}
      </div>

      {showNew && (
        <form
          onSubmit={handleCreateManualCase}
          className="grid grid-cols-1 gap-3 rounded-xl border border-slate-900/10 bg-white/95 p-4 md:grid-cols-12 dark:border-white/12 dark:bg-[#19191D]/90"
        >
          <input
            type="text"
            required
            value={newMemberId}
            onChange={(e) => setNewMemberId(e.target.value)}
            placeholder="Discord Member ID"
            className="md:col-span-3 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-white/12 dark:bg-[#141416] dark:text-white"
          />
          <input
            type="text"
            value={newMemberName}
            onChange={(e) => setNewMemberName(e.target.value)}
            placeholder="Username (optional)"
            className="md:col-span-2 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/12 dark:bg-[#141416] dark:text-white"
          />
          <MapleSelect
            className="md:col-span-2"
            size="sm"
            value={newCategory}
            onChange={setNewCategory}
            options={[
              {value: 'custom_rules', label: 'Custom Rules'},
              {value: 'inappropriate_language', label: 'Language'},
              {value: 'spam', label: 'Spam'},
              {value: 'links', label: 'Links'},
              {value: 'insults_harassment', label: 'Harassment'},
            ]}
          />
          <input
            type="text"
            required
            value={newReason}
            onChange={(e) => setNewReason(e.target.value)}
            placeholder="Reason for moderation case..."
            className="md:col-span-3 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/12 dark:bg-[#141416] dark:text-white"
          />
          <button
            type="submit"
            disabled={busy}
            className="md:col-span-2 rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-semibold text-white"
          >
            Create Case
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Case List */}
        <div className="xl:col-span-5 overflow-hidden rounded-xl border border-slate-900/10 bg-white/95 dark:border-white/12 dark:bg-[#19191D]/90">
          <div className="border-b border-slate-900/8 px-3.5 py-2.5 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:border-white/8 dark:text-[#8E8780]">
            Cases ({total})
          </div>
          <div className="max-h-[620px] divide-y divide-slate-900/6 overflow-y-auto dark:divide-white/6">
            {loading ? (
              <p className="p-6 text-center text-xs text-slate-500">Loading cases...</p>
            ) : cases.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                No moderation cases found. Run a dry-run simulation from Overview or adjust filters.
              </p>
            ) : (
              cases.map((c) => {
                const active = selectedId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedId(c.id)}
                    className={`w-full px-3.5 py-3 text-left transition-colors ${
                      active
                        ? 'bg-[#E25303]/8 dark:bg-white/[0.06]'
                        : 'hover:bg-slate-50 dark:hover:bg-white/[0.02]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                        {c.caseCode}
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${caseStatusBadgeClass(c.status)}`}
                      >
                        {c.status}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-xs font-medium text-slate-800 dark:text-[#EAE5E0]">
                      {c.memberDisplayName}{' '}
                      <span className="font-mono text-[10.5px] text-slate-500">
                        · {c.category}
                      </span>
                    </p>
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                      {c.reason}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Case Detail + Interactive Discord Incident Embed */}
        <div className="xl:col-span-7 space-y-4">
          {!detail ? (
            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-10 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#19191D]/90">
              Select a moderation case to inspect its interactive Discord incident embed, history, and immutable moderator notes.
            </div>
          ) : (
            <>
              <DiscordIncidentEmbedPreview
                caseRecord={detail.caseRecord}
                busy={busy}
                onAction={handleIncidentAction}
                canTimeout={hasModPerm(actor, 'mod.action_timeout')}
                canKick={hasModPerm(actor, 'mod.action_kick')}
                canBan={hasModPerm(actor, 'mod.action_ban')}
                canEscalate={hasModPerm(actor, 'mod.action_escalate')}
                canDismiss={hasModPerm(actor, 'mod.action_dismiss')}
              />

              <div className="flex flex-wrap items-center gap-2">
                {hasModPerm(actor, 'mod.resolve_cases') &&
                  detail.caseRecord.status !== 'resolved' &&
                  detail.caseRecord.status !== 'dismissed' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleResolve}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Mark Resolved
                    </button>
                  )}
                {hasModPerm(actor, 'mod.action_reverse') &&
                  detail.caseRecord.status !== 'reversed' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleReverse}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/35 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-500/20 disabled:opacity-50 dark:text-sky-300"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reverse Eligible Action
                    </button>
                  )}
              </div>

              {/* Immutable Notes */}
              <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
                  Immutable Moderator Notes & Timeline ({detail.notes.length})
                </h4>
                <div className="mt-3 space-y-2 max-h-56 overflow-y-auto">
                  {detail.notes.length === 0 ? (
                    <p className="text-[11px] text-slate-500">No notes recorded yet.</p>
                  ) : (
                    detail.notes.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-lg border border-slate-900/8 bg-slate-50 px-3 py-2 text-xs dark:border-white/8 dark:bg-[#141416]"
                      >
                        <div className="flex items-center justify-between text-[10.5px] text-slate-500">
                          <span className="font-semibold text-slate-700 dark:text-[#D2CCC6]">
                            {n.authorHandle} · {n.noteType}
                          </span>
                          <span className="font-mono">
                            {new Date(n.createdAtIso).toLocaleString()}
                          </span>
                        </div>
                        <p className="mt-1 text-slate-800 dark:text-[#EAE5E0]">{n.content}</p>
                      </div>
                    ))
                  )}
                </div>
                {hasModPerm(actor, 'mod.add_notes') && (
                  <form onSubmit={handleAddNote} className="mt-3 flex gap-2">
                    <input
                      type="text"
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      placeholder="Append immutable moderator note..."
                      className="flex-1 rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-white/12 dark:bg-[#141416] dark:text-white"
                    />
                    <button
                      type="submit"
                      disabled={busy || !noteText.trim()}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-black"
                    >
                      <Send className="h-3 w-3" />
                      Add
                    </button>
                  </form>
                )}
              </div>

              {detail.relatedCases.length > 0 && (
                <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
                    Related Cases for This Member
                  </h4>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {detail.relatedCases.map((rc) => (
                      <button
                        key={rc.id}
                        type="button"
                        onClick={() => setSelectedId(rc.id)}
                        className="rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-800 hover:border-[#E25303] dark:border-white/12 dark:bg-[#141416] dark:text-white"
                      >
                        {rc.caseCode} ({rc.status})
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
