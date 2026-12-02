import {FormEvent, useCallback, useEffect, useRef, useState} from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ClipboardList,
  Coins,
  CreditCard,
  Crown,
  ExternalLink,
  FileText,
  FolderKanban,
  Gavel,
  ImagePlus,
  Inbox,
  Link2,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings2,
  Shield,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {MapleAccountIcon} from '../components/MaplePlusBadge';
import {MapleSelect} from '../components/MapleSelect';
import {mapleApiRequest, usePlatform} from '../context/PlatformContext';
import {
  calculateDiscountedUsd,
  getActiveShardsDiscount,
  MAPLE_SHARDS_BUNDLES,
} from '../data/platformCatalog';
import type {
  AdminAuditLogRecord,
  FinancialAuditLogRecord,
  MapleAccountStatus,
  MapleUserRole,
  PanelAccessEmailRecord,
  PaymentStatus,
  PunishmentPlatform,
  PunishmentRecordDto,
  PunishmentType,
  StaffOverviewStats,
  StaffPaymentRecord,
  StaffPlayerDetail,
  StaffPlayerSummary,
  SupportTicketRecord,
  SupportTicketStatus,
  TebexWebhookEventRecord,
} from '../types/platform';

type StaffSection =
  | 'payments'
  | 'webhooks'
  | 'financial'
  | 'players'
  | 'punishments'
  | 'support'
  | 'audit'
  | 'access';

interface PunishmentTargetCandidate {
  userId: string;
  handle: string;
  email: string | null;
  accountStatus: string;
  discordId: string | null;
  discordUsername: string | null;
  minecraftUuid: string | null;
  minecraftUsername: string | null;
  priorPunishmentsCount: number;
}

interface DraftPunishmentEvidence {
  localId: string;
  evidenceType: 'image' | 'log' | 'url' | 'note';
  title: string;
  url?: string;
  note?: string;
  dataUrl?: string;
  originalName?: string;
}

const PUNISHMENT_TYPE_LABELS: Record<PunishmentType, string> = {
  warning: 'Warning',
  mute: 'Mute',
  kick: 'Kick',
  temp_ban: 'Temporary Ban',
  perm_ban: 'Permanent Ban',
};

const PUNISHMENT_PLATFORM_LABELS: Record<PunishmentPlatform, string> = {
  discord: 'Discord',
  client: 'Maple Client',
  website: 'Website',
};

const MANUAL_GRANT_PROVIDERS = new Set([
  'manual',
  'manual_grant',
  'staff_adjustment',
  'staff_grant',
  'grant',
]);

const MANUAL_GRANT_METHODS = new Set(['manual', 'staff_panel', 'staff_grant', 'grant']);

function isManualGrantPayment(
  p: Pick<StaffPaymentRecord, 'currency' | 'provider' | 'paymentMethod'>,
): boolean {
  return (
    p.currency.toUpperCase() === 'NONE' ||
    MANUAL_GRANT_PROVIDERS.has(p.provider.trim().toLowerCase()) ||
    MANUAL_GRANT_METHODS.has((p.paymentMethod ?? '').trim().toLowerCase())
  );
}

function formatMoney(cents: number, currency: string): string {
  const amount = cents / 100;
  return `${currency} ${amount.toFixed(2)}`;
}

function formatPaymentAmount(
  p: Pick<StaffPaymentRecord, 'amountCents' | 'currency' | 'provider' | 'paymentMethod'>,
): string {
  if (isManualGrantPayment(p)) {
    return 'Manual Grant (No USD)';
  }
  return formatMoney(p.amountCents, p.currency);
}

