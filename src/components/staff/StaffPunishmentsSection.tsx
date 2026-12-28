import {FormEvent, useCallback, useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  Ban,
  Bell,
  ExternalLink,
  FilePlus2,
  Gavel,
  Link2,
  Paperclip,
  Pencil,
  Plus,
  Search,
  Settings2,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {mapleApiRequest} from '../../context/PlatformContext';
import {
  PLATFORM_ALLOWED_PUNISHMENT_TYPES,
  PUNISHMENT_TYPE_LABELS,
  type EscalationPreviewResult,
  type MapleUserRole,
  type PunishmentEscalationStep,
  type PunishmentEvidenceType,
  type PunishmentPlatform,
  type PunishmentReasonDto,
  type PunishmentRecordDto,
  type PunishmentStatus,
  type PunishmentTargetCandidate,
  type PunishmentType,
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

interface EditableTier {
  id: string;
  punishmentType: PunishmentType;
  durationMinutes: string;
  label: string;
}

const PLATFORM_LABELS: Record<PunishmentPlatform, string> = {
  client: 'Maple Client',
  discord: 'Discord',
  website: 'Website',
  support: 'Support Center',
};

const TYPE_LABELS: Record<PunishmentType, string> = PUNISHMENT_TYPE_LABELS;

const TIMED_REQUIRED_TYPES = new Set<PunishmentType>(['temp_ban', 'temp_block', 'blacklist']);
const TIMED_OPTIONAL_TYPES = new Set<PunishmentType>(['mute', 'chat_block']);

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

const NOTIFY_STATUS_LABELS: Record<string, string> = {
  sent: 'Sent',
  skipped_pref: 'Disabled by user',
  skipped_unlinked: 'Not linked',
  skipped_unconfigured: 'Not configured',
  failed: 'Failed',
};

function formatDuration(minutes: number | null | undefined, type?: PunishmentType): string {
  if (type === 'warning' || type === 'kick') return 'Immediate';
  if (minutes === null || minutes === undefined || minutes <= 0) return 'Permanent';
  if (minutes < 60) return `${minutes} min`;
  if (minutes % (60 * 24) === 0) {
    const days = minutes / (60 * 24);
    return `${days} day${days === 1 ? '' : 's'}`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${hours} hour${hours === 1 ? '' : 's'}`;
  }
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${m}m`;
}

function defaultTierForPlatform(platform: PunishmentPlatform, index: number): EditableTier {
  const allowed = PLATFORM_ALLOWED_PUNISHMENT_TYPES[platform];
  const fallbackType = allowed[Math.min(index, allowed.length - 1)] ?? allowed[0];
  const needsDuration = TIMED_REQUIRED_TYPES.has(fallbackType) || TIMED_OPTIONAL_TYPES.has(fallbackType);
  const presetDurations = ['1440', '10080', '43200', '129600'];
  return {
    id: `tier_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    punishmentType: fallbackType,
    durationMinutes: needsDuration ? presetDurations[Math.min(index, presetDurations.length - 1)] : '',
    label: '',
  };
}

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

function platformEffectSummary(platform: PunishmentPlatform, actionType: PunishmentType): string {
  if (platform === 'website') {
    return 'Blocks the player’s IP address and access to the main Maple Website & Store. Support Center access remains available.';
  }
  if (platform === 'support') {
    return 'Temporarily blacklists the player and their IP address from submitting new Support Center requests. Permanent blacklists are not permitted.';
  }
  if (platform === 'client') {
    if (actionType === 'chat_block') {
      return 'Blocks the player from sending messages inside Maple Client chat while leaving account login available.';
    }
    return 'Blocks the player’s Maple Client account access.';
  }
  return 'Applies the configured Discord moderation action to the linked member.';
}

export function StaffPunishmentsSection({
  actorRole,
  onFeedback,
  onOverviewRefresh,
}: StaffPunishmentsSectionProps) {
  const isAdmin = actorRole === 'admin';
  const [punishments, setPunishments] = useState<PunishmentRecordDto[]>([]);
  const [supportBlacklist, setSupportBlacklist] = useState<PunishmentRecordDto[]>([]);
  const [reasonsList, setReasonsList] = useState<PunishmentReasonDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // View toggle: all punishments vs support blacklist
  const [showBlacklistView, setShowBlacklistView] = useState(false);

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

  // Issue punishment form state
  const [showIssueForm, setShowIssueForm] = useState(false);
  const [issuePlatform, setIssuePlatform] = useState<PunishmentPlatform>('discord');
  const [targetQuery, setTargetQuery] = useState('');
  const [targetIpInput, setTargetIpInput] = useState('');
  const [targetCandidates, setTargetCandidates] = useState<PunishmentTargetCandidate[]>([]);
  const [selectedCandidate, setSelectedCandidate] = useState<PunishmentTargetCandidate | null>(null);
  const [issueReasonId, setIssueReasonId] = useState<string>('');
  const [useEscalation, setUseEscalation] = useState(true);
  const [escalationPreview, setEscalationPreview] = useState<EscalationPreviewResult | null>(null);
  const [issueType, setIssueType] = useState<PunishmentType>('warning');
  const [issueDurationMinutes, setIssueDurationMinutes] = useState('60');
  const [issueReasonText, setIssueReasonText] = useState('');
  const [draftEvidences, setDraftEvidences] = useState<DraftEvidenceItem[]>([]);

  // Confirmation modal state
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  // Admin Reason Manager state (create & edit dynamic offense tiers)
  const [showReasonsManager, setShowReasonsManager] = useState(false);
  const [editingReasonId, setEditingReasonId] = useState<string | null>(null);
  const [newReasonPlatform, setNewReasonPlatform] = useState<PunishmentPlatform>('discord');
  const [newReasonLabel, setNewReasonLabel] = useState('');
  const [newReasonDesc, setNewReasonDesc] = useState('');
  const [reasonTiers, setReasonTiers] = useState<EditableTier[]>([
    defaultTierForPlatform('discord', 0),
    defaultTierForPlatform('discord', 1),
    defaultTierForPlatform('discord', 2),
  ]);

  const loadPunishments = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (platformFilter !== 'all') params.set('platform', platformFilter);
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (searchQuery.trim()) params.set('search', searchQuery.trim());
      const [listRes, reasonsRes, blacklistRes] = await Promise.all([
        mapleApiRequest<{
          punishments: PunishmentRecordDto[];
          reasonsList?: PunishmentReasonDto[];
        }>(`/api/v1/staff/punishments?${params.toString()}`),
        mapleApiRequest<{reasons: PunishmentReasonDto[]}>(
          '/api/v1/staff/punishments/reasons?includeInactive=1',
        ),
        mapleApiRequest<{blacklist: PunishmentRecordDto[]}>(
          '/api/v1/staff/punishments/support-blacklist',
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
      if (blacklistRes.ok) {
        setSupportBlacklist(blacklistRes.data.blacklist ?? []);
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

  // Ensure admin manual override type stays valid when switching platform
  useEffect(() => {
    const allowed = PLATFORM_ALLOWED_PUNISHMENT_TYPES[issuePlatform];
    if (!allowed.includes(issueType)) {
      setIssueType(allowed[0]);
      if (TIMED_REQUIRED_TYPES.has(allowed[0]) && (!issueDurationMinutes || Number(issueDurationMinutes) <= 0)) {
        setIssueDurationMinutes('1440');
      }
    }
  }, [issuePlatform, issueType, issueDurationMinutes]);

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
        if (!isAdmin || useEscalation) {
          setIssueType(res.data.preview.recommendedPunishmentType);
          setIssueDurationMinutes(
            res.data.preview.recommendedDurationMinutes
              ? String(res.data.preview.recommendedDurationMinutes)
              : '',
          );
        }
      }
    });
  }, [issueReasonId, selectedCandidate, targetQuery, useEscalation, isAdmin]);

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

  const resolvedPreviewAction = useMemo(() => {
    const selectedReason = platformReasons.find((r) => r.id === issueReasonId) ?? null;
    if ((!isAdmin || useEscalation) && escalationPreview) {
      return {
        reasonLabel: selectedReason?.label ?? escalationPreview.reasonLabel,
        offenseNumber: escalationPreview.nextOffenseNumber,
        priorOffensesCount: escalationPreview.priorOffensesCount,
        punishmentType: escalationPreview.recommendedPunishmentType,
        durationMinutes: escalationPreview.recommendedDurationMinutes,
        label: escalationPreview.recommendedLabel,
      };
    }
    const mins =
      TIMED_REQUIRED_TYPES.has(issueType) || TIMED_OPTIONAL_TYPES.has(issueType)
        ? issueDurationMinutes.trim()
          ? Number(issueDurationMinutes)
          : null
        : null;
    return {
      reasonLabel: selectedReason?.label ?? 'Custom Reason',
      offenseNumber: escalationPreview?.nextOffenseNumber ?? 1,
      priorOffensesCount: escalationPreview?.priorOffensesCount ?? 0,
      punishmentType: issueType,
      durationMinutes: mins && Number.isFinite(mins) && mins > 0 ? mins : null,
      label: TYPE_LABELS[issueType],
    };
  }, [platformReasons, issueReasonId, isAdmin, useEscalation, escalationPreview, issueType, issueDurationMinutes]);

  const handleOpenConfirmModal = (event: FormEvent) => {
    event.preventDefault();
    onFeedback(null);
    if (!targetQuery.trim() && !selectedCandidate && !targetIpInput.trim()) {
      onFeedback({
        ok: false,
        text: 'Enter or select a target player (or IP address for Website/Support blocks).',
      });
      return;
    }
    if (!isAdmin && !issueReasonId) {
      onFeedback({
        ok: false,
        text: 'Select a punishment reason. The punishment action is applied automatically.',
      });
      return;
    }
    if (isAdmin && !useEscalation && !issueReasonId && issueReasonText.trim().length < 3) {
      onFeedback({
        ok: false,
        text: 'Provide a reason preset or enter detailed reason context (3+ characters).',
      });
      return;
    }
    if (
      resolvedPreviewAction.punishmentType === 'blacklist' &&
      (!resolvedPreviewAction.durationMinutes || resolvedPreviewAction.durationMinutes <= 0)
    ) {
      onFeedback({
        ok: false,
        text: 'Support blacklists must be temporary. Specify a valid duration.',
      });
      return;
    }
    setShowConfirmModal(true);
  };

  const handleConfirmIssuePunishment = async () => {
    setBusy(true);
    onFeedback(null);
    try {
      const needsDuration =
        TIMED_REQUIRED_TYPES.has(issueType) || TIMED_OPTIONAL_TYPES.has(issueType);
      const parsedDuration =
        needsDuration && issueDurationMinutes.trim() ? Number(issueDurationMinutes) : null;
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
          targetIp: targetIpInput.trim() || null,
          reasonId: issueReasonId || null,
          useEscalation: isAdmin ? Boolean(issueReasonId) && useEscalation : true,
          ...(isAdmin
            ? {
                punishmentType: issueType,
                durationMinutes:
                  needsDuration && parsedDuration && Number.isFinite(parsedDuration) && parsedDuration > 0
                    ? parsedDuration
                    : null,
              }
            : {}),
          reasonText: issueReasonText.trim(),
          evidences: evidencesPayload,
        }),
      });

      if (!res.ok || !res.data.punishment) {
        setShowConfirmModal(false);
        onFeedback({ok: false, text: res.data.error ?? 'Could not issue punishment.'});
        return;
      }

      onFeedback({
        ok: true,
        text: `Issued ${res.data.punishment.punishmentCode} (${TYPE_LABELS[res.data.punishment.punishmentType]} on ${PLATFORM_LABELS[res.data.punishment.platform]}).`,
      });
      setShowConfirmModal(false);
      setShowIssueForm(false);
      setTargetQuery('');
      setTargetIpInput('');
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
      if (selectedPunishment?.id === punishmentId) {
        await openDetail(punishmentId);
      }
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

  const resetReasonEditor = (platform: PunishmentPlatform = newReasonPlatform) => {
    setEditingReasonId(null);
    setNewReasonPlatform(platform);
    setNewReasonLabel('');
    setNewReasonDesc('');
    setReasonTiers([
      defaultTierForPlatform(platform, 0),
      defaultTierForPlatform(platform, 1),
      defaultTierForPlatform(platform, 2),
    ]);
  };

  const startEditingReason = (reason: PunishmentReasonDto) => {
    setEditingReasonId(reason.id);
    setNewReasonPlatform(reason.platform);
    setNewReasonLabel(reason.label);
    setNewReasonDesc(reason.description);
    setReasonTiers(
      reason.escalationSteps.map((s, idx) => ({
        id: `edit_${reason.id}_${idx}`,
        punishmentType: s.punishmentType,
        durationMinutes: s.durationMinutes ? String(s.durationMinutes) : '',
        label: s.label,
      })),
    );
  };

  const handleSaveReason = async (event: FormEvent) => {
    event.preventDefault();
    if (!newReasonLabel.trim() || reasonTiers.length === 0) return;

    const steps: PunishmentEscalationStep[] = [];
    for (let i = 0; i < reasonTiers.length; i += 1) {
      const t = reasonTiers[i];
      const isRequired = TIMED_REQUIRED_TYPES.has(t.punishmentType);
      const isOptional = TIMED_OPTIONAL_TYPES.has(t.punishmentType);
      const parsed = t.durationMinutes.trim() ? Math.round(Number(t.durationMinutes)) : NaN;
      if (isRequired && (!Number.isFinite(parsed) || parsed < 1)) {
        onFeedback({
          ok: false,
          text:
            t.punishmentType === 'blacklist'
              ? `Offense #${i + 1}: Support blacklists must be temporary. Enter a duration in minutes.`
              : `Offense #${i + 1}: ${TYPE_LABELS[t.punishmentType]} requires a positive duration in minutes.`,
        });
        return;
      }
      const durationMinutes =
        (isRequired || isOptional) && Number.isFinite(parsed) && parsed >= 1 ? parsed : null;
      steps.push({
        offenseNumber: i + 1,
        punishmentType: t.punishmentType,
        durationMinutes,
        label:
          t.label.trim() ||
          `${TYPE_LABELS[t.punishmentType]}${durationMinutes ? ` (${formatDuration(durationMinutes)})` : ''}`,
      });
    }

    setBusy(true);
    onFeedback(null);
    try {
      const endpoint = editingReasonId
        ? `/api/v1/staff/punishments/reasons/${encodeURIComponent(editingReasonId)}`
        : '/api/v1/staff/punishments/reasons';
      const res = await mapleApiRequest<{reason: PunishmentReasonDto}>(endpoint, {
        method: editingReasonId ? 'PUT' : 'POST',
        body: JSON.stringify({
          platform: newReasonPlatform,
          label: newReasonLabel.trim(),
          description: newReasonDesc.trim() || `${newReasonLabel.trim()} violation policy`,
          escalationSteps: steps,
          isActive: true,
        }),
      });
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not save punishment reason.'});
        return;
      }
      onFeedback({
        ok: true,
        text: editingReasonId
          ? `Updated escalation rules for "${res.data.reason.label}".`
          : `Added escalation reason "${res.data.reason.label}".`,
      });
      resetReasonEditor(newReasonPlatform);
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
      if (editingReasonId === reasonId) resetReasonEditor();
      await loadPunishments();
    } finally {
      setBusy(false);
    }
  };

  const targetSummaryName =
    selectedCandidate?.handle
      ? `@${selectedCandidate.handle}`
      : selectedCandidate?.minecraftUsername ||
        selectedCandidate?.discordUsername ||
        targetQuery.trim() ||
        targetIpInput.trim() ||
        'Unknown Target';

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
            <option value="support">Support Center</option>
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
            className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#3D1603] dark:border-white/15 dark:bg-[#2E1001] dark:text-white"
          >
            Filter
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowBlacklistView((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              showBlacklistView
                ? 'border-[#E25303] bg-[#FFF3EC] text-[#E25303] dark:border-[#FFB58A] dark:bg-[#3E1603] dark:text-[#FFB58A]'
                : 'border-slate-900/12 bg-white text-slate-700 hover:bg-slate-50 dark:hover:bg-[#3D1603] dark:border-white/15 dark:bg-[#2E1001] dark:text-[#F4D9CA]'
            }`}
          >
            <Ban className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Support Blacklist ({supportBlacklist.length})</span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowReasonsManager((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#3D1603] dark:border-white/15 dark:bg-[#2E1001] dark:text-[#F4D9CA]"
            >
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Escalation Rules ({reasonsList.length})</span>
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

      {/* Dedicated Support Blacklist View */}
      {showBlacklistView && (
        <div className="space-y-3 rounded-xl border border-red-500/25 bg-white/95 p-4 dark:border-red-400/25 dark:bg-[#2E1001]/95">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                Active Support Blacklist (Temporary Only)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-[#C99B83]">
                Players and IP addresses listed below cannot submit new Maple Support requests until their timer expires.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowBlacklistView(false)}
              className="text-xs text-slate-500 hover:text-slate-900 dark:text-[#C99B83]"
            >
              Hide
            </button>
          </div>
          {supportBlacklist.length === 0 ? (
            <p className="rounded-lg border border-slate-900/10 bg-slate-50 px-3 py-4 text-center text-xs text-slate-500 dark:border-white/10 dark:bg-[#160701] dark:text-[#C99B83]">
              No players or IP addresses are currently blacklisted from Support.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-900/10 dark:border-white/10">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-900/10 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:bg-[#160701] dark:text-[#C99B83]">
                  <tr>
                    <th className="px-3 py-2">Code</th>
                    <th className="px-3 py-2">Player</th>
                    <th className="px-3 py-2">Blocked IP</th>
                    <th className="px-3 py-2">Reason</th>
                    <th className="px-3 py-2">Expires</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900/10 dark:divide-white/10">
                  {supportBlacklist.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-2 font-mono font-bold text-[#E25303] dark:text-[#FFB58A]">
                        {item.punishmentCode}
                      </td>
                      <td className="px-3 py-2 font-semibold text-slate-900 dark:text-white">
                        {item.targetHandle
                          ? `@${item.targetHandle}`
                          : item.targetMinecraftUsername || item.targetEmail || 'IP Only'}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-600 dark:text-[#E8C5B3]">
                        {item.targetIp ?? 'Account only'}
                      </td>
                      <td className="max-w-[200px] truncate px-3 py-2 text-slate-700 dark:text-[#E8C5B3]">
                        {item.reasonText}
                      </td>
                      <td className="px-3 py-2 text-[11px] text-slate-600 dark:text-[#C99B83]">
                        {item.expiresAtIso ? new Date(item.expiresAtIso).toLocaleString() : '—'}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleStatusChange(item.id, 'revoked')}
                          className="rounded border border-emerald-500/40 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:bg-emerald-950/50 dark:text-emerald-300"
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Admin Escalation Rules Manager */}
      {isAdmin && showReasonsManager && (
        <div className="space-y-4 rounded-xl border border-amber-500/30 bg-white/95 p-4 dark:border-amber-400/25 dark:bg-[#2E1001]/95">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                Admin Punishment Escalation Rules
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-[#C99B83]">
                Configure the exact punishment applied for each reason and offense number. Moderators only choose the reason.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowReasonsManager(false)}
              className="text-xs text-slate-500 hover:text-slate-900 dark:text-[#C99B83]"
            >
              Hide
            </button>
          </div>

          <form
            onSubmit={(e) => void handleSaveReason(e)}
            className="space-y-3 rounded-lg border border-slate-900/10 bg-slate-50 p-3 dark:border-white/10 dark:bg-[#160701]"
          >
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-6">
              <select
                value={newReasonPlatform}
                onChange={(e) => {
                  const nextPlatform = e.target.value as PunishmentPlatform;
                  setNewReasonPlatform(nextPlatform);
                  setReasonTiers((prev) =>
                    prev.map((tier, idx) =>
                      PLATFORM_ALLOWED_PUNISHMENT_TYPES[nextPlatform].includes(tier.punishmentType)
                        ? tier
                        : defaultTierForPlatform(nextPlatform, idx),
                    ),
                  );
                }}
                aria-label="Reason platform"
                className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#240B03] dark:text-white"
              >
                <option value="discord">Discord</option>
                <option value="client">Maple Client</option>
                <option value="website">Website</option>
                <option value="support">Support Center</option>
              </select>
              <input
                required
                value={newReasonLabel}
                onChange={(e) => setNewReasonLabel(e.target.value)}
                placeholder="Reason label (e.g. Swearing)"
                className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs sm:col-span-2 dark:border-white/15 dark:bg-[#240B03] dark:text-white"
              />
              <input
                value={newReasonDesc}
                onChange={(e) => setNewReasonDesc(e.target.value)}
                placeholder="Policy description..."
                className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs sm:col-span-3 dark:border-white/15 dark:bg-[#240B03] dark:text-white"
              />
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-[#E8C5B3]">
                  Offense Escalation Ladder ({PLATFORM_LABELS[newReasonPlatform]})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setReasonTiers((prev) => [
                      ...prev,
                      defaultTierForPlatform(newReasonPlatform, prev.length),
                    ])
                  }
                  className="rounded border border-slate-900/15 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#E25303] dark:border-white/15 dark:bg-[#2E1001] dark:text-[#F4D9CA]"
                >
                  + Add Offense Tier
                </button>
              </div>
              {newReasonPlatform === 'support' && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300">
                  Support blacklists are strictly temporary — permanent blacklists are disabled.
                </p>
              )}

              <div className="space-y-1.5">
                {reasonTiers.map((tier, idx) => {
                  const allowed = PLATFORM_ALLOWED_PUNISHMENT_TYPES[newReasonPlatform];
                  const showsDuration =
                    TIMED_REQUIRED_TYPES.has(tier.punishmentType) ||
                    TIMED_OPTIONAL_TYPES.has(tier.punishmentType);
                  const requiresDuration = TIMED_REQUIRED_TYPES.has(tier.punishmentType);
                  return (
                    <div
                      key={tier.id}
                      className="grid grid-cols-1 items-center gap-2 rounded border border-slate-900/10 bg-white p-2 sm:grid-cols-12 dark:border-white/10 dark:bg-[#240B03]"
                    >
                      <span className="font-mono text-[11px] font-bold text-[#E25303] sm:col-span-2 dark:text-[#FFB58A]">
                        Offense #{idx + 1}
                      </span>
                      <select
                        value={tier.punishmentType}
                        onChange={(e) => {
                          const nextType = e.target.value as PunishmentType;
                          setReasonTiers((prev) =>
                            prev.map((row) =>
                              row.id === tier.id
                                ? {
                                    ...row,
                                    punishmentType: nextType,
                                    durationMinutes:
                                      TIMED_REQUIRED_TYPES.has(nextType) && !row.durationMinutes
                                        ? '1440'
                                        : row.durationMinutes,
                                  }
                                : row,
                            ),
                          );
                        }}
                        className="rounded border border-slate-900/12 bg-slate-50 px-2 py-1 text-xs sm:col-span-3 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                      >
                        {allowed.map((t) => (
                          <option key={t} value={t}>
                            {TYPE_LABELS[t]}
                          </option>
                        ))}
                      </select>
                      <div className="sm:col-span-2">
                        {showsDuration ? (
                          <input
                            type="number"
                            min={1}
                            required={requiresDuration}
                            value={tier.durationMinutes}
                            onChange={(e) =>
                              setReasonTiers((prev) =>
                                prev.map((row) =>
                                  row.id === tier.id
                                    ? {...row, durationMinutes: e.target.value}
                                    : row,
                                ),
                              )
                            }
                            placeholder={requiresDuration ? 'Minutes (req)' : 'Min (blank=perm)'}
                            className="w-full rounded border border-slate-900/12 bg-slate-50 px-2 py-1 text-xs dark:border-white/15 dark:bg-[#160701] dark:text-white"
                            title="Duration in minutes"
                          />
                        ) : (
                          <span className="text-[11px] text-slate-400 dark:text-[#C99B83]">
                            {tier.punishmentType === 'block' || tier.punishmentType === 'perm_ban'
                              ? 'Permanent'
                              : 'Immediate'}
                          </span>
                        )}
                      </div>
                      <input
                        value={tier.label}
                        onChange={(e) =>
                          setReasonTiers((prev) =>
                            prev.map((row) =>
                              row.id === tier.id ? {...row, label: e.target.value} : row,
                            ),
                          )
                        }
                        placeholder="Display label (optional)"
                        className="rounded border border-slate-900/12 bg-slate-50 px-2 py-1 text-xs sm:col-span-4 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                      />
                      <div className="flex justify-end sm:col-span-1">
                        <button
                          type="button"
                          disabled={reasonTiers.length <= 1}
                          onClick={() =>
                            setReasonTiers((prev) => prev.filter((row) => row.id !== tier.id))
                          }
                          aria-label={`Remove offense tier ${idx + 1}`}
                          className="rounded p-1 text-slate-400 hover:text-red-600 disabled:opacity-30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              {editingReasonId && (
                <button
                  type="button"
                  onClick={() => resetReasonEditor(newReasonPlatform)}
                  className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-white/15 dark:bg-[#2E1001] dark:text-white"
                >
                  Cancel Edit
                </button>
              )}
              <button
                type="submit"
                disabled={busy || !newReasonLabel.trim()}
                className="rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
              >
                {editingReasonId ? 'Update Reason' : 'Add Reason'}
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {reasonsList.map((reason) => (
              <div
                key={reason.id}
                className="flex items-start justify-between gap-2 rounded-lg border border-slate-900/10 bg-slate-50/70 p-2.5 text-xs dark:border-white/10 dark:bg-[#160701]"
              >
                <div className="min-w-0">
                  <p className="font-bold text-slate-950 dark:text-white">
                    {reason.label}{' '}
                    <span className="font-mono text-[10px] font-normal uppercase text-[#E25303] dark:text-[#FFB58A]">
                      [{reason.platform}]
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-600 dark:text-[#C99B83]">
                    {reason.escalationSteps
                      .map(
                        (s) =>
                          `#${s.offenseNumber} ${TYPE_LABELS[s.punishmentType] ?? s.label}${
                            s.durationMinutes ? ` (${formatDuration(s.durationMinutes)})` : ''
                          }`,
                      )
                      .join(' → ')}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Edit reason ${reason.label}`}
                    onClick={() => startEditingReason(reason)}
                    className="rounded p-1 text-slate-400 hover:bg-amber-50 hover:text-[#E25303] dark:hover:bg-white/10 dark:hover:text-[#FFB58A]"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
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
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Issue Punishment Form */}
      {showIssueForm && (
        <form
          onSubmit={handleOpenConfirmModal}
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
                  const p = e.target.value as PunishmentPlatform;
                  setIssuePlatform(p);
                  setIssueReasonId('');
                  setEscalationPreview(null);
                }}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
              >
                <option value="discord">Discord</option>
                <option value="client">Maple Client</option>
                <option value="website">Website</option>
                <option value="support">Support Center</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                Target Player (@handle, MC IGN / UUID, Discord ID, or Email)
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  required={!selectedCandidate && !targetIpInput.trim()}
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
            <div className={isAdmin ? '' : 'sm:col-span-2'}>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                Reason {!isAdmin && <span className="text-[#E25303]">*</span>}
              </label>
              <select
                required={!isAdmin}
                value={issueReasonId}
                onChange={(e) => setIssueReasonId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
              >
                <option value="">
                  {isAdmin ? 'Custom / Manual Reason' : 'Select a violation reason…'}
                </option>
                {platformReasons.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>

            {(issuePlatform === 'website' || issuePlatform === 'support') && (
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                  IP Address (optional)
                </label>
                <input
                  value={targetIpInput}
                  onChange={(e) => setTargetIpInput(e.target.value)}
                  placeholder="Auto-captured from last session"
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                />
              </div>
            )}

            {/* Admin-only punishment action override — hidden completely from moderators */}
            {isAdmin && (
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                  Punishment Action (Admin)
                </label>
                <select
                  value={issueType}
                  onChange={(e) => setIssueType(e.target.value as PunishmentType)}
                  disabled={Boolean(issueReasonId) && useEscalation}
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 disabled:opacity-65 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                >
                  {PLATFORM_ALLOWED_PUNISHMENT_TYPES[issuePlatform].map((t) => (
                    <option key={t} value={t}>
                      {TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {isAdmin &&
              (TIMED_REQUIRED_TYPES.has(issueType) || TIMED_OPTIONAL_TYPES.has(issueType)) && (
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                    Duration (Minutes){TIMED_REQUIRED_TYPES.has(issueType) ? ' *' : ''}
                  </label>
                  <input
                    type="number"
                    min={1}
                    required={TIMED_REQUIRED_TYPES.has(issueType) && (!issueReasonId || !useEscalation)}
                    value={issueDurationMinutes}
                    onChange={(e) => setIssueDurationMinutes(e.target.value)}
                    disabled={Boolean(issueReasonId) && useEscalation}
                    placeholder={TIMED_OPTIONAL_TYPES.has(issueType) ? 'Blank = permanent' : 'Required'}
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 disabled:opacity-65 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                  />
                </div>
              )}
          </div>

          {escalationPreview && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-50/75 px-3 py-2 text-xs text-amber-900 dark:border-amber-400/25 dark:bg-amber-950/35 dark:text-amber-200">
              <span>
                Offense #{escalationPreview.nextOffenseNumber} ({escalationPreview.priorOffensesCount}{' '}
                prior) — automatic punishment will apply{' '}
                <strong>
                  {TYPE_LABELS[escalationPreview.recommendedPunishmentType]} (
                  {formatDuration(
                    escalationPreview.recommendedDurationMinutes,
                    escalationPreview.recommendedPunishmentType,
                  )}
                  )
                </strong>
                .
              </span>
              {isAdmin && (
                <label className="inline-flex items-center gap-1.5 font-semibold">
                  <input
                    type="checkbox"
                    checked={useEscalation}
                    onChange={(e) => setUseEscalation(e.target.checked)}
                  />
                  <span>Use escalation rule</span>
                </label>
              )}
            </div>
          )}

          {!isAdmin && !issueReasonId && (
            <p className="text-[11px] text-slate-500 dark:text-[#C99B83]">
              Select a reason above. The exact punishment and duration configured by administrators will be applied automatically based on the player’s offense history.
            </p>
          )}

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
              Detailed Reason / Context
            </label>
            <textarea
              rows={2}
              value={issueReasonText}
              onChange={(e) => setIssueReasonText(e.target.value)}
              placeholder="Explain why this punishment is being issued..."
              className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
            />
          </div>

          {/* Evidence Builder */}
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
              Issue Punishment
            </button>
          </div>
        </form>
      )}

      {/* Confirmation Modal */}
      {showConfirmModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="punishment-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg space-y-4 rounded-2xl border border-[#E25303]/35 bg-white p-5 shadow-2xl dark:border-white/15 dark:bg-[#240B03]">
            <div className="flex items-start justify-between gap-2 border-b border-slate-900/10 pb-3 dark:border-white/10">
              <div>
                <h3
                  id="punishment-confirm-title"
                  className="font-display text-base font-extrabold text-slate-950 dark:text-white"
                >
                  Confirm Punishment
                </h3>
                <p className="text-xs text-slate-500 dark:text-[#C99B83]">
                  Review all details before issuing this moderation action.
                </p>
              </div>
              <button
                type="button"
                aria-label="Cancel confirmation"
                onClick={() => setShowConfirmModal(false)}
                className="rounded p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2 rounded-xl border border-slate-900/10 bg-slate-50 p-3.5 text-xs dark:border-white/10 dark:bg-[#160701]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-[#C99B83]">Target</span>
                <span className="font-bold text-slate-950 dark:text-white">{targetSummaryName}</span>
              </div>
              {selectedCandidate?.minecraftUsername && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-[#C99B83]">Minecraft</span>
                  <span className="font-mono text-slate-800 dark:text-[#F4D9CA]">
                    {selectedCandidate.minecraftUsername}
                  </span>
                </div>
              )}
              {selectedCandidate?.discordUsername && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-[#C99B83]">Discord</span>
                  <span className="font-mono text-slate-800 dark:text-[#F4D9CA]">
                    {selectedCandidate.discordUsername}
                  </span>
                </div>
              )}
              {(issuePlatform === 'website' || issuePlatform === 'support') && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-[#C99B83]">IP Block</span>
                  <span className="font-mono text-slate-800 dark:text-[#F4D9CA]">
                    {targetIpInput.trim() || 'Auto-captured from last session'}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2 border-t border-slate-900/10 pt-2 dark:border-white/10">
                <span className="text-slate-500 dark:text-[#C99B83]">Platform</span>
                <span className="font-semibold text-slate-950 dark:text-white">
                  {PLATFORM_LABELS[issuePlatform]}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-[#C99B83]">Reason</span>
                <span className="text-right font-semibold text-slate-950 dark:text-white">
                  {resolvedPreviewAction.reasonLabel}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-[#C99B83]">Offense #</span>
                <span className="font-mono font-bold text-slate-950 dark:text-white">
                  #{resolvedPreviewAction.offenseNumber} ({resolvedPreviewAction.priorOffensesCount} prior)
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-[#C99B83]">Action Applied</span>
                <span className="font-bold text-[#E25303] dark:text-[#FFB58A]">
                  {TYPE_LABELS[resolvedPreviewAction.punishmentType]}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-[#C99B83]">Duration</span>
                <span className="font-semibold text-slate-950 dark:text-white">
                  {formatDuration(
                    resolvedPreviewAction.durationMinutes,
                    resolvedPreviewAction.punishmentType,
                  )}
                </span>
              </div>
              {issueReasonText.trim() && (
                <div className="border-t border-slate-900/10 pt-2 dark:border-white/10">
                  <span className="text-slate-500 dark:text-[#C99B83]">Details:</span>
                  <p className="mt-0.5 text-slate-900 dark:text-white">{issueReasonText.trim()}</p>
                </div>
              )}
              <div className="flex items-center justify-between gap-2 border-t border-slate-900/10 pt-2 dark:border-white/10">
                <span className="text-slate-500 dark:text-[#C99B83]">Evidence</span>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {draftEvidences.filter((e) => e.url || e.note || e.contentBase64).length} attached
                </span>
              </div>
            </div>

            <div className="space-y-1.5 rounded-lg border border-amber-500/30 bg-amber-50/75 p-3 text-[11px] text-amber-900 dark:border-amber-400/25 dark:bg-amber-950/35 dark:text-amber-200">
              <p>{platformEffectSummary(issuePlatform, resolvedPreviewAction.punishmentType)}</p>
              <p className="flex items-center gap-1.5 font-medium">
                <Bell className="h-3.5 w-3.5 shrink-0" />
                <span>
                  The player will be notified via Discord DM and/or Maple Email based on their notification settings.
                </span>
              </p>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowConfirmModal(false)}
                className="rounded-xl border border-slate-900/12 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#3D1603] dark:border-white/15 dark:bg-[#2E1001] dark:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmIssuePunishment()}
                className="rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
              >
                {busy ? 'Issuing…' : 'Confirm & Issue Punishment'}
              </button>
            </div>
          </div>
        </div>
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
                              : p.targetEmail ?? p.targetIp ?? ''}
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
                      selectedPunishment.targetIp ||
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
              {selectedPunishment.targetIp && (
                <p>
                  <strong>Blocked IP:</strong>{' '}
                  <span className="font-mono">{selectedPunishment.targetIp}</span>
                </p>
              )}
              {selectedPunishment.expiresAtIso && (
                <p>
                  <strong>Expires:</strong>{' '}
                  {new Date(selectedPunishment.expiresAtIso).toLocaleString()} (
                  {formatDuration(selectedPunishment.durationMinutes, selectedPunishment.punishmentType)})
                </p>
              )}
              {(selectedPunishment.notifyDiscordStatus || selectedPunishment.notifyEmailStatus) && (
                <p className="text-[11px] text-slate-600 dark:text-[#C99B83]">
                  <strong>Notifications:</strong>{' '}
                  Discord DM:{' '}
                  {NOTIFY_STATUS_LABELS[selectedPunishment.notifyDiscordStatus ?? ''] ?? '—'} · Email:{' '}
                  {NOTIFY_STATUS_LABELS[selectedPunishment.notifyEmailStatus ?? ''] ?? '—'}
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
            Website blocks restrict IP &amp; main site access while keeping Support Center open. Client chat blocks only affect in-client chat, and Support blacklists are always temporary.
          </span>
        </p>
      )}
    </div>
  );
}
