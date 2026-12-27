import {
  Activity,
  AlertCircle,
  ArrowRight,
  Bell,
  CheckCircle2,
  CheckSquare,
  Download,
  FileSignature,
  FolderOpen,
  LayoutDashboard,
  LifeBuoy,
  MessageSquare,
  Send,
  Upload,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {
  mpBtnPrimary,
  mpBtnSecondary,
  mpInputClass,
  mpSelectClass,
  mpSurface,
  PageHeader,
  PartnerWorkspaceShell,
  StatusLabel,
  type PartnershipsNavItem,
} from '../../components/partnerships/PartnershipsShell';
import {
  fileToBase64,
  formatBytes,
  formatShortDate,
  partnershipTokenRequest,
} from '../../lib/partnershipsApi';

type WorkspaceTab =
  | 'overview'
  | 'agreement'
  | 'deliverables'
  | 'documents'
  | 'updates'
  | 'messages'
  | 'activity'
  | 'support';

interface WorkspaceData {
  organization: {
    id: string;
    name: string;
    orgTypeSlug: string;
    orgSize: string;
    partnershipLevel: string;
    assignedRepHandle: string | null;
  };
  activePartnership: {
    id: string;
    partnershipLevelLabel: string;
    status: string;
    startDate: string;
    renewalDate: string | null;
    responsibleRepHandle: string | null;
    summary: string;
  } | null;
  agreements: Array<{
    id: string;
    referenceCode: string;
    proposalVersion: number;
    title: string;
    termsBody: string;
    status: string;
    effectiveDate: string | null;
    renewalDate: string | null;
    terminationNoticeDays: number;
    completedAtIso: string | null;
  }>;
  deliverables: Array<{
    id: string;
    ownerSide: string;
    title: string;
    description: string;
    status: string;
    dueDate: string | null;
    completionNote: string | null;
  }>;
  documents: Array<{
    id: string;
    title: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    visibility: string;
    uploadedBySide: string;
    uploadedByName: string;
    createdAtIso: string;
  }>;
  updates: Array<{
    id: string;
    title: string;
    body: string;
    category: string;
    authorName: string;
    createdAtIso: string;
  }>;
  messages: Array<{
    id: string;
    senderSide: string;
    senderName: string;
    body: string;
    createdAtIso: string;
  }>;
  supportRequests: Array<{
    id: string;
    subject: string;
    category: string;
    body: string;
    status: string;
    createdByName: string;
    resolutionNote: string | null;
    createdAtIso: string;
  }>;
  activity: Array<{
    id: string;
    actorSide: string;
    actorName: string;
    action: string;
    summary: string;
    createdAtIso: string;
  }>;
}

interface PartnerWorkspacePageProps {
  token?: string;
  isDark: boolean;
  onToggleTheme: () => void;
}

export function PartnerWorkspacePage({
  token = '',
  isDark,
  onToggleTheme,
}: PartnerWorkspacePageProps) {
  const [tab, setTab] = useState<WorkspaceTab>('overview');
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ok: boolean; text: string} | null>(null);

  const [msgDraft, setMsgDraft] = useState('');
  const [supSubject, setSupSubject] = useState('');
  const [supCategory, setSupCategory] = useState('general');
  const [supBody, setSupBody] = useState('');
  const [busy, setBusy] = useState(false);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await partnershipTokenRequest<WorkspaceData>('/workspace', token, {method: 'GET'});
    if (!res.ok || !res.data) {
      setError(res.error || 'Active Partner Workspace is unavailable for this account.');
      setData(null);
    } else {
      setData(res.data);
    }
    setLoading(false);
  }, [token]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const openPartnerDeliverables = useMemo(
    () =>
      (data?.deliverables ?? []).filter(
        (d) => d.ownerSide !== 'maple' && d.status !== 'completed',
      ),
    [data],
  );
  const openSupportCount = useMemo(
    () => (data?.supportRequests ?? []).filter((s) => s.status !== 'resolved' && s.status !== 'closed').length,
    [data],
  );

  const navItems: PartnershipsNavItem[] = [
    {id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" />},
    {id: 'agreement', label: 'Agreement', icon: <FileSignature className="h-4 w-4" />},
    {
      id: 'deliverables',
      label: 'Deliverables',
      icon: <CheckSquare className="h-4 w-4" />,
      count: (data?.deliverables ?? []).filter((d) => d.status !== 'completed').length,
    },
    {id: 'documents', label: 'Documents', icon: <FolderOpen className="h-4 w-4" />},
    {id: 'updates', label: 'Updates', icon: <Bell className="h-4 w-4" />},
    {id: 'messages', label: 'Messages', icon: <MessageSquare className="h-4 w-4" />},
    {id: 'activity', label: 'Activity', icon: <Activity className="h-4 w-4" />},
    {
      id: 'support',
      label: 'Support',
      icon: <LifeBuoy className="h-4 w-4" />,
      count: openSupportCount,
    },
  ];

  const handleUpdateDeliverable = async (id: string, status: string) => {
    setBusy(true);
    const res = await partnershipTokenRequest(`/workspace/deliverables/${id}/status`, token, {
      method: 'POST',
      body: {status},
    });
    if (res.ok) {
      setNotice({ok: true, text: 'Deliverable status updated.'});
      await loadWorkspace();
    } else {
      setNotice({ok: false, text: res.error || 'Unable to update deliverable.'});
    }
    setBusy(false);
  };

  const handleSendMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!msgDraft.trim()) return;
    setBusy(true);
    const res = await partnershipTokenRequest('/workspace/messages', token, {
      method: 'POST',
      body: {body: msgDraft},
    });
    if (res.ok) {
      setMsgDraft('');
      await loadWorkspace();
    } else {
      setNotice({ok: false, text: res.error || 'Unable to send message.'});
    }
    setBusy(false);
  };

  const handleCreateSupport = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await partnershipTokenRequest('/workspace/support', token, {
      method: 'POST',
      body: {subject: supSubject, category: supCategory, body: supBody},
    });
    if (res.ok) {
      setSupSubject('');
      setSupBody('');
      setNotice({ok: true, text: 'Support request submitted.'});
      await loadWorkspace();
    } else {
      setNotice({ok: false, text: res.error || 'Unable to submit support request.'});
    }
    setBusy(false);
  };

  const handleUploadDoc = async (file: File | null) => {
    if (!file) return;
    setBusy(true);
    try {
      const contentBase64 = await fileToBase64(file);
      const res = await partnershipTokenRequest('/workspace/documents', token, {
        method: 'POST',
        body: {
          title: file.name,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          contentBase64,
        },
      });
      if (res.ok) {
        setNotice({ok: true, text: 'Document uploaded.'});
        await loadWorkspace();
      } else {
        setNotice({ok: false, text: res.error || 'Upload failed.'});
      }
    } finally {
      setBusy(false);
    }
  };

  const downloadAgreement = (agr: WorkspaceData['agreements'][number]) => {
    const content = [
      agr.title,
      `Reference: ${agr.referenceCode}`,
      `Proposal Version: v${agr.proposalVersion}`,
      `Effective: ${agr.effectiveDate ?? '—'}`,
      `Notice Period: ${agr.terminationNoticeDays} days`,
      '',
      agr.termsBody,
    ].join('\n');
    const blob = new Blob([content], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${agr.referenceCode}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <PartnerWorkspaceShell
        navItems={navItems}
        activeNavId={tab}
        onSelectNav={(id) => setTab(id as WorkspaceTab)}
        isDark={isDark}
        onToggleTheme={onToggleTheme}
      >
        <div className="space-y-4">
          <div className="h-8 w-56 animate-pulse rounded bg-slate-200/80 dark:bg-white/[0.06]" />
          <div className="h-44 animate-pulse rounded-[14px] bg-slate-200/60 dark:bg-white/[0.04]" />
        </div>
      </PartnerWorkspaceShell>
    );
  }

  if (error || !data || !data.activePartnership) {
    return (
      <PartnerWorkspaceShell
        navItems={navItems}
        activeNavId={tab}
        onSelectNav={(id) => setTab(id as WorkspaceTab)}
        isDark={isDark}
        onToggleTheme={onToggleTheme}
      >
        <div className={`${mpSurface} px-6 py-16 text-center`}>
          <AlertCircle
            className="mx-auto h-8 w-8 text-[#E25303] dark:text-[#E47735]"
            aria-hidden="true"
          />
          <h1 className="mt-4 font-display text-xl font-bold text-slate-950 dark:text-[#F5F3F1]">
            Workspace Unavailable
          </h1>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600 dark:text-[#A5A09B]">
            {error || 'No active partnership workspace is associated with this session.'}
          </p>
        </div>
      </PartnerWorkspaceShell>
    );
  }

  const currentAgreement = data.agreements[0] ?? null;
  const completedDeliverables = data.deliverables.filter((d) => d.status === 'completed').length;

  const deliverableGroups = [
    {
      key: 'partner',
      title: 'Partner Responsibilities',
      items: data.deliverables.filter((d) => d.ownerSide === 'partner'),
    },
    {
      key: 'shared',
      title: 'Shared Milestones',
      items: data.deliverables.filter((d) => d.ownerSide === 'shared'),
    },
    {
      key: 'maple',
      title: 'Maple Commitments',
      items: data.deliverables.filter((d) => d.ownerSide === 'maple'),
    },
  ].filter((g) => g.items.length > 0);

  return (
    <PartnerWorkspaceShell
      organizationName={data.organization.name}
      trackLabel={data.activePartnership.partnershipLevelLabel}
      status={data.activePartnership.status}
      repHandle={data.activePartnership.responsibleRepHandle ?? data.organization.assignedRepHandle}
      startDate={data.activePartnership.startDate}
      renewalDate={data.activePartnership.renewalDate}
      navItems={navItems}
      activeNavId={tab}
      onSelectNav={(id) => {
        setNotice(null);
        setTab(id as WorkspaceTab);
      }}
      isDark={isDark}
      onToggleTheme={onToggleTheme}
    >
      {notice && (
        <div
          role={notice.ok ? 'status' : 'alert'}
          className={`mb-6 flex items-center gap-2 rounded-[12px] border px-4 py-3 text-sm ${
            notice.ok
              ? 'border-emerald-600/20 bg-emerald-500/[0.06] text-emerald-900 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-200'
              : 'border-red-600/20 bg-red-500/[0.06] text-red-800 dark:border-red-400/20 dark:bg-red-500/10 dark:text-red-200'
          }`}
        >
          {notice.ok ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* ==================== OVERVIEW ==================== */}
      {tab === 'overview' && (
        <div className="space-y-8">
          <PageHeader
            eyebrow={data.activePartnership.partnershipLevelLabel}
            title={data.organization.name}
            description={
              data.activePartnership.summary ||
              'Active collaboration workspace for deliverables, documents, agreement records, and direct communication with Maple.'
            }
            actions={
              <button
                type="button"
                onClick={() => setTab('messages')}
                className={mpBtnSecondary}
              >
                <MessageSquare className="h-4 w-4" aria-hidden="true" />
                <span>Message Maple</span>
              </button>
            }
          />

          {/* Horizontal Relationship Summary Strip (single container, hairline dividers) */}
          <div className={`${mpSurface} grid divide-y divide-slate-900/[0.07] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x dark:divide-white/[0.07]`}>
            <div className="px-6 py-5">
              <div className="text-xs font-medium text-slate-500 dark:text-[#8E8883]">
                Deliverable Progress
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-slate-950 tabular-nums dark:text-[#F5F3F1]">
                {completedDeliverables} / {data.deliverables.length}
              </div>
            </div>
            <div className="px-6 py-5">
              <div className="text-xs font-medium text-slate-500 dark:text-[#8E8883]">
                Action Required
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-slate-950 tabular-nums dark:text-[#F5F3F1]">
                {openPartnerDeliverables.length}
              </div>
            </div>
            <div className="px-6 py-5">
              <div className="text-xs font-medium text-slate-500 dark:text-[#8E8883]">
                Shared Documents
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-slate-950 tabular-nums dark:text-[#F5F3F1]">
                {data.documents.length}
              </div>
            </div>
            <div className="px-6 py-5">
              <div className="text-xs font-medium text-slate-500 dark:text-[#8E8883]">
                Renewal Review
              </div>
              <div className="mt-2 font-mono text-sm font-semibold text-slate-950 tabular-nums dark:text-[#F5F3F1]">
                {data.activePartnership.renewalDate ?? 'Scheduled manually'}
              </div>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start">
            {/* Next Required Actions */}
            <section className={`${mpSurface} p-6`}>
              <div className="flex items-center justify-between border-b border-slate-900/[0.08] pb-3.5 dark:border-white/[0.08]">
                <h2 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                  Next Required Actions
                </h2>
                <button
                  type="button"
                  onClick={() => setTab('deliverables')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#C74602] hover:underline dark:text-[#F09A5A]"
                >
                  <span>All deliverables</span>
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>

              {openPartnerDeliverables.length === 0 ? (
                <div className="flex items-center gap-2.5 py-8 text-sm text-slate-500 dark:text-[#8E8883]">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span>You have no pending partner deliverables right now.</span>
                </div>
              ) : (
                <ul className="divide-y divide-slate-900/[0.07] dark:divide-white/[0.07]">
                  {openPartnerDeliverables.slice(0, 4).map((d) => (
                    <li
                      key={d.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-4"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-950 dark:text-[#F5F3F1]">
                          {d.title}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-[#8E8883]">
                          <span className="capitalize">{d.ownerSide} owner</span>
                          {d.dueDate && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">Due {d.dueDate}</span>
                            </>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleUpdateDeliverable(
                            d.id,
                            d.status === 'pending' ? 'in_progress' : 'submitted',
                          )
                        }
                        className="inline-flex h-8 shrink-0 items-center rounded-[9px] border border-slate-900/[0.12] px-3 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-white/[0.12] dark:text-[#F5F3F1] dark:hover:bg-white/[0.06]"
                      >
                        {d.status === 'pending' ? 'Start' : 'Mark Submitted'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Latest Updates */}
            <section className={`${mpSurface} p-6`}>
              <div className="flex items-center justify-between border-b border-slate-900/[0.08] pb-3.5 dark:border-white/[0.08]">
                <h2 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                  Latest Updates
                </h2>
                <button
                  type="button"
                  onClick={() => setTab('updates')}
                  className="text-xs font-semibold text-[#C74602] hover:underline dark:text-[#F09A5A]"
                >
                  View all
                </button>
              </div>
              {data.updates.length === 0 ? (
                <p className="py-8 text-sm text-slate-500 dark:text-[#8E8883]">
                  No partnership updates posted yet.
                </p>
              ) : (
                <ul className="divide-y divide-slate-900/[0.07] dark:divide-white/[0.07]">
                  {data.updates.slice(0, 3).map((u) => (
                    <li key={u.id} className="py-4 last:pb-0">
                      <div className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#C74602] dark:text-[#F09A5A]">
                        {u.category}
                      </div>
                      <div className="mt-1 text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                        {u.title}
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                        {u.body}
                      </p>
                      <div className="mt-1.5 font-mono text-[11px] text-slate-400 tabular-nums dark:text-[#6E6864]">
                        {u.authorName} · {formatShortDate(u.createdAtIso)}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}

      {/* ==================== AGREEMENT ==================== */}
      {tab === 'agreement' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Executed Record"
            title="Agreement & History"
            description="Reference copy and key renewal dates for your active Maple partnership."
            actions={
              currentAgreement && (
                <button
                  type="button"
                  onClick={() => downloadAgreement(currentAgreement)}
                  className={mpBtnSecondary}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Download Copy</span>
                </button>
              )
            }
          />

          {currentAgreement ? (
            <article className={`${mpSurface} overflow-hidden`}>
              <dl className="grid gap-4 border-b border-slate-900/[0.08] bg-[#FAF8F5] px-6 py-5 sm:grid-cols-4 dark:border-white/[0.08] dark:bg-[#101013]">
                <div>
                  <dt className="text-[11px] text-slate-500 dark:text-[#78726E]">Reference</dt>
                  <dd className="mt-1 font-mono text-xs font-semibold tabular-nums">
                    {currentAgreement.referenceCode}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500 dark:text-[#78726E]">Version</dt>
                  <dd className="mt-1 font-mono text-xs font-semibold tabular-nums">
                    Proposal v{currentAgreement.proposalVersion}.0
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500 dark:text-[#78726E]">Notice Period</dt>
                  <dd className="mt-1 font-mono text-xs font-semibold tabular-nums">
                    {currentAgreement.terminationNoticeDays} days
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500 dark:text-[#78726E]">Status</dt>
                  <dd className="mt-1">
                    <StatusLabel status={currentAgreement.status} />
                  </dd>
                </div>
              </dl>
              <div className="p-6 sm:p-8">
                <h2 className="font-display text-xl font-bold text-slate-950 dark:text-[#F5F3F1]">
                  {currentAgreement.title}
                </h2>
                <div className="mt-5 max-h-[460px] overflow-y-auto whitespace-pre-line rounded-[12px] border border-slate-900/[0.07] bg-[#FCFBF9] p-6 text-sm leading-[1.75] text-slate-700 dark:border-white/[0.07] dark:bg-[#0F0F12] dark:text-[#D5CFC9]">
                  {currentAgreement.termsBody}
                </div>
              </div>
            </article>
          ) : (
            <div className={`${mpSurface} px-6 py-12 text-center text-sm text-slate-500`}>
              No agreements found.
            </div>
          )}
        </div>
      )}

      {/* ==================== DELIVERABLES ==================== */}
      {tab === 'deliverables' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Execution"
            title="Deliverables"
            description="Track partner responsibilities, shared milestones, and Maple commitments."
          />

          {deliverableGroups.length === 0 ? (
            <div className={`${mpSurface} px-6 py-12 text-center text-sm text-slate-500`}>
              No deliverables have been assigned yet.
            </div>
          ) : (
            <div className="space-y-6">
              {deliverableGroups.map((group) => (
                <section key={group.key} className={`${mpSurface} overflow-hidden`}>
                  <div className="flex items-center justify-between border-b border-slate-900/[0.08] bg-[#FAF8F5] px-5 py-3 dark:border-white/[0.08] dark:bg-[#101013]">
                    <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                      {group.title}
                    </h2>
                    <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-[#78726E]">
                      {group.items.length}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[600px] text-left text-sm">
                      <tbody className="divide-y divide-slate-900/[0.07] dark:divide-white/[0.07]">
                        {group.items.map((d) => (
                          <tr
                            key={d.id}
                            className="transition-colors hover:bg-slate-900/[0.015] dark:hover:bg-white/[0.02]"
                          >
                            <td className="px-5 py-4">
                              <div className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                                {d.title}
                              </div>
                              {d.description && (
                                <div className="mt-0.5 text-xs text-slate-500 dark:text-[#8E8883]">
                                  {d.description}
                                </div>
                              )}
                            </td>
                            <td className="w-32 px-4 py-4 font-mono text-xs text-slate-500 tabular-nums dark:text-[#8E8883]">
                              {d.dueDate ?? '—'}
                            </td>
                            <td className="w-36 px-4 py-4">
                              <StatusLabel status={d.status} />
                            </td>
                            <td className="w-40 px-5 py-4 text-right">
                              {d.ownerSide !== 'maple' && d.status !== 'completed' ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleUpdateDeliverable(
                                      d.id,
                                      d.status === 'pending' ? 'in_progress' : 'submitted',
                                    )
                                  }
                                  className="inline-flex h-8 items-center rounded-[9px] border border-slate-900/[0.12] px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-white/[0.12] dark:text-[#F5F3F1] dark:hover:bg-white/[0.06]"
                                >
                                  {d.status === 'pending' ? 'Start' : 'Mark Submitted'}
                                </button>
                              ) : (
                                <span className="text-xs text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== DOCUMENTS ==================== */}
      {tab === 'documents' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Vault"
            title="Shared Documents"
            description="Reference briefs, brand assets, and partner deliverables."
            actions={
              <label className={`${mpBtnPrimary} cursor-pointer`}>
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>Upload File</span>
                <input
                  type="file"
                  className="sr-only"
                  onChange={(e) => void handleUploadDoc(e.target.files?.[0] ?? null)}
                />
              </label>
            }
          />

          {data.documents.length === 0 ? (
            <div className={`${mpSurface} px-6 py-12 text-center text-sm text-slate-500`}>
              No shared documents uploaded yet.
            </div>
          ) : (
            <div className={`${mpSurface} overflow-x-auto`}>
              <table className="w-full min-w-[600px] text-left text-sm">
                <thead className="border-b border-slate-900/[0.08] text-xs text-slate-500 dark:border-white/[0.08] dark:text-[#8E8883]">
                  <tr>
                    <th className="px-5 py-3 font-medium">Document</th>
                    <th className="px-4 py-3 font-medium">Uploaded By</th>
                    <th className="px-4 py-3 font-medium">Size</th>
                    <th className="px-4 py-3 font-medium">Date</th>
                    <th className="px-5 py-3 text-right font-medium">File</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900/[0.07] dark:divide-white/[0.07]">
                  {data.documents.map((doc) => (
                    <tr
                      key={doc.id}
                      className="hover:bg-slate-900/[0.015] dark:hover:bg-white/[0.02]"
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-medium text-slate-950 dark:text-[#F5F3F1]">
                          {doc.title}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">{doc.fileName}</div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                        {doc.uploadedByName}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-slate-600 tabular-nums dark:text-[#A5A09B]">
                        {formatBytes(doc.sizeBytes)}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-slate-500 tabular-nums dark:text-[#8E8883]">
                        {formatShortDate(doc.createdAtIso)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <a
                          href={`/api/v1/partnerships/documents/${doc.id}/download`}
                          className="inline-flex h-8 items-center gap-1.5 rounded-[9px] border border-slate-900/[0.12] px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-white/[0.12] dark:text-[#F5F3F1] dark:hover:bg-white/[0.06]"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Download</span>
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ==================== UPDATES ==================== */}
      {tab === 'updates' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Feed"
            title="Updates & Announcements"
            description="Official notes posted directly by your Maple partnership team."
          />
          {data.updates.length === 0 ? (
            <div className={`${mpSurface} px-6 py-12 text-center text-sm text-slate-500`}>
              No updates posted yet.
            </div>
          ) : (
            <div className={`${mpSurface} divide-y divide-slate-900/[0.07] dark:divide-white/[0.07]`}>
              {data.updates.map((u) => (
                <article key={u.id} className="p-6 sm:p-7">
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-500 tabular-nums dark:text-[#8E8883]">
                    <span className="uppercase tracking-[0.08em] text-[#C74602] dark:text-[#F09A5A]">
                      {u.category}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{u.authorName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatShortDate(u.createdAtIso)}</span>
                  </div>
                  <h2 className="mt-2 font-display text-lg font-bold text-slate-950 dark:text-[#F5F3F1]">
                    {u.title}
                  </h2>
                  <p className="mt-2 max-w-[70ch] whitespace-pre-line text-sm leading-[1.72] text-slate-700 dark:text-[#D5CFC9]">
                    {u.body}
                  </p>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== MESSAGES ==================== */}
      {tab === 'messages' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Direct Channel"
            title="Messages"
            description="Private thread with your assigned Maple Partnerships representative."
          />
          <div className={`${mpSurface} flex flex-col overflow-hidden`}>
            <div className="min-h-[340px] max-h-[500px] flex-1 space-y-4 overflow-y-auto p-6">
              {data.messages.length === 0 ? (
                <p className="py-12 text-center text-sm text-slate-500 dark:text-[#8E8883]">
                  No messages yet. Start a conversation with your Maple representative below.
                </p>
              ) : (
                data.messages.map((m) => {
                  const isMaple = m.senderSide === 'maple';
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${isMaple ? 'items-start' : 'items-end'}`}
                    >
                      <div className="mb-1 flex items-center gap-2 text-[11px] text-slate-500 dark:text-[#78726E]">
                        <span className="font-semibold text-slate-800 dark:text-[#D5CFC9]">
                          {m.senderName}
                        </span>
                        <span className="font-mono uppercase">
                          {isMaple ? 'Maple' : 'Partner'}
                        </span>
                        <span className="font-mono tabular-nums">
                          {formatShortDate(m.createdAtIso)}
                        </span>
                      </div>
                      <div
                        className={`max-w-[82%] rounded-[12px] border px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${
                          isMaple
                            ? 'border-slate-900/[0.08] bg-[#FAF8F5] text-slate-800 dark:border-white/[0.08] dark:bg-[#19191D] dark:text-[#E5E0DB]'
                            : 'border-[#E25303]/20 bg-[#E25303]/[0.07] text-slate-900 dark:border-[#E47735]/25 dark:bg-[#C65A24]/[0.16] dark:text-[#F5F3F1]'
                        }`}
                      >
                        {m.body}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            <form
              onSubmit={handleSendMessage}
              className="flex gap-2.5 border-t border-slate-900/[0.08] bg-[#FAF8F5] p-4 dark:border-white/[0.08] dark:bg-[#101013]"
            >
              <input
                type="text"
                placeholder="Write a message to Maple…"
                value={msgDraft}
                onChange={(e) => setMsgDraft(e.target.value)}
                className={mpInputClass}
              />
              <button
                type="submit"
                disabled={busy || !msgDraft.trim()}
                className={mpBtnPrimary}
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>Send</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ==================== ACTIVITY ==================== */}
      {tab === 'activity' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Ledger"
            title="Activity History"
            description="Chronological record of actions across this partnership workspace."
          />
          <div className={`${mpSurface} divide-y divide-slate-900/[0.07] dark:divide-white/[0.07]`}>
            {data.activity.map((a) => (
              <div
                key={a.id}
                className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-3.5 text-sm"
              >
                <div className="min-w-0">
                  <span className="text-slate-800 dark:text-[#E5E0DB]">{a.summary}</span>
                  <span className="ml-2 text-xs text-slate-500 dark:text-[#78726E]">
                    {a.actorName} ({a.actorSide})
                  </span>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums dark:text-[#6E6864]">
                  {formatShortDate(a.createdAtIso)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== SUPPORT ==================== */}
      {tab === 'support' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Coordination"
            title="Partnership Support"
            description="Private requests routed directly to Maple’s partnerships team."
          />
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start">
            <form onSubmit={handleCreateSupport} className={`${mpSurface} space-y-4 p-6`}>
              <h2 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                New Request
              </h2>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                  Subject
                </label>
                <input
                  type="text"
                  required
                  placeholder="Brief summary of the request"
                  value={supSubject}
                  onChange={(e) => setSupSubject(e.target.value)}
                  className={mpInputClass}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                  Category
                </label>
                <select
                  value={supCategory}
                  onChange={(e) => setSupCategory(e.target.value)}
                  className={mpSelectClass}
                >
                  <option value="general">General Coordination</option>
                  <option value="technical">Technical Integration</option>
                  <option value="deliverable">Deliverables & Scheduling</option>
                  <option value="agreement">Agreement Question</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                  Details
                </label>
                <textarea
                  rows={5}
                  required
                  placeholder="Describe what you need assistance with…"
                  value={supBody}
                  onChange={(e) => setSupBody(e.target.value)}
                  className={mpInputClass}
                />
              </div>
              <button type="submit" disabled={busy} className={mpBtnPrimary}>
                <span>Submit Request</span>
              </button>
            </form>

            <section className={`${mpSurface} p-6`}>
              <div className="flex items-center justify-between border-b border-slate-900/[0.08] pb-3.5 dark:border-white/[0.08]">
                <h2 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                  Submitted Requests
                </h2>
                <span className="font-mono text-xs text-slate-400 tabular-nums dark:text-[#78726E]">
                  {data.supportRequests.length}
                </span>
              </div>
              {data.supportRequests.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500 dark:text-[#8E8883]">
                  No support requests submitted yet.
                </p>
              ) : (
                <ul className="divide-y divide-slate-900/[0.07] dark:divide-white/[0.07]">
                  {data.supportRequests.map((s) => (
                    <li key={s.id} className="py-4 last:pb-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                          {s.subject}
                        </div>
                        <StatusLabel status={s.status} />
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums dark:text-[#6E6864]">
                        {s.category} · {formatShortDate(s.createdAtIso)}
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                        {s.body}
                      </p>
                      {s.resolutionNote && (
                        <div className="mt-2.5 rounded-[9px] border border-emerald-600/15 bg-emerald-500/[0.04] px-3 py-2 text-xs text-emerald-900 dark:border-emerald-400/15 dark:bg-emerald-500/[0.08] dark:text-emerald-200">
                          {s.resolutionNote}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
    </PartnerWorkspaceShell>
  );
}
