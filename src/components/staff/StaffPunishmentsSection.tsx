import {FormEvent, useCallback, useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  ExternalLink,
  FilePlus2,
  Gavel,
  Link2,
  Paperclip,
  Plus,
  Search,
  Settings2,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {mapleApiRequest} from '../../context/PlatformContext';
import type {
  EscalationPreviewResult,
  MapleUserRole,
  PunishmentEscalationStep,
  PunishmentEvidenceType,
  PunishmentPlatform,
  PunishmentReasonDto,
  PunishmentRecordDto,
  PunishmentStatus,
  PunishmentTargetCandidate,
  PunishmentType,
} from '../../types/platform';

interface StaffPunishmentsSectionProps {
  actorRole: MapleUserRole;
  onFeedback: (feedback: {ok: boolean; text: string} | null) => void;
  onOverviewRefresh?: () => Promise<void>;
}

interface DraftEvidenceItem {
  id: string;
  evidenceType: PunishmentEvidenceType;
  title: string;
  url: string;
  note: string;
  originalName: string;
  mimeType: string;
  contentBase64: string;
}

const PLATFORM_LABELS: Record<PunishmentPlatform, string> = {
  client: 'Maple Client',
  discord: 'Discord',
  website: 'Website',
  support: 'Support Portal',
};

const TYPE_LABELS: Record<PunishmentType, string> = {
  warning: 'Warning',
  mute: 'Mute',
  kick: 'Kick',
  temp_ban: 'Temp Ban',
  perm_ban: 'Perm Ban',
};

const STATUS_BADGE_STYLES: Record<PunishmentStatus, string> = {
  active:
    'border-red-500/35 bg-red-50 text-red-700 dark:border-red-400/35 dark:bg-red-950/55 dark:text-red-300',
  revoked:
    'border-emerald-500/35 bg-emerald-50 text-emerald-700 dark:border-emerald-400/35 dark:bg-emerald-950/50 dark:text-emerald-300',
  appealed:
    'border-amber-500/35 bg-amber-50 text-amber-800 dark:border-amber-400/35 dark:bg-amber-950/50 dark:text-amber-300',
  expired:
    'border-slate-400/35 bg-slate-100 text-slate-600 dark:border-white/15 dark:bg-white/[0.06] dark:text-[#C99B83]',
};

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read evidence file.'));
    reader.readAsDataURL(file);
  });
}

