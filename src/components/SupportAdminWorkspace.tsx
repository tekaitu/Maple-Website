import {FormEvent, useCallback, useEffect, useState} from 'react';
import {
  BarChart3,
  BookOpen,
  Bot,
  CheckCircle2,
  ClipboardList,
  Inbox,
  Lock,
  Play,
  Plus,
  Search,
  Send,
  Settings,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import {mapleApiRequest, usePlatform} from '../context/PlatformContext';
import type {
  AutomationTriggerType,
  KnowledgeArticleRecord,
  MapleUserRole,
  SupportAgentPermissions,
  SupportAgentRecord,
  SupportAnalyticsSummary,
  SupportAuditLogRecord,
  SupportAutomationRuleRecord,
  SupportSettingsRecord,
  SupportTicketDetail,
  SupportTicketPriority,
  SupportTicketRecord,
  SupportTicketStatus,
} from '../types/platform';

type SupportSubTab = 'workspace' | 'kb' | 'analytics' | 'rules' | 'agents' | 'settings';

export function SupportAdminWorkspace({
  onOverviewRefresh,
}: {
  onOverviewRefresh?: () => Promise<void>;
}) {
  const {account} = usePlatform();
  const isAdmin = account?.role === 'admin';

  const [subTab, setSubTab] = useState<SupportSubTab>('workspace');
  const [feedback, setFeedback] = useState<{ok: boolean; text: string} | null>(null);
  const [busy, setBusy] = useState(false);

  // Agent context & permissions
  const [myPerms, setMyPerms] = useState<SupportAgentPermissions | null>(null);
  const [agentChoices, setAgentChoices] = useState<
    {userId: string; handle: string; role: string; openAssignedCount: number; isAvailableForAssignment: boolean}[]
  >([]);

  // Agent Workspace Queue
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [ticketSearch, setTicketSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [assigneeFilter, setAssigneeFilter] = useState('all');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<SupportTicketDetail | null>(null);

  // Composer state (Public Reply vs Internal Note)
  const [composerMode, setComposerMode] = useState<'reply' | 'internal'>('reply');
  const [composerBody, setComposerBody] = useState('');
  const [composerNextStatus, setComposerNextStatus] = useState<SupportTicketStatus>('in_progress');

  // Knowledge Base Manager
  const [kbArticles, setKbArticles] = useState<KnowledgeArticleRecord[]>([]);
  const [editingArticleId, setEditingArticleId] = useState<string | null>(null);
  const [kbTitle, setKbTitle] = useState('');
  const [kbCategory, setKbCategory] = useState('Account & Login');
  const [kbSummary, setKbSummary] = useState('');
  const [kbBody, setKbBody] = useState('');
  const [kbPublished, setKbPublished] = useState(true);

  // Analytics
  const [analytics, setAnalytics] = useState<SupportAnalyticsSummary | null>(null);

  // Automation Rules
  const [rules, setRules] = useState<SupportAutomationRuleRecord[]>([]);
  const [newRuleName, setNewRuleName] = useState('');
  const [newRuleDesc, setNewRuleDesc] = useState('');
  const [newRuleTrigger, setNewRuleTrigger] = useState<AutomationTriggerType>('ticket_created');
  const [newRuleCategory, setNewRuleCategory] = useState('');
  const [newRuleKeywords, setNewRuleKeywords] = useState('');
  const [newRulePriority, setNewRulePriority] = useState<SupportTicketPriority | ''>('high');
  const [newRuleAutoAssign, setNewRuleAutoAssign] = useState(false);

  // Agents & Permissions
  const [agents, setAgents] = useState<SupportAgentRecord[]>([]);
  const [promoteIdent, setPromoteIdent] = useState('');
  const [promoteRole, setPromoteRole] = useState<MapleUserRole>('staff');

  // Settings & Audit Logs
  const [settings, setSettings] = useState<SupportSettingsRecord | null>(null);
  const [auditLogs, setAuditLogs] = useState<SupportAuditLogRecord[]>([]);

  const loadAgentContext = useCallback(async () => {
    const res = await mapleApiRequest<{
      permissions: SupportAgentPermissions;
      agents: typeof agentChoices;
    }>('/api/v1/support/agent/me');
    if (res.ok) {
      setMyPerms(res.data.permissions);
      setAgentChoices(res.data.agents);
    }
  }, []);

  const loadQueue = useCallback(async () => {
    const params = new URLSearchParams();
    if (ticketSearch.trim()) params.set('search', ticketSearch.trim());
    if (statusFilter !== 'all') params.set('status', statusFilter);
    if (priorityFilter !== 'all') params.set('priority', priorityFilter);
    if (assigneeFilter === 'unassigned') {
      params.set('unassignedOnly', '1');
    } else if (assigneeFilter === 'mine' && account) {
      params.set('assignedStaffId', account.id);
    } else if (assigneeFilter !== 'all') {
      params.set('assignedStaffId', assigneeFilter);
    }

    const res = await mapleApiRequest<{tickets: SupportTicketRecord[]}>(
      `/api/v1/support/agent/tickets?${params.toString()}`,
    );
    if (res.ok) {
      setTickets(res.data.tickets);
    }
  }, [ticketSearch, statusFilter, priorityFilter, assigneeFilter, account]);

  const loadDetail = useCallback(async (ticketId: string) => {
    const res = await mapleApiRequest<SupportTicketDetail>(
      `/api/v1/support/agent/tickets/${encodeURIComponent(ticketId)}`,
    );
    if (res.ok) {
      setSelectedDetail(res.data);
      setComposerNextStatus(
        res.data.ticket.status === 'open' ? 'in_progress' : res.data.ticket.status,
      );
    }
  }, []);

  const loadKbAdmin = useCallback(async () => {
    const res = await mapleApiRequest<{articles: KnowledgeArticleRecord[]}>(
      '/api/v1/support/admin/articles',
    );
    if (res.ok) setKbArticles(res.data.articles);
  }, []);

  const loadAnalytics = useCallback(async () => {
    const res = await mapleApiRequest<{analytics: SupportAnalyticsSummary}>(
      '/api/v1/support/admin/analytics',
    );
    if (res.ok) setAnalytics(res.data.analytics);
  }, []);

  const loadRules = useCallback(async () => {
    const res = await mapleApiRequest<{rules: SupportAutomationRuleRecord[]}>(
      '/api/v1/support/admin/rules',
    );
    if (res.ok) setRules(res.data.rules);
  }, []);

  const loadAgents = useCallback(async () => {
    const res = await mapleApiRequest<{agents: SupportAgentRecord[]}>(
      '/api/v1/support/admin/agents',
    );
    if (res.ok) setAgents(res.data.agents);
  }, []);

  const loadSettingsAndAudit = useCallback(async () => {
    const [setRes, audRes] = await Promise.all([
      mapleApiRequest<{settings: SupportSettingsRecord}>('/api/v1/support/admin/settings'),
      mapleApiRequest<{logs: SupportAuditLogRecord[]}>('/api/v1/support/admin/audit-logs?limit=40'),
    ]);
    if (setRes.ok) setSettings(setRes.data.settings);
    if (audRes.ok) setAuditLogs(audRes.data.logs);
  }, []);

  useEffect(() => {
    void loadAgentContext();
    void loadQueue();
  }, [loadAgentContext, loadQueue]);

  useEffect(() => {
    if (selectedTicketId) {
      void loadDetail(selectedTicketId);
    } else {
      setSelectedDetail(null);
    }
  }, [selectedTicketId, loadDetail]);

  useEffect(() => {
    if (subTab === 'kb') void loadKbAdmin();
    if (subTab === 'analytics') void loadAnalytics();
    if (subTab === 'rules') void loadRules();
    if (subTab === 'agents') void loadAgents();
    if (subTab === 'settings') void loadSettingsAndAudit();
  }, [subTab, loadKbAdmin, loadAnalytics, loadRules, loadAgents, loadSettingsAndAudit]);

  const handleTicketPatch = async (
    ticketId: string,
    patch: {status?: SupportTicketStatus; priority?: SupportTicketPriority; assignedStaffId?: string | null},
  ) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await mapleApiRequest<SupportTicketDetail>(
        `/api/v1/support/agent/tickets/${encodeURIComponent(ticketId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(patch),
        },
      );
      if (!res.ok) {
        setFeedback({ok: false, text: res.data.error ?? 'Failed to update ticket.'});
        return;
      }
      setSelectedDetail(res.data);
      setFeedback({ok: true, text: `Ticket ${ticketId} updated.`});
      await Promise.all([loadQueue(), onOverviewRefresh ? onOverviewRefresh() : Promise.resolve()]);
    } finally {
      setBusy(false);
    }
  };

  const handleSendMessage = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedDetail || !composerBody.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await mapleApiRequest<SupportTicketDetail & {emailSent?: boolean}>(
        `/api/v1/support/agent/tickets/${encodeURIComponent(selectedDetail.ticket.id)}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({
            message: composerBody,
            isInternalNote: composerMode === 'internal',
            status: composerMode === 'reply' ? composerNextStatus : undefined,
          }),
        },
      );
      if (!res.ok) {
        setFeedback({ok: false, text: res.data.error ?? 'Could not post ticket message.'});
        return;
      }
      setSelectedDetail(res.data);
      setComposerBody('');
      setFeedback({
        ok: true,
        text:
          composerMode === 'internal'
            ? 'Internal staff note saved (hidden from customer).'
            : res.data.emailSent
              ? `Public reply posted & emailed to ${selectedDetail.ticket.senderEmail}.`
              : 'Public reply posted to ticket thread.',
      });
      await Promise.all([loadQueue(), onOverviewRefresh ? onOverviewRefresh() : Promise.resolve()]);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveArticle = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const url = editingArticleId
        ? `/api/v1/support/admin/articles/${encodeURIComponent(editingArticleId)}`
        : '/api/v1/support/admin/articles';
      const method = editingArticleId ? 'PATCH' : 'POST';
      const res = await mapleApiRequest<{article: KnowledgeArticleRecord}>(url, {
        method,
        body: JSON.stringify({
          title: kbTitle,
          category: kbCategory,
          summary: kbSummary,
          body: kbBody,
          isPublished: kbPublished,
        }),
      });
      if (!res.ok) {
        setFeedback({ok: false, text: res.data.error ?? 'Could not save article.'});
        return;
      }
      setEditingArticleId(null);
      setKbTitle('');
      setKbSummary('');
      setKbBody('');
      setKbPublished(true);
      setFeedback({ok: true, text: `Saved article "${res.data.article.title}".`});
      await loadKbAdmin();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteArticle = async (articleId: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await mapleApiRequest<{ok: boolean}>(
        `/api/v1/support/admin/articles/${encodeURIComponent(articleId)}`,
        {method: 'DELETE'},
      );
      if (!res.ok) {
        setFeedback({ok: false, text: res.data.error ?? 'Could not delete article.'});
        return;
      }
      setFeedback({ok: true, text: 'Article deleted.'});
      await loadKbAdmin();
    } finally {
      setBusy(false);
    }
  };

  const handleCreateRule = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const keywords = newRuleKeywords
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);
      const res = await mapleApiRequest<{rule: SupportAutomationRuleRecord}>(
        '/api/v1/support/admin/rules',
        {
          method: 'POST',
          body: JSON.stringify({
            name: newRuleName,
            description: newRuleDesc || null,
            triggerType: newRuleTrigger,
            enabled: true,
            condition: {
              ...(newRuleCategory.trim() ? {category: newRuleCategory.trim()} : {}),
              ...(keywords.length > 0 ? {keywords} : {}),
              ...(newRuleTrigger === 'hourly_sla' ? {pastSlaDue: true} : {}),
            },
            action: {
              ...(newRulePriority ? {setPriority: newRulePriority} : {}),
              ...(newRuleAutoAssign ? {assignLeastLoaded: true} : {}),
              addSystemNote: `Automated triage applied (${newRuleName.trim()}).`,
            },
          }),
        },
      );
      if (!res.ok) {
        setFeedback({ok: false, text: res.data.error ?? 'Could not create rule.'});
        return;
      }
      setNewRuleName('');
      setNewRuleDesc('');
      setNewRuleCategory('');
      setNewRuleKeywords('');
      setFeedback({ok: true, text: `Automation rule "${res.data.rule.name}" created.`});
      await loadRules();
    } finally {
      setBusy(false);
    }
  };

  const handleToggleRule = async (rule: SupportAutomationRuleRecord) => {
    setBusy(true);
    try {
      const res = await mapleApiRequest<{rule: SupportAutomationRuleRecord}>(
        `/api/v1/support/admin/rules/${encodeURIComponent(rule.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({enabled: !rule.enabled}),
        },
      );
      if (res.ok) {
        await loadRules();
      } else {
        setFeedback({ok: false, text: res.data.error ?? 'Could not update rule.'});
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRunCronManually = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await mapleApiRequest<{
        summary: {actionsApplied: number; escalatedTicketIds: string[]; autoClosedTicketIds: string[]};
      }>('/api/v1/support/admin/cron/trigger', {method: 'POST'});
      if (!res.ok) {
        setFeedback({ok: false, text: res.data.error ?? 'Failed to execute automation run.'});
        return;
      }
      setFeedback({
        ok: true,
        text: `Automation run finished: ${res.data.summary.actionsApplied} action(s) applied.`,
      });
      await Promise.all([loadRules(), loadAnalytics(), loadQueue()]);
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateAgent = async (
    targetUserIdOrIdent: string,
    payload: {role?: MapleUserRole; permissions?: Partial<SupportAgentPermissions>},
  ) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await mapleApiRequest<{agent: SupportAgentRecord}>(
        `/api/v1/support/admin/agents/${encodeURIComponent(targetUserIdOrIdent)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        },
      );
      if (!res.ok) {
        setFeedback({ok: false, text: res.data.error ?? 'Could not update agent permissions.'});
        return;
      }
      setFeedback({ok: true, text: `Updated support permissions for @${res.data.agent.handle}.`});
      await Promise.all([loadAgents(), loadAgentContext()]);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (event: FormEvent) => {
    event.preventDefault();
    if (!settings) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await mapleApiRequest<{settings: SupportSettingsRecord}>(
        '/api/v1/support/admin/settings',
        {
          method: 'PATCH',
          body: JSON.stringify({
            autoAssignEnabled: settings.autoAssignEnabled,
            defaultSlaHours: settings.defaultSlaHours,
            autoCloseResolvedDays: settings.autoCloseResolvedDays,
            csatEnabled: settings.csatEnabled,
            emailNotificationsEnabled: settings.emailNotificationsEnabled,
          }),
        },
      );
      if (!res.ok) {
        setFeedback({ok: false, text: res.data.error ?? 'Could not update support settings.'});
        return;
      }
      setSettings(res.data.settings);
      setFeedback({ok: true, text: 'Support configuration saved.'});
      await loadSettingsAndAudit();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Support Sub-Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-900/10 bg-white/95 p-1.5 dark:border-white/12 dark:bg-[#2E1001]/90">
        {[
          {id: 'workspace' as const, label: 'Agent Workspace', icon: Inbox},
          {id: 'kb' as const, label: 'Knowledge Base', icon: BookOpen},
          {id: 'analytics' as const, label: 'Analytics', icon: BarChart3},
          {id: 'rules' as const, label: 'Automation', icon: Bot},
          {id: 'agents' as const, label: 'Agents & Roles', icon: Users},
          {id: 'settings' as const, label: 'Settings & Audit', icon: Settings},
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                  : 'text-slate-700 hover:bg-slate-100 dark:text-[#F4D9CA] dark:hover:bg-[#381402]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            feedback.ok
              ? 'border-emerald-500/30 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
              : 'border-red-500/30 bg-red-50 text-red-700 dark:bg-red-950/45 dark:text-red-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* 1. AGENT WORKSPACE */}
      {subTab === 'workspace' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1 max-w-xs">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={ticketSearch}
                onChange={(e) => setTicketSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void loadQueue();
                }}
                placeholder="Search ID, subject, email..."
                className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#160701] dark:text-white"
              />
            </div>

            <select
              aria-label="Filter ticket status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/15 dark:bg-[#160701] dark:text-white"
            >
              <option value="all">All Statuses</option>
              <option value="open">Open</option>
              <option value="in_progress">In Progress</option>
              <option value="resolved">Resolved</option>
              <option value="closed">Closed</option>
            </select>

            <select
              aria-label="Filter ticket priority"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/15 dark:bg-[#160701] dark:text-white"
            >
              <option value="all">All Priorities</option>
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="normal">Normal</option>
              <option value="low">Low</option>
            </select>

            <select
              aria-label="Filter ticket assignee"
              value={assigneeFilter}
              onChange={(e) => setAssigneeFilter(e.target.value)}
              className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/15 dark:bg-[#160701] dark:text-white"
            >
              <option value="all">All Assignees</option>
              <option value="mine">Assigned to Me</option>
              <option value="unassigned">Unassigned Only</option>
              {agentChoices.map((ag) => (
                <option key={ag.userId} value={ag.userId}>
                  @{ag.handle} ({ag.openAssignedCount})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void loadQueue()}
              className="rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#3D1603] dark:border-white/15 dark:bg-[#2E1001] dark:text-white"
            >
              Apply
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            {/* Queue Table */}
            <div className="overflow-x-auto rounded-xl border border-slate-900/10 bg-white/95 xl:col-span-5 dark:border-white/12 dark:bg-[#2E1001]/90">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-900/10 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:text-[#C99B83]">
                  <tr>
                    <th className="px-3.5 py-2.5">Ticket</th>
                    <th className="px-3.5 py-2.5">Priority / Assignee</th>
                    <th className="px-3.5 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900/10 dark:divide-white/10">
                  {tickets.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-4 py-8 text-center text-slate-500 dark:text-[#C99B83]">
                        No tickets match your queue filter.
                      </td>
                    </tr>
                  ) : (
                    tickets.map((t) => (
                      <tr
                        key={t.id}
                        onClick={() => setSelectedTicketId(t.id)}
                        className={`cursor-pointer transition-colors ${
                          selectedTicketId === t.id
                            ? 'bg-[#FFF3EC] dark:bg-[#3E1603]'
                            : 'hover:bg-slate-50 dark:hover:bg-[#381402]/60'
                        }`}
                      >
                        <td className="px-3.5 py-2.5">
                          <p className="font-mono font-bold text-[#E25303] dark:text-[#FFB58A]">
                            {t.id}
                          </p>
                          <p className="font-semibold text-slate-950 dark:text-white line-clamp-1">
                            {t.subject}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-[#C99B83]">
                            {t.senderName} · {t.category}
                          </p>
                        </td>
                        <td className="px-3.5 py-2.5 text-[11px]">
                          <p className="font-mono font-bold uppercase text-slate-800 dark:text-[#F4D9CA]">
                            {t.priority ?? 'normal'}
                          </p>
                          <p className="text-slate-500 dark:text-[#C99B83]">
                            {t.assignedStaffHandle ? `@${t.assignedStaffHandle}` : 'Unassigned'}
                          </p>
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-[11px] font-semibold uppercase text-slate-700 dark:text-[#F4D9CA]">
                          {t.status.replace('_', ' ')}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Ticket Workspace Detail */}
            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-5 xl:col-span-7 dark:border-white/12 dark:bg-[#2E1001]/90">
              {!selectedDetail ? (
                <p className="text-xs text-slate-500 dark:text-[#C99B83]">
                  Select a ticket from the queue to inspect linked Maple account metadata, assign an
                  agent, manage priority/status, write internal staff notes, or send an email reply.
                </p>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-900/10 pb-3 dark:border-white/10">
                    <div>
                      <span className="font-mono text-xs font-bold text-[#E25303] dark:text-[#FFB58A]">
                        {selectedDetail.ticket.id} · {selectedDetail.ticket.category}
                      </span>
                      <h2 className="mt-1 font-display text-base font-bold text-slate-950 dark:text-white">
                        {selectedDetail.ticket.subject}
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-[#E8C5B3]">
                        Requester: {selectedDetail.ticket.senderName} ({selectedDetail.ticket.senderEmail})
                      </p>
                    </div>
                    <div className="text-right text-[11px] font-mono text-slate-500 dark:text-[#C99B83]">
                      <p>
                        {selectedDetail.ticket.emailDelivered ? 'Email Delivered' : 'Queue Only'}
                      </p>
                      {selectedDetail.ticket.slaDueAtIso && (
                        <p>SLA: {new Date(selectedDetail.ticket.slaDueAtIso).toLocaleString()}</p>
                      )}
                    </div>
                  </div>

                  {/* Linked Maple Player Summary */}
                  {selectedDetail.requesterAccount && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-900/10 bg-slate-50 px-3 py-2 text-[11px] dark:border-white/10 dark:bg-[#160701]">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        Player:{' '}
                        {selectedDetail.requesterAccount.minecraftUsername ??
                          selectedDetail.ticket.senderEmail}{' '}
                        · {selectedDetail.requesterAccount.shardsBalance.toLocaleString()} Shards
                      </span>
                      <span className="font-mono text-slate-600 dark:text-[#C99B83]">
                        DC: {selectedDetail.requesterAccount.discordUsername ?? '—'} · MC:{' '}
                        {selectedDetail.requesterAccount.minecraftUsername ?? '—'}
                      </span>
                    </div>
                  )}

                  {/* Assignment, Priority & Status Controls */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 dark:text-[#C99B83]">
                        Assigned Agent
                      </label>
                      <select
                        disabled={busy || (myPerms !== null && !myPerms.canAssign)}
                        value={selectedDetail.ticket.assignedStaffId ?? ''}
                        onChange={(e) =>
                          void handleTicketPatch(selectedDetail.ticket.id, {
                            assignedStaffId: e.target.value || null,
                          })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                      >
                        <option value="">Unassigned</option>
                        {agentChoices.map((ag) => (
                          <option key={ag.userId} value={ag.userId}>
                            @{ag.handle} ({ag.role})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 dark:text-[#C99B83]">
                        Priority
                      </label>
                      <select
                        disabled={busy || (myPerms !== null && !myPerms.canReply)}
                        value={selectedDetail.ticket.priority ?? 'normal'}
                        onChange={(e) =>
                          void handleTicketPatch(selectedDetail.ticket.id, {
                            priority: e.target.value as SupportTicketPriority,
                          })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                      >
                        <option value="low">Low</option>
                        <option value="normal">Normal</option>
                        <option value="high">High</option>
                        <option value="urgent">Urgent</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 dark:text-[#C99B83]">
                        Ticket Status
                      </label>
                      <select
                        disabled={busy || (myPerms !== null && !myPerms.canReply)}
                        value={selectedDetail.ticket.status}
                        onChange={(e) =>
                          void handleTicketPatch(selectedDetail.ticket.id, {
                            status: e.target.value as SupportTicketStatus,
                          })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                      >
                        <option value="open">Open</option>
                        <option value="in_progress">In Progress</option>
                        <option value="resolved">Resolved</option>
                        <option value="closed">Closed</option>
                      </select>
                    </div>
                  </div>

                  {/* Conversation + Internal Notes Timeline */}
                  <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1 border-t border-slate-900/10 pt-3 dark:border-white/10">
                    {selectedDetail.messages.map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-lg border p-3 text-xs ${
                          m.isInternalNote
                            ? 'border-amber-500/35 bg-amber-50/90 dark:border-amber-400/30 dark:bg-amber-950/35'
                            : m.authorType === 'agent'
                              ? 'border-emerald-500/25 bg-emerald-50/60 dark:border-emerald-500/25 dark:bg-emerald-950/25'
                              : 'border-slate-900/10 bg-slate-50 dark:border-white/10 dark:bg-[#160701]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold text-slate-950 dark:text-white">
                            {m.authorHandle}{' '}
                            {m.isInternalNote ? (
                              <span className="font-mono text-amber-700 dark:text-amber-300">
                                · INTERNAL NOTE
                              </span>
                            ) : m.authorType === 'agent' ? (
                              <span className="font-mono text-emerald-700 dark:text-emerald-300">
                                · PUBLIC REPLY{m.emailSent ? ' (EMAILED)' : ''}
                              </span>
                            ) : (
                              <span className="font-mono text-slate-500 dark:text-[#C99B83]">
                                · CUSTOMER
                              </span>
                            )}
                          </span>
                          <span className="font-mono text-slate-500 dark:text-[#C99B83]">
                            {new Date(m.createdAtIso).toLocaleString()}
                          </span>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap leading-relaxed text-slate-800 dark:text-[#F4D9CA]">
                          {m.body}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Dual-Mode Reply / Internal Note Form */}
                  <form
                    onSubmit={(e) => void handleSendMessage(e)}
                    className="space-y-3 border-t border-slate-900/10 pt-3 dark:border-white/10"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setComposerMode('reply')}
                        className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                          composerMode === 'reply'
                            ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                            : 'border border-slate-900/12 bg-slate-100 text-slate-700 dark:border-white/15 dark:bg-[#160701] dark:text-[#F4D9CA]'
                        }`}
                      >
                        Public Reply (Emails Customer)
                      </button>
                      <button
                        type="button"
                        onClick={() => setComposerMode('internal')}
                        className={`inline-flex items-center gap-1 rounded-lg px-3 py-1 text-xs font-semibold ${
                          composerMode === 'internal'
                            ? 'bg-amber-600 text-white'
                            : 'border border-slate-900/12 bg-slate-100 text-slate-700 dark:border-white/15 dark:bg-[#160701] dark:text-[#F4D9CA]'
                        }`}
                      >
                        <Lock className="h-3 w-3" />
                        <span>Internal Staff Note</span>
                      </button>
                    </div>

                    <textarea
                      rows={3}
                      required
                      value={composerBody}
                      onChange={(e) => setComposerBody(e.target.value)}
                      placeholder={
                        composerMode === 'internal'
                          ? 'Write an internal note visible only to Maple Staff...'
                          : `Write your public email response to ${selectedDetail.ticket.senderEmail}...`
                      }
                      className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {composerMode === 'reply' ? (
                        <select
                          value={composerNextStatus}
                          onChange={(e) =>
                            setComposerNextStatus(e.target.value as SupportTicketStatus)
                          }
                          className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                        >
                          <option value="in_progress">Mark In Progress</option>
                          <option value="resolved">Mark Resolved</option>
                          <option value="closed">Mark Closed</option>
                        </select>
                      ) : (
                        <span className="text-[11px] text-amber-700 dark:text-amber-300">
                          Customers never see internal staff notes.
                        </span>
                      )}

                      <button
                        type="submit"
                        disabled={busy || !composerBody.trim()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>
                          {composerMode === 'internal' ? 'Save Internal Note' : 'Send Email Reply'}
                        </span>
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. KNOWLEDGE BASE MANAGER */}
      {subTab === 'kb' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <form
            onSubmit={(e) => void handleSaveArticle(e)}
            className="space-y-3 rounded-xl border border-slate-900/10 bg-white/95 p-5 xl:col-span-5 dark:border-white/12 dark:bg-[#2E1001]/90"
          >
            <h2 className="font-display text-sm font-bold text-slate-950 dark:text-white">
              {editingArticleId ? 'Edit Knowledge Base Article' : 'Create Knowledge Base Article'}
            </h2>
            <input
              required
              value={kbTitle}
              onChange={(e) => setKbTitle(e.target.value)}
              placeholder="Article title"
              className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
            />
            <input
              required
              value={kbCategory}
              onChange={(e) => setKbCategory(e.target.value)}
              placeholder="Category (e.g. Account & Login)"
              className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
            />
            <input
              required
              value={kbSummary}
              onChange={(e) => setKbSummary(e.target.value)}
              placeholder="Short 1-sentence summary"
              className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
            />
            <textarea
              required
              rows={6}
              value={kbBody}
              onChange={(e) => setKbBody(e.target.value)}
              placeholder="Step-by-step help guide..."
              className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
            />
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-[#F4D9CA]">
              <input
                type="checkbox"
                checked={kbPublished}
                onChange={(e) => setKbPublished(e.target.checked)}
              />
              <span>Publish visibly in Customer Help Center</span>
            </label>
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-white dark:text-black"
              >
                {editingArticleId ? 'Save Changes' : 'Publish Article'}
              </button>
              {editingArticleId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingArticleId(null);
                    setKbTitle('');
                    setKbSummary('');
                    setKbBody('');
                  }}
                  className="rounded-lg border border-slate-900/12 px-3 py-2 text-xs font-semibold text-slate-700 dark:border-white/15 dark:text-[#F4D9CA]"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div className="space-y-3 rounded-xl border border-slate-900/10 bg-white/95 p-5 xl:col-span-7 dark:border-white/12 dark:bg-[#2E1001]/90">
            <h2 className="font-display text-sm font-bold text-slate-950 dark:text-white">
              Published &amp; Draft Articles ({kbArticles.length})
            </h2>
            <div className="divide-y divide-slate-900/10 dark:divide-white/10">
              {kbArticles.map((art) => (
                <div key={art.id} className="flex items-start justify-between gap-3 py-3">
                  <div>
                    <p className="text-xs font-bold text-slate-950 dark:text-white">
                      {art.title}{' '}
                      <span className="font-mono text-[11px] font-normal text-slate-500 dark:text-[#C99B83]">
                        · {art.isPublished ? 'Published' : 'Draft'}
                      </span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#C99B83]">
                      {art.category} · Helpful: {art.helpfulYes} yes / {art.helpfulNo} no
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingArticleId(art.id);
                        setKbTitle(art.title);
                        setKbCategory(art.category);
                        setKbSummary(art.summary);
                        setKbBody(art.body);
                        setKbPublished(art.isPublished);
                      }}
                      className="rounded-lg border border-slate-900/12 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:border-white/15 dark:text-[#F4D9CA]"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteArticle(art.id)}
                      aria-label={`Delete ${art.title}`}
                      className="rounded-lg border border-red-500/25 p-1.5 text-red-600 hover:bg-red-50 dark:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 3. SUPPORT ANALYTICS */}
      {subTab === 'analytics' && analytics && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#2E1001]/90">
              <p className="text-[11px] font-semibold uppercase text-slate-500 dark:text-[#C99B83]">
                Active Queue
              </p>
              <p className="mt-1 font-mono text-xl font-extrabold tabular-nums text-slate-950 dark:text-white">
                {analytics.openCount + analytics.inProgressCount}
              </p>
              <p className="text-[11px] font-mono text-slate-500 dark:text-[#C99B83]">
                {analytics.unassignedCount} unassigned · {analytics.slaBreachedCount} SLA overdue
              </p>
            </div>
            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#2E1001]/90">
              <p className="text-[11px] font-semibold uppercase text-slate-500 dark:text-[#C99B83]">
                Resolved / Closed
              </p>
              <p className="mt-1 font-mono text-xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300">
                {analytics.resolvedCount + analytics.closedCount}
              </p>
              <p className="text-[11px] font-mono text-slate-500 dark:text-[#C99B83]">
                of {analytics.totalTickets} total tickets
              </p>
            </div>
            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#2E1001]/90">
              <p className="text-[11px] font-semibold uppercase text-slate-500 dark:text-[#C99B83]">
                Avg Response / Resolution
              </p>
              <p className="mt-1 font-mono text-xl font-extrabold tabular-nums text-slate-950 dark:text-white">
                {analytics.avgFirstResponseHours !== null
                  ? `${analytics.avgFirstResponseHours}h`
                  : '—'}
              </p>
              <p className="text-[11px] font-mono text-slate-500 dark:text-[#C99B83]">
                Resolution:{' '}
                {analytics.avgResolutionHours !== null ? `${analytics.avgResolutionHours}h` : '—'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#2E1001]/90">
              <p className="text-[11px] font-semibold uppercase text-slate-500 dark:text-[#C99B83]">
                CSAT Score
              </p>
              <p className="mt-1 font-mono text-xl font-extrabold tabular-nums text-[#E25303] dark:text-[#FFB58A]">
                {analytics.csatAverage !== null ? `${analytics.csatAverage} / 5` : '—'}
              </p>
              <p className="text-[11px] font-mono text-slate-500 dark:text-[#C99B83]">
                {analytics.csatCount} response(s)
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#2E1001]/90">
              <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                Category Breakdown
              </h3>
              <ul className="mt-3 divide-y divide-slate-900/10 text-xs dark:divide-white/10">
                {analytics.byCategory.map((row) => (
                  <li key={row.category} className="flex items-center justify-between py-2">
                    <span className="text-slate-700 dark:text-[#F4D9CA]">{row.category}</span>
                    <span className="font-mono font-bold tabular-nums text-slate-950 dark:text-white">
                      {row.count}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#2E1001]/90">
              <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                Recent Automation Cron Runs
              </h3>
              {analytics.recentCronRuns.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500 dark:text-[#C99B83]">
                  No cron runs recorded yet.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-900/10 text-xs dark:divide-white/10">
                  {analytics.recentCronRuns.map((run) => (
                    <li key={run.id} className="flex items-center justify-between gap-2 py-2">
                      <div>
                        <p className="font-mono font-semibold text-slate-950 dark:text-white">
                          {run.status} ({run.triggerSource})
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-[#C99B83]">
                          {new Date(run.startedAtIso).toLocaleString()}
                        </p>
                      </div>
                      <span className="font-mono text-[11px] tabular-nums text-slate-700 dark:text-[#F4D9CA]">
                        {run.actionsApplied} actions
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 4. AUTOMATION RULES */}
      {subTab === 'rules' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#2E1001]/90">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                Support Automation Engine
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#C99B83]">
                Scheduled runs evaluate SLA breaches and idle resolved tickets via{' '}
                <code className="font-mono">POST /api/v1/support/cron/run</code>.
              </p>
            </div>
            {(isAdmin || myPerms?.canManageRules) && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRunCronManually()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-white dark:text-black"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Run Automation Cycle Now</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            {(isAdmin || myPerms?.canManageRules) && (
              <form
                onSubmit={(e) => void handleCreateRule(e)}
                className="space-y-3 rounded-xl border border-slate-900/10 bg-white/95 p-5 xl:col-span-5 dark:border-white/12 dark:bg-[#2E1001]/90"
              >
                <h3 className="flex items-center gap-1.5 font-display text-sm font-bold text-slate-950 dark:text-white">
                  <Plus className="h-4 w-4 text-[#E25303] dark:text-[#FFB58A]" />
                  <span>New Automation Rule</span>
                </h3>
                <input
                  required
                  value={newRuleName}
                  onChange={(e) => setNewRuleName(e.target.value)}
                  placeholder="Rule name"
                  className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                />
                <input
                  value={newRuleDesc}
                  onChange={(e) => setNewRuleDesc(e.target.value)}
                  placeholder="Description (optional)"
                  className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                />
                <select
                  value={newRuleTrigger}
                  onChange={(e) => setNewRuleTrigger(e.target.value as AutomationTriggerType)}
                  className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                >
                  <option value="ticket_created">Trigger: On Ticket Created</option>
                  <option value="hourly_sla">Trigger: Hourly SLA Breach Check</option>
                  <option value="resolved_idle">Trigger: Idle Resolved Check</option>
                </select>
                <input
                  value={newRuleCategory}
                  onChange={(e) => setNewRuleCategory(e.target.value)}
                  placeholder="Match category (optional)"
                  className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                />
                <input
                  value={newRuleKeywords}
                  onChange={(e) => setNewRuleKeywords(e.target.value)}
                  placeholder="Match keywords comma-separated (optional)"
                  className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                />
                <select
                  value={newRulePriority}
                  onChange={(e) =>
                    setNewRulePriority(e.target.value as SupportTicketPriority | '')
                  }
                  className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                >
                  <option value="">No priority change</option>
                  <option value="high">Escalate to High</option>
                  <option value="urgent">Escalate to Urgent</option>
                </select>
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-[#F4D9CA]">
                  <input
                    type="checkbox"
                    checked={newRuleAutoAssign}
                    onChange={(e) => setNewRuleAutoAssign(e.target.checked)}
                  />
                  <span>Auto-assign least-loaded active agent</span>
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-white dark:text-black"
                >
                  Save Rule
                </button>
              </form>
            )}

            <div
              className={`rounded-xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/12 dark:bg-[#2E1001]/90 ${
                isAdmin || myPerms?.canManageRules ? 'xl:col-span-7' : 'xl:col-span-12'
              }`}
            >
              <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                Configured Rules ({rules.length})
              </h3>
              <div className="mt-3 divide-y divide-slate-900/10 dark:divide-white/10">
                {rules.map((r) => (
                  <div key={r.id} className="flex items-start justify-between gap-3 py-3 text-xs">
                    <div>
                      <p className="font-bold text-slate-950 dark:text-white">
                        {r.name}{' '}
                        <span className="font-mono text-[11px] font-normal text-[#E25303] dark:text-[#FFB58A]">
                          ({r.triggerType})
                        </span>
                      </p>
                      {r.description && (
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#C99B83]">
                          {r.description}
                        </p>
                      )}
                      <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-[#C99B83]">
                        Runs: {r.executionCount} ·{' '}
                        {r.lastRunAtIso ? `Last: ${new Date(r.lastRunAtIso).toLocaleString()}` : 'Never triggered'}
                      </p>
                    </div>
                    {(isAdmin || myPerms?.canManageRules) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleToggleRule(r)}
                        className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                          r.enabled
                            ? 'bg-emerald-600 text-white'
                            : 'border border-slate-900/12 bg-slate-100 text-slate-700 dark:border-white/15 dark:bg-[#160701] dark:text-[#F4D9CA]'
                        }`}
                      >
                        {r.enabled ? 'Enabled' : 'Disabled'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 5. AGENTS & PERMISSIONS */}
      {subTab === 'agents' && (
        <div className="space-y-4">
          {isAdmin && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!promoteIdent.trim()) return;
                void handleUpdateAgent(promoteIdent, {role: promoteRole}).then(() =>
                  setPromoteIdent(''),
                );
              }}
              className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#2E1001]/90"
            >
              <UserCheck className="h-4 w-4 text-[#E25303] dark:text-[#FFB58A]" />
              <input
                required
                value={promoteIdent}
                onChange={(e) => setPromoteIdent(e.target.value)}
                placeholder="Player @handle or email to grant staff access"
                className="min-w-[220px] flex-1 rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-1.5 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
              />
              <select
                value={promoteRole}
                onChange={(e) => setPromoteRole(e.target.value as MapleUserRole)}
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
              >
                <option value="moderator">Moderator</option>
                <option value="staff">Support Staff</option>
                <option value="admin">Admin</option>
              </select>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#E25303] px-3.5 py-1.5 text-xs font-semibold text-white dark:bg-white dark:text-black"
              >
                Assign Support Role
              </button>
            </form>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-900/10 bg-white/95 dark:border-white/12 dark:bg-[#2E1001]/90">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-900/10 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:text-[#C99B83]">
                <tr>
                  <th className="px-4 py-2.5">Agent</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">Queue Load</th>
                  <th className="px-4 py-2.5">Capabilities</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/10 dark:divide-white/10">
                {agents.map((ag) => (
                  <tr key={ag.userId}>
                    <td className="px-4 py-3">
                      <p className="font-bold text-slate-950 dark:text-white">@{ag.handle}</p>
                      <p className="text-[11px] text-slate-500 dark:text-[#C99B83]">
                        {ag.email ?? 'OAuth Account'}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono uppercase text-slate-700 dark:text-[#F4D9CA]">
                      {ag.role}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-slate-700 dark:text-[#F4D9CA]">
                      {ag.openAssignedCount} active · {ag.resolvedCount} solved
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2">
                        {(
                          [
                            ['canReply', 'Reply'],
                            ['canAssign', 'Assign'],
                            ['canManageKb', 'KB'],
                            ['canViewAnalytics', 'Analytics'],
                            ['canManageRules', 'Rules'],
                            ['canManageSettings', 'Settings'],
                            ['isAvailableForAssignment', 'Auto-Assign'],
                          ] as const
                        ).map(([key, label]) => (
                          <label
                            key={key}
                            className="inline-flex items-center gap-1 text-[11px] text-slate-700 dark:text-[#F4D9CA]"
                          >
                            <input
                              type="checkbox"
                              disabled={
                                busy || !isAdmin || (ag.role === 'admin' && key !== 'isAvailableForAssignment')
                              }
                              checked={ag.permissions[key]}
                              onChange={(e) =>
                                void handleUpdateAgent(ag.userId, {
                                  permissions: {[key]: e.target.checked},
                                })
                              }
                            />
                            <span>{label}</span>
                          </label>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 6. SETTINGS & AUDIT LOGS */}
      {subTab === 'settings' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {settings && (
            <form
              onSubmit={(e) => void handleSaveSettings(e)}
              className="space-y-4 rounded-xl border border-slate-900/10 bg-white/95 p-5 xl:col-span-5 dark:border-white/12 dark:bg-[#2E1001]/90"
            >
              <h2 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                Support Desk Configuration
              </h2>

              <label className="block text-xs font-semibold text-slate-700 dark:text-[#F4D9CA]">
                Default SLA Target (Hours)
                <input
                  type="number"
                  min={1}
                  max={720}
                  disabled={!isAdmin && !myPerms?.canManageSettings}
                  value={settings.defaultSlaHours}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      defaultSlaHours: Number.parseInt(e.target.value, 10) || 24,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                />
              </label>

              <label className="block text-xs font-semibold text-slate-700 dark:text-[#F4D9CA]">
                Auto-Close Idle Resolved Tickets (Days)
                <input
                  type="number"
                  min={1}
                  max={90}
                  disabled={!isAdmin && !myPerms?.canManageSettings}
                  value={settings.autoCloseResolvedDays}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      autoCloseResolvedDays: Number.parseInt(e.target.value, 10) || 7,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
                />
              </label>

              <div className="space-y-2 text-xs text-slate-700 dark:text-[#F4D9CA]">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    disabled={!isAdmin && !myPerms?.canManageSettings}
                    checked={settings.autoAssignEnabled}
                    onChange={(e) =>
                      setSettings({...settings, autoAssignEnabled: e.target.checked})
                    }
                  />
                  <span>Auto-assign new tickets to least-loaded available agent</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    disabled={!isAdmin && !myPerms?.canManageSettings}
                    checked={settings.csatEnabled}
                    onChange={(e) => setSettings({...settings, csatEnabled: e.target.checked})}
                  />
                  <span>Enable post-resolution customer CSAT surveys</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    disabled={!isAdmin && !myPerms?.canManageSettings}
                    checked={settings.emailNotificationsEnabled}
                    onChange={(e) =>
                      setSettings({...settings, emailNotificationsEnabled: e.target.checked})
                    }
                  />
                  <span>Send SMTP email notifications for replies &amp; status updates</span>
                </label>
              </div>

              {(isAdmin || myPerms?.canManageSettings) && (
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-white dark:text-black"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Save Configuration</span>
                </button>
              )}
            </form>
          )}

          <div className="rounded-xl border border-slate-900/10 bg-white/95 p-5 xl:col-span-7 dark:border-white/12 dark:bg-[#2E1001]/90">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold text-slate-950 dark:text-white">
              <ClipboardList className="h-4 w-4 text-[#E25303] dark:text-[#FFB58A]" />
              <span>Support Audit Logs ({auditLogs.length})</span>
            </h2>
            <div className="mt-3 max-h-[380px] overflow-y-auto divide-y divide-slate-900/10 text-xs dark:divide-white/10">
              {auditLogs.length === 0 ? (
                <p className="py-6 text-slate-500 dark:text-[#C99B83]">
                  No support audit events recorded yet.
                </p>
              ) : (
                auditLogs.map((log) => (
                  <div key={log.id} className="py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#E25303] dark:text-[#FFB58A]">
                        {log.action} · @{log.actorHandle}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-[#C99B83]">
                        {new Date(log.createdAtIso).toLocaleString()}
                      </span>
                    </div>
                    <p className="mt-0.5 text-slate-800 dark:text-[#F4D9CA]">{log.summary}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
