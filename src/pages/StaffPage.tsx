import {FormEvent, useCallback, useEffect, useRef, useState} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Coins,
  CreditCard,
  Crown,
  Inbox,
  Plus,
  RefreshCw,
  Search,
  Send,
  Shield,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {MaplePlusBadge} from '../components/MaplePlusBadge';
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
  | 'support'
  | 'audit'
  | 'access';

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
  const {account, isLoadingAuth, navigate, refreshSession} = usePlatform();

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

  const loadAllStaffData = useCallback(async () => {
    if (!isStaff) return;
    await Promise.all([
      loadOverview(),
      loadPayments(),
      loadPlayers(),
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
      setActionFeedback({ok: true, text: `Updated @${res.data.player.handle}.`});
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
          `Cleared Maple Leaf's balance for @${res.data.player.handle} (now 0 Maple Leaf's).`,
      });
      await Promise.all([loadOverview(), loadPlayers(), loadAuditLogs()]);
      await refreshSession();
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
        <div className="mx-auto max-w-4xl px-4 text-center text-sm text-slate-600 dark:text-[#E8C5B3]">
          Loading...
        </div>
      </section>
    );
  }

  if (!account || !isStaff) {
    return (
      <section className="py-20 sm:py-28">
        <div className="mx-auto max-w-md px-4 text-center">
          <p className="font-mono text-5xl font-extrabold text-[#E25303] dark:text-[#FFB58A]">
            404
          </p>
          <h1 className="mt-3 font-display text-2xl font-extrabold tracking-tight text-slate-950 dark:text-white">
            Page not found
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-[#E8C5B3]">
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
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#E25303] dark:text-[#FFB58A]">
              <Shield className="h-3.5 w-3.5" />
              <span>Maple Operations · @{account.handle} · {account.role.toUpperCase()}</span>
            </p>
            <h1 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-slate-950 dark:text-white">
              Panel
            </h1>
          </div>

          <button
            type="button"
            onClick={() => void loadAllStaffData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#2E1001] dark:text-[#F4D9CA]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh Data</span>
          </button>
        </div>

        {/* KPI Overview Strip */}
        {overview && (
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#2E1001]/90">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                Completed Tebex Revenue
              </p>
              <p className="mt-1 font-mono text-xl font-extrabold tabular-nums text-slate-950 dark:text-white">
                {formatMoney(overview.completedRevenueCents, 'USD')}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#C99B83]">
                {overview.completedPaymentsCount} completed · {overview.pendingPaymentsCount} pending
              </p>
            </div>

            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#2E1001]/90">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                Players
              </p>
              <p className="mt-1 font-mono text-xl font-extrabold tabular-nums text-slate-950 dark:text-white">
                {overview.totalPlayers.toLocaleString()}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#C99B83]">
                {overview.betaTesters} beta · {overview.maplePlusSubscribersCount} Maple+ · {overview.suspendedPlayers + overview.bannedPlayers} restricted
              </p>
            </div>

            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#2E1001]/90">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                Maple Leaf&apos;s in Circulation
              </p>
              <p className="mt-1 font-mono text-xl font-extrabold tabular-nums text-[#E25303] dark:text-[#FFB58A]">
                {overview.totalShardsIssued.toLocaleString()}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#C99B83]">
                {overview.discordLinkedCount} Discord · {overview.minecraftLinkedCount} Minecraft
              </p>
            </div>

            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#2E1001]/90">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                Support Queue
              </p>
              <p className="mt-1 font-mono text-xl font-extrabold tabular-nums text-slate-950 dark:text-white">
                {overview.openTicketsCount} open
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#C99B83]">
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
            <nav className="flex flex-row gap-1 overflow-x-auto rounded-xl border border-slate-900/10 bg-white/95 p-1.5 lg:flex-col dark:border-white/12 dark:bg-[#2E1001]/90">
              {[
                {id: 'payments' as const, label: 'Payments', icon: CreditCard},
                {id: 'webhooks' as const, label: 'Tebex Webhooks', icon: RefreshCw},
                {id: 'financial' as const, label: 'Financial Audit', icon: Coins},
                {id: 'players' as const, label: 'Players', icon: Users},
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
                        : 'text-slate-700 hover:bg-slate-100 dark:text-[#F4D9CA] dark:hover:bg-[#381402]'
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
                        className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#160701] dark:text-white"
                      />
                    </div>
                    <select
                      value={paymentStatusFilter}
                      onChange={(e) => setPaymentStatusFilter(e.target.value)}
                      className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                    >
                      <option value="all">All statuses</option>
                      <option value="pending">Pending</option>
                      <option value="completed">Completed</option>
                      <option value="refunded">Refunded</option>
                      <option value="disputed">Disputed</option>
                      <option value="failed">Failed</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => void loadPayments()}
                      className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#2E1001] dark:text-white"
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
                    className="grid grid-cols-1 gap-3 rounded-xl border border-[#E25303]/25 bg-white p-4 sm:grid-cols-3 dark:border-white/15 dark:bg-[#2E1001]"
                  >
                    <input
                      required
                      value={newPayIdent}
                      onChange={(e) => setNewPayIdent(e.target.value)}
                      placeholder="Player @handle or email"
                      className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                    />
                    <select
                      value={newPayBundleId}
                      onChange={(e) => {
                        setNewPayBundleId(e.target.value);
                        const b = MAPLE_SHARDS_BUNDLES.find((x) => x.id === e.target.value);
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
                      className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                    >
                      {MAPLE_SHARDS_BUNDLES.map((b) => {
                        const discounted = calculateDiscountedUsd(
                          b.basePriceUsd,
                          activeShardsDiscount.activePercent,
                        );
                        return (
                          <option key={b.id} value={b.id}>
                            {b.name} (${discounted.toFixed(2)} · -{activeShardsDiscount.activePercent}%)
                          </option>
                        );
                      })}
                    </select>
                    <input
                      type="number"
                      required
                      value={newPayShards}
                      onChange={(e) => setNewPayShards(e.target.value)}
                      placeholder="Maple Leaf's amount"
                      className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                    />
                    <select
                      value={newPayProvider}
                      onChange={(e) => {
                        const nextProvider = e.target.value;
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
                      className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                    >
                      <option value="manual_grant">Manual Grant (No USD Received)</option>
                      <option value="stripe">Stripe (Legacy Audit Only)</option>
                      <option value="paypal">PayPal (Legacy Audit Only)</option>
                    </select>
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
                      className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-950 disabled:opacity-55 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                    />
                    <input
                      value={newPayTxId}
                      onChange={(e) => setNewPayTxId(e.target.value)}
                      placeholder="External Reference / Tx ID (Legacy)"
                      className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                    />
                    <input
                      value={newPayPayerEmail}
                      onChange={(e) => setNewPayPayerEmail(e.target.value)}
                      placeholder="Payer checkout email"
                      className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                    />
                    <input
                      value={newPayMethod}
                      onChange={(e) => setNewPayMethod(e.target.value)}
                      placeholder="Payment method (manual/card)"
                      className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                    />
                    <select
                      value={newPayStatus}
                      onChange={(e) => setNewPayStatus(e.target.value as PaymentStatus)}
                      className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                    >
                      <option value="completed">completed (credits Maple Leaf&apos;s)</option>
                      <option value="pending">pending</option>
                      <option value="disputed">disputed</option>
                      <option value="failed">failed</option>
                    </select>
                    <input
                      value={newPayNotes}
                      onChange={(e) => setNewPayNotes(e.target.value)}
                      placeholder="Internal staff notes (manual grants do not record USD)"
                      className="sm:col-span-2 rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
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
                  <div className="overflow-x-auto rounded-xl border border-slate-900/10 bg-white/95 xl:col-span-7 dark:border-white/12 dark:bg-[#2E1001]/90">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-900/10 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:text-[#C99B83]">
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
                            <td colSpan={5} className="px-4 py-8 text-center text-slate-500 dark:text-[#C99B83]">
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
                                    ? 'bg-[#FFF3EC] dark:bg-[#3E1603]'
                                    : 'hover:bg-slate-50 dark:hover:bg-[#381402]/60'
                                }`}
                              >
                                <td className="px-3.5 py-2.5">
                                  <p className="font-mono font-semibold text-slate-950 dark:text-white">
                                    {p.id}
                                  </p>
                                  <p className="text-[11px] text-slate-500 dark:text-[#C99B83]">
                                    {p.provider} · {new Date(p.createdAtIso).toLocaleDateString()}
                                  </p>
                                </td>
                                <td className="px-3.5 py-2.5">
                                  <p className="font-semibold text-slate-950 dark:text-white">
                                    @{p.playerHandle}
                                  </p>
                                  <p className="text-[11px] text-slate-500 dark:text-[#C99B83]">
                                    {p.bundleName}
                                  </p>
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-mono font-bold tabular-nums text-[#E25303] dark:text-[#FFB58A]">
                                  {p.shardsAmount.toLocaleString()}
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-950 dark:text-white">
                                  {formatPaymentAmount(p)}
                                </td>
                                <td className="px-3.5 py-2.5 font-mono text-[11px] font-semibold uppercase text-slate-700 dark:text-[#F4D9CA]">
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
                  <div className="rounded-xl border border-slate-900/10 bg-white/95 p-5 xl:col-span-5 dark:border-white/12 dark:bg-[#2E1001]/90">
                    {!selectedPayment ? (
                      <p className="text-xs text-slate-500 dark:text-[#C99B83]">
                        Select a payment record to view full details, external transaction IDs, payer
                        email, and manage refund/completion status.
                      </p>
                    ) : (
                      <div className="space-y-4">
                        <div className="border-b border-slate-900/10 pb-3 dark:border-white/10">
                          <p className="font-mono text-xs font-bold text-[#E25303] dark:text-[#FFB58A]">
                            {selectedPayment.id}
                          </p>
                          <h2 className="mt-0.5 font-display text-lg font-bold text-slate-950 dark:text-white">
                            {selectedPayment.bundleName}
                          </h2>
                        </div>

                        <dl className="grid grid-cols-2 gap-3 text-xs">
                          <div>
                            <dt className="text-slate-500 dark:text-[#C99B83]">Player Handle</dt>
                            <dd className="font-semibold text-slate-950 dark:text-white">
                              @{selectedPayment.playerHandle}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#C99B83]">Player User ID</dt>
                            <dd className="font-mono text-[11px] text-slate-800 dark:text-[#F4D9CA]">
                              {selectedPayment.userId ?? '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#C99B83]">Player Email</dt>
                            <dd className="break-all text-slate-800 dark:text-[#F4D9CA]">
                              {selectedPayment.playerEmail ?? '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#C99B83]">Payer Email</dt>
                            <dd className="break-all text-slate-800 dark:text-[#F4D9CA]">
                              {selectedPayment.payerEmail ?? '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#C99B83]">Amount</dt>
                            <dd className="font-mono font-bold tabular-nums text-slate-950 dark:text-white">
                              {formatPaymentAmount(selectedPayment)}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#C99B83]">Maple Leaf&apos;s Allocation</dt>
                            <dd className="font-mono font-bold tabular-nums text-[#E25303] dark:text-[#FFB58A]">
                              {selectedPayment.shardsAmount.toLocaleString()} (
                              {selectedPayment.shardsCredited ? 'credited' : 'not credited'})
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#C99B83]">Provider / Method</dt>
                            <dd className="text-slate-800 dark:text-[#F4D9CA]">
                              {selectedPayment.provider} / {selectedPayment.paymentMethod ?? '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#C99B83]">External Tx ID</dt>
                            <dd className="font-mono text-[11px] break-all text-slate-800 dark:text-[#F4D9CA]">
                              {selectedPayment.providerTxId ?? '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#C99B83]">Verification Source</dt>
                            <dd className="font-mono text-[11px] font-bold text-slate-950 dark:text-white">
                              {selectedPayment.verificationSource ?? 'staff_manual'} ·{' '}
                              {selectedPayment.deliveryStatus ?? 'pending'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500 dark:text-[#C99B83]">Reviewed By</dt>
                            <dd className="font-mono text-[11px] text-slate-800 dark:text-[#F4D9CA]">
                              {selectedPayment.reviewedByUserId ?? '—'}
                            </dd>
                          </div>
                          {selectedPayment.tebexPackageId && (
                            <div>
                              <dt className="text-slate-500 dark:text-[#C99B83]">Tebex Package ID</dt>
                              <dd className="font-mono text-[11px] text-slate-800 dark:text-[#F4D9CA]">
                                {selectedPayment.tebexPackageId}
                              </dd>
                            </div>
                          )}
                          {selectedPayment.tebexBasketIdent && (
                            <div>
                              <dt className="text-slate-500 dark:text-[#C99B83]">Basket Ident</dt>
                              <dd className="font-mono text-[11px] break-all text-slate-800 dark:text-[#F4D9CA]">
                                {selectedPayment.tebexBasketIdent}
                              </dd>
                            </div>
                          )}
                          {selectedPayment.tebexRecurringReference && (
                            <div>
                              <dt className="text-slate-500 dark:text-[#C99B83]">Recurring Ref</dt>
                              <dd className="font-mono text-[11px] break-all text-slate-800 dark:text-[#F4D9CA]">
                                {selectedPayment.tebexRecurringReference}
                              </dd>
                            </div>
                          )}
                          <div>
                            <dt className="text-slate-500 dark:text-[#C99B83]">Created</dt>
                            <dd className="font-mono text-[11px] text-slate-800 dark:text-[#F4D9CA]">
                              {new Date(selectedPayment.createdAtIso).toLocaleString()}
                            </dd>
                          </div>
                        </dl>

                        <div>
                          <label
                            htmlFor="payment-notes-edit"
                            className="block text-xs font-semibold text-slate-700 dark:text-[#F4D9CA]"
                          >
                            Internal Staff Notes
                          </label>
                          <textarea
                            id="payment-notes-edit"
                            rows={2}
                            value={paymentNoteDraft}
                            onChange={(e) => setPaymentNoteDraft(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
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
                                    : 'border border-slate-900/12 bg-slate-100 text-slate-700 hover:bg-slate-200 dark:border-white/15 dark:bg-[#381402] dark:text-[#F4D9CA]'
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
                      className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#160701] dark:text-white"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadWebhookEvents()}
                    className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#2E1001] dark:text-white"
                  >
                    Filter Webhooks
                  </button>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-900/10 bg-white/95 dark:border-white/12 dark:bg-[#2E1001]/90">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-900/10 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:text-[#C99B83]">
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
                          <td colSpan={5} className="px-4 py-8 text-center text-slate-500 dark:text-[#C99B83]">
                            No Tebex webhook deliveries recorded yet.
                          </td>
                        </tr>
                      ) : (
                        webhookEvents.map((ev) => (
                          <tr key={ev.id} className="hover:bg-slate-50 dark:hover:bg-[#381402]/50">
                            <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11px] text-slate-600 dark:text-[#E8C5B3]">
                              {new Date(ev.receivedAtIso).toLocaleString()}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <p className="font-mono font-semibold text-slate-950 dark:text-white">
                                {ev.eventType}
                              </p>
                              <p className="font-mono text-[11px] text-slate-500 dark:text-[#C99B83]">
                                {ev.id}
                              </p>
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-700 dark:text-[#F4D9CA]">
                              <p>{ev.tebexTransactionId ?? ev.tebexRecurringReference ?? '—'}</p>
                              <p className="text-slate-500 dark:text-[#C99B83]">
                                {ev.tebexBasketIdent ?? ev.userId ?? '—'}
                              </p>
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-[11px] font-bold">
                              {ev.signatureValid ? 'VALID' : 'INVALID'}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <p className="font-mono text-[11px] font-semibold uppercase text-[#E25303] dark:text-[#FFB58A]">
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
                      className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#160701] dark:text-white"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadFinancialLogs()}
                    className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#2E1001] dark:text-white"
                  >
                    Filter Financial Logs
                  </button>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-900/10 bg-white/95 dark:border-white/12 dark:bg-[#2E1001]/90">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-900/10 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:text-[#C99B83]">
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
                          <td colSpan={5} className="px-4 py-8 text-center text-slate-500 dark:text-[#C99B83]">
                            No financial audit events recorded yet.
                          </td>
                        </tr>
                      ) : (
                        financialLogs.map((log) => (
                          <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-[#381402]/50">
                            <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11px] text-slate-600 dark:text-[#E8C5B3]">
                              {new Date(log.createdAtIso).toLocaleString()}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <p className="font-mono font-semibold text-[#E25303] dark:text-[#FFB58A]">
                                {log.eventType}
                              </p>
                              <p className="font-mono text-[11px] text-slate-500 dark:text-[#C99B83]">
                                {log.source} ({log.actorType})
                              </p>
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-800 dark:text-[#F4D9CA]">
                              <p>{log.productId ?? '—'}</p>
                              <p className="text-slate-500 dark:text-[#C99B83]">
                                {log.userId ?? '—'}
                              </p>
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-700 dark:text-[#F4D9CA]">
                              <p>{log.tebexTransactionId ?? log.paymentRecordId ?? '—'}</p>
                              <p className="text-slate-500 dark:text-[#C99B83]">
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
                      className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#160701] dark:text-white"
                    />
                  </div>
                  <select
                    value={playerStatusFilter}
                    onChange={(e) => setPlayerStatusFilter(e.target.value)}
                    className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                  >
                    <option value="all">All statuses</option>
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                    <option value="banned">Banned</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void loadPlayers()}
                    className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#2E1001] dark:text-white"
                  >
                    Filter
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                  <div className="overflow-x-auto rounded-xl border border-slate-900/10 bg-white/95 xl:col-span-7 dark:border-white/12 dark:bg-[#2E1001]/90">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-900/10 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:text-[#C99B83]">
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
                                ? 'bg-[#FFF3EC] dark:bg-[#3E1603]'
                                : 'hover:bg-slate-50 dark:hover:bg-[#381402]/60'
                            }`}
                          >
                            <td className="px-3.5 py-2.5">
                              <p className="inline-flex items-center gap-1.5 font-semibold text-slate-950 dark:text-white">
                                <span>{pl.minecraftUsername ?? `@${pl.handle}`}</span>
                                {(pl.maplePlus ?? pl.maplePlusActive) && (
                                  <MaplePlusBadge sizeClassName="h-5 w-5" />
                                )}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-[#C99B83]">
                                {pl.minecraftUsername ? `@${pl.handle} · ` : ''}
                                {pl.email ?? 'Microsoft OAuth'}
                              </p>
                            </td>
                            <td className="px-3.5 py-2.5 text-[11px] text-slate-600 dark:text-[#E8C5B3]">
                              <p>MC: {pl.minecraftUsername ?? '—'}</p>
                              <p>DC: {pl.discordUsername ? `@${pl.discordUsername}` : '—'}</p>
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono font-bold tabular-nums text-[#E25303] dark:text-[#FFB58A]">
                              {pl.shardsBalance.toLocaleString()}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-[11px] uppercase text-slate-700 dark:text-[#F4D9CA]">
                              {pl.role} · {pl.accountStatus}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Player Detail Inspector */}
                  <div className="rounded-xl border border-slate-900/10 bg-white/95 p-5 xl:col-span-5 dark:border-white/12 dark:bg-[#2E1001]/90">
                    {!selectedPlayer ? (
                      <p className="text-xs text-slate-500 dark:text-[#C99B83]">
                        Select a player to view linked Discord/Minecraft profiles, moderate status,
                        toggle beta access, manage Maple+, adjust Maple Leaf&apos;s, or revoke
                        sessions.
                      </p>
                    ) : (
                      <div className="space-y-4">
                        <div className="flex items-start justify-between gap-2 border-b border-slate-900/10 pb-3 dark:border-white/10">
                          <div>
                            <h2 className="flex items-center gap-1.5 font-display text-lg font-bold text-slate-950 dark:text-white">
                              <span>
                                {selectedPlayer.minecraftUsername ?? `@${selectedPlayer.handle}`}
                              </span>
                              {(selectedPlayer.maplePlus ?? selectedPlayer.maplePlusActive) && (
                                <MaplePlusBadge sizeClassName="h-6 w-6" />
                              )}
                            </h2>
                            <p className="font-mono text-[11px] text-slate-500 dark:text-[#C99B83]">
                              @{selectedPlayer.handle} · {selectedPlayer.id} ·{' '}
                              {selectedPlayer.activeSessionsCount} active sessions
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleRevokePlayerSessions()}
                            className="rounded-lg border border-red-500/30 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-300"
                          >
                            Revoke Sessions
                          </button>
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
                                  : 'border border-slate-900/12 bg-slate-100 text-slate-700 dark:border-white/15 dark:bg-[#381402] dark:text-[#F4D9CA]'
                              }`}
                            >
                              {st}
                            </button>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-900/10 bg-slate-50 p-3 text-xs dark:border-white/10 dark:bg-[#160701]">
                          <div>
                            <p className="font-bold text-slate-950 dark:text-white">Beta Access</p>
                            <p className="text-[11px] text-slate-500 dark:text-[#C99B83]">
                              {selectedPlayer.betaAccess ? 'Authorized Beta Tester' : 'Standard Player'}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleUpdatePlayer({betaAccess: !selectedPlayer.betaAccess})
                            }
                            className="rounded-lg border border-slate-900/15 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 dark:border-white/15 dark:bg-[#2E1001] dark:text-white"
                          >
                            {selectedPlayer.betaAccess ? 'Revoke Beta' : 'Grant Beta'}
                          </button>
                        </div>

                        {account.role === 'admin' && (
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 dark:text-[#F4D9CA]">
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
                                        : 'border border-slate-900/12 bg-slate-100 text-slate-700 dark:border-white/15 dark:bg-[#381402] dark:text-[#F4D9CA]'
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
                              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-[#E8C5B3]">
                                {(selectedPlayer.maplePlus ?? selectedPlayer.maplePlusActive) &&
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
                              className="rounded-lg border border-amber-600/30 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-400/30 dark:bg-[#381402] dark:text-amber-200"
                            >
                              Grant 3M
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleUpdatePlayer({maplePlusAction: 'grant_6m'})}
                              className="rounded-lg border border-amber-600/30 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-400/30 dark:bg-[#381402] dark:text-amber-200"
                            >
                              Grant 6M
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleUpdatePlayer({maplePlusAction: 'grant_12m'})}
                              className="rounded-lg border border-amber-600/30 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-400/30 dark:bg-[#381402] dark:text-amber-200"
                            >
                              Grant 12M
                            </button>
                            {(selectedPlayer.maplePlus ?? selectedPlayer.maplePlusActive) && (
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

                        <div className="rounded-lg border border-slate-900/10 bg-slate-50 p-3 text-xs dark:border-white/10 dark:bg-[#160701]">
                          <p className="flex items-center gap-1.5 font-bold text-slate-950 dark:text-white">
                            <Coins className="h-3.5 w-3.5 text-[#E25303] dark:text-[#FFB58A]" />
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
                              className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#220B02] dark:text-white"
                            />
                            <input
                              type="text"
                              value={shardsReasonInput}
                              onChange={(e) => setShardsReasonInput(e.target.value)}
                              placeholder="Reason logged to payment ledger"
                              className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-950 dark:border-white/15 dark:bg-[#220B02] dark:text-white"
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
                                <p className="text-[11px] text-slate-500 dark:text-[#C99B83]">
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
                            className="block text-xs font-semibold text-slate-700 dark:text-[#F4D9CA]"
                          >
                            Internal Moderation Note
                          </label>
                          <div className="mt-1 flex gap-2">
                            <input
                              id="player-staff-note"
                              value={playerNoteDraft}
                              onChange={(e) => setPlayerNoteDraft(e.target.value)}
                              placeholder="Internal staff note..."
                              className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleUpdatePlayer({staffNote: playerNoteDraft})}
                              className="shrink-0 rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 dark:border-white/15 dark:bg-[#381402] dark:text-white"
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
                                  className="rounded-lg border border-slate-900/10 bg-slate-50 px-2.5 py-2 dark:border-white/10 dark:bg-[#160701]"
                                >
                                  <div className="flex items-center justify-between gap-2 font-mono">
                                    <span className="font-semibold text-red-700 dark:text-red-300">
                                      -{log.amountRemoved.toLocaleString()} Maple Leaf&apos;s ({log.previousBalance.toLocaleString()} → {log.newBalance.toLocaleString()})
                                    </span>
                                    <span className="text-slate-500 dark:text-[#C99B83]">
                                      by @{log.actorHandle}
                                    </span>
                                  </div>
                                  <p className="mt-0.5 text-slate-600 dark:text-[#E8C5B3]">
                                    {log.reason ?? 'No reason provided'} ·{' '}
                                    {new Date(log.createdAtIso).toLocaleString()}
                                  </p>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {section === 'support' && (
              <div className="space-y-4">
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
                      placeholder="Search ticket ID, email, subject..."
                      className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#160701] dark:text-white"
                    />
                  </div>
                  <select
                    value={ticketStatusFilter}
                    onChange={(e) => setTicketStatusFilter(e.target.value)}
                    className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                  >
                    <option value="all">All tickets</option>
                    <option value="open">Open</option>
                    <option value="in_progress">In Progress</option>
                    <option value="resolved">Resolved</option>
                    <option value="closed">Closed</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void loadTickets()}
                    className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#2E1001] dark:text-white"
                  >
                    Filter
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                  <div className="overflow-x-auto rounded-xl border border-slate-900/10 bg-white/95 xl:col-span-6 dark:border-white/12 dark:bg-[#2E1001]/90">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-900/10 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:text-[#C99B83]">
                        <tr>
                          <th className="px-3.5 py-2.5">Ticket</th>
                          <th className="px-3.5 py-2.5">Requester</th>
                          <th className="px-3.5 py-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-900/10 dark:divide-white/10">
                        {tickets.length === 0 ? (
                          <tr>
                            <td colSpan={3} className="px-4 py-8 text-center text-slate-500 dark:text-[#C99B83]">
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
                                  ? 'bg-[#FFF3EC] dark:bg-[#3E1603]'
                                  : 'hover:bg-slate-50 dark:hover:bg-[#381402]/60'
                              }`}
                            >
                              <td className="px-3.5 py-2.5">
                                <p className="font-mono font-bold text-[#E25303] dark:text-[#FFB58A]">
                                  {t.id}
                                </p>
                                <p className="font-semibold text-slate-950 dark:text-white">
                                  {t.subject}
                                </p>
                              </td>
                              <td className="px-3.5 py-2.5">
                                <p className="text-slate-800 dark:text-[#F4D9CA]">{t.senderName}</p>
                                <p className="text-[11px] text-slate-500 dark:text-[#C99B83]">
                                  {t.senderEmail}
                                </p>
                              </td>
                              <td className="px-3.5 py-2.5 font-mono text-[11px] font-semibold uppercase text-slate-700 dark:text-[#F4D9CA]">
                                {t.status}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Ticket Detail + SMTP Email Reply */}
                  <div className="rounded-xl border border-slate-900/10 bg-white/95 p-5 xl:col-span-6 dark:border-white/12 dark:bg-[#2E1001]/90">
                    {!selectedTicket ? (
                      <p className="text-xs text-slate-500 dark:text-[#C99B83]">
                        Select a support ticket to inspect the full message, update status, or send
                        an official Maple Support email reply.
                      </p>
                    ) : (
                      <div className="space-y-4">
                        <div className="border-b border-slate-900/10 pb-3 dark:border-white/10">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-bold text-[#E25303] dark:text-[#FFB58A]">
                              {selectedTicket.id} · {selectedTicket.category}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-[#C99B83]">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {selectedTicket.emailDelivered ? 'Inbox delivered' : 'Queued'}
                            </span>
                          </div>
                          <h2 className="mt-1 font-display text-base font-bold text-slate-950 dark:text-white">
                            {selectedTicket.subject}
                          </h2>
                          <p className="mt-0.5 text-xs text-slate-600 dark:text-[#E8C5B3]">
                            From: {selectedTicket.senderName} ({selectedTicket.senderEmail})
                          </p>
                        </div>

                        <div className="rounded-lg border border-slate-900/10 bg-slate-50 p-3 text-xs leading-relaxed whitespace-pre-wrap text-slate-800 dark:border-white/10 dark:bg-[#160701] dark:text-[#F4D9CA]">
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
                                  : 'border border-slate-900/12 bg-slate-100 text-slate-700 dark:border-white/15 dark:bg-[#381402] dark:text-[#F4D9CA]'
                              }`}
                            >
                              {st.replace('_', ' ')}
                            </button>
                          ))}
                        </div>

                        <form onSubmit={(e) => void handleSendTicketReply(e)} className="space-y-3 border-t border-slate-900/10 pt-3 dark:border-white/10">
                          <label
                            htmlFor="staff-ticket-reply"
                            className="block text-xs font-semibold text-slate-700 dark:text-[#F4D9CA]"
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
                            className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                          />
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <select
                              value={replyNextStatus}
                              onChange={(e) =>
                                setReplyNextStatus(e.target.value as SupportTicketStatus)
                              }
                              className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                            >
                              <option value="in_progress">Mark In Progress</option>
                              <option value="resolved">Mark Resolved</option>
                              <option value="closed">Mark Closed</option>
                            </select>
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
                      className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#160701] dark:text-white"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadAuditLogs()}
                    className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#2E1001] dark:text-white"
                  >
                    Filter Audit Logs
                  </button>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-900/10 bg-white/95 dark:border-white/12 dark:bg-[#2E1001]/90">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-900/10 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:text-[#C99B83]">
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
                            className="px-4 py-8 text-center text-slate-500 dark:text-[#C99B83]"
                          >
                            No admin audit log entries recorded yet.
                          </td>
                        </tr>
                      ) : (
                        auditLogs.map((log) => (
                          <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-[#381402]/50">
                            <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11px] text-slate-600 dark:text-[#E8C5B3]">
                              {new Date(log.createdAtIso).toLocaleString()}
                            </td>
                            <td className="px-3.5 py-2.5 font-semibold text-slate-950 dark:text-white">
                              @{log.actorHandle}
                            </td>
                            <td className="px-3.5 py-2.5 font-semibold text-slate-950 dark:text-white">
                              @{log.targetHandle}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-[11px] uppercase text-[#E25303] dark:text-[#FFB58A]">
                              {log.actionType}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-[#F4D9CA]">
                              {log.previousBalance.toLocaleString()}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono font-bold tabular-nums text-red-700 dark:text-red-300">
                              -{log.amountRemoved.toLocaleString()}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono font-bold tabular-nums text-slate-950 dark:text-white">
                              {log.newBalance.toLocaleString()}
                            </td>
                            <td className="px-3.5 py-2.5 text-slate-600 dark:text-[#E8C5B3]">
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
                <div className="rounded-xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/12 dark:bg-[#2E1001]/90">
                  <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
                    Grant Panel Access by Email
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-[#E8C5B3]">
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
                      className="min-w-[240px] flex-1 rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#160701] dark:text-white"
                    />
                    <select
                      value={accessRoleInput}
                      onChange={(e) =>
                        setAccessRoleInput(e.target.value as 'moderator' | 'staff' | 'admin')
                      }
                      className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                    >
                      <option value="moderator">Moderator</option>
                      <option value="staff">Staff</option>
                      {account.role === 'admin' && <option value="admin">Admin</option>}
                    </select>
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
                  <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 text-xs dark:border-white/12 dark:bg-[#2E1001]/90">
                    <p className="font-bold text-slate-950 dark:text-white">
                      Root Admin Emails (Configured)
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {rootAccessEmails.map((em) => (
                        <span
                          key={em}
                          className="rounded-lg border border-slate-900/10 bg-slate-50 px-2.5 py-1 font-mono text-[11px] text-slate-700 dark:border-white/10 dark:bg-[#160701] dark:text-[#F4D9CA]"
                        >
                          {em}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="overflow-x-auto rounded-xl border border-slate-900/10 bg-white/95 dark:border-white/12 dark:bg-[#2E1001]/90">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-900/10 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:text-[#C99B83]">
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
                            className="px-4 py-8 text-center text-slate-500 dark:text-[#C99B83]"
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
                              className="hover:bg-slate-50 dark:hover:bg-[#381402]/50"
                            >
                              <td className="px-3.5 py-2.5 font-mono text-slate-950 dark:text-white">
                                {entry.email}
                              </td>
                              <td className="px-3.5 py-2.5 text-slate-600 dark:text-[#E8C5B3]">
                                {entry.linkedHandle ? `@${entry.linkedHandle}` : 'Pending signup'}
                              </td>
                              <td className="px-3.5 py-2.5 font-mono text-[11px] font-semibold uppercase text-[#E25303] dark:text-[#FFB58A]">
                                {entry.role}
                              </td>
                              <td className="px-3.5 py-2.5 text-slate-600 dark:text-[#E8C5B3]">
                                @{entry.grantedByHandle} ·{' '}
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
                  <p className="text-xs text-slate-500 dark:text-[#C99B83]">
                    Target account: <strong className="font-mono">@{selectedPlayer.handle}</strong>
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
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-[#C99B83] dark:hover:bg-[#381402] dark:hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 rounded-xl border border-red-500/25 bg-red-50/80 p-3.5 text-xs dark:border-red-400/25 dark:bg-red-950/35">
              <div className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-[#E8C5B3]">Current Balance</span>
                <span className="font-mono font-extrabold tabular-nums text-slate-950 dark:text-white">
                  {selectedPlayer.shardsBalance.toLocaleString()} Maple Leaf&apos;s
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between">
                <span className="text-slate-600 dark:text-[#E8C5B3]">Balance After Clearing</span>
                <span className="font-mono font-extrabold tabular-nums text-red-700 dark:text-red-300">
                  0 Maple Leaf&apos;s
                </span>
              </div>
              <p className="mt-2.5 text-[11px] leading-relaxed text-red-800 dark:text-red-200">
                This permanently removes all Maple Leaf&apos;s from @{selectedPlayer.handle}&apos;s
                balance and records an immutable entry in the staff audit log.
              </p>
            </div>

            <form onSubmit={(e) => void handleConfirmClearAllShards(e)} className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="clear-shards-reason"
                  className="block text-xs font-semibold text-slate-700 dark:text-[#F4D9CA]"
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
                  className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#160701] dark:text-white"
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
                  className="rounded-xl border border-slate-900/15 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#381402] dark:text-[#F4D9CA]"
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
    </section>
  );
}