export function StaffPunishmentsSection({
  actorRole,
  onFeedback,
  onOverviewRefresh,
}: StaffPunishmentsSectionProps) {
  const [punishments, setPunishments] = useState<PunishmentRecordDto[]>([]);
  const [reasonsList, setReasonsList] = useState<PunishmentReasonDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Filters
  const [platformFilter, setPlatformFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Selected detail + linked sibling records
  const [selectedPunishment, setSelectedPunishment] = useState<PunishmentRecordDto | null>(null);
  const [linkedPunishments, setLinkedPunishments] = useState<PunishmentRecordDto[]>([]);
  const [revokeReasonInput, setRevokeReasonInput] = useState('');

  // Add evidence to existing punishment
  const [extraEvType, setExtraEvType] = useState<PunishmentEvidenceType>('link');
  const [extraEvTitle, setExtraEvTitle] = useState('');
  const [extraEvUrl, setExtraEvUrl] = useState('');
  const [extraEvNote, setExtraEvNote] = useState('');
  const [extraEvFileName, setExtraEvFileName] = useState('');
  const [extraEvMime, setExtraEvMime] = useState('');
  const [extraEvBase64, setExtraEvBase64] = useState('');

  // Issue punishment drawer state
  const [showIssueForm, setShowIssueForm] = useState(false);
  const [issuePlatform, setIssuePlatform] = useState<PunishmentPlatform>('client');
  const [targetQuery, setTargetQuery] = useState('');
  const [targetCandidates, setTargetCandidates] = useState<PunishmentTargetCandidate[]>([]);
  const [selectedCandidate, setSelectedCandidate] = useState<PunishmentTargetCandidate | null>(null);
  const [issueReasonId, setIssueReasonId] = useState<string>('');
  const [useEscalation, setUseEscalation] = useState(true);
  const [escalationPreview, setEscalationPreview] = useState<EscalationPreviewResult | null>(null);
  const [issueType, setIssueType] = useState<PunishmentType>('warning');
  const [issueDurationMinutes, setIssueDurationMinutes] = useState('60');
  const [issueReasonText, setIssueReasonText] = useState('');
  const [draftEvidences, setDraftEvidences] = useState<DraftEvidenceItem[]>([]);

  // Admin Reason Manager state
  const [showReasonsManager, setShowReasonsManager] = useState(false);
  const [newReasonPlatform, setNewReasonPlatform] = useState<PunishmentPlatform>('client');
  const [newReasonLabel, setNewReasonLabel] = useState('');
  const [newReasonDesc, setNewReasonDesc] = useState('');
  const [newReasonStep1Type, setNewReasonStep1Type] = useState<PunishmentType>('warning');
  const [newReasonStep2Type, setNewReasonStep2Type] = useState<PunishmentType>('mute');
  const [newReasonStep2Mins, setNewReasonStep2Mins] = useState('60');
  const [newReasonStep3Type, setNewReasonStep3Type] = useState<PunishmentType>('temp_ban');
  const [newReasonStep3Mins, setNewReasonStep3Mins] = useState('10080');

  const loadPunishments = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (platformFilter !== 'all') params.set('platform', platformFilter);
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (searchQuery.trim()) params.set('search', searchQuery.trim());
      const [listRes, reasonsRes] = await Promise.all([
        mapleApiRequest<{
          punishments: PunishmentRecordDto[];
          reasonsList?: PunishmentReasonDto[];
        }>(`/api/v1/staff/punishments?${params.toString()}`),
        mapleApiRequest<{reasons: PunishmentReasonDto[]}>(
          '/api/v1/staff/punishments/reasons?includeInactive=1',
        ),
      ]);
      if (listRes.ok) {
        setPunishments(listRes.data.punishments ?? []);
      }
      if (reasonsRes.ok) {
        setReasonsList(reasonsRes.data.reasons ?? []);
      } else if (listRes.ok && listRes.data.reasonsList) {
        setReasonsList(listRes.data.reasonsList);
      }
    } finally {
      setLoading(false);
    }
  }, [platformFilter, statusFilter, searchQuery]);

  useEffect(() => {
    void loadPunishments();
  }, [loadPunishments]);

  const openDetail = useCallback(async (id: string) => {
    const res = await mapleApiRequest<{
      punishment: PunishmentRecordDto;
      linkedPunishments?: PunishmentRecordDto[];
    }>(`/api/v1/staff/punishments/${encodeURIComponent(id)}`);
    if (res.ok && res.data.punishment) {
      setSelectedPunishment(res.data.punishment);
      setLinkedPunishments(res.data.linkedPunishments ?? []);
      setRevokeReasonInput('');
    }
  }, []);

  const handleResolveTargets = async (q: string, platform: PunishmentPlatform) => {
    const clean = q.trim();
    if (clean.length < 2) {
      setTargetCandidates([]);
      return;
    }
    const params = new URLSearchParams({q: clean, platform});
    const res = await mapleApiRequest<{candidates: PunishmentTargetCandidate[]}>(
      `/api/v1/staff/punishments/resolve-target?${params.toString()}`,
    );
    if (res.ok) {
      setTargetCandidates(res.data.candidates ?? []);
    }
  };

  const platformReasons = useMemo(
    () => reasonsList.filter((r) => r.platform === issuePlatform && r.isActive),
    [reasonsList, issuePlatform],
  );

  useEffect(() => {
    if (!issueReasonId) {
      setEscalationPreview(null);
      return;
    }
    const params = new URLSearchParams({reasonId: issueReasonId});
    if (selectedCandidate?.userId) params.set('targetUserId', selectedCandidate.userId);
    if (selectedCandidate?.minecraftUuid) {
      params.set('targetMinecraftUuid', selectedCandidate.minecraftUuid);
    }
    if (selectedCandidate?.discordId) params.set('targetDiscordId', selectedCandidate.discordId);
    if (!selectedCandidate && targetQuery.trim()) {
      params.set('targetIdentifier', targetQuery.trim());
    }
    void mapleApiRequest<{preview: EscalationPreviewResult}>(
      `/api/v1/staff/punishments/escalation-preview?${params.toString()}`,
    ).then((res) => {
      if (res.ok && res.data.preview) {
        setEscalationPreview(res.data.preview);
        if (useEscalation) {
          setIssueType(res.data.preview.recommendedPunishmentType);
          if (res.data.preview.recommendedDurationMinutes) {
            setIssueDurationMinutes(String(res.data.preview.recommendedDurationMinutes));
          }
        }
      }
    });
  }, [issueReasonId, selectedCandidate, targetQuery, useEscalation]);

  const addDraftEvidenceRow = (type: PunishmentEvidenceType) => {
    setDraftEvidences((prev) => [
      ...prev,
      {
        id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        evidenceType: type,
        title: '',
        url: '',
        note: '',
        originalName: '',
        mimeType: '',
        contentBase64: '',
      },
    ]);
  };

  const updateDraftEvidence = (id: string, patch: Partial<DraftEvidenceItem>) => {
    setDraftEvidences((prev) => prev.map((ev) => (ev.id === id ? {...ev, ...patch} : ev)));
  };

  const handleIssuePunishment = async (event: FormEvent) => {
    event.preventDefault();
    if (!targetQuery.trim() && !selectedCandidate) {
      onFeedback({ok: false, text: 'Enter or select a target player before issuing a punishment.'});
      return;
    }
    setBusy(true);
    onFeedback(null);
    try {
      const needsDuration = issueType === 'mute' || issueType === 'temp_ban';
      const parsedDuration = needsDuration ? Number(issueDurationMinutes) : null;
      const evidencesPayload = draftEvidences
        .map((ev) => ({
          evidenceType: ev.evidenceType,
          ...(ev.title.trim() ? {title: ev.title.trim()} : {}),
          ...(ev.url.trim() ? {url: ev.url.trim()} : {}),
          ...(ev.note.trim() ? {note: ev.note.trim()} : {}),
          ...(ev.originalName ? {originalName: ev.originalName} : {}),
          ...(ev.mimeType ? {mimeType: ev.mimeType} : {}),
          ...(ev.contentBase64 ? {contentBase64: ev.contentBase64} : {}),
        }))
        .filter((ev) => ev.url || ev.note || ev.contentBase64);

      const res = await mapleApiRequest<{
        punishment?: PunishmentRecordDto;
        linkedPunishments?: PunishmentRecordDto[];
      }>('/api/v1/staff/punishments', {
        method: 'POST',
        body: JSON.stringify({
          platform: issuePlatform,
          targetIdentifier: targetQuery.trim() || undefined,
          targetUserId: selectedCandidate?.userId ?? null,
          targetEmail: selectedCandidate?.email ?? null,
          targetDiscordId: selectedCandidate?.discordId ?? null,
          targetDiscordUsername: selectedCandidate?.discordUsername ?? null,
          targetMinecraftUuid: selectedCandidate?.minecraftUuid ?? null,
          targetMinecraftUsername: selectedCandidate?.minecraftUsername ?? null,
          reasonId: issueReasonId || null,
          useEscalation: Boolean(issueReasonId) && useEscalation,
          punishmentType: issueType,
          durationMinutes:
            needsDuration && parsedDuration && Number.isFinite(parsedDuration)
              ? parsedDuration
              : null,
          reasonText: issueReasonText.trim(),
          evidences: evidencesPayload,
        }),
      });

      if (!res.ok || !res.data.punishment) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not issue punishment.'});
        return;
      }

      onFeedback({
        ok: true,
        text: `Issued ${res.data.punishment.punishmentCode} (${TYPE_LABELS[res.data.punishment.punishmentType]} on ${PLATFORM_LABELS[res.data.punishment.platform]}).`,
      });
      setShowIssueForm(false);
      setTargetQuery('');
      setSelectedCandidate(null);
      setTargetCandidates([]);
      setIssueReasonId('');
      setIssueReasonText('');
      setDraftEvidences([]);
      await loadPunishments();
      await openDetail(res.data.punishment.id);
      if (onOverviewRefresh) await onOverviewRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (punishmentId: string, nextStatus: PunishmentStatus) => {
    setBusy(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{punishment: PunishmentRecordDto}>(
        `/api/v1/staff/punishments/${encodeURIComponent(punishmentId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            status: nextStatus,
            reason: revokeReasonInput.trim() || undefined,
          }),
        },
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not update punishment status.'});
        return;
      }
      onFeedback({
        ok: true,
        text: `Punishment ${res.data.punishment.punishmentCode} marked as ${nextStatus}.`,
      });
      setRevokeReasonInput('');
      await loadPunishments();
      await openDetail(punishmentId);
      if (onOverviewRefresh) await onOverviewRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleAttachEvidence = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedPunishment) return;
    setBusy(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{punishment: PunishmentRecordDto}>(
        `/api/v1/staff/punishments/${encodeURIComponent(selectedPunishment.id)}/evidences`,
        {
          method: 'POST',
          body: JSON.stringify({
            evidenceType: extraEvType,
            title: extraEvTitle.trim() || undefined,
            url: extraEvUrl.trim() || undefined,
            note: extraEvNote.trim() || undefined,
            originalName: extraEvFileName || undefined,
            mimeType: extraEvMime || undefined,
            contentBase64: extraEvBase64 || undefined,
          }),
        },
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not attach evidence.'});
        return;
      }
      setExtraEvTitle('');
      setExtraEvUrl('');
      setExtraEvNote('');
      setExtraEvFileName('');
      setExtraEvMime('');
      setExtraEvBase64('');
      setSelectedPunishment(res.data.punishment);
      onFeedback({ok: true, text: 'Evidence attached to punishment record.'});
      await loadPunishments();
    } finally {
      setBusy(false);
    }
  };

  const handleCreateReason = async (event: FormEvent) => {
    event.preventDefault();
    if (!newReasonLabel.trim()) return;
    setBusy(true);
    onFeedback(null);
    try {
      const steps: PunishmentEscalationStep[] = [
        {
          offenseNumber: 1,
          punishmentType: newReasonStep1Type,
          durationMinutes: newReasonStep1Type === 'mute' || newReasonStep1Type === 'temp_ban' ? 30 : null,
          label: `1st Offense: ${TYPE_LABELS[newReasonStep1Type]}`,
        },
        {
          offenseNumber: 2,
          punishmentType: newReasonStep2Type,
          durationMinutes:
            newReasonStep2Type === 'mute' || newReasonStep2Type === 'temp_ban'
              ? Math.max(1, Number(newReasonStep2Mins) || 60)
              : null,
          label: `2nd Offense: ${TYPE_LABELS[newReasonStep2Type]}`,
        },
        {
          offenseNumber: 3,
          punishmentType: newReasonStep3Type,
          durationMinutes:
            newReasonStep3Type === 'mute' || newReasonStep3Type === 'temp_ban'
              ? Math.max(1, Number(newReasonStep3Mins) || 1440)
              : null,
          label: `3rd Offense: ${TYPE_LABELS[newReasonStep3Type]}`,
        },
      ];
      const res = await mapleApiRequest<{reason: PunishmentReasonDto}>(
        '/api/v1/staff/punishments/reasons',
        {
          method: 'POST',
          body: JSON.stringify({
            platform: newReasonPlatform,
            label: newReasonLabel.trim(),
            description: newReasonDesc.trim() || `${newReasonLabel.trim()} violation policy`,
            escalationSteps: steps,
            isActive: true,
          }),
        },
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not create reason.'});
        return;
      }
      setNewReasonLabel('');
      setNewReasonDesc('');
      onFeedback({ok: true, text: `Added escalation reason "${res.data.reason.label}".`});
      await loadPunishments();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteReason = async (reasonId: string) => {
    setBusy(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{ok: boolean}>(
        `/api/v1/staff/punishments/reasons/${encodeURIComponent(reasonId)}`,
        {method: 'DELETE', body: JSON.stringify({})},
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not delete reason.'});
        return;
      }
      onFeedback({ok: true, text: 'Punishment reason deleted.'});
      await loadPunishments();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] max-w-xs flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void loadPunishments();
              }}
              placeholder="Search code (ABC1234), handle, UUID..."
              aria-label="Search punishments"
              className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#160701] dark:text-white"
            />
          </div>

          <select
            value={platformFilter}
            onChange={(e) => setPlatformFilter(e.target.value)}
            aria-label="Filter by platform"
            className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/15 dark:bg-[#160701] dark:text-white"
          >
            <option value="all">All Platforms</option>
            <option value="client">Maple Client</option>
            <option value="discord">Discord</option>
            <option value="website">Website</option>
            <option value="support">Support Portal</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
            className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/15 dark:bg-[#160701] dark:text-white"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="revoked">Revoked</option>
            <option value="appealed">Appealed</option>
            <option value="expired">Expired</option>
          </select>

          <button
            type="button"
            onClick={() => void loadPunishments()}
            className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#2E1001] dark:text-white"
          >
            Filter
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {actorRole === 'admin' && (
            <button
              type="button"
              onClick={() => setShowReasonsManager((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#2E1001] dark:text-[#F4D9CA]"
            >
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Escalation Reasons ({reasonsList.length})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowIssueForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-white dark:text-black"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{showIssueForm ? 'Close Form' : 'Issue Punishment'}</span>
          </button>
        </div>
      </div>

      {/* Admin Escalation Reasons Manager */}
      {actorRole === 'admin' && showReasonsManager && (
        <div className="space-y-4 rounded-xl border border-amber-500/30 bg-white/95 p-4 dark:border-amber-400/25 dark:bg-[#2E1001]/95">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-slate-950 dark:text-white">
              Admin Punishment Escalation Rules
            </h2>
            <button
              type="button"
              onClick={() => setShowReasonsManager(false)}
              className="text-xs text-slate-500 hover:text-slate-900 dark:text-[#C99B83]"
            >
              Hide
            </button>
          </div>

          <form
            onSubmit={(e) => void handleCreateReason(e)}
            className="grid grid-cols-1 gap-2.5 rounded-lg border border-slate-900/10 bg-slate-50 p-3 sm:grid-cols-6 dark:border-white/10 dark:bg-[#160701]"
          >
            <select
              value={newReasonPlatform}
              onChange={(e) => setNewReasonPlatform(e.target.value as PunishmentPlatform)}
              className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#240B03] dark:text-white"
            >
              <option value="client">Maple Client</option>
              <option value="discord">Discord</option>
              <option value="website">Website</option>
              <option value="support">Support Portal</option>
            </select>
            <input
              required
              value={newReasonLabel}
              onChange={(e) => setNewReasonLabel(e.target.value)}
              placeholder="Reason label (e.g. Unfair Advantage)"
              className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs sm:col-span-2 dark:border-white/15 dark:bg-[#240B03] dark:text-white"
            />
            <input
              value={newReasonDesc}
              onChange={(e) => setNewReasonDesc(e.target.value)}
              placeholder="Policy description..."
              className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs sm:col-span-3 dark:border-white/15 dark:bg-[#240B03] dark:text-white"
            />

            <div className="flex flex-wrap items-center gap-1.5 text-[11px] sm:col-span-5">
              <span className="font-semibold text-slate-600 dark:text-[#E8C5B3]">Ladder:</span>
              <select
                value={newReasonStep1Type}
                onChange={(e) => setNewReasonStep1Type(e.target.value as PunishmentType)}
                className="rounded border border-slate-900/12 bg-white px-2 py-1 text-xs dark:border-white/15 dark:bg-[#240B03] dark:text-white"
              >
                <option value="warning">#1 Warning</option>
                <option value="mute">#1 30m Mute</option>
                <option value="kick">#1 Kick</option>
                <option value="temp_ban">#1 Temp Ban</option>
              </select>
              <span>→</span>
              <select
                value={newReasonStep2Type}
                onChange={(e) => setNewReasonStep2Type(e.target.value as PunishmentType)}
                className="rounded border border-slate-900/12 bg-white px-2 py-1 text-xs dark:border-white/15 dark:bg-[#240B03] dark:text-white"
              >
                <option value="mute">#2 Mute</option>
                <option value="temp_ban">#2 Temp Ban</option>
                <option value="perm_ban">#2 Perm Ban</option>
              </select>
              {(newReasonStep2Type === 'mute' || newReasonStep2Type === 'temp_ban') && (
                <input
                  type="number"
                  min={1}
                  value={newReasonStep2Mins}
                  onChange={(e) => setNewReasonStep2Mins(e.target.value)}
                  className="w-16 rounded border border-slate-900/12 bg-white px-2 py-1 text-xs dark:border-white/15 dark:bg-[#240B03] dark:text-white"
                  title="Duration in minutes"
                />
              )}
              <span>m →</span>
              <select
                value={newReasonStep3Type}
                onChange={(e) => setNewReasonStep3Type(e.target.value as PunishmentType)}
                className="rounded border border-slate-900/12 bg-white px-2 py-1 text-xs dark:border-white/15 dark:bg-[#240B03] dark:text-white"
              >
                <option value="temp_ban">#3 Temp Ban</option>
                <option value="perm_ban">#3 Perm Ban</option>
              </select>
              {newReasonStep3Type === 'temp_ban' && (
                <input
                  type="number"
                  min={1}
                  value={newReasonStep3Mins}
                  onChange={(e) => setNewReasonStep3Mins(e.target.value)}
                  className="w-20 rounded border border-slate-900/12 bg-white px-2 py-1 text-xs dark:border-white/15 dark:bg-[#240B03] dark:text-white"
                  title="Duration in minutes"
                />
              )}
            </div>

            <button
              type="submit"
              disabled={busy || !newReasonLabel.trim()}
              className="rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
            >
              Add Reason
            </button>
          </form>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {reasonsList.map((reason) => (
              <div
                key={reason.id}
                className="flex items-start justify-between gap-2 rounded-lg border border-slate-900/10 bg-slate-50/70 p-2.5 text-xs dark:border-white/10 dark:bg-[#160701]"
              >
                <div>
                  <p className="font-bold text-slate-950 dark:text-white">
                    {reason.label}{' '}
                    <span className="font-mono text-[10px] font-normal uppercase text-[#E25303] dark:text-[#FFB58A]">
                      [{reason.platform}]
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-600 dark:text-[#C99B83]">
                    {reason.escalationSteps.map((s) => `#${s.offenseNumber} ${s.label}`).join(' → ')}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Delete reason ${reason.label}`}
                  onClick={() => void handleDeleteReason(reason.id)}
                  className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-300"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Issue Punishment Form */}
      {showIssueForm && (
        <form
          onSubmit={(e) => void handleIssuePunishment(e)}
          className="space-y-4 rounded-xl border border-[#E25303]/30 bg-white p-5 dark:border-white/15 dark:bg-[#2E1001]"
        >
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-sm font-extrabold text-slate-950 dark:text-white">
              <Gavel className="h-4 w-4 text-[#E25303] dark:text-[#FFB58A]" aria-hidden="true" />
              <span>Issue Cross-Platform Punishment</span>
            </h2>
            <button
              type="button"
              onClick={() => setShowIssueForm(false)}
              aria-label="Close issue punishment form"
              className="rounded p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                Platform
              </label>
              <select
                value={issuePlatform}
                onChange={(e) => {
                  setIssuePlatform(e.target.value as PunishmentPlatform);
                  setIssueReasonId('');
                }}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
              >
                <option value="client">Maple Client</option>
                <option value="discord">Discord</option>
                <option value="website">Website</option>
                <option value="support">Support Portal</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                Target Player (@handle, MC IGN / UUID, Discord ID, or Email)
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  required={!selectedCandidate}
                  value={targetQuery}
                  onChange={(e) => {
                    setTargetQuery(e.target.value);
                    setSelectedCandidate(null);
                    void handleResolveTargets(e.target.value, issuePlatform);
                  }}
                  placeholder="Search or enter handle, Discord ID, Minecraft IGN/UUID..."
                  className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                />
              </div>
              {targetCandidates.length > 0 && !selectedCandidate && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {targetCandidates.map((cand, idx) => (
                    <button
                      key={`${cand.userId ?? cand.minecraftUuid ?? cand.discordId ?? idx}`}
                      type="button"
                      onClick={() => {
                        setSelectedCandidate(cand);
                        setTargetQuery(
                          cand.handle
                            ? `@${cand.handle}`
                            : cand.minecraftUsername || cand.discordUsername || cand.email || '',
                        );
                      }}
                      className="rounded-lg border border-[#E25303]/30 bg-[#FFF3EC] px-2.5 py-1 text-[11px] font-medium text-slate-900 hover:bg-[#FFE6D8] dark:border-white/15 dark:bg-[#160701] dark:text-[#F4D9CA]"
                    >
                      <strong>{cand.handle ? `@${cand.handle}` : cand.minecraftUsername ?? cand.discordUsername}</strong>
                      {cand.minecraftUsername ? ` · MC: ${cand.minecraftUsername}` : ''}
                      {cand.discordUsername ? ` · DC: ${cand.discordUsername}` : ''} ·{' '}
                      {cand.priorPunishmentsCount} prior
                    </button>
                  ))}
                </div>
              )}
              {selectedCandidate && (
                <p className="mt-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  Linked target matched ({selectedCandidate.priorPunishmentsCount} prior punishments) ·{' '}
                  <button
                    type="button"
                    onClick={() => setSelectedCandidate(null)}
                    className="underline"
                  >
                    Clear match
                  </button>
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                Policy Reason Preset
              </label>
              <select
                value={issueReasonId}
                onChange={(e) => setIssueReasonId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
              >
                <option value="">Custom / Manual Reason</option>
                {platformReasons.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                Punishment Action
              </label>
              <select
                value={issueType}
                onChange={(e) => setIssueType(e.target.value as PunishmentType)}
                disabled={Boolean(issueReasonId) && useEscalation}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 disabled:opacity-65 dark:border-white/15 dark:bg-[#160701] dark:text-white"
              >
                <option value="warning">Warning</option>
                <option value="mute">Mute</option>
                <option value="kick">Kick</option>
                <option value="temp_ban">Temporary Ban</option>
                <option value="perm_ban">Permanent Ban</option>
              </select>
            </div>

            {(issueType === 'mute' || issueType === 'temp_ban') && (
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                  Duration (Minutes)
                </label>
                <input
                  type="number"
                  min={1}
                  value={issueDurationMinutes}
                  onChange={(e) => setIssueDurationMinutes(e.target.value)}
                  disabled={Boolean(issueReasonId) && useEscalation}
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 disabled:opacity-65 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                />
              </div>
            )}
          </div>

          {escalationPreview && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-50/75 px-3 py-2 text-xs text-amber-900 dark:border-amber-400/25 dark:bg-amber-950/35 dark:text-amber-200">
              <span>
                Escalation preview: Offense #{escalationPreview.nextOffenseNumber} (
                {escalationPreview.priorOffensesCount} prior) →{' '}
                <strong>{escalationPreview.recommendedLabel}</strong>
              </span>
              <label className="inline-flex items-center gap-1.5 font-semibold">
                <input
                  type="checkbox"
                  checked={useEscalation}
                  onChange={(e) => setUseEscalation(e.target.checked)}
                />
                <span>Use auto-escalation</span>
              </label>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
              Detailed Reason / Context
            </label>
            <textarea
              rows={2}
              value={issueReasonText}
              onChange={(e) => setIssueReasonText(e.target.value)}
              placeholder="Explain why this punishment was issued..."
              className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
            />
          </div>

          {/* Evidence Builder (all 5 evidence types) */}
          <div className="space-y-2 rounded-lg border border-slate-900/10 bg-slate-50/80 p-3 dark:border-white/10 dark:bg-[#160701]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-[#E8C5B3]">
                Attach Evidence ({draftEvidences.length})
              </span>
              <div className="flex flex-wrap gap-1.5">
                {(['link', 'text', 'image', 'video', 'file'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => addDraftEvidenceRow(t)}
                    className="rounded border border-slate-900/15 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#E25303] dark:border-white/15 dark:bg-[#2E1001] dark:text-[#F4D9CA]"
                  >
                    + {t}
                  </button>
                ))}
              </div>
            </div>

            {draftEvidences.map((ev) => (
              <div
                key={ev.id}
                className="grid grid-cols-1 gap-2 rounded border border-slate-900/10 bg-white p-2.5 sm:grid-cols-4 dark:border-white/10 dark:bg-[#240B03]"
              >
                <div className="flex items-center justify-between sm:col-span-4">
                  <span className="font-mono text-[11px] font-bold uppercase text-[#E25303] dark:text-[#FFB58A]">
                    {ev.evidenceType} evidence
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftEvidences((prev) => prev.filter((item) => item.id !== ev.id))
                    }
                    className="text-slate-400 hover:text-red-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <input
                  value={ev.title}
                  onChange={(e) => updateDraftEvidence(ev.id, {title: e.target.value})}
                  placeholder="Title (optional)"
                  className="rounded border border-slate-900/12 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#160701] dark:text-white"
                />
                {(ev.evidenceType === 'link' || ev.evidenceType === 'video') && (
                  <input
                    value={ev.url}
                    onChange={(e) => updateDraftEvidence(ev.id, {url: e.target.value})}
                    placeholder="https://..."
                    className="rounded border border-slate-900/12 bg-slate-50 px-2.5 py-1.5 text-xs sm:col-span-2 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                  />
                )}
                {(ev.evidenceType === 'text' || ev.evidenceType === 'note') && (
                  <input
                    value={ev.note}
                    onChange={(e) => updateDraftEvidence(ev.id, {note: e.target.value})}
                    placeholder="Evidence log or staff observation..."
                    className="rounded border border-slate-900/12 bg-slate-50 px-2.5 py-1.5 text-xs sm:col-span-3 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                  />
                )}
                {(ev.evidenceType === 'image' ||
                  ev.evidenceType === 'video' ||
                  ev.evidenceType === 'file') && (
                  <input
                    type="file"
                    accept={
                      ev.evidenceType === 'image'
                        ? 'image/png,image/jpeg,image/webp,image/gif'
                        : ev.evidenceType === 'video'
                          ? 'video/mp4,video/webm,video/quicktime'
                          : '.txt,.log,.json,.zip,.pdf,.csv'
                    }
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      void readFileAsBase64(f).then((b64) =>
                        updateDraftEvidence(ev.id, {
                          originalName: f.name,
                          mimeType: f.type,
                          contentBase64: b64,
                          title: ev.title || f.name,
                        }),
                      );
                    }}
                    className="text-[11px] text-slate-600 sm:col-span-2 dark:text-[#E8C5B3]"
                  />
                )}
              </div>
            ))}
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
            >
              {busy ? 'Issuing…' : 'Confirm Issue Punishment'}
            </button>
          </div>
        </form>
      )}

      {/* Punishments Table + Selected Detail */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div
          className={`${selectedPunishment ? 'xl:col-span-7' : 'xl:col-span-12'} overflow-x-auto rounded-xl border border-slate-900/10 bg-white/95 dark:border-white/12 dark:bg-[#2E1001]/90`}
        >
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-900/10 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:text-[#C99B83]">
              <tr>
                <th className="px-3.5 py-2.5">Code</th>
                <th className="px-3.5 py-2.5">Target</th>
                <th className="px-3.5 py-2.5">Action / Platform</th>
                <th className="px-3.5 py-2.5">Reason</th>
                <th className="px-3.5 py-2.5">Status</th>
                <th className="px-3.5 py-2.5">Issued</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900/10 dark:divide-white/10">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500 dark:text-[#C99B83]">
                    Loading punishments…
                  </td>
                </tr>
              ) : punishments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500 dark:text-[#C99B83]">
                    No punishments match the current filters.
                  </td>
                </tr>
              ) : (
                punishments.map((p) => {
                  const isSelected = selectedPunishment?.id === p.id;
                  return (
                    <tr
                      key={p.id}
                      onClick={() => void openDetail(p.id)}
                      className={`cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-[#381402]/60 ${
                        isSelected ? 'bg-[#FFF3EC] dark:bg-[#3E1603]' : ''
                      }`}
                    >
                      <td className="px-3.5 py-2.5 font-mono font-bold text-[#E25303] dark:text-[#FFB58A]">
                        {p.punishmentCode}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <p className="font-semibold text-slate-950 dark:text-white">
                          {p.targetHandle
                            ? `@${p.targetHandle}`
                            : p.targetMinecraftUsername || p.targetDiscordUsername || 'Unknown'}
                        </p>
                        <p className="font-mono text-[10px] text-slate-500 dark:text-[#C99B83]">
                          {p.targetMinecraftUsername
                            ? `MC: ${p.targetMinecraftUsername}`
                            : p.targetDiscordId
                              ? `DC: ${p.targetDiscordId}`
                              : p.targetEmail ?? ''}
                        </p>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {TYPE_LABELS[p.punishmentType] ?? p.punishmentType}
                        </span>
                        <p className="text-[10px] text-slate-500 dark:text-[#C99B83]">
                          {PLATFORM_LABELS[p.platform]} · #{p.offenseNumber} offense
                        </p>
                      </td>
                      <td className="max-w-[200px] truncate px-3.5 py-2.5 text-slate-700 dark:text-[#E8C5B3]">
                        {p.reasonText}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span
                          className={`inline-block rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${STATUS_BADGE_STYLES[p.status]}`}
                        >
                          {p.status}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-[11px] text-slate-500 dark:text-[#C99B83]">
                        @{p.issuedByHandle}
                        <div>{new Date(p.createdAtIso).toLocaleDateString()}</div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Punishment Detail Inspector */}
        {selectedPunishment && (
          <div className="space-y-4 rounded-xl border border-slate-900/10 bg-white/95 p-4 xl:col-span-5 dark:border-white/12 dark:bg-[#2E1001]/95">
            <div className="flex items-start justify-between gap-2 border-b border-slate-900/10 pb-3 dark:border-white/10">
              <div>
                <p className="font-mono text-xs font-bold text-[#E25303] dark:text-[#FFB58A]">
                  {selectedPunishment.punishmentCode} ·{' '}
                  {PLATFORM_LABELS[selectedPunishment.platform]}
                </p>
                <h3 className="font-display text-base font-extrabold text-slate-950 dark:text-white">
                  {TYPE_LABELS[selectedPunishment.punishmentType]} —{' '}
                  {selectedPunishment.targetHandle
                    ? `@${selectedPunishment.targetHandle}`
                    : selectedPunishment.targetMinecraftUsername ||
                      selectedPunishment.targetDiscordUsername ||
                      'Target'}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close punishment detail"
                onClick={() => setSelectedPunishment(null)}
                className="rounded p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-1.5 text-xs text-slate-700 dark:text-[#F4D9CA]">
              <p>
                <strong>Reason:</strong> {selectedPunishment.reasonText}
              </p>
              <p>
                <strong>Issued By:</strong> @{selectedPunishment.issuedByHandle} on{' '}
                {new Date(selectedPunishment.createdAtIso).toLocaleString()}
              </p>
              {selectedPunishment.expiresAtIso && (
                <p>
                  <strong>Expires:</strong>{' '}
                  {new Date(selectedPunishment.expiresAtIso).toLocaleString()} (
                  {selectedPunishment.durationMinutes}m)
                </p>
              )}
              {selectedPunishment.revokedAtIso && (
                <p className="text-emerald-700 dark:text-emerald-300">
                  <strong>Updated ({selectedPunishment.status}):</strong>{' '}
                  {selectedPunishment.revokedReason ?? 'No note'} by @
                  {selectedPunishment.revokedByHandle}
                </p>
              )}
              {linkedPunishments.length > 0 && (
                <p className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-[#C99B83]">
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {linkedPunishments.length} linked cross-platform punishment(s) in group{' '}
                    {selectedPunishment.linkGroupId}
                  </span>
                </p>
              )}
            </div>

            {/* Status Update / Revoke */}
            <div className="space-y-2 rounded-lg border border-slate-900/10 bg-slate-50 p-3 dark:border-white/10 dark:bg-[#160701]">
              <input
                value={revokeReasonInput}
                onChange={(e) => setRevokeReasonInput(e.target.value)}
                placeholder="Revocation or appeal note (optional)..."
                className="w-full rounded border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#240B03] dark:text-white"
              />
              <div className="flex flex-wrap gap-1.5">
                {(['revoked', 'appealed', 'expired', 'active'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    disabled={busy || selectedPunishment.status === st}
                    onClick={() => void handleStatusChange(selectedPunishment.id, st)}
                    className="rounded-lg border border-slate-900/15 bg-white px-2.5 py-1 text-[11px] font-semibold capitalize text-slate-700 hover:border-[#E25303] disabled:opacity-45 dark:border-white/15 dark:bg-[#2E1001] dark:text-white"
                  >
                    Mark {st}
                  </button>
                ))}
              </div>
            </div>

            {/* Attached Evidence List */}
            <div className="space-y-2">
              <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-[#C99B83]">
                <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Evidence ({selectedPunishment.evidences.length})</span>
              </h4>
              {selectedPunishment.evidences.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-[#C99B83]">
                  No evidence attached yet.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {selectedPunishment.evidences.map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-lg border border-slate-900/10 bg-slate-50 p-2.5 text-xs dark:border-white/10 dark:bg-[#160701]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          [{ev.evidenceType.toUpperCase()}] {ev.title}
                        </span>
                        <span className="text-[10px] text-slate-500 dark:text-[#C99B83]">
                          @{ev.addedByHandle}
                        </span>
                      </div>
                      {ev.note && (
                        <p className="mt-1 whitespace-pre-wrap text-[11px] text-slate-600 dark:text-[#E8C5B3]">
                          {ev.note}
                        </p>
                      )}
                      {ev.url && (
                        <a
                          href={ev.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#E25303] hover:underline dark:text-[#FFB58A]"
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span className="break-all">{ev.url}</span>
                        </a>
                      )}
                      {ev.downloadUrl && (
                        <a
                          href={ev.downloadUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#E25303] hover:underline dark:text-[#FFB58A]"
                        >
                          <FilePlus2 className="h-3 w-3" />
                          <span>Open {ev.originalName ?? 'Attachment'}</span>
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Attach More Evidence */}
              <form
                onSubmit={(e) => void handleAttachEvidence(e)}
                className="space-y-2 rounded-lg border border-slate-900/10 bg-slate-50/70 p-2.5 dark:border-white/10 dark:bg-[#160701]"
              >
                <div className="flex flex-wrap gap-2">
                  <select
                    value={extraEvType}
                    onChange={(e) => setExtraEvType(e.target.value as PunishmentEvidenceType)}
                    className="rounded border border-slate-900/12 bg-white px-2 py-1 text-xs dark:border-white/15 dark:bg-[#240B03] dark:text-white"
                  >
                    <option value="link">Link</option>
                    <option value="text">Text / Note</option>
                    <option value="image">Image</option>
                    <option value="video">Video</option>
                    <option value="file">Log / File</option>
                  </select>
                  <input
                    value={extraEvTitle}
                    onChange={(e) => setExtraEvTitle(e.target.value)}
                    placeholder="Title"
                    className="flex-1 rounded border border-slate-900/12 bg-white px-2 py-1 text-xs dark:border-white/15 dark:bg-[#240B03] dark:text-white"
                  />
                </div>
                {(extraEvType === 'link' || extraEvType === 'video') && (
                  <input
                    value={extraEvUrl}
                    onChange={(e) => setExtraEvUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full rounded border border-slate-900/12 bg-white px-2 py-1 text-xs dark:border-white/15 dark:bg-[#240B03] dark:text-white"
                  />
                )}
                {(extraEvType === 'text' || extraEvType === 'note') && (
                  <textarea
                    rows={2}
                    value={extraEvNote}
                    onChange={(e) => setExtraEvNote(e.target.value)}
                    placeholder="Paste log or observation note..."
                    className="w-full rounded border border-slate-900/12 bg-white px-2 py-1 text-xs dark:border-white/15 dark:bg-[#240B03] dark:text-white"
                  />
                )}
                {(extraEvType === 'image' ||
                  extraEvType === 'video' ||
                  extraEvType === 'file') && (
                  <input
                    type="file"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      void readFileAsBase64(f).then((b64) => {
                        setExtraEvFileName(f.name);
                        setExtraEvMime(f.type);
                        setExtraEvBase64(b64);
                        if (!extraEvTitle) setExtraEvTitle(f.name);
                      });
                    }}
                    className="text-[11px] text-slate-600 dark:text-[#E8C5B3]"
                  />
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#E25303] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
                >
                  <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                  <span>Attach Evidence</span>
                </button>
              </form>
            </div>
          </div>
        )}
      </div>

      {punishments.some((p) => p.status === 'active') && (
        <p className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-[#C99B83]">
          <AlertTriangle className="h-3.5 w-3.5 text-[#E25303] dark:text-[#FFB58A]" aria-hidden="true" />
          <span>
            Active Website bans automatically suspend login access, while active Discord and Client
            punishments sync over the Bot and Launcher APIs.
          </span>
        </p>
      )}
    </div>
  );
}
