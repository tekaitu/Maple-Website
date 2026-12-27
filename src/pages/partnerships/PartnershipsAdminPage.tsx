import {
  Activity,
  BarChart3,
  Briefcase,
  Building2,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  FileSignature,
  FileText,
  FolderOpen,
  Handshake,
  LayoutDashboard,
  Link2,
  MessageSquare,
  Plus,
  RefreshCw,
  Scale,
  Settings,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {
  ALL_PARTNERSHIP_PERMISSIONS,
  PARTNERSHIP_LEVELS,
  PARTNERSHIP_ORG_SIZES,
  PARTNERSHIP_PERMISSION_LABELS,
  getOrgSizeLabel,
  getPartnershipLevelLabel,
  type MapleFirstTermsConfig,
  type PartnershipFormField,
  type PartnershipLevel,
  type PartnershipOrgSize,
  type PartnershipOrgTypeSpec,
  type PartnershipPermission,
  type PartnershipProposalSection,
} from '../../../shared/partnerships';
import {
  FormTemplateEditor,
  ProposalBuilderEditor,
  type FormTemplateDraft,
  type ProposalDraftPayload,
  type ProposalVersionRecord,
} from '../../components/partnerships/AdminBuilders';
import {
  PartnershipsShell,
  type PartnershipsNavItem,
} from '../../components/partnerships/PartnershipsShell';
import {
  fileToBase64,
  formatBytes,
  formatShortDate,
  partnershipAdminRequest,
  statusColorClass,
} from '../../lib/partnershipsApi';

export type AdminSectionId =
  | 'overview'
  | 'partners'
  | 'invitations'
  | 'organizations'
  | 'proposals'
  | 'form_templates'
  | 'negotiations'
  | 'agreements'
  | 'active'
  | 'deliverables'
  | 'documents'
  | 'messages'
  | 'analytics'
  | 'activity'
  | 'settings';

const ADMIN_NAV_ITEMS: PartnershipsNavItem[] = [
  {id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" />, group: 'Command'},
  {id: 'partners', label: 'Partners', icon: <Handshake className="h-4 w-4" />, group: 'Command'},
  {id: 'invitations', label: 'Invitations', icon: <Link2 className="h-4 w-4" />, group: 'Pipeline'},
  {id: 'organizations', label: 'Organizations', icon: <Building2 className="h-4 w-4" />, group: 'Pipeline'},
  {id: 'proposals', label: 'Proposals', icon: <FileText className="h-4 w-4" />, group: 'Pipeline'},
  {id: 'form_templates', label: 'Form Templates', icon: <ClipboardList className="h-4 w-4" />, group: 'Pipeline'},
  {id: 'negotiations', label: 'Negotiations', icon: <Scale className="h-4 w-4" />, group: 'Workflow'},
  {id: 'agreements', label: 'Agreements', icon: <FileSignature className="h-4 w-4" />, group: 'Workflow'},
  {id: 'active', label: 'Active Partnerships', icon: <Briefcase className="h-4 w-4" />, group: 'Operations'},
  {id: 'deliverables', label: 'Deliverables', icon: <CheckCircle2 className="h-4 w-4" />, group: 'Operations'},
  {id: 'documents', label: 'Documents', icon: <FolderOpen className="h-4 w-4" />, group: 'Operations'},
  {id: 'messages', label: 'Messages', icon: <MessageSquare className="h-4 w-4" />, group: 'Operations'},
  {id: 'analytics', label: 'Analytics', icon: <BarChart3 className="h-4 w-4" />, group: 'Governance'},
  {id: 'activity', label: 'Activity Logs', icon: <Activity className="h-4 w-4" />, group: 'Governance'},
  {id: 'settings', label: 'Settings', icon: <Settings className="h-4 w-4" />, group: 'Governance'},
];

const SECTION_SET = new Set<string>(ADMIN_NAV_ITEMS.map((i) => i.id));

const inputClass =
  'w-full rounded-xl border border-slate-900/14 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#E25303] focus:outline-none focus:ring-2 focus:ring-[#E25303]/20 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1] dark:placeholder:text-[#6E6864] dark:focus:border-[#E47735]';

interface AdminMe {
  userId: string;
  handle: string;
  isOwner: boolean;
  permissions: PartnershipPermission[];
}

interface OverviewPayload {
  metrics: {
    totalInvitations: number;
    activePartnerships: number;
    pendingReviews: number;
    ongoingNegotiations: number;
    openNegotiationItems: number;
    pendingAgreements: number;
    expiredInvitations: number;
    revokedInvitations: number;
    totalOrganizations: number;
  };
  byOrgType: Array<{slug: string; name: string; count: number}>;
  byOrgSize: Array<{size: string; label: string; count: number}>;
  byLevel: Array<{level: string; label: string; count: number}>;
  deliverableStatus: Record<string, number>;
}

interface InvitationRecord {
  id: string;
  referenceCode: string;
  organizationId: string;
  organizationName: string;
  representativeName: string | null;
  representativeEmail: string | null;
  orgTypeSlug: string;
  orgTypeName: string;
  orgSize: PartnershipOrgSize;
  partnershipLevel: PartnershipLevel;
  formTemplateId: string;
  proposalTemplateId: string | null;
  proposalId: string | null;
  proposalStatus: string | null;
  proposalVersion: number;
  activePartnershipId: string | null;
  activeStatus: string | null;
  tokenHint: string;
  status: string;
  expiresAtIso: string;
  viewCount: number;
  formSubmittedAtIso: string | null;
  partnerAcceptedAtIso: string | null;
  mapleApprovedAtIso: string | null;
  createdAtIso: string;
}

interface OrganizationRecord {
  id: string;
  name: string;
  orgTypeSlug: string;
  orgSize: PartnershipOrgSize;
  manualClassificationOverride: boolean;
  overrideNote: string | null;
  partnershipLevel: PartnershipLevel;
  websiteUrl: string | null;
  representativeName: string | null;
  representativeTitle: string | null;
  representativeEmail: string | null;
  country: string | null;
  summary: string;
  internalNotes: string;
  assignedRepHandle: string | null;
  status: string;
  updatedAtIso: string;
}

interface FormTemplateRecord {
  id: string;
  name: string;
  description: string;
  orgTypes: string[];
  orgSizes: PartnershipOrgSize[];
  fields: PartnershipFormField[];
  isActive: boolean;
}

interface ProposalTemplateRecord {
  id: string;
  name: string;
  description: string;
  orgTypes: string[];
  orgSizes: PartnershipOrgSize[];
  sections: PartnershipProposalSection[];
  isActive: boolean;
}

interface ProposalRecord {
  id: string;
  invitationId: string;
  organizationId: string;
  organizationName: string;
  orgTypeSlug: string;
  orgSize: PartnershipOrgSize;
  referenceCode: string;
  invitationStatus: string;
  title: string;
  subtitle: string;
  currentVersion: number;
  status: string;
  mapleFirstTerms: MapleFirstTermsConfig;
  sections: PartnershipProposalSection[];
  updatedAtIso: string;
}

interface NegotiationRecord {
  id: string;
  invitationId: string;
  organizationId: string;
  organizationName: string;
  referenceCode: string;
  proposalId: string;
  sectionKey: string | null;
  entryType: string;
  senderSide: string;
  senderName: string;
  subject: string;
  body: string;
  resolutionStatus: string;
  resolvedByHandle: string | null;
  createdAtIso: string;
}

interface AgreementRecord {
  id: string;
  referenceCode: string;
  invitationId: string;
  organizationId: string;
  organizationName: string;
  proposalVersion: number;
  title: string;
  termsBody: string;
  signingMode: string;
  status: string;
  effectiveDate: string | null;
  renewalDate: string | null;
  terminationNoticeDays: number;
  mapleApprovedByHandle: string | null;
  completedAtIso: string | null;
  acceptances: Array<{
    id: string;
    partyRole: string;
    signerName: string;
    signerTitle: string;
    signerEmail: string;
    signatureMethod: string;
    acceptedAtIso: string;
  }>;
}

interface ActivePartnershipRecord {
  id: string;
  organizationId: string;
  organizationName: string;
  orgTypeSlug: string;
  orgSize: string;
  agreementId: string;
  agreementRef: string;
  partnershipLevel: string;
  status: string;
  startDate: string;
  renewalDate: string | null;
  responsibleRepHandle: string | null;
  summary: string;
}

interface DeliverableRecord {
  id: string;
  organizationId: string;
  organizationName: string;
  ownerSide: 'maple' | 'partner' | 'shared';
  title: string;
  description: string;
  status: string;
  dueDate: string | null;
  completionNote: string | null;
}

interface DocumentRecord {
  id: string;
  organizationId: string;
  organizationName: string;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  visibility: 'shared' | 'confidential';
  uploadedBySide: string;
  uploadedByName: string;
  createdAtIso: string;
}

interface MessageRecord {
  id: string;
  organizationId: string;
  organizationName: string;
  senderSide: string;
  senderName: string;
  body: string;
  createdAtIso: string;
}

interface AuditLogRecord {
  id: string;
  organizationId: string | null;
  organizationName: string | null;
  actorSide: string;
  actorName: string;
  action: string;
  targetType: string;
  summary: string;
  createdAtIso: string;
}

interface StaffPermissionRecord {
  userId: string;
  handle: string;
  isOwner: boolean;
  permissions: PartnershipPermission[];
  updatedAtIso: string;
}

interface HubSettingsRecord {
  defaultExpiryDays: number;
  exclusivityDefault: boolean;
  brandAuthRequired: boolean;
  defaultSigningMode: 'formal_acceptance' | 'document_execution';
  portalHeadline: string;
  portalIntro: string;
  brandPolicyText: string;
}

interface PartnershipsAdminPageProps {
  initialSection?: string;
  isDark: boolean;
  onToggleTheme: () => void;
  onNavigateSection?: (section: string) => void;
}

function downloadTextFile(fileName: string, content: string) {
  const blob = new Blob([content], {type: 'text/plain;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export function PartnershipsAdminPage({
  initialSection = 'overview',
  isDark,
  onToggleTheme,
  onNavigateSection,
}: PartnershipsAdminPageProps) {
  const resolvedInitial = SECTION_SET.has(initialSection)
    ? (initialSection as AdminSectionId)
    : 'overview';
  const [section, setSection] = useState<AdminSectionId>(resolvedInitial);
  const [me, setMe] = useState<AdminMe | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ok: boolean; text: string} | null>(null);

  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [orgTypes, setOrgTypes] = useState<PartnershipOrgTypeSpec[]>([]);
  const [organizations, setOrganizations] = useState<OrganizationRecord[]>([]);
  const [invitations, setInvitations] = useState<InvitationRecord[]>([]);
  const [formTemplates, setFormTemplates] = useState<FormTemplateRecord[]>([]);
  const [proposalTemplates, setProposalTemplates] = useState<ProposalTemplateRecord[]>([]);
  const [proposals, setProposals] = useState<ProposalRecord[]>([]);
  const [negotiations, setNegotiations] = useState<NegotiationRecord[]>([]);
  const [agreements, setAgreements] = useState<AgreementRecord[]>([]);
  const [activeList, setActiveList] = useState<ActivePartnershipRecord[]>([]);
  const [deliverables, setDeliverables] = useState<DeliverableRecord[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [hubSettings, setHubSettings] = useState<HubSettingsRecord | null>(null);
  const [staffPermissions, setStaffPermissions] = useState<StaffPermissionRecord[]>([]);

  // Modal / editor state
  const [showCreateInvite, setShowCreateInvite] = useState(false);
  const [revealedInviteUrl, setRevealedInviteUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [inviteDraft, setInviteDraft] = useState({
    organizationName: '',
    orgTypeSlug: 'minecraft_server',
    orgSize: 'small' as PartnershipOrgSize,
    partnershipLevel: 'community_partner' as PartnershipLevel,
    manualClassificationOverride: false,
    overrideNote: '',
    websiteUrl: '',
    representativeName: '',
    representativeTitle: '',
    representativeEmail: '',
    country: '',
    summary: '',
    formTemplateId: '',
    proposalTemplateId: '',
    proposalTitle: '',
    expiresInDays: 14,
    exclusivityEnabled: false,
    brandAuthorizationRequired: true,
  });

  const [editingOrg, setEditingOrg] = useState<OrganizationRecord | null>(null);
  const [orgSearch, setOrgSearch] = useState('');

  const [editingFormTemplate, setEditingFormTemplate] = useState<FormTemplateDraft | null>(null);
  const [editingProposal, setEditingProposal] = useState<ProposalRecord | null>(null);
  const [editingProposalVersions, setEditingProposalVersions] = useState<ProposalVersionRecord[]>([]);

  const [replyNegId, setReplyNegId] = useState<string | null>(null);
  const [replyNegBody, setReplyNegBody] = useState('');
  const [replyNegStatus, setReplyNegStatus] = useState<'accepted' | 'rejected' | 'clarified'>('clarified');

  const [delivDraft, setDelivDraft] = useState({
    organizationId: '',
    ownerSide: 'partner' as 'maple' | 'partner' | 'shared',
    title: '',
    description: '',
    dueDate: '',
  });

  const [docDraft, setDocDraft] = useState({
    organizationId: '',
    title: '',
    visibility: 'shared' as 'shared' | 'confidential',
    file: null as File | null,
  });

  const [selectedMsgOrgId, setSelectedMsgOrgId] = useState('');
  const [msgText, setMsgText] = useState('');

  const [newOrgTypeName, setNewOrgTypeName] = useState('');
  const [newOrgTypeDesc, setNewOrgTypeDesc] = useState('');
  const [permUserId, setPermUserId] = useState('');
  const [permIsOwner, setPermIsOwner] = useState(false);
  const [permSelected, setPermSelected] = useState<PartnershipPermission[]>(['partnerships.view']);

  const [inspectedWorkspace, setInspectedWorkspace] = useState<{
    organization: {name: string; orgSize: string; partnershipLevel: string};
    activePartnership: {status: string; startDate: string} | null;
    deliverables: Array<{id: string; title: string; status: string; ownerSide: string}>;
    documents: Array<{id: string; title: string; fileName: string; visibility: string}>;
  } | null>(null);

  const hasPerm = useCallback(
    (perm: PartnershipPermission) =>
      Boolean(me && (me.isOwner || me.permissions.includes(perm))),
    [me],
  );

  const showNotice = useCallback((ok: boolean, text: string) => {
    setNotice({ok, text});
  }, []);

  const selectSection = useCallback(
    (id: string) => {
      const next = SECTION_SET.has(id) ? (id as AdminSectionId) : 'overview';
      setSection(next);
      setNotice(null);
      setEditingFormTemplate(null);
      setEditingProposal(null);
      onNavigateSection?.(next);
    },
    [onNavigateSection],
  );

  const refreshCoreData = useCallback(async () => {
    const [
      ovRes,
      otRes,
      orgRes,
      invRes,
      ftRes,
      ptRes,
      propRes,
      negRes,
      agrRes,
      actRes,
      delRes,
      docRes,
      msgRes,
      audRes,
      setRes,
    ] = await Promise.all([
      partnershipAdminRequest<OverviewPayload>('/overview'),
      partnershipAdminRequest<{orgTypes: PartnershipOrgTypeSpec[]}>('/org-types'),
      partnershipAdminRequest<{organizations: OrganizationRecord[]}>('/organizations'),
      partnershipAdminRequest<{invitations: InvitationRecord[]}>('/invitations'),
      partnershipAdminRequest<{templates: FormTemplateRecord[]}>('/form-templates'),
      partnershipAdminRequest<{templates: ProposalTemplateRecord[]}>('/proposal-templates'),
      partnershipAdminRequest<{proposals: ProposalRecord[]}>('/proposals'),
      partnershipAdminRequest<{negotiations: NegotiationRecord[]}>('/negotiations'),
      partnershipAdminRequest<{agreements: AgreementRecord[]}>('/agreements'),
      partnershipAdminRequest<{activePartnerships: ActivePartnershipRecord[]}>('/active'),
      partnershipAdminRequest<{deliverables: DeliverableRecord[]}>('/deliverables'),
      partnershipAdminRequest<{documents: DocumentRecord[]}>('/documents'),
      partnershipAdminRequest<{messages: MessageRecord[]}>('/messages'),
      partnershipAdminRequest<{logs: AuditLogRecord[]}>('/audit-logs'),
      partnershipAdminRequest<{
        settings: HubSettingsRecord;
        staffPermissions: StaffPermissionRecord[];
      }>('/settings'),
    ]);

    if (ovRes.ok && ovRes.data) setOverview(ovRes.data);
    if (otRes.ok && otRes.data) setOrgTypes(otRes.data.orgTypes);
    if (orgRes.ok && orgRes.data) setOrganizations(orgRes.data.organizations);
    if (invRes.ok && invRes.data) setInvitations(invRes.data.invitations);
    if (ftRes.ok && ftRes.data) setFormTemplates(ftRes.data.templates);
    if (ptRes.ok && ptRes.data) setProposalTemplates(ptRes.data.templates);
    if (propRes.ok && propRes.data) setProposals(propRes.data.proposals);
    if (negRes.ok && negRes.data) setNegotiations(negRes.data.negotiations);
    if (agrRes.ok && agrRes.data) setAgreements(agrRes.data.agreements);
    if (actRes.ok && actRes.data) setActiveList(actRes.data.activePartnerships);
    if (delRes.ok && delRes.data) setDeliverables(delRes.data.deliverables);
    if (docRes.ok && docRes.data) setDocuments(docRes.data.documents);
    if (msgRes.ok && msgRes.data) setMessages(msgRes.data.messages);
    if (audRes.ok && audRes.data) setAuditLogs(audRes.data.logs);
    if (setRes.ok && setRes.data) {
      setHubSettings(setRes.data.settings);
      setStaffPermissions(setRes.data.staffPermissions);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      const meRes = await partnershipAdminRequest<AdminMe>('/me');
      if (!active) return;
      if (!meRes.ok || !meRes.data) {
        setAuthError(meRes.error || 'Authorized Maple staff access is required.');
        setLoading(false);
        return;
      }
      setMe(meRes.data);
      setAuthError(null);
      await refreshCoreData();
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [refreshCoreData]);

  const orgTypeName = useCallback(
    (slug: string) => orgTypes.find((ot) => ot.slug === slug)?.name ?? slug,
    [orgTypes],
  );

  const filteredOrgs = useMemo(() => {
    const q = orgSearch.trim().toLowerCase();
    if (!q) return organizations;
    return organizations.filter(
      (o) =>
        o.name.toLowerCase().includes(q) ||
        orgTypeName(o.orgTypeSlug).toLowerCase().includes(q) ||
        (o.representativeName ?? '').toLowerCase().includes(q),
    );
  }, [organizations, orgSearch, orgTypeName]);

  const groupedMessages = useMemo(() => {
    const map = new Map<string, {orgId: string; orgName: string; items: MessageRecord[]}>();
    for (const m of messages) {
      const existing = map.get(m.organizationId) ?? {
        orgId: m.organizationId,
        orgName: m.organizationName,
        items: [],
      };
      existing.items.push(m);
      map.set(m.organizationId, existing);
    }
    return Array.from(map.values());
  }, [messages]);

  const openProposalEditor = async (proposal: ProposalRecord) => {
    setEditingProposal(proposal);
    const verRes = await partnershipAdminRequest<{versions: ProposalVersionRecord[]}>(
      `/proposals/${encodeURIComponent(proposal.id)}/versions`,
    );
    if (verRes.ok && verRes.data) {
      setEditingProposalVersions(verRes.data.versions);
    } else {
      setEditingProposalVersions([]);
    }
  };

  const handleCreateInvitation = async () => {
    setSaving(true);
    setRevealedInviteUrl(null);
    const res = await partnershipAdminRequest<{
      invitation: {invitePath: string; referenceCode: string};
      plaintextToken: string;
    }>('/invitations', {
      method: 'POST',
      body: {
        organizationName: inviteDraft.organizationName,
        orgTypeSlug: inviteDraft.orgTypeSlug,
        orgSize: inviteDraft.orgSize,
        partnershipLevel: inviteDraft.partnershipLevel,
        manualClassificationOverride: inviteDraft.manualClassificationOverride,
        overrideNote: inviteDraft.overrideNote || undefined,
        websiteUrl: inviteDraft.websiteUrl || undefined,
        representativeName: inviteDraft.representativeName || undefined,
        representativeTitle: inviteDraft.representativeTitle || undefined,
        representativeEmail: inviteDraft.representativeEmail || undefined,
        country: inviteDraft.country || undefined,
        summary: inviteDraft.summary || undefined,
        formTemplateId: inviteDraft.formTemplateId || undefined,
        proposalTemplateId: inviteDraft.proposalTemplateId || undefined,
        proposalTitle: inviteDraft.proposalTitle || undefined,
        expiresInDays: Number(inviteDraft.expiresInDays) || 14,
        mapleFirstTerms: {
          exclusivityEnabled: inviteDraft.exclusivityEnabled,
          brandAuthorizationRequired: inviteDraft.brandAuthorizationRequired,
        },
      },
    });
    setSaving(false);
    if (!res.ok || !res.data) {
      showNotice(false, res.error || 'Unable to create invitation.');
      return;
    }
    const url = `${window.location.origin}${res.data.invitation.invitePath}`;
    setRevealedInviteUrl(url);
    showNotice(true, `Private invitation ${res.data.invitation.referenceCode} created.`);
    setInviteDraft((prev) => ({
      ...prev,
      organizationName: '',
      websiteUrl: '',
      representativeName: '',
      representativeTitle: '',
      representativeEmail: '',
      summary: '',
      proposalTitle: '',
    }));
    await refreshCoreData();
  };

  const handleInvitationAction = async (
    invId: string,
    action: 'revoke' | 'extend' | 'regenerate' | 'approve' | 'reject',
  ) => {
    setSaving(true);
    const body =
      action === 'extend'
        ? {addDays: 14}
        : action === 'revoke'
          ? {reason: 'Revoked by administrator'}
          : action === 'reject'
            ? {reason: 'Proposal declined after Maple review'}
            : {};
    const res = await partnershipAdminRequest<{
      invitePath?: string;
      agreement?: {referenceCode: string};
    }>(`/invitations/${encodeURIComponent(invId)}/${action}`, {
      method: 'POST',
      body,
    });
    setSaving(false);
    if (!res.ok) {
      showNotice(false, res.error || `Unable to ${action} invitation.`);
      return;
    }
    if (action === 'regenerate' && res.data?.invitePath) {
      setRevealedInviteUrl(`${window.location.origin}${res.data.invitePath}`);
    }
    showNotice(true, `Invitation action "${action}" completed.`);
    await refreshCoreData();
  };

  const handleSaveOrg = async () => {
    if (!editingOrg) return;
    setSaving(true);
    const res = await partnershipAdminRequest(`/organizations/${encodeURIComponent(editingOrg.id)}`, {
      method: 'PATCH',
      body: {
        name: editingOrg.name,
        orgTypeSlug: editingOrg.orgTypeSlug,
        orgSize: editingOrg.orgSize,
        partnershipLevel: editingOrg.partnershipLevel,
        manualClassificationOverride: editingOrg.manualClassificationOverride,
        overrideNote: editingOrg.overrideNote,
        representativeName: editingOrg.representativeName,
        representativeEmail: editingOrg.representativeEmail,
        internalNotes: editingOrg.internalNotes,
      },
    });
    setSaving(false);
    if (!res.ok) {
      showNotice(false, res.error || 'Unable to update organization.');
      return;
    }
    showNotice(true, `Updated ${editingOrg.name}.`);
    setEditingOrg(null);
    await refreshCoreData();
  };

  const handleSaveFormTemplate = async (draft: FormTemplateDraft) => {
    setSaving(true);
    const res = await partnershipAdminRequest('/form-templates', {
      method: 'POST',
      body: draft,
    });
    setSaving(false);
    if (!res.ok) {
      showNotice(false, res.error || 'Unable to save form template.');
      return;
    }
    showNotice(true, `Form template "${draft.name}" saved.`);
    setEditingFormTemplate(null);
    await refreshCoreData();
  };

  const handleSaveProposalRevision = async (payload: ProposalDraftPayload) => {
    if (!editingProposal) return;
    setSaving(true);
    const res = await partnershipAdminRequest<{currentVersion: number}>(
      `/proposals/${encodeURIComponent(editingProposal.id)}`,
      {method: 'PUT', body: payload},
    );
    setSaving(false);
    if (!res.ok) {
      showNotice(false, res.error || 'Unable to save proposal revision.');
      return;
    }
    showNotice(true, `Saved proposal version v${res.data?.currentVersion ?? editingProposal.currentVersion + 1}.`);
    await refreshCoreData();
    const verRes = await partnershipAdminRequest<{versions: ProposalVersionRecord[]}>(
      `/proposals/${encodeURIComponent(editingProposal.id)}/versions`,
    );
    if (verRes.ok && verRes.data) setEditingProposalVersions(verRes.data.versions);
    setEditingProposal((prev) =>
      prev
        ? {
            ...prev,
            title: payload.title,
            subtitle: payload.subtitle,
            sections: payload.sections,
            mapleFirstTerms: payload.mapleFirstTerms,
            currentVersion: res.data?.currentVersion ?? prev.currentVersion + 1,
          }
        : null,
    );
  };

  const handleRespondNegotiation = async (neg: NegotiationRecord) => {
    if (!replyNegBody.trim()) return;
    setSaving(true);
    const res = await partnershipAdminRequest('/negotiations/respond', {
      method: 'POST',
      body: {
        invitationId: neg.invitationId,
        negotiationId: neg.id,
        resolutionStatus: replyNegStatus,
        body: replyNegBody,
        sectionKey: neg.sectionKey ?? undefined,
      },
    });
    setSaving(false);
    if (!res.ok) {
      showNotice(false, res.error || 'Unable to record response.');
      return;
    }
    setReplyNegId(null);
    setReplyNegBody('');
    showNotice(true, 'Response recorded and logged.');
    await refreshCoreData();
  };

  const handleMapleAcceptAgreement = async (agreementId: string) => {
    setSaving(true);
    const res = await partnershipAdminRequest<{
      agreementCompleted?: boolean;
      activePartnershipId?: string | null;
    }>(
      `/agreements/${encodeURIComponent(agreementId)}/accept`,
      {
        method: 'POST',
        body: {
          signerName: me?.handle ?? 'Maple Admin',
          signerTitle: 'Authorized Maple Representative',
        },
      },
    );
    setSaving(false);
    if (!res.ok) {
      showNotice(false, res.error || 'Unable to record Maple acceptance.');
      return;
    }
    showNotice(
      true,
      res.data?.agreementCompleted || res.data?.activePartnershipId
        ? 'Agreement completed by both parties — partnership is now active.'
        : 'Maple acceptance recorded. Waiting on partner acceptance.',
    );
    await refreshCoreData();
  };

  const handleCreateDeliverable = async () => {
    if (!delivDraft.organizationId || !delivDraft.title.trim()) return;
    setSaving(true);
    const res = await partnershipAdminRequest('/deliverables', {
      method: 'POST',
      body: delivDraft,
    });
    setSaving(false);
    if (!res.ok) {
      showNotice(false, res.error || 'Unable to create deliverable.');
      return;
    }
    setDelivDraft({organizationId: delivDraft.organizationId, ownerSide: 'partner', title: '', description: '', dueDate: ''});
    showNotice(true, 'Deliverable created.');
    await refreshCoreData();
  };

  const handleUpdateDeliverableStatus = async (id: string, status: string) => {
    const res = await partnershipAdminRequest(`/deliverables/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: {status},
    });
    if (!res.ok) {
      showNotice(false, res.error || 'Unable to update deliverable status.');
      return;
    }
    await refreshCoreData();
  };

  const handleUploadDocument = async () => {
    if (!docDraft.organizationId || !docDraft.file) return;
    setSaving(true);
    try {
      const contentBase64 = await fileToBase64(docDraft.file);
      const res = await partnershipAdminRequest('/documents', {
        method: 'POST',
        body: {
          organizationId: docDraft.organizationId,
          title: docDraft.title || docDraft.file.name,
          fileName: docDraft.file.name,
          mimeType: docDraft.file.type || 'application/octet-stream',
          contentBase64,
          visibility: docDraft.visibility,
        },
      });
      if (!res.ok) {
        showNotice(false, res.error || 'Unable to upload document.');
      } else {
        setDocDraft({organizationId: docDraft.organizationId, title: '', visibility: 'shared', file: null});
        showNotice(true, 'Document uploaded.');
        await refreshCoreData();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSendAdminMessage = async () => {
    const orgId = selectedMsgOrgId || groupedMessages[0]?.orgId || activeList[0]?.organizationId || organizations[0]?.id;
    if (!orgId || !msgText.trim()) return;
    setSaving(true);
    const res = await partnershipAdminRequest('/messages', {
      method: 'POST',
      body: {organizationId: orgId, body: msgText},
    });
    setSaving(false);
    if (!res.ok) {
      showNotice(false, res.error || 'Unable to send message.');
      return;
    }
    setMsgText('');
    await refreshCoreData();
  };

  const handleSaveSettings = async () => {
    if (!hubSettings) return;
    setSaving(true);
    const res = await partnershipAdminRequest('/settings', {
      method: 'PUT',
      body: hubSettings,
    });
    setSaving(false);
    if (!res.ok) {
      showNotice(false, res.error || 'Unable to save settings.');
      return;
    }
    showNotice(true, 'Global Maple-first hub settings saved.');
    await refreshCoreData();
  };

  const handleAddOrgType = async () => {
    if (!newOrgTypeName.trim()) return;
    setSaving(true);
    const res = await partnershipAdminRequest('/org-types', {
      method: 'POST',
      body: {
        name: newOrgTypeName,
        description: newOrgTypeDesc,
        isEnabled: true,
      },
    });
    setSaving(false);
    if (!res.ok) {
      showNotice(false, res.error || 'Unable to add organization category.');
      return;
    }
    setNewOrgTypeName('');
    setNewOrgTypeDesc('');
    showNotice(true, 'Organization category added.');
    await refreshCoreData();
  };

  const handleToggleOrgType = async (ot: PartnershipOrgTypeSpec) => {
    const res = await partnershipAdminRequest('/org-types', {
      method: 'POST',
      body: {id: ot.id, name: ot.name, isEnabled: !ot.isEnabled},
    });
    if (!res.ok) {
      showNotice(false, res.error || 'Unable to update category.');
      return;
    }
    await refreshCoreData();
  };

  const handleSavePermission = async () => {
    if (!permUserId.trim()) return;
    setSaving(true);
    const res = await partnershipAdminRequest('/permissions', {
      method: 'POST',
      body: {
        userId: permUserId.trim(),
        isOwner: permIsOwner,
        permissions: permSelected,
      },
    });
    setSaving(false);
    if (!res.ok) {
      showNotice(false, res.error || 'Unable to update staff permissions.');
      return;
    }
    setPermUserId('');
    showNotice(true, 'Staff permissions updated.');
    await refreshCoreData();
  };

  const inspectOrgWorkspace = async (orgId: string) => {
    const res = await partnershipAdminRequest<{
      organization: {name: string; orgSize: string; partnershipLevel: string};
      activePartnership: {status: string; startDate: string} | null;
      deliverables: Array<{id: string; title: string; status: string; ownerSide: string}>;
      documents: Array<{id: string; title: string; fileName: string; visibility: string}>;
    }>(`/organizations/${encodeURIComponent(orgId)}/workspace`);
    if (res.ok && res.data) {
      setInspectedWorkspace(res.data);
    } else {
      showNotice(false, res.error || 'Unable to inspect workspace.');
    }
  };

  if (loading) {
    return (
      <PartnershipsShell
        portalLabel="Admin Control Center"
        navItems={ADMIN_NAV_ITEMS}
        activeNavId={section}
        onSelectNav={selectSection}
        isDark={isDark}
        onToggleTheme={onToggleTheme}
      >
        <div className="py-20 text-center text-sm text-slate-500 dark:text-[#A5A09B]">
          Loading Maple Partnerships Control Center…
        </div>
      </PartnershipsShell>
    );
  }

  if (authError || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF8F6] px-4 dark:bg-[#0D0D0F]">
        <div className="max-w-md rounded-2xl border border-slate-900/10 bg-white p-8 text-center dark:border-[#302A27] dark:bg-[#141418]">
          <ShieldAlert className="mx-auto h-9 w-9 text-[#E25303]" aria-hidden="true" />
          <h1 className="mt-4 font-display text-xl font-bold text-slate-950 dark:text-[#F5F3F1]">
            Restricted Control Center
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-[#A5A09B]">
            {authError || 'Sign in with an authorized Maple staff account to access Partnerships Hub.'}
          </p>
        </div>
      </div>
    );
  }

  const metrics = overview?.metrics;

  return (
    <PartnershipsShell
      portalLabel="Admin Control Center"
      contextTitle={me.handle}
      contextSubtitle={me.isOwner ? 'Hub Owner' : `${me.permissions.length} permissions`}
      navItems={ADMIN_NAV_ITEMS}
      activeNavId={section}
      onSelectNav={selectSection}
      isDark={isDark}
      onToggleTheme={onToggleTheme}
      headerAction={
        <button
          type="button"
          onClick={() => void refreshCoreData()}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#C8C2BC] dark:hover:bg-[#222228]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      }
    >
      {notice && (
        <div
          role="status"
          className={`mb-5 rounded-xl border px-4 py-3 text-sm ${
            notice.ok
              ? 'border-emerald-500/25 bg-emerald-500/8 text-emerald-800 dark:text-emerald-300'
              : 'border-red-500/25 bg-red-500/8 text-red-700 dark:text-red-300'
          }`}
        >
          {notice.text}
        </div>
      )}

      {revealedInviteUrl && (
        <div className="mb-5 rounded-2xl border border-[#E25303]/30 bg-[#E25303]/[0.06] p-4 dark:border-[#E47735]/35 dark:bg-[#C65A24]/12">
          <div className="text-xs font-semibold text-[#C74602] dark:text-[#F09A5A]">
            One-time private invitation link (copy now — plaintext tokens are never stored)
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-lg border border-slate-900/10 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-[#302A27] dark:bg-[#111114] dark:text-[#F5F3F1]">
              {revealedInviteUrl}
            </code>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(revealedInviteUrl);
                showNotice(true, 'Private invitation link copied to clipboard.');
              }}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#E25303] px-3 text-xs font-semibold text-white hover:bg-[#C74602]"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copy Link</span>
            </button>
            <button
              type="button"
              onClick={() => setRevealedInviteUrl(null)}
              className="inline-flex h-9 items-center rounded-lg border border-slate-900/12 px-3 text-xs font-medium text-slate-700 hover:bg-white dark:border-[#302A27] dark:text-[#C8C2BC]"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* 1. OVERVIEW */}
      {section === 'overview' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950 dark:text-[#F5F3F1]">
                Partnerships Overview
              </h1>
              <p className="mt-1 text-sm text-slate-600 dark:text-[#A5A09B]">
                Live database metrics across invitations, negotiations, agreements, and active collaborations.
              </p>
            </div>
            {hasPerm('partnerships.invitations.create') && (
              <button
                type="button"
                onClick={() => {
                  setSection('invitations');
                  setShowCreateInvite(true);
                }}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#E25303] px-4 text-sm font-semibold text-white hover:bg-[#C74602]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>New Invitation</span>
              </button>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {label: 'Total Invitations', value: metrics?.totalInvitations ?? 0},
              {label: 'Active Partnerships', value: metrics?.activePartnerships ?? 0},
              {label: 'Pending Reviews', value: metrics?.pendingReviews ?? 0},
              {label: 'Open Negotiations', value: metrics?.openNegotiationItems ?? 0},
              {label: 'Pending Agreements', value: metrics?.pendingAgreements ?? 0},
              {label: 'Organizations', value: metrics?.totalOrganizations ?? 0},
              {label: 'Expired Links', value: metrics?.expiredInvitations ?? 0},
              {label: 'Revoked Links', value: metrics?.revokedInvitations ?? 0},
            ].map((card) => (
              <div
                key={card.label}
                className="rounded-2xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#141418]"
              >
                <div className="text-xs font-medium text-slate-500 dark:text-[#A5A09B]">
                  {card.label}
                </div>
                <div className="mt-2 font-display text-2xl font-bold text-slate-950 tabular-nums dark:text-[#F5F3F1]">
                  {card.value}
                </div>
              </div>
            ))}
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#141418]">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                  Recent Invitations
                </h2>
                <button
                  type="button"
                  onClick={() => selectSection('invitations')}
                  className="text-xs font-medium text-[#C74602] hover:underline dark:text-[#F09A5A]"
                >
                  View all
                </button>
              </div>
              <div className="mt-3 divide-y divide-slate-900/8 dark:divide-[#302A27]">
                {invitations.length === 0 ? (
                  <p className="py-6 text-sm text-slate-500 dark:text-[#A5A09B]">
                    No partnership invitations created yet.
                  </p>
                ) : (
                  invitations.slice(0, 5).map((inv) => (
                    <div key={inv.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                      <div className="min-w-0">
                        <div className="truncate font-medium text-slate-950 dark:text-[#F5F3F1]">
                          {inv.organizationName}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-[#A5A09B]">
                          {inv.orgTypeName} · {getOrgSizeLabel(inv.orgSize)}
                        </div>
                      </div>
                      <span className={`shrink-0 text-xs font-medium capitalize ${statusColorClass(inv.status)}`}>
                        {inv.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#141418]">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                  Recent Activity
                </h2>
                <button
                  type="button"
                  onClick={() => selectSection('activity')}
                  className="text-xs font-medium text-[#C74602] hover:underline dark:text-[#F09A5A]"
                >
                  Full log
                </button>
              </div>
              <div className="mt-3 divide-y divide-slate-900/8 dark:divide-[#302A27]">
                {auditLogs.length === 0 ? (
                  <p className="py-6 text-sm text-slate-500 dark:text-[#A5A09B]">
                    Audit events will appear here as actions occur.
                  </p>
                ) : (
                  auditLogs.slice(0, 5).map((log) => (
                    <div key={log.id} className="py-3 text-xs">
                      <div className="text-slate-800 dark:text-[#E5E0DB]">{log.summary}</div>
                      <div className="mt-0.5 text-slate-500 tabular-nums dark:text-[#78726E]">
                        {log.actorName} · {formatShortDate(log.createdAtIso)}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. PARTNERS & 9. ACTIVE */}
      {(section === 'partners' || section === 'active') && (
        <div className="space-y-6">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-[#F5F3F1]">
              {section === 'partners' ? 'Partners' : 'Active Partnerships'}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-[#A5A09B]">
              Approved partnerships that completed explicit Maple approval and both party acceptances.
            </p>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-900/10 bg-white dark:border-[#302A27] dark:bg-[#141418]">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="border-b border-slate-900/8 text-xs text-slate-500 dark:border-[#302A27] dark:text-[#A5A09B]">
                <tr>
                  <th className="px-5 py-3 font-medium">Organization</th>
                  <th className="px-5 py-3 font-medium">Type / Size</th>
                  <th className="px-5 py-3 font-medium">Level</th>
                  <th className="px-5 py-3 font-medium">Agreement Ref</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Started</th>
                  <th className="px-5 py-3 text-right font-medium">Workspace</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/8 dark:divide-[#302A27]">
                {activeList.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-sm text-slate-500 dark:text-[#A5A09B]">
                      No active partnerships yet. Partnerships activate only after Maple approval and agreement completion.
                    </td>
                  </tr>
                ) : (
                  activeList.map((ap) => (
                    <tr key={ap.id}>
                      <td className="px-5 py-3.5 font-medium text-slate-950 dark:text-[#F5F3F1]">
                        {ap.organizationName}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                        {orgTypeName(ap.orgTypeSlug)} · {getOrgSizeLabel(ap.orgSize)}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-700 dark:text-[#D5CFC9]">
                        {getPartnershipLevelLabel(ap.partnershipLevel)}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-600 tabular-nums dark:text-[#A5A09B]">
                        {ap.agreementRef || '—'}
                      </td>
                      <td className={`px-5 py-3.5 text-xs font-medium capitalize ${statusColorClass(ap.status)}`}>
                        {ap.status}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-600 tabular-nums dark:text-[#A5A09B]">
                        {ap.startDate}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => void inspectOrgWorkspace(ap.organizationId)}
                          className="text-xs font-semibold text-[#C74602] hover:underline dark:text-[#F09A5A]"
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {inspectedWorkspace && (
            <div className="rounded-2xl border border-slate-900/10 bg-white p-6 dark:border-[#302A27] dark:bg-[#141418]">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-950 dark:text-[#F5F3F1]">
                    {inspectedWorkspace.organization.name} — Workspace Snapshot
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                    {getOrgSizeLabel(inspectedWorkspace.organization.orgSize)} ·{' '}
                    {getPartnershipLevelLabel(inspectedWorkspace.organization.partnershipLevel)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedWorkspace(null)}
                  className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  Close
                </button>
              </div>
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div>
                  <h3 className="text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                    Deliverables ({inspectedWorkspace.deliverables.length})
                  </h3>
                  <ul className="mt-2 space-y-1.5 text-xs">
                    {inspectedWorkspace.deliverables.map((d) => (
                      <li key={d.id} className="flex items-center justify-between border-b border-slate-900/6 py-1.5 dark:border-[#302A27]">
                        <span>{d.title}</span>
                        <span className={statusColorClass(d.status)}>{d.status.replace(/_/g, ' ')}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                    Documents ({inspectedWorkspace.documents.length})
                  </h3>
                  <ul className="mt-2 space-y-1.5 text-xs">
                    {inspectedWorkspace.documents.map((doc) => (
                      <li key={doc.id} className="flex items-center justify-between border-b border-slate-900/6 py-1.5 dark:border-[#302A27]">
                        <span>{doc.title}</span>
                        <span className="text-slate-500 capitalize">{doc.visibility}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. INVITATIONS */}
      {section === 'invitations' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-[#F5F3F1]">
                Private Invitations
              </h1>
              <p className="mt-1 text-sm text-slate-600 dark:text-[#A5A09B]">
                Issue cryptographically hashed, time-limited invitation links tailored by organization type, size, and level.
              </p>
            </div>
            {hasPerm('partnerships.invitations.create') && (
              <button
                type="button"
                onClick={() => setShowCreateInvite((v) => !v)}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#E25303] px-4 text-sm font-semibold text-white hover:bg-[#C74602]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{showCreateInvite ? 'Close Form' : 'Create Invitation'}</span>
              </button>
            )}
          </div>

          {showCreateInvite && (
            <div className="rounded-2xl border border-slate-900/10 bg-white p-6 dark:border-[#302A27] dark:bg-[#141418]">
              <h2 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                Create Tailored Partnership Invitation
              </h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                    Organization Name *
                  </label>
                  <input
                    value={inviteDraft.organizationName}
                    onChange={(e) => setInviteDraft((d) => ({...d, organizationName: e.target.value}))}
                    placeholder="e.g. Horizon Network"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                    Organization Type
                  </label>
                  <select
                    value={inviteDraft.orgTypeSlug}
                    onChange={(e) => setInviteDraft((d) => ({...d, orgTypeSlug: e.target.value}))}
                    className={inputClass}
                  >
                    {orgTypes
                      .filter((ot) => ot.isEnabled)
                      .map((ot) => (
                        <option key={ot.slug} value={ot.slug}>
                          {ot.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                    Organization Size
                  </label>
                  <select
                    value={inviteDraft.orgSize}
                    onChange={(e) =>
                      setInviteDraft((d) => ({...d, orgSize: e.target.value as PartnershipOrgSize}))
                    }
                    className={inputClass}
                  >
                    {PARTNERSHIP_ORG_SIZES.map((sz) => (
                      <option key={sz.id} value={sz.id}>
                        {sz.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                    Partnership Level (internal)
                  </label>
                  <select
                    value={inviteDraft.partnershipLevel}
                    onChange={(e) =>
                      setInviteDraft((d) => ({
                        ...d,
                        partnershipLevel: e.target.value as PartnershipLevel,
                      }))
                    }
                    className={inputClass}
                  >
                    {PARTNERSHIP_LEVELS.map((lvl) => (
                      <option key={lvl.id} value={lvl.id}>
                        {lvl.label}
                        {lvl.inviteOnly ? ' (Invite-Only)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                    Form Template
                  </label>
                  <select
                    value={inviteDraft.formTemplateId}
                    onChange={(e) => setInviteDraft((d) => ({...d, formTemplateId: e.target.value}))}
                    className={inputClass}
                  >
                    <option value="">Auto-match by organization type</option>
                    {formTemplates.map((ft) => (
                      <option key={ft.id} value={ft.id}>
                        {ft.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                    Proposal Template
                  </label>
                  <select
                    value={inviteDraft.proposalTemplateId}
                    onChange={(e) =>
                      setInviteDraft((d) => ({...d, proposalTemplateId: e.target.value}))
                    }
                    className={inputClass}
                  >
                    <option value="">Auto-match by organization type</option>
                    {proposalTemplates.map((pt) => (
                      <option key={pt.id} value={pt.id}>
                        {pt.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                    Representative Name
                  </label>
                  <input
                    value={inviteDraft.representativeName}
                    onChange={(e) => setInviteDraft((d) => ({...d, representativeName: e.target.value}))}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                    Representative Email
                  </label>
                  <input
                    value={inviteDraft.representativeEmail}
                    onChange={(e) => setInviteDraft((d) => ({...d, representativeEmail: e.target.value}))}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                    Link Expiry (days)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={inviteDraft.expiresInDays}
                    onChange={(e) =>
                      setInviteDraft((d) => ({...d, expiresInDays: Number(e.target.value)}))
                    }
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                    Custom Proposal Title (optional)
                  </label>
                  <input
                    value={inviteDraft.proposalTitle}
                    onChange={(e) => setInviteDraft((d) => ({...d, proposalTitle: e.target.value}))}
                    placeholder="Defaults to selected template name"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                    Website URL
                  </label>
                  <input
                    value={inviteDraft.websiteUrl}
                    onChange={(e) => setInviteDraft((d) => ({...d, websiteUrl: e.target.value}))}
                    placeholder="https://"
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-5 text-xs text-slate-700 dark:text-[#C8C2BC]">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={inviteDraft.manualClassificationOverride}
                    onChange={(e) =>
                      setInviteDraft((d) => ({
                        ...d,
                        manualClassificationOverride: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 accent-[#E25303]"
                  />
                  <span>Manual classification override</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={inviteDraft.exclusivityEnabled}
                    onChange={(e) =>
                      setInviteDraft((d) => ({...d, exclusivityEnabled: e.target.checked}))
                    }
                    className="h-4 w-4 accent-[#E25303]"
                  />
                  <span>Enable exclusivity (off by default)</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={inviteDraft.brandAuthorizationRequired}
                    onChange={(e) =>
                      setInviteDraft((d) => ({...d, brandAuthorizationRequired: e.target.checked}))
                    }
                    className="h-4 w-4 accent-[#E25303]"
                  />
                  <span>Require written brand authorization</span>
                </label>
              </div>

              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateInvite(false)}
                  className="inline-flex h-9 items-center rounded-xl border border-slate-900/12 px-4 text-xs font-semibold text-slate-700 dark:border-[#302A27] dark:text-[#C8C2BC]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving || !inviteDraft.organizationName.trim()}
                  onClick={() => void handleCreateInvitation()}
                  className="inline-flex h-9 items-center rounded-xl bg-[#E25303] px-5 text-xs font-semibold text-white hover:bg-[#C74602] disabled:opacity-50"
                >
                  {saving ? 'Generating…' : 'Generate Private Invitation'}
                </button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-2xl border border-slate-900/10 bg-white dark:border-[#302A27] dark:bg-[#141418]">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="border-b border-slate-900/8 text-xs text-slate-500 dark:border-[#302A27] dark:text-[#A5A09B]">
                <tr>
                  <th className="px-4 py-3 font-medium">Ref / Organization</th>
                  <th className="px-4 py-3 font-medium">Classification</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Proposal</th>
                  <th className="px-4 py-3 font-medium">Expires</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/8 dark:divide-[#302A27]">
                {invitations.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-sm text-slate-500 dark:text-[#A5A09B]">
                      No invitations created yet.
                    </td>
                  </tr>
                ) : (
                  invitations.map((inv) => (
                    <tr key={inv.id}>
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-slate-950 dark:text-[#F5F3F1]">
                          {inv.organizationName}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-[#78726E]">
                          {inv.referenceCode} · {inv.tokenHint}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                        <div>
                          {inv.orgTypeName} · {getOrgSizeLabel(inv.orgSize)}
                        </div>
                        <div>{getPartnershipLevelLabel(inv.partnershipLevel)}</div>
                      </td>
                      <td className={`px-4 py-3.5 text-xs font-medium capitalize ${statusColorClass(inv.status)}`}>
                        {inv.status.replace(/_/g, ' ')}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                        <span className="font-mono tabular-nums">v{inv.proposalVersion}</span>
                        <span> · </span>
                        <span className="capitalize">{inv.proposalStatus?.replace(/_/g, ' ') ?? '—'}</span>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 tabular-nums dark:text-[#A5A09B]">
                        {formatShortDate(inv.expiresAtIso)}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="flex flex-wrap justify-end gap-2 text-xs">
                          {hasPerm('partnerships.approve') &&
                            inv.partnerAcceptedAtIso &&
                            !inv.mapleApprovedAtIso &&
                            inv.status !== 'revoked' && (
                              <button
                                type="button"
                                onClick={() => void handleInvitationAction(inv.id, 'approve')}
                                className="font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                              >
                                Approve
                              </button>
                            )}
                          {hasPerm('partnerships.approve') &&
                            !inv.mapleApprovedAtIso &&
                            inv.status !== 'rejected' &&
                            inv.status !== 'revoked' && (
                              <button
                                type="button"
                                onClick={() => void handleInvitationAction(inv.id, 'reject')}
                                className="font-medium text-red-600 hover:underline dark:text-red-400"
                              >
                                Reject
                              </button>
                            )}
                          {hasPerm('partnerships.invitations.manage') && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleInvitationAction(inv.id, 'extend')}
                                className="font-medium text-slate-700 hover:underline dark:text-[#D5CFC9]"
                              >
                                +14d
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleInvitationAction(inv.id, 'regenerate')}
                                className="font-medium text-[#C74602] hover:underline dark:text-[#F09A5A]"
                              >
                                New Link
                              </button>
                              {inv.status !== 'revoked' && (
                                <button
                                  type="button"
                                  onClick={() => void handleInvitationAction(inv.id, 'revoke')}
                                  className="font-medium text-red-600 hover:underline dark:text-red-400"
                                >
                                  Revoke
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. ORGANIZATIONS */}
      {section === 'organizations' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-[#F5F3F1]">
                Organizations
              </h1>
              <p className="mt-1 text-sm text-slate-600 dark:text-[#A5A09B]">
                Independent classification across organization type, size, and internal partnership level.
              </p>
            </div>
            <input
              value={orgSearch}
              onChange={(e) => setOrgSearch(e.target.value)}
              placeholder="Search organizations…"
              className={`${inputClass} max-w-xs`}
            />
          </div>

          {editingOrg && (
            <div className="rounded-2xl border border-slate-900/10 bg-white p-6 dark:border-[#302A27] dark:bg-[#141418]">
              <h2 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                Edit Classification — {editingOrg.name}
              </h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                    Organization Type
                  </label>
                  <select
                    value={editingOrg.orgTypeSlug}
                    onChange={(e) => setEditingOrg({...editingOrg, orgTypeSlug: e.target.value})}
                    className={inputClass}
                  >
                    {orgTypes.map((ot) => (
                      <option key={ot.slug} value={ot.slug}>
                        {ot.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                    Organization Size
                  </label>
                  <select
                    value={editingOrg.orgSize}
                    onChange={(e) =>
                      setEditingOrg({...editingOrg, orgSize: e.target.value as PartnershipOrgSize})
                    }
                    className={inputClass}
                  >
                    {PARTNERSHIP_ORG_SIZES.map((sz) => (
                      <option key={sz.id} value={sz.id}>
                        {sz.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                    Partnership Level
                  </label>
                  <select
                    value={editingOrg.partnershipLevel}
                    onChange={(e) =>
                      setEditingOrg({
                        ...editingOrg,
                        partnershipLevel: e.target.value as PartnershipLevel,
                      })
                    }
                    className={inputClass}
                  >
                    {PARTNERSHIP_LEVELS.map((lvl) => (
                      <option key={lvl.id} value={lvl.id}>
                        {lvl.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                    Internal Notes
                  </label>
                  <textarea
                    rows={2}
                    value={editingOrg.internalNotes}
                    onChange={(e) => setEditingOrg({...editingOrg, internalNotes: e.target.value})}
                    className={inputClass}
                  />
                </div>
              </div>
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingOrg(null)}
                  className="inline-flex h-9 items-center rounded-xl border border-slate-900/12 px-4 text-xs font-semibold text-slate-700 dark:border-[#302A27] dark:text-[#C8C2BC]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveOrg()}
                  className="inline-flex h-9 items-center rounded-xl bg-[#E25303] px-4 text-xs font-semibold text-white hover:bg-[#C74602]"
                >
                  Save Changes
                </button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-2xl border border-slate-900/10 bg-white dark:border-[#302A27] dark:bg-[#141418]">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="border-b border-slate-900/8 text-xs text-slate-500 dark:border-[#302A27] dark:text-[#A5A09B]">
                <tr>
                  <th className="px-5 py-3 font-medium">Organization</th>
                  <th className="px-5 py-3 font-medium">Type</th>
                  <th className="px-5 py-3 font-medium">Size</th>
                  <th className="px-5 py-3 font-medium">Level</th>
                  <th className="px-5 py-3 font-medium">Representative</th>
                  <th className="px-5 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/8 dark:divide-[#302A27]">
                {filteredOrgs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-sm text-slate-500 dark:text-[#A5A09B]">
                      No organizations found.
                    </td>
                  </tr>
                ) : (
                  filteredOrgs.map((org) => (
                    <tr key={org.id}>
                      <td className="px-5 py-3.5 font-medium text-slate-950 dark:text-[#F5F3F1]">
                        {org.name}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                        {orgTypeName(org.orgTypeSlug)}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                        {getOrgSizeLabel(org.orgSize)}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-700 dark:text-[#D5CFC9]">
                        {getPartnershipLevelLabel(org.partnershipLevel)}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                        {org.representativeName || '—'}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {hasPerm('partnerships.invitations.manage') && (
                          <button
                            type="button"
                            onClick={() => setEditingOrg(org)}
                            className="text-xs font-semibold text-[#C74602] hover:underline dark:text-[#F09A5A]"
                          >
                            Edit
                          </button>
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

      {/* 5. PROPOSALS */}
      {section === 'proposals' &&
        (editingProposal ? (
          <ProposalBuilderEditor
            referenceCode={editingProposal.referenceCode}
            currentVersion={editingProposal.currentVersion}
            status={editingProposal.status}
            initialTitle={editingProposal.title}
            initialSubtitle={editingProposal.subtitle}
            initialSections={editingProposal.sections}
            initialTerms={editingProposal.mapleFirstTerms}
            versions={editingProposalVersions}
            saving={saving}
            onSaveRevision={handleSaveProposalRevision}
            onCancel={() => setEditingProposal(null)}
          />
        ) : (
          <div className="space-y-6">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-[#F5F3F1]">
                Proposals
              </h1>
              <p className="mt-1 text-sm text-slate-600 dark:text-[#A5A09B]">
                Customize sections, toggle governance clauses, and maintain immutable revision histories per partner.
              </p>
            </div>
            <div className="overflow-x-auto rounded-2xl border border-slate-900/10 bg-white dark:border-[#302A27] dark:bg-[#141418]">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead className="border-b border-slate-900/8 text-xs text-slate-500 dark:border-[#302A27] dark:text-[#A5A09B]">
                  <tr>
                    <th className="px-5 py-3 font-medium">Title / Organization</th>
                    <th className="px-5 py-3 font-medium">Ref</th>
                    <th className="px-5 py-3 font-medium">Version</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium">Updated</th>
                    <th className="px-5 py-3 text-right font-medium">Builder</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900/8 dark:divide-[#302A27]">
                  {proposals.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-10 text-center text-sm text-slate-500 dark:text-[#A5A09B]">
                        Proposals are automatically generated when you create a private invitation.
                      </td>
                    </tr>
                  ) : (
                    proposals.map((p) => (
                      <tr key={p.id}>
                        <td className="px-5 py-3.5">
                          <div className="font-medium text-slate-950 dark:text-[#F5F3F1]">{p.title}</div>
                          <div className="text-xs text-slate-500 dark:text-[#A5A09B]">
                            {p.organizationName} · {orgTypeName(p.orgTypeSlug)}
                          </div>
                        </td>
                        <td className="px-5 py-3.5 font-mono text-xs text-slate-600 tabular-nums dark:text-[#A5A09B]">
                          {p.referenceCode}
                        </td>
                        <td className="px-5 py-3.5 font-mono text-xs text-slate-700 tabular-nums dark:text-[#D5CFC9]">
                          v{p.currentVersion}
                        </td>
                        <td className={`px-5 py-3.5 text-xs font-medium capitalize ${statusColorClass(p.status)}`}>
                          {p.status.replace(/_/g, ' ')}
                        </td>
                        <td className="px-5 py-3.5 text-xs text-slate-500 tabular-nums dark:text-[#A5A09B]">
                          {formatShortDate(p.updatedAtIso)}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => void openProposalEditor(p)}
                            className="text-xs font-semibold text-[#C74602] hover:underline dark:text-[#F09A5A]"
                          >
                            Open Builder
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ))}

      {/* 6. FORM TEMPLATES */}
      {section === 'form_templates' &&
        (editingFormTemplate ? (
          <FormTemplateEditor
            initial={editingFormTemplate}
            orgTypes={orgTypes}
            saving={saving}
            onSave={handleSaveFormTemplate}
            onCancel={() => setEditingFormTemplate(null)}
          />
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-[#F5F3F1]">
                  Form Templates
                </h1>
                <p className="mt-1 text-sm text-slate-600 dark:text-[#A5A09B]">
                  Build reusable intake questionnaires with conditional visibility rules across 9 field types.
                </p>
              </div>
              {hasPerm('partnerships.proposals.edit') && (
                <button
                  type="button"
                  onClick={() =>
                    setEditingFormTemplate({
                      name: '',
                      description: '',
                      orgTypes: ['minecraft_server'],
                      orgSizes: ['small', 'medium'],
                      fields: [
                        {
                          id: `fld_${Date.now()}`,
                          key: 'org_summary',
                          label: 'Organization Summary',
                          type: 'long_text',
                          required: true,
                          sortOrder: 10,
                        },
                      ],
                      isActive: true,
                    })
                  }
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#E25303] px-4 text-sm font-semibold text-white hover:bg-[#C74602]"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>New Template</span>
                </button>
              )}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {formTemplates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#141418]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="font-display text-base font-semibold text-slate-950 dark:text-[#F5F3F1]">
                        {tpl.name}
                      </h2>
                      <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-[#A5A09B]">
                        {tpl.fields.length} fields
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600 dark:text-[#A5A09B]">{tpl.description}</p>
                    <div className="mt-3 text-[11px] text-slate-500 dark:text-[#78726E]">
                      Types: {tpl.orgTypes.map(orgTypeName).join(', ') || 'Any'}
                    </div>
                  </div>
                  <div className="mt-4 flex justify-end border-t border-slate-900/8 pt-3 dark:border-[#302A27]">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingFormTemplate({
                          id: tpl.id,
                          name: tpl.name,
                          description: tpl.description,
                          orgTypes: tpl.orgTypes,
                          orgSizes: tpl.orgSizes,
                          fields: tpl.fields,
                          isActive: tpl.isActive,
                        })
                      }
                      className="text-xs font-semibold text-[#C74602] hover:underline dark:text-[#F09A5A]"
                    >
                      Edit & Preview
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}

      {/* 7. NEGOTIATIONS */}
      {section === 'negotiations' && (
        <div className="space-y-6">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-[#F5F3F1]">
              Negotiations
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-[#A5A09B]">
              Review partner clause questions and modification requests, then respond formally.
            </p>
          </div>
          <div className="space-y-3">
            {negotiations.length === 0 ? (
              <div className="rounded-2xl border border-slate-900/10 bg-white p-8 text-center text-sm text-slate-500 dark:border-[#302A27] dark:bg-[#141418] dark:text-[#A5A09B]">
                No negotiation threads yet.
              </div>
            ) : (
              negotiations.map((neg) => (
                <div
                  key={neg.id}
                  className="rounded-2xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#141418]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-baseline gap-2 text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                      <span>{neg.organizationName}</span>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span className="font-mono text-xs font-normal text-slate-500 tabular-nums dark:text-[#A5A09B]">
                        {neg.referenceCode}
                      </span>
                    </div>
                    <span className={`text-xs font-medium capitalize ${statusColorClass(neg.resolutionStatus === 'open' ? 'negotiating' : neg.resolutionStatus)}`}>
                      {neg.resolutionStatus}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-[#A5A09B]">
                    {neg.senderName} ({neg.senderSide}) · {neg.entryType.replace(/_/g, ' ')}
                    {neg.sectionKey ? ` · Section: ${neg.sectionKey}` : ''} · {formatShortDate(neg.createdAtIso)}
                  </div>
                  {neg.subject && (
                    <div className="mt-2 text-xs font-semibold text-slate-800 dark:text-[#E5E0DB]">
                      {neg.subject}
                    </div>
                  )}
                  <p className="mt-1.5 whitespace-pre-line text-sm text-slate-700 dark:text-[#D5CFC9]">
                    {neg.body}
                  </p>

                  {neg.senderSide === 'partner' &&
                    neg.resolutionStatus === 'open' &&
                    hasPerm('partnerships.submissions.review') && (
                      <div className="mt-4 border-t border-slate-900/8 pt-3 dark:border-[#302A27]">
                        {replyNegId === neg.id ? (
                          <div className="space-y-3">
                            <div className="flex flex-wrap gap-2">
                              {(['accepted', 'clarified', 'rejected'] as const).map((st) => (
                                <button
                                  key={st}
                                  type="button"
                                  onClick={() => setReplyNegStatus(st)}
                                  className={`rounded-lg border px-3 py-1 text-xs font-medium capitalize ${
                                    replyNegStatus === st
                                      ? 'border-[#E25303] bg-[#E25303]/10 text-[#C74602] dark:text-[#F09A5A]'
                                      : 'border-slate-900/12 text-slate-600 dark:border-[#302A27] dark:text-[#A5A09B]'
                                  }`}
                                >
                                  {st}
                                </button>
                              ))}
                            </div>
                            <textarea
                              rows={3}
                              value={replyNegBody}
                              onChange={(e) => setReplyNegBody(e.target.value)}
                              placeholder="Write Maple’s response to this clause request…"
                              className={inputClass}
                            />
                            <div className="flex gap-2">
                              <button
                                type="button"
                                disabled={saving || !replyNegBody.trim()}
                                onClick={() => void handleRespondNegotiation(neg)}
                                className="inline-flex h-8 items-center rounded-lg bg-[#E25303] px-3 text-xs font-semibold text-white hover:bg-[#C74602]"
                              >
                                Send Response
                              </button>
                              <button
                                type="button"
                                onClick={() => setReplyNegId(null)}
                                className="inline-flex h-8 items-center rounded-lg border border-slate-900/12 px-3 text-xs font-medium text-slate-600 dark:border-[#302A27] dark:text-[#A5A09B]"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setReplyNegId(neg.id)}
                            className="text-xs font-semibold text-[#C74602] hover:underline dark:text-[#F09A5A]"
                          >
                            Respond to request
                          </button>
                        )}
                      </div>
                    )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 8. AGREEMENTS */}
      {section === 'agreements' && (
        <div className="space-y-6">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-[#F5F3F1]">
              Formal Agreements
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-[#A5A09B]">
              A partnership activates only when both the partner and an authorized Maple administrator accept the finalized agreement.
            </p>
          </div>
          <div className="space-y-4">
            {agreements.length === 0 ? (
              <div className="rounded-2xl border border-slate-900/10 bg-white p-8 text-center text-sm text-slate-500 dark:border-[#302A27] dark:bg-[#141418] dark:text-[#A5A09B]">
                No agreements prepared yet. Approve a partner-accepted proposal in Invitations to prepare an agreement.
              </div>
            ) : (
              agreements.map((agr) => {
                const mapleAccepted = agr.acceptances.some((a) => a.partyRole === 'maple');
                const partnerAccepted = agr.acceptances.some((a) => a.partyRole === 'partner');
                return (
                  <div
                    key={agr.id}
                    className="rounded-2xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#141418]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="font-mono text-xs text-slate-500 tabular-nums dark:text-[#A5A09B]">
                          {agr.referenceCode} · Proposal v{agr.proposalVersion}
                        </div>
                        <h2 className="mt-0.5 font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                          {agr.title} — {agr.organizationName}
                        </h2>
                      </div>
                      <span className={`text-xs font-medium capitalize ${statusColorClass(agr.status)}`}>
                        {agr.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600 dark:text-[#A5A09B]">
                      <span>Partner acceptance: {partnerAccepted ? 'Recorded' : 'Pending'}</span>
                      <span>Maple acceptance: {mapleAccepted ? 'Recorded' : 'Pending'}</span>
                      <span>Notice period: {agr.terminationNoticeDays} days</span>
                    </div>
                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-900/8 pt-3 dark:border-[#302A27]">
                      <button
                        type="button"
                        onClick={() =>
                          downloadTextFile(
                            `${agr.referenceCode}.txt`,
                            `${agr.title}\nReference: ${agr.referenceCode}\nOrganization: ${agr.organizationName}\n\n${agr.termsBody}`,
                          )
                        }
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-900/12 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-[#302A27] dark:text-[#C8C2BC] dark:hover:bg-white/[0.05]"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Download Copy</span>
                      </button>
                      {!mapleAccepted && hasPerm('partnerships.agreements.manage') && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleMapleAcceptAgreement(agr.id)}
                          className="inline-flex h-8 items-center rounded-lg bg-[#E25303] px-3 text-xs font-semibold text-white hover:bg-[#C74602]"
                        >
                          Record Maple Acceptance
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 10. DELIVERABLES */}
      {section === 'deliverables' && (
        <div className="space-y-6">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-[#F5F3F1]">
              Deliverables
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-[#A5A09B]">
              Track Maple, partner, and shared commitments across every active collaboration.
            </p>
          </div>
          {hasPerm('partnerships.active.manage') && organizations.length > 0 && (
            <div className="grid gap-3 rounded-2xl border border-slate-900/10 bg-white p-5 sm:grid-cols-4 dark:border-[#302A27] dark:bg-[#141418]">
              <select
                value={delivDraft.organizationId}
                onChange={(e) => setDelivDraft((d) => ({...d, organizationId: e.target.value}))}
                className={inputClass}
              >
                <option value="">Select organization…</option>
                {organizations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
              <select
                value={delivDraft.ownerSide}
                onChange={(e) =>
                  setDelivDraft((d) => ({
                    ...d,
                    ownerSide: e.target.value as 'maple' | 'partner' | 'shared',
                  }))
                }
                className={inputClass}
              >
                <option value="partner">Partner owns</option>
                <option value="maple">Maple owns</option>
                <option value="shared">Shared</option>
              </select>
              <input
                value={delivDraft.title}
                onChange={(e) => setDelivDraft((d) => ({...d, title: e.target.value}))}
                placeholder="Deliverable title"
                className={inputClass}
              />
              <div className="flex gap-2">
                <input
                  type="date"
                  value={delivDraft.dueDate}
                  onChange={(e) => setDelivDraft((d) => ({...d, dueDate: e.target.value}))}
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={() => void handleCreateDeliverable()}
                  className="shrink-0 rounded-xl bg-[#E25303] px-4 text-xs font-semibold text-white hover:bg-[#C74602]"
                >
                  Add
                </button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-2xl border border-slate-900/10 bg-white dark:border-[#302A27] dark:bg-[#141418]">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="border-b border-slate-900/8 text-xs text-slate-500 dark:border-[#302A27] dark:text-[#A5A09B]">
                <tr>
                  <th className="px-5 py-3 font-medium">Deliverable</th>
                  <th className="px-5 py-3 font-medium">Organization</th>
                  <th className="px-5 py-3 font-medium">Owner</th>
                  <th className="px-5 py-3 font-medium">Due</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/8 dark:divide-[#302A27]">
                {deliverables.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-sm text-slate-500 dark:text-[#A5A09B]">
                      No deliverables assigned yet.
                    </td>
                  </tr>
                ) : (
                  deliverables.map((d) => (
                    <tr key={d.id}>
                      <td className="px-5 py-3.5 font-medium text-slate-950 dark:text-[#F5F3F1]">{d.title}</td>
                      <td className="px-5 py-3.5 text-xs text-slate-600 dark:text-[#A5A09B]">{d.organizationName}</td>
                      <td className="px-5 py-3.5 text-xs capitalize text-slate-600 dark:text-[#A5A09B]">{d.ownerSide}</td>
                      <td className="px-5 py-3.5 text-xs font-mono tabular-nums text-slate-600 dark:text-[#A5A09B]">
                        {d.dueDate || '—'}
                      </td>
                      <td className="px-5 py-3.5">
                        <select
                          value={d.status}
                          disabled={!hasPerm('partnerships.active.manage')}
                          onChange={(e) => void handleUpdateDeliverableStatus(d.id, e.target.value)}
                          className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1 text-xs dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
                        >
                          <option value="pending">Pending</option>
                          <option value="in_progress">In Progress</option>
                          <option value="submitted">Submitted</option>
                          <option value="completed">Completed</option>
                          <option value="blocked">Blocked</option>
                        </select>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 11. DOCUMENTS */}
      {section === 'documents' && (
        <div className="space-y-6">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-[#F5F3F1]">
              Documents
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-[#A5A09B]">
              Store shared partner briefs and confidential internal documents with strict permission gating.
            </p>
          </div>
          {hasPerm('partnerships.active.manage') && organizations.length > 0 && (
            <div className="grid gap-3 rounded-2xl border border-slate-900/10 bg-white p-5 sm:grid-cols-4 dark:border-[#302A27] dark:bg-[#141418]">
              <select
                value={docDraft.organizationId}
                onChange={(e) => setDocDraft((d) => ({...d, organizationId: e.target.value}))}
                className={inputClass}
              >
                <option value="">Select organization…</option>
                {organizations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
              <input
                value={docDraft.title}
                onChange={(e) => setDocDraft((d) => ({...d, title: e.target.value}))}
                placeholder="Document title"
                className={inputClass}
              />
              <select
                value={docDraft.visibility}
                onChange={(e) =>
                  setDocDraft((d) => ({...d, visibility: e.target.value as 'shared' | 'confidential'}))
                }
                className={inputClass}
              >
                <option value="shared">Shared with partner</option>
                {hasPerm('partnerships.documents.confidential') && (
                  <option value="confidential">Confidential (Maple only)</option>
                )}
              </select>
              <div className="flex items-center gap-2">
                <label className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-900/14 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-[#302A27] dark:text-[#C8C2BC]">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="truncate">{docDraft.file ? docDraft.file.name : 'Choose File'}</span>
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.csv,.docx"
                    className="sr-only"
                    onChange={(e) => setDocDraft((d) => ({...d, file: e.target.files?.[0] ?? null}))}
                  />
                </label>
                <button
                  type="button"
                  disabled={saving || !docDraft.organizationId || !docDraft.file}
                  onClick={() => void handleUploadDocument()}
                  className="h-10 shrink-0 rounded-xl bg-[#E25303] px-4 text-xs font-semibold text-white hover:bg-[#C74602] disabled:opacity-50"
                >
                  Upload
                </button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-2xl border border-slate-900/10 bg-white dark:border-[#302A27] dark:bg-[#141418]">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="border-b border-slate-900/8 text-xs text-slate-500 dark:border-[#302A27] dark:text-[#A5A09B]">
                <tr>
                  <th className="px-5 py-3 font-medium">Title / File</th>
                  <th className="px-5 py-3 font-medium">Organization</th>
                  <th className="px-5 py-3 font-medium">Visibility</th>
                  <th className="px-5 py-3 font-medium">Size</th>
                  <th className="px-5 py-3 text-right font-medium">Download</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/8 dark:divide-[#302A27]">
                {documents.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-sm text-slate-500 dark:text-[#A5A09B]">
                      No documents uploaded yet.
                    </td>
                  </tr>
                ) : (
                  documents.map((doc) => (
                    <tr key={doc.id}>
                      <td className="px-5 py-3.5">
                        <div className="font-medium text-slate-950 dark:text-[#F5F3F1]">{doc.title}</div>
                        <div className="font-mono text-[11px] text-slate-500">{doc.fileName}</div>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-600 dark:text-[#A5A09B]">{doc.organizationName}</td>
                      <td className="px-5 py-3.5 text-xs capitalize text-slate-600 dark:text-[#A5A09B]">{doc.visibility}</td>
                      <td className="px-5 py-3.5 font-mono text-xs tabular-nums text-slate-600 dark:text-[#A5A09B]">
                        {formatBytes(doc.sizeBytes)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <a
                          href={`/api/v1/partnerships/documents/${encodeURIComponent(doc.id)}/download`}
                          className="text-xs font-semibold text-[#C74602] hover:underline dark:text-[#F09A5A]"
                        >
                          Download
                        </a>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 12. MESSAGES */}
      {section === 'messages' && (
        <div className="space-y-6">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-[#F5F3F1]">
              Messages
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-[#A5A09B]">
              Private organization-scoped communication threads separated from public support channels.
            </p>
          </div>
          {hasPerm('partnerships.active.manage') && organizations.length > 0 && (
            <div className="space-y-3 rounded-2xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#141418]">
              <select
                value={selectedMsgOrgId}
                onChange={(e) => setSelectedMsgOrgId(e.target.value)}
                className={`${inputClass} max-w-xs`}
              >
                <option value="">Select organization…</option>
                {organizations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
              <div className="flex gap-2">
                <input
                  value={msgText}
                  onChange={(e) => setMsgText(e.target.value)}
                  placeholder="Write a private message to the partner…"
                  className={inputClass}
                />
                <button
                  type="button"
                  disabled={saving || !msgText.trim()}
                  onClick={() => void handleSendAdminMessage()}
                  className="shrink-0 rounded-xl bg-[#E25303] px-5 text-xs font-semibold text-white hover:bg-[#C74602] disabled:opacity-50"
                >
                  Send
                </button>
              </div>
            </div>
          )}
          <div className="space-y-4">
            {groupedMessages.length === 0 ? (
              <div className="rounded-2xl border border-slate-900/10 bg-white p-8 text-center text-sm text-slate-500 dark:border-[#302A27] dark:bg-[#141418] dark:text-[#A5A09B]">
                No partner messages yet.
              </div>
            ) : (
              groupedMessages.map((thread) => (
                <div
                  key={thread.orgId}
                  className="rounded-2xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#141418]"
                >
                  <h2 className="text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                    {thread.orgName}
                  </h2>
                  <div className="mt-3 space-y-2.5">
                    {thread.items.map((m) => (
                      <div key={m.id} className="border-b border-slate-900/6 pb-2.5 last:border-b-0 dark:border-[#302A27]">
                        <div className="text-xs text-slate-500 dark:text-[#78726E]">
                          <strong className="text-slate-800 dark:text-[#E5E0DB]">{m.senderName}</strong> ({m.senderSide}) ·{' '}
                          {formatShortDate(m.createdAtIso)}
                        </div>
                        <p className="mt-1 text-sm text-slate-700 dark:text-[#D5CFC9]">{m.body}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 13. ANALYTICS */}
      {section === 'analytics' && (
        <div className="space-y-6">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-[#F5F3F1]">
              Analytics
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-[#A5A09B]">
              Real database breakdowns across organization categories, sizes, levels, and deliverable completion.
            </p>
          </div>
          <div className="grid gap-6 md:grid-cols-2">
            <div className="rounded-2xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#141418]">
              <h2 className="text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                By Organization Type
              </h2>
              <div className="mt-3 space-y-2 text-xs">
                {(overview?.byOrgType ?? []).length === 0 ? (
                  <p className="text-slate-500 dark:text-[#A5A09B]">No organizations recorded yet.</p>
                ) : (
                  (overview?.byOrgType ?? []).map((row) => (
                    <div key={row.slug} className="flex items-center justify-between border-b border-slate-900/6 py-1.5 dark:border-[#302A27]">
                      <span className="text-slate-700 dark:text-[#D5CFC9]">{row.name}</span>
                      <span className="font-mono font-semibold tabular-nums text-slate-950 dark:text-[#F5F3F1]">{row.count}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#141418]">
              <h2 className="text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                By Organization Size
              </h2>
              <div className="mt-3 space-y-2 text-xs">
                {(overview?.byOrgSize ?? []).map((row) => (
                  <div key={row.size} className="flex items-center justify-between border-b border-slate-900/6 py-1.5 dark:border-[#302A27]">
                    <span className="text-slate-700 dark:text-[#D5CFC9]">{row.label}</span>
                    <span className="font-mono font-semibold tabular-nums text-slate-950 dark:text-[#F5F3F1]">{row.count}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#141418]">
              <h2 className="text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                By Internal Partnership Level
              </h2>
              <div className="mt-3 space-y-2 text-xs">
                {(overview?.byLevel ?? []).map((row) => (
                  <div key={row.level} className="flex items-center justify-between border-b border-slate-900/6 py-1.5 dark:border-[#302A27]">
                    <span className="text-slate-700 dark:text-[#D5CFC9]">{row.label}</span>
                    <span className="font-mono font-semibold tabular-nums text-slate-950 dark:text-[#F5F3F1]">{row.count}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#141418]">
              <h2 className="text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                Deliverable Status
              </h2>
              <div className="mt-3 space-y-2 text-xs">
                {Object.entries(overview?.deliverableStatus ?? {}).map(([key, count]) => (
                  <div key={key} className="flex items-center justify-between border-b border-slate-900/6 py-1.5 dark:border-[#302A27]">
                    <span className="capitalize text-slate-700 dark:text-[#D5CFC9]">{key.replace(/_/g, ' ')}</span>
                    <span className="font-mono font-semibold tabular-nums text-slate-950 dark:text-[#F5F3F1]">{count}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 14. ACTIVITY LOGS */}
      {section === 'activity' && (
        <div className="space-y-6">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-[#F5F3F1]">
              Activity & Audit Logs
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-[#A5A09B]">
              Chronological audit history across invitations, proposals, negotiations, approvals, and permissions. Plaintext tokens are never logged.
            </p>
          </div>
          <div className="overflow-x-auto rounded-2xl border border-slate-900/10 bg-white dark:border-[#302A27] dark:bg-[#141418]">
            <table className="w-full min-w-[740px] text-left text-xs">
              <thead className="border-b border-slate-900/8 text-slate-500 dark:border-[#302A27] dark:text-[#A5A09B]">
                <tr>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Actor</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                  <th className="px-4 py-3 font-medium">Organization</th>
                  <th className="px-4 py-3 font-medium">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/8 dark:divide-[#302A27]">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-3 font-mono tabular-nums text-slate-500">
                      {formatShortDate(log.createdAtIso)}
                    </td>
                    <td className="px-4 py-3 text-slate-800 dark:text-[#E5E0DB]">
                      {log.actorName} <span className="text-slate-400">({log.actorSide})</span>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600 dark:text-[#A5A09B]">{log.action}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-[#A5A09B]">{log.organizationName || '—'}</td>
                    <td className="px-4 py-3 text-slate-700 dark:text-[#D5CFC9]">{log.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 15. SETTINGS */}
      {section === 'settings' && (
        <div className="space-y-8">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-[#F5F3F1]">
              Hub Settings & Access Control
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-[#A5A09B]">
              Manage organization categories, Maple-first default policies, and granular staff permissions.
            </p>
          </div>

          {hubSettings && (
            <div className="rounded-2xl border border-slate-900/10 bg-white p-6 dark:border-[#302A27] dark:bg-[#141418]">
              <h2 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                Global Maple-First Policies
              </h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                    Default Invitation Expiry (days)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={hubSettings.defaultExpiryDays}
                    onChange={(e) =>
                      setHubSettings({...hubSettings, defaultExpiryDays: Number(e.target.value)})
                    }
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                    Default Signing Mode
                  </label>
                  <select
                    value={hubSettings.defaultSigningMode}
                    onChange={(e) =>
                      setHubSettings({
                        ...hubSettings,
                        defaultSigningMode: e.target.value as 'formal_acceptance' | 'document_execution',
                      })
                    }
                    className={inputClass}
                  >
                    <option value="formal_acceptance">Formal Digital Acceptance</option>
                    <option value="document_execution">Executed Document Upload</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                    Brand & IP Policy Text
                  </label>
                  <textarea
                    rows={3}
                    value={hubSettings.brandPolicyText}
                    onChange={(e) => setHubSettings({...hubSettings, brandPolicyText: e.target.value})}
                    className={inputClass}
                  />
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-6 text-xs text-slate-700 dark:text-[#C8C2BC]">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={hubSettings.exclusivityDefault}
                    onChange={(e) =>
                      setHubSettings({...hubSettings, exclusivityDefault: e.target.checked})
                    }
                    className="h-4 w-4 accent-[#E25303]"
                  />
                  <span>Exclusivity enabled by default</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={hubSettings.brandAuthRequired}
                    onChange={(e) =>
                      setHubSettings({...hubSettings, brandAuthRequired: e.target.checked})
                    }
                    className="h-4 w-4 accent-[#E25303]"
                  />
                  <span>Require written brand authorization</span>
                </label>
              </div>
              {hasPerm('partnerships.settings.manage') && (
                <div className="mt-4 flex justify-end">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveSettings()}
                    className="h-9 rounded-xl bg-[#E25303] px-4 text-xs font-semibold text-white hover:bg-[#C74602]"
                  >
                    Save Policies
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="rounded-2xl border border-slate-900/10 bg-white p-6 dark:border-[#302A27] dark:bg-[#141418]">
            <h2 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
              Organization Categories
            </h2>
            {hasPerm('partnerships.settings.manage') && (
              <div className="mt-4 flex flex-wrap gap-2">
                <input
                  value={newOrgTypeName}
                  onChange={(e) => setNewOrgTypeName(e.target.value)}
                  placeholder="New category name"
                  className={`${inputClass} max-w-xs`}
                />
                <input
                  value={newOrgTypeDesc}
                  onChange={(e) => setNewOrgTypeDesc(e.target.value)}
                  placeholder="Description"
                  className={`${inputClass} max-w-sm`}
                />
                <button
                  type="button"
                  onClick={() => void handleAddOrgType()}
                  className="h-10 rounded-xl bg-[#E25303] px-4 text-xs font-semibold text-white hover:bg-[#C74602]"
                >
                  Add Category
                </button>
              </div>
            )}
            <div className="mt-4 divide-y divide-slate-900/8 dark:divide-[#302A27]">
              {orgTypes.map((ot) => (
                <div key={ot.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div>
                    <div className="font-medium text-slate-900 dark:text-[#F5F3F1]">{ot.name}</div>
                    <div className="text-slate-500">{ot.description}</div>
                  </div>
                  {hasPerm('partnerships.settings.manage') && (
                    <button
                      type="button"
                      onClick={() => void handleToggleOrgType(ot)}
                      className="font-medium text-[#C74602] hover:underline dark:text-[#F09A5A]"
                    >
                      {ot.isEnabled ? 'Disable' : 'Enable'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-900/10 bg-white p-6 dark:border-[#302A27] dark:bg-[#141418]">
            <h2 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
              Staff Permissions (Granular RBAC)
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-[#A5A09B]">
              Access to Partnerships Hub is explicitly scoped; not every site administrator receives blanket approval or confidential document rights.
            </p>
            {hasPerm('partnerships.settings.manage') && (
              <div className="mt-4 space-y-3 rounded-xl border border-slate-900/8 bg-[#FAF8F6] p-4 dark:border-[#302A27] dark:bg-[#111114]">
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    value={permUserId}
                    onChange={(e) => setPermUserId(e.target.value)}
                    placeholder="Maple staff user ID"
                    className={`${inputClass} max-w-xs font-mono`}
                  />
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-[#C8C2BC]">
                    <input
                      type="checkbox"
                      checked={permIsOwner}
                      onChange={(e) => setPermIsOwner(e.target.checked)}
                      className="h-4 w-4 accent-[#E25303]"
                    />
                    <span>Hub Owner (all permissions)</span>
                  </label>
                </div>
                {!permIsOwner && (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {ALL_PARTNERSHIP_PERMISSIONS.map((perm) => {
                      const checked = permSelected.includes(perm);
                      return (
                        <label key={perm} className="flex cursor-pointer items-start gap-2 text-xs text-slate-700 dark:text-[#C8C2BC]">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setPermSelected((prev) =>
                                checked ? prev.filter((p) => p !== perm) : [...prev, perm],
                              )
                            }
                            className="mt-0.5 h-3.5 w-3.5 accent-[#E25303]"
                          />
                          <span>
                            <strong className="font-medium text-slate-900 dark:text-[#F5F3F1]">
                              {PARTNERSHIP_PERMISSION_LABELS[perm].label}
                            </strong>
                            <span className="block text-[11px] text-slate-500">
                              {PARTNERSHIP_PERMISSION_LABELS[perm].description}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
                <button
                  type="button"
                  disabled={saving || !permUserId.trim()}
                  onClick={() => void handleSavePermission()}
                  className="h-9 rounded-xl bg-[#E25303] px-4 text-xs font-semibold text-white hover:bg-[#C74602] disabled:opacity-50"
                >
                  Assign Permissions
                </button>
              </div>
            )}

            <div className="mt-4 divide-y divide-slate-900/8 dark:divide-[#302A27]">
              {staffPermissions.map((sp) => (
                <div key={sp.userId} className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs">
                  <div>
                    <div className="font-semibold text-slate-950 dark:text-[#F5F3F1]">{sp.handle}</div>
                    <div className="font-mono text-[11px] text-slate-500">{sp.userId}</div>
                  </div>
                  <div className="text-slate-600 dark:text-[#A5A09B]">
                    {sp.isOwner ? 'Hub Owner (full access)' : `${sp.permissions.length} granted permissions`}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </PartnershipsShell>
  );
}
