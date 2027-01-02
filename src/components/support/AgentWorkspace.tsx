import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Download,
  FileSpreadsheet,
  FolderKanban,
  Inbox,
  Layers,
  Link2,
  Lock,
  Paperclip,
  Plus,
  Search,
  Send,
  ShieldAlert,
  Tag,
  Trash2,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import {FormEvent, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {resolveSupportAgentDisplayName} from '../../../shared/supportAgentName';
import {mapleApiRequest, usePlatform} from '../../context/PlatformContext';
import type {
  AgentTicketView,
  PublicSupportConfig,
  SupportAgentIconDto,
  SupportAgentWithStatsDto,
  SupportAnalyticsDto,
  SupportAttachmentDto,
  SupportCannedMessageDto,
  SupportCustomerProfileDto,
  SupportKbArticleSummaryDto,
  SupportTeamDto,
  SupportTicketDetailDto,
  SupportTicketSummaryDto,
  TicketWorkflowStatus,
} from '../../types/support';
import {MapleSelect} from '../MapleSelect';
import {AgentReplyEditor} from './AgentReplyEditor';
import {LinkedPunishmentAppealCard} from './LinkedPunishmentAppealCard';
import {SafeArticleContent} from './SafeArticleContent';
import {
  AgentIconAvatar,
  formatBytes,
  formatShortDateTime,
  MAPLE_SUPPORT_LOGO_URL,
  PriorityBadge,
  uploadSupportAttachment,
  WorkflowStatusBadge,
} from './SupportBadges';

type AgentSection =
  | 'overview'
  | 'tickets'
  | 'customers'
  | 'agents'
  | 'teams'
  | 'kb'
  | 'analytics'
  | 'reports';

const VIEW_LABELS: {id: AgentTicketView; label: string}[] = [
  {id: 'all', label: 'All Tickets'},
  {id: 'new', label: 'New'},
  {id: 'unassigned', label: 'Unassigned'},
  {id: 'my_tickets', label: 'My Tickets'},
  {id: 'open', label: 'Open'},
  {id: 'pending', label: 'Pending'},
  {id: 'on_hold', label: 'On Hold'},
  {id: 'recently_solved', label: 'Recently Solved'},
  {id: 'high_priority', label: 'High Priority'},
  {id: 'urgent', label: 'Urgent'},
  {id: 'escalated', label: 'Escalated'},
];

interface CustomerListRow {
  userId: string;
  handle: string;
  email: string | null;
  minecraftUsername: string | null;
  maplePlus: boolean;
  ticketCount: number;
  createdAtIso: string;
}

function toTicketParam(ticketCode: string): string {
  return ticketCode.replace(/^#/, '');
}

export function AgentWorkspace({config}: {config: PublicSupportConfig | null}) {
  const {account, supportAccess, navigateSupport} = usePlatform();
  const [section, setSection] = useState<AgentSection>('tickets');
  const [activeView, setActiveView] = useState<AgentTicketView>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');

  const [viewCounts, setViewCounts] = useState<Record<string, number>>({});
  const [analytics, setAnalytics] = useState<SupportAnalyticsDto | null>(null);
  const [agents, setAgents] = useState<SupportAgentWithStatsDto[]>([]);
  const [teams, setTeams] = useState<SupportTeamDto[]>([]);
  const [cannedMessages, setCannedMessages] = useState<SupportCannedMessageDto[]>([]);
  const [tickets, setTickets] = useState<SupportTicketSummaryDto[]>([]);
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const selectedCodeRef = useRef<string | null>(null);
  selectedCodeRef.current = selectedCode;
  const detailPanelRef = useRef<HTMLDivElement | null>(null);
  const [selectedTicket, setSelectedTicket] = useState<SupportTicketDetailDto | null>(null);
  const [customerProfile, setCustomerProfile] = useState<SupportCustomerProfileDto | null>(null);

  const [customers, setCustomers] = useState<CustomerListRow[]>([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [kbArticles, setKbArticles] = useState<SupportKbArticleSummaryDto[]>([]);

  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Composer state
  const [visibility, setVisibility] = useState<'public' | 'internal'>('public');
  const [composerBody, setComposerBody] = useState('');
  const [selectedCannedId, setSelectedCannedId] = useState('');
  const [composerAttachments, setComposerAttachments] = useState<SupportAttachmentDto[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);

  // Meta & Side Actions
  const [newTag, setNewTag] = useState('');
  const [linkTargetCode, setLinkTargetCode] = useState('');
  const [linkType, setLinkType] = useState<'related' | 'duplicate' | 'merged'>('related');
  const [newCustomerNote, setNewCustomerNote] = useState('');
  const [newCustomerTag, setNewCustomerTag] = useState('');
  const [escalationReasonInput, setEscalationReasonInput] = useState('');

  // Agent Profile Icon Picker state
  const [availableIcons, setAvailableIcons] = useState<SupportAgentIconDto[]>([]);
  const [showIconPicker, setShowIconPicker] = useState(false);
  const [savingIcon, setSavingIcon] = useState(false);
  const [myIconId, setMyIconId] = useState<string | null>(supportAccess.avatarIconId ?? null);
  const [myIconUrl, setMyIconUrl] = useState<string | null>(supportAccess.avatarIconUrl ?? null);

  const permissions = useMemo(() => new Set(supportAccess.permissions), [supportAccess.permissions]);
  const hasPerm = (p: string) => permissions.has(p) || supportAccess.roleSlug === 'owner';

  const loadOverviewAndMacros = useCallback(async () => {
    const [ovRes, canRes, iconsRes] = await Promise.all([
      mapleApiRequest<{
        viewCounts: Record<string, number>;
        analytics: SupportAnalyticsDto;
        agents: SupportAgentWithStatsDto[];
        teams: SupportTeamDto[];
      }>('/api/v1/support/agent/overview'),
      mapleApiRequest<{cannedMessages: SupportCannedMessageDto[]}>(
        '/api/v1/support/agent/canned-messages',
      ),
      mapleApiRequest<{icons: SupportAgentIconDto[]}>('/api/v1/support/agent/icons'),
    ]);
    if (ovRes.ok) {
      setViewCounts(ovRes.data.viewCounts ?? {});
      setAnalytics(ovRes.data.analytics ?? null);
      const nextAgents = ovRes.data.agents ?? [];
      setAgents(nextAgents);
      const selfAgent = account ? nextAgents.find((a) => a.userId === account.id) : undefined;
      if (selfAgent) {
        setMyIconId(selfAgent.avatarIconId ?? null);
        setMyIconUrl(selfAgent.avatarIconUrl ?? null);
      }
      setTeams(ovRes.data.teams ?? []);
    }
    if (canRes.ok) {
      setCannedMessages(canRes.data.cannedMessages ?? []);
    }
    if (iconsRes.ok) {
      setAvailableIcons(iconsRes.data.icons ?? []);
    }
  }, [account]);

  const loadTicketQueue = useCallback(async () => {
    setLoadingList(true);
    const params = new URLSearchParams();
    params.set('view', activeView);
    if (searchQuery.trim()) params.set('search', searchQuery.trim());
    if (categoryFilter) params.set('category', categoryFilter);
    if (priorityFilter) params.set('priority', priorityFilter);
    try {
      const res = await mapleApiRequest<{tickets?: SupportTicketSummaryDto[]}>(
        `/api/v1/support/agent/tickets?${params.toString()}`,
      );
      if (res.ok) {
        const list = res.data.tickets ?? [];
        setTickets(list);
        const current = selectedCodeRef.current;
        if (list.length > 0 && (!current || !list.some((t) => t.ticketCode === current))) {
          setSelectedCode(list[0].ticketCode);
        } else if (list.length === 0) {
          setSelectedCode(null);
          setSelectedTicket(null);
          setCustomerProfile(null);
        }
      } else {
        setError(res.data.error ?? 'Failed to load support queue.');
      }
    } catch {
      setError('Network error while loading support queue.');
    } finally {
      setLoadingList(false);
    }
  }, [activeView, searchQuery, categoryFilter, priorityFilter]);

  const loadTicketDetail = useCallback(async (ticketCode: string) => {
    setLoadingDetail(true);
    setError(null);
    try {
      const res = await mapleApiRequest<{
        ticket?: SupportTicketDetailDto;
        customerProfile?: SupportCustomerProfileDto | null;
      }>(`/api/v1/support/agent/tickets/${encodeURIComponent(toTicketParam(ticketCode))}`);
      if (selectedCodeRef.current !== ticketCode) return;
      if (res.ok && res.data.ticket) {
        setSelectedTicket(res.data.ticket);
        setCustomerProfile(res.data.customerProfile ?? null);
        setEscalationReasonInput(res.data.ticket.escalationReason ?? '');
      } else {
        setSelectedTicket(null);
        setCustomerProfile(null);
        setError(res.data.error ?? `Unable to open ticket ${ticketCode}.`);
      }
    } catch {
      if (selectedCodeRef.current !== ticketCode) return;
      setSelectedTicket(null);
      setCustomerProfile(null);
      setError(`Network error while opening ticket ${ticketCode}.`);
    } finally {
      if (selectedCodeRef.current === ticketCode) {
        setLoadingDetail(false);
      }
    }
  }, []);

  useEffect(() => {
    setTickets([]);
    setSelectedCode(null);
    setSelectedTicket(null);
    setCustomerProfile(null);
    setCustomers([]);
    setAnalytics(null);
    setViewCounts({});
    setComposerBody('');
    setComposerAttachments([]);
    setSelectedCannedId('');
    setVisibility('public');
    setNewTag('');
    setLinkTargetCode('');
    setNewCustomerNote('');
    setNewCustomerTag('');
    setEscalationReasonInput('');
    setNotice(null);
    setError(null);
  }, [account?.id]);

  useEffect(() => {
    if (!supportAccess.isSupportStaff) return;
    void loadOverviewAndMacros();
  }, [supportAccess.isSupportStaff, loadOverviewAndMacros]);

  useEffect(() => {
    if (!supportAccess.isSupportStaff) return;
    void loadTicketQueue();
  }, [supportAccess.isSupportStaff, loadTicketQueue]);

  useEffect(() => {
    setComposerBody('');
    setComposerAttachments([]);
    setSelectedCannedId('');
    setVisibility('public');
    setNewTag('');
    setLinkTargetCode('');
    setNewCustomerNote('');
    setNewCustomerTag('');
    setEscalationReasonInput('');
    setSelectedTicket(null);
    setCustomerProfile(null);
    if (!supportAccess.isSupportStaff || !selectedCode) return;
    void loadTicketDetail(selectedCode);
  }, [supportAccess.isSupportStaff, selectedCode, loadTicketDetail]);

  useEffect(() => {
    if (!supportAccess.isSupportStaff || section !== 'customers') return;
    const qs = customerSearch.trim() ? `?search=${encodeURIComponent(customerSearch.trim())}` : '';
    void mapleApiRequest<{customers?: CustomerListRow[]}>(
      `/api/v1/support/agent/customers${qs}`,
    ).then((res) => {
      if (res.ok) setCustomers(res.data.customers ?? []);
    });
  }, [supportAccess.isSupportStaff, section, customerSearch]);

  useEffect(() => {
    if (!supportAccess.isSupportStaff || section !== 'kb') return;
    void mapleApiRequest<{articles?: SupportKbArticleSummaryDto[]}>(
      '/api/v1/support/kb/articles',
    ).then((res) => {
      if (res.ok) setKbArticles(res.data.articles ?? []);
    });
  }, [supportAccess.isSupportStaff, section]);

  if (!account || !supportAccess.isSupportStaff) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-slate-900/10 bg-white/95 p-8 text-center dark:border-[#302A27] dark:bg-[#19191D]">
        <Lock className="mx-auto h-8 w-8 text-[#E25303] dark:text-[#F09A5A]" />
        <h1 className="mt-3 font-display text-xl font-bold text-slate-950 dark:text-[#F5F3F1]">
          Support Agent Permissions Required
        </h1>
        <p className="mt-2 text-xs text-slate-600 dark:text-[#A5A09B]">
          Only authorized Maple Support agents, supervisors, administrators, and owners can open
          the Agent Workspace.
        </p>
        <button
          type="button"
          onClick={() => navigateSupport()}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white dark:bg-[#C65A24]"
        >
          <span>Return to Help Center</span>
        </button>
      </div>
    );
  }

  const applyCannedMacro = (cannedId: string) => {
    const macro = cannedMessages.find((c) => c.id === cannedId);
    if (!macro || !selectedTicket) return;
    const interpolated = macro.body
      .replaceAll(
        '{{customer_name}}',
        (selectedTicket.customerMapleHandle ?? selectedTicket.senderName).replace(/^@+/, ''),
      )
      .replaceAll('{{ticket_id}}', selectedTicket.ticketCode)
      .replaceAll(
        '{{agent_name}}',
        resolveSupportAgentDisplayName(supportAccess?.displayName, account.handle),
      )
      .replaceAll('{{ticket_subject}}', selectedTicket.subject);

    setVisibility(macro.visibility);
    setSelectedCannedId(macro.id);
    setComposerBody((prev) => (prev.trim() ? `${prev}\n\n${interpolated}` : interpolated));
  };

  const handleUploadAttachment = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setError(null);
    for (const file of Array.from(files).slice(0, 5 - composerAttachments.length)) {
      const up = await uploadSupportAttachment(file);
      if (!up.ok) {
        setError(up.error);
        break;
      }
      setComposerAttachments((prev) => [...prev, up.attachment]);
    }
    setUploading(false);
  };

  const handleSubmitAgentMessage = async (targetStatus?: TicketWorkflowStatus) => {
    if (!selectedTicket || !composerBody.trim()) return;
    setSendingReply(true);
    setError(null);
    setNotice(null);

    const res = await mapleApiRequest<{ticket?: SupportTicketDetailDto}>(
      `/api/v1/support/agent/tickets/${encodeURIComponent(toTicketParam(selectedTicket.ticketCode))}/reply`,
      {
        method: 'POST',
        body: JSON.stringify({
          visibility,
          body: composerBody.trim(),
          targetStatus: visibility === 'public' ? targetStatus : undefined,
          attachmentIds: composerAttachments.map((a) => a.id),
          cannedMessageId: selectedCannedId || undefined,
        }),
      },
    );
    setSendingReply(false);
    if (!res.ok || !res.data.ticket) {
      setError(res.data.error ?? 'Failed to submit message.');
      return;
    }

    setComposerBody('');
    setSelectedCannedId('');
    setComposerAttachments([]);
    setSelectedTicket(res.data.ticket);
    setNotice(
      visibility === 'internal'
        ? 'Private internal note saved (hidden from customer).'
        : `Public reply sent${targetStatus ? ` · status set to ${targetStatus}` : ''}.`,
    );
    void loadTicketQueue();
    void loadOverviewAndMacros();
  };

  const patchTicketMeta = async (patch: Record<string, unknown>, msg?: string) => {
    if (!selectedTicket) return;
    setError(null);
    const res = await mapleApiRequest<{ticket?: SupportTicketDetailDto}>(
      `/api/v1/support/agent/tickets/${encodeURIComponent(toTicketParam(selectedTicket.ticketCode))}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      },
    );
    if (!res.ok || !res.data.ticket) {
      setError(res.data.error ?? 'Failed to update ticket.');
      return;
    }
    setSelectedTicket(res.data.ticket);
    if (msg) setNotice(msg);
    void loadTicketQueue();
    void loadOverviewAndMacros();
  };

  const handleLinkTicket = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !linkTargetCode.trim()) return;
    const res = await mapleApiRequest<{ticket?: SupportTicketDetailDto}>(
      `/api/v1/support/agent/tickets/${encodeURIComponent(toTicketParam(selectedTicket.ticketCode))}/link`,
      {
        method: 'POST',
        body: JSON.stringify({targetTicketId: linkTargetCode.trim(), linkType}),
      },
    );
    if (!res.ok || !res.data.ticket) {
      setError(res.data.error ?? 'Unable to link ticket.');
      return;
    }
    setLinkTargetCode('');
    setSelectedTicket(res.data.ticket);
    setNotice(`Ticket ${linkType === 'merged' ? 'merged' : 'linked'}.`);
    void loadTicketQueue();
  };

  const handleAddCustomerNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!customerProfile || !newCustomerNote.trim()) return;
    const res = await mapleApiRequest<{customerProfile?: SupportCustomerProfileDto}>(
      `/api/v1/support/agent/customers/${encodeURIComponent(customerProfile.userId)}/notes`,
      {
        method: 'POST',
        body: JSON.stringify({note: newCustomerNote.trim()}),
      },
    );
    if (res.ok && res.data.customerProfile) {
      setCustomerProfile(res.data.customerProfile);
      setNewCustomerNote('');
    }
  };

  const handleUpdateCustomerTags = async (tags: string[]) => {
    if (!customerProfile) return;
    const res = await mapleApiRequest<{customerProfile?: SupportCustomerProfileDto}>(
      `/api/v1/support/agent/customers/${encodeURIComponent(customerProfile.userId)}/tags`,
      {
        method: 'PUT',
        body: JSON.stringify({tags}),
      },
    );
    if (res.ok && res.data.customerProfile) {
      setCustomerProfile(res.data.customerProfile);
    }
  };

  const handleUpdateAvailability = async (availability: 'online' | 'away' | 'offline') => {
    const res = await mapleApiRequest('/api/v1/support/agent/availability', {
      method: 'PATCH',
      body: JSON.stringify({availability}),
    });
    if (res.ok) {
      setNotice(`Your availability is now ${availability}.`);
      void loadOverviewAndMacros();
    }
  };

  const handleSelectProfileIcon = async (iconId: string | null) => {
    setSavingIcon(true);
    setError(null);
    const res = await mapleApiRequest<{
      avatarIconId?: string | null;
      avatarIconUrl?: string | null;
    }>('/api/v1/support/agent/profile-icon', {
      method: 'PUT',
      body: JSON.stringify({iconId}),
    });
    setSavingIcon(false);
    if (!res.ok) {
      setError(res.data.error ?? 'Could not update your profile icon.');
      return;
    }
    setMyIconId(res.data.avatarIconId ?? null);
    setMyIconUrl(res.data.avatarIconUrl ?? null);
    setShowIconPicker(false);
    setNotice(iconId ? 'Your agent profile icon has been updated.' : 'Your agent profile icon was cleared.');
    void loadOverviewAndMacros();
    if (selectedCode) {
      void loadTicketDetail(selectedCode);
    }
  };

  const navItems: {id: AgentSection; label: string; icon: typeof Inbox}[] = [
    {id: 'overview', label: 'Overview', icon: FolderKanban},
    {id: 'tickets', label: 'Tickets & Views', icon: Inbox},
    {id: 'customers', label: 'Customers', icon: Users},
    {id: 'agents', label: 'Agents', icon: UserCheck},
    {id: 'teams', label: 'Teams', icon: Layers},
    {id: 'kb', label: 'Knowledge Base', icon: BookOpen},
    {id: 'analytics', label: 'Analytics', icon: BarChart3},
    {id: 'reports', label: 'Reports', icon: FileSpreadsheet},
  ];

  return (
    <div className="space-y-4">
      {/* Top Workspace Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-900/10 bg-white/95 px-5 py-3.5 dark:border-[#302A27] dark:bg-[#19191D]">
        <div className="flex items-center gap-3">
          <AgentIconAvatar
            iconUrl={myIconUrl ?? MAPLE_SUPPORT_LOGO_URL}
            name={account.handle}
            size="md"
          />
          <div>
            <h1 className="font-display text-lg font-extrabold text-slate-950 dark:text-[#F5F3F1]">
              Maple Support — Agent Workspace
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
              Signed in as {account.handle.replace(/^@+/, '')} · {supportAccess.roleName ?? 'Support Agent'}
              {supportAccess.teamName ? ` (${supportAccess.teamName})` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowIconPicker((prev) => !prev)}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#302A27] dark:bg-[#202024] dark:text-[#D2CCC6] dark:hover:bg-[#28282D]"
          >
            <AgentIconAvatar iconUrl={myIconUrl} name={account.handle} size="sm" />
            <span>Profile Icon</span>
          </button>
          <div className="w-32">
            <MapleSelect
              value={
                agents.find((a) => a.userId === account.id)?.availability ??
                supportAccess.availability
              }
              onChange={(v) => void handleUpdateAvailability(v as 'online' | 'away' | 'offline')}
              aria-label="Agent availability"
              options={[
                {value: 'online', label: 'Online'},
                {value: 'away', label: 'Away'},
                {value: 'offline', label: 'Offline'},
              ]}
            />
          </div>
          <button
            type="button"
            onClick={() => navigateSupport()}
            className="rounded-xl border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#2A2A31] dark:border-[#302A27] dark:bg-[#202024] dark:text-[#D2CCC6]"
          >
            Help Center
          </button>
          {supportAccess.isAdminPanelEligible && (
            <button
              type="button"
              onClick={() => navigateSupport('admin')}
              className="rounded-xl bg-[#E25303] px-3 py-2 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
            >
              Support Admin
            </button>
          )}
        </div>
      </div>

      {showIconPicker && (
        <div className="rounded-2xl border border-[#C65A24]/30 bg-white/95 p-4 dark:border-[#C65A24]/40 dark:bg-[#19191D]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                Choose Your Agent Profile Icon
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                Appears next to your first name in customer support emails and ticket replies.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowIconPicker(false)}
              className="rounded-lg border border-slate-900/12 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:border-[#302A27] dark:text-[#D2CCC6]"
            >
              Close
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={savingIcon}
              onClick={() => void handleSelectProfileIcon(null)}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                !myIconId
                  ? 'border-[#C65A24] bg-[#FFF0E6] text-[#B44100] dark:bg-[#C65A24]/20 dark:text-[#F09A5A]'
                  : 'border-slate-900/12 bg-slate-50 text-slate-700 hover:border-[#C65A24]/40 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#D2CCC6]'
              }`}
            >
              <AgentIconAvatar iconUrl={null} name={account.handle} size="sm" />
              <span>Initial Monogram</span>
            </button>
            {availableIcons.map((ic) => (
              <button
                key={ic.id}
                type="button"
                disabled={savingIcon}
                onClick={() => void handleSelectProfileIcon(ic.id)}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                  myIconId === ic.id
                    ? 'border-[#C65A24] bg-[#FFF0E6] text-[#B44100] dark:bg-[#C65A24]/20 dark:text-[#F09A5A]'
                    : 'border-slate-900/12 bg-slate-50 text-slate-700 hover:border-[#C65A24]/40 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#D2CCC6]'
                }`}
              >
                <img
                  src={ic.imageUrl}
                  alt={ic.name}
                  className="h-7 w-7 rounded-lg object-cover"
                />
                <span>{ic.name}</span>
              </button>
            ))}
            {availableIcons.length === 0 && (
              <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                No icons uploaded yet. Support Admins can add icons under Support Admin &rarr; Staff &amp; Roles.
              </p>
            )}
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-500/35 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700 dark:bg-red-950/45 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950/45 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {/* Main Split Container */}
      <div className="grid gap-4 lg:grid-cols-[216px_minmax(0,1fr)] 2xl:grid-cols-[240px_minmax(0,1fr)] 3xl:grid-cols-[260px_minmax(0,1fr)]">
        {/* Left Navigation & Preset Views Rail */}
        <aside className="min-w-0 space-y-4">
          <nav
            aria-label="Agent workspace modules"
            className="space-y-1 rounded-2xl border border-slate-900/10 bg-white/95 p-2.5 dark:border-[#302A27] dark:bg-[#19191D]"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#E25303] text-white dark:bg-[#C65A24]'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-[#D2CCC6] dark:hover:bg-[#202024]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {section === 'tickets' && (
            <div className="space-y-1 rounded-2xl border border-slate-900/10 bg-white/95 p-2.5 dark:border-[#302A27] dark:bg-[#19191D]">
              <p className="px-2 py-1 text-[10px] font-bold tracking-wider text-slate-500 uppercase dark:text-[#A5A09B]">
                Ticket Views
              </p>
              {VIEW_LABELS.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setActiveView(v.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                    activeView === v.id
                      ? 'bg-[#FFF0E6] font-bold text-[#B44100] dark:bg-[#C65A24]/20 dark:text-[#F09A5A]'
                      : 'text-slate-600 hover:bg-slate-50 dark:text-[#A5A09B] dark:hover:bg-[#202024]'
                  }`}
                >
                  <span className="truncate">{v.label}</span>
                  <span className="font-mono text-[11px] tabular-nums">
                    {viewCounts[v.id] ?? 0}
                  </span>
                </button>
              ))}
            </div>
          )}
        </aside>

        {/* Main Section Area */}
        <div className="min-w-0">
          {section === 'overview' && analytics && (
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  {label: 'Total Tickets', value: analytics.totalTickets},
                  {label: 'Open + New', value: analytics.openTicketsCount + analytics.newTicketsCount},
                  {label: 'Waiting on Customer', value: analytics.pendingTicketsCount},
                  {label: 'Escalated', value: analytics.escalatedCount},
                  {label: 'Unassigned Queue', value: analytics.unassignedCount},
                  {
                    label: 'Avg First Response',
                    value:
                      analytics.avgFirstResponseHours !== null
                        ? `${analytics.avgFirstResponseHours}h`
                        : '—',
                  },
                  {
                    label: 'Avg Resolution',
                    value:
                      analytics.avgResolutionHours !== null
                        ? `${analytics.avgResolutionHours}h`
                        : '—',
                  },
                  {
                    label: 'CSAT Average',
                    value: analytics.csatAverage !== null ? `${analytics.csatAverage}/5` : '—',
                  },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="rounded-2xl border border-slate-900/10 bg-white/95 p-5 dark:border-[#302A27] dark:bg-[#19191D]"
                  >
                    <p className="text-xs font-medium text-slate-500 dark:text-[#A5A09B]">
                      {kpi.label}
                    </p>
                    <p className="mt-2 font-display text-2xl font-extrabold tabular-nums text-slate-950 dark:text-[#F5F3F1]">
                      {kpi.value}
                    </p>
                  </div>
                ))}
              </div>

              <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-6 dark:border-[#302A27] dark:bg-[#19191D]">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                    Jump Into Priority Queues
                  </h2>
                  <button
                    type="button"
                    onClick={() => setSection('tickets')}
                    className="text-xs font-semibold text-[#E25303] hover:underline dark:text-[#F09A5A]"
                  >
                    Open Full Ticket Workspace &rarr;
                  </button>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  {VIEW_LABELS.slice(1, 6).map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        setActiveView(v.id);
                        setSection('tickets');
                      }}
                      className="rounded-xl border border-slate-900/10 bg-slate-50 p-4 text-left hover:border-[#E25303]/45 dark:border-[#302A27] dark:bg-[#141416] dark:hover:border-[#E47735]/50"
                    >
                      <p className="text-xs font-semibold text-slate-600 dark:text-[#A5A09B]">
                        {v.label}
                      </p>
                      <p className="mt-1 font-display text-xl font-extrabold tabular-nums text-slate-950 dark:text-[#F5F3F1]">
                        {viewCounts[v.id] ?? 0}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {section === 'tickets' && (
            <div className="grid gap-4 xl:grid-cols-[280px_minmax(0,1fr)_250px] 2xl:grid-cols-[340px_minmax(0,1fr)_300px] 3xl:grid-cols-[380px_minmax(0,1fr)_340px]">
              {/* Ticket Queue List */}
              <div className="flex min-w-0 flex-col rounded-2xl border border-slate-900/10 bg-white/95 dark:border-[#302A27] dark:bg-[#19191D]">
                <div className="space-y-2.5 border-b border-slate-900/8 p-3.5 dark:border-[#302A27]">
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search #1, user, email, MC…"
                      className="w-full rounded-xl border border-slate-900/12 bg-slate-50 py-2 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-2 2xl:grid-cols-2">
                    <MapleSelect
                      value={categoryFilter}
                      onChange={setCategoryFilter}
                      aria-label="Filter category"
                      options={[
                        {value: '', label: 'All Categories'},
                        ...(config?.categories ?? []).map((c) => ({
                          value: c.slug,
                          label: c.name,
                        })),
                      ]}
                    />
                    <MapleSelect
                      value={priorityFilter}
                      onChange={setPriorityFilter}
                      aria-label="Filter priority"
                      options={[
                        {value: '', label: 'All Priorities'},
                        {value: 'urgent', label: 'Urgent'},
                        {value: 'high', label: 'High'},
                        {value: 'normal', label: 'Normal'},
                        {value: 'low', label: 'Low'},
                      ]}
                    />
                  </div>
                </div>

                <div className="maple-scrollbar min-h-[420px] max-h-[680px] flex-1 divide-y divide-slate-900/6 overflow-y-auto xl:max-h-[calc(100vh-280px)] dark:divide-[#302A27]">
                  {loadingList ? (
                    <div className="p-6 text-center text-xs text-slate-500 dark:text-[#A5A09B]">
                      Loading tickets…
                    </div>
                  ) : tickets.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500 dark:text-[#A5A09B]">
                      No tickets match this view or filter.
                    </div>
                  ) : (
                    tickets.map((t) => {
                      const isActive = t.ticketCode === selectedCode;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setSelectedCode(t.ticketCode);
                            if (typeof window !== 'undefined' && window.innerWidth < 1280) {
                              detailPanelRef.current?.scrollIntoView({
                                behavior: 'smooth',
                                block: 'start',
                              });
                            }
                          }}
                          className={`block w-full p-3.5 text-left transition-colors ${
                            isActive
                              ? 'bg-[#FFF3EC] dark:bg-[#202024]'
                              : 'hover:bg-slate-50 dark:hover:bg-[#141416]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[11px] font-bold text-[#E25303] dark:text-[#F09A5A]">
                              {t.ticketCode}
                              {t.escalated && ' · ESC'}
                            </span>
                            <WorkflowStatusBadge status={t.workflowStatus} />
                          </div>
                          <p className="mt-1 line-clamp-1 text-xs font-bold text-slate-950 dark:text-[#F5F3F1]">
                            {t.subject}
                          </p>
                          <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                            <span className="truncate">
                              {(t.customerMapleHandle ?? t.senderName).replace(/^@+/, '')}
                              {t.customerMinecraftUsername ? ` (${t.customerMinecraftUsername})` : ''}
                            </span>
                            <PriorityBadge priority={t.priority} />
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Ticket Detail & Composer */}
              <div ref={detailPanelRef} className="min-w-0 space-y-4">
                {!selectedTicket || loadingDetail ? (
                  <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-10 text-center text-xs text-slate-500 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#A5A09B]">
                    {loadingDetail ? 'Loading ticket workspace…' : 'Select a ticket from the queue.'}
                  </div>
                ) : (
                  <>
                    {/* Header + Controls */}
                    <div className="space-y-4 rounded-2xl border border-slate-900/10 bg-white/95 p-5 dark:border-[#302A27] dark:bg-[#19191D]">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-[#E25303] dark:text-[#F09A5A]">
                              {selectedTicket.ticketCode}
                            </span>
                            <WorkflowStatusBadge status={selectedTicket.workflowStatus} />
                            <PriorityBadge priority={selectedTicket.priority} />
                            {selectedTicket.escalated && (
                              <span className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700 uppercase dark:bg-red-950/50 dark:text-red-300">
                                <ShieldAlert className="h-3 w-3" /> Escalated
                              </span>
                            )}
                          </div>
                          <h2 className="mt-1.5 font-display text-base font-extrabold text-slate-950 dark:text-[#F5F3F1]">
                            {selectedTicket.subject}
                          </h2>
                        </div>

                        {hasPerm('tickets.delete') && (
                          <button
                            type="button"
                            onClick={() => {
                              void mapleApiRequest(
                                `/api/v1/support/agent/tickets/${encodeURIComponent(toTicketParam(selectedTicket.ticketCode))}`,
                                {method: 'DELETE'},
                              ).then((res) => {
                                if (res.ok) {
                                  setSelectedTicket(null);
                                  setSelectedCode(null);
                                  setNotice(`Ticket ${selectedTicket.ticketCode} deleted.`);
                                  void loadTicketQueue();
                                }
                              });
                            }}
                            title="Delete ticket"
                            className="rounded-lg border border-red-500/30 p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="grid gap-2.5 sm:grid-cols-2 3xl:grid-cols-4">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-500 dark:text-[#A5A09B]">
                            Status
                          </label>
                          <div className="mt-1">
                            <MapleSelect
                              value={selectedTicket.workflowStatus}
                              onChange={(val) =>
                                void patchTicketMeta(
                                  {workflowStatus: val},
                                  `Status updated to ${val}.`,
                                )
                              }
                              aria-label="Ticket status"
                              options={[
                                {value: 'new', label: 'New'},
                                {value: 'open', label: 'Open'},
                                {value: 'pending', label: 'Pending'},
                                {value: 'on_hold', label: 'On Hold'},
                                {value: 'solved', label: 'Solved'},
                                {value: 'closed', label: 'Closed'},
                              ]}
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-500 dark:text-[#A5A09B]">
                            Priority
                          </label>
                          <div className="mt-1">
                            <MapleSelect
                              value={selectedTicket.priority}
                              onChange={(val) =>
                                void patchTicketMeta(
                                  {priority: val},
                                  `Priority updated to ${val}.`,
                                )
                              }
                              aria-label="Ticket priority"
                              options={[
                                {value: 'low', label: 'Low'},
                                {value: 'normal', label: 'Normal'},
                                {value: 'high', label: 'High'},
                                {value: 'urgent', label: 'Urgent'},
                              ]}
                            />
                          </div>
                        </div>

                        {hasPerm('tickets.assign') && (
                          <>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-500 dark:text-[#A5A09B]">
                                Assigned Agent
                              </label>
                              <div className="mt-1">
                                <MapleSelect
                                  value={selectedTicket.assignedAgentId ?? ''}
                                  onChange={(val) =>
                                    void patchTicketMeta(
                                      {assignedAgentId: val || null},
                                      'Agent assignment updated.',
                                    )
                                  }
                                  aria-label="Assigned agent"
                                  options={[
                                    {value: '', label: 'Unassigned'},
                                    ...agents.map((a) => ({
                                      value: a.userId,
                                      label: `${resolveSupportAgentDisplayName(a.displayName, a.handle)} (${a.availability})`,
                                    })),
                                  ]}
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block text-[11px] font-semibold text-slate-500 dark:text-[#A5A09B]">
                                Assigned Team
                              </label>
                              <div className="mt-1">
                                <MapleSelect
                                  value={selectedTicket.assignedTeamId ?? ''}
                                  onChange={(val) =>
                                    void patchTicketMeta(
                                      {assignedTeamId: val || null},
                                      'Team routing updated.',
                                    )
                                  }
                                  aria-label="Assigned team"
                                  options={[
                                    {value: '', label: 'No Team'},
                                    ...teams.map((tm) => ({
                                      value: tm.id,
                                      label: tm.name,
                                    })),
                                  ]}
                                />
                              </div>
                            </div>
                          </>
                        )}
                      </div>

                      {/* Tags + Escalation */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {selectedTicket.tags.map((tg) => (
                          <span
                            key={tg}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-900/10 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold dark:border-[#302A27] dark:bg-[#141416] dark:text-[#D2CCC6]"
                          >
                            #{tg}
                            <button
                              type="button"
                              onClick={() =>
                                void patchTicketMeta({
                                  tags: selectedTicket.tags.filter((x) => x !== tg),
                                })
                              }
                              className="text-slate-400 hover:text-red-500"
                            >
                              &times;
                            </button>
                          </span>
                        ))}
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!newTag.trim()) return;
                            void patchTicketMeta({
                              tags: [...selectedTicket.tags, newTag.trim().toLowerCase()],
                            });
                            setNewTag('');
                          }}
                          className="inline-flex items-center gap-1"
                        >
                          <input
                            type="text"
                            value={newTag}
                            onChange={(e) => setNewTag(e.target.value)}
                            placeholder="+ add tag"
                            className="w-24 rounded-md border border-slate-900/12 bg-slate-50 px-2 py-0.5 text-[11px] dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                          />
                        </form>
                      </div>

                      {hasPerm('tickets.escalate') && (
                        <div className="flex flex-wrap items-center gap-2 border-t border-slate-900/8 pt-3 dark:border-[#302A27]">
                          <input
                            type="text"
                            value={escalationReasonInput}
                            onChange={(e) => setEscalationReasonInput(e.target.value)}
                            placeholder="Escalation reason (optional)…"
                            className="flex-1 rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              void patchTicketMeta(
                                {
                                  escalated: !selectedTicket.escalated,
                                  escalationReason: escalationReasonInput || null,
                                },
                                selectedTicket.escalated
                                  ? 'Escalation cleared.'
                                  : 'Ticket escalated to supervisors.',
                              )
                            }
                            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                              selectedTicket.escalated
                                ? 'border-slate-300 bg-slate-100 text-slate-700 dark:border-[#302A27] dark:bg-[#202024] dark:text-[#D2CCC6]'
                                : 'border-red-500/40 bg-red-600 text-white hover:bg-red-700'
                            }`}
                          >
                            {selectedTicket.escalated ? 'Clear Escalation' : 'Escalate Ticket'}
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Message Thread */}
                    <div className="maple-scrollbar max-h-[460px] space-y-3 overflow-y-auto pr-1 xl:max-h-[calc(100vh-440px)] min-h-[300px]">
                      {selectedTicket.messages.map((msg) => {
                        const isInternal = msg.visibility === 'internal';
                        return (
                          <article
                            key={msg.id}
                            className={`rounded-2xl border p-4 ${
                              isInternal
                                ? 'border-amber-500/45 bg-amber-50/90 dark:border-amber-500/40 dark:bg-amber-950/30'
                                : msg.authorRole === 'agent'
                                  ? 'border-[#E25303]/25 bg-white dark:border-[#C65A24]/35 dark:bg-[#19191D]'
                                  : 'border-slate-900/10 bg-white/95 dark:border-[#302A27] dark:bg-[#19191D]'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                {(msg.authorRole === 'agent' || msg.authorRole === 'system') && (
                                  <AgentIconAvatar
                                    iconUrl={
                                      msg.authorRole === 'agent'
                                        ? (msg.authorIconUrl ?? MAPLE_SUPPORT_LOGO_URL)
                                        : MAPLE_SUPPORT_LOGO_URL
                                    }
                                    name={msg.authorFirstName || msg.authorName}
                                    size="sm"
                                  />
                                )}
                                <span className="text-xs font-bold text-slate-950 dark:text-[#F5F3F1]">
                                  {(msg.authorRole === 'agent'
                                    ? msg.authorFirstName || msg.authorName
                                    : msg.authorName
                                  ).replace(/^@+/, '')}
                                </span>
                                {msg.authorRole === 'agent' && msg.authorTeamName && (
                                  <span className="text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                                    ({msg.authorTeamName})
                                  </span>
                                )}
                                {isInternal ? (
                                  <span className="inline-flex items-center gap-1 rounded bg-amber-600 px-1.5 py-0.5 text-[10px] font-bold text-white uppercase">
                                    <Lock className="h-2.5 w-2.5" /> Internal Note (Private)
                                  </span>
                                ) : (
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600 dark:bg-[#202024] dark:text-[#D2CCC6]">
                                    {msg.authorRole}
                                  </span>
                                )}
                              </div>
                              <span className="text-[11px] text-slate-500 tabular-nums dark:text-[#A5A09B]">
                                {formatShortDateTime(msg.createdAtIso)}
                              </span>
                            </div>

                            <div className="mt-2.5">
                              <SafeArticleContent content={msg.body} />
                            </div>

                            {msg.attachments.length > 0 && (
                              <div className="mt-3 flex flex-wrap gap-2">
                                {msg.attachments.map((att) => (
                                  <a
                                    key={att.id}
                                    href={att.downloadUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/10 bg-white px-2.5 py-1 text-[11px] font-semibold dark:border-[#302A27] dark:bg-[#141416]"
                                  >
                                    <Download className="h-3 w-3 text-[#E25303] dark:text-[#F09A5A]" />
                                    <span>{att.originalName}</span>
                                    <span className="text-slate-400">
                                      ({formatBytes(att.sizeBytes)})
                                    </span>
                                  </a>
                                ))}
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>

                    {/* Agent Reply / Internal Note Composer */}
                    <div
                      className={`space-y-3 rounded-2xl border p-4 ${
                        visibility === 'internal'
                          ? 'border-amber-500/50 bg-amber-50/75 dark:border-amber-500/40 dark:bg-amber-950/25'
                          : 'border-slate-900/10 bg-white/95 dark:border-[#302A27] dark:bg-[#19191D]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setVisibility('public')}
                            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                              visibility === 'public'
                                ? 'bg-[#E25303] text-white dark:bg-[#C65A24]'
                                : 'bg-white text-slate-700 dark:bg-[#141416] dark:text-[#D2CCC6]'
                            }`}
                          >
                            Public Reply
                          </button>
                          <button
                            type="button"
                            onClick={() => setVisibility('internal')}
                            className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                              visibility === 'internal'
                                ? 'bg-amber-600 text-white'
                                : 'bg-white text-slate-700 dark:bg-[#141416] dark:text-[#D2CCC6]'
                            }`}
                          >
                            <Lock className="h-3 w-3" />
                            <span>Internal Note</span>
                          </button>
                        </div>

                        <div className="w-52">
                          <MapleSelect
                            value={selectedCannedId}
                            onChange={applyCannedMacro}
                            aria-label="Insert canned macro"
                            options={[
                              {value: '', label: 'Insert Canned Macro…'},
                              ...cannedMessages.map((c) => ({
                                value: c.id,
                                label: `${c.shortcut} · ${c.title}`,
                              })),
                            ]}
                          />
                        </div>
                      </div>

                      {visibility === 'internal' && (
                        <p className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            Internal Notes are strictly hidden from customers and never trigger
                            emails or reset inactivity timers.
                          </span>
                        </p>
                      )}

                      <AgentReplyEditor
                        rows={5}
                        disabled={sendingReply}
                        value={composerBody}
                        onChange={setComposerBody}
                        placeholder={
                          visibility === 'internal'
                            ? 'Write a private internal note for Maple Support staff…'
                            : 'Write a public reply to the customer…'
                        }
                      />
                      {visibility === 'public' && (
                        <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                          Auto-signature appended automatically:{' '}
                          <span className="font-mono">
                            Maple Support,{' '}
                            {resolveSupportAgentDisplayName(supportAccess?.displayName, account.handle)}
                          </span>
                        </p>
                      )}

                      {composerAttachments.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {composerAttachments.map((att) => (
                            <span
                              key={att.id}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-900/10 bg-white px-2 py-0.5 text-[11px] dark:border-[#302A27] dark:bg-[#141416]"
                            >
                              <Paperclip className="h-3 w-3" />
                              <span>{att.originalName}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setComposerAttachments((prev) =>
                                    prev.filter((item) => item.id !== att.id),
                                  )
                                }
                              >
                                &times;
                              </button>
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#D2CCC6]">
                            <Upload className="h-3.5 w-3.5" />
                            <span>{uploading ? 'Uploading…' : 'Attach'}</span>
                            <input
                              type="file"
                              multiple
                              onChange={(e) => {
                                void handleUploadAttachment(e.target.files);
                                e.currentTarget.value = '';
                              }}
                              className="hidden"
                            />
                          </label>
                        </div>

                        {visibility === 'internal' ? (
                          <button
                            type="button"
                            disabled={sendingReply || !composerBody.trim()}
                            onClick={() => void handleSubmitAgentMessage()}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                          >
                            <Lock className="h-3.5 w-3.5" />
                            <span>Save Internal Note</span>
                          </button>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={sendingReply || !composerBody.trim()}
                              onClick={() => void handleSubmitAgentMessage('pending')}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
                            >
                              <Send className="h-3.5 w-3.5" />
                              <span>Reply &amp; Pending</span>
                            </button>
                            <button
                              type="button"
                              disabled={sendingReply || !composerBody.trim()}
                              onClick={() => void handleSubmitAgentMessage('open')}
                              className="rounded-xl border border-slate-900/15 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:hover:bg-[#2A2A31] disabled:opacity-50 dark:border-[#302A27] dark:bg-[#202024] dark:text-[#F5F3F1]"
                            >
                              as Open
                            </button>
                            <button
                              type="button"
                              disabled={sendingReply || !composerBody.trim()}
                              onClick={() => void handleSubmitAgentMessage('solved')}
                              className="rounded-xl border border-sky-600/35 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-50 dark:border-sky-500/40 dark:bg-sky-950/45 dark:text-sky-300"
                            >
                              as Solved
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Right-Hand Customer Profile & Ticket Merge/Activity Sidebar */}
              <div className="min-w-0 space-y-4">
                {selectedTicket && (
                  <>
                    {selectedTicket.appealPunishment && (
                      <LinkedPunishmentAppealCard
                        punishment={selectedTicket.appealPunishment}
                        heading="Linked Punishment Appeal"
                        compact
                      />
                    )}
                    {(() => {
                      const entries = Object.entries(selectedTicket.dynamicFields ?? {}).filter(
                        ([, val]) => val !== '' && val !== null && val !== undefined,
                      );
                      if (entries.length === 0) return null;
                      const labelByKey = new Map(
                        (config?.customFields ?? []).map((f) => [f.fieldKey, f.label]),
                      );
                      return (
                        <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-4 dark:border-[#302A27] dark:bg-[#19191D]">
                          <h3 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                            Submitted Fields
                          </h3>
                          <dl className="mt-3 space-y-2 text-xs">
                            {entries.map(([key, val]) => (
                              <div key={key}>
                                <dt className="font-mono text-[10px] text-slate-500 uppercase dark:text-[#A5A09B]">
                                  {labelByKey.get(key) ?? key.replaceAll('_', ' ')}
                                </dt>
                                <dd className="mt-0.5 break-words text-slate-900 dark:text-[#F5F3F1]">
                                  {typeof val === 'boolean' ? (val ? 'Yes' : 'No') : String(val)}
                                </dd>
                              </div>
                            ))}
                          </dl>
                        </div>
                      );
                    })()}
                    <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-4 dark:border-[#302A27] dark:bg-[#19191D]">
                      <h3 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                        Customer Profile
                      </h3>
                      <dl className="mt-3 space-y-2 text-xs">
                        <div className="flex justify-between gap-2">
                          <dt className="text-slate-500 dark:text-[#A5A09B]">Player</dt>
                          <dd className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                            {customerProfile?.minecraftUsername ??
                              selectedTicket.customerMinecraftUsername ??
                              (customerProfile ? customerProfile.handle : selectedTicket.senderName).replace(/^@+/, '')}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-slate-500 dark:text-[#A5A09B]">Email</dt>
                          <dd className="truncate font-mono text-[11px] text-slate-700 dark:text-[#D2CCC6]">
                            {customerProfile?.email ?? selectedTicket.senderEmail}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-slate-500 dark:text-[#A5A09B]">Minecraft</dt>
                          <dd className="font-mono text-slate-900 dark:text-[#F5F3F1]">
                            {customerProfile?.minecraftUsername ??
                              selectedTicket.customerMinecraftUsername ??
                              'Unlinked'}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-slate-500 dark:text-[#A5A09B]">Discord</dt>
                          <dd className="text-slate-900 dark:text-[#F5F3F1]">
                            {customerProfile?.discordUsername ??
                              selectedTicket.customerDiscordUsername ??
                              'Unlinked'}
                          </dd>
                        </div>
                        {customerProfile && (
                          <>
                            <div className="flex justify-between gap-2">
                              <dt className="text-slate-500 dark:text-[#A5A09B]">Maple+</dt>
                              <dd className="font-semibold text-[#E25303] dark:text-[#F09A5A]">
                                {customerProfile.maplePlus ? 'Active' : 'Free'}
                              </dd>
                            </div>
                            <div className="flex justify-between gap-2">
                              <dt className="text-slate-500 dark:text-[#A5A09B]">
                                Maple Shards
                              </dt>
                              <dd className="font-mono tabular-nums text-slate-900 dark:text-[#F5F3F1]">
                                {customerProfile.shardsBalance.toLocaleString()}
                              </dd>
                            </div>
                          </>
                        )}
                      </dl>

                      {/* Customer Tags & Private Notes */}
                      {customerProfile && hasPerm('customers.notes') && (
                        <div className="mt-4 space-y-3 border-t border-slate-900/8 pt-3 dark:border-[#302A27]">
                          <div className="flex flex-wrap items-center gap-1">
                            {customerProfile.tags.map((tg) => (
                              <span
                                key={tg}
                                className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold dark:bg-[#202024]"
                              >
                                <Tag className="h-2.5 w-2.5" />
                                {tg}
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleUpdateCustomerTags(
                                      customerProfile.tags.filter((x) => x !== tg),
                                    )
                                  }
                                >
                                  &times;
                                </button>
                              </span>
                            ))}
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                if (!newCustomerTag.trim()) return;
                                void handleUpdateCustomerTags([
                                  ...customerProfile.tags,
                                  newCustomerTag.trim().toLowerCase(),
                                ]);
                                setNewCustomerTag('');
                              }}
                            >
                              <input
                                type="text"
                                value={newCustomerTag}
                                onChange={(e) => setNewCustomerTag(e.target.value)}
                                placeholder="+ user tag"
                                className="w-20 rounded border border-slate-900/12 bg-slate-50 px-1.5 py-0.5 text-[10px] dark:border-[#302A27] dark:bg-[#141416]"
                              />
                            </form>
                          </div>

                          <div>
                            <p className="text-[11px] font-bold text-slate-700 dark:text-[#D2CCC6]">
                              Private Customer Notes
                            </p>
                            <div className="mt-1.5 max-h-32 space-y-1.5 overflow-y-auto">
                              {customerProfile.notes.map((n) => (
                                <div
                                  key={n.id}
                                  className="rounded-lg bg-slate-50 p-2 text-[11px] dark:bg-[#141416]"
                                >
                                  <p className="text-slate-800 dark:text-[#F5F3F1]">{n.note}</p>
                                  <p className="mt-0.5 text-[10px] text-slate-500 dark:text-[#A5A09B]">
                                    {n.authorHandle.replace(/^@+/, '')} · {formatShortDateTime(n.createdAtIso)}
                                  </p>
                                </div>
                              ))}
                            </div>
                            <form onSubmit={handleAddCustomerNote} className="mt-2 flex gap-1.5">
                              <input
                                type="text"
                                value={newCustomerNote}
                                onChange={(e) => setNewCustomerNote(e.target.value)}
                                placeholder="Add private customer note…"
                                className="flex-1 rounded-lg border border-slate-900/12 bg-slate-50 px-2 py-1 text-[11px] dark:border-[#302A27] dark:bg-[#141416]"
                              />
                              <button
                                type="submit"
                                className="rounded-lg bg-[#E25303] px-2.5 py-1 text-[11px] font-semibold text-white dark:bg-[#C65A24]"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            </form>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Link / Merge Ticket */}
                    {hasPerm('tickets.merge') && (
                      <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-4 dark:border-[#302A27] dark:bg-[#19191D]">
                        <h3 className="flex items-center gap-1.5 font-display text-xs font-bold text-slate-950 dark:text-[#F5F3F1]">
                          <Link2 className="h-3.5 w-3.5 text-[#E25303] dark:text-[#F09A5A]" />
                          <span>Link or Merge Ticket</span>
                        </h3>
                        <form onSubmit={handleLinkTicket} className="mt-2.5 space-y-2">
                          <input
                            type="text"
                            value={linkTargetCode}
                            onChange={(e) => setLinkTargetCode(e.target.value)}
                            placeholder="Target #2"
                            className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1.5 font-mono text-xs dark:border-[#302A27] dark:bg-[#141416]"
                          />
                          <div className="flex gap-2">
                            <div className="flex-1">
                              <MapleSelect
                                value={linkType}
                                onChange={(v) =>
                                  setLinkType(v as 'related' | 'duplicate' | 'merged')
                                }
                                aria-label="Link type"
                                options={[
                                  {value: 'related', label: 'Related'},
                                  {value: 'duplicate', label: 'Duplicate'},
                                  {value: 'merged', label: 'Merge Into Target'},
                                ]}
                              />
                            </div>
                            <button
                              type="submit"
                              className="rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-semibold text-white dark:bg-[#C65A24]"
                            >
                              Apply
                            </button>
                          </div>
                        </form>
                        {selectedTicket.links.length > 0 && (
                          <ul className="mt-2.5 space-y-1 text-[11px]">
                            {selectedTicket.links.map((lk) => (
                              <li key={lk.id}>
                                <button
                                  type="button"
                                  onClick={() => setSelectedCode(lk.targetTicketCode)}
                                  className="text-[#E25303] hover:underline dark:text-[#F09A5A]"
                                >
                                  {lk.linkType}: {lk.targetTicketCode}
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}

                    {/* Audit Activity Trail */}
                    <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-4 dark:border-[#302A27] dark:bg-[#19191D]">
                      <h3 className="font-display text-xs font-bold text-slate-950 dark:text-[#F5F3F1]">
                        Ticket Activity
                      </h3>
                      <ul className="maple-scrollbar mt-2.5 max-h-44 space-y-2 overflow-y-auto text-[11px]">
                        {selectedTicket.activities.map((act) => (
                          <li key={act.id} className="text-slate-600 dark:text-[#A5A09B]">
                            <span className="font-semibold text-slate-900 dark:text-[#F5F3F1]">
                              {act.actorName}
                            </span>{' '}
                            {act.summary}
                            <span className="block text-[10px] opacity-75">
                              {formatShortDateTime(act.createdAtIso)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {section === 'customers' && (
            <div className="space-y-4 rounded-2xl border border-slate-900/10 bg-white/95 p-5 dark:border-[#302A27] dark:bg-[#19191D]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                  Customer Directory
                </h2>
                <input
                  type="search"
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  placeholder="Search name, email, or Minecraft IGN…"
                  className="w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs sm:w-72 dark:border-[#302A27] dark:bg-[#141416]"
                />
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-900/8 text-left text-xs dark:divide-[#302A27]">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500 dark:bg-[#141416] dark:text-[#A5A09B]">
                    <tr>
                      <th className="px-3 py-2.5">Player</th>
                      <th className="px-3 py-2.5">Email</th>
                      <th className="px-3 py-2.5">Minecraft</th>
                      <th className="px-3 py-2.5">Maple+</th>
                      <th className="px-3 py-2.5">Tickets</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-900/6 dark:divide-[#302A27]">
                    {customers.map((c) => (
                      <tr key={c.userId} className="hover:bg-slate-50 dark:hover:bg-[#202024]">
                        <td className="px-3 py-2.5 font-semibold">
                          {c.minecraftUsername ?? c.email ?? c.handle.replace(/^@+/, '')}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px]">{c.email ?? '—'}</td>
                        <td className="px-3 py-2.5 font-mono">{c.minecraftUsername ?? '—'}</td>
                        <td className="px-3 py-2.5">{c.maplePlus ? 'Active' : 'Standard'}</td>
                        <td className="px-3 py-2.5 font-mono tabular-nums">{c.ticketCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'agents' && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {agents.map((ag) => (
                <article
                  key={ag.userId}
                  className="rounded-2xl border border-slate-900/10 bg-white/95 p-5 dark:border-[#302A27] dark:bg-[#19191D]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <AgentIconAvatar
                        iconUrl={ag.avatarIconUrl}
                        name={resolveSupportAgentDisplayName(ag.displayName, ag.handle)}
                        size="md"
                      />
                      <div>
                        <p className="text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                          {resolveSupportAgentDisplayName(ag.displayName, ag.handle)}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                          {ag.displayName &&
                          ag.displayName.trim().replace(/^@+/, '').toLowerCase() !==
                            ag.handle.replace(/^@+/, '').toLowerCase()
                            ? `@${ag.handle.replace(/^@+/, '')} · `
                            : ''}
                          {ag.supportRoleName}
                          {ag.teamName ? ` · ${ag.teamName}` : ''}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                        ag.availability === 'online'
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : ag.availability === 'away'
                            ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-[#202024] dark:text-[#A5A09B]'
                      }`}
                    >
                      {ag.availability}
                    </span>
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-900/8 pt-3 text-xs dark:border-[#302A27]">
                    <div>
                      <dt className="text-[11px] text-slate-500 dark:text-[#A5A09B]">Active</dt>
                      <dd className="font-mono text-base font-bold tabular-nums">
                        {ag.activeTicketsCount}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-slate-500 dark:text-[#A5A09B]">Resolved</dt>
                      <dd className="font-mono text-base font-bold tabular-nums">
                        {ag.solvedCount}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                        Avg Resolution
                      </dt>
                      <dd className="font-mono font-semibold tabular-nums">
                        {ag.avgHandlingHours}h
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-slate-500 dark:text-[#A5A09B]">CSAT</dt>
                      <dd className="font-mono font-semibold tabular-nums">
                        {ag.csatAverage !== null ? `${ag.csatAverage}/5` : '—'}
                      </dd>
                    </div>
                  </dl>

                  <div className="mt-3 flex items-center justify-between text-[11px]">
                    <span className="text-slate-500 dark:text-[#A5A09B]">Workload</span>
                    <span
                      className={`font-bold ${
                        ag.workloadLevel === 'High'
                          ? 'text-red-500'
                          : ag.workloadLevel === 'Medium'
                            ? 'text-[#E25303] dark:text-[#F09A5A]'
                            : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {ag.workloadLevel}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          )}

          {section === 'teams' && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {teams.map((tm) => (
                <div
                  key={tm.id}
                  className="rounded-2xl border border-slate-900/10 bg-white/95 p-5 dark:border-[#302A27] dark:bg-[#19191D]"
                >
                  <h3 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                    {tm.name}
                  </h3>
                  <p className="mt-1 text-xs text-slate-600 dark:text-[#A5A09B]">
                    {tm.description}
                  </p>
                  <p className="mt-3 text-[11px] font-semibold text-[#E25303] dark:text-[#F09A5A]">
                    Agents assigned: {agents.filter((a) => a.teamId === tm.id).length}
                  </p>
                </div>
              ))}
            </div>
          )}

          {section === 'kb' && (
            <div className="space-y-3 rounded-2xl border border-slate-900/10 bg-white/95 p-5 dark:border-[#302A27] dark:bg-[#19191D]">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                  Published Knowledge Base Reference
                </h2>
                {supportAccess.isAdminPanelEligible && (
                  <button
                    type="button"
                    onClick={() => navigateSupport('admin')}
                    className="rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-semibold text-white dark:bg-[#C65A24]"
                  >
                    Manage Articles in Admin
                  </button>
                )}
              </div>
              <div className="divide-y divide-slate-900/8 dark:divide-[#302A27]">
                {kbArticles.map((art) => (
                  <div key={art.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div>
                      <p className="text-xs font-bold text-slate-950 dark:text-[#F5F3F1]">
                        {art.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                        {art.sectionName} · {art.viewsCount} views
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigateSupport(`articles/${encodeURIComponent(art.slug)}`)}
                      className="text-xs font-semibold text-[#E25303] hover:underline dark:text-[#F09A5A]"
                    >
                      View &rarr;
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {section === 'analytics' && analytics && (
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-5 dark:border-[#302A27] dark:bg-[#19191D]">
                <h3 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                  Tickets by Category
                </h3>
                <div className="mt-4 space-y-2.5">
                  {analytics.byCategory.map((item) => {
                    const max = Math.max(1, ...analytics.byCategory.map((x) => x.count));
                    return (
                      <div key={item.category} className="space-y-1 text-xs">
                        <div className="flex justify-between">
                          <span className="capitalize">{item.category.replace('-', ' ')}</span>
                          <span className="font-mono font-bold tabular-nums">{item.count}</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-[#141416]">
                          <div
                            className="h-full rounded-full bg-[#E25303] dark:bg-[#C65A24]"
                            style={{width: `${Math.round((item.count / max) * 100)}%`}}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-5 dark:border-[#302A27] dark:bg-[#19191D]">
                <h3 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                  Performance &amp; Automation Outcomes
                </h3>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#141416]">
                    <dt className="text-slate-500 dark:text-[#A5A09B]">CSAT Response Rate</dt>
                    <dd className="mt-1 font-mono text-lg font-bold">
                      {analytics.csatResponseRatePercent !== null
                        ? `${analytics.csatResponseRatePercent}%`
                        : '—'}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#141416]">
                    <dt className="text-slate-500 dark:text-[#A5A09B]">Reopened Tickets</dt>
                    <dd className="mt-1 font-mono text-lg font-bold">{analytics.reopenedCount}</dd>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#141416]">
                    <dt className="text-slate-500 dark:text-[#A5A09B]">Auto-Solved (Inactivity)</dt>
                    <dd className="mt-1 font-mono text-lg font-bold">{analytics.autoSolvedCount}</dd>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#141416]">
                    <dt className="text-slate-500 dark:text-[#A5A09B]">CSAT Responses</dt>
                    <dd className="mt-1 font-mono text-lg font-bold">
                      {analytics.csatResponseCount}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          )}

          {section === 'reports' && (
            <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-6 dark:border-[#302A27] dark:bg-[#19191D]">
              <h2 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                Export Support Reports
              </h2>
              <p className="mt-1 text-xs text-slate-600 dark:text-[#A5A09B]">
                Download a formula-safe CSV export containing ticket codes, categories, statuses,
                priorities, linked Minecraft usernames, first response timestamps, and resolution
                timestamps.
              </p>
              <div className="mt-4">
                <a
                  href="/api/v1/support/admin/reports/csv"
                  className="inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download CSV Ticket Report</span>
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
