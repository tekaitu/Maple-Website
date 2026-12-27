import {
  Activity,
  Bell,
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
import {useCallback, useEffect, useState, type FormEvent} from 'react';
import {PartnershipsShell, type PartnershipsNavItem} from '../../components/partnerships/PartnershipsShell';
import {
  fileToBase64,
  formatBytes,
  formatShortDate,
  partnershipTokenRequest,
  statusColorClass,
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

export function PartnerWorkspacePage({token = '', isDark, onToggleTheme}: PartnerWorkspacePageProps) {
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

  const navItems: PartnershipsNavItem[] = [
    {id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" />, group: 'Workspace'},
    {id: 'agreement', label: 'Agreement', icon: <FileSignature className="h-4 w-4" />, group: 'Workspace'},
    {id: 'deliverables', label: 'Deliverables', icon: <CheckSquare className="h-4 w-4" />, group: 'Workspace'},
    {id: 'documents', label: 'Documents', icon: <FolderOpen className="h-4 w-4" />, group: 'Workspace'},
    {id: 'updates', label: 'Updates', icon: <Bell className="h-4 w-4" />, group: 'Communication'},
    {id: 'messages', label: 'Messages', icon: <MessageSquare className="h-4 w-4" />, group: 'Communication'},
    {id: 'activity', label: 'Activity', icon: <Activity className="h-4 w-4" />, group: 'Communication'},
    {id: 'support', label: 'Support', icon: <LifeBuoy className="h-4 w-4" />, group: 'Communication'},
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
        body: {title: file.name, fileName: file.name, mimeType: file.type || 'application/octet-stream', contentBase64},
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

  if (loading) {
    return (
      <PartnershipsShell
        portalLabel="Partner Workspace"
        navItems={navItems}
        activeNavId={tab}
        onSelectNav={(id) => setTab(id as WorkspaceTab)}
        isDark={isDark}
        onToggleTheme={onToggleTheme}
      >
        <div className="h-44 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-white/[0.04]" />
      </PartnershipsShell>
    );
  }

  if (error || !data || !data.activePartnership) {
    return (
      <PartnershipsShell
        portalLabel="Partner Workspace"
        navItems={navItems}
        activeNavId={tab}
        onSelectNav={(id) => setTab(id as WorkspaceTab)}
        isDark={isDark}
        onToggleTheme={onToggleTheme}
      >
        <div className="rounded-2xl border border-slate-900/10 bg-white p-8 text-center dark:border-[#302A27] dark:bg-[#141418]">
          <h1 className="font-display text-xl font-bold text-slate-950 dark:text-[#F5F3F1]">
            Workspace Unavailable
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-[#A5A09B]">
            {error || 'No active partnership workspace is associated with this session.'}
          </p>
        </div>
      </PartnershipsShell>
    );
  }

  const currentAgreement = data.agreements[0] ?? null;

  return (
    <PartnershipsShell
      portalLabel="Active Partner Workspace"
      contextTitle={data.organization.name}
      contextSubtitle={data.activePartnership.partnershipLevelLabel}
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
          className={`mb-5 rounded-xl border px-4 py-2.5 text-sm ${
            notice.ok
              ? 'border-emerald-500/25 bg-emerald-500/8 text-emerald-800 dark:text-emerald-300'
              : 'border-red-500/25 bg-red-500/8 text-red-700 dark:text-red-300'
          }`}
        >
          {notice.text}
        </div>
      )}

      {tab === 'overview' && (
        <div className="space-y-6">
          <div>
            <div className={`text-xs font-medium capitalize ${statusColorClass(data.activePartnership.status)}`}>
              {data.activePartnership.status} · {data.activePartnership.partnershipLevelLabel}
            </div>
            <h1 className="mt-1 font-display text-3xl font-bold text-slate-950 dark:text-[#F5F3F1]">
              {data.organization.name}
            </h1>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#141418]">
              <div className="text-xs text-slate-500 dark:text-[#A5A09B]">Start Date</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums">{data.activePartnership.startDate}</div>
            </div>
            <div className="rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#141418]">
              <div className="text-xs text-slate-500 dark:text-[#A5A09B]">Renewal Review</div>
              <div className={`mt-1 text-sm font-semibold ${data.activePartnership.renewalDate ? 'font-mono tabular-nums' : ''}`}>
                {data.activePartnership.renewalDate ?? 'Scheduled manually'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#141418]">
              <div className="text-xs text-slate-500 dark:text-[#A5A09B]">Maple Representative</div>
              <div className="mt-1 text-sm font-semibold">{data.activePartnership.responsibleRepHandle ?? 'Partnerships Team'}</div>
            </div>
            <div className="rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#141418]">
              <div className="text-xs text-slate-500 dark:text-[#A5A09B]">Open Deliverables</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                {data.deliverables.filter((d) => d.status !== 'completed').length}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-900/10 bg-white p-6 dark:border-[#302A27] dark:bg-[#141418]">
            <h2 className="font-display text-base font-semibold">Latest Updates</h2>
            {data.updates.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500 dark:text-[#A5A09B]">No partnership updates posted yet.</p>
            ) : (
              <ul className="mt-4 space-y-4">
                {data.updates.slice(0, 3).map((u) => (
                  <li key={u.id} className="border-b border-slate-900/8 pb-4 last:border-0 last:pb-0 dark:border-[#302A27]">
                    <div className="text-sm font-semibold">{u.title}</div>
                    <div className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-[#A5A09B]">
                      {u.authorName} · {formatShortDate(u.createdAtIso)}
                    </div>
                    <p className="mt-2 text-sm text-slate-600 dark:text-[#C8C2BC]">{u.body}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {tab === 'agreement' && (
        <div className="space-y-5">
          <h1 className="font-display text-2xl font-bold">Agreement & History</h1>
          {currentAgreement ? (
            <div className="rounded-2xl border border-slate-900/10 bg-white p-6 dark:border-[#302A27] dark:bg-[#141418]">
              <div className="font-mono text-xs text-slate-500 tabular-nums dark:text-[#A5A09B]">
                {currentAgreement.referenceCode} · v{currentAgreement.proposalVersion} · {currentAgreement.status}
              </div>
              <h2 className="mt-1 font-display text-lg font-semibold">{currentAgreement.title}</h2>
              <div className="mt-4 max-h-96 overflow-y-auto whitespace-pre-line rounded-xl border border-slate-900/8 bg-[#FAF8F6] p-4 text-sm leading-relaxed dark:border-[#302A27] dark:bg-[#111114]">
                {currentAgreement.termsBody}
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500">No agreements found.</p>
          )}
        </div>
      )}

      {tab === 'deliverables' && (
        <div className="space-y-5">
          <h1 className="font-display text-2xl font-bold">Deliverables</h1>
          {data.deliverables.length === 0 ? (
            <div className="rounded-2xl border border-slate-900/10 bg-white p-8 text-center text-sm text-slate-500 dark:border-[#302A27] dark:bg-[#141418]">
              No deliverables have been assigned yet.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-900/10 bg-white dark:border-[#302A27] dark:bg-[#141418]">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-900/8 text-xs text-slate-500 dark:border-[#302A27] dark:text-[#A5A09B]">
                  <tr>
                    <th className="px-5 py-3 font-medium">Deliverable</th>
                    <th className="px-4 py-3 font-medium">Owner</th>
                    <th className="px-4 py-3 font-medium">Due</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900/8 dark:divide-[#302A27]">
                  {data.deliverables.map((d) => (
                    <tr key={d.id}>
                      <td className="px-5 py-3.5">
                        <div className="font-medium">{d.title}</div>
                        {d.description && <div className="text-xs text-slate-500 dark:text-[#A5A09B]">{d.description}</div>}
                      </td>
                      <td className="px-4 py-3.5 capitalize text-slate-600 dark:text-[#C8C2BC]">{d.ownerSide}</td>
                      <td className="px-4 py-3.5 font-mono text-xs tabular-nums">{d.dueDate ?? '—'}</td>
                      <td className={`px-4 py-3.5 text-xs font-medium capitalize ${statusColorClass(d.status)}`}>
                        {d.status.replace(/_/g, ' ')}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {d.ownerSide !== 'maple' && d.status !== 'completed' ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleUpdateDeliverable(d.id, d.status === 'pending' ? 'in_progress' : 'submitted')}
                            className="rounded-lg border border-slate-900/14 px-3 py-1 text-xs font-semibold hover:bg-slate-50 dark:border-[#302A27] dark:hover:bg-white/[0.06]"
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
          )}
        </div>
      )}

      {tab === 'documents' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="font-display text-2xl font-bold">Shared Documents</h1>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602]">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Upload File</span>
              <input type="file" className="sr-only" onChange={(e) => void handleUploadDoc(e.target.files?.[0] ?? null)} />
            </label>
          </div>
          {data.documents.length === 0 ? (
            <div className="rounded-2xl border border-slate-900/10 bg-white p-8 text-center text-sm text-slate-500 dark:border-[#302A27] dark:bg-[#141418]">
              No shared documents uploaded yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-900/8 rounded-2xl border border-slate-900/10 bg-white dark:divide-[#302A27] dark:border-[#302A27] dark:bg-[#141418]">
              {data.documents.map((doc) => (
                <div key={doc.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                  <div>
                    <div className="text-sm font-medium">{doc.title}</div>
                    <div className="text-xs text-slate-500 tabular-nums dark:text-[#A5A09B]">
                      {doc.fileName} · {formatBytes(doc.sizeBytes)} · Uploaded by {doc.uploadedByName} · {formatShortDate(doc.createdAtIso)}
                    </div>
                  </div>
                  <a
                    href={`/api/v1/partnerships/documents/${doc.id}/download`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/14 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-[#302A27] dark:hover:bg-white/[0.06]"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Download</span>
                  </a>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'updates' && (
        <div className="space-y-5">
          <h1 className="font-display text-2xl font-bold">Updates & Announcements</h1>
          {data.updates.length === 0 ? (
            <p className="text-sm text-slate-500">No updates yet.</p>
          ) : (
            data.updates.map((u) => (
              <div key={u.id} className="rounded-2xl border border-slate-900/10 bg-white p-6 dark:border-[#302A27] dark:bg-[#141418]">
                <div className="text-xs text-slate-500 tabular-nums dark:text-[#A5A09B]">
                  {u.category} · {u.authorName} · {formatShortDate(u.createdAtIso)}
                </div>
                <h2 className="mt-1 font-display text-lg font-semibold">{u.title}</h2>
                <p className="mt-2 whitespace-pre-line text-sm text-slate-600 dark:text-[#C8C2BC]">{u.body}</p>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'messages' && (
        <div className="space-y-5">
          <h1 className="font-display text-2xl font-bold">Messages</h1>
          <div className="rounded-2xl border border-slate-900/10 bg-white p-6 dark:border-[#302A27] dark:bg-[#141418]">
            <div className="max-h-96 space-y-4 overflow-y-auto">
              {data.messages.length === 0 ? (
                <p className="text-sm text-slate-500">No messages yet. Start a conversation with your Maple representative.</p>
              ) : (
                data.messages.map((m) => (
                  <div key={m.id} className="border-b border-slate-900/8 pb-3 last:border-0 dark:border-[#302A27]">
                    <div className="text-xs text-slate-500 dark:text-[#A5A09B]">
                      <span className="font-semibold text-slate-900 dark:text-[#F5F3F1]">{m.senderName}</span> ({m.senderSide === 'maple' ? 'Maple' : 'Partner'}) · {formatShortDate(m.createdAtIso)}
                    </div>
                    <p className="mt-1 whitespace-pre-line text-sm text-slate-700 dark:text-[#D5CFC9]">{m.body}</p>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={handleSendMessage} className="mt-5 flex gap-2 border-t border-slate-900/8 pt-4 dark:border-[#302A27]">
              <input
                type="text"
                placeholder="Write a message to Maple…"
                value={msgDraft}
                onChange={(e) => setMsgDraft(e.target.value)}
                className="flex-1 rounded-xl border border-slate-900/14 bg-white px-3.5 py-2 text-sm dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
              />
              <button
                type="submit"
                disabled={busy || !msgDraft.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602] disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Send</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {tab === 'activity' && (
        <div className="space-y-5">
          <h1 className="font-display text-2xl font-bold">Activity History</h1>
          <div className="divide-y divide-slate-900/8 rounded-2xl border border-slate-900/10 bg-white dark:divide-[#302A27] dark:border-[#302A27] dark:bg-[#141418]">
            {data.activity.map((a) => (
              <div key={a.id} className="px-5 py-3.5">
                <div className="text-sm text-slate-800 dark:text-[#E5E0DB]">{a.summary}</div>
                <div className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-[#A5A09B]">
                  {a.actorName} ({a.actorSide}) · {formatShortDate(a.createdAtIso)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'support' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <form onSubmit={handleCreateSupport} className="rounded-2xl border border-slate-900/10 bg-white p-6 space-y-4 dark:border-[#302A27] dark:bg-[#141418]">
            <h1 className="font-display text-xl font-bold">New Partnership Support Request</h1>
            <input
              type="text"
              required
              placeholder="Subject"
              value={supSubject}
              onChange={(e) => setSupSubject(e.target.value)}
              className="w-full rounded-xl border border-slate-900/14 bg-white px-3.5 py-2 text-sm dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
            />
            <select
              value={supCategory}
              onChange={(e) => setSupCategory(e.target.value)}
              className="w-full rounded-xl border border-slate-900/14 bg-white px-3.5 py-2 text-sm dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
            >
              <option value="general">General Coordination</option>
              <option value="technical">Technical Integration</option>
              <option value="deliverable">Deliverables & Scheduling</option>
              <option value="agreement">Agreement Question</option>
            </select>
            <textarea
              rows={4}
              required
              placeholder="Describe your request…"
              value={supBody}
              onChange={(e) => setSupBody(e.target.value)}
              className="w-full rounded-xl border border-slate-900/14 bg-white px-3.5 py-2.5 text-sm dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-[#E25303] px-5 py-2 text-sm font-semibold text-white hover:bg-[#C74602] disabled:opacity-60"
            >
              Submit Request
            </button>
          </form>

          <div className="rounded-2xl border border-slate-900/10 bg-white p-6 dark:border-[#302A27] dark:bg-[#141418]">
            <h2 className="font-display text-base font-semibold">Open & Past Requests</h2>
            {data.supportRequests.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">No support requests submitted yet.</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {data.supportRequests.map((s) => (
                  <li key={s.id} className="border-b border-slate-900/8 pb-3 last:border-0 dark:border-[#302A27]">
                    <div className="text-sm font-medium">{s.subject}</div>
                    <div className="text-xs text-slate-500 tabular-nums dark:text-[#A5A09B]">
                      {s.category} · {s.status} · {formatShortDate(s.createdAtIso)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </PartnershipsShell>
  );
}
