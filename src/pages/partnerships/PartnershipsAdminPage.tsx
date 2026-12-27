import {
  Activity,
  AlertCircle,
  ArrowRight,
  BarChart3,
  Briefcase,
  Building2,
  Check,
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
  Search,
  Send,
  Settings,
  ShieldAlert,
  Upload,
  X,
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
  ConfirmDialog,
  mpBtnPrimary,
  mpBtnSecondary,
  mpInputClass,
  mpSelectClass,
  mpSurface,
  PageHeader,
  PartnershipsShell,
  StatusLabel,
  type PartnershipsNavItem,
} from '../../components/partnerships/PartnershipsShell';
import {
  fileToBase64,
  formatBytes,
  formatShortDate,
  partnershipAdminRequest,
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

const BASE_NAV_ITEMS: Array<{
  id: AdminSectionId;
  label: string;
  icon: React.ReactNode;
  group: string;
}> = [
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

const SECTION_SET = new Set<string>(BASE_NAV_ITEMS.map((i) => i.id));
const SECTION_LABELS: Record<string, string> = Object.fromEntries(
  BASE_NAV_ITEMS.map((i) => [i.id, i.label]),
);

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

/* Proportional horizontal distribution bar for real DB analytics */
function DistributionCard({
  title,
  rows,
  emptyLabel,
}: {
  title: string;
  rows: Array<{key: string; label: string; count: number}>;
  emptyLabel: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <section className={`${mpSurface} p-6`}>
      <h2 className="border-b border-slate-900/[0.08] pb-3 font-display text-sm font-bold text-slate-950 dark:border-white/[0.08] dark:text-[#F5F3F1]">
        {title}
      </h2>
      {rows.length === 0 ? (
        <p className="py-8 text-center text-xs text-slate-500 dark:text-[#8E8883]">{emptyLabel}</p>
      ) : (
        <ul className="mt-4 space-y-3.5">
          {rows.map((row) => {
            const pct = Math.round((row.count / max) * 100);
            return (
              <li key={row.key}>
                <div className="mb-1 flex items-baseline justify-between gap-3 text-xs">
                  <span className="truncate font-medium text-slate-800 dark:text-[#D5CFC9]">
                    {row.label}
                  </span>
                  <span className="shrink-0 font-mono font-semibold text-slate-950 tabular-nums dark:text-[#F5F3F1]">
                    {row.count}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-900/[0.06] dark:bg-white/[0.07]">
                  <div
                    className="h-full rounded-full bg-[#E25303] transition-[width] duration-200 dark:bg-[#E47735]"
                    style={{width: `${row.count === 0 ? 0 : Math.max(4, pct)}%`}}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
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

  // Studio / filters / confirmation dialog state
  const [showCreateInvite, setShowCreateInvite] = useState(false);
  const [inviteStep, setInviteStep] = useState<1 | 2 | 3>(1);
  const [revealedInviteUrl, setRevealedInviteUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{
    invId: string;
    orgName: string;
    action: 'revoke' | 'reject';
  } | null>(null);

  const [inviteSearch, setInviteSearch] = useState('');
  const [inviteStatusFilter, setInviteStatusFilter] = useState('all');
  const [partnerSearch, setPartnerSearch] = useState('');
  const [orgSearch, setOrgSearch] = useState('');
  const [orgSizeFilter, setOrgSizeFilter] = useState('all');
  const [proposalSearch, setProposalSearch] = useState('');
  const [negFilter, setNegFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [delivOwnerFilter, setDelivOwnerFilter] = useState('all');
  const [docVisFilter, setDocVisFilter] = useState('all');
  const [auditSearch, setAuditSearch] = useState('');
  const [settingsTab, setSettingsTab] = useState<'policies' | 'categories' | 'rbac'>('policies');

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
    (perm: PartnershipPermission) => Boolean(me && (me.isOwner || me.permissions.includes(perm))),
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

  // Derived nav badges (real DB counts)
  const pendingApprovalInvites = useMemo(
    () =>
      invitations.filter(
        (i) => i.partnerAcceptedAtIso && !i.mapleApprovedAtIso && i.status !== 'revoked',
      ),
    [invitations],
  );
  const openNegotiationsList = useMemo(
    () => negotiations.filter((n) => n.senderSide === 'partner' && n.resolutionStatus === 'open'),
    [negotiations],
  );
  const agreementsAwaitingMaple = useMemo(
    () => agreements.filter((a) => !a.acceptances.some((acc) => acc.partyRole === 'maple')),
    [agreements],
  );

  const navItems: PartnershipsNavItem[] = useMemo(
    () =>
      BASE_NAV_ITEMS.map((item) => {
        if (item.id === 'negotiations' && openNegotiationsList.length > 0) {
          return {...item, count: openNegotiationsList.length, attention: true};
        }
        if (item.id === 'agreements' && agreementsAwaitingMaple.length > 0) {
          return {...item, count: agreementsAwaitingMaple.length, attention: true};
        }
        if (item.id === 'invitations' && pendingApprovalInvites.length > 0) {
          return {...item, count: pendingApprovalInvites.length, attention: true};
        }
        if (item.id === 'active' && activeList.length > 0) {
          return {...item, count: activeList.length};
        }
        return item;
      }),
    [
      openNegotiationsList.length,
      agreementsAwaitingMaple.length,
      pendingApprovalInvites.length,
      activeList.length,
    ],
  );

  // Filtered datasets
  const filteredActive = useMemo(() => {
    const q = partnerSearch.trim().toLowerCase();
    if (!q) return activeList;
    return activeList.filter(
      (ap) =>
        ap.organizationName.toLowerCase().includes(q) ||
        ap.agreementRef.toLowerCase().includes(q) ||
        orgTypeName(ap.orgTypeSlug).toLowerCase().includes(q),
    );
  }, [activeList, partnerSearch, orgTypeName]);

  const filteredInvitations = useMemo(() => {
    const q = inviteSearch.trim().toLowerCase();
    return invitations.filter((inv) => {
      if (inviteStatusFilter !== 'all' && inv.status !== inviteStatusFilter) return false;
      if (!q) return true;
      return (
        inv.organizationName.toLowerCase().includes(q) ||
        inv.referenceCode.toLowerCase().includes(q) ||
        inv.orgTypeName.toLowerCase().includes(q)
      );
    });
  }, [invitations, inviteSearch, inviteStatusFilter]);

  const filteredOrgs = useMemo(() => {
    const q = orgSearch.trim().toLowerCase();
    return organizations.filter((o) => {
      if (orgSizeFilter !== 'all' && o.orgSize !== orgSizeFilter) return false;
      if (!q) return true;
      return (
        o.name.toLowerCase().includes(q) ||
        orgTypeName(o.orgTypeSlug).toLowerCase().includes(q) ||
        (o.representativeName ?? '').toLowerCase().includes(q)
      );
    });
  }, [organizations, orgSearch, orgSizeFilter, orgTypeName]);

  const filteredProposals = useMemo(() => {
    const q = proposalSearch.trim().toLowerCase();
    if (!q) return proposals;
    return proposals.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.organizationName.toLowerCase().includes(q) ||
        p.referenceCode.toLowerCase().includes(q),
    );
  }, [proposals, proposalSearch]);

  const filteredNegotiations = useMemo(
    () =>
      negotiations.filter((n) => {
        if (negFilter === 'open') return n.resolutionStatus === 'open';
        if (negFilter === 'resolved') return n.resolutionStatus !== 'open';
        return true;
      }),
    [negotiations, negFilter],
  );

  const filteredDeliverables = useMemo(
    () =>
      deliverables.filter(
        (d) => delivOwnerFilter === 'all' || d.ownerSide === delivOwnerFilter,
      ),
    [deliverables, delivOwnerFilter],
  );

  const filteredDocuments = useMemo(
    () => documents.filter((d) => docVisFilter === 'all' || d.visibility === docVisFilter),
    [documents, docVisFilter],
  );

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (l) =>
        l.summary.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.actorName.toLowerCase().includes(q) ||
        (l.organizationName ?? '').toLowerCase().includes(q),
    );
  }, [auditLogs, auditSearch]);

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
    for (const thread of map.values()) {
      thread.items.sort((a, b) => a.createdAtIso.localeCompare(b.createdAtIso));
    }
    return Array.from(map.values());
  }, [messages]);

  const activeThreadOrgId =
    selectedMsgOrgId || groupedMessages[0]?.orgId || activeList[0]?.organizationId || organizations[0]?.id || '';
  const activeThread = groupedMessages.find((t) => t.orgId === activeThreadOrgId);

  const openProposalEditor = async (proposal: ProposalRecord) => {
    setEditingProposal(proposal);
    const verRes = await partnershipAdminRequest<{versions: ProposalVersionRecord[]}>(
      `/proposals/${encodeURIComponent(proposal.id)}/versions`,
    );
    setEditingProposalVersions(verRes.ok && verRes.data ? verRes.data.versions : []);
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
    setShowCreateInvite(false);
    setInviteStep(1);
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
    setConfirmAction(null);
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
    const res = await partnershipAdminRequest('/form-templates', {method: 'POST', body: draft});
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
    showNotice(
      true,
      `Saved proposal version v${res.data?.currentVersion ?? editingProposal.currentVersion + 1}.`,
    );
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
    }>(`/agreements/${encodeURIComponent(agreementId)}/accept`, {
      method: 'POST',
      body: {
        signerName: me?.handle ?? 'Maple Admin',
        signerTitle: 'Authorized Maple Representative',
      },
    });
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
    setDelivDraft({
      organizationId: delivDraft.organizationId,
      ownerSide: 'partner',
      title: '',
      description: '',
      dueDate: '',
    });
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
        setDocDraft({
          organizationId: docDraft.organizationId,
          title: '',
          visibility: 'shared',
          file: null,
        });
        showNotice(true, 'Document uploaded.');
        await refreshCoreData();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSendAdminMessage = async () => {
    if (!activeThreadOrgId || !msgText.trim()) return;
    setSaving(true);
    const res = await partnershipAdminRequest('/messages', {
      method: 'POST',
      body: {organizationId: activeThreadOrgId, body: msgText},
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
    const res = await partnershipAdminRequest('/settings', {method: 'PUT', body: hubSettings});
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
      body: {name: newOrgTypeName, description: newOrgTypeDesc, isEnabled: true},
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
      body: {userId: permUserId.trim(), isOwner: permIsOwner, permissions: permSelected},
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
        activeSectionLabel={SECTION_LABELS[section] ?? 'Overview'}
        navItems={navItems}
        activeNavId={section}
        onSelectNav={selectSection}
        isDark={isDark}
        onToggleTheme={onToggleTheme}
      >
        <div className="space-y-6">
          <div className="h-9 w-64 animate-pulse rounded bg-slate-200/80 dark:bg-white/[0.06]" />
          <div className="h-28 animate-pulse rounded-[14px] bg-slate-200/60 dark:bg-white/[0.04]" />
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="h-64 animate-pulse rounded-[14px] bg-slate-200/60 dark:bg-white/[0.04]" />
            <div className="h-64 animate-pulse rounded-[14px] bg-slate-200/60 dark:bg-white/[0.04]" />
          </div>
        </div>
      </PartnershipsShell>
    );
  }

  if (authError || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F9F7F4] px-4 dark:bg-[#0C0C0E]">
        <div className={`${mpSurface} max-w-md p-8 text-center sm:p-10`}>
          <ShieldAlert className="mx-auto h-8 w-8 text-[#E25303]" aria-hidden="true" />
          <h1 className="mt-4 font-display text-xl font-bold text-slate-950 dark:text-[#F5F3F1]">
            Restricted Control Center
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-[#A5A09B]">
            {authError ||
              'Sign in with an authorized Maple staff account to access Partnerships Hub.'}
          </p>
        </div>
      </div>
    );
  }

  const metrics = overview?.metrics;
  const totalAttention =
    pendingApprovalInvites.length + openNegotiationsList.length + agreementsAwaitingMaple.length;

  return (
    <PartnershipsShell
      portalLabel="Admin Console"
      activeSectionLabel={SECTION_LABELS[section] ?? 'Overview'}
      contextTitle={me.handle}
      contextSubtitle={me.isOwner ? 'Hub Owner' : `${me.permissions.length} scoped permissions`}
      navItems={navItems}
      activeNavId={section}
      onSelectNav={selectSection}
      isDark={isDark}
      onToggleTheme={onToggleTheme}
      headerAction={
        <button
          type="button"
          onClick={() => void refreshCoreData()}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[9px] border border-slate-900/[0.10] bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-white/[0.10] dark:bg-[#18181C] dark:text-[#C8C2BC] dark:hover:bg-[#222228]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      }
    >
      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={
          confirmAction?.action === 'revoke'
            ? `Revoke invitation for ${confirmAction.orgName}?`
            : `Reject proposal from ${confirmAction?.orgName}?`
        }
        description={
          confirmAction?.action === 'revoke'
            ? 'The private invitation link will immediately stop working and cannot be reused unless a new link is generated.'
            : 'This marks the partnership proposal as rejected and records the decision in the audit log.'
        }
        confirmLabel={confirmAction?.action === 'revoke' ? 'Revoke Link' : 'Reject Proposal'}
        busy={saving}
        onConfirm={() => {
          if (confirmAction) {
            void handleInvitationAction(confirmAction.invId, confirmAction.action);
          }
        }}
        onCancel={() => setConfirmAction(null)}
      />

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

      {revealedInviteUrl && (
        <div className="mb-6 rounded-[14px] border border-[#E25303]/30 bg-[#E25303]/[0.05] p-5 dark:border-[#E47735]/35 dark:bg-[#C65A24]/[0.12]">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#C74602] dark:text-[#F09A5A]">
            One-Time Private Invitation Link
          </div>
          <p className="mt-1 text-xs text-slate-700 dark:text-[#D5CFC9]">
            Copy this link now. Only its SHA-256 hash is stored on the server — plaintext links cannot be recovered later.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-[9px] border border-slate-900/[0.10] bg-white px-3.5 py-2.5 font-mono text-xs text-slate-900 dark:border-white/[0.10] dark:bg-[#111114] dark:text-[#F5F3F1]">
              {revealedInviteUrl}
            </code>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(revealedInviteUrl);
                showNotice(true, 'Private invitation link copied to clipboard.');
              }}
              className={mpBtnPrimary}
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copy Link</span>
            </button>
            <button
              type="button"
              onClick={() => setRevealedInviteUrl(null)}
              className={mpBtnSecondary}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* ==================== 1. EXECUTIVE OVERVIEW ==================== */}
      {section === 'overview' && (
        <div className="space-y-8">
          <PageHeader
            eyebrow="Executive Overview"
            title="Partnerships Command"
            description="Live portfolio summary across private invitations, negotiations, agreements, and active collaborations."
            actions={
              hasPerm('partnerships.invitations.create') && (
                <button
                  type="button"
                  onClick={() => {
                    setSection('invitations');
                    setShowCreateInvite(true);
                    setInviteStep(1);
                  }}
                  className={mpBtnPrimary}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>New Invitation</span>
                </button>
              )
            }
          />

          {/* Single-Container Portfolio Metric Ledger (replaces 4x2 box spam) */}
          <div
            className={`${mpSurface} grid divide-y divide-slate-900/[0.07] sm:grid-cols-3 sm:divide-y-0 lg:grid-cols-6 lg:divide-x dark:divide-white/[0.07]`}
          >
            {[
              {label: 'Active', value: metrics?.activePartnerships ?? 0, accent: true},
              {label: 'Invitations', value: metrics?.totalInvitations ?? 0},
              {label: 'Pending Review', value: metrics?.pendingReviews ?? 0},
              {label: 'Open Requests', value: metrics?.openNegotiationItems ?? 0},
              {label: 'Pending Agreements', value: metrics?.pendingAgreements ?? 0},
              {label: 'Organizations', value: metrics?.totalOrganizations ?? 0},
            ].map((m) => (
              <div key={m.label} className="px-5 py-5">
                <div className="text-[11px] font-medium text-slate-500 dark:text-[#8E8883]">
                  {m.label}
                </div>
                <div
                  className={`mt-1.5 font-mono text-[26px] font-bold leading-none tabular-nums ${
                    m.accent
                      ? 'text-[#C74602] dark:text-[#F09A5A]'
                      : 'text-slate-950 dark:text-[#F5F3F1]'
                  }`}
                >
                  {m.value}
                </div>
              </div>
            ))}
          </div>

          {/* Action Queue / Pending Decisions */}
          <section className={`${mpSurface} overflow-hidden`}>
            <div className="flex items-center justify-between border-b border-slate-900/[0.08] bg-[#FAF8F5] px-6 py-3.5 dark:border-white/[0.08] dark:bg-[#101013]">
              <div className="flex items-center gap-2.5">
                <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                  Decisions Requiring Attention
                </h2>
                <span className="font-mono text-xs font-semibold text-[#C74602] tabular-nums dark:text-[#F09A5A]">
                  {totalAttention}
                </span>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-[#78726E]">
                Derived from live workflow queues
              </span>
            </div>

            {totalAttention === 0 ? (
              <div className="flex items-center gap-2.5 px-6 py-8 text-sm text-slate-500 dark:text-[#8E8883]">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <span>All caught up. No pending approvals, open negotiations, or unsigned agreements.</span>
              </div>
            ) : (
              <ul className="divide-y divide-slate-900/[0.07] dark:divide-white/[0.07]">
                {pendingApprovalInvites.map((inv) => (
                  <li
                    key={`app-${inv.id}`}
                    className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm">
                        <span className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                          {inv.organizationName}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {inv.referenceCode}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 dark:text-[#8E8883]">
                        Partner accepted proposal — awaiting final Maple approval
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => selectSection('invitations')}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#C74602] hover:underline dark:text-[#F09A5A]"
                    >
                      <span>Review & Approve</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
                {openNegotiationsList.map((neg) => (
                  <li
                    key={`neg-${neg.id}`}
                    className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm">
                        <span className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                          {neg.organizationName}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {neg.referenceCode}
                        </span>
                      </div>
                      <div className="truncate text-xs text-slate-500 dark:text-[#8E8883]">
                        Open {neg.entryType.replace(/_/g, ' ')}: {neg.subject || neg.body.slice(0, 72)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => selectSection('negotiations')}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#C74602] hover:underline dark:text-[#F09A5A]"
                    >
                      <span>Respond</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
                {agreementsAwaitingMaple.map((agr) => (
                  <li
                    key={`agr-${agr.id}`}
                    className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm">
                        <span className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                          {agr.organizationName}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {agr.referenceCode}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 dark:text-[#8E8883]">
                        Agreement prepared — awaiting Maple counter-acceptance
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => selectSection('agreements')}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#C74602] hover:underline dark:text-[#F09A5A]"
                    >
                      <span>Open Agreement</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Lower Executive Band */}
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-start">
            <section className={`${mpSurface} overflow-hidden`}>
              <div className="flex items-center justify-between border-b border-slate-900/[0.08] px-6 py-4 dark:border-white/[0.08]">
                <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                  Recent Invitations
                </h2>
                <button
                  type="button"
                  onClick={() => selectSection('invitations')}
                  className="text-xs font-semibold text-[#C74602] hover:underline dark:text-[#F09A5A]"
                >
                  View all
                </button>
              </div>
              {invitations.length === 0 ? (
                <p className="px-6 py-10 text-center text-sm text-slate-500 dark:text-[#8E8883]">
                  No partnership invitations created yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[480px] text-left text-sm">
                    <tbody className="divide-y divide-slate-900/[0.06] dark:divide-white/[0.06]">
                      {invitations.slice(0, 6).map((inv) => (
                        <tr
                          key={inv.id}
                          className="transition-colors hover:bg-slate-900/[0.015] dark:hover:bg-white/[0.02]"
                        >
                          <td className="px-6 py-3.5">
                            <div className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                              {inv.organizationName}
                            </div>
                            <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {inv.referenceCode}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                            {inv.orgTypeName} · {getOrgSizeLabel(inv.orgSize)}
                          </td>
                          <td className="px-6 py-3.5 text-right">
                            <StatusLabel status={inv.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className={`${mpSurface} overflow-hidden`}>
              <div className="flex items-center justify-between border-b border-slate-900/[0.08] px-6 py-4 dark:border-white/[0.08]">
                <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                  Recent Activity
                </h2>
                <button
                  type="button"
                  onClick={() => selectSection('activity')}
                  className="text-xs font-semibold text-[#C74602] hover:underline dark:text-[#F09A5A]"
                >
                  Full log
                </button>
              </div>
              {auditLogs.length === 0 ? (
                <p className="px-6 py-10 text-center text-sm text-slate-500 dark:text-[#8E8883]">
                  Audit events will appear here as actions occur.
                </p>
              ) : (
                <ul className="divide-y divide-slate-900/[0.06] px-6 dark:divide-white/[0.06]">
                  {auditLogs.slice(0, 6).map((log) => (
                    <li key={log.id} className="py-3.5 text-xs">
                      <div className="leading-snug text-slate-800 dark:text-[#E5E0DB]">
                        {log.summary}
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums dark:text-[#6E6864]">
                        {log.actorName} · {formatShortDate(log.createdAtIso)}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}

      {/* ==================== 2. PARTNERS & 9. ACTIVE ==================== */}
      {(section === 'partners' || section === 'active') && (
        <div className="space-y-6">
          <PageHeader
            eyebrow={section === 'partners' ? 'Directory' : 'Live Relationships'}
            title={section === 'partners' ? 'Partners' : 'Active Partnerships'}
            description="Approved partnerships that completed explicit Maple approval and both party acceptances."
            actions={
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={partnerSearch}
                  onChange={(e) => setPartnerSearch(e.target.value)}
                  placeholder="Search partners…"
                  className={`${mpInputClass} h-9 w-56 py-1.5 pl-8 text-xs`}
                />
              </div>
            }
          />

          <div className={`${mpSurface} overflow-x-auto`}>
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-slate-900/[0.08] bg-[#FAF8F5] text-xs text-slate-500 dark:border-white/[0.08] dark:bg-[#101013] dark:text-[#8E8883]">
                <tr>
                  <th className="px-5 py-3 font-medium">Organization</th>
                  <th className="px-4 py-3 font-medium">Type / Size</th>
                  <th className="px-4 py-3 font-medium">Track</th>
                  <th className="px-4 py-3 font-medium">Agreement Ref</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Started</th>
                  <th className="px-5 py-3 text-right font-medium">Workspace</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.07] dark:divide-white/[0.07]">
                {filteredActive.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-5 py-12 text-center text-sm text-slate-500 dark:text-[#8E8883]"
                    >
                      No active partnerships match this view.
                    </td>
                  </tr>
                ) : (
                  filteredActive.map((ap) => (
                    <tr
                      key={ap.id}
                      className="transition-colors hover:bg-slate-900/[0.015] dark:hover:bg-white/[0.02]"
                    >
                      <td className="px-5 py-3.5 font-semibold text-slate-950 dark:text-[#F5F3F1]">
                        {ap.organizationName}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                        {orgTypeName(ap.orgTypeSlug)} · {getOrgSizeLabel(ap.orgSize)}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700 dark:text-[#D5CFC9]">
                        {getPartnershipLevelLabel(ap.partnershipLevel)}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-slate-500 tabular-nums dark:text-[#8E8883]">
                        {ap.agreementRef || '—'}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusLabel status={ap.status} />
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-slate-500 tabular-nums dark:text-[#8E8883]">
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
            <section className={`${mpSurface} p-6`}>
              <div className="flex items-start justify-between border-b border-slate-900/[0.08] pb-4 dark:border-white/[0.08]">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#C74602] dark:text-[#F09A5A]">
                    Workspace Snapshot
                  </div>
                  <h2 className="mt-1 font-display text-lg font-bold text-slate-950 dark:text-[#F5F3F1]">
                    {inspectedWorkspace.organization.name}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#8E8883]">
                    {getOrgSizeLabel(inspectedWorkspace.organization.orgSize)} ·{' '}
                    {getPartnershipLevelLabel(inspectedWorkspace.organization.partnershipLevel)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedWorkspace(null)}
                  className={mpBtnSecondary}
                >
                  Close
                </button>
              </div>
              <div className="mt-5 grid gap-6 md:grid-cols-2">
                <div>
                  <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500 dark:text-[#8E8883]">
                    Deliverables ({inspectedWorkspace.deliverables.length})
                  </h3>
                  <ul className="mt-2 divide-y divide-slate-900/[0.06] text-xs dark:divide-white/[0.06]">
                    {inspectedWorkspace.deliverables.map((d) => (
                      <li key={d.id} className="flex items-center justify-between py-2.5">
                        <span className="font-medium text-slate-800 dark:text-[#E5E0DB]">
                          {d.title}
                        </span>
                        <StatusLabel status={d.status} />
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500 dark:text-[#8E8883]">
                    Documents ({inspectedWorkspace.documents.length})
                  </h3>
                  <ul className="mt-2 divide-y divide-slate-900/[0.06] text-xs dark:divide-white/[0.06]">
                    {inspectedWorkspace.documents.map((doc) => (
                      <li key={doc.id} className="flex items-center justify-between py-2.5">
                        <span className="font-medium text-slate-800 dark:text-[#E5E0DB]">
                          {doc.title}
                        </span>
                        <span className="capitalize text-slate-500">{doc.visibility}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {/* ==================== 3. INVITATIONS (3-STEP CREATION STUDIO) ==================== */}
      {section === 'invitations' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Private Access"
            title="Invitations"
            description="Issue SHA-256 hashed, time-limited invitation links tailored by organization type, size, and track."
            actions={
              hasPerm('partnerships.invitations.create') && (
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateInvite((v) => !v);
                    setInviteStep(1);
                  }}
                  className={mpBtnPrimary}
                >
                  {showCreateInvite ? (
                    <X className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{showCreateInvite ? 'Close Studio' : 'Create Invitation'}</span>
                </button>
              )
            }
          />

          {/* Deliberate 3-Step Creation Flow */}
          {showCreateInvite && (
            <section className={`${mpSurface} overflow-hidden`}>
              <div className="border-b border-slate-900/[0.08] bg-[#FAF8F5] px-6 py-4 dark:border-white/[0.08] dark:bg-[#101013]">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <h2 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                    New Tailored Partnership Invitation
                  </h2>
                  <ol className="flex items-center gap-4 text-xs">
                    {(
                      [
                        {step: 1, label: 'Organization'},
                        {step: 2, label: 'Templates & Terms'},
                        {step: 3, label: 'Review & Generate'},
                      ] as const
                    ).map((s) => {
                      const active = inviteStep === s.step;
                      const done = inviteStep > s.step;
                      return (
                        <li key={s.step}>
                          <button
                            type="button"
                            onClick={() => setInviteStep(s.step)}
                            className={`inline-flex items-center gap-1.5 font-medium transition-colors whitespace-nowrap ${
                              active
                                ? 'font-semibold text-[#C74602] dark:text-[#F09A5A]'
                                : done
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-400 dark:text-[#6E6864]'
                            }`}
                          >
                            <span className="font-mono text-[11px] tabular-nums">
                              {done ? <Check className="inline h-3.5 w-3.5" /> : `0${s.step}`}
                            </span>
                            <span>{s.label}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              </div>

              <div className="p-6">
                {inviteStep === 1 && (
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                        Organization Name *
                      </label>
                      <input
                        value={inviteDraft.organizationName}
                        onChange={(e) =>
                          setInviteDraft((d) => ({...d, organizationName: e.target.value}))
                        }
                        placeholder="e.g. Horizon Network"
                        className={mpInputClass}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                        Organization Type
                      </label>
                      <select
                        value={inviteDraft.orgTypeSlug}
                        onChange={(e) =>
                          setInviteDraft((d) => ({...d, orgTypeSlug: e.target.value}))
                        }
                        className={mpSelectClass}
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
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                        Organization Size
                      </label>
                      <select
                        value={inviteDraft.orgSize}
                        onChange={(e) =>
                          setInviteDraft((d) => ({
                            ...d,
                            orgSize: e.target.value as PartnershipOrgSize,
                          }))
                        }
                        className={mpSelectClass}
                      >
                        {PARTNERSHIP_ORG_SIZES.map((sz) => (
                          <option key={sz.id} value={sz.id}>
                            {sz.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                        Representative Name
                      </label>
                      <input
                        value={inviteDraft.representativeName}
                        onChange={(e) =>
                          setInviteDraft((d) => ({...d, representativeName: e.target.value}))
                        }
                        placeholder="Primary contact"
                        className={mpInputClass}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                        Representative Email
                      </label>
                      <input
                        value={inviteDraft.representativeEmail}
                        onChange={(e) =>
                          setInviteDraft((d) => ({...d, representativeEmail: e.target.value}))
                        }
                        placeholder="name@organization.com"
                        className={mpInputClass}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                        Website URL
                      </label>
                      <input
                        value={inviteDraft.websiteUrl}
                        onChange={(e) =>
                          setInviteDraft((d) => ({...d, websiteUrl: e.target.value}))
                        }
                        placeholder="https://"
                        className={mpInputClass}
                      />
                    </div>
                  </div>
                )}

                {inviteStep === 2 && (
                  <div className="space-y-5">
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                          Partnership Track (Internal)
                        </label>
                        <select
                          value={inviteDraft.partnershipLevel}
                          onChange={(e) =>
                            setInviteDraft((d) => ({
                              ...d,
                              partnershipLevel: e.target.value as PartnershipLevel,
                            }))
                          }
                          className={mpSelectClass}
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
                        <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                          Form Template
                        </label>
                        <select
                          value={inviteDraft.formTemplateId}
                          onChange={(e) =>
                            setInviteDraft((d) => ({...d, formTemplateId: e.target.value}))
                          }
                          className={mpSelectClass}
                        >
                          <option value="">Auto-match by type</option>
                          {formTemplates.map((ft) => (
                            <option key={ft.id} value={ft.id}>
                              {ft.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                          Proposal Template
                        </label>
                        <select
                          value={inviteDraft.proposalTemplateId}
                          onChange={(e) =>
                            setInviteDraft((d) => ({...d, proposalTemplateId: e.target.value}))
                          }
                          className={mpSelectClass}
                        >
                          <option value="">Auto-match by type</option>
                          {proposalTemplates.map((pt) => (
                            <option key={pt.id} value={pt.id}>
                              {pt.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                          Link Expiry (Days)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={180}
                          value={inviteDraft.expiresInDays}
                          onChange={(e) =>
                            setInviteDraft((d) => ({
                              ...d,
                              expiresInDays: Number(e.target.value),
                            }))
                          }
                          className={`${mpInputClass} font-mono tabular-nums`}
                        />
                      </div>
                      <div className="sm:col-span-2 lg:col-span-4">
                        <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                          Custom Proposal Title (Optional)
                        </label>
                        <input
                          value={inviteDraft.proposalTitle}
                          onChange={(e) =>
                            setInviteDraft((d) => ({...d, proposalTitle: e.target.value}))
                          }
                          placeholder="Defaults to selected template title"
                          className={mpInputClass}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-6 border-t border-slate-900/[0.07] pt-4 text-xs text-slate-700 dark:border-white/[0.07] dark:text-[#C8C2BC]">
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
                            setInviteDraft((d) => ({
                              ...d,
                              exclusivityEnabled: e.target.checked,
                            }))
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
                            setInviteDraft((d) => ({
                              ...d,
                              brandAuthorizationRequired: e.target.checked,
                            }))
                          }
                          className="h-4 w-4 accent-[#E25303]"
                        />
                        <span>Require written brand authorization</span>
                      </label>
                    </div>
                  </div>
                )}

                {inviteStep === 3 && (
                  <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
                    {[
                      {label: 'Organization', value: inviteDraft.organizationName || 'Not provided'},
                      {label: 'Type', value: orgTypeName(inviteDraft.orgTypeSlug)},
                      {label: 'Size', value: getOrgSizeLabel(inviteDraft.orgSize)},
                      {
                        label: 'Internal Track',
                        value: getPartnershipLevelLabel(inviteDraft.partnershipLevel),
                      },
                      {
                        label: 'Representative',
                        value: inviteDraft.representativeName || '—',
                      },
                      {
                        label: 'Link Validity',
                        value: `${inviteDraft.expiresInDays} days from generation`,
                      },
                      {
                        label: 'Exclusivity',
                        value: inviteDraft.exclusivityEnabled
                          ? 'Explicitly enabled'
                          : 'Disabled by default',
                      },
                      {
                        label: 'Brand Authorization',
                        value: inviteDraft.brandAuthorizationRequired
                          ? 'Written approval required'
                          : 'Standard',
                      },
                      {
                        label: 'Proposal Title',
                        value: inviteDraft.proposalTitle || 'Template default',
                      },
                    ].map((row) => (
                      <div
                        key={row.label}
                        className="border-t border-slate-900/[0.08] pt-3 dark:border-white/[0.08]"
                      >
                        <dt className="text-[11px] text-slate-500 dark:text-[#78726E]">
                          {row.label}
                        </dt>
                        <dd className="mt-1 text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                          {row.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}

                <div className="mt-6 flex items-center justify-between border-t border-slate-900/[0.08] pt-4 dark:border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => {
                      if (inviteStep === 1) setShowCreateInvite(false);
                      else setInviteStep((s) => (s - 1) as 1 | 2);
                    }}
                    className={mpBtnSecondary}
                  >
                    {inviteStep === 1 ? 'Cancel' : 'Back'}
                  </button>
                  {inviteStep < 3 ? (
                    <button
                      type="button"
                      disabled={inviteStep === 1 && !inviteDraft.organizationName.trim()}
                      onClick={() => setInviteStep((s) => (s + 1) as 2 | 3)}
                      className={mpBtnPrimary}
                    >
                      <span>Continue</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={saving || !inviteDraft.organizationName.trim()}
                      onClick={() => void handleCreateInvitation()}
                      className={mpBtnPrimary}
                    >
                      <span>{saving ? 'Generating…' : 'Generate Private Link'}</span>
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full min-w-[240px] max-w-sm flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={inviteSearch}
                onChange={(e) => setInviteSearch(e.target.value)}
                placeholder="Search organization or reference…"
                className={`${mpInputClass} h-9 py-1.5 pl-8 text-xs`}
              />
            </div>
            <div className="w-full shrink-0 sm:w-48">
              <select
                value={inviteStatusFilter}
                onChange={(e) => setInviteStatusFilter(e.target.value)}
                className={`${mpSelectClass} h-9 py-1 text-xs`}
              >
                <option value="all">All statuses</option>
                <option value="pending">Pending</option>
                <option value="viewed">Viewed</option>
                <option value="form_submitted">Form Submitted</option>
                <option value="negotiating">Negotiating</option>
                <option value="pending_approval">Pending Approval</option>
                <option value="accepted">Accepted</option>
                <option value="rejected">Rejected</option>
                <option value="expired">Expired</option>
                <option value="revoked">Revoked</option>
              </select>
            </div>
          </div>

          <div className={`${mpSurface} overflow-x-auto`}>
            <table className="w-full min-w-[840px] text-left text-sm">
              <thead className="border-b border-slate-900/[0.08] bg-[#FAF8F5] text-xs text-slate-500 dark:border-white/[0.08] dark:bg-[#101013] dark:text-[#8E8883]">
                <tr>
                  <th className="px-5 py-3 font-medium">Organization / Reference</th>
                  <th className="px-4 py-3 font-medium">Classification</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Proposal</th>
                  <th className="px-4 py-3 font-medium">Expires</th>
                  <th className="px-5 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.07] dark:divide-white/[0.07]">
                {filteredInvitations.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-12 text-center text-sm text-slate-500">
                      No invitations match the current filters.
                    </td>
                  </tr>
                ) : (
                  filteredInvitations.map((inv) => (
                    <tr
                      key={inv.id}
                      className="transition-colors hover:bg-slate-900/[0.015] dark:hover:bg-white/[0.02]"
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                          {inv.organizationName}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400 tabular-nums dark:text-[#78726E]">
                          {inv.referenceCode} · {inv.tokenHint}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                        <div className="font-medium text-slate-800 dark:text-[#D5CFC9]">
                          {inv.orgTypeName} · {getOrgSizeLabel(inv.orgSize)}
                        </div>
                        <div>{getPartnershipLevelLabel(inv.partnershipLevel)}</div>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusLabel status={inv.status} />
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                        <span className="font-mono font-semibold text-slate-900 tabular-nums dark:text-[#E5E0DB]">
                          v{inv.proposalVersion}.0
                        </span>
                        <span className="mx-1.5 text-slate-300 dark:text-[#4F4A46]">·</span>
                        <span className="capitalize">
                          {inv.proposalStatus?.replace(/_/g, ' ') ?? '—'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 font-mono text-xs text-slate-500 tabular-nums dark:text-[#8E8883]">
                        {formatShortDate(inv.expiresAtIso)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="flex flex-wrap justify-end gap-x-3 gap-y-1 text-xs">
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
                                onClick={() =>
                                  setConfirmAction({
                                    invId: inv.id,
                                    orgName: inv.organizationName,
                                    action: 'reject',
                                  })
                                }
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
                                className="font-medium text-slate-600 hover:text-slate-950 hover:underline dark:text-[#C8C2BC] dark:hover:text-white"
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
                                  onClick={() =>
                                    setConfirmAction({
                                      invId: inv.id,
                                      orgName: inv.organizationName,
                                      action: 'revoke',
                                    })
                                  }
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

      {/* ==================== 4. ORGANIZATIONS ==================== */}
      {section === 'organizations' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Registry"
            title="Organizations"
            description="Independent classification across organization type, size, and internal partnership track."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-56 shrink-0">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    value={orgSearch}
                    onChange={(e) => setOrgSearch(e.target.value)}
                    placeholder="Search organizations…"
                    className={`${mpInputClass} h-9 py-1.5 pl-8 text-xs`}
                  />
                </div>
                <div className="w-36 shrink-0">
                  <select
                    value={orgSizeFilter}
                    onChange={(e) => setOrgSizeFilter(e.target.value)}
                    className={`${mpSelectClass} h-9 py-1 text-xs`}
                  >
                    <option value="all">All sizes</option>
                    {PARTNERSHIP_ORG_SIZES.map((sz) => (
                      <option key={sz.id} value={sz.id}>
                        {sz.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            }
          />

          {editingOrg && (
            <section className={`${mpSurface} p-6`}>
              <h2 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                Edit Classification — {editingOrg.name}
              </h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                    Organization Type
                  </label>
                  <select
                    value={editingOrg.orgTypeSlug}
                    onChange={(e) => setEditingOrg({...editingOrg, orgTypeSlug: e.target.value})}
                    className={mpSelectClass}
                  >
                    {orgTypes.map((ot) => (
                      <option key={ot.slug} value={ot.slug}>
                        {ot.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                    Organization Size
                  </label>
                  <select
                    value={editingOrg.orgSize}
                    onChange={(e) =>
                      setEditingOrg({...editingOrg, orgSize: e.target.value as PartnershipOrgSize})
                    }
                    className={mpSelectClass}
                  >
                    {PARTNERSHIP_ORG_SIZES.map((sz) => (
                      <option key={sz.id} value={sz.id}>
                        {sz.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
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
                    className={mpSelectClass}
                  >
                    {PARTNERSHIP_LEVELS.map((lvl) => (
                      <option key={lvl.id} value={lvl.id}>
                        {lvl.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                    Internal Notes
                  </label>
                  <textarea
                    rows={2}
                    value={editingOrg.internalNotes}
                    onChange={(e) => setEditingOrg({...editingOrg, internalNotes: e.target.value})}
                    className={mpInputClass}
                  />
                </div>
              </div>
              <div className="mt-5 flex justify-end gap-2">
                <button type="button" onClick={() => setEditingOrg(null)} className={mpBtnSecondary}>
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveOrg()}
                  className={mpBtnPrimary}
                >
                  Save Changes
                </button>
              </div>
            </section>
          )}

          <div className={`${mpSurface} overflow-x-auto`}>
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-slate-900/[0.08] bg-[#FAF8F5] text-xs text-slate-500 dark:border-white/[0.08] dark:bg-[#101013] dark:text-[#8E8883]">
                <tr>
                  <th className="px-5 py-3 font-medium">Organization</th>
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">Size</th>
                  <th className="px-4 py-3 font-medium">Internal Track</th>
                  <th className="px-4 py-3 font-medium">Representative</th>
                  <th className="px-5 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.07] dark:divide-white/[0.07]">
                {filteredOrgs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-12 text-center text-sm text-slate-500">
                      No organizations found.
                    </td>
                  </tr>
                ) : (
                  filteredOrgs.map((org) => (
                    <tr
                      key={org.id}
                      className="transition-colors hover:bg-slate-900/[0.015] dark:hover:bg-white/[0.02]"
                    >
                      <td className="px-5 py-3.5 font-semibold text-slate-950 dark:text-[#F5F3F1]">
                        {org.name}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                        {orgTypeName(org.orgTypeSlug)}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                        {getOrgSizeLabel(org.orgSize)}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700 dark:text-[#D5CFC9]">
                        {getPartnershipLevelLabel(org.partnershipLevel)}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-[#A5A09B]">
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

      {/* ==================== 5. PROPOSALS ==================== */}
      {section === 'proposals' &&
        (editingProposal ? (
          <ProposalBuilderEditor
            referenceCode={editingProposal.referenceCode}
            organizationName={editingProposal.organizationName}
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
            <PageHeader
              eyebrow="Documents"
              title="Proposals"
              description="Customize sections, manage Maple Offers vs Expectations, and preserve immutable revision history."
              actions={
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    value={proposalSearch}
                    onChange={(e) => setProposalSearch(e.target.value)}
                    placeholder="Search proposals…"
                    className={`${mpInputClass} h-9 w-56 py-1.5 pl-8 text-xs`}
                  />
                </div>
              }
            />
            <div className={`${mpSurface} overflow-x-auto`}>
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="border-b border-slate-900/[0.08] bg-[#FAF8F5] text-xs text-slate-500 dark:border-white/[0.08] dark:bg-[#101013] dark:text-[#8E8883]">
                  <tr>
                    <th className="px-5 py-3 font-medium">Title / Organization</th>
                    <th className="px-4 py-3 font-medium">Reference</th>
                    <th className="px-4 py-3 font-medium">Revision</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Updated</th>
                    <th className="px-5 py-3 text-right font-medium">Studio</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900/[0.07] dark:divide-white/[0.07]">
                  {filteredProposals.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-12 text-center text-sm text-slate-500">
                        Proposals are automatically generated when you create a private invitation.
                      </td>
                    </tr>
                  ) : (
                    filteredProposals.map((p) => (
                      <tr
                        key={p.id}
                        className="transition-colors hover:bg-slate-900/[0.015] dark:hover:bg-white/[0.02]"
                      >
                        <td className="px-5 py-3.5">
                          <div className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                            {p.title}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-[#8E8883]">
                            {p.organizationName} · {orgTypeName(p.orgTypeSlug)}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 font-mono text-xs text-slate-500 tabular-nums dark:text-[#8E8883]">
                          {p.referenceCode}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-xs font-semibold text-slate-800 tabular-nums dark:text-[#E5E0DB]">
                          v{p.currentVersion}.0
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusLabel status={p.status} />
                        </td>
                        <td className="px-4 py-3.5 font-mono text-xs text-slate-500 tabular-nums dark:text-[#8E8883]">
                          {formatShortDate(p.updatedAtIso)}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => void openProposalEditor(p)}
                            className="inline-flex h-8 items-center rounded-[8px] border border-slate-900/[0.12] px-3 text-xs font-semibold text-slate-800 transition-colors hover:border-[#E25303]/40 hover:text-[#B83E00] dark:border-white/[0.12] dark:text-[#F5F3F1] dark:hover:border-[#E47735]/40 dark:hover:text-[#F5A870]"
                          >
                            Open Studio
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

      {/* ==================== 6. FORM TEMPLATES ==================== */}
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
            <PageHeader
              eyebrow="Questionnaires"
              title="Form Templates"
              description="Reusable dynamic intake forms with conditional visibility across organization types and sizes."
              actions={
                hasPerm('partnerships.proposals.edit') && (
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
                    className={mpBtnPrimary}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>New Template</span>
                  </button>
                )
              }
            />

            <div className="grid gap-4 md:grid-cols-2">
              {formTemplates.map((tpl) => (
                <article
                  key={tpl.id}
                  className={`${mpSurface} flex flex-col justify-between p-6 transition-colors hover:border-slate-900/[0.16] dark:hover:border-white/[0.16]`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <h2 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                        {tpl.name}
                      </h2>
                      <span className="shrink-0 font-mono text-xs text-slate-500 tabular-nums dark:text-[#8E8883]">
                        {tpl.fields.length} fields
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                      {tpl.description}
                    </p>
                    <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-[#78726E]">
                      <span>{tpl.orgTypes.map(orgTypeName).join(', ') || 'Any type'}</span>
                    </div>
                  </div>
                  <div className="mt-5 flex items-center justify-between border-t border-slate-900/[0.07] pt-3.5 dark:border-white/[0.07]">
                    <StatusLabel
                      status={tpl.isActive ? 'active' : 'pending'}
                      label={tpl.isActive ? 'Active' : 'Inactive'}
                    />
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
                      Open Studio
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        ))}

      {/* ==================== 7. NEGOTIATIONS ==================== */}
      {section === 'negotiations' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Review Queue"
            title="Negotiations"
            description="Review partner clause questions and modification requests, then respond formally."
            actions={
              <div className="inline-flex rounded-[10px] border border-slate-900/[0.10] bg-white p-0.5 dark:border-white/[0.10] dark:bg-[#141418]">
                {(
                  [
                    {id: 'all', label: 'All'},
                    {id: 'open', label: `Open (${openNegotiationsList.length})`},
                    {id: 'resolved', label: 'Resolved'},
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setNegFilter(f.id)}
                    className={`rounded-[8px] px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      negFilter === f.id
                        ? 'bg-[#E25303] text-white'
                        : 'text-slate-600 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            }
          />

          <div className="space-y-4">
            {filteredNegotiations.length === 0 ? (
              <div className={`${mpSurface} px-6 py-12 text-center text-sm text-slate-500`}>
                No negotiation items match this filter.
              </div>
            ) : (
              filteredNegotiations.map((neg) => (
                <article key={neg.id} className={`${mpSurface} p-6`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-baseline gap-2.5">
                      <span className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                        {neg.organizationName}
                      </span>
                      <span className="font-mono text-xs text-slate-400 tabular-nums dark:text-[#78726E]">
                        {neg.referenceCode}
                      </span>
                    </div>
                    <StatusLabel
                      status={neg.resolutionStatus === 'open' ? 'open' : neg.resolutionStatus}
                    />
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-[#8E8883]">
                    <span className="font-medium text-slate-800 dark:text-[#D5CFC9]">
                      {neg.senderName} ({neg.senderSide})
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{neg.entryType.replace(/_/g, ' ')}</span>
                    {neg.sectionKey && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[11px] text-[#C74602] dark:text-[#F09A5A]">
                          Section: {neg.sectionKey}
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {formatShortDate(neg.createdAtIso)}
                    </span>
                  </div>

                  {neg.subject && (
                    <div className="mt-3 text-xs font-semibold text-slate-900 dark:text-[#F5F3F1]">
                      {neg.subject}
                    </div>
                  )}
                  <p className="mt-1.5 max-w-[76ch] whitespace-pre-line text-sm leading-relaxed text-slate-700 dark:text-[#D5CFC9]">
                    {neg.body}
                  </p>

                  {neg.senderSide === 'partner' &&
                    neg.resolutionStatus === 'open' &&
                    hasPerm('partnerships.submissions.review') && (
                      <div className="mt-5 border-t border-slate-900/[0.08] pt-4 dark:border-white/[0.08]">
                        {replyNegId === neg.id ? (
                          <div className="space-y-3">
                            <div className="flex flex-wrap gap-2">
                              {(['accepted', 'clarified', 'rejected'] as const).map((st) => (
                                <button
                                  key={st}
                                  type="button"
                                  onClick={() => setReplyNegStatus(st)}
                                  className={`rounded-[9px] border px-3 py-1.5 text-xs font-semibold capitalize transition-colors ${
                                    replyNegStatus === st
                                      ? 'border-[#E25303] bg-[#E25303]/[0.08] text-[#B83E00] dark:border-[#E47735] dark:bg-[#C65A24]/[0.18] dark:text-[#F5A870]'
                                      : 'border-slate-900/[0.11] text-slate-600 dark:border-white/[0.10] dark:text-[#A5A09B]'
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
                              placeholder="Write Maple’s formal response to this request…"
                              className={mpInputClass}
                            />
                            <div className="flex gap-2">
                              <button
                                type="button"
                                disabled={saving || !replyNegBody.trim()}
                                onClick={() => void handleRespondNegotiation(neg)}
                                className={mpBtnPrimary}
                              >
                                Send Response
                              </button>
                              <button
                                type="button"
                                onClick={() => setReplyNegId(null)}
                                className={mpBtnSecondary}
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
                </article>
              ))
            )}
          </div>
        </div>
      )}

      {/* ==================== 8. AGREEMENTS ==================== */}
      {section === 'agreements' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Execution"
            title="Formal Agreements"
            description="A partnership activates only when both the partner and an authorized Maple administrator accept the finalized agreement."
          />

          <div className="space-y-4">
            {agreements.length === 0 ? (
              <div className={`${mpSurface} px-6 py-12 text-center text-sm text-slate-500`}>
                No agreements prepared yet. Approve a partner-accepted proposal in Invitations to prepare an agreement.
              </div>
            ) : (
              agreements.map((agr) => {
                const mapleAccepted = agr.acceptances.some((a) => a.partyRole === 'maple');
                const partnerAccepted = agr.acceptances.some((a) => a.partyRole === 'partner');
                return (
                  <article key={agr.id} className={`${mpSurface} overflow-hidden`}>
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-900/[0.08] px-6 py-5 dark:border-white/[0.08]">
                      <div>
                        <div className="font-mono text-xs text-slate-500 tabular-nums dark:text-[#8E8883]">
                          {agr.referenceCode} · Proposal v{agr.proposalVersion}.0
                        </div>
                        <h2 className="mt-1 font-display text-lg font-bold text-slate-950 dark:text-[#F5F3F1]">
                          {agr.title.toLowerCase().includes(agr.organizationName.toLowerCase())
                            ? agr.title
                            : `${agr.organizationName} — ${agr.title}`}
                        </h2>
                      </div>
                      <StatusLabel status={agr.status} />
                    </div>

                    <div className="grid divide-y divide-slate-900/[0.07] border-b border-slate-900/[0.07] bg-[#FAF8F5] sm:grid-cols-3 sm:divide-x sm:divide-y-0 dark:divide-white/[0.07] dark:border-white/[0.07] dark:bg-[#101013]">
                      <div className="px-6 py-3.5">
                        <div className="font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-slate-400 dark:text-[#78726E]">
                          Partner Acceptance
                        </div>
                        <div className="mt-1.5">
                          <StatusLabel
                            status={partnerAccepted ? 'accepted' : 'pending'}
                            label={partnerAccepted ? 'Recorded' : 'Pending'}
                          />
                        </div>
                      </div>
                      <div className="px-6 py-3.5">
                        <div className="font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-slate-400 dark:text-[#78726E]">
                          Maple Acceptance
                        </div>
                        <div className="mt-1.5">
                          <StatusLabel
                            status={mapleAccepted ? 'accepted' : 'pending'}
                            label={mapleAccepted ? 'Recorded' : 'Pending'}
                          />
                        </div>
                      </div>
                      <div className="px-6 py-3.5">
                        <div className="font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-slate-400 dark:text-[#78726E]">
                          Notice Period
                        </div>
                        <div className="mt-1.5 font-mono text-xs font-semibold text-slate-900 tabular-nums dark:text-[#F5F3F1]">
                          {agr.terminationNoticeDays} days
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
                      <button
                        type="button"
                        onClick={() =>
                          downloadTextFile(
                            `${agr.referenceCode}.txt`,
                            `${agr.title}\nReference: ${agr.referenceCode}\nOrganization: ${agr.organizationName}\n\n${agr.termsBody}`,
                          )
                        }
                        className={mpBtnSecondary}
                      >
                        <Download className="h-4 w-4" aria-hidden="true" />
                        <span>Download Copy</span>
                      </button>
                      {!mapleAccepted && hasPerm('partnerships.agreements.manage') && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleMapleAcceptAgreement(agr.id)}
                          className={mpBtnPrimary}
                        >
                          <span>Record Maple Acceptance</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ==================== 10. DELIVERABLES ==================== */}
      {section === 'deliverables' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Operations"
            title="Deliverables"
            description="Track Maple, partner, and shared commitments across every active collaboration."
            actions={
              <div className="w-40 shrink-0">
                <select
                  value={delivOwnerFilter}
                  onChange={(e) => setDelivOwnerFilter(e.target.value)}
                  className={`${mpSelectClass} h-9 py-1 text-xs`}
                >
                  <option value="all">All owners</option>
                  <option value="partner">Partner owns</option>
                  <option value="maple">Maple owns</option>
                  <option value="shared">Shared</option>
                </select>
              </div>
            }
          />

          {hasPerm('partnerships.active.manage') && organizations.length > 0 && (
            <div className={`${mpSurface} grid gap-3 p-5 sm:grid-cols-4`}>
              <select
                value={delivDraft.organizationId}
                onChange={(e) => setDelivDraft((d) => ({...d, organizationId: e.target.value}))}
                className={mpSelectClass}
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
                className={mpSelectClass}
              >
                <option value="partner">Partner owns</option>
                <option value="maple">Maple owns</option>
                <option value="shared">Shared</option>
              </select>
              <input
                value={delivDraft.title}
                onChange={(e) => setDelivDraft((d) => ({...d, title: e.target.value}))}
                placeholder="Deliverable title"
                className={mpInputClass}
              />
              <div className="flex gap-2">
                <input
                  type="date"
                  value={delivDraft.dueDate}
                  onChange={(e) => setDelivDraft((d) => ({...d, dueDate: e.target.value}))}
                  className={`${mpInputClass} font-mono tabular-nums`}
                />
                <button
                  type="button"
                  onClick={() => void handleCreateDeliverable()}
                  className={mpBtnPrimary}
                >
                  Add
                </button>
              </div>
            </div>
          )}

          <div className={`${mpSurface} overflow-x-auto`}>
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="border-b border-slate-900/[0.08] bg-[#FAF8F5] text-xs text-slate-500 dark:border-white/[0.08] dark:bg-[#101013] dark:text-[#8E8883]">
                <tr>
                  <th className="px-5 py-3 font-medium">Deliverable</th>
                  <th className="px-4 py-3 font-medium">Organization</th>
                  <th className="px-4 py-3 font-medium">Owner</th>
                  <th className="px-4 py-3 font-medium">Due</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.07] dark:divide-white/[0.07]">
                {filteredDeliverables.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-12 text-center text-sm text-slate-500">
                      No deliverables found.
                    </td>
                  </tr>
                ) : (
                  filteredDeliverables.map((d) => (
                    <tr
                      key={d.id}
                      className="transition-colors hover:bg-slate-900/[0.015] dark:hover:bg-white/[0.02]"
                    >
                      <td className="px-5 py-3.5 font-semibold text-slate-950 dark:text-[#F5F3F1]">
                        {d.title}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                        {d.organizationName}
                      </td>
                      <td className="px-4 py-3.5 text-xs capitalize text-slate-600 dark:text-[#A5A09B]">
                        {d.ownerSide}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-slate-500 tabular-nums dark:text-[#8E8883]">
                        {d.dueDate || '—'}
                      </td>
                      <td className="px-5 py-3.5">
                        <select
                          value={d.status}
                          disabled={!hasPerm('partnerships.active.manage')}
                          onChange={(e) =>
                            void handleUpdateDeliverableStatus(d.id, e.target.value)
                          }
                          className="rounded-[8px] border border-slate-900/[0.12] bg-white px-2.5 py-1 text-xs dark:border-white/[0.12] dark:bg-[#19191D] dark:text-[#F5F3F1]"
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

      {/* ==================== 11. DOCUMENTS ==================== */}
      {section === 'documents' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Vault"
            title="Documents"
            description="Store shared partner briefs and confidential internal documents with strict permission gating."
            actions={
              <div className="w-40 shrink-0">
                <select
                  value={docVisFilter}
                  onChange={(e) => setDocVisFilter(e.target.value)}
                  className={`${mpSelectClass} h-9 py-1 text-xs`}
                >
                  <option value="all">All visibility</option>
                  <option value="shared">Shared</option>
                  <option value="confidential">Confidential</option>
                </select>
              </div>
            }
          />

          {hasPerm('partnerships.active.manage') && organizations.length > 0 && (
            <div className={`${mpSurface} grid gap-3 p-5 sm:grid-cols-4`}>
              <select
                value={docDraft.organizationId}
                onChange={(e) => setDocDraft((d) => ({...d, organizationId: e.target.value}))}
                className={mpSelectClass}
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
                className={mpInputClass}
              />
              <select
                value={docDraft.visibility}
                onChange={(e) =>
                  setDocDraft((d) => ({
                    ...d,
                    visibility: e.target.value as 'shared' | 'confidential',
                  }))
                }
                className={mpSelectClass}
              >
                <option value="shared">Shared with partner</option>
                {hasPerm('partnerships.documents.confidential') && (
                  <option value="confidential">Confidential (Maple only)</option>
                )}
              </select>
              <div className="flex items-center gap-2">
                <label className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border border-slate-900/[0.12] px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/[0.12] dark:text-[#C8C2BC]">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="truncate">
                    {docDraft.file ? docDraft.file.name : 'Choose File'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.csv,.docx"
                    className="sr-only"
                    onChange={(e) =>
                      setDocDraft((d) => ({...d, file: e.target.files?.[0] ?? null}))
                    }
                  />
                </label>
                <button
                  type="button"
                  disabled={saving || !docDraft.organizationId || !docDraft.file}
                  onClick={() => void handleUploadDocument()}
                  className={mpBtnPrimary}
                >
                  Upload
                </button>
              </div>
            </div>
          )}

          <div className={`${mpSurface} overflow-x-auto`}>
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="border-b border-slate-900/[0.08] bg-[#FAF8F5] text-xs text-slate-500 dark:border-white/[0.08] dark:bg-[#101013] dark:text-[#8E8883]">
                <tr>
                  <th className="px-5 py-3 font-medium">Title / File</th>
                  <th className="px-4 py-3 font-medium">Organization</th>
                  <th className="px-4 py-3 font-medium">Visibility</th>
                  <th className="px-4 py-3 font-medium">Size</th>
                  <th className="px-5 py-3 text-right font-medium">Download</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.07] dark:divide-white/[0.07]">
                {filteredDocuments.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-12 text-center text-sm text-slate-500">
                      No documents uploaded yet.
                    </td>
                  </tr>
                ) : (
                  filteredDocuments.map((doc) => (
                    <tr
                      key={doc.id}
                      className="transition-colors hover:bg-slate-900/[0.015] dark:hover:bg-white/[0.02]"
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                          {doc.title}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">{doc.fileName}</div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                        {doc.organizationName}
                      </td>
                      <td className="px-4 py-3.5 text-xs capitalize text-slate-600 dark:text-[#A5A09B]">
                        {doc.visibility}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-slate-600 tabular-nums dark:text-[#A5A09B]">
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

      {/* ==================== 12. MESSAGES (TWO-PANE INBOX) ==================== */}
      {section === 'messages' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Private Inbox"
            title="Messages"
            description="Organization-scoped communication threads separated from public support channels."
          />

          <div className={`${mpSurface} grid min-h-[460px] overflow-hidden md:grid-cols-[260px_minmax(0,1fr)]`}>
            {/* Left Thread List */}
            <aside className="border-b border-slate-900/[0.08] bg-[#FAF8F5] md:border-b-0 md:border-r dark:border-white/[0.08] dark:bg-[#101013]">
              <div className="border-b border-slate-900/[0.07] px-4 py-3 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-400 dark:border-white/[0.07] dark:text-[#6E6864]">
                Organizations
              </div>
              <ul className="max-h-[420px] divide-y divide-slate-900/[0.06] overflow-y-auto dark:divide-white/[0.06]">
                {(organizations.length > 0 ? organizations : []).map((org) => {
                  const thread = groupedMessages.find((t) => t.orgId === org.id);
                  const selected = org.id === activeThreadOrgId;
                  return (
                    <li key={org.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedMsgOrgId(org.id)}
                        className={`flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors ${
                          selected
                            ? 'bg-[#E25303]/[0.08] text-[#B83E00] dark:bg-[#C65A24]/[0.15] dark:text-[#F5A870]'
                            : 'text-slate-800 hover:bg-slate-900/[0.03] dark:text-[#D5CFC9] dark:hover:bg-white/[0.03]'
                        }`}
                      >
                        <span className="truncate text-xs font-semibold">{org.name}</span>
                        {thread && (
                          <span className="shrink-0 font-mono text-[10px] text-slate-400 tabular-nums">
                            {thread.items.length}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
                {organizations.length === 0 && (
                  <li className="px-4 py-8 text-center text-xs text-slate-500">
                    No organizations yet.
                  </li>
                )}
              </ul>
            </aside>

            {/* Right Active Thread */}
            <div className="flex flex-col">
              <div className="flex-1 space-y-4 overflow-y-auto p-6">
                {!activeThread || activeThread.items.length === 0 ? (
                  <p className="py-12 text-center text-sm text-slate-500 dark:text-[#8E8883]">
                    No messages in this thread yet.
                  </p>
                ) : (
                  activeThread.items.map((m) => {
                    const isMaple = m.senderSide === 'maple';
                    return (
                      <div
                        key={m.id}
                        className={`flex flex-col ${isMaple ? 'items-end' : 'items-start'}`}
                      >
                        <div className="mb-1 flex items-center gap-2 text-[11px] text-slate-500 dark:text-[#78726E]">
                          <span className="font-semibold text-slate-800 dark:text-[#D5CFC9]">
                            {m.senderName}
                          </span>
                          <span className="font-mono uppercase">{m.senderSide}</span>
                          <span className="font-mono tabular-nums">
                            {formatShortDate(m.createdAtIso)}
                          </span>
                        </div>
                        <div
                          className={`max-w-[82%] rounded-[12px] border px-4 py-2.5 text-sm leading-relaxed whitespace-pre-line ${
                            isMaple
                              ? 'border-[#E25303]/20 bg-[#E25303]/[0.06] text-slate-900 dark:border-[#E47735]/25 dark:bg-[#C65A24]/[0.15] dark:text-[#F5F3F1]'
                              : 'border-slate-900/[0.08] bg-[#FAF8F5] text-slate-800 dark:border-white/[0.08] dark:bg-[#19191D] dark:text-[#E5E0DB]'
                          }`}
                        >
                          {m.body}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {hasPerm('partnerships.active.manage') && activeThreadOrgId && (
                <div className="flex gap-2.5 border-t border-slate-900/[0.08] bg-[#FAF8F5] p-4 dark:border-white/[0.08] dark:bg-[#101013]">
                  <input
                    value={msgText}
                    onChange={(e) => setMsgText(e.target.value)}
                    placeholder="Write a private message to this partner…"
                    className={mpInputClass}
                  />
                  <button
                    type="button"
                    disabled={saving || !msgText.trim()}
                    onClick={() => void handleSendAdminMessage()}
                    className={mpBtnPrimary}
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    <span>Send</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== 13. ANALYTICS ==================== */}
      {section === 'analytics' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Reporting"
            title="Analytics"
            description="Proportional breakdowns computed directly from live database records across types, sizes, tracks, and deliverables."
          />

          <div className="grid gap-6 md:grid-cols-2">
            <DistributionCard
              title="By Organization Type"
              rows={(overview?.byOrgType ?? []).map((r) => ({
                key: r.slug,
                label: r.name,
                count: r.count,
              }))}
              emptyLabel="No organizations recorded yet."
            />
            <DistributionCard
              title="By Organization Size"
              rows={(overview?.byOrgSize ?? []).map((r) => ({
                key: r.size,
                label: r.label,
                count: r.count,
              }))}
              emptyLabel="No size records yet."
            />
            <DistributionCard
              title="By Internal Partnership Track"
              rows={(overview?.byLevel ?? []).map((r) => ({
                key: r.level,
                label: r.label,
                count: r.count,
              }))}
              emptyLabel="No track assignments yet."
            />
            <DistributionCard
              title="Deliverable Status"
              rows={Object.entries(overview?.deliverableStatus ?? {}).map(([k, count]) => ({
                key: k,
                label: k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
                count,
              }))}
              emptyLabel="No deliverables tracked yet."
            />
          </div>
        </div>
      )}

      {/* ==================== 14. ACTIVITY LOGS ==================== */}
      {section === 'activity' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Audit Trail"
            title="Activity Logs"
            description="Chronological record across invitations, proposals, negotiations, approvals, and permissions. Plaintext tokens are never logged."
            actions={
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Filter audit log…"
                  className={`${mpInputClass} h-9 w-56 py-1.5 pl-8 text-xs`}
                />
              </div>
            }
          />
          <div className={`${mpSurface} overflow-x-auto`}>
            <table className="w-full min-w-[740px] text-left text-xs">
              <thead className="border-b border-slate-900/[0.08] bg-[#FAF8F5] text-slate-500 dark:border-white/[0.08] dark:bg-[#101013] dark:text-[#8E8883]">
                <tr>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Actor</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                  <th className="px-4 py-3 font-medium">Organization</th>
                  <th className="px-4 py-3 font-medium">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.06] dark:divide-white/[0.06]">
                {filteredAudit.map((log) => (
                  <tr
                    key={log.id}
                    className="hover:bg-slate-900/[0.015] dark:hover:bg-white/[0.02]"
                  >
                    <td className="px-4 py-3 font-mono text-slate-500 tabular-nums">
                      {formatShortDate(log.createdAtIso)}
                    </td>
                    <td className="px-4 py-3 text-slate-800 dark:text-[#E5E0DB]">
                      {log.actorName}{' '}
                      <span className="text-slate-400">({log.actorSide})</span>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600 dark:text-[#A5A09B]">
                      {log.action}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-[#A5A09B]">
                      {log.organizationName || '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-[#D5CFC9]">
                      {log.summary}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== 15. SETTINGS (3-TAB LAYOUT) ==================== */}
      {section === 'settings' && (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Governance"
            title="Hub Settings & Access Control"
            description="Configure Maple-first default policies, dynamic organization categories, and granular staff RBAC permissions."
          />

          <div className="flex gap-1 border-b border-slate-900/[0.08] dark:border-white/[0.08]">
            {(
              [
                {id: 'policies', label: 'Policies & Defaults'},
                {id: 'categories', label: 'Organization Categories'},
                {id: 'rbac', label: 'Staff Access (RBAC)'},
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSettingsTab(t.id)}
                className={`border-b-2 px-4 py-2.5 text-sm transition-colors whitespace-nowrap ${
                  settingsTab === t.id
                    ? 'border-[#E25303] font-semibold text-slate-950 dark:border-[#E47735] dark:text-[#F5F3F1]'
                    : 'border-transparent font-medium text-slate-500 hover:text-slate-900 dark:text-[#8E8883] dark:hover:text-[#E5E0DB]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {settingsTab === 'policies' && hubSettings && (
            <section className={`${mpSurface} p-6 sm:p-8`}>
              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                    Default Invitation Expiry (Days)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={hubSettings.defaultExpiryDays}
                    onChange={(e) =>
                      setHubSettings({...hubSettings, defaultExpiryDays: Number(e.target.value)})
                    }
                    className={`${mpInputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                    Default Signing Mode
                  </label>
                  <select
                    value={hubSettings.defaultSigningMode}
                    onChange={(e) =>
                      setHubSettings({
                        ...hubSettings,
                        defaultSigningMode: e.target.value as
                          | 'formal_acceptance'
                          | 'document_execution',
                      })
                    }
                    className={mpSelectClass}
                  >
                    <option value="formal_acceptance">Formal Digital Acceptance</option>
                    <option value="document_execution">Executed Document Upload</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#C8C2BC]">
                    Brand & IP Policy Text
                  </label>
                  <textarea
                    rows={4}
                    value={hubSettings.brandPolicyText}
                    onChange={(e) =>
                      setHubSettings({...hubSettings, brandPolicyText: e.target.value})
                    }
                    className={mpInputClass}
                  />
                </div>
              </div>
              <div className="mt-5 flex flex-wrap gap-6 text-xs text-slate-700 dark:text-[#C8C2BC]">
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
                <div className="mt-6 flex justify-end border-t border-slate-900/[0.08] pt-5 dark:border-white/[0.08]">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveSettings()}
                    className={mpBtnPrimary}
                  >
                    Save Policies
                  </button>
                </div>
              )}
            </section>
          )}

          {settingsTab === 'categories' && (
            <section className={`${mpSurface} p-6 sm:p-8`}>
              {hasPerm('partnerships.settings.manage') && (
                <div className="mb-6 flex flex-wrap gap-2.5 border-b border-slate-900/[0.08] pb-6 dark:border-white/[0.08]">
                  <input
                    value={newOrgTypeName}
                    onChange={(e) => setNewOrgTypeName(e.target.value)}
                    placeholder="New category name"
                    className={`${mpInputClass} max-w-xs`}
                  />
                  <input
                    value={newOrgTypeDesc}
                    onChange={(e) => setNewOrgTypeDesc(e.target.value)}
                    placeholder="Short description"
                    className={`${mpInputClass} max-w-sm`}
                  />
                  <button
                    type="button"
                    onClick={() => void handleAddOrgType()}
                    className={mpBtnPrimary}
                  >
                    Add Category
                  </button>
                </div>
              )}
              <div className="divide-y divide-slate-900/[0.07] dark:divide-white/[0.07]">
                {orgTypes.map((ot) => (
                  <div
                    key={ot.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3.5 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                        {ot.name}
                      </div>
                      <div className="mt-0.5 text-slate-500 dark:text-[#8E8883]">
                        {ot.description}
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <StatusLabel
                        status={ot.isEnabled ? 'active' : 'pending'}
                        label={ot.isEnabled ? 'Enabled' : 'Disabled'}
                      />
                      {hasPerm('partnerships.settings.manage') && (
                        <button
                          type="button"
                          onClick={() => void handleToggleOrgType(ot)}
                          className="font-semibold text-[#C74602] hover:underline dark:text-[#F09A5A]"
                        >
                          {ot.isEnabled ? 'Disable' : 'Enable'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {settingsTab === 'rbac' && (
            <section className={`${mpSurface} p-6 sm:p-8`}>
              <p className="text-xs leading-relaxed text-slate-500 dark:text-[#8E8883]">
                Access to Partnerships Hub is explicitly scoped; not every site administrator receives blanket approval or confidential document rights.
              </p>

              {hasPerm('partnerships.settings.manage') && (
                <div className="mt-5 space-y-4 rounded-[12px] border border-slate-900/[0.08] bg-[#FAF8F5] p-5 dark:border-white/[0.08] dark:bg-[#101013]">
                  <div className="flex flex-wrap items-center gap-4">
                    <input
                      value={permUserId}
                      onChange={(e) => setPermUserId(e.target.value)}
                      placeholder="Maple staff user ID"
                      className={`${mpInputClass} max-w-xs font-mono`}
                    />
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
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
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {ALL_PARTNERSHIP_PERMISSIONS.map((perm) => {
                        const checked = permSelected.includes(perm);
                        return (
                          <label
                            key={perm}
                            className="flex cursor-pointer items-start gap-2.5 rounded-[9px] border border-slate-900/[0.07] bg-white p-3 text-xs dark:border-white/[0.07] dark:bg-[#16161A]"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setPermSelected((prev) =>
                                  checked ? prev.filter((p) => p !== perm) : [...prev, perm],
                                )
                              }
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[#E25303]"
                            />
                            <span>
                              <strong className="font-semibold text-slate-900 dark:text-[#F5F3F1]">
                                {PARTNERSHIP_PERMISSION_LABELS[perm].label}
                              </strong>
                              <span className="mt-0.5 block text-[11px] text-slate-500">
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
                    className={mpBtnPrimary}
                  >
                    Assign Permissions
                  </button>
                </div>
              )}

              <div className="mt-6 divide-y divide-slate-900/[0.07] dark:divide-white/[0.07]">
                {staffPermissions.map((sp) => (
                  <div
                    key={sp.userId}
                    className="flex flex-wrap items-center justify-between gap-2 py-3.5 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                        {sp.handle}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">{sp.userId}</div>
                    </div>
                    <div className="font-mono text-slate-600 dark:text-[#A5A09B]">
                      {sp.isOwner
                        ? 'Hub Owner (full access)'
                        : `${sp.permissions.length} granted permissions`}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </PartnershipsShell>
  );
}
