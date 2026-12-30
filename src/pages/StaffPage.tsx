import {FormEvent, useCallback, useEffect, useRef, useState} from 'react';
import {
  AlertTriangle,
  Ban,
  Bell,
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
  LayoutTemplate,
  Link2,
  Lock,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  Server,
  Settings2,
  Shield,
  ShieldAlert,
  Sliders,
  Sparkles,
  Tag,
  Trash2,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  EquippedBadgeEmblem,
  MapleAccountIcon,
  MaplePlusGoldTag,
} from '../components/MaplePlusBadge';
import {MapleSelect} from '../components/MapleSelect';
import {StaffAnnouncementsSection} from '../components/staff/StaffAnnouncementsSection';
import {StaffBadgesSection} from '../components/staff/StaffBadgesSection';
import {StaffCosmeticsSection} from '../components/staff/StaffCosmeticsSection';
import {StaffFeaturesSection} from '../components/staff/StaffFeaturesSection';
import {StaffHomepageSection} from '../components/staff/StaffHomepageSection';
import {StaffModerationSection} from '../components/staff/StaffModerationSection';
import {StaffPartnersSection} from '../components/staff/StaffPartnersSection';
import {StaffRolesSection} from '../components/staff/StaffRolesSection';
import {StaffShardsPackagesSection} from '../components/staff/StaffShardsPackagesSection';
import {StaffTeamSection} from '../components/staff/StaffTeamSection';
import {mapleApiRequest, usePlatform} from '../context/PlatformContext';
import {getMainSiteAbsoluteUrl, getSupportAbsoluteUrl} from '../lib/surface';
import {
  calculateDiscountedUsd,
  getActiveShardsDiscount,
  MAPLE_SHARDS_BUNDLES,
} from '../data/platformCatalog';
import type {
  AdminAuditLogRecord,
  EscalationPreviewResult,
  FinancialAuditLogRecord,
  MapleAccountStatus,
  MapleUserRole,
  PanelAccessEmailRecord,
  PaymentStatus,
  PunishmentEscalationStep,
  PunishmentPlatform,
  PunishmentReasonDto,
  PunishmentRecordDto,
  PunishmentTargetCandidate,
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
  | 'roles'
  | 'badges'
  | 'partners'
  | 'cosmetics'
  | 'homepage'
  | 'features'
  | 'punishments'
  | 'moderation'
  | 'shards'
  | 'support'
  | 'team'
  | 'announcements'
  | 'audit'
  | 'access';

type ActivePunishmentEvidenceType = 'image' | 'file' | 'video' | 'text' | 'link';

interface DraftPunishmentEvidence {
  localId: string;
  evidenceType: ActivePunishmentEvidenceType;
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
  block: 'Block',
  temp_block: 'Temporary Block',
  chat_block: 'Chat Block',
  blacklist: 'Support Blacklist',
};

const PUNISHMENT_PLATFORM_LABELS: Record<PunishmentPlatform, string> = {
  discord: 'Maple Discord',
  client: 'Maple Client',
  website: 'Maple Website',
  support: 'Maple Support',
};

const PUNISHMENT_PLATFORM_ORDER: PunishmentPlatform[] = [
  'discord',
  'client',
  'website',
  'support',
];

function formatDurationMinutesShort(minutes: number | null | undefined): string {
  if (!minutes || minutes <= 0) return '';
  if (minutes % 1440 === 0) return `${minutes / 1440}d`;
  if (minutes % 60 === 0) return `${minutes / 60}h`;
  return `${minutes}m`;
}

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
  const {account, supportAccess, isLoadingAuth, refreshSession} = usePlatform();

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
  const [reasonsList, setReasonsList] = useState<PunishmentReasonDto[]>([]);
  const [punishmentSearch, setPunishmentSearch] = useState('');
  const [punishmentPlatformFilter, setPunishmentPlatformFilter] = useState<string>('all');
  const [punishmentTypeFilter, setPunishmentTypeFilter] = useState<string>('all');
  const [punishmentStatusFilter, setPunishmentStatusFilter] = useState<string>('all');
  const [selectedPunishment, setSelectedPunishment] = useState<PunishmentRecordDto | null>(null);
  const [linkedPunishments, setLinkedPunishments] = useState<PunishmentRecordDto[]>([]);
  const [revokeReasonDraft, setRevokeReasonDraft] = useState('');

  // Inline Add Evidence state (Detail Drawer)
  const [inlineEvType, setInlineEvType] = useState<ActivePunishmentEvidenceType>('text');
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
  const [punishManualEmail, setPunishManualEmail] = useState('');
  const [punishType, setPunishType] = useState<PunishmentType>('warning');
  const [punishPlatform, setPunishPlatform] = useState<PunishmentPlatform>('discord');
  const [punishDurationMinutes, setPunishDurationMinutes] = useState('1440');
  const [punishSelectedReasonId, setPunishSelectedReasonId] = useState<string | null>(null);
  const [punishUseEscalation, setPunishUseEscalation] = useState(true);
  const [punishEscalationPreview, setPunishEscalationPreview] =
    useState<EscalationPreviewResult | null>(null);
  const [punishReasonText, setPunishReasonText] = useState('');
  const [punishDraftEvidences, setPunishDraftEvidences] = useState<DraftPunishmentEvidence[]>([]);
  const [draftEvType, setDraftEvType] = useState<ActivePunishmentEvidenceType>('image');
  const [draftEvTitle, setDraftEvTitle] = useState('');
  const [draftEvUrl, setDraftEvUrl] = useState('');
  const [draftEvNote, setDraftEvNote] = useState('');
  const [draftEvDataUrl, setDraftEvDataUrl] = useState('');
  const [draftEvFileName, setDraftEvFileName] = useState('');
  const [punishModalError, setPunishModalError] = useState<string | null>(null);

  // Admin Reason & Escalation Editor Modal state
  const [reasonManagerOpen, setReasonManagerOpen] = useState(false);
  const [reasonManagerPlatform, setReasonManagerPlatform] =
    useState<PunishmentPlatform>('discord');
  const [editingReasonId, setEditingReasonId] = useState<string | null>(null);
  const [reasonFormLabel, setReasonFormLabel] = useState('');
  const [reasonFormDesc, setReasonFormDesc] = useState('');
  const [reasonFormSortOrder, setReasonFormSortOrder] = useState('10');
  const [reasonFormActive, setReasonFormActive] = useState(true);
  const [reasonFormSteps, setReasonFormSteps] = useState<PunishmentEscalationStep[]>([
    {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: '1st Offense Warning'},
    {offenseNumber: 2, punishmentType: 'mute', durationMinutes: 60, label: '2nd Offense 1h Mute'},
    {offenseNumber: 3, punishmentType: 'temp_ban', durationMinutes: 1440, label: '3rd Offense 24h Ban'},
    {offenseNumber: 4, punishmentType: 'temp_ban', durationMinutes: 10080, label: '4th Offense 7d Ban'},
    {offenseNumber: 5, punishmentType: 'perm_ban', durationMinutes: null, label: '5th Offense Perm Ban'},
  ]);
  const [reasonManagerError, setReasonManagerError] = useState<string | null>(null);
  const [allReasonsAdmin, setAllReasonsAdmin] = useState<PunishmentReasonDto[]>([]);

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
      reasonsList?: PunishmentReasonDto[];
    }>(`/api/v1/staff/punishments?${params.toString()}`);
    if (res.ok) {
      setPunishments(res.data.punishments ?? []);
      if (Array.isArray(res.data.reasonsList)) {
        setReasonsList(res.data.reasonsList);
      }
    }
  }, [
    punishmentSearch,
    punishmentPlatformFilter,
    punishmentTypeFilter,
    punishmentStatusFilter,
  ]);

  const loadPunishmentReasonsAdmin = useCallback(async () => {
    const res = await mapleApiRequest<{reasons: PunishmentReasonDto[]}>(
      '/api/v1/staff/punishments/reasons?includeInactive=1',
    );
    if (res.ok) {
      setAllReasonsAdmin(res.data.reasons ?? []);
    }
  }, []);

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

  const searchPunishmentTargets = useCallback(
    async (query: string, platformOverride?: PunishmentPlatform) => {
      const plat = platformOverride ?? punishPlatform;
      const res = await mapleApiRequest<{candidates: PunishmentTargetCandidate[]}>(
        `/api/v1/staff/punishments/resolve-target?q=${encodeURIComponent(query)}&platform=${encodeURIComponent(plat)}`,
      );
      if (res.ok) {
        setPunishTargetCandidates(res.data.candidates ?? []);
      }
    },
    [punishPlatform],
  );

  const fetchEscalationPreview = useCallback(
    async (opts: {
      reasonId: string | null;
      applyRecommended?: boolean;
      candidate?: PunishmentTargetCandidate | null;
      discordId?: string;
      mcUuid?: string;
      email?: string;
      ident?: string;
    }) => {
      if (!opts.reasonId) {
        setPunishEscalationPreview(null);
        return;
      }
      const params = new URLSearchParams();
      params.set('reasonId', opts.reasonId);
      const userId = opts.candidate?.userId;
      const email = (opts.candidate?.email ?? opts.email ?? '').trim();
      const discordId = (opts.candidate?.discordId ?? opts.discordId ?? '').trim();
      const mcUuid = (opts.candidate?.minecraftUuid ?? opts.mcUuid ?? '').trim();
      const ident = (opts.candidate?.handle ?? opts.ident ?? '').trim();
      if (userId) params.set('targetUserId', userId);
      if (email) params.set('targetEmail', email);
      if (discordId) params.set('targetDiscordId', discordId);
      if (mcUuid) params.set('targetMinecraftUuid', mcUuid);
      if (ident) params.set('targetIdentifier', ident);

      const res = await mapleApiRequest<{preview: EscalationPreviewResult}>(
        `/api/v1/staff/punishments/escalation-preview?${params.toString()}`,
      );
      if (res.ok && res.data.preview) {
        setPunishEscalationPreview(res.data.preview);
        if (opts.applyRecommended !== false) {
          setPunishType(res.data.preview.recommendedPunishmentType);
          if (res.data.preview.recommendedDurationMinutes) {
            setPunishDurationMinutes(String(res.data.preview.recommendedDurationMinutes));
          }
        }
      }
    },
    [],
  );

  const openNewPunishmentModal = (prefillCandidate?: PunishmentTargetCandidate | null) => {
    const defaultPlatform: PunishmentPlatform = 'discord';
    const firstReason = reasonsList.find((r) => r.platform === defaultPlatform && r.isActive);
    setPunishModalError(null);
    setPunishTargetCandidates([]);
    setPunishSelectedCandidate(prefillCandidate ?? null);
    setPunishTargetQuery(prefillCandidate?.handle ?? prefillCandidate?.email ?? '');
    setPunishManualIdent(prefillCandidate?.handle ?? '');
    setPunishManualDiscordId(prefillCandidate?.discordId ?? '');
    setPunishManualMinecraftUuid(prefillCandidate?.minecraftUuid ?? '');
    setPunishManualEmail(prefillCandidate?.email ?? '');
    setPunishPlatform(defaultPlatform);
    setPunishSelectedReasonId(firstReason?.id ?? null);
    setPunishUseEscalation(true);
    setPunishEscalationPreview(null);
    setPunishType(firstReason?.escalationSteps[0]?.punishmentType ?? 'warning');
    setPunishDurationMinutes(
      firstReason?.escalationSteps[0]?.durationMinutes
        ? String(firstReason.escalationSteps[0].durationMinutes)
        : '1440',
    );
    setPunishReasonText('');
    setPunishDraftEvidences([]);
    setDraftEvType('image');
    setDraftEvTitle('');
    setDraftEvUrl('');
    setDraftEvNote('');
    setDraftEvDataUrl('');
    setDraftEvFileName('');
    setNewPunishModalOpen(true);
    void searchPunishmentTargets(prefillCandidate?.handle ?? '', defaultPlatform);
    if (firstReason) {
      void fetchEscalationPreview({
        reasonId: firstReason.id,
        applyRecommended: true,
        candidate: prefillCandidate ?? null,
        discordId: prefillCandidate?.discordId ?? '',
        mcUuid: prefillCandidate?.minecraftUuid ?? '',
        email: prefillCandidate?.email ?? '',
        ident: prefillCandidate?.handle ?? '',
      });
    }
  };

  useEffect(() => {
    if (!newPunishModalOpen || !punishSelectedReasonId) return;
    const timer = window.setTimeout(() => {
      void fetchEscalationPreview({
        reasonId: punishSelectedReasonId,
        applyRecommended: punishUseEscalation,
        candidate: punishSelectedCandidate,
        discordId: punishManualDiscordId,
        mcUuid: punishManualMinecraftUuid,
        email: punishManualEmail,
        ident: punishManualIdent || punishTargetQuery,
      });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [
    newPunishModalOpen,
    punishSelectedReasonId,
    punishUseEscalation,
    punishSelectedCandidate,
    punishManualDiscordId,
    punishManualMinecraftUuid,
    punishManualEmail,
    punishManualIdent,
    punishTargetQuery,
    fetchEscalationPreview,
  ]);

  const readEvidenceFile = (
    file: File,
    kind: 'image' | 'file' | 'video',
    onLoaded: (dataUrl: string, fileName: string) => void,
    onError: (message: string) => void,
  ) => {
    const maxBytes = kind === 'video' ? 8 * 1024 * 1024 : 5 * 1024 * 1024;
    if (file.size > maxBytes) {
      onError(`File exceeds ${kind === 'video' ? '8 MB' : '5 MB'} upload limit.`);
      return;
    }
    if (kind === 'image' && !/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) {
      onError('Evidence images must be PNG, JPG, WEBP, or GIF.');
      return;
    }
    if (
      kind === 'video' &&
      !/^video\/(mp4|webm|quicktime)$/i.test(file.type) &&
      !/\.(mp4|webm|mov)$/i.test(file.name)
    ) {
      onError('Evidence videos must be MP4, WEBM, or MOV (up to 8 MB).');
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
    const defaultTitle =
      draftEvType === 'link'
        ? 'Evidence Link'
        : draftEvType === 'text'
          ? 'Text Evidence'
          : draftEvType === 'video'
            ? 'Video Evidence'
            : draftEvType === 'image'
              ? 'Image Screenshot'
              : 'Attached File';
    const title = draftEvTitle.trim() || draftEvFileName || defaultTitle;
    if (draftEvType === 'image' || draftEvType === 'file') {
      if (!draftEvDataUrl) {
        setPunishModalError(`Select a ${draftEvType} upload before adding evidence.`);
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
    if (draftEvType === 'video') {
      if (draftEvDataUrl) {
        setPunishDraftEvidences((prev) => [
          ...prev,
          {
            localId: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
            evidenceType: 'video',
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
      if (/^https?:\/\/\S+$/i.test(draftEvUrl.trim())) {
        setPunishDraftEvidences((prev) => [
          ...prev,
          {
            localId: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
            evidenceType: 'video',
            title,
            url: draftEvUrl.trim(),
          },
        ]);
        setDraftEvTitle('');
        setDraftEvUrl('');
        return;
      }
      setPunishModalError('Upload an MP4/WebM/MOV video file or enter a valid http(s):// video URL.');
      return;
    }
    if (draftEvType === 'link') {
      if (!/^https?:\/\/\S+$/i.test(draftEvUrl.trim())) {
        setPunishModalError('Enter a valid http:// or https:// evidence link.');
        return;
      }
      setPunishDraftEvidences((prev) => [
        ...prev,
        {
          localId: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
          evidenceType: 'link',
          title,
          url: draftEvUrl.trim(),
        },
      ]);
      setDraftEvTitle('');
      setDraftEvUrl('');
      return;
    }
    if (!draftEvNote.trim()) {
      setPunishModalError('Enter evidence text before adding.');
      return;
    }
    setPunishDraftEvidences((prev) => [
      ...prev,
      {
        localId: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
        evidenceType: 'text',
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
    const emailTarget = (punishSelectedCandidate?.email ?? punishManualEmail).trim() || null;

    if (!punishSelectedCandidate?.userId && !targetIdent && !discordId && !mcUuid && !emailTarget) {
      setPunishModalError(
        punishPlatform === 'discord'
          ? 'Enter or search for a Discord ID / player.'
          : punishPlatform === 'client'
            ? 'Enter or search for a Minecraft UUID or Username.'
            : 'Enter or search for an Email address.',
      );
      return;
    }
    if (!punishSelectedReasonId && !punishReasonText.trim()) {
      setPunishModalError('Select a punishment reason or enter reason details.');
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
      const selectedReasonObj = reasonsList.find((r) => r.id === punishSelectedReasonId);
      const res = await mapleApiRequest<{
        punishment: PunishmentRecordDto;
        linkedPunishments: PunishmentRecordDto[];
      }>('/api/v1/staff/punishments', {
        method: 'POST',
        body: JSON.stringify({
          targetUserId: punishSelectedCandidate?.userId ?? null,
          targetIdentifier: targetIdent || undefined,
          targetEmail: emailTarget,
          targetDiscordId: discordId,
          targetDiscordUsername: punishSelectedCandidate?.discordUsername ?? null,
          targetMinecraftUuid: mcUuid,
          targetMinecraftUsername: punishSelectedCandidate?.minecraftUsername ?? null,
          punishmentType: punishType,
          platform: punishPlatform,
          reasonId: punishSelectedReasonId,
          useEscalation: punishUseEscalation,
          reasons: selectedReasonObj ? [selectedReasonObj.label] : [],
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
        text: `Issued ${res.data.punishment.punishmentCode} (${PUNISHMENT_TYPE_LABELS[res.data.punishment.punishmentType]} on ${PUNISHMENT_PLATFORM_LABELS[res.data.punishment.platform]} · Offense #${res.data.punishment.offenseNumber}).`,
      });
      await Promise.all([loadPunishments(), loadPlayers(), loadOverview()]);
    } finally {
      setBusy(false);
    }
  };

  const resetReasonEditorForm = (platform: PunishmentPlatform) => {
    setEditingReasonId(null);
    setReasonManagerPlatform(platform);
    setReasonFormLabel('');
    setReasonFormDesc('');
    setReasonFormSortOrder('10');
    setReasonFormActive(true);
    setReasonFormSteps([
      {offenseNumber: 1, punishmentType: 'warning', durationMinutes: null, label: '1st Offense Warning'},
      {offenseNumber: 2, punishmentType: 'mute', durationMinutes: 60, label: '2nd Offense 1h Mute'},
      {offenseNumber: 3, punishmentType: 'temp_ban', durationMinutes: 1440, label: '3rd Offense 24h Ban'},
      {offenseNumber: 4, punishmentType: 'temp_ban', durationMinutes: 10080, label: '4th Offense 7d Ban'},
      {offenseNumber: 5, punishmentType: 'perm_ban', durationMinutes: null, label: '5th Offense Perm Ban'},
    ]);
    setReasonManagerError(null);
  };

  const openReasonManagerModal = (platform?: PunishmentPlatform) => {
    resetReasonEditorForm(platform ?? punishPlatform);
    setReasonManagerOpen(true);
    void loadPunishmentReasonsAdmin();
  };

  const handleSavePunishmentReason = async (event: FormEvent) => {
    event.preventDefault();
    setReasonManagerError(null);
    if (reasonFormLabel.trim().length < 2) {
      setReasonManagerError('Enter a reason name (at least 2 characters).');
      return;
    }
    if (reasonFormSteps.length === 0) {
      setReasonManagerError('Add at least 1 escalation step.');
      return;
    }
    setBusy(true);
    try {
      const endpoint = editingReasonId
        ? `/api/v1/staff/punishments/reasons/${encodeURIComponent(editingReasonId)}`
        : '/api/v1/staff/punishments/reasons';
      const method = editingReasonId ? 'PUT' : 'POST';
      const res = await mapleApiRequest<{reason: PunishmentReasonDto}>(endpoint, {
        method,
        body: JSON.stringify({
          platform: reasonManagerPlatform,
          label: reasonFormLabel.trim(),
          description: reasonFormDesc.trim(),
          sortOrder: Number.parseInt(reasonFormSortOrder, 10) || 10,
          isActive: reasonFormActive,
          escalationSteps: reasonFormSteps.map((s, idx) => ({
            offenseNumber: idx + 1,
            punishmentType: s.punishmentType,
            durationMinutes:
              s.punishmentType === 'mute' || s.punishmentType === 'temp_ban'
                ? s.durationMinutes ?? 60
                : null,
            label: s.label.trim() || `${idx + 1}. ${PUNISHMENT_TYPE_LABELS[s.punishmentType]}`,
          })),
        }),
      });
      if (!res.ok) {
        setReasonManagerError(res.data.error ?? 'Could not save punishment reason.');
        return;
      }
      resetReasonEditorForm(reasonManagerPlatform);
      setActionFeedback({ok: true, text: `Saved reason "${res.data.reason.label}".`});
      await Promise.all([loadPunishmentReasonsAdmin(), loadPunishments()]);
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePunishmentReason = async (reasonId: string) => {
    setBusy(true);
    setReasonManagerError(null);
    try {
      const res = await mapleApiRequest<{ok: boolean}>(
        `/api/v1/staff/punishments/reasons/${encodeURIComponent(reasonId)}`,
        {method: 'DELETE'},
      );
      if (!res.ok) {
        setReasonManagerError(res.data.error ?? 'Could not delete punishment reason.');
        return;
      }
      if (editingReasonId === reasonId) {
        resetReasonEditorForm(reasonManagerPlatform);
      }
      await Promise.all([loadPunishmentReasonsAdmin(), loadPunishments()]);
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
            url:
              inlineEvType === 'link' || (inlineEvType === 'video' && !inlineEvDataUrl)
                ? inlineEvUrl.trim()
                : undefined,
            note: inlineEvType === 'text' ? inlineEvNote.trim() : undefined,
            dataUrl:
              inlineEvType === 'image' ||
              inlineEvType === 'file' ||
              (inlineEvType === 'video' && Boolean(inlineEvDataUrl))
                ? inlineEvDataUrl
                : undefined,
            originalName:
              inlineEvType === 'image' || inlineEvType === 'file' || inlineEvType === 'video'
                ? inlineEvFileName
                : undefined,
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
          bundleName: bundle?.name ? `${bundle.name} Bundle` : "Custom Maple Shards Bundle",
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
          text: res.data.error ?? "Could not clear Maple Shards balance.",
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
          `Cleared Maple Shards balance for ${res.data.player.handle} (now 0 Maple Shards).`,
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
            onClick={() => window.location.assign(getMainSiteAbsoluteUrl('/'))}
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
                onClick={() => window.location.assign(getSupportAbsoluteUrl('/agent'))}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
              >
                <FolderKanban className="h-3.5 w-3.5" />
                <span>Agent Workspace</span>
              </button>
            )}
            {(supportAccess.isAdminPanelEligible || account.role === 'admin') && (
              <button
                type="button"
                onClick={() => window.location.assign(getSupportAbsoluteUrl('/admin'))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#232329] dark:border-white/15 dark:bg-[#19191D] dark:text-[#D2CCC6]"
              >
                <Settings2 className="h-3.5 w-3.5" />
                <span>Support Admin</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadAllStaffData()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#232329] dark:border-white/15 dark:bg-[#19191D] dark:text-[#D2CCC6]"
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
                Maple Shards in Circulation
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
                {id: 'roles' as const, label: 'Roles & Icons', icon: Crown},
                {id: 'badges' as const, label: 'Badges', icon: Tag},
                {id: 'partners' as const, label: 'Partner Servers', icon: Server},
                {id: 'cosmetics' as const, label: 'Cosmetics', icon: Sparkles},
                {id: 'homepage' as const, label: 'Homepage', icon: LayoutTemplate},
                {id: 'features' as const, label: 'Sections & Beta', icon: Sliders},
                {id: 'punishments' as const, label: 'Punishments', icon: Gavel},
                {id: 'moderation' as const, label: 'Maple Moderation', icon: ShieldAlert},
                {id: 'shards' as const, label: 'Shard Packages', icon: Coins},
                {id: 'team' as const, label: 'Team Page', icon: Users},
                {id: 'announcements' as const, label: 'Notifications', icon: Bell},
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
                      className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#232329] dark:border-white/15 dark:bg-[#19191D] dark:text-white"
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
                      aria-label="Select Maple Shards bundle"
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
                      placeholder="Maple Shards amount"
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
                        {value: 'completed', label: "completed (credits Maple Shards)"},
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
                          <th className="px-3.5 py-2.5 text-right">Maple Shards</th>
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
                            <dt className="text-slate-500 dark:text-[#A5A09B]">Maple Shards Allocation</dt>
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
                                    : 'border border-slate-900/12 bg-slate-100 text-slate-700 hover:bg-slate-200 dark:hover:bg-[#2A2A31] dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6]'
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
                    className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#232329] dark:border-white/15 dark:bg-[#19191D] dark:text-white"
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
                    className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#232329] dark:border-white/15 dark:bg-[#19191D] dark:text-white"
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
                    className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#232329] dark:border-white/15 dark:bg-[#19191D] dark:text-white"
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
                          <th className="px-3.5 py-2.5 text-right">Maple Shards</th>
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
                                <MapleAccountIcon
                                  isMaplePlus={Boolean(pl.maplePlus || pl.maplePlusActive)}
                                  primaryRoleId={pl.primaryRole?.id}
                                  iconAssetPath={pl.mapleIcon?.iconAssetPath}
                                  source={pl.mapleIcon?.source}
                                  iconColorHex={pl.mapleIcon?.colorHex}
                                  roleTitle={pl.primaryRole?.name}
                                  showRoleLabel
                                  sizeClassName="h-[18px] w-[18px]"
                                />
                                <span>{pl.minecraftUsername ?? pl.handle}</span>
                                {(pl.maplePlus || pl.maplePlusActive) && <MaplePlusGoldTag />}
                                {pl.equippedBadge && (
                                  <EquippedBadgeEmblem
                                    badge={pl.equippedBadge}
                                    sizeClassName="h-[18px] w-[18px]"
                                  />
                                )}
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
                        toggle beta access, manage Maple+, adjust Maple Shards, or revoke
                        sessions.
                      </p>
                    ) : (
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-900/10 pb-3 dark:border-white/10">
                          <div>
                            <h2 className="flex flex-wrap items-center gap-1.5 font-display text-lg font-bold text-slate-950 dark:text-white">
                              <MapleAccountIcon
                                isMaplePlus={Boolean(
                                  selectedPlayer.maplePlus || selectedPlayer.maplePlusActive,
                                )}
                                primaryRoleId={selectedPlayer.primaryRole?.id}
                                iconAssetPath={selectedPlayer.mapleIcon?.iconAssetPath}
                                source={selectedPlayer.mapleIcon?.source}
                                iconColorHex={selectedPlayer.mapleIcon?.colorHex}
                                roleTitle={selectedPlayer.primaryRole?.name}
                                showRoleLabel
                                sizeClassName="h-5 w-5"
                              />
                              <span>
                                {selectedPlayer.minecraftUsername ?? selectedPlayer.handle}
                              </span>
                              {(selectedPlayer.maplePlus || selectedPlayer.maplePlusActive) && (
                                <MaplePlusGoldTag />
                              )}
                              {selectedPlayer.equippedBadge && (
                                <EquippedBadgeEmblem
                                  badge={selectedPlayer.equippedBadge}
                                  sizeClassName="h-5 w-5"
                                  showNamePill
                                />
                              )}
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
                              Adjust Maple Shards (Current: {selectedPlayer.shardsBalance.toLocaleString()})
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
                                    {selectedPlayer.shardsBalance.toLocaleString()} Maple Shards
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
                                <span>Clear All Maple Shards</span>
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
                                      -{log.amountRemoved.toLocaleString()} Maple Shards ({log.previousBalance.toLocaleString()} → {log.newBalance.toLocaleString()})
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
                      Unified punishments synced across Maple Discord, Maple Client, Maple Website, and Maple Support.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {account?.role === 'admin' && (
                      <button
                        type="button"
                        onClick={() => openReasonManagerModal()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/15 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-white/15 dark:bg-[#202024] dark:text-white dark:hover:bg-[#28282D]"
                      >
                        <Settings2 className="h-3.5 w-3.5" />
                        <span>Manage Reasons</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openNewPunishmentModal()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-white dark:text-black"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>New Punishment</span>
                    </button>
                  </div>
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
                      placeholder="Search ABC1234, email, handle, Discord ID, MC..."
                      className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                    />
                  </div>
                  <MapleSelect
                    size="sm"
                    aria-label="Filter punishments by platform"
                    value={punishmentPlatformFilter}
                    onChange={setPunishmentPlatformFilter}
                    className="min-w-[9.5rem]"
                    options={[
                      {value: 'all', label: 'All platforms'},
                      {value: 'discord', label: 'Maple Discord'},
                      {value: 'client', label: 'Maple Client'},
                      {value: 'website', label: 'Maple Website'},
                      {value: 'support', label: 'Maple Support'},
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
                    className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#232329] dark:border-white/15 dark:bg-[#19191D] dark:text-white"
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
                              {selectedPunishment.offenseNumber > 0 && (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                  Offense #{selectedPunishment.offenseNumber}
                                </span>
                              )}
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
                            <dt className="text-slate-500 dark:text-[#A5A09B]">Maple Handle / Email</dt>
                            <dd className="truncate font-semibold text-slate-950 dark:text-white">
                              {selectedPunishment.targetHandle ?? selectedPunishment.targetEmail ?? '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#A5A09B]">Discord</dt>
                            <dd className="truncate font-mono text-slate-800 dark:text-[#D2CCC6]">
                              {selectedPunishment.targetDiscordUsername ??
                                selectedPunishment.targetDiscordId ??
                                '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#A5A09B]">Minecraft</dt>
                            <dd className="truncate font-mono text-slate-800 dark:text-[#D2CCC6]">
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
                              Linked Across Maple Platforms ({linkedPunishments.length})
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
                                  {ev.evidenceType === 'video' && ev.downloadUrl && (
                                    <video
                                      controls
                                      src={ev.downloadUrl}
                                      className="mt-2 max-h-48 w-full rounded border border-slate-900/10 bg-black dark:border-white/10"
                                    />
                                  )}
                                  {ev.evidenceType === 'video' && !ev.downloadUrl && ev.url && (
                                    <a
                                      href={ev.url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="mt-1 inline-flex items-center gap-1 break-all font-mono text-[#E25303] hover:underline dark:text-[#F09A5A]"
                                    >
                                      <Video className="h-3 w-3 shrink-0" />
                                      <span>{ev.url}</span>
                                    </a>
                                  )}
                                  {(ev.evidenceType === 'file' || ev.evidenceType === 'log') &&
                                    ev.downloadUrl && (
                                      <a
                                        href={ev.downloadUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="mt-1 inline-flex items-center gap-1 font-mono font-semibold text-[#E25303] hover:underline dark:text-[#F09A5A]"
                                      >
                                        <FileText className="h-3 w-3" />
                                        <span>Download {ev.originalName ?? 'attachment'}</span>
                                      </a>
                                    )}
                                  {(ev.evidenceType === 'link' || ev.evidenceType === 'url') &&
                                    ev.url && (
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
                                  setInlineEvType(val as ActivePunishmentEvidenceType);
                                  setInlineEvDataUrl('');
                                  setInlineEvFileName('');
                                  setInlineEvUrl('');
                                  setInlineEvNote('');
                                }}
                                options={[
                                  {value: 'text', label: 'Text Note'},
                                  {value: 'link', label: 'Link (URL)'},
                                  {value: 'image', label: 'Image Screenshot'},
                                  {value: 'file', label: 'File (.log/.txt/.pdf)'},
                                  {value: 'video', label: 'Video Clip / URL'},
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
                            {inlineEvType === 'text' && (
                              <textarea
                                rows={2}
                                value={inlineEvNote}
                                onChange={(e) => setInlineEvNote(e.target.value)}
                                placeholder="Add context, transcript, or text evidence..."
                                className="w-full rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-950 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                              />
                            )}
                            {(inlineEvType === 'link' || inlineEvType === 'video') && (
                              <input
                                type="url"
                                value={inlineEvUrl}
                                onChange={(e) => setInlineEvUrl(e.target.value)}
                                placeholder={
                                  inlineEvType === 'video'
                                    ? 'Optional video link (https://...) or upload clip below'
                                    : 'https://...'
                                }
                                className="w-full rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-950 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                              />
                            )}
                            {(inlineEvType === 'image' ||
                              inlineEvType === 'file' ||
                              inlineEvType === 'video') && (
                              <input
                                type="file"
                                accept={
                                  inlineEvType === 'image'
                                    ? 'image/png,image/jpeg,image/webp,image/gif'
                                    : inlineEvType === 'video'
                                      ? 'video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov'
                                      : '.log,.txt,.json,.csv,.pdf,.zip,text/plain'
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
                              className="rounded-lg border border-slate-900/15 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-900 hover:bg-slate-100 dark:hover:bg-[#2A2A31] disabled:opacity-50 dark:border-white/15 dark:bg-[#202024] dark:text-white"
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

            {section === 'shards' && (
              <StaffShardsPackagesSection onFeedback={setActionFeedback} />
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
                      onClick={() => window.location.assign(getSupportAbsoluteUrl('/agent'))}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
                    >
                      <FolderKanban className="h-3.5 w-3.5" />
                      <span>Open Agent Workspace</span>
                    </button>
                    {(supportAccess.isAdminPanelEligible || account.role === 'admin') && (
                      <button
                        type="button"
                        onClick={() => window.location.assign(getSupportAbsoluteUrl('/admin'))}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#2A2A31] dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6]"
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
                    className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#232329] dark:border-white/15 dark:bg-[#19191D] dark:text-white"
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
                    className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#232329] dark:border-white/15 dark:bg-[#19191D] dark:text-white"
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

            {section === 'roles' && (
              <StaffRolesSection actorRole={account.role} onFeedback={setActionFeedback} />
            )}

            {section === 'badges' && (
              <StaffBadgesSection actorRole={account.role} onFeedback={setActionFeedback} />
            )}

            {section === 'partners' && (
              <StaffPartnersSection actorRole={account.role} onFeedback={setActionFeedback} />
            )}

            {section === 'cosmetics' && (
              <StaffCosmeticsSection
                actorRole={account.role}
                onFeedback={setActionFeedback}
                onOpenFeaturesTab={() => setSection('features')}
              />
            )}

            {section === 'homepage' && (
              <StaffHomepageSection actorRole={account.role} onFeedback={setActionFeedback} />
            )}

            {section === 'features' && (
              <StaffFeaturesSection actorRole={account.role} onFeedback={setActionFeedback} />
            )}

            {section === 'team' && (
              <StaffTeamSection actorRole={account.role} onFeedback={setActionFeedback} />
            )}

            {section === 'announcements' && (
              <StaffAnnouncementsSection onFeedback={setActionFeedback} />
            )}

            {section === 'moderation' && (
              <StaffModerationSection onFeedback={setActionFeedback} />
            )}
          </div>
        </div>
      </div>

      {clearModalOpen && selectedPlayer && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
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
                    Clear All Maple Shards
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
                  {selectedPlayer.shardsBalance.toLocaleString()} Maple Shards
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between">
                <span className="text-slate-600 dark:text-[#A5A09B]">Balance After Clearing</span>
                <span className="font-mono font-extrabold tabular-nums text-red-700 dark:text-red-300">
                  0 Maple Shards
                </span>
              </div>
              <p className="mt-2.5 text-[11px] leading-relaxed text-red-800 dark:text-red-200">
                This permanently removes all Maple Shards from {selectedPlayer.handle}&apos;s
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
                  className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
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
                  className="rounded-xl border border-slate-900/15 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#2A2A31] dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 dark:bg-red-500 dark:hover:bg-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{busy ? 'Clearing...' : "Confirm Clear All Maple Shards"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {deleteModalOpen && selectedPlayer && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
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
                  className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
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
                  className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 focus:border-red-500 focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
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
                  className="rounded-xl border border-slate-900/15 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#2A2A31] dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6]"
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
          className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-slate-950/65 p-4 backdrop-blur-xs"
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
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-900/15 bg-white shadow-2xl dark:border-white/15 dark:bg-[#19191D]"
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-900/10 px-6 pt-5 pb-3 dark:border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FFF3EC] text-[#E25303] dark:bg-[#2A1407] dark:text-[#F09A5A]">
                  <Gavel className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="new-punishment-dialog-title"
                    className="font-display text-base font-extrabold text-slate-950 dark:text-white"
                  >
                    New Punishment
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                    Platform-specific reasons with automated history escalation and cross-account linking.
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
              <div className="mx-6 mt-3 shrink-0 rounded-xl border border-red-500/30 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:bg-red-950/45 dark:text-red-300">
                {punishModalError}
              </div>
            )}

            <form
              onSubmit={(e) => void handleCreatePunishment(e)}
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-6 py-4">
              {/* 1. Punishment Platform */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-950 dark:text-white">
                  1. Punishment Platform
                </label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {PUNISHMENT_PLATFORM_ORDER.map((plat) => {
                    const active = punishPlatform === plat;
                    return (
                      <button
                        key={plat}
                        type="button"
                        onClick={() => {
                          setPunishPlatform(plat);
                          const firstForPlat = reasonsList.find(
                            (r) => r.platform === plat && r.isActive,
                          );
                          setPunishSelectedReasonId(firstForPlat?.id ?? null);
                          setPunishEscalationPreview(null);
                          if (firstForPlat?.escalationSteps[0]) {
                            setPunishType(firstForPlat.escalationSteps[0].punishmentType);
                            if (firstForPlat.escalationSteps[0].durationMinutes) {
                              setPunishDurationMinutes(
                                String(firstForPlat.escalationSteps[0].durationMinutes),
                              );
                            }
                          }
                          void searchPunishmentTargets(punishTargetQuery, plat);
                        }}
                        className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                          active
                            ? 'border-[#E25303] bg-[#E25303] text-white dark:border-white dark:bg-white dark:text-black'
                            : 'border-slate-900/12 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:hover:bg-[#1F1F25] dark:border-white/12 dark:bg-[#141416] dark:text-[#D2CCC6]'
                        }`}
                      >
                        {PUNISHMENT_PLATFORM_LABELS[plat]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Punishment Target (Search enabled on ALL 4 platforms) */}
              <div className="space-y-2.5 rounded-xl border border-slate-900/10 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-[#141416]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-bold text-slate-950 dark:text-white">
                    2. Punishment Target ({PUNISHMENT_PLATFORM_LABELS[punishPlatform]})
                  </label>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                    {punishPlatform === 'discord'
                      ? 'Discord ID + Search'
                      : punishPlatform === 'client'
                        ? 'Minecraft UUID / Username + Search'
                        : 'Email + Search'}
                  </span>
                </div>

                {/* Search Target bar (all 4 platforms) */}
                <div className="relative">
                  <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={punishTargetQuery}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPunishTargetQuery(val);
                      setPunishManualIdent(val);
                      void searchPunishmentTargets(val, punishPlatform);
                    }}
                    placeholder={`Search target (${
                      punishPlatform === 'discord'
                        ? 'Discord ID, username, handle'
                        : punishPlatform === 'client'
                          ? 'Minecraft UUID, IGN, handle'
                          : 'Email address, handle'
                    })...`}
                    className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                  />
                </div>

                {punishSelectedCandidate && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/35 bg-emerald-50/80 px-3 py-2 text-xs dark:border-emerald-400/30 dark:bg-emerald-950/35">
                    <div>
                      <p className="font-bold text-slate-950 dark:text-white">
                        Selected:{' '}
                        {punishSelectedCandidate.handle ??
                          punishSelectedCandidate.email ??
                          punishSelectedCandidate.discordId ??
                          punishSelectedCandidate.minecraftUsername}
                        {punishSelectedCandidate.discordId
                          ? ` · DC ID: ${punishSelectedCandidate.discordId}`
                          : ''}
                        {punishSelectedCandidate.minecraftUsername
                          ? ` · MC: ${punishSelectedCandidate.minecraftUsername}`
                          : ''}
                        {punishSelectedCandidate.email
                          ? ` · ${punishSelectedCandidate.email}`
                          : ''}
                      </p>
                      <p className="font-mono text-[11px] text-slate-600 dark:text-[#A5A09B]">
                        Prior total punishments: {punishSelectedCandidate.priorPunishmentsCount}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPunishSelectedCandidate(null)}
                      className="rounded px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-white dark:hover:bg-white/[0.08] dark:text-[#D2CCC6]"
                    >
                      Clear
                    </button>
                  </div>
                )}

                {punishTargetCandidates.length > 0 && !punishSelectedCandidate && (
                  <div className="max-h-36 space-y-1 overflow-y-auto pt-0.5">
                    {punishTargetCandidates.map((cand, idx) => (
                      <button
                        key={cand.userId ?? `${cand.discordId ?? ''}_${cand.minecraftUuid ?? ''}_${idx}`}
                        type="button"
                        onClick={() => {
                          setPunishSelectedCandidate(cand);
                          setPunishTargetQuery(
                            cand.handle ?? cand.email ?? cand.discordId ?? cand.minecraftUuid ?? '',
                          );
                          setPunishManualIdent(cand.handle ?? '');
                          setPunishManualDiscordId(cand.discordId ?? '');
                          setPunishManualMinecraftUuid(cand.minecraftUuid ?? '');
                          setPunishManualEmail(cand.email ?? '');
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-900/10 bg-white px-3 py-2 text-left text-[11px] hover:border-[#E25303] dark:border-white/10 dark:bg-[#0D0D0F]"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-bold text-slate-950 dark:text-white">
                            {cand.handle ?? cand.email ?? cand.minecraftUsername ?? cand.discordId ?? 'Unlinked'}
                          </span>
                          {cand.discordId && (
                            <span className="ml-2 font-mono text-slate-500 dark:text-[#A5A09B]">
                              DC: {cand.discordId}
                            </span>
                          )}
                          {cand.minecraftUsername && (
                            <span className="ml-2 text-slate-500 dark:text-[#A5A09B]">
                              MC: {cand.minecraftUsername}
                            </span>
                          )}
                          {cand.email && (
                            <span className="ml-2 text-slate-500 dark:text-[#A5A09B]">
                              {cand.email}
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 font-mono text-[10px] text-slate-500 dark:text-[#A5A09B]">
                          {cand.priorPunishmentsCount} prior
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Primary Platform Target Field */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {punishPlatform === 'discord' && (
                    <input
                      type="text"
                      value={punishManualDiscordId}
                      onChange={(e) => setPunishManualDiscordId(e.target.value)}
                      placeholder="Discord ID (e.g. 999888777666555444)"
                      className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white sm:col-span-2"
                    />
                  )}
                  {punishPlatform === 'client' && (
                    <input
                      type="text"
                      value={punishManualMinecraftUuid}
                      onChange={(e) => setPunishManualMinecraftUuid(e.target.value)}
                      placeholder="Minecraft UUID or Username (IGN)"
                      className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white sm:col-span-2"
                    />
                  )}
                  {(punishPlatform === 'website' || punishPlatform === 'support') && (
                    <input
                      type="email"
                      value={punishManualEmail}
                      onChange={(e) => setPunishManualEmail(e.target.value)}
                      placeholder="Member Email (e.g. player@example.com)"
                      className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-950 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white sm:col-span-2"
                    />
                  )}
                </div>
              </div>

              {/* 3. Selectable Reason + Escalation Ladder */}
              <div className="space-y-2.5 rounded-xl border border-slate-900/10 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-[#141416]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-bold text-slate-950 dark:text-white">
                    3. Reason &amp; Escalation Tier ({PUNISHMENT_PLATFORM_LABELS[punishPlatform]})
                  </label>
                  {account?.role === 'admin' && (
                    <button
                      type="button"
                      onClick={() => openReasonManagerModal(punishPlatform)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-900/15 bg-white px-2 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 dark:hover:bg-[#2A2A31] dark:border-white/15 dark:bg-[#202024] dark:text-white"
                    >
                      <Settings2 className="h-3 w-3" />
                      <span>Edit Reasons (Admin)</span>
                    </button>
                  )}
                </div>

                {(() => {
                  const platformReasons = reasonsList.filter(
                    (r) => r.platform === punishPlatform && r.isActive,
                  );
                  if (platformReasons.length === 0) {
                    return (
                      <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                        No configured reasons for {PUNISHMENT_PLATFORM_LABELS[punishPlatform]} yet.
                      </p>
                    );
                  }
                  return (
                    <div className="flex flex-wrap gap-1.5">
                      {platformReasons.map((reason) => {
                        const active = punishSelectedReasonId === reason.id;
                        return (
                          <button
                            key={reason.id}
                            type="button"
                            onClick={() => {
                              setPunishSelectedReasonId(reason.id);
                              void fetchEscalationPreview({
                                reasonId: reason.id,
                                applyRecommended: punishUseEscalation,
                                candidate: punishSelectedCandidate,
                                discordId: punishManualDiscordId,
                                mcUuid: punishManualMinecraftUuid,
                                email: punishManualEmail,
                                ident: punishManualIdent || punishTargetQuery,
                              });
                            }}
                            className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                              active
                                ? 'border-[#E25303] bg-[#E25303] text-white dark:border-white dark:bg-white dark:text-black'
                                : 'border-slate-900/12 bg-white text-slate-700 hover:bg-slate-100 dark:hover:bg-[#1F1F25] dark:border-white/15 dark:bg-[#0D0D0F] dark:text-[#D2CCC6]'
                            }`}
                          >
                            {reason.label}
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}

                {punishEscalationPreview && (
                  <div className="rounded-lg border border-amber-500/35 bg-amber-50/90 px-3 py-2 text-[11px] text-amber-950 dark:border-amber-400/30 dark:bg-amber-950/35 dark:text-amber-100">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-bold">
                        History Check: {punishEscalationPreview.priorOffensesCount} prior offense(s) for{' '}
                        {punishEscalationPreview.reasonLabel} → Next is Offense #
                        {punishEscalationPreview.nextOffenseNumber} (
                        {PUNISHMENT_TYPE_LABELS[punishEscalationPreview.recommendedPunishmentType]}
                        {punishEscalationPreview.recommendedDurationMinutes
                          ? ` · ${formatDurationMinutesShort(punishEscalationPreview.recommendedDurationMinutes)}`
                          : ''}
                        )
                      </p>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold">
                        <input
                          type="checkbox"
                          checked={punishUseEscalation}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setPunishUseEscalation(checked);
                            if (checked && punishEscalationPreview) {
                              setPunishType(punishEscalationPreview.recommendedPunishmentType);
                              if (punishEscalationPreview.recommendedDurationMinutes) {
                                setPunishDurationMinutes(
                                  String(punishEscalationPreview.recommendedDurationMinutes),
                                );
                              }
                            }
                          }}
                          className="accent-[#E25303]"
                        />
                        <span>Auto-escalate</span>
                      </label>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-[#D2CCC6]">
                      Action / Punishment Tier
                    </label>
                    <MapleSelect
                      size="sm"
                      aria-label="Punishment type"
                      value={punishType}
                      onChange={(v) => {
                        setPunishType(v as PunishmentType);
                        setPunishUseEscalation(false);
                      }}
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
                  {(punishType === 'temp_ban' || punishType === 'mute') && (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 dark:text-[#D2CCC6]">
                        Duration (Minutes)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={5256000}
                        value={punishDurationMinutes}
                        onChange={(e) => {
                          setPunishDurationMinutes(e.target.value);
                          setPunishUseEscalation(false);
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                      />
                    </div>
                  )}
                </div>

                {(punishType === 'temp_ban' || punishType === 'mute') && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      {label: '1 Hour', mins: '60'},
                      {label: '24 Hours', mins: '1440'},
                      {label: '7 Days', mins: '10080'},
                      {label: '30 Days', mins: '43200'},
                    ].map((preset) => (
                      <button
                        key={preset.mins}
                        type="button"
                        onClick={() => {
                          setPunishDurationMinutes(preset.mins);
                          setPunishUseEscalation(false);
                        }}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                          punishDurationMinutes === preset.mins
                            ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                            : 'border border-slate-900/12 bg-white text-slate-700 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-[#D2CCC6]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                )}

                <textarea
                  rows={2}
                  value={punishReasonText}
                  onChange={(e) => setPunishReasonText(e.target.value)}
                  placeholder="Optional staff notes or incident context..."
                  className="w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                />
              </div>

              {/* 4. Evidence (file, image, text, video, link) */}
              <div className="space-y-2 rounded-xl border border-slate-900/10 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-[#141416]">
                <p className="text-xs font-bold text-slate-950 dark:text-white">
                  4. Evidence ({punishDraftEvidences.length} attached · File, Image, Text, Video, or Link)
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
                      setDraftEvType(v as ActivePunishmentEvidenceType);
                      setDraftEvDataUrl('');
                      setDraftEvFileName('');
                      setDraftEvUrl('');
                      setDraftEvNote('');
                    }}
                    options={[
                      {value: 'image', label: 'Image (Screenshot)'},
                      {value: 'file', label: 'File (.log, .txt, .pdf, .zip)'},
                      {value: 'video', label: 'Video (Clip or URL)'},
                      {value: 'text', label: 'Text (Excerpt / Note)'},
                      {value: 'link', label: 'Link (URL)'},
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

                {(draftEvType === 'image' || draftEvType === 'file') && (
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-900/15 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 dark:hover:bg-[#2A2A31] dark:border-white/15 dark:bg-[#202024] dark:text-white">
                      <ImagePlus className="h-3.5 w-3.5" />
                      <span>{draftEvFileName || `Choose ${draftEvType} upload`}</span>
                      <input
                        type="file"
                        className="sr-only"
                        accept={
                          draftEvType === 'image'
                            ? 'image/png,image/jpeg,image/webp,image/gif'
                            : '.log,.txt,.json,.csv,.pdf,.zip,text/plain'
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
                      Add Evidence
                    </button>
                  </div>
                )}

                {draftEvType === 'video' && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-900/15 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 dark:hover:bg-[#2A2A31] dark:border-white/15 dark:bg-[#202024] dark:text-white">
                        <Video className="h-3.5 w-3.5" />
                        <span>{draftEvFileName || 'Upload MP4 / WebM / MOV (max 8 MB)'}</span>
                        <input
                          type="file"
                          className="sr-only"
                          accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            readEvidenceFile(
                              f,
                              'video',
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
                      <span className="text-[11px] text-slate-500 dark:text-[#A5A09B]">or</span>
                      <input
                        type="url"
                        value={draftEvUrl}
                        onChange={(e) => setDraftEvUrl(e.target.value)}
                        placeholder="Paste video clip URL (https://...)"
                        className="min-w-[180px] flex-1 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-950 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={handleAddDraftEvidence}
                        className="rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white dark:bg-white dark:text-black"
                      >
                        Add Video
                      </button>
                    </div>
                  </div>
                )}

                {draftEvType === 'link' && (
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
                      Add Link
                    </button>
                  </div>
                )}

                {draftEvType === 'text' && (
                  <div className="flex flex-col gap-2">
                    <textarea
                      rows={2}
                      value={draftEvNote}
                      onChange={(e) => setDraftEvNote(e.target.value)}
                      placeholder="Paste chat transcript or write staff evidence text..."
                      className="w-full rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-950 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={handleAddDraftEvidence}
                      className="self-start rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white dark:bg-white dark:text-black"
                    >
                      Add Text Evidence
                    </button>
                  </div>
                )}
              </div>
              </div>

              {/* Sticky Footer: 5. Punishment ID & Submit Actions */}
              <div className="shrink-0 space-y-2.5 border-t border-slate-900/10 bg-slate-50/90 px-6 py-3.5 dark:border-white/10 dark:bg-[#141416]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-950 dark:text-white">
                    <Lock className="h-3.5 w-3.5 text-[#E25303] dark:text-[#F09A5A]" />
                    <span>5. Punishment ID</span>
                  </div>
                  <input
                    type="text"
                    readOnly
                    aria-label="Auto-generated Punishment ID format"
                    value="Auto-generated on submit (ABC1234 format) · Locked"
                    className="w-full max-w-xs cursor-not-allowed rounded-lg border border-slate-900/10 bg-slate-200/75 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-600 focus:outline-none dark:border-white/10 dark:bg-[#202024] dark:text-[#A5A09B]"
                  />
                </div>

                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setNewPunishModalOpen(false)}
                    className="rounded-xl border border-slate-900/15 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#2A2A31] dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6]"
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
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Admin Punishment Reasons & Escalation Ladder Modal */}
      {reasonManagerOpen && account?.role === 'admin' && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-slate-950/65 p-4 backdrop-blur-xs"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) {
              setReasonManagerOpen(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reason-manager-dialog-title"
            className="my-8 max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-900/15 bg-white p-6 shadow-2xl dark:border-white/15 dark:bg-[#19191D]"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-900/10 pb-3 dark:border-white/10">
              <div>
                <h2
                  id="reason-manager-dialog-title"
                  className="font-display text-base font-extrabold text-slate-950 dark:text-white"
                >
                  Admin Punishment Reasons &amp; Escalation Matrix
                </h2>
                <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                  Configure selectable reasons and automatic multi-offense escalation per platform.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close reason manager"
                onClick={() => setReasonManagerOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-[#A5A09B] dark:hover:bg-[#202024]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {reasonManagerError && (
              <div className="mt-3 rounded-xl border border-red-500/30 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:bg-red-950/45 dark:text-red-300">
                {reasonManagerError}
              </div>
            )}

            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PUNISHMENT_PLATFORM_ORDER.map((plat) => (
                <button
                  key={plat}
                  type="button"
                  onClick={() => {
                    setReasonManagerPlatform(plat);
                    if (!editingReasonId) {
                      resetReasonEditorForm(plat);
                    }
                  }}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                    reasonManagerPlatform === plat
                      ? 'border-[#E25303] bg-[#E25303] text-white dark:border-white dark:bg-white dark:text-black'
                      : 'border-slate-900/12 bg-slate-50 text-slate-700 dark:border-white/12 dark:bg-[#141416] dark:text-[#D2CCC6]'
                  }`}
                >
                  {PUNISHMENT_PLATFORM_LABELS[plat]}
                </button>
              ))}
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Existing Reasons List */}
              <div className="space-y-2 lg:col-span-5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-slate-950 dark:text-white">
                    {PUNISHMENT_PLATFORM_LABELS[reasonManagerPlatform]} Reasons
                  </p>
                  <button
                    type="button"
                    onClick={() => resetReasonEditorForm(reasonManagerPlatform)}
                    className="text-[11px] font-semibold text-[#E25303] hover:underline dark:text-[#F09A5A]"
                  >
                    + New Reason
                  </button>
                </div>
                <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                  {allReasonsAdmin
                    .filter((r) => r.platform === reasonManagerPlatform)
                    .map((r) => (
                      <div
                        key={r.id}
                        className={`rounded-xl border p-2.5 text-xs ${
                          editingReasonId === r.id
                            ? 'border-[#E25303] bg-[#FFF3EC] dark:border-[#F09A5A] dark:bg-[#2A1407]'
                            : 'border-slate-900/10 bg-slate-50 dark:border-white/10 dark:bg-[#141416]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-bold text-slate-950 dark:text-white">{r.label}</p>
                            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                              {r.escalationSteps.length} tier(s){!r.isActive ? ' · Inactive' : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingReasonId(r.id);
                                setReasonManagerPlatform(r.platform);
                                setReasonFormLabel(r.label);
                                setReasonFormDesc(r.description);
                                setReasonFormSortOrder(String(r.sortOrder));
                                setReasonFormActive(r.isActive);
                                setReasonFormSteps(
                                  r.escalationSteps.map((st) => ({...st})),
                                );
                              }}
                              className="rounded border border-slate-900/15 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:hover:bg-[#2A2A31] dark:border-white/15 dark:bg-[#202024] dark:text-white"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDeletePunishmentReason(r.id)}
                              aria-label={`Delete ${r.label}`}
                              className="rounded border border-red-500/25 bg-red-50 p-1 text-red-600 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-300"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {r.escalationSteps.map((st) => (
                            <span
                              key={st.offenseNumber}
                              className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:bg-[#0D0D0F] dark:text-[#D2CCC6]"
                            >
                              #{st.offenseNumber}: {PUNISHMENT_TYPE_LABELS[st.punishmentType]}
                              {st.durationMinutes
                                ? ` (${formatDurationMinutesShort(st.durationMinutes)})`
                                : ''}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                </div>
              </div>

              {/* Reason Editor Form */}
              <form
                onSubmit={(e) => void handleSavePunishmentReason(e)}
                className="space-y-3 rounded-xl border border-slate-900/10 bg-slate-50 p-4 lg:col-span-7 dark:border-white/10 dark:bg-[#141416]"
              >
                <p className="text-xs font-bold text-slate-950 dark:text-white">
                  {editingReasonId ? 'Edit Reason & Escalation' : 'Create New Platform Reason'}
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    required
                    type="text"
                    value={reasonFormLabel}
                    onChange={(e) => setReasonFormLabel(e.target.value)}
                    placeholder="Reason label (e.g. Spamming)"
                    className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-950 sm:col-span-2 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                  />
                  <input
                    type="number"
                    min={0}
                    max={9999}
                    value={reasonFormSortOrder}
                    onChange={(e) => setReasonFormSortOrder(e.target.value)}
                    placeholder="Sort"
                    className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                  />
                </div>
                <input
                  type="text"
                  value={reasonFormDesc}
                  onChange={(e) => setReasonFormDesc(e.target.value)}
                  placeholder="Optional guideline description for staff..."
                  className="w-full rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-950 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                />

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-bold text-slate-800 dark:text-[#D2CCC6]">
                      Escalation Steps (Offense #1 → Next)
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setReasonFormSteps((prev) => [
                          ...prev,
                          {
                            offenseNumber: prev.length + 1,
                            punishmentType: 'perm_ban',
                            durationMinutes: null,
                            label: `Offense #${prev.length + 1}`,
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1 rounded bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-white dark:bg-white dark:text-black"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Add Tier</span>
                    </button>
                  </div>

                  <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                    {reasonFormSteps.map((step, idx) => (
                      <div
                        key={idx}
                        className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-900/10 bg-white p-2 text-xs dark:border-white/10 dark:bg-[#0D0D0F]"
                      >
                        <span className="w-8 font-mono text-[11px] font-bold text-[#E25303] dark:text-[#F09A5A]">
                          #{idx + 1}
                        </span>
                        <MapleSelect
                          size="sm"
                          aria-label={`Step ${idx + 1} punishment type`}
                          value={step.punishmentType}
                          onChange={(val) => {
                            const nextType = val as PunishmentType;
                            setReasonFormSteps((prev) =>
                              prev.map((s, sIdx) =>
                                sIdx === idx
                                  ? {
                                      ...s,
                                      punishmentType: nextType,
                                      durationMinutes:
                                        nextType === 'mute' || nextType === 'temp_ban'
                                          ? s.durationMinutes ?? 60
                                          : null,
                                    }
                                  : s,
                              ),
                            );
                          }}
                          options={[
                            {value: 'warning', label: 'Warning'},
                            {value: 'mute', label: 'Mute'},
                            {value: 'kick', label: 'Kick'},
                            {value: 'temp_ban', label: 'Temp Ban'},
                            {value: 'perm_ban', label: 'Perm Ban'},
                          ]}
                        />
                        {(step.punishmentType === 'mute' || step.punishmentType === 'temp_ban') && (
                          <input
                            type="number"
                            min={1}
                            placeholder="Mins"
                            value={step.durationMinutes ?? 60}
                            onChange={(e) => {
                              const mins = Math.max(1, Number.parseInt(e.target.value || '60', 10) || 60);
                              setReasonFormSteps((prev) =>
                                prev.map((s, sIdx) =>
                                  sIdx === idx ? {...s, durationMinutes: mins} : s,
                                ),
                              );
                            }}
                            className="w-20 rounded border border-slate-900/12 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                          />
                        )}
                        <input
                          type="text"
                          value={step.label}
                          onChange={(e) => {
                            const lbl = e.target.value;
                            setReasonFormSteps((prev) =>
                              prev.map((s, sIdx) => (sIdx === idx ? {...s, label: lbl} : s)),
                            );
                          }}
                          placeholder="Tier description"
                          className="min-w-[110px] flex-1 rounded border border-slate-900/12 bg-slate-50 px-2 py-1 text-[11px] text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                        />
                        {reasonFormSteps.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setReasonFormSteps((prev) =>
                                prev
                                  .filter((_, sIdx) => sIdx !== idx)
                                  .map((s, sIdx) => ({...s, offenseNumber: sIdx + 1})),
                              )
                            }
                            className="text-red-500 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-[#D2CCC6]">
                  <input
                    type="checkbox"
                    checked={reasonFormActive}
                    onChange={(e) => setReasonFormActive(e.target.checked)}
                    className="accent-[#E25303]"
                  />
                  <span>Active in staff punishment form</span>
                </label>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-lg bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
                  >
                    {editingReasonId ? 'Update Reason' : 'Create Reason'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