export function StaffPage() {
  const {account, supportAccess, isLoadingAuth, navigate, navigateSupport, refreshSession} =
    usePlatform();

  const [section, setSection] = useState<StaffSection>('payments');
  const [panelAccessEntries, setPanelAccessEntries] = useState<PanelAccessEmailRecord[]>([]);
  const [rootAccessEmails, setRootAccessEmails] = useState<string[]>([]);
  const [accessEmailInput, setAccessEmailInput] = useState('');
  const [accessRoleInput, setAccessRoleInput] = useState<'moderator' | 'staff' | 'admin'>('staff');

  const [overview, setOverview] = useState<StaffOverviewStats | null>(null);

  // Payments state
  const [payments, setPayments] = useState<StaffPaymentRecord[]>([]);
  const [paymentSearch, setPaymentSearch] = useState('');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<string>('all');
  const [selectedPayment, setSelectedPayment] = useState<StaffPaymentRecord | null>(null);
  const [paymentNoteDraft, setPaymentNoteDraft] = useState('');
  const [showNewPaymentForm, setShowNewPaymentForm] = useState(false);
  const [newPayIdent, setNewPayIdent] = useState('');
  const activeShardsDiscount = getActiveShardsDiscount();
  const [newPayBundleId, setNewPayBundleId] = useState(MAPLE_SHARDS_BUNDLES[0].id);
  const [newPayShards, setNewPayShards] = useState(String(MAPLE_SHARDS_BUNDLES[0].totalShards));
  const [newPayAmountUsd, setNewPayAmountUsd] = useState('0.00');
  const [newPayProvider, setNewPayProvider] = useState('manual_grant');
  const [newPayTxId, setNewPayTxId] = useState('');
  const [newPayPayerEmail, setNewPayPayerEmail] = useState('');
  const [newPayMethod, setNewPayMethod] = useState('manual');
  const [newPayStatus, setNewPayStatus] = useState<PaymentStatus>('completed');
  const [newPayNotes, setNewPayNotes] = useState('');

  // Tebex Webhook & Financial Audit logs state
  const [webhookEvents, setWebhookEvents] = useState<TebexWebhookEventRecord[]>([]);
  const [webhookSearch, setWebhookSearch] = useState('');
  const [financialLogs, setFinancialLogs] = useState<FinancialAuditLogRecord[]>([]);
  const [financialSearch, setFinancialSearch] = useState('');

  // Players state
  const [players, setPlayers] = useState<StaffPlayerSummary[]>([]);
  const [playerSearch, setPlayerSearch] = useState('');
  const [playerStatusFilter, setPlayerStatusFilter] = useState<string>('all');
  const [selectedPlayer, setSelectedPlayer] = useState<StaffPlayerDetail | null>(null);
  const [playerNoteDraft, setPlayerNoteDraft] = useState('');
  const [shardsDeltaInput, setShardsDeltaInput] = useState('');
  const [shardsReasonInput, setShardsReasonInput] = useState('');
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearReasonInput, setClearReasonInput] = useState('');
  const clearTriggerRef = useRef<HTMLButtonElement | null>(null);
  const clearCancelRef = useRef<HTMLButtonElement | null>(null);

  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [deleteReasonInput, setDeleteReasonInput] = useState('');
  const deleteTriggerRef = useRef<HTMLButtonElement | null>(null);
  const deleteCancelRef = useRef<HTMLButtonElement | null>(null);

  // Audit logs state
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogRecord[]>([]);
  const [auditSearch, setAuditSearch] = useState('');

  // Support state
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [ticketSearch, setTicketSearch] = useState('');
  const [ticketStatusFilter, setTicketStatusFilter] = useState<string>('all');
  const [selectedTicket, setSelectedTicket] = useState<SupportTicketRecord | null>(null);
  const [replyMessageDraft, setReplyMessageDraft] = useState('');
  const [replyNextStatus, setReplyNextStatus] = useState<SupportTicketStatus>('in_progress');

  // Punishments state
  const [punishments, setPunishments] = useState<PunishmentRecordDto[]>([]);
  const [presetReasons, setPresetReasons] = useState<string[]>([]);
  const [punishmentSearch, setPunishmentSearch] = useState('');
  const [punishmentPlatformFilter, setPunishmentPlatformFilter] = useState<string>('all');
  const [punishmentTypeFilter, setPunishmentTypeFilter] = useState<string>('all');
  const [punishmentStatusFilter, setPunishmentStatusFilter] = useState<string>('all');
  const [selectedPunishment, setSelectedPunishment] = useState<PunishmentRecordDto | null>(null);
  const [linkedPunishments, setLinkedPunishments] = useState<PunishmentRecordDto[]>([]);
  const [revokeReasonDraft, setRevokeReasonDraft] = useState('');

  // Inline Add Evidence state (Detail Drawer)
  const [inlineEvType, setInlineEvType] = useState<'image' | 'log' | 'url' | 'note'>('note');
  const [inlineEvTitle, setInlineEvTitle] = useState('');
  const [inlineEvUrl, setInlineEvUrl] = useState('');
  const [inlineEvNote, setInlineEvNote] = useState('');
  const [inlineEvDataUrl, setInlineEvDataUrl] = useState('');
  const [inlineEvFileName, setInlineEvFileName] = useState('');

  // New Punishment Modal state
  const [newPunishModalOpen, setNewPunishModalOpen] = useState(false);
  const [punishTargetQuery, setPunishTargetQuery] = useState('');
  const [punishTargetCandidates, setPunishTargetCandidates] = useState<PunishmentTargetCandidate[]>([]);
  const [punishSelectedCandidate, setPunishSelectedCandidate] =
    useState<PunishmentTargetCandidate | null>(null);
  const [punishManualIdent, setPunishManualIdent] = useState('');
  const [punishManualDiscordId, setPunishManualDiscordId] = useState('');
  const [punishManualMinecraftUuid, setPunishManualMinecraftUuid] = useState('');
  const [punishType, setPunishType] = useState<PunishmentType>('warning');
  const [punishPlatform, setPunishPlatform] = useState<PunishmentPlatform>('website');
  const [punishDurationMinutes, setPunishDurationMinutes] = useState('1440');
  const [punishSelectedReasons, setPunishSelectedReasons] = useState<string[]>([]);
  const [punishReasonText, setPunishReasonText] = useState('');
  const [punishDraftEvidences, setPunishDraftEvidences] = useState<DraftPunishmentEvidence[]>([]);
  const [draftEvType, setDraftEvType] = useState<'image' | 'log' | 'url' | 'note'>('image');
  const [draftEvTitle, setDraftEvTitle] = useState('');
  const [draftEvUrl, setDraftEvUrl] = useState('');
  const [draftEvNote, setDraftEvNote] = useState('');
  const [draftEvDataUrl, setDraftEvDataUrl] = useState('');
  const [draftEvFileName, setDraftEvFileName] = useState('');
  const [punishModalError, setPunishModalError] = useState<string | null>(null);

  const [actionFeedback, setActionFeedback] = useState<{ok: boolean; text: string} | null>(null);
  const [busy, setBusy] = useState(false);

  const isStaff =
    account !== null &&
    (account.role === 'admin' || account.role === 'staff' || account.role === 'moderator');

  const loadPanelAccess = useCallback(async () => {
    const res = await mapleApiRequest<{
      entries: PanelAccessEmailRecord[];
      rootEmails: string[];
    }>('/api/v1/staff/panel-access');
    if (res.ok) {
      setPanelAccessEntries(res.data.entries);
      setRootAccessEmails(res.data.rootEmails ?? []);
    }
  }, []);

  const loadOverview = useCallback(async () => {
    const res = await mapleApiRequest<{stats: StaffOverviewStats}>('/api/v1/staff/overview');
    if (res.ok) setOverview(res.data.stats);
  }, []);

  const loadPayments = useCallback(async () => {
    const params = new URLSearchParams();
    if (paymentSearch.trim()) params.set('search', paymentSearch.trim());
    if (paymentStatusFilter !== 'all') params.set('status', paymentStatusFilter);
    const res = await mapleApiRequest<{payments: StaffPaymentRecord[]}>(
      `/api/v1/staff/payments?${params.toString()}`,
    );
    if (res.ok) {
      setPayments(res.data.payments);
      if (selectedPayment) {
        const refreshed = res.data.payments.find((p) => p.id === selectedPayment.id);
        if (refreshed) {
          setSelectedPayment(refreshed);
          setPaymentNoteDraft(refreshed.notes ?? '');
        }
      }
    }
  }, [paymentSearch, paymentStatusFilter, selectedPayment]);

  const loadPlayers = useCallback(async () => {
    const params = new URLSearchParams();
    if (playerSearch.trim()) params.set('search', playerSearch.trim());
    if (playerStatusFilter !== 'all') params.set('status', playerStatusFilter);
    const res = await mapleApiRequest<{players: StaffPlayerSummary[]}>(
      `/api/v1/staff/players?${params.toString()}`,
    );
    if (res.ok) {
      setPlayers(res.data.players);
    }
  }, [playerSearch, playerStatusFilter]);

  const loadTickets = useCallback(async () => {
    const params = new URLSearchParams();
    if (ticketSearch.trim()) params.set('search', ticketSearch.trim());
    if (ticketStatusFilter !== 'all') params.set('status', ticketStatusFilter);
    const res = await mapleApiRequest<{tickets: SupportTicketRecord[]}>(
      `/api/v1/staff/support?${params.toString()}`,
    );
    if (res.ok) {
      setTickets(res.data.tickets);
      if (selectedTicket) {
        const refreshed = res.data.tickets.find((t) => t.id === selectedTicket.id);
        if (refreshed) setSelectedTicket(refreshed);
      }
    }
  }, [ticketSearch, ticketStatusFilter, selectedTicket]);

  const loadAuditLogs = useCallback(async () => {
    const params = new URLSearchParams();
    if (auditSearch.trim()) params.set('search', auditSearch.trim());
    const res = await mapleApiRequest<{auditLogs: AdminAuditLogRecord[]}>(
      `/api/v1/staff/audit-logs?${params.toString()}`,
    );
    if (res.ok) {
      setAuditLogs(res.data.auditLogs);
    }
  }, [auditSearch]);

  const loadWebhookEvents = useCallback(async () => {
    const params = new URLSearchParams();
    if (webhookSearch.trim()) params.set('search', webhookSearch.trim());
    const res = await mapleApiRequest<{events: TebexWebhookEventRecord[]}>(
      `/api/v1/staff/tebex/webhooks?${params.toString()}`,
    );
    if (res.ok) {
      setWebhookEvents(res.data.events ?? []);
    }
  }, [webhookSearch]);

  const loadFinancialLogs = useCallback(async () => {
    const params = new URLSearchParams();
    if (financialSearch.trim()) params.set('search', financialSearch.trim());
    const res = await mapleApiRequest<{logs: FinancialAuditLogRecord[]}>(
      `/api/v1/staff/financial-audit?${params.toString()}`,
    );
    if (res.ok) {
      setFinancialLogs(res.data.logs ?? []);
    }
  }, [financialSearch]);

  const loadPunishments = useCallback(async () => {
    const params = new URLSearchParams();
    if (punishmentSearch.trim()) params.set('search', punishmentSearch.trim());
    if (punishmentPlatformFilter !== 'all') params.set('platform', punishmentPlatformFilter);
    if (punishmentTypeFilter !== 'all') params.set('punishmentType', punishmentTypeFilter);
    if (punishmentStatusFilter !== 'all') params.set('status', punishmentStatusFilter);
    const res = await mapleApiRequest<{
      punishments: PunishmentRecordDto[];
      presetReasons?: string[];
    }>(`/api/v1/staff/punishments?${params.toString()}`);
    if (res.ok) {
      setPunishments(res.data.punishments ?? []);
      if (Array.isArray(res.data.presetReasons) && res.data.presetReasons.length > 0) {
        setPresetReasons(res.data.presetReasons);
      }
    }
  }, [
    punishmentSearch,
    punishmentPlatformFilter,
    punishmentTypeFilter,
    punishmentStatusFilter,
  ]);

  const openPunishmentDetail = useCallback(async (punishmentId: string) => {
    const res = await mapleApiRequest<{
      punishment: PunishmentRecordDto;
      linkedPunishments: PunishmentRecordDto[];
    }>(`/api/v1/staff/punishments/${encodeURIComponent(punishmentId)}`);
    if (res.ok) {
      setSelectedPunishment(res.data.punishment);
      setLinkedPunishments(res.data.linkedPunishments ?? []);
      setRevokeReasonDraft('');
    }
  }, []);

  const searchPunishmentTargets = useCallback(async (query: string) => {
    const res = await mapleApiRequest<{candidates: PunishmentTargetCandidate[]}>(
      `/api/v1/staff/punishments/resolve-target?q=${encodeURIComponent(query)}`,
    );
    if (res.ok) {
      setPunishTargetCandidates(res.data.candidates ?? []);
    }
  }, []);

  const openNewPunishmentModal = (prefillCandidate?: PunishmentTargetCandidate | null) => {
    setPunishModalError(null);
    setPunishTargetCandidates([]);
    setPunishSelectedCandidate(prefillCandidate ?? null);
    setPunishTargetQuery(prefillCandidate ? prefillCandidate.handle : '');
    setPunishManualIdent(prefillCandidate ? prefillCandidate.handle : '');
    setPunishManualDiscordId(prefillCandidate?.discordId ?? '');
    setPunishManualMinecraftUuid(prefillCandidate?.minecraftUuid ?? '');
    setPunishType('warning');
    setPunishPlatform('website');
    setPunishDurationMinutes('1440');
    setPunishSelectedReasons([]);
    setPunishReasonText('');
    setPunishDraftEvidences([]);
    setDraftEvType('image');
    setDraftEvTitle('');
    setDraftEvUrl('');
    setDraftEvNote('');
    setDraftEvDataUrl('');
    setDraftEvFileName('');
    setNewPunishModalOpen(true);
    void searchPunishmentTargets(prefillCandidate ? prefillCandidate.handle : '');
  };

  const readEvidenceFile = (
    file: File,
    kind: 'image' | 'log',
    onLoaded: (dataUrl: string, fileName: string) => void,
    onError: (message: string) => void,
  ) => {
    if (file.size > 3 * 1024 * 1024) {
      onError('File exceeds 3 MB upload limit.');
      return;
    }
    if (kind === 'image' && !/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) {
      onError('Evidence images must be PNG, JPG, WEBP, or GIF.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onLoaded(reader.result, file.name);
      }
    };
    reader.onerror = () => onError('Unable to read selected file.');
    reader.readAsDataURL(file);
  };

  const handleAddDraftEvidence = () => {
    setPunishModalError(null);
    const title = draftEvTitle.trim() || draftEvFileName || (draftEvType === 'url' ? 'Evidence Link' : draftEvType === 'note' ? 'Staff Observation' : 'Attachment');
    if (draftEvType === 'image' || draftEvType === 'log') {
      if (!draftEvDataUrl) {
        setPunishModalError(`Select a ${draftEvType} file before adding evidence.`);
        return;
      }
      setPunishDraftEvidences((prev) => [
        ...prev,
        {
          localId: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
          evidenceType: draftEvType,
          title,
          dataUrl: draftEvDataUrl,
          originalName: draftEvFileName || title,
        },
      ]);
      setDraftEvTitle('');
      setDraftEvDataUrl('');
      setDraftEvFileName('');
      return;
    }
    if (draftEvType === 'url') {
      if (!/^https?:\/\/\S+$/i.test(draftEvUrl.trim())) {
        setPunishModalError('Enter a valid http:// or https:// evidence link.');
        return;
      }
      setPunishDraftEvidences((prev) => [
        ...prev,
        {
          localId: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
          evidenceType: 'url',
          title,
          url: draftEvUrl.trim(),
        },
      ]);
      setDraftEvTitle('');
      setDraftEvUrl('');
      return;
    }
    if (!draftEvNote.trim()) {
      setPunishModalError('Enter an evidence note before adding.');
      return;
    }
    setPunishDraftEvidences((prev) => [
      ...prev,
      {
        localId: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
        evidenceType: 'note',
        title,
        note: draftEvNote.trim(),
      },
    ]);
    setDraftEvTitle('');
    setDraftEvNote('');
  };

  const handleCreatePunishment = async (event: FormEvent) => {
    event.preventDefault();
    setPunishModalError(null);
    const targetIdent = (
      punishSelectedCandidate?.handle ||
      punishManualIdent.trim() ||
      punishTargetQuery.trim()
    ).trim();
    const discordId = (punishSelectedCandidate?.discordId ?? punishManualDiscordId).trim() || null;
    const mcUuid = (punishSelectedCandidate?.minecraftUuid ?? punishManualMinecraftUuid).trim() || null;

    if (!punishSelectedCandidate?.userId && !targetIdent && !discordId && !mcUuid) {
      setPunishModalError('Select a player or provide a handle, Discord ID, or Minecraft UUID.');
      return;
    }
    if (punishSelectedReasons.length === 0 && !punishReasonText.trim()) {
      setPunishModalError('Select at least one reason or enter custom details.');
      return;
    }
    const needsDuration = punishType === 'temp_ban' || punishType === 'mute';
    const parsedDuration = needsDuration ? Number.parseInt(punishDurationMinutes, 10) : null;
    if (needsDuration && (!parsedDuration || parsedDuration < 1)) {
      setPunishModalError('Enter a valid positive duration in minutes.');
      return;
    }

    setBusy(true);
    try {
      const res = await mapleApiRequest<{
        punishment: PunishmentRecordDto;
        linkedPunishments: PunishmentRecordDto[];
      }>('/api/v1/staff/punishments', {
        method: 'POST',
        body: JSON.stringify({
          targetUserId: punishSelectedCandidate?.userId ?? null,
          targetIdentifier: targetIdent || undefined,
          targetDiscordId: discordId,
          targetDiscordUsername: punishSelectedCandidate?.discordUsername ?? null,
          targetMinecraftUuid: mcUuid,
          targetMinecraftUsername: punishSelectedCandidate?.minecraftUsername ?? null,
          punishmentType: punishType,
          platform: punishPlatform,
          reasons: punishSelectedReasons,
          reasonText: punishReasonText.trim(),
          durationMinutes: needsDuration ? parsedDuration : null,
          evidences: punishDraftEvidences.map((ev) => ({
            evidenceType: ev.evidenceType,
            title: ev.title,
            url: ev.url,
            note: ev.note,
            dataUrl: ev.dataUrl,
            originalName: ev.originalName,
          })),
        }),
      });
      if (!res.ok) {
        setPunishModalError(res.data.error ?? 'Could not issue punishment.');
        return;
      }
      setNewPunishModalOpen(false);
      setSelectedPunishment(res.data.punishment);
      setLinkedPunishments(res.data.linkedPunishments ?? []);
      setActionFeedback({
        ok: true,
        text: `Issued ${res.data.punishment.punishmentCode} (${PUNISHMENT_TYPE_LABELS[res.data.punishment.punishmentType]} on ${PUNISHMENT_PLATFORM_LABELS[res.data.punishment.platform]}).`,
      });
      await Promise.all([loadPunishments(), loadPlayers(), loadOverview()]);
    } finally {
      setBusy(false);
    }
  };

  const handleUpdatePunishmentStatus = async (
    punishmentId: string,
    status: 'revoked' | 'appealed',
  ) => {
    setBusy(true);
    setActionFeedback(null);
    try {
      const res = await mapleApiRequest<{punishment: PunishmentRecordDto}>(
        `/api/v1/staff/punishments/${encodeURIComponent(punishmentId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            status,
            reason: revokeReasonDraft.trim() || undefined,
          }),
        },
      );
      if (!res.ok) {
        setActionFeedback({ok: false, text: res.data.error ?? 'Unable to update punishment status.'});
        return;
      }
      setActionFeedback({
        ok: true,
        text: `Punishment ${res.data.punishment.punishmentCode} marked ${status}.`,
      });
      await Promise.all([
        openPunishmentDetail(punishmentId),
        loadPunishments(),
        loadPlayers(),
        loadOverview(),
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handleAttachEvidenceToPunishment = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedPunishment) return;
    setBusy(true);
    setActionFeedback(null);
    try {
      const res = await mapleApiRequest<{punishment: PunishmentRecordDto}>(
        `/api/v1/staff/punishments/${encodeURIComponent(selectedPunishment.id)}/evidences`,
        {
          method: 'POST',
          body: JSON.stringify({
            evidenceType: inlineEvType,
            title: inlineEvTitle.trim() || inlineEvFileName || 'Staff Evidence',
            url: inlineEvType === 'url' ? inlineEvUrl.trim() : undefined,
            note: inlineEvType === 'note' ? inlineEvNote.trim() : undefined,
            dataUrl:
              inlineEvType === 'image' || inlineEvType === 'log' ? inlineEvDataUrl : undefined,
            originalName:
              inlineEvType === 'image' || inlineEvType === 'log' ? inlineEvFileName : undefined,
          }),
        },
      );
      if (!res.ok) {
        setActionFeedback({ok: false, text: res.data.error ?? 'Could not attach evidence.'});
        return;
      }
      setSelectedPunishment(res.data.punishment);
      setInlineEvTitle('');
      setInlineEvUrl('');
      setInlineEvNote('');
      setInlineEvDataUrl('');
      setInlineEvFileName('');
      setActionFeedback({ok: true, text: `Attached evidence to ${res.data.punishment.punishmentCode}.`});
      await loadPunishments();
    } finally {
      setBusy(false);
    }
  };

  const loadAllStaffData = useCallback(async () => {
    if (!isStaff) return;
    await Promise.all([
      loadOverview(),
      loadPayments(),
      loadPlayers(),
      loadPunishments(),
      loadTickets(),
      loadAuditLogs(),
      loadWebhookEvents(),
      loadFinancialLogs(),
      loadPanelAccess(),
    ]);
  }, [
    isStaff,
    loadOverview,
    loadPayments,
    loadPlayers,
    loadPunishments,
    loadTickets,
    loadAuditLogs,
    loadWebhookEvents,
    loadFinancialLogs,
    loadPanelAccess,
  ]);

  useEffect(() => {
    if (isStaff) {
      void loadAllStaffData();
    }
  }, [isStaff]);

  useEffect(() => {
    if (!clearModalOpen) return;
    clearCancelRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        setClearModalOpen(false);
        clearTriggerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [clearModalOpen, busy]);

  useEffect(() => {
    if (!deleteModalOpen) return;
    deleteCancelRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        setDeleteModalOpen(false);
        deleteTriggerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [deleteModalOpen, busy]);

  const openPlayerDetail = async (userId: string) => {
    const res = await mapleApiRequest<{player: StaffPlayerDetail}>(
      `/api/v1/staff/players/${encodeURIComponent(userId)}`,
    );
    if (res.ok) {
      setSelectedPlayer(res.data.player);
      setPlayerNoteDraft(res.data.player.staffNote ?? '');
      setShardsDeltaInput('');
      setShardsReasonInput('');
    }
  };

  const handleGrantPanelAccess = async (event: FormEvent) => {
    event.preventDefault();
    if (!accessEmailInput.trim()) return;
    setBusy(true);
    setActionFeedback(null);
    try {
      const res = await mapleApiRequest<{entries: PanelAccessEmailRecord[]}>(
        '/api/v1/staff/panel-access',
        {
          method: 'POST',
          body: JSON.stringify({
            email: accessEmailInput.trim(),
            role: accessRoleInput,
          }),
        },
      );
      if (!res.ok) {
        setActionFeedback({ok: false, text: res.data.error ?? 'Could not grant panel access.'});
        return;
      }
      setPanelAccessEntries(res.data.entries);
      const grantedEmail = accessEmailInput.trim();
      setAccessEmailInput('');
      setActionFeedback({
        ok: true,
        text: `Granted Panel (${accessRoleInput}) access to ${grantedEmail}.`,
      });
      await loadPlayers();
    } finally {
      setBusy(false);
    }
  };

  const handleRevokePanelAccess = async (email: string) => {
    setBusy(true);
    setActionFeedback(null);
    try {
      const res = await mapleApiRequest<{entries: PanelAccessEmailRecord[]}>(
        '/api/v1/staff/panel-access',
        {
          method: 'DELETE',
          body: JSON.stringify({email}),
        },
      );
      if (!res.ok) {
        setActionFeedback({ok: false, text: res.data.error ?? 'Could not revoke panel access.'});
        return;
      }
      setPanelAccessEntries(res.data.entries);
      setActionFeedback({ok: true, text: `Revoked Panel access for ${email}.`});
      await loadPlayers();
    } finally {
      setBusy(false);
    }
  };

  const handleUpdatePaymentStatus = async (paymentId: string, status: PaymentStatus) => {
    setBusy(true);
    setActionFeedback(null);
    try {
      const res = await mapleApiRequest<{payment: StaffPaymentRecord}>(
        `/api/v1/staff/payments/${encodeURIComponent(paymentId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({status, notes: paymentNoteDraft}),
        },
      );
      if (!res.ok) {
        setActionFeedback({ok: false, text: res.data.error ?? 'Failed to update payment.'});
        return;
      }
      setSelectedPayment(res.data.payment);
      setActionFeedback({ok: true, text: `Payment ${paymentId} updated to ${status}.`});
      await Promise.all([loadPayments(), loadOverview(), loadPlayers()]);
      await refreshSession();
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePayment = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setActionFeedback(null);
    try {
      const bundle = MAPLE_SHARDS_BUNDLES.find((b) => b.id === newPayBundleId);
      const isManualGrant = MANUAL_GRANT_PROVIDERS.has(newPayProvider.trim().toLowerCase());
      const amountCents = isManualGrant
        ? 0
        : Math.round((Number.parseFloat(newPayAmountUsd) || 0) * 100);
      const res = await mapleApiRequest<{payment: StaffPaymentRecord}>('/api/v1/staff/payments', {
        method: 'POST',
        body: JSON.stringify({
          playerIdentifier: newPayIdent,
          bundleId: bundle?.id ?? 'custom-bundle',
          bundleName: bundle?.name ? `${bundle.name} Bundle` : "Custom Maple Leaf's Bundle",
          shardsAmount: Number.parseInt(newPayShards, 10) || 0,
          amountCents,
          currency: isManualGrant ? 'NONE' : 'USD',
          provider: newPayProvider,
          providerTxId: newPayTxId || undefined,
          payerEmail: newPayPayerEmail || undefined,
          paymentMethod: isManualGrant ? 'manual' : newPayMethod || undefined,
          status: newPayStatus,
          notes: newPayNotes || undefined,
        }),
      });
      if (!res.ok) {
        setActionFeedback({ok: false, text: res.data.error ?? 'Could not create payment record.'});
        return;
      }
      setShowNewPaymentForm(false);
      setNewPayIdent('');
      setNewPayTxId('');
      setNewPayPayerEmail('');
      setNewPayNotes('');
      setSelectedPayment(res.data.payment);
      setPaymentNoteDraft(res.data.payment.notes ?? '');
      setActionFeedback({ok: true, text: `Recorded payment ${res.data.payment.id}.`});
      await Promise.all([loadPayments(), loadOverview(), loadPlayers()]);
    } finally {
      setBusy(false);
    }
  };

  const handleUpdatePlayer = async (patch: {
    role?: MapleUserRole;
    accountStatus?: MapleAccountStatus;
    betaAccess?: boolean;
    staffNote?: string | null;
    shardsDelta?: number;
    shardsReason?: string;
    maplePlusAction?: 'grant_3m' | 'grant_6m' | 'grant_12m' | 'revoke';
  }) => {
    if (!selectedPlayer) return;
    setBusy(true);
    setActionFeedback(null);
    try {
      const res = await mapleApiRequest<{player: StaffPlayerDetail}>(
        `/api/v1/staff/players/${encodeURIComponent(selectedPlayer.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(patch),
        },
      );
      if (!res.ok) {
        setActionFeedback({ok: false, text: res.data.error ?? 'Player update failed.'});
        return;
      }
      setSelectedPlayer(res.data.player);
      setPlayerNoteDraft(res.data.player.staffNote ?? '');
      setActionFeedback({ok: true, text: `Updated ${res.data.player.handle}.`});
      await Promise.all([loadPlayers(), loadPayments(), loadOverview()]);
      if (selectedPlayer.id === account?.id) {
        await refreshSession();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRevokePlayerSessions = async () => {
    if (!selectedPlayer) return;
    setBusy(true);
    setActionFeedback(null);
    try {
      const res = await mapleApiRequest<{ok: boolean; message?: string}>(
        `/api/v1/staff/players/${encodeURIComponent(selectedPlayer.id)}/revoke-sessions`,
        {method: 'POST'},
      );
      if (!res.ok) {
        setActionFeedback({ok: false, text: res.data.error ?? 'Could not revoke sessions.'});
        return;
      }
      setActionFeedback({ok: true, text: res.data.message ?? 'Sessions revoked.'});
      await openPlayerDetail(selectedPlayer.id);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmClearAllShards = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedPlayer) return;
    setBusy(true);
    setActionFeedback(null);
    try {
      const res = await mapleApiRequest<{
        ok: boolean;
        player: StaffPlayerDetail;
        auditLog: AdminAuditLogRecord;
        message?: string;
      }>(`/api/v1/staff/players/${encodeURIComponent(selectedPlayer.id)}/clear-shards`, {
        method: 'POST',
        body: JSON.stringify({reason: clearReasonInput}),
      });
      if (!res.ok) {
        setActionFeedback({
          ok: false,
          text: res.data.error ?? "Could not clear Maple Leaf's balance.",
        });
        return;
      }
      setSelectedPlayer(res.data.player);
      setPlayers((prev) =>
        prev.map((p) =>
          p.id === res.data.player.id
            ? {...p, shardsBalance: res.data.player.shardsBalance}
            : p,
        ),
      );
      setAuditLogs((prev) => [res.data.auditLog, ...prev]);
      setClearModalOpen(false);
      setClearReasonInput('');
      setActionFeedback({
        ok: true,
        text:
          res.data.message ??
          `Cleared Maple Leaf's balance for ${res.data.player.handle} (now 0 Maple Leaf's).`,
      });
      await Promise.all([loadOverview(), loadPlayers(), loadAuditLogs()]);
      await refreshSession();
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeletePlayer = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedPlayer || deleteConfirmInput.trim() !== 'DELETE') return;
    setBusy(true);
    setActionFeedback(null);
    try {
      const res = await mapleApiRequest<{
        ok: boolean;
        deletedUserId: string;
        deletedHandle: string;
        auditLog: AdminAuditLogRecord;
        message?: string;
      }>(`/api/v1/staff/players/${encodeURIComponent(selectedPlayer.id)}`, {
        method: 'DELETE',
        body: JSON.stringify({reason: deleteReasonInput}),
      });
      if (!res.ok) {
        setActionFeedback({
          ok: false,
          text: res.data.error ?? 'Could not delete player account.',
        });
        return;
      }
      setPlayers((prev) => prev.filter((p) => p.id !== res.data.deletedUserId));
      setSelectedPlayer(null);
      setAuditLogs((prev) => [res.data.auditLog, ...prev]);
      setDeleteModalOpen(false);
      setDeleteConfirmInput('');
      setDeleteReasonInput('');
      setActionFeedback({
        ok: true,
        text:
          res.data.message ??
          `Permanently deleted Maple Account ${res.data.deletedHandle}.`,
      });
      await Promise.all([loadOverview(), loadPlayers(), loadAuditLogs()]);
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateTicketStatus = async (ticketId: string, status: SupportTicketStatus) => {
    setBusy(true);
    setActionFeedback(null);
    try {
      const res = await mapleApiRequest<{ticket: SupportTicketRecord}>(
        `/api/v1/staff/support/${encodeURIComponent(ticketId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({status}),
        },
      );
      if (!res.ok) {
        setActionFeedback({ok: false, text: res.data.error ?? 'Failed to update ticket.'});
        return;
      }
      setSelectedTicket(res.data.ticket);
      setActionFeedback({ok: true, text: `Ticket ${ticketId} marked ${status}.`});
      await Promise.all([loadTickets(), loadOverview()]);
    } finally {
      setBusy(false);
    }
  };

  const handleSendTicketReply = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedTicket) return;
    setBusy(true);
    setActionFeedback(null);
    try {
      const res = await mapleApiRequest<{
        ticket: SupportTicketRecord;
        emailSent: boolean;
        message?: string;
      }>(`/api/v1/staff/support/${encodeURIComponent(selectedTicket.id)}/reply`, {
        method: 'POST',
        body: JSON.stringify({
          message: replyMessageDraft,
          status: replyNextStatus,
        }),
      });
      if (!res.ok) {
        setActionFeedback({ok: false, text: res.data.error ?? 'Could not send reply.'});
        return;
      }
      setSelectedTicket(res.data.ticket);
      setReplyMessageDraft('');
      setActionFeedback({ok: true, text: res.data.message ?? 'Reply sent.'});
      await Promise.all([loadTickets(), loadOverview()]);
    } finally {
      setBusy(false);
    }
  };

  if (isLoadingAuth) {
    return (
      <section className="py-16">
        <div className="mx-auto max-w-4xl px-4 text-center text-sm text-slate-600 dark:text-[#A5A09B]">
          Loading...
        </div>
      </section>
    );
  }

  if (!account || !isStaff) {
    return (
      <section className="py-20 sm:py-28">
        <div className="mx-auto max-w-md px-4 text-center">
          <p className="font-mono text-5xl font-extrabold text-[#E25303] dark:text-[#F09A5A]">
            404
          </p>
          <h1 className="mt-3 font-display text-2xl font-extrabold tracking-tight text-slate-950 dark:text-white">
            Page not found
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
            The page you are looking for does not exist or may have been moved.
          </p>
          <button
            type="button"
            onClick={() => navigate('home')}
            className="mt-6 rounded-xl bg-[#E25303] px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
          >
            Back to Home
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="py-8 sm:py-10">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Top Ops Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-900/10 pb-5 dark:border-white/10">
          <div>
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#E25303] dark:text-[#F09A5A]">
              <Shield className="h-3.5 w-3.5" />
              <span>Maple Operations · {account.handle} · {account.role.toUpperCase()}</span>
            </p>
            <h1 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-slate-950 dark:text-white">
              Panel
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(supportAccess.isSupportStaff || isStaff) && (
              <button
                type="button"
                onClick={() => navigateSupport('agent')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
              >
                <FolderKanban className="h-3.5 w-3.5" />
                <span>Agent Workspace</span>
              </button>
            )}
            {(supportAccess.isAdminPanelEligible || account.role === 'admin') && (
              <button
                type="button"
                onClick={() => navigateSupport('admin')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#19191D] dark:text-[#D2CCC6]"
              >
                <Settings2 className="h-3.5 w-3.5" />
                <span>Support Admin</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadAllStaffData()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#19191D] dark:text-[#D2CCC6]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh Data</span>
            </button>
          </div>
        </div>

        {/* KPI Overview Strip */}
        {overview && (
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                Completed Tebex Revenue
              </p>
              <p className="mt-1 font-mono text-xl font-extrabold tabular-nums text-slate-950 dark:text-white">
                {formatMoney(overview.completedRevenueCents, 'USD')}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                {overview.completedPaymentsCount} completed · {overview.pendingPaymentsCount} pending
              </p>
            </div>

            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                Players
              </p>
              <p className="mt-1 font-mono text-xl font-extrabold tabular-nums text-slate-950 dark:text-white">
                {overview.totalPlayers.toLocaleString()}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                {overview.betaTesters} beta · {overview.maplePlusSubscribersCount} Maple+ · {overview.suspendedPlayers + overview.bannedPlayers} restricted
              </p>
            </div>

            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                Maple Leaf&apos;s in Circulation
              </p>
              <p className="mt-1 font-mono text-xl font-extrabold tabular-nums text-[#E25303] dark:text-[#F09A5A]">
                {overview.totalShardsIssued.toLocaleString()}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                {overview.discordLinkedCount} Discord · {overview.minecraftLinkedCount} Minecraft
              </p>
            </div>

            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                Support Queue
              </p>
              <p className="mt-1 font-mono text-xl font-extrabold tabular-nums text-slate-950 dark:text-white">
                {overview.openTicketsCount} open
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                {overview.inProgressTicketsCount} in progress
              </p>
            </div>
          </div>
        )}

        {actionFeedback && (
          <div
            className={`mt-4 rounded-xl border px-4 py-3 text-xs font-medium ${
              actionFeedback.ok
                ? 'border-emerald-500/30 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                : 'border-red-500/30 bg-red-50 text-red-700 dark:bg-red-950/45 dark:text-red-300'
            }`}
          >
            {actionFeedback.text}
          </div>
        )}

        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Sidebar Navigation */}
          <aside className="lg:col-span-2">
            <nav className="flex flex-row gap-1 overflow-x-auto rounded-xl border border-slate-900/10 bg-white/95 p-1.5 lg:flex-col dark:border-white/12 dark:bg-[#19191D]/90">
              {[
                {id: 'payments' as const, label: 'Payments', icon: CreditCard},
                {id: 'webhooks' as const, label: 'Tebex Webhooks', icon: RefreshCw},
                {id: 'financial' as const, label: 'Financial Audit', icon: Coins},
                {id: 'players' as const, label: 'Players', icon: Users},
                {id: 'punishments' as const, label: 'Punishments', icon: Gavel},
                {id: 'support' as const, label: 'Support Inbox', icon: Inbox},
                {id: 'audit' as const, label: 'Balance Audit', icon: ClipboardList},
                {id: 'access' as const, label: 'Panel Access', icon: UserPlus},
              ].map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSection(item.id)}
                    className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-[#D2CCC6] dark:hover:bg-[#202024]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Main Workspace */}
          <div className="lg:col-span-10">
            {section === 'payments' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-1 flex-wrap items-center gap-2">
                    <div className="relative min-w-[220px] flex-1 max-w-xs">
                      <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="text"
                        value={paymentSearch}
                        onChange={(e) => setPaymentSearch(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void loadPayments();
                        }}
                        placeholder="Search handle, tx ID, email..."
                        className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                      />
                    </div>
                    <MapleSelect
                      size="sm"
                      aria-label="Filter payments by status"
                      value={paymentStatusFilter}
                      onChange={setPaymentStatusFilter}
                      className="min-w-[9.5rem]"
                      options={[
                        {value: 'all', label: 'All statuses'},
                        {value: 'pending', label: 'Pending'},
                        {value: 'completed', label: 'Completed'},
                        {value: 'refunded', label: 'Refunded'},
                        {value: 'disputed', label: 'Disputed'},
                        {value: 'failed', label: 'Failed'},
                      ]}
                    />
                    <button
                      type="button"
                      onClick={() => void loadPayments()}
                      className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                    >
                      Filter
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowNewPaymentForm((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-white dark:text-black"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Record Payment / Grant</span>
                  </button>
                </div>

                {showNewPaymentForm && (
                  <form
                    onSubmit={(e) => void handleCreatePayment(e)}
                    className="grid grid-cols-1 gap-3 rounded-xl border border-[#E25303]/25 bg-white p-4 sm:grid-cols-3 dark:border-white/15 dark:bg-[#19191D]"
                  >
                    <input
                      required
                      value={newPayIdent}
                      onChange={(e) => setNewPayIdent(e.target.value)}
                      placeholder="Player handle or email"
                      className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                    />
                    <MapleSelect
                      size="sm"
                      aria-label="Select Maple Leaf's bundle"
                      value={newPayBundleId}
                      onChange={(nextBundleId) => {
                        setNewPayBundleId(nextBundleId);
                        const b = MAPLE_SHARDS_BUNDLES.find((x) => x.id === nextBundleId);
                        if (b) {
                          setNewPayShards(String(b.totalShards));
                          if (!MANUAL_GRANT_PROVIDERS.has(newPayProvider.trim().toLowerCase())) {
                            setNewPayAmountUsd(
                              calculateDiscountedUsd(
                                b.basePriceUsd,
                                activeShardsDiscount.activePercent,
                              ).toFixed(2),
                            );
                          }
                        }
                      }}
                      options={MAPLE_SHARDS_BUNDLES.map((b) => {
                        const discounted = calculateDiscountedUsd(
                          b.basePriceUsd,
                          activeShardsDiscount.activePercent,
                        );
                        return {
                          value: b.id,
                          label: `${b.name} ($${discounted.toFixed(2)} · -${activeShardsDiscount.activePercent}%)`,
                        };
                      })}
                    />
                    <input
                      type="number"
                      required
                      value={newPayShards}
                      onChange={(e) => setNewPayShards(e.target.value)}
                      placeholder="Maple Leaf's amount"
                      className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                    />
                    <MapleSelect
                      size="sm"
                      aria-label="Select payment provider"
                      value={newPayProvider}
                      onChange={(nextProvider) => {
                        setNewPayProvider(nextProvider);
                        if (MANUAL_GRANT_PROVIDERS.has(nextProvider)) {
                          setNewPayAmountUsd('0.00');
                          setNewPayMethod('manual');
                        } else {
                          const b = MAPLE_SHARDS_BUNDLES.find((x) => x.id === newPayBundleId);
                          if (b) {
                            setNewPayAmountUsd(
                              calculateDiscountedUsd(
                                b.basePriceUsd,
                                activeShardsDiscount.activePercent,
                              ).toFixed(2),
                            );
                          }
                          if (newPayMethod === 'manual') {
                            setNewPayMethod('card');
                          }
                        }
                      }}
                      options={[
                        {value: 'manual_grant', label: 'Manual Grant (No USD Received)'},
                        {value: 'stripe', label: 'Stripe (Legacy Audit Only)'},
                        {value: 'paypal', label: 'PayPal (Legacy Audit Only)'},
                      ]}
                    />
                    <input
                      type="number"
                      step="0.01"
                      disabled={MANUAL_GRANT_PROVIDERS.has(newPayProvider.trim().toLowerCase())}
                      value={
                        MANUAL_GRANT_PROVIDERS.has(newPayProvider.trim().toLowerCase())
                          ? '0.00'
                          : newPayAmountUsd
                      }
                      onChange={(e) => setNewPayAmountUsd(e.target.value)}
                      placeholder={
                        MANUAL_GRANT_PROVIDERS.has(newPayProvider.trim().toLowerCase())
                          ? '0.00 (No USD for manual grants)'
                          : 'Amount USD (e.g. 9.99)'
                      }
                      className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-950 disabled:opacity-55 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                    />
                    <input
                      value={newPayTxId}
                      onChange={(e) => setNewPayTxId(e.target.value)}
                      placeholder="External Reference / Tx ID (Legacy)"
                      className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                    />
                    <input
                      value={newPayPayerEmail}
                      onChange={(e) => setNewPayPayerEmail(e.target.value)}
                      placeholder="Payer checkout email"
                      className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                    />
                    <input
                      value={newPayMethod}
                      onChange={(e) => setNewPayMethod(e.target.value)}
                      placeholder="Payment method (manual/card)"
                      className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                    />
                    <MapleSelect
                      size="sm"
                      aria-label="Select payment status"
                      value={newPayStatus}
                      onChange={(nextStatus) => setNewPayStatus(nextStatus as PaymentStatus)}
                      options={[
                        {value: 'completed', label: "completed (credits Maple Leaf's)"},
                        {value: 'pending', label: 'pending'},
                        {value: 'disputed', label: 'disputed'},
                        {value: 'failed', label: 'failed'},
                      ]}
                    />
                    <input
                      value={newPayNotes}
                      onChange={(e) => setNewPayNotes(e.target.value)}
                      placeholder="Internal staff notes (manual grants do not record USD)"
                      className="sm:col-span-2 rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-lg bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-white dark:text-black"
                    >
                      Save Record
                    </button>
                  </form>
                )}

                <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                  <div className="overflow-x-auto rounded-xl border border-slate-900/10 bg-white/95 xl:col-span-7 dark:border-white/12 dark:bg-[#19191D]/90">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-900/10 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:text-[#A5A09B]">
                        <tr>
                          <th className="px-3.5 py-2.5">Payment</th>
                          <th className="px-3.5 py-2.5">Player</th>
                          <th className="px-3.5 py-2.5 text-right">Maple Leaf&apos;s</th>
                          <th className="px-3.5 py-2.5 text-right">Amount</th>
                          <th className="px-3.5 py-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-900/10 dark:divide-white/10">
                        {payments.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-8 text-center text-slate-500 dark:text-[#A5A09B]">
                              No payment records match your filter.
                            </td>
                          </tr>
                        ) : (
                          payments.map((p) => {
                            const selected = selectedPayment?.id === p.id;
                            return (
                              <tr
                                key={p.id}
                                onClick={() => {
                                  setSelectedPayment(p);
                                  setPaymentNoteDraft(p.notes ?? '');
                                }}
                                className={`cursor-pointer transition-colors ${
                                  selected
                                    ? 'bg-[#FFF3EC] dark:bg-[#19191D]'
                                    : 'hover:bg-slate-50 dark:hover:bg-[#202024]/60'
                                }`}
                              >
                                <td className="px-3.5 py-2.5">
                                  <p className="font-mono font-semibold text-slate-950 dark:text-white">
                                    {p.id}
                                  </p>
                                  <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                                    {p.provider} · {new Date(p.createdAtIso).toLocaleDateString()}
                                  </p>
                                </td>
                                <td className="px-3.5 py-2.5">
                                  <p className="font-semibold text-slate-950 dark:text-white">
                                    {p.playerHandle}
                                  </p>
                                  <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                                    {p.bundleName}
                                  </p>
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-mono font-bold tabular-nums text-[#E25303] dark:text-[#F09A5A]">
                                  {p.shardsAmount.toLocaleString()}
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-950 dark:text-white">
                                  {formatPaymentAmount(p)}
                                </td>
                                <td className="px-3.5 py-2.5 font-mono text-[11px] font-semibold uppercase text-slate-700 dark:text-[#D2CCC6]">
                                  {p.status}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Payment Detail Inspector */}
                  <div className="rounded-xl border border-slate-900/10 bg-white/95 p-5 xl:col-span-5 dark:border-white/12 dark:bg-[#19191D]/90">
                    {!selectedPayment ? (
                      <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                        Select a payment record to view full details, external transaction IDs, payer
                        email, and manage refund/completion status.
                      </p>
                    ) : (
                      <div className="space-y-4">
                        <div className="border-b border-slate-900/10 pb-3 dark:border-white/10">
                          <p className="font-mono text-xs font-bold text-[#E25303] dark:text-[#F09A5A]">
                            {selectedPayment.id}
                          </p>
                          <h2 className="mt-0.5 font-display text-lg font-bold text-slate-950 dark:text-white">
                            {selectedPayment.bundleName}
                          </h2>
                        </div>

                        <dl className="grid grid-cols-2 gap-3 text-xs">
                          <div>
                            <dt className="text-slate-500 dark:text-[#A5A09B]">Player Handle</dt>
                            <dd className="font-semibold text-slate-950 dark:text-white">
                              {selectedPayment.playerHandle}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#A5A09B]">Player User ID</dt>
                            <dd className="font-mono text-[11px] text-slate-800 dark:text-[#D2CCC6]">
                              {selectedPayment.userId ?? '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#A5A09B]">Player Email</dt>
                            <dd className="break-all text-slate-800 dark:text-[#D2CCC6]">
                              {selectedPayment.playerEmail ?? '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#A5A09B]">Payer Email</dt>
                            <dd className="break-all text-slate-800 dark:text-[#D2CCC6]">
                              {selectedPayment.payerEmail ?? '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#A5A09B]">Amount</dt>
                            <dd className="font-mono font-bold tabular-nums text-slate-950 dark:text-white">
                              {formatPaymentAmount(selectedPayment)}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#A5A09B]">Maple Leaf&apos;s Allocation</dt>
                            <dd className="font-mono font-bold tabular-nums text-[#E25303] dark:text-[#F09A5A]">
                              {selectedPayment.shardsAmount.toLocaleString()} (
                              {selectedPayment.shardsCredited ? 'credited' : 'not credited'})
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#A5A09B]">Provider / Method</dt>
                            <dd className="text-slate-800 dark:text-[#D2CCC6]">
                              {selectedPayment.provider} / {selectedPayment.paymentMethod ?? '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#A5A09B]">External Tx ID</dt>
                            <dd className="font-mono text-[11px] break-all text-slate-800 dark:text-[#D2CCC6]">
                              {selectedPayment.providerTxId ?? '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#A5A09B]">Verification Source</dt>
                            <dd className="font-mono text-[11px] font-bold text-slate-950 dark:text-white">
                              {selectedPayment.verificationSource ?? 'staff_manual'} ·{' '}
                              {selectedPayment.deliveryStatus ?? 'pending'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#A5A09B]">Reviewed By</dt>
                            <dd className="font-mono text-[11px] text-slate-800 dark:text-[#D2CCC6]">
                              {selectedPayment.reviewedByUserId ?? '—'}
                            </dd>
                          </div>
                          {selectedPayment.tebexPackageId && (
                            <div>
                              <dt className="text-slate-500 dark:text-[#A5A09B]">Tebex Package ID</dt>
                              <dd className="font-mono text-[11px] text-slate-800 dark:text-[#D2CCC6]">
                                {selectedPayment.tebexPackageId}
                              </dd>
                            </div>
                          )}
                          {selectedPayment.tebexBasketIdent && (
                            <div>
                              <dt className="text-slate-500 dark:text-[#A5A09B]">Basket Ident</dt>
                              <dd className="font-mono text-[11px] break-all text-slate-800 dark:text-[#D2CCC6]">
                                {selectedPayment.tebexBasketIdent}
                              </dd>
                            </div>
                          )}
                          {selectedPayment.tebexRecurringReference && (
                            <div>
                              <dt className="text-slate-500 dark:text-[#A5A09B]">Recurring Ref</dt>
                              <dd className="font-mono text-[11px] break-all text-slate-800 dark:text-[#D2CCC6]">
                                {selectedPayment.tebexRecurringReference}
                              </dd>
                            </div>
                          )}
                          <div>
                            <dt className="text-slate-500 dark:text-[#A5A09B]">Created</dt>
                            <dd className="font-mono text-[11px] text-slate-800 dark:text-[#D2CCC6]">
                              {new Date(selectedPayment.createdAtIso).toLocaleString()}
                            </dd>
                          </div>
                        </dl>

                        <div>
                          <label
                            htmlFor="payment-notes-edit"
                            className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
                          >
                            Internal Staff Notes
                          </label>
                          <textarea
                            id="payment-notes-edit"
                            rows={2}
                            value={paymentNoteDraft}
                            onChange={(e) => setPaymentNoteDraft(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                          />
                        </div>

                        {selectedPayment.verificationSource === 'tebex_webhook' ? (
                          <div className="space-y-2 rounded-lg border border-emerald-500/25 bg-emerald-50/70 p-3 text-[11px] text-emerald-900 dark:border-emerald-400/25 dark:bg-emerald-950/35 dark:text-emerald-200">
                            <p className="font-semibold">
                              Verified via signed Tebex webhook — payment status updates automatically from Tebex refunds/disputes.
                            </p>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleUpdatePaymentStatus(selectedPayment.id, selectedPayment.status)
                              }
                              className="rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-white dark:text-black"
                            >
                              Save Notes Only
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {(
                              ['pending', 'completed', 'refunded', 'disputed', 'failed'] as PaymentStatus[]
                            ).map((st) => (
                              <button
                                key={st}
                                type="button"
                                disabled={busy}
                                onClick={() => void handleUpdatePaymentStatus(selectedPayment.id, st)}
                                className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold uppercase transition-colors ${
                                  selectedPayment.status === st
                                    ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                                    : 'border border-slate-900/12 bg-slate-100 text-slate-700 hover:bg-slate-200 dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6]'
                                }`}
                              >
                                {st}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {section === 'webhooks' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="relative min-w-[240px] flex-1 max-w-sm">
                    <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={webhookSearch}
                      onChange={(e) => setWebhookSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void loadWebhookEvents();
                      }}
                      placeholder="Filter webhook ID, event type, tx..."
                      className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadWebhookEvents()}
                    className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                  >
                    Filter Webhooks
                  </button>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-900/10 bg-white/95 dark:border-white/12 dark:bg-[#19191D]/90">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-900/10 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:text-[#A5A09B]">
                      <tr>
                        <th className="px-3.5 py-2.5">Received</th>
                        <th className="px-3.5 py-2.5">Webhook ID / Event</th>
                        <th className="px-3.5 py-2.5">Transaction / Basket</th>
                        <th className="px-3.5 py-2.5">Sig</th>
                        <th className="px-3.5 py-2.5">Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-900/10 dark:divide-white/10">
                      {webhookEvents.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-8 text-center text-slate-500 dark:text-[#A5A09B]">
                            No Tebex webhook deliveries recorded yet.
                          </td>
                        </tr>
                      ) : (
                        webhookEvents.map((ev) => (
                          <tr key={ev.id} className="hover:bg-slate-50 dark:hover:bg-[#202024]/50">
                            <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11px] text-slate-600 dark:text-[#A5A09B]">
                              {new Date(ev.receivedAtIso).toLocaleString()}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <p className="font-mono font-semibold text-slate-950 dark:text-white">
                                {ev.eventType}
                              </p>
                              <p className="font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                                {ev.id}
                              </p>
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-700 dark:text-[#D2CCC6]">
                              <p>{ev.tebexTransactionId ?? ev.tebexRecurringReference ?? '—'}</p>
                              <p className="text-slate-500 dark:text-[#A5A09B]">
                                {ev.tebexBasketIdent ?? ev.userId ?? '—'}
                              </p>
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-[11px] font-bold">
                              {ev.signatureValid ? 'VALID' : 'INVALID'}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <p className="font-mono text-[11px] font-semibold uppercase text-[#E25303] dark:text-[#F09A5A]">
                                {ev.processingStatus}
                              </p>
                              {ev.errorMessage && (
                                <p className="mt-0.5 text-[11px] text-rose-700 dark:text-rose-300">
                                  {ev.errorMessage}
                                </p>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {section === 'financial' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="relative min-w-[240px] flex-1 max-w-sm">
                    <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={financialSearch}
                      onChange={(e) => setFinancialSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void loadFinancialLogs();
                      }}
                      placeholder="Filter event, source, user, product, tx..."
                      className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadFinancialLogs()}
                    className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                  >
                    Filter Financial Logs
                  </button>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-900/10 bg-white/95 dark:border-white/12 dark:bg-[#19191D]/90">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-900/10 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:text-[#A5A09B]">
                      <tr>
                        <th className="px-3.5 py-2.5">Timestamp</th>
                        <th className="px-3.5 py-2.5">Event / Source</th>
                        <th className="px-3.5 py-2.5">Product / User</th>
                        <th className="px-3.5 py-2.5">Tx / Webhook</th>
                        <th className="px-3.5 py-2.5 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-900/10 dark:divide-white/10">
                      {financialLogs.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-8 text-center text-slate-500 dark:text-[#A5A09B]">
                            No financial audit events recorded yet.
                          </td>
                        </tr>
                      ) : (
                        financialLogs.map((log) => (
                          <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-[#202024]/50">
                            <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11px] text-slate-600 dark:text-[#A5A09B]">
                              {new Date(log.createdAtIso).toLocaleString()}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <p className="font-mono font-semibold text-[#E25303] dark:text-[#F09A5A]">
                                {log.eventType}
                              </p>
                              <p className="font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                                {log.source} ({log.actorType})
                              </p>
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-800 dark:text-[#D2CCC6]">
                              <p>{log.productId ?? '—'}</p>
                              <p className="text-slate-500 dark:text-[#A5A09B]">
                                {log.userId ?? '—'}
                              </p>
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-700 dark:text-[#D2CCC6]">
                              <p>{log.tebexTransactionId ?? log.paymentRecordId ?? '—'}</p>
                              <p className="text-slate-500 dark:text-[#A5A09B]">
                                {log.tebexWebhookId ?? '—'}
                              </p>
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono font-bold tabular-nums text-slate-950 dark:text-white">
                              {log.currency === 'NONE' || log.amountCents === 0
                                ? '—'
                                : formatMoney(log.amountCents, log.currency)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {section === 'players' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-[220px] flex-1 max-w-xs">
                    <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={playerSearch}
                      onChange={(e) => setPlayerSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void loadPlayers();
                      }}
                      placeholder="Search handle, email, Discord, MC..."
                      className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                    />
                  </div>
                  <MapleSelect
                    size="sm"
                    aria-label="Filter players by status"
                    value={playerStatusFilter}
                    onChange={setPlayerStatusFilter}
                    className="min-w-[9rem]"
                    options={[
                      {value: 'all', label: 'All statuses'},
                      {value: 'active', label: 'Active'},
                      {value: 'suspended', label: 'Suspended'},
                      {value: 'banned', label: 'Banned'},
                    ]}
                  />
                  <button
                    type="button"
                    onClick={() => void loadPlayers()}
                    className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                  >
                    Filter
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                  <div className="overflow-x-auto rounded-xl border border-slate-900/10 bg-white/95 xl:col-span-7 dark:border-white/12 dark:bg-[#19191D]/90">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-900/10 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:text-[#A5A09B]">
                        <tr>
                          <th className="px-3.5 py-2.5">Player</th>
                          <th className="px-3.5 py-2.5">Links</th>
                          <th className="px-3.5 py-2.5 text-right">Maple Leaf&apos;s</th>
                          <th className="px-3.5 py-2.5">Role / Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-900/10 dark:divide-white/10">
                        {players.map((pl) => (
                          <tr
                            key={pl.id}
                            onClick={() => void openPlayerDetail(pl.id)}
                            className={`cursor-pointer transition-colors ${
                              selectedPlayer?.id === pl.id
                                ? 'bg-[#FFF3EC] dark:bg-[#19191D]'
                                : 'hover:bg-slate-50 dark:hover:bg-[#202024]/60'
                            }`}
                          >
                            <td className="px-3.5 py-2.5">
                              <p className="inline-flex items-center gap-1.5 font-semibold text-slate-950 dark:text-white">
                                <span>{pl.minecraftUsername ?? pl.handle}</span>
                                <MapleAccountIcon
                                  isMaplePlus={Boolean(pl.maplePlus || pl.maplePlusActive)}
                                  sizeClassName="h-4 w-4"
                                />
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                                {pl.minecraftUsername ? `${pl.handle} · ` : ''}
                                {pl.email ?? 'Microsoft OAuth'}
                              </p>
                            </td>
                            <td className="px-3.5 py-2.5 text-[11px] text-slate-600 dark:text-[#A5A09B]">
                              <p>MC: {pl.minecraftUsername ?? '—'}</p>
                              <p>DC: {pl.discordUsername ?? '—'}</p>
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono font-bold tabular-nums text-[#E25303] dark:text-[#F09A5A]">
                              {pl.shardsBalance.toLocaleString()}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-[11px] uppercase text-slate-700 dark:text-[#D2CCC6]">
                              {pl.role} · {pl.accountStatus}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Player Detail Inspector */}
                  <div className="rounded-xl border border-slate-900/10 bg-white/95 p-5 xl:col-span-5 dark:border-white/12 dark:bg-[#19191D]/90">
                    {!selectedPlayer ? (
                      <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                        Select a player to view linked Discord/Minecraft profiles, moderate status,
                        toggle beta access, manage Maple+, adjust Maple Leaf&apos;s, or revoke
                        sessions.
                      </p>
                    ) : (
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-900/10 pb-3 dark:border-white/10">
                          <div>
                            <h2 className="flex items-center gap-1.5 font-display text-lg font-bold text-slate-950 dark:text-white">
                              <span>
                                {selectedPlayer.minecraftUsername ?? selectedPlayer.handle}
                              </span>
                              <MapleAccountIcon
                                isMaplePlus={Boolean(
                                  selectedPlayer.maplePlus || selectedPlayer.maplePlusActive,
                                )}
                                sizeClassName="h-5 w-5"
                              />
                            </h2>
                            <p className="font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                              {selectedPlayer.handle} · {selectedPlayer.id} ·{' '}
                              {selectedPlayer.activeSessionsCount} active sessions
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setSection('punishments');
                                openNewPunishmentModal({
                                  userId: selectedPlayer.id,
                                  handle: selectedPlayer.handle,
                                  email: selectedPlayer.email,
                                  accountStatus: selectedPlayer.accountStatus,
                                  discordId: selectedPlayer.discordUserId,
                                  discordUsername: selectedPlayer.discordUsername,
                                  minecraftUuid: selectedPlayer.minecraftUuid,
                                  minecraftUsername: selectedPlayer.minecraftUsername,
                                  priorPunishmentsCount: 0,
                                });
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#E25303] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#C74602] dark:bg-white dark:text-black"
                            >
                              <Gavel className="h-3 w-3" />
                              <span>Punish</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRevokePlayerSessions()}
                              className="rounded-lg border border-red-500/30 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-300"
                            >
                              Revoke Sessions
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5">
                          {(['active', 'suspended', 'banned'] as MapleAccountStatus[]).map((st) => (
                            <button
                              key={st}
                              type="button"
                              disabled={busy}
                              onClick={() => void handleUpdatePlayer({accountStatus: st})}
                              className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold uppercase ${
                                selectedPlayer.accountStatus === st
                                  ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                                  : 'border border-slate-900/12 bg-slate-100 text-slate-700 dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6]'
                              }`}
                            >
                              {st}
                            </button>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-900/10 bg-slate-50 p-3 text-xs dark:border-white/10 dark:bg-[#141416]">
                          <div>
                            <p className="font-bold text-slate-950 dark:text-white">Beta Access</p>
                            <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                              {selectedPlayer.betaAccess ? 'Authorized Beta Tester' : 'Standard Player'}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleUpdatePlayer({betaAccess: !selectedPlayer.betaAccess})
                            }
                            className="rounded-lg border border-slate-900/15 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                          >
                            {selectedPlayer.betaAccess ? 'Revoke Beta' : 'Grant Beta'}
                          </button>
                        </div>

                        {account.role === 'admin' && (
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                              Staff Role
                            </label>
                            <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                              {(['player', 'moderator', 'staff', 'admin'] as MapleUserRole[]).map(
                                (r) => (
                                  <button
                                    key={r}
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleUpdatePlayer({role: r})}
                                    className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold uppercase ${
                                      selectedPlayer.role === r
                                        ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                                        : 'border border-slate-900/12 bg-slate-100 text-slate-700 dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6]'
                                    }`}
                                  >
                                    {r}
                                  </button>
                                ),
                              )}
                            </div>
                          </div>
                        )}

                        <div className="rounded-lg border border-amber-500/25 bg-amber-50/70 p-3 text-xs dark:border-amber-400/25 dark:bg-[#251203]">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <p className="flex items-center gap-1.5 font-bold text-slate-950 dark:text-white">
                                <Crown className="h-3.5 w-3.5 text-amber-600 dark:text-amber-300" />
                                <span>Maple+ Membership</span>
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-[#A5A09B]">
                                {(selectedPlayer.maplePlus || selectedPlayer.maplePlusActive) &&
                                selectedPlayer.maplePlusExpiresAtIso
                                  ? `Active (${selectedPlayer.maplePlusPlanId?.toUpperCase() ?? 'PLUS'}) until ${new Date(selectedPlayer.maplePlusExpiresAtIso).toLocaleDateString()}`
                                  : 'Not subscribed'}
                              </p>
                            </div>
                          </div>
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleUpdatePlayer({maplePlusAction: 'grant_3m'})}
                              className="rounded-lg border border-amber-600/30 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-400/30 dark:bg-[#202024] dark:text-amber-200"
                            >
                              Grant 3M
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleUpdatePlayer({maplePlusAction: 'grant_6m'})}
                              className="rounded-lg border border-amber-600/30 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-400/30 dark:bg-[#202024] dark:text-amber-200"
                            >
                              Grant 6M
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleUpdatePlayer({maplePlusAction: 'grant_12m'})}
                              className="rounded-lg border border-amber-600/30 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-400/30 dark:bg-[#202024] dark:text-amber-200"
                            >
                              Grant 12M
                            </button>
                            {(selectedPlayer.maplePlus || selectedPlayer.maplePlusActive) && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleUpdatePlayer({maplePlusAction: 'revoke'})}
                                className="rounded-lg border border-red-500/30 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50 dark:bg-red-950/40 dark:text-red-300"
                              >
                                Revoke
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="rounded-lg border border-slate-900/10 bg-slate-50 p-3 text-xs dark:border-white/10 dark:bg-[#141416]">
                          <p className="flex items-center gap-1.5 font-bold text-slate-950 dark:text-white">
                            <Coins className="h-3.5 w-3.5 text-[#E25303] dark:text-[#F09A5A]" />
                            <span>
                              Adjust Maple Leaf&apos;s (Current: {selectedPlayer.shardsBalance.toLocaleString()})
                            </span>
                          </p>
                          <div className="mt-2 flex flex-col gap-2">
                            <input
                              type="number"
                              value={shardsDeltaInput}
                              onChange={(e) => setShardsDeltaInput(e.target.value)}
                              placeholder="Delta (e.g. 500 or -250)"
                              className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                            />
                            <input
                              type="text"
                              value={shardsReasonInput}
                              onChange={(e) => setShardsReasonInput(e.target.value)}
                              placeholder="Reason logged to payment ledger"
                              className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-950 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                            />
                            <button
                              type="button"
                              disabled={busy || !shardsDeltaInput}
                              onClick={() =>
                                void handleUpdatePlayer({
                                  shardsDelta: Number.parseInt(shardsDeltaInput, 10) || 0,
                                  shardsReason: shardsReasonInput,
                                })
                              }
                              className="rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-black"
                            >
                              Apply Balance Change
                            </button>
                          </div>

                          <div className="mt-3 border-t border-slate-900/10 pt-3 dark:border-white/10">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="font-bold text-red-700 dark:text-red-300">
                                  Reset Balance to Zero
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                                  Current balance:{' '}
                                  <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                                    {selectedPlayer.shardsBalance.toLocaleString()} Maple Leaf&apos;s
                                  </span>
                                </p>
                              </div>
                              <button
                                ref={clearTriggerRef}
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setClearReasonInput('');
                                  setClearModalOpen(true);
                                }}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/35 bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50 dark:bg-red-500 dark:hover:bg-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Clear All Maple Leaf&apos;s</span>
                              </button>
                            </div>
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor="player-staff-note"
                            className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
                          >
                            Internal Moderation Note
                          </label>
                          <div className="mt-1 flex gap-2">
                            <input
                              id="player-staff-note"
                              value={playerNoteDraft}
                              onChange={(e) => setPlayerNoteDraft(e.target.value)}
                              placeholder="Internal staff note..."
                              className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleUpdatePlayer({staffNote: playerNoteDraft})}
                              className="shrink-0 rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 dark:border-white/15 dark:bg-[#202024] dark:text-white"
                            >
                              Save Note
                            </button>
                          </div>
                        </div>

                        {selectedPlayer.auditLogs.length > 0 && (
                          <div className="border-t border-slate-900/10 pt-3 dark:border-white/10">
                            <p className="text-xs font-bold text-slate-950 dark:text-white">
                              Recent Balance Audit History
                            </p>
                            <ul className="mt-2 space-y-1.5 text-[11px]">
                              {selectedPlayer.auditLogs.slice(0, 5).map((log) => (
                                <li
                                  key={log.id}
                                  className="rounded-lg border border-slate-900/10 bg-slate-50 px-2.5 py-2 dark:border-white/10 dark:bg-[#141416]"
                                >
                                  <div className="flex items-center justify-between gap-2 font-mono">
                                    <span className="font-semibold text-red-700 dark:text-red-300">
                                      -{log.amountRemoved.toLocaleString()} Maple Leaf&apos;s ({log.previousBalance.toLocaleString()} → {log.newBalance.toLocaleString()})
                                    </span>
                                    <span className="text-slate-500 dark:text-[#A5A09B]">
                                      by {log.actorHandle}
                                    </span>
                                  </div>
                                  <p className="mt-0.5 text-slate-600 dark:text-[#A5A09B]">
                                    {log.reason ?? 'No reason provided'} ·{' '}
                                    {new Date(log.createdAtIso).toLocaleString()}
                                  </p>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {account.role === 'admin' && selectedPlayer.id !== account.id && (
                          <div className="rounded-lg border border-red-500/30 bg-red-50/70 p-3 text-xs dark:border-red-400/30 dark:bg-red-950/35">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="font-bold text-red-700 dark:text-red-300">
                                  Delete Account
                                </p>
                                <p className="text-[11px] text-red-900/80 dark:text-red-200/80">
                                  Permanently removes {selectedPlayer.handle}, sessions, and links.
                                </p>
                              </div>
                              <button
                                ref={deleteTriggerRef}
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setDeleteConfirmInput('');
                                  setDeleteReasonInput('');
                                  setDeleteModalOpen(true);
                                }}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50 dark:bg-red-500 dark:hover:bg-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Delete Account</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {section === 'punishments' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-900/10 bg-white/95 px-4 py-3 dark:border-white/12 dark:bg-[#19191D]/90">
                  <div>
                    <h2 className="flex items-center gap-2 font-display text-sm font-extrabold text-slate-950 dark:text-white">
                      <ShieldAlert className="h-4 w-4 text-[#E25303] dark:text-[#F09A5A]" />
                      <span>Cross-Platform Linked Punishments</span>
                    </h2>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                      Unified punishments synced across Discord, Maple Client, and Website accounts.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openNewPunishmentModal()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-white dark:text-black"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>New Punishment</span>
                  </button>
                </div>

                {/* Filters Bar */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-[200px] flex-1 max-w-xs">
                    <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={punishmentSearch}
                      onChange={(e) => setPunishmentSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void loadPunishments();
                      }}
                      placeholder="Search PUN-1, handle, Discord ID, MC..."
                      className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                    />
                  </div>
                  <MapleSelect
                    size="sm"
                    aria-label="Filter punishments by platform"
                    value={punishmentPlatformFilter}
                    onChange={setPunishmentPlatformFilter}
                    className="min-w-[8.5rem]"
                    options={[
                      {value: 'all', label: 'All platforms'},
                      {value: 'discord', label: 'Discord'},
                      {value: 'client', label: 'Maple Client'},
                      {value: 'website', label: 'Website'},
                    ]}
                  />
                  <MapleSelect
                    size="sm"
                    aria-label="Filter punishments by type"
                    value={punishmentTypeFilter}
                    onChange={setPunishmentTypeFilter}
                    className="min-w-[9rem]"
                    options={[
                      {value: 'all', label: 'All types'},
                      {value: 'warning', label: 'Warning'},
                      {value: 'mute', label: 'Mute'},
                      {value: 'kick', label: 'Kick'},
                      {value: 'temp_ban', label: 'Temp Ban'},
                      {value: 'perm_ban', label: 'Perm Ban'},
                    ]}
                  />
                  <MapleSelect
                    size="sm"
                    aria-label="Filter punishments by status"
                    value={punishmentStatusFilter}
                    onChange={setPunishmentStatusFilter}
                    className="min-w-[8.5rem]"
                    options={[
                      {value: 'all', label: 'All statuses'},
                      {value: 'active', label: 'Active'},
                      {value: 'expired', label: 'Expired'},
                      {value: 'revoked', label: 'Revoked'},
                      {value: 'appealed', label: 'Appealed'},
                    ]}
                  />
                  <button
                    type="button"
                    onClick={() => void loadPunishments()}
                    className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                  >
                    Filter
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                  {/* Punishments Table */}
                  <div className="overflow-x-auto rounded-xl border border-slate-900/10 bg-white/95 xl:col-span-7 dark:border-white/12 dark:bg-[#19191D]/90">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-900/10 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:text-[#A5A09B]">
                        <tr>
                          <th className="px-3.5 py-2.5">Code / Platform</th>
                          <th className="px-3.5 py-2.5">Target</th>
                          <th className="px-3.5 py-2.5">Type &amp; Reason</th>
                          <th className="px-3.5 py-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-900/10 dark:divide-white/10">
                        {punishments.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="px-4 py-8 text-center text-slate-500 dark:text-[#A5A09B]">
                              No punishments match your filters.
                            </td>
                          </tr>
                        ) : (
                          punishments.map((pun) => {
                            const selected = selectedPunishment?.id === pun.id;
                            const targetLabel =
                              pun.targetHandle ??
                              pun.targetMinecraftUsername ??
                              pun.targetDiscordUsername ??
                              pun.targetDiscordId ??
                              pun.targetMinecraftUuid ??
                              pun.targetEmail ??
                              'Unknown';
                            return (
                              <tr
                                key={pun.id}
                                onClick={() => void openPunishmentDetail(pun.id)}
                                className={`cursor-pointer transition-colors ${
                                  selected
                                    ? 'bg-[#FFF3EC] dark:bg-[#241309]'
                                    : 'hover:bg-slate-50 dark:hover:bg-[#202024]/60'
                                }`}
                              >
                                <td className="px-3.5 py-2.5">
                                  <p className="font-mono font-bold text-[#E25303] dark:text-[#F09A5A]">
                                    {pun.punishmentCode}
                                  </p>
                                  <p className="mt-0.5 text-[11px] font-semibold text-slate-700 dark:text-[#D2CCC6]">
                                    {PUNISHMENT_PLATFORM_LABELS[pun.platform]}
                                    {typeof pun.linkedRecordsCount === 'number' &&
                                      pun.linkedRecordsCount > 1 && (
                                        <span className="ml-1.5 inline-flex items-center gap-0.5 font-mono text-[10px] text-amber-700 dark:text-amber-300">
                                          <Link2 className="h-3 w-3" />
                                          {pun.linkedRecordsCount} linked
                                        </span>
                                      )}
                                  </p>
                                </td>
                                <td className="px-3.5 py-2.5">
                                  <p className="font-semibold text-slate-950 dark:text-white">
                                    {targetLabel}
                                  </p>
                                  <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                                    by {pun.issuedByHandle} ·{' '}
                                    {new Date(pun.createdAtIso).toLocaleDateString()}
                                  </p>
                                </td>
                                <td className="px-3.5 py-2.5">
                                  <p className="font-semibold text-slate-950 dark:text-white">
                                    {PUNISHMENT_TYPE_LABELS[pun.punishmentType]}
                                  </p>
                                  <p className="line-clamp-1 max-w-[14rem] text-[11px] text-slate-500 dark:text-[#A5A09B]">
                                    {pun.reasons[0] ?? pun.reasonText}
                                  </p>
                                </td>
                                <td className="px-3.5 py-2.5">
                                  <span
                                    className={`inline-block rounded-md px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                                      pun.status === 'active'
                                        ? 'bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300'
                                        : pun.status === 'revoked' || pun.status === 'appealed'
                                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                                          : 'bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-[#A5A09B]'
                                    }`}
                                  >
                                    {pun.status}
                                  </span>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Punishment Detail Drawer */}
                  <div className="rounded-xl border border-slate-900/10 bg-white/95 p-5 xl:col-span-5 dark:border-white/12 dark:bg-[#19191D]/90">
                    {!selectedPunishment ? (
                      <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                        Select a punishment record to inspect cross-platform links, attach
                        evidence screenshots or logs, or revoke/appeal the moderation action.
                      </p>
                    ) : (
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-900/10 pb-3 dark:border-white/10">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-bold text-[#E25303] dark:text-[#F09A5A]">
                                {selectedPunishment.punishmentCode}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-700 dark:bg-white/10 dark:text-[#D2CCC6]">
                                {PUNISHMENT_PLATFORM_LABELS[selectedPunishment.platform]}
                              </span>
                            </div>
                            <h3 className="mt-1 font-display text-base font-bold text-slate-950 dark:text-white">
                              {PUNISHMENT_TYPE_LABELS[selectedPunishment.punishmentType]}
                            </h3>
                            <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                              Issued by {selectedPunishment.issuedByHandle} ·{' '}
                              {new Date(selectedPunishment.createdAtIso).toLocaleString()}
                            </p>
                          </div>
                          <span
                            className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                              selectedPunishment.status === 'active'
                                ? 'bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300'
                                : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                            }`}
                          >
                            {selectedPunishment.status}
                          </span>
                        </div>

                        {/* Cross-Platform Identity Snapshot */}
                        <dl className="grid grid-cols-2 gap-2.5 rounded-lg border border-slate-900/10 bg-slate-50 p-3 text-[11px] dark:border-white/10 dark:bg-[#141416]">
                          <div>
                            <dt className="text-slate-500 dark:text-[#A5A09B]">Maple Handle</dt>
                            <dd className="font-semibold text-slate-950 dark:text-white">
                              {selectedPunishment.targetHandle ?? '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#A5A09B]">Discord</dt>
                            <dd className="font-mono text-slate-800 dark:text-[#D2CCC6]">
                              {selectedPunishment.targetDiscordUsername ??
                                selectedPunishment.targetDiscordId ??
                                '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#A5A09B]">Minecraft</dt>
                            <dd className="font-mono text-slate-800 dark:text-[#D2CCC6]">
                              {selectedPunishment.targetMinecraftUsername ??
                                selectedPunishment.targetMinecraftUuid ??
                                '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#A5A09B]">Duration / Expiry</dt>
                            <dd className="font-mono text-slate-800 dark:text-[#D2CCC6]">
                              {selectedPunishment.expiresAtIso
                                ? `${selectedPunishment.durationMinutes}m (until ${new Date(
                                    selectedPunishment.expiresAtIso,
                                  ).toLocaleDateString()})`
                                : selectedPunishment.punishmentType === 'perm_ban'
                                  ? 'Permanent'
                                  : 'Instant / Notice'}
                            </dd>
                          </div>
                        </dl>

                        {/* Reasons */}
                        <div className="space-y-1.5 text-xs">
                          <p className="font-bold text-slate-950 dark:text-white">Reasons</p>
                          {selectedPunishment.reasons.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {selectedPunishment.reasons.map((r) => (
                                <span
                                  key={r}
                                  className="rounded-md border border-[#E25303]/25 bg-[#FFF3EC] px-2 py-0.5 text-[11px] font-semibold text-[#C74602] dark:border-[#E47735]/30 dark:bg-[#2A1407] dark:text-[#F09A5A]"
                                >
                                  {r}
                                </span>
                              ))}
                            </div>
                          )}
                          {selectedPunishment.reasonText && (
                            <p className="rounded-lg border border-slate-900/10 bg-slate-50 p-2.5 text-xs whitespace-pre-wrap text-slate-800 dark:border-white/10 dark:bg-[#141416] dark:text-[#D2CCC6]">
                              {selectedPunishment.reasonText}
                            </p>
                          )}
                        </div>

                        {/* Linked Cross-Platform Records */}
                        <div className="space-y-2 border-t border-slate-900/10 pt-3 dark:border-white/10">
                          <p className="flex items-center gap-1.5 text-xs font-bold text-slate-950 dark:text-white">
                            <Link2 className="h-3.5 w-3.5 text-[#E25303] dark:text-[#F09A5A]" />
                            <span>
                              Linked Across Discord, Client &amp; Website ({linkedPunishments.length})
                            </span>
                          </p>
                          <div className="space-y-1.5">
                            {linkedPunishments.map((lnk) => (
                              <button
                                key={lnk.id}
                                type="button"
                                onClick={() => void openPunishmentDetail(lnk.id)}
                                className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-left text-[11px] transition-colors ${
                                  lnk.id === selectedPunishment.id
                                    ? 'border-[#E25303]/45 bg-[#FFF3EC] dark:border-[#F09A5A]/45 dark:bg-[#2A1407]'
                                    : 'border-slate-900/10 bg-slate-50 hover:bg-slate-100 dark:border-white/10 dark:bg-[#141416] dark:hover:bg-[#202024]'
                                }`}
                              >
                                <span className="font-mono font-semibold text-slate-950 dark:text-white">
                                  {lnk.punishmentCode} · {PUNISHMENT_PLATFORM_LABELS[lnk.platform]} ·{' '}
                                  {PUNISHMENT_TYPE_LABELS[lnk.punishmentType]}
                                </span>
                                <span className="font-mono uppercase text-slate-500 dark:text-[#A5A09B]">
                                  {lnk.status}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Evidences */}
                        <div className="space-y-2 border-t border-slate-900/10 pt-3 dark:border-white/10">
                          <p className="flex items-center gap-1.5 text-xs font-bold text-slate-950 dark:text-white">
                            <Paperclip className="h-3.5 w-3.5 text-[#E25303] dark:text-[#F09A5A]" />
                            <span>Evidence ({selectedPunishment.evidences.length})</span>
                          </p>
                          {selectedPunishment.evidences.length === 0 ? (
                            <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                              No evidence attached yet.
                            </p>
                          ) : (
                            <ul className="space-y-2">
                              {selectedPunishment.evidences.map((ev) => (
                                <li
                                  key={ev.id}
                                  className="rounded-lg border border-slate-900/10 bg-slate-50 p-2.5 text-[11px] dark:border-white/10 dark:bg-[#141416]"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold text-slate-950 dark:text-white">
                                      [{ev.evidenceType.toUpperCase()}] {ev.title}
                                    </span>
                                    <span className="text-slate-500 dark:text-[#A5A09B]">
                                      by {ev.addedByHandle}
                                    </span>
                                  </div>
                                  {ev.evidenceType === 'image' && ev.downloadUrl && (
                                    <a
                                      href={ev.downloadUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="mt-2 block"
                                    >
                                      <img
                                        src={ev.downloadUrl}
                                        alt={ev.title}
                                        className="max-h-36 rounded border border-slate-900/10 object-contain dark:border-white/10"
                                      />
                                    </a>
                                  )}
                                  {ev.evidenceType === 'log' && ev.downloadUrl && (
                                    <a
                                      href={ev.downloadUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="mt-1 inline-flex items-center gap-1 font-mono font-semibold text-[#E25303] hover:underline dark:text-[#F09A5A]"
                                    >
                                      <FileText className="h-3 w-3" />
                                      <span>Download {ev.originalName ?? 'log.txt'}</span>
                                    </a>
                                  )}
                                  {ev.evidenceType === 'url' && ev.url && (
                                    <a
                                      href={ev.url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="mt-1 inline-flex items-center gap-1 break-all font-mono text-[#E25303] hover:underline dark:text-[#F09A5A]"
                                    >
                                      <ExternalLink className="h-3 w-3 shrink-0" />
                                      <span>{ev.url}</span>
                                    </a>
                                  )}
                                  {ev.note && (
                                    <p className="mt-1 whitespace-pre-wrap text-slate-700 dark:text-[#D2CCC6]">
                                      {ev.note}
                                    </p>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}

                          {/* Inline Attach Evidence Form */}
                          <form
                            onSubmit={(e) => void handleAttachEvidenceToPunishment(e)}
                            className="space-y-2 rounded-lg border border-slate-900/10 bg-slate-50/70 p-2.5 dark:border-white/10 dark:bg-[#141416]"
                          >
                            <p className="text-[11px] font-bold text-slate-800 dark:text-[#D2CCC6]">
                              + Attach Evidence
                            </p>
                            <div className="grid grid-cols-2 gap-2">
                              <MapleSelect
                                size="sm"
                                aria-label="Evidence type"
                                value={inlineEvType}
                                onChange={(val) => {
                                  setInlineEvType(val as 'image' | 'log' | 'url' | 'note');
                                  setInlineEvDataUrl('');
                                  setInlineEvFileName('');
                                }}
                                options={[
                                  {value: 'note', label: 'Staff Note'},
                                  {value: 'url', label: 'Evidence URL'},
                                  {value: 'image', label: 'Screenshot / Image'},
                                  {value: 'log', label: 'Log File (.log/.txt)'},
                                ]}
                              />
                              <input
                                type="text"
                                value={inlineEvTitle}
                                onChange={(e) => setInlineEvTitle(e.target.value)}
                                placeholder="Title / label"
                                className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-950 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                              />
                            </div>
                            {inlineEvType === 'note' && (
                              <textarea
                                rows={2}
                                value={inlineEvNote}
                                onChange={(e) => setInlineEvNote(e.target.value)}
                                placeholder="Add context, chat transcript excerpt, or staff note..."
                                className="w-full rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-950 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                              />
                            )}
                            {inlineEvType === 'url' && (
                              <input
                                type="url"
                                value={inlineEvUrl}
                                onChange={(e) => setInlineEvUrl(e.target.value)}
                                placeholder="https://..."
                                className="w-full rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-950 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                              />
                            )}
                            {(inlineEvType === 'image' || inlineEvType === 'log') && (
                              <input
                                type="file"
                                accept={
                                  inlineEvType === 'image'
                                    ? 'image/png,image/jpeg,image/webp,image/gif'
                                    : '.log,.txt,.json,text/plain'
                                }
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (!f) return;
                                  readEvidenceFile(
                                    f,
                                    inlineEvType,
                                    (dataUrl, name) => {
                                      setInlineEvDataUrl(dataUrl);
                                      setInlineEvFileName(name);
                                    },
                                    (err) => setActionFeedback({ok: false, text: err}),
                                  );
                                }}
                                className="block w-full text-[11px] text-slate-600 dark:text-[#A5A09B]"
                              />
                            )}
                            <button
                              type="submit"
                              disabled={busy}
                              className="rounded-lg border border-slate-900/15 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-900 hover:bg-slate-100 disabled:opacity-50 dark:border-white/15 dark:bg-[#202024] dark:text-white"
                            >
                              Save Evidence
                            </button>
                          </form>
                        </div>

                        {/* Revoke / Appeal */}
                        {selectedPunishment.status === 'active' ? (
                          <div className="space-y-2 border-t border-slate-900/10 pt-3 dark:border-white/10">
                            <p className="text-xs font-bold text-slate-950 dark:text-white">
                              Resolve / Revoke Punishment
                            </p>
                            <input
                              type="text"
                              value={revokeReasonDraft}
                              onChange={(e) => setRevokeReasonDraft(e.target.value)}
                              placeholder="Optional revocation / appeal note..."
                              className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                            />
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleUpdatePunishmentStatus(selectedPunishment.id, 'revoked')
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-50 px-3 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50 dark:bg-red-950/40 dark:text-red-300"
                              >
                                <Ban className="h-3 w-3" />
                                <span>Revoke Punishment</span>
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleUpdatePunishmentStatus(selectedPunishment.id, 'appealed')
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:bg-emerald-950/40 dark:text-emerald-300"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                <span>Mark Appealed</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          selectedPunishment.revokedReason && (
                            <div className="rounded-lg border border-emerald-500/25 bg-emerald-50/70 p-2.5 text-[11px] text-emerald-900 dark:border-emerald-400/25 dark:bg-emerald-950/35 dark:text-emerald-200">
                              <p className="font-semibold">
                                Marked {selectedPunishment.status} by{' '}
                                {selectedPunishment.revokedByHandle ?? 'Staff'}
                              </p>
                              <p className="mt-0.5">{selectedPunishment.revokedReason}</p>
                            </div>
                          )
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {section === 'support' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-900/10 bg-white/95 px-4 py-3 dark:border-white/12 dark:bg-[#19191D]/90">
                  <div>
                    <p className="text-xs font-bold text-slate-950 dark:text-white">
                      Maple Support Consoles
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                      Open the full Agent Workspace to handle conversations, internal notes, and SLAs, or configure roles &amp; automations in Support Admin.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => navigateSupport('agent')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
                    >
                      <FolderKanban className="h-3.5 w-3.5" />
                      <span>Open Agent Workspace</span>
                    </button>
                    {(supportAccess.isAdminPanelEligible || account.role === 'admin') && (
                      <button
                        type="button"
                        onClick={() => navigateSupport('admin')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6]"
                      >
                        <Settings2 className="h-3.5 w-3.5" />
                        <span>Open Support Admin</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-[220px] flex-1 max-w-xs">
                    <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={ticketSearch}
                      onChange={(e) => setTicketSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void loadTickets();
                      }}
                      placeholder="Search #1, email, subject..."
                      className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                    />
                  </div>
                  <MapleSelect
                    size="sm"
                    aria-label="Filter support tickets by status"
                    value={ticketStatusFilter}
                    onChange={setTicketStatusFilter}
                    className="min-w-[9rem]"
                    options={[
                      {value: 'all', label: 'All tickets'},
                      {value: 'open', label: 'Open'},
                      {value: 'in_progress', label: 'In Progress'},
                      {value: 'resolved', label: 'Resolved'},
                      {value: 'closed', label: 'Closed'},
                    ]}
                  />
                  <button
                    type="button"
                    onClick={() => void loadTickets()}
                    className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                  >
                    Filter
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                  <div className="overflow-x-auto rounded-xl border border-slate-900/10 bg-white/95 xl:col-span-6 dark:border-white/12 dark:bg-[#19191D]/90">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-900/10 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:text-[#A5A09B]">
                        <tr>
                          <th className="px-3.5 py-2.5">Ticket</th>
                          <th className="px-3.5 py-2.5">Requester</th>
                          <th className="px-3.5 py-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-900/10 dark:divide-white/10">
                        {tickets.length === 0 ? (
                          <tr>
                            <td colSpan={3} className="px-4 py-8 text-center text-slate-500 dark:text-[#A5A09B]">
                              No support tickets found.
                            </td>
                          </tr>
                        ) : (
                          tickets.map((t) => (
                            <tr
                              key={t.id}
                              onClick={() => {
                                setSelectedTicket(t);
                                setReplyNextStatus(t.status);
                              }}
                              className={`cursor-pointer transition-colors ${
                                selectedTicket?.id === t.id
                                  ? 'bg-[#FFF3EC] dark:bg-[#19191D]'
                                  : 'hover:bg-slate-50 dark:hover:bg-[#202024]/60'
                              }`}
                            >
                              <td className="px-3.5 py-2.5">
                                <p className="font-mono font-bold text-[#E25303] dark:text-[#F09A5A]">
                                  {t.ticketCode ?? t.id}
                                </p>
                                <p className="font-semibold text-slate-950 dark:text-white">
                                  {t.subject}
                                </p>
                              </td>
                              <td className="px-3.5 py-2.5">
                                <p className="text-slate-800 dark:text-[#D2CCC6]">{t.senderName}</p>
                                <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                                  {t.senderEmail}
                                </p>
                              </td>
                              <td className="px-3.5 py-2.5 font-mono text-[11px] font-semibold uppercase text-slate-700 dark:text-[#D2CCC6]">
                                {t.status}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Ticket Detail + SMTP Email Reply */}
                  <div className="rounded-xl border border-slate-900/10 bg-white/95 p-5 xl:col-span-6 dark:border-white/12 dark:bg-[#19191D]/90">
                    {!selectedTicket ? (
                      <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                        Select a support ticket to inspect the full message, update status, or send
                        an official Maple Support email reply.
                      </p>
                    ) : (
                      <div className="space-y-4">
                        <div className="border-b border-slate-900/10 pb-3 dark:border-white/10">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-bold text-[#E25303] dark:text-[#F09A5A]">
                              {selectedTicket.ticketCode ?? selectedTicket.id} · {selectedTicket.category}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {selectedTicket.emailDelivered ? 'Inbox delivered' : 'Queued'}
                            </span>
                          </div>
                          <h2 className="mt-1 font-display text-base font-bold text-slate-950 dark:text-white">
                            {selectedTicket.subject}
                          </h2>
                          <p className="mt-0.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                            From: {selectedTicket.senderName} ({selectedTicket.senderEmail})
                          </p>
                        </div>

                        <div className="rounded-lg border border-slate-900/10 bg-slate-50 p-3 text-xs leading-relaxed whitespace-pre-wrap text-slate-800 dark:border-white/10 dark:bg-[#141416] dark:text-[#D2CCC6]">
                          {selectedTicket.message}
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {(
                            ['open', 'in_progress', 'resolved', 'closed'] as SupportTicketStatus[]
                          ).map((st) => (
                            <button
                              key={st}
                              type="button"
                              disabled={busy}
                              onClick={() => void handleUpdateTicketStatus(selectedTicket.id, st)}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold uppercase ${
                                selectedTicket.status === st
                                  ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                                  : 'border border-slate-900/12 bg-slate-100 text-slate-700 dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6]'
                              }`}
                            >
                              {st.replace('_', ' ')}
                            </button>
                          ))}
                        </div>

                        <form onSubmit={(e) => void handleSendTicketReply(e)} className="space-y-3 border-t border-slate-900/10 pt-3 dark:border-white/10">
                          <label
                            htmlFor="staff-ticket-reply"
                            className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
                          >
                            Reply via Email to {selectedTicket.senderEmail}
                          </label>
                          <textarea
                            id="staff-ticket-reply"
                            rows={3}
                            required
                            value={replyMessageDraft}
                            onChange={(e) => setReplyMessageDraft(e.target.value)}
                            placeholder="Write your official response..."
                            className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                          />
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <MapleSelect
                              size="sm"
                              aria-label="Next ticket status after reply"
                              value={replyNextStatus}
                              onChange={(val) => setReplyNextStatus(val as SupportTicketStatus)}
                              className="min-w-[10.5rem]"
                              options={[
                                {value: 'in_progress', label: 'Mark In Progress'},
                                {value: 'resolved', label: 'Mark Resolved'},
                                {value: 'closed', label: 'Mark Closed'},
                              ]}
                            />
                            <button
                              type="submit"
                              disabled={busy || !replyMessageDraft.trim()}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
                            >
                              <Send className="h-3.5 w-3.5" />
                              <span>Send Email Reply</span>
                            </button>
                          </div>
                        </form>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {section === 'audit' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="relative min-w-[240px] flex-1 max-w-sm">
                    <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void loadAuditLogs();
                      }}
                      placeholder="Filter by admin, player, reason, ID..."
                      className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadAuditLogs()}
                    className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                  >
                    Filter Audit Logs
                  </button>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-900/10 bg-white/95 dark:border-white/12 dark:bg-[#19191D]/90">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-900/10 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:text-[#A5A09B]">
                      <tr>
                        <th className="px-3.5 py-2.5">Timestamp</th>
                        <th className="px-3.5 py-2.5">Administrator</th>
                        <th className="px-3.5 py-2.5">Affected Player</th>
                        <th className="px-3.5 py-2.5">Action</th>
                        <th className="px-3.5 py-2.5 text-right">Previous</th>
                        <th className="px-3.5 py-2.5 text-right">Removed</th>
                        <th className="px-3.5 py-2.5 text-right">New</th>
                        <th className="px-3.5 py-2.5">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-900/10 dark:divide-white/10">
                      {auditLogs.length === 0 ? (
                        <tr>
                          <td
                            colSpan={8}
                            className="px-4 py-8 text-center text-slate-500 dark:text-[#A5A09B]"
                          >
                            No admin audit log entries recorded yet.
                          </td>
                        </tr>
                      ) : (
                        auditLogs.map((log) => (
                          <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-[#202024]/50">
                            <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11px] text-slate-600 dark:text-[#A5A09B]">
                              {new Date(log.createdAtIso).toLocaleString()}
                            </td>
                            <td className="px-3.5 py-2.5 font-semibold text-slate-950 dark:text-white">
                              {log.actorHandle}
                            </td>
                            <td className="px-3.5 py-2.5 font-semibold text-slate-950 dark:text-white">
                              {log.targetHandle}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-[11px] uppercase text-[#E25303] dark:text-[#F09A5A]">
                              {log.actionType}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-[#D2CCC6]">
                              {log.previousBalance.toLocaleString()}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono font-bold tabular-nums text-red-700 dark:text-red-300">
                              -{log.amountRemoved.toLocaleString()}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono font-bold tabular-nums text-slate-950 dark:text-white">
                              {log.newBalance.toLocaleString()}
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
            )}
            {section === 'access' && (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/12 dark:bg-[#19191D]/90">
                  <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
                    Grant Panel Access by Email
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                    Panel access is hidden from ordinary players and granted exclusively to emails
                    added here. Existing accounts with that email receive immediate access; new
                    registrations receive it automatically.
                  </p>
                  <form
                    onSubmit={(e) => void handleGrantPanelAccess(e)}
                    className="mt-4 flex flex-wrap items-center gap-2.5"
                  >
                    <input
                      type="email"
                      required
                      value={accessEmailInput}
                      onChange={(e) => setAccessEmailInput(e.target.value)}
                      placeholder="member@example.com"
                      className="min-w-[240px] flex-1 rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                    />
                    <MapleSelect
                      size="sm"
                      aria-label="Select panel role to grant"
                      value={accessRoleInput}
                      onChange={(val) =>
                        setAccessRoleInput(val as 'moderator' | 'staff' | 'admin')
                      }
                      className="min-w-[8.5rem]"
                      buttonClassName="font-semibold"
                      options={[
                        {value: 'moderator', label: 'Moderator'},
                        {value: 'staff', label: 'Staff'},
                        ...(account.role === 'admin'
                          ? [{value: 'admin' as const, label: 'Admin'}]
                          : []),
                      ]}
                    />
                    <button
                      type="submit"
                      disabled={busy || !accessEmailInput.trim()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
                    >
                      <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Grant Access</span>
                    </button>
                  </form>
                </div>

                {rootAccessEmails.length > 0 && (
                  <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 text-xs dark:border-white/12 dark:bg-[#19191D]/90">
                    <p className="font-bold text-slate-950 dark:text-white">
                      Root Admin Emails (Configured)
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {rootAccessEmails.map((em) => (
                        <span
                          key={em}
                          className="rounded-lg border border-slate-900/10 bg-slate-50 px-2.5 py-1 font-mono text-[11px] text-slate-700 dark:border-white/10 dark:bg-[#141416] dark:text-[#D2CCC6]"
                        >
                          {em}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="overflow-x-auto rounded-xl border border-slate-900/10 bg-white/95 dark:border-white/12 dark:bg-[#19191D]/90">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-900/10 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:text-[#A5A09B]">
                      <tr>
                        <th className="px-3.5 py-2.5">Email</th>
                        <th className="px-3.5 py-2.5">Account</th>
                        <th className="px-3.5 py-2.5">Role</th>
                        <th className="px-3.5 py-2.5">Granted By</th>
                        <th className="px-3.5 py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-900/10 dark:divide-white/10">
                      {panelAccessEntries.length === 0 ? (
                        <tr>
                          <td
                            colSpan={5}
                            className="px-4 py-8 text-center text-slate-500 dark:text-[#A5A09B]"
                          >
                            No additional emails have been granted Panel access yet.
                          </td>
                        </tr>
                      ) : (
                        panelAccessEntries.map((entry) => {
                          const cannotRevoke =
                            entry.email.toLowerCase() === account.email?.toLowerCase() ||
                            (entry.role === 'admin' && account.role !== 'admin');
                          return (
                            <tr
                              key={entry.email}
                              className="hover:bg-slate-50 dark:hover:bg-[#202024]/50"
                            >
                              <td className="px-3.5 py-2.5 font-mono text-slate-950 dark:text-white">
                                {entry.email}
                              </td>
                              <td className="px-3.5 py-2.5 text-slate-600 dark:text-[#A5A09B]">
                                {entry.linkedHandle ?? 'Pending signup'}
                              </td>
                              <td className="px-3.5 py-2.5 font-mono text-[11px] font-semibold uppercase text-[#E25303] dark:text-[#F09A5A]">
                                {entry.role}
                              </td>
                              <td className="px-3.5 py-2.5 text-slate-600 dark:text-[#A5A09B]">
                                {entry.grantedByHandle} ·{' '}
                                {new Date(entry.createdAtIso).toLocaleDateString()}
                              </td>
                              <td className="px-3.5 py-2.5 text-right">
                                <button
                                  type="button"
                                  disabled={busy || cannotRevoke}
                                  onClick={() => void handleRevokePanelAccess(entry.email)}
                                  className="rounded-lg border border-red-500/30 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 disabled:opacity-40 dark:bg-red-950/40 dark:text-red-300"
                                >
                                  Revoke
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {clearModalOpen && selectedPlayer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) {
              setClearModalOpen(false);
              clearTriggerRef.current?.focus();
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="clear-shards-dialog-title"
            className="w-full max-w-md rounded-2xl border border-red-500/35 bg-white p-6 shadow-2xl dark:border-red-400/35 dark:bg-[#240B03]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300">
                  <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="clear-shards-dialog-title"
                    className="font-display text-base font-extrabold text-slate-950 dark:text-white"
                  >
                    Clear All Maple Leaf&apos;s
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                    Target account: <strong className="font-mono">{selectedPlayer.handle}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                aria-label="Close confirmation dialog"
                onClick={() => {
                  setClearModalOpen(false);
                  clearTriggerRef.current?.focus();
                }}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-[#A5A09B] dark:hover:bg-[#202024] dark:hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 rounded-xl border border-red-500/25 bg-red-50/80 p-3.5 text-xs dark:border-red-400/25 dark:bg-red-950/35">
              <div className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-[#A5A09B]">Current Balance</span>
                <span className="font-mono font-extrabold tabular-nums text-slate-950 dark:text-white">
                  {selectedPlayer.shardsBalance.toLocaleString()} Maple Leaf&apos;s
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between">
                <span className="text-slate-600 dark:text-[#A5A09B]">Balance After Clearing</span>
                <span className="font-mono font-extrabold tabular-nums text-red-700 dark:text-red-300">
                  0 Maple Leaf&apos;s
                </span>
              </div>
              <p className="mt-2.5 text-[11px] leading-relaxed text-red-800 dark:text-red-200">
                This permanently removes all Maple Leaf&apos;s from {selectedPlayer.handle}&apos;s
                balance and records an immutable entry in the staff audit log.
              </p>
            </div>

            <form onSubmit={(e) => void handleConfirmClearAllShards(e)} className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="clear-shards-reason"
                  className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
                >
                  Audit Reason <span className="font-normal opacity-75">(optional)</span>
                </label>
                <input
                  id="clear-shards-reason"
                  type="text"
                  maxLength={500}
                  value={clearReasonInput}
                  onChange={(e) => setClearReasonInput(e.target.value)}
                  placeholder="e.g. Chargeback reversal or moderation reset"
                  className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                />
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <button
                  ref={clearCancelRef}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setClearModalOpen(false);
                    clearTriggerRef.current?.focus();
                  }}
                  className="rounded-xl border border-slate-900/15 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 dark:bg-red-500 dark:hover:bg-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{busy ? 'Clearing...' : "Confirm Clear All Maple Leaf's"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {deleteModalOpen && selectedPlayer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) {
              setDeleteModalOpen(false);
              deleteTriggerRef.current?.focus();
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-player-dialog-title"
            className="w-full max-w-md rounded-2xl border border-red-500/35 bg-white p-6 shadow-2xl dark:border-red-400/35 dark:bg-[#240B03]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300">
                  <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="delete-player-dialog-title"
                    className="font-display text-base font-extrabold text-slate-950 dark:text-white"
                  >
                    Delete Player Account
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                    Target account: <strong className="font-mono">{selectedPlayer.handle}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                aria-label="Close delete account dialog"
                onClick={() => {
                  setDeleteModalOpen(false);
                  deleteTriggerRef.current?.focus();
                }}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-[#A5A09B] dark:hover:bg-[#202024] dark:hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 rounded-xl border border-red-500/25 bg-red-50/80 p-3.5 text-xs dark:border-red-400/25 dark:bg-red-950/35">
              <p className="text-[11px] leading-relaxed text-red-800 dark:text-red-200">
                This permanently deletes <strong>{selectedPlayer.handle}</strong>, revokes active
                sessions, unlinks Discord and Microsoft identities, removes panel access grants,
                and logs an immutable entry in the admin audit log.
              </p>
            </div>

            <form onSubmit={(e) => void handleConfirmDeletePlayer(e)} className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="delete-player-reason"
                  className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
                >
                  Deletion Reason <span className="font-normal opacity-75">(optional)</span>
                </label>
                <input
                  id="delete-player-reason"
                  type="text"
                  maxLength={500}
                  value={deleteReasonInput}
                  onChange={(e) => setDeleteReasonInput(e.target.value)}
                  placeholder="e.g. User GDPR request or duplicate account"
                  className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                />
              </div>

              <div>
                <label
                  htmlFor="delete-player-confirm"
                  className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
                >
                  Type <span className="font-mono font-bold text-red-600 dark:text-red-300">DELETE</span> to confirm
                </label>
                <input
                  id="delete-player-confirm"
                  type="text"
                  required
                  value={deleteConfirmInput}
                  onChange={(e) => setDeleteConfirmInput(e.target.value)}
                  placeholder="DELETE"
                  className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 focus:border-red-500 focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                />
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <button
                  ref={deleteCancelRef}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setDeleteModalOpen(false);
                    deleteTriggerRef.current?.focus();
                  }}
                  className="rounded-xl border border-slate-900/15 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || deleteConfirmInput.trim() !== 'DELETE'}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 dark:bg-red-500 dark:hover:bg-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{busy ? 'Deleting...' : 'Confirm Delete Account'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {newPunishModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/65 p-4 backdrop-blur-xs"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) {
              setNewPunishModalOpen(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-punishment-dialog-title"
            className="my-8 w-full max-w-2xl rounded-2xl border border-slate-900/15 bg-white p-6 shadow-2xl dark:border-white/15 dark:bg-[#19191D]"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-900/10 pb-3 dark:border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FFF3EC] text-[#E25303] dark:bg-[#2A1407] dark:text-[#F09A5A]">
                  <Gavel className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="new-punishment-dialog-title"
                    className="font-display text-base font-extrabold text-slate-950 dark:text-white"
                  >
                    New Cross-Platform Punishment
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                    Automatically links across Discord, Maple Client, and Website accounts.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                aria-label="Close new punishment modal"
                onClick={() => setNewPunishModalOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-[#A5A09B] dark:hover:bg-[#202024] dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {punishModalError && (
              <div className="mt-3 rounded-xl border border-red-500/30 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:bg-red-950/45 dark:text-red-300">
                {punishModalError}
              </div>
            )}

            <form onSubmit={(e) => void handleCreatePunishment(e)} className="mt-4 space-y-4">
              {/* Target Lookup */}
              <div className="space-y-2 rounded-xl border border-slate-900/10 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-[#141416]">
                <label className="block text-xs font-bold text-slate-950 dark:text-white">
                  1. Target Player / Account
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={punishTargetQuery}
                      onChange={(e) => {
                        setPunishTargetQuery(e.target.value);
                        setPunishManualIdent(e.target.value);
                        void searchPunishmentTargets(e.target.value);
                      }}
                      placeholder="Search handle, email, Discord ID/name, or Minecraft IGN/UUID..."
                      className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                    />
                  </div>
                </div>

                {punishSelectedCandidate && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/35 bg-emerald-50/80 px-3 py-2 text-xs dark:border-emerald-400/30 dark:bg-emerald-950/35">
                    <div>
                      <p className="font-bold text-slate-950 dark:text-white">
                        Selected: {punishSelectedCandidate.handle}
                        {punishSelectedCandidate.minecraftUsername
                          ? ` · MC: ${punishSelectedCandidate.minecraftUsername}`
                          : ''}
                        {punishSelectedCandidate.discordUsername
                          ? ` · Discord: ${punishSelectedCandidate.discordUsername}`
                          : ''}
                      </p>
                      <p className="font-mono text-[11px] text-slate-600 dark:text-[#A5A09B]">
                        Prior punishments: {punishSelectedCandidate.priorPunishmentsCount}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPunishSelectedCandidate(null)}
                      className="rounded px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-white dark:text-[#D2CCC6]"
                    >
                      Clear
                    </button>
                  </div>
                )}

                {punishTargetCandidates.length > 0 && !punishSelectedCandidate && (
                  <div className="max-h-36 space-y-1 overflow-y-auto pt-1">
                    {punishTargetCandidates.map((cand) => (
                      <button
                        key={cand.userId}
                        type="button"
                        onClick={() => {
                          setPunishSelectedCandidate(cand);
                          setPunishTargetQuery(cand.handle);
                          setPunishManualIdent(cand.handle);
                          setPunishManualDiscordId(cand.discordId ?? '');
                          setPunishManualMinecraftUuid(cand.minecraftUuid ?? '');
                        }}
                        className="flex w-full items-center justify-between rounded-lg border border-slate-900/10 bg-white px-3 py-2 text-left text-[11px] hover:border-[#E25303] dark:border-white/10 dark:bg-[#0D0D0F]"
                      >
                        <div>
                          <span className="font-bold text-slate-950 dark:text-white">
                            {cand.handle}
                          </span>
                          {cand.minecraftUsername && (
                            <span className="ml-2 text-slate-500 dark:text-[#A5A09B]">
                              MC: {cand.minecraftUsername}
                            </span>
                          )}
                          {cand.discordUsername && (
                            <span className="ml-2 text-slate-500 dark:text-[#A5A09B]">
                              DC: {cand.discordUsername}
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-[10px] text-slate-500 dark:text-[#A5A09B]">
                          {cand.priorPunishmentsCount} prior
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                  <input
                    type="text"
                    value={punishManualDiscordId}
                    onChange={(e) => setPunishManualDiscordId(e.target.value)}
                    placeholder="Discord User ID (optional if unlinked)"
                    className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-950 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                  />
                  <input
                    type="text"
                    value={punishManualMinecraftUuid}
                    onChange={(e) => setPunishManualMinecraftUuid(e.target.value)}
                    placeholder="Minecraft UUID (optional if unlinked)"
                    className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-950 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                  />
                </div>
              </div>

              {/* Punishment Type & Platform */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-slate-950 dark:text-white">
                    2. Punishment Type
                  </label>
                  <MapleSelect
                    size="sm"
                    aria-label="Punishment type"
                    value={punishType}
                    onChange={(v) => setPunishType(v as PunishmentType)}
                    className="mt-1 w-full"
                    options={[
                      {value: 'warning', label: 'Warning'},
                      {value: 'mute', label: 'Mute'},
                      {value: 'kick', label: 'Kick'},
                      {value: 'temp_ban', label: 'Temporary Ban'},
                      {value: 'perm_ban', label: 'Permanent Ban'},
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-950 dark:text-white">
                    3. Platform
                  </label>
                  <MapleSelect
                    size="sm"
                    aria-label="Punishment platform"
                    value={punishPlatform}
                    onChange={(v) => setPunishPlatform(v as PunishmentPlatform)}
                    className="mt-1 w-full"
                    options={[
                      {value: 'website', label: 'Website'},
                      {value: 'client', label: 'Maple Client'},
                      {value: 'discord', label: 'Discord'},
                    ]}
                  />
                </div>
              </div>

              {(punishType === 'temp_ban' || punishType === 'mute') && (
                <div>
                  <label className="block text-xs font-bold text-slate-950 dark:text-white">
                    Duration (Minutes)
                  </label>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    {[
                      {label: '1 Hour', mins: '60'},
                      {label: '24 Hours', mins: '1440'},
                      {label: '7 Days', mins: '10080'},
                      {label: '30 Days', mins: '43200'},
                    ].map((preset) => (
                      <button
                        key={preset.mins}
                        type="button"
                        onClick={() => setPunishDurationMinutes(preset.mins)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                          punishDurationMinutes === preset.mins
                            ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                            : 'border border-slate-900/12 bg-slate-50 text-slate-700 dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                    <input
                      type="number"
                      min={1}
                      max={5256000}
                      value={punishDurationMinutes}
                      onChange={(e) => setPunishDurationMinutes(e.target.value)}
                      className="w-28 rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                    />
                  </div>
                </div>
              )}

              {/* Reasons */}
              <div>
                <label className="block text-xs font-bold text-slate-950 dark:text-white">
                  4. Reasons
                </label>
                {presetReasons.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {presetReasons.map((reason) => {
                      const active = punishSelectedReasons.includes(reason);
                      return (
                        <button
                          key={reason}
                          type="button"
                          onClick={() =>
                            setPunishSelectedReasons((prev) =>
                              active ? prev.filter((r) => r !== reason) : [...prev, reason],
                            )
                          }
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                            active
                              ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                              : 'border border-slate-900/12 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6]'
                          }`}
                        >
                          {reason}
                        </button>
                      );
                    })}
                  </div>
                )}
                <textarea
                  rows={2}
                  value={punishReasonText}
                  onChange={(e) => setPunishReasonText(e.target.value)}
                  placeholder="Describe what happened, rule broken, or staff notes..."
                  className="mt-2 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                />
              </div>

              {/* Evidences Builder */}
              <div className="space-y-2 rounded-xl border border-slate-900/10 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-[#141416]">
                <p className="text-xs font-bold text-slate-950 dark:text-white">
                  5. Evidence Attachments ({punishDraftEvidences.length})
                </p>

                {punishDraftEvidences.length > 0 && (
                  <ul className="space-y-1.5">
                    {punishDraftEvidences.map((ev) => (
                      <li
                        key={ev.localId}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-900/10 bg-white px-2.5 py-1.5 text-[11px] dark:border-white/10 dark:bg-[#0D0D0F]"
                      >
                        <span className="truncate font-semibold text-slate-950 dark:text-white">
                          [{ev.evidenceType.toUpperCase()}] {ev.title}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setPunishDraftEvidences((prev) =>
                              prev.filter((item) => item.localId !== ev.localId),
                            )
                          }
                          className="text-red-600 hover:underline dark:text-red-300"
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <MapleSelect
                    size="sm"
                    aria-label="Draft evidence type"
                    value={draftEvType}
                    onChange={(v) => {
                      setDraftEvType(v as 'image' | 'log' | 'url' | 'note');
                      setDraftEvDataUrl('');
                      setDraftEvFileName('');
                    }}
                    options={[
                      {value: 'image', label: 'Screenshot / Image'},
                      {value: 'log', label: 'Log File (.log / .txt)'},
                      {value: 'url', label: 'Evidence Link (URL)'},
                      {value: 'note', label: 'Staff Note'},
                    ]}
                  />
                  <input
                    type="text"
                    value={draftEvTitle}
                    onChange={(e) => setDraftEvTitle(e.target.value)}
                    placeholder="Evidence title (optional)"
                    className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-950 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                  />
                </div>

                {(draftEvType === 'image' || draftEvType === 'log') && (
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-900/15 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 dark:border-white/15 dark:bg-[#202024] dark:text-white">
                      <ImagePlus className="h-3.5 w-3.5" />
                      <span>{draftEvFileName || `Choose ${draftEvType} file`}</span>
                      <input
                        type="file"
                        className="sr-only"
                        accept={
                          draftEvType === 'image'
                            ? 'image/png,image/jpeg,image/webp,image/gif'
                            : '.log,.txt,.json,text/plain'
                        }
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          readEvidenceFile(
                            f,
                            draftEvType,
                            (dataUrl, name) => {
                              setDraftEvDataUrl(dataUrl);
                              setDraftEvFileName(name);
                              if (!draftEvTitle) setDraftEvTitle(name);
                            },
                            (err) => setPunishModalError(err),
                          );
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleAddDraftEvidence}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white dark:bg-white dark:text-black"
                    >
                      Add File to Evidence
                    </button>
                  </div>
                )}

                {draftEvType === 'url' && (
                  <div className="flex gap-2">
                    <input
                      type="url"
                      value={draftEvUrl}
                      onChange={(e) => setDraftEvUrl(e.target.value)}
                      placeholder="https://..."
                      className="flex-1 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-950 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={handleAddDraftEvidence}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white dark:bg-white dark:text-black"
                    >
                      Add URL
                    </button>
                  </div>
                )}

                {draftEvType === 'note' && (
                  <div className="flex flex-col gap-2">
                    <textarea
                      rows={2}
                      value={draftEvNote}
                      onChange={(e) => setDraftEvNote(e.target.value)}
                      placeholder="Staff evidence note..."
                      className="w-full rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-950 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={handleAddDraftEvidence}
                      className="self-start rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white dark:bg-white dark:text-black"
                    >
                      Add Note
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setNewPunishModalOpen(false)}
                  className="rounded-xl border border-slate-900/15 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
                >
                  <Gavel className="h-3.5 w-3.5" />
                  <span>{busy ? 'Issuing Punishment...' : 'Issue Punishment'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
