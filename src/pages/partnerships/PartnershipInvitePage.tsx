import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  FileSignature,
  History,
  Save,
  Send,
  ShieldCheck,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {
  INVITATION_STATUS_LABELS,
  MAPLE_ECOSYSTEM_OVERVIEW,
  type MapleFirstTermsConfig,
  type PartnershipFormField,
  type PartnershipInvitationStatus,
  type PartnershipOrgSize,
  type PartnershipProposalSection,
} from '../../../shared/partnerships';
import {
  computeFormCompletion,
  DynamicFormRenderer,
} from '../../components/partnerships/DynamicFormRenderer';
import {
  mpBtnPrimary,
  mpBtnSecondary,
  mpInputClass,
  mpSelectClass,
  mpSurface,
  PartnerDossierShell,
  StatusLabel,
  type DossierChapterItem,
} from '../../components/partnerships/PartnershipsShell';
import {ProposalDocumentView} from '../../components/partnerships/ProposalDocumentView';
import {formatShortDate, partnershipTokenRequest} from '../../lib/partnershipsApi';
import {MapleLogo} from '../../components/CirrusLogo';

type InviteTab = 'welcome' | 'overview' | 'proposal' | 'form' | 'negotiation' | 'agreement';

interface PortalPayload {
  settings: {portalHeadline: string; portalIntro: string; brandPolicyText: string};
  invitation: {
    id: string;
    referenceCode: string;
    orgTypeSlug: string;
    orgTypeName: string;
    orgSize: PartnershipOrgSize;
    orgSizeLabel: string;
    partnershipLevel: string;
    partnershipLevelLabel: string;
    status: PartnershipInvitationStatus;
    expiresAtIso: string;
    requireIdentityVerification: boolean;
    isIdentityVerified: boolean;
    formSubmittedAtIso: string | null;
    partnerAcceptedAtIso: string | null;
    mapleApprovedAtIso: string | null;
  };
  organization: {
    id: string;
    name: string;
    websiteUrl: string | null;
    representativeName: string | null;
    representativeTitle: string | null;
    country: string | null;
    assignedRepHandle: string | null;
  } | null;
  formTemplate: {
    id: string;
    name: string;
    description: string;
    fields: PartnershipFormField[];
  } | null;
  submission: {
    id: string;
    answers: Record<string, unknown>;
    isDraft: boolean;
    submittedAtIso: string | null;
    reviewStatus: string;
    updatedAtIso: string;
  } | null;
  proposal: {
    id: string;
    title: string;
    subtitle: string;
    currentVersion: number;
    status: string;
    mapleFirstTerms: MapleFirstTermsConfig;
    sections: PartnershipProposalSection[];
    partnerResponseNote: string | null;
    partnerAcceptedAtIso: string | null;
    mapleApprovedAtIso: string | null;
    updatedAtIso: string;
    versions: Array<{
      id: string;
      versionNumber: number;
      title: string;
      changeSummary: string;
      authorSide: string;
      authorName: string;
      createdAtIso: string;
    }>;
  } | null;
  negotiations: Array<{
    id: string;
    sectionKey: string | null;
    entryType: string;
    senderSide: string;
    senderName: string;
    subject: string;
    body: string;
    resolutionStatus: string;
    resolvedByHandle: string | null;
    resolvedAtIso: string | null;
    createdAtIso: string;
  }>;
  agreement: {
    id: string;
    referenceCode: string;
    proposalVersion: number;
    title: string;
    termsBody: string;
    signingMode: string;
    status: string;
    effectiveDate: string | null;
    renewalDate: string | null;
    terminationNoticeDays: number;
    mapleApprovedAtIso: string | null;
    completedAtIso: string | null;
    acceptances: Array<{
      id: string;
      partyRole: string;
      signerName: string;
      signerTitle: string;
      signerEmail: string;
      signatureMethod: string;
      agreementVersion: number;
      acceptedAtIso: string;
    }>;
  } | null;
  activePartnership: {
    id: string;
    status: string;
    startDate: string;
    renewalDate: string | null;
    responsibleRepHandle: string | null;
  } | null;
}

interface PartnershipInvitePageProps {
  token: string;
  isDark: boolean;
  onToggleTheme: () => void;
  onOpenWorkspace: () => void;
}

const ECOSYSTEM_COMPONENTS = [
  {
    name: 'Maple Client',
    role: 'In-game experience',
    detail: 'Performance-oriented desktop client engineered around clarity and reliability.',
  },
  {
    name: 'Standalone Launcher',
    role: 'Distribution & updates',
    detail: 'Dedicated desktop application for managed releases, profiles, and account sessions.',
  },
  {
    name: 'Account Platform',
    role: 'Identity & security',
    detail: 'Unified authentication, verification, and entitlement architecture across surfaces.',
  },
  {
    name: 'Cosmetics Store',
    role: 'Verified catalog',
    detail: 'Curated, first-party digital items delivered directly through Maple infrastructure.',
  },
  {
    name: 'Support Infrastructure',
    role: 'Operational care',
    detail: 'Structured escalation and documentation keeping partners and players aligned.',
  },
];

export function PartnershipInvitePage({
  token,
  isDark,
  onToggleTheme,
  onOpenWorkspace,
}: PartnershipInvitePageProps) {
  const [activeTab, setActiveTab] = useState<InviteTab>('welcome');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{code?: string; message: string} | null>(null);
  const [portal, setPortal] = useState<PortalPayload | null>(null);

  const [formValues, setFormValues] = useState<Record<string, unknown>>({});
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [formBusy, setFormBusy] = useState(false);
  const [notice, setNotice] = useState<{ok: boolean; text: string} | null>(null);
  const [showProposalHistory, setShowProposalHistory] = useState(false);

  const [respMode, setRespMode] = useState<
    'accept_for_review' | 'request_changes' | 'question' | 'decline'
  >('accept_for_review');
  const [respNote, setRespNote] = useState('');
  const [respSectionKey, setRespSectionKey] = useState('');
  const [respSenderName, setRespSenderName] = useState('');
  const [respBusy, setRespBusy] = useState(false);

  const [signerName, setSignerName] = useState('');
  const [signerTitle, setSignerTitle] = useState('');
  const [signerEmail, setSignerEmail] = useState('');
  const [signerAck, setSignerAck] = useState(false);
  const [agreeBusy, setAgreeBusy] = useState(false);

  const loadPortal = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await partnershipTokenRequest<PortalPayload>(
      `/invite/${encodeURIComponent(token)}`,
      '',
      {method: 'GET'},
    );
    if (!res.ok || !res.data) {
      setError({
        code: res.code,
        message: res.error || 'This private partnership link could not be verified.',
      });
      setPortal(null);
    } else {
      setPortal(res.data);
      setFormValues(res.data.submission?.answers ?? {});
      if (res.data.organization?.representativeName) {
        setRespSenderName((prev) => prev || res.data!.organization!.representativeName || '');
        setSignerName((prev) => prev || res.data!.organization!.representativeName || '');
      }
      if (res.data.organization?.representativeTitle) {
        setSignerTitle((prev) => prev || res.data!.organization!.representativeTitle || '');
      }
    }
    setLoading(false);
  }, [token]);

  useEffect(() => {
    void loadPortal();
  }, [loadPortal]);

  const chapters: DossierChapterItem[] = useMemo(() => {
    const formDone = Boolean(portal?.invitation.formSubmittedAtIso);
    const respDone = Boolean(portal?.invitation.partnerAcceptedAtIso);
    const agrDone = Boolean(portal?.agreement?.completedAtIso);
    return [
      {id: 'welcome', index: '01', label: 'Welcome', shortLabel: 'Welcome'},
      {id: 'overview', index: '02', label: 'About Maple', shortLabel: 'Maple'},
      {
        id: 'proposal',
        index: '03',
        label: 'Proposal',
        shortLabel: 'Proposal',
        disabled: !portal?.proposal,
      },
      {
        id: 'form',
        index: '04',
        label: 'Partner Form',
        shortLabel: 'Form',
        completed: formDone,
        disabled: !portal?.formTemplate,
      },
      {
        id: 'negotiation',
        index: '05',
        label: 'Response & Q&A',
        shortLabel: 'Response',
        completed: respDone,
      },
      {
        id: 'agreement',
        index: '06',
        label: 'Agreement',
        shortLabel: 'Agreement',
        completed: agrDone,
      },
    ];
  }, [portal]);

  const formProgress = useMemo(() => {
    if (!portal?.formTemplate) return null;
    return computeFormCompletion(
      portal.formTemplate.fields,
      portal.invitation.orgTypeSlug,
      portal.invitation.orgSize,
      formValues,
    );
  }, [portal, formValues]);

  const goToTab = (tab: InviteTab) => {
    setNotice(null);
    setActiveTab(tab);
    window.scrollTo({top: 0, behavior: 'smooth'});
  };

  const handleSaveForm = async (isDraft: boolean) => {
    setFormBusy(true);
    setNotice(null);
    setFormErrors({});
    const res = await partnershipTokenRequest<{answers: Record<string, unknown>}>(
      '/invite/form',
      token,
      {
        method: 'POST',
        body: {
          answers: formValues,
          isDraft,
          senderName: respSenderName || portal?.organization?.representativeName || 'Partner',
        },
      },
    );
    if (!res.ok) {
      setFormErrors(res.fieldErrors ?? {});
      setNotice({ok: false, text: res.error || 'Please review the highlighted fields.'});
    } else {
      setNotice({
        ok: true,
        text: isDraft
          ? 'Draft progress saved securely.'
          : 'Your information has been submitted for Maple review.',
      });
      await loadPortal();
    }
    setFormBusy(false);
  };

  const handleRespond = async (e: FormEvent) => {
    e.preventDefault();
    setRespBusy(true);
    setNotice(null);
    const res = await partnershipTokenRequest('/invite/respond', token, {
      method: 'POST',
      body: {
        response: respMode,
        note: respNote,
        sectionKey: respSectionKey || undefined,
        senderName:
          respSenderName || portal?.organization?.representativeName || 'Partner Representative',
      },
    });
    if (!res.ok) {
      setNotice({ok: false, text: res.error || 'Unable to send your response.'});
    } else {
      setRespNote('');
      setNotice({
        ok: true,
        text:
          respMode === 'accept_for_review'
            ? 'Thank you. Your acceptance has moved this proposal into Maple’s final review queue. It does not activate the partnership automatically.'
            : respMode === 'decline'
              ? 'Your decline has been recorded.'
              : respMode === 'request_changes'
                ? 'Your modification request has been sent to the Maple representative.'
                : 'Your question has been logged for Maple review.',
      });
      await loadPortal();
    }
    setRespBusy(false);
  };

  const handleAcceptAgreement = async (e: FormEvent) => {
    e.preventDefault();
    if (!portal?.agreement) return;
    if (!signerAck) {
      setNotice({
        ok: false,
        text: 'Please confirm your authority and acknowledgement before recording acceptance.',
      });
      return;
    }
    setAgreeBusy(true);
    setNotice(null);
    const res = await partnershipTokenRequest<{
      agreementCompleted: boolean;
      activePartnershipId: string | null;
    }>('/invite/agreement/accept', token, {
      method: 'POST',
      body: {
        agreementId: portal.agreement.id,
        signerName,
        signerTitle,
        signerEmail,
        signatureMethod:
          portal.agreement.signingMode === 'document_execution'
            ? 'executed_document'
            : 'formal_acceptance',
        acknowledgementText: `Formal acceptance recorded for agreement ${portal.agreement.referenceCode} (proposal v${portal.agreement.proposalVersion}).`,
      },
    });
    if (!res.ok) {
      setNotice({ok: false, text: res.error || 'Unable to record agreement acceptance.'});
    } else {
      setNotice({
        ok: true,
        text: res.data?.agreementCompleted
          ? 'Both parties have completed the agreement. Your private Partner Workspace is now active.'
          : 'Your formal acceptance has been recorded. Activation will occur once Maple completes counter-acceptance.',
      });
      await loadPortal();
    }
    setAgreeBusy(false);
  };

  const downloadAgreementCopy = () => {
    if (!portal?.agreement) return;
    const text = [
      portal.agreement.title,
      `Reference: ${portal.agreement.referenceCode}`,
      `Proposal Version: v${portal.agreement.proposalVersion}`,
      `Effective Date: ${portal.agreement.effectiveDate ?? 'TBD'}`,
      `Status: ${portal.agreement.status}`,
      '',
      portal.agreement.termsBody,
      '',
      'Recorded Acceptances:',
      ...portal.agreement.acceptances.map(
        (a) =>
          `- ${a.partyRole.toUpperCase()}: ${a.signerName}, ${a.signerTitle} (${a.signerEmail}) at ${a.acceptedAtIso}`,
      ),
    ].join('\n');
    const blob = new Blob([text], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${portal.agreement.referenceCode}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <PartnerDossierShell
        chapters={chapters}
        activeChapterId={activeTab}
        onSelectChapter={(id) => setActiveTab(id as InviteTab)}
        isDark={isDark}
        onToggleTheme={onToggleTheme}
      >
        <div className="space-y-6">
          <div className="h-5 w-44 animate-pulse rounded bg-slate-200/80 dark:bg-white/[0.06]" />
          <div className="h-12 w-3/4 max-w-xl animate-pulse rounded-lg bg-slate-200/80 dark:bg-white/[0.06]" />
          <div className="h-56 animate-pulse rounded-[16px] bg-slate-200/60 dark:bg-white/[0.04]" />
        </div>
      </PartnerDossierShell>
    );
  }

  if (error || !portal) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F9F7F4] px-4 text-slate-900 dark:bg-[#0C0C0E] dark:text-[#F5F3F1]">
        <div className={`${mpSurface} w-full max-w-md p-8 sm:p-10`}>
          <div className="mb-6 flex items-center gap-2.5">
            <MapleLogo size="sm" />
            <span className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
              Maple Partnerships
            </span>
          </div>
          <AlertCircle className="h-7 w-7 text-[#E25303] dark:text-[#E47735]" aria-hidden="true" />
          <h1 className="mt-4 font-display text-xl font-bold tracking-tight text-slate-950 dark:text-[#F5F3F1]">
            {error?.code === 'INVITE_EXPIRED'
              ? 'Invitation Expired'
              : error?.code === 'INVITE_REVOKED'
                ? 'Invitation Revoked'
                : 'Invitation Unavailable'}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
            {error?.message || 'This private partnership invitation cannot be accessed.'}
          </p>
        </div>
      </div>
    );
  }

  const orgName = portal.organization?.name ?? 'Partner Organization';
  const partnerAcceptedAgr =
    portal.agreement?.acceptances.some((a) => a.partyRole === 'partner') ?? false;
  const mapleAcceptedAgr =
    portal.agreement?.acceptances.some((a) => a.partyRole === 'maple') ?? false;

  const processStages = [
    {
      label: 'Invitation Issued',
      detail: portal.invitation.referenceCode,
      done: true,
      current: false,
    },
    {
      label: 'Information Submitted',
      detail: portal.invitation.formSubmittedAtIso
        ? formatShortDate(portal.invitation.formSubmittedAtIso)
        : 'Pending',
      done: Boolean(portal.invitation.formSubmittedAtIso),
      current: !portal.invitation.formSubmittedAtIso,
    },
    {
      label: 'Partner Review',
      detail: portal.invitation.partnerAcceptedAtIso
        ? formatShortDate(portal.invitation.partnerAcceptedAtIso)
        : 'In review',
      done: Boolean(portal.invitation.partnerAcceptedAtIso),
      current:
        Boolean(portal.invitation.formSubmittedAtIso) && !portal.invitation.partnerAcceptedAtIso,
    },
    {
      label: 'Maple Approval',
      detail: portal.invitation.mapleApprovedAtIso
        ? formatShortDate(portal.invitation.mapleApprovedAtIso)
        : 'Pending review',
      done: Boolean(portal.invitation.mapleApprovedAtIso),
      current:
        Boolean(portal.invitation.partnerAcceptedAtIso) && !portal.invitation.mapleApprovedAtIso,
    },
    {
      label: 'Agreement & Activation',
      detail: portal.activePartnership
        ? `Active ${portal.activePartnership.startDate}`
        : portal.agreement
          ? 'Ready for acceptance'
          : 'Awaiting approval',
      done: Boolean(portal.activePartnership),
      current: Boolean(portal.agreement) && !portal.activePartnership,
    },
  ];

  return (
    <PartnerDossierShell
      organizationName={orgName}
      referenceCode={portal.invitation.referenceCode}
      status={portal.invitation.status}
      statusLabel={INVITATION_STATUS_LABELS[portal.invitation.status]}
      chapters={chapters}
      activeChapterId={activeTab}
      onSelectChapter={(id) => goToTab(id as InviteTab)}
      isDark={isDark}
      onToggleTheme={onToggleTheme}
      headerAction={
        portal.activePartnership ? (
          <button
            type="button"
            onClick={onOpenWorkspace}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[9px] bg-[#E25303] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] whitespace-nowrap"
          >
            <span>Open Workspace</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : undefined
      }
    >
      {notice && (
        <div
          role={notice.ok ? 'status' : 'alert'}
          className={`mb-8 flex items-start gap-2.5 rounded-[12px] border px-4 py-3 text-sm ${
            notice.ok
              ? 'border-emerald-600/20 bg-emerald-500/[0.06] text-emerald-900 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-200'
              : 'border-red-600/20 bg-red-500/[0.06] text-red-800 dark:border-red-400/20 dark:bg-red-500/10 dark:text-red-200'
          }`}
        >
          {notice.ok ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* ==================== 01. EXECUTIVE WELCOME ==================== */}
      {activeTab === 'welcome' && (
        <div className="space-y-12">
          <section className="grid gap-10 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,0.85fr)] lg:items-start lg:gap-14">
            {/* Left Editorial Introduction */}
            <div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-[#C74602] dark:text-[#F09A5A]">
                <span>Private Invitation</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{portal.invitation.referenceCode}</span>
              </div>

              <h1 className="mt-5 font-display text-[34px] font-bold leading-[1.08] tracking-[-0.03em] text-slate-950 text-balance sm:text-[46px] dark:text-[#F5F3F1]">
                {portal.settings.portalHeadline}
              </h1>

              <p className="mt-4 font-display text-lg font-medium text-slate-700 dark:text-[#C8C2BC]">
                Prepared exclusively for{' '}
                <span className="font-semibold text-slate-950 dark:text-[#F5F3F1]">{orgName}</span>
                {portal.organization?.representativeName
                  ? `, attention ${portal.organization.representativeName}.`
                  : '.'}
              </p>

              <p className="mt-5 max-w-[60ch] text-[15px] leading-[1.72] text-slate-600 dark:text-[#A5A09B]">
                {portal.settings.portalIntro || MAPLE_ECOSYSTEM_OVERVIEW.summary}
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => goToTab('proposal')}
                  disabled={!portal.proposal}
                  className={mpBtnPrimary}
                >
                  <span>Review Proposal</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => goToTab('form')}
                  disabled={!portal.formTemplate}
                  className={mpBtnSecondary}
                >
                  <span>
                    {portal.invitation.formSubmittedAtIso
                      ? 'View Submitted Form'
                      : 'Complete Partner Form'}
                  </span>
                </button>
              </div>
            </div>

            {/* Right Hairline Dossier Ledger */}
            <aside className={`${mpSurface} p-6 sm:p-7`}>
              <div className="flex items-center justify-between border-b border-slate-900/[0.08] pb-4 dark:border-white/[0.08]">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400 dark:text-[#78726E]">
                  Invitation Summary
                </span>
                <StatusLabel
                  status={portal.invitation.status}
                  label={INVITATION_STATUS_LABELS[portal.invitation.status]}
                />
              </div>

              <dl className="divide-y divide-slate-900/[0.06] text-xs dark:divide-white/[0.06]">
                <div className="flex items-baseline justify-between gap-4 py-3.5">
                  <dt className="text-slate-500 dark:text-[#8E8883]">Organization</dt>
                  <dd className="text-right font-semibold text-slate-950 dark:text-[#F5F3F1]">
                    {orgName}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-4 py-3.5">
                  <dt className="text-slate-500 dark:text-[#8E8883]">Classification</dt>
                  <dd className="text-right font-medium text-slate-800 dark:text-[#D5CFC9]">
                    {portal.invitation.orgTypeName} · {portal.invitation.orgSizeLabel}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-4 py-3.5">
                  <dt className="text-slate-500 dark:text-[#8E8883]">Partnership Track</dt>
                  <dd className="text-right font-medium text-slate-800 dark:text-[#D5CFC9]">
                    {portal.invitation.partnershipLevelLabel}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-4 py-3.5">
                  <dt className="text-slate-500 dark:text-[#8E8883]">Maple Representative</dt>
                  <dd className="text-right font-medium text-slate-800 dark:text-[#D5CFC9]">
                    {portal.organization?.assignedRepHandle || 'Maple Partnerships Team'}
                  </dd>
                </div>
                {portal.proposal && (
                  <div className="flex items-baseline justify-between gap-4 py-3.5">
                    <dt className="text-slate-500 dark:text-[#8E8883]">Proposal Version</dt>
                    <dd className="font-mono font-semibold text-slate-950 tabular-nums dark:text-[#F5F3F1]">
                      v{portal.proposal.currentVersion}.0
                    </dd>
                  </div>
                )}
                <div className="flex items-baseline justify-between gap-4 py-3.5">
                  <dt className="text-slate-500 dark:text-[#8E8883]">Link Valid Until</dt>
                  <dd className="font-mono font-semibold text-slate-950 tabular-nums dark:text-[#F5F3F1]">
                    {formatShortDate(portal.invitation.expiresAtIso)}
                  </dd>
                </div>
              </dl>

              <button
                type="button"
                onClick={() => goToTab('overview')}
                className="mt-4 flex w-full items-center justify-between border-t border-slate-900/[0.08] pt-4 text-xs font-semibold text-[#C74602] transition-colors hover:text-[#9E3500] dark:border-white/[0.08] dark:text-[#F09A5A] dark:hover:text-[#F7BE93]"
              >
                <span>Read the Maple Overview</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </aside>
          </section>

          {/* Horizontal 5-Stage Process Track */}
          <section className="border-t border-slate-900/[0.09] pt-8 dark:border-white/[0.08]">
            <div className="mb-5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400 dark:text-[#78726E]">
              Partnership Progression
            </div>
            <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-5">
              {processStages.map((stage, idx) => (
                <li
                  key={stage.label}
                  className={`border-t-2 pt-3.5 ${
                    stage.done
                      ? 'border-emerald-600 dark:border-emerald-400'
                      : stage.current
                        ? 'border-[#E25303] dark:border-[#E47735]'
                        : 'border-slate-900/[0.10] dark:border-white/[0.10]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-medium text-slate-400 tabular-nums dark:text-[#6E6864]">
                      0{idx + 1}
                    </span>
                    {stage.done && (
                      <Check
                        className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <div className="mt-1.5 text-xs font-semibold text-slate-950 dark:text-[#F5F3F1]">
                    {stage.label}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-[#8E8883]">
                    {stage.detail}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}

      {/* ==================== 02. EDITORIAL MAPLE OVERVIEW ==================== */}
      {activeTab === 'overview' && (
        <div className="space-y-12">
          <header className="max-w-3xl border-b border-slate-900/[0.09] pb-8 dark:border-white/[0.08]">
            <div className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[#C74602] dark:text-[#F09A5A]">
              {MAPLE_ECOSYSTEM_OVERVIEW.tagline}
            </div>
            <h1 className="mt-3 font-display text-[32px] font-bold leading-[1.1] tracking-[-0.03em] text-slate-950 text-balance sm:text-[42px] dark:text-[#F5F3F1]">
              About the Maple Ecosystem
            </h1>
            <p className="mt-4 max-w-[65ch] text-[15px] leading-[1.75] text-slate-600 dark:text-[#A5A09B]">
              {MAPLE_ECOSYSTEM_OVERVIEW.summary}
            </p>
          </header>

          {/* Editorial Monograph Chapters (hairline rules, no 4-box grid) */}
          <div className="divide-y divide-slate-900/[0.08] dark:divide-white/[0.08]">
            {MAPLE_ECOSYSTEM_OVERVIEW.pillars.map((pillar, idx) => (
              <section
                key={pillar.title}
                className="grid gap-4 py-8 md:grid-cols-[240px_minmax(0,1fr)] md:gap-10"
              >
                <div>
                  <span className="font-mono text-xs font-medium text-[#C74602] tabular-nums dark:text-[#F09A5A]">
                    0{idx + 1} / 0{MAPLE_ECOSYSTEM_OVERVIEW.pillars.length}
                  </span>
                  <h2 className="mt-1.5 font-display text-xl font-bold tracking-tight text-slate-950 dark:text-[#F5F3F1]">
                    {pillar.title}
                  </h2>
                </div>
                <p className="max-w-[66ch] text-[15px] leading-[1.78] text-slate-700 dark:text-[#C8C2BC]">
                  {pillar.body}
                </p>
              </section>
            ))}
          </div>

          {/* Ecosystem Architecture Suite */}
          <section className={`${mpSurface} p-6 sm:p-8`}>
            <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-900/[0.08] pb-4 dark:border-white/[0.08]">
              <h2 className="font-display text-lg font-bold tracking-tight text-slate-950 dark:text-[#F5F3F1]">
                Core Product Suite
              </h2>
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-400 dark:text-[#78726E]">
                Integrated Architecture
              </span>
            </div>
            <div className="divide-y divide-slate-900/[0.06] dark:divide-white/[0.06]">
              {ECOSYSTEM_COMPONENTS.map((comp) => (
                <div
                  key={comp.name}
                  className="grid gap-1 py-3.5 sm:grid-cols-[200px_160px_minmax(0,1fr)] sm:items-baseline sm:gap-4"
                >
                  <div className="font-display text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                    {comp.name}
                  </div>
                  <div className="font-mono text-[11px] text-[#C74602] dark:text-[#F09A5A]">
                    {comp.role}
                  </div>
                  <div className="text-sm text-slate-600 dark:text-[#A5A09B]">{comp.detail}</div>
                </div>
              ))}
            </div>
          </section>

          {/* Governance Principles */}
          <section className="grid gap-6 border-t border-slate-900/[0.09] pt-8 md:grid-cols-[240px_minmax(0,1fr)] md:gap-10 dark:border-white/[0.08]">
            <div className="flex items-start gap-2.5">
              <ShieldCheck
                className="mt-1 h-4 w-4 shrink-0 text-[#E25303] dark:text-[#E47735]"
                aria-hidden="true"
              />
              <h2 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                Principles Governing Every Partnership
              </h2>
            </div>
            <ul className="space-y-3 text-sm leading-relaxed text-slate-700 dark:text-[#C8C2BC]">
              <li className="border-b border-slate-900/[0.06] pb-3 dark:border-white/[0.06]">
                Every partnership is individually structured around clear, written deliverables.
              </li>
              <li className="border-b border-slate-900/[0.06] pb-3 dark:border-white/[0.06]">
                Organization size does not dictate automatic privileges, placement, or terms.
              </li>
              <li className="border-b border-slate-900/[0.06] pb-3 dark:border-white/[0.06]">
                Exclusivity is disabled by default unless explicitly negotiated and signed.
              </li>
              <li>
                No partnership becomes active without explicit Maple approval and completed
                agreement acceptance.
              </li>
            </ul>
          </section>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={!portal.proposal}
              onClick={() => goToTab('proposal')}
              className={mpBtnPrimary}
            >
              <span>Continue to Proposal</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* ==================== 03. PARTNERSHIP PROPOSAL ==================== */}
      {activeTab === 'proposal' && portal.proposal && (
        <div className="space-y-6">
          <ProposalDocumentView
            title={portal.proposal.title}
            subtitle={portal.proposal.subtitle}
            version={portal.proposal.currentVersion}
            status={portal.proposal.status}
            referenceCode={portal.invitation.referenceCode}
            organizationName={orgName}
            sections={portal.proposal.sections}
            mapleFirstTerms={portal.proposal.mapleFirstTerms}
            updatedAtIso={portal.proposal.updatedAtIso}
          />

          <div className={`${mpSurface} px-6 py-4`}>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-[#A5A09B]">
                <span className="font-mono font-semibold text-slate-900 tabular-nums dark:text-[#F5F3F1]">
                  {portal.proposal.versions.length} version
                  {portal.proposal.versions.length === 1 ? '' : 's'} recorded
                </span>
                {portal.proposal.versions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowProposalHistory((v) => !v)}
                    className="inline-flex items-center gap-1.5 font-semibold text-[#C74602] hover:underline dark:text-[#F09A5A]"
                  >
                    <History className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{showProposalHistory ? 'Hide History' : 'View Revision Log'}</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {portal.formTemplate && (
                  <button
                    type="button"
                    onClick={() => goToTab('form')}
                    className={mpBtnSecondary}
                  >
                    <span>Partner Form</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => goToTab('negotiation')}
                  className={mpBtnPrimary}
                >
                  <span>Respond to Proposal</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {showProposalHistory && portal.proposal.versions.length > 0 && (
              <div className="mt-4 divide-y divide-slate-900/[0.06] border-t border-slate-900/[0.08] pt-3 dark:divide-white/[0.06] dark:border-white/[0.08]">
                {portal.proposal.versions.map((v) => (
                  <div
                    key={v.id}
                    className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 text-xs"
                  >
                    <div>
                      <span className="font-mono font-semibold text-slate-950 tabular-nums dark:text-[#F5F3F1]">
                        v{v.versionNumber}.0
                      </span>
                      <span className="ml-2 text-slate-700 dark:text-[#D5CFC9]">
                        {v.changeSummary}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-[#78726E]">
                      {v.authorName} · {formatShortDate(v.createdAtIso)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== 04. DYNAMIC INTAKE FORM ==================== */}
      {activeTab === 'form' && portal.formTemplate && (
        <div className="mx-auto max-w-[780px] space-y-6">
          <header className="border-b border-slate-900/[0.08] pb-6 dark:border-white/[0.08]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-[#C74602] dark:text-[#F09A5A]">
                {portal.invitation.orgTypeName} · {portal.invitation.orgSizeLabel}
              </span>
              {portal.submission?.submittedAtIso && (
                <StatusLabel
                  status="submitted"
                  label={`Submitted ${formatShortDate(portal.submission.submittedAtIso)}`}
                />
              )}
            </div>
            <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl dark:text-[#F5F3F1]">
              {portal.formTemplate.name}
            </h1>
            {portal.formTemplate.description && (
              <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                {portal.formTemplate.description}
              </p>
            )}

            {formProgress && formProgress.requiredCount > 0 && (
              <div className="mt-5">
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-600 dark:text-[#A5A09B]">
                    Required questions completed
                  </span>
                  <span className="font-mono font-semibold text-slate-950 tabular-nums dark:text-[#F5F3F1]">
                    {formProgress.requiredAnswered} / {formProgress.requiredCount} (
                    {formProgress.percent}%)
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-900/[0.07] dark:bg-white/[0.08]">
                  <div
                    className="h-full rounded-full bg-[#E25303] transition-[width] duration-200 dark:bg-[#E47735]"
                    style={{width: `${formProgress.percent}%`}}
                  />
                </div>
              </div>
            )}
          </header>

          <div className={`${mpSurface} p-6 sm:p-8`}>
            <DynamicFormRenderer
              fields={portal.formTemplate.fields}
              orgTypeSlug={portal.invitation.orgTypeSlug}
              orgSize={portal.invitation.orgSize}
              values={formValues}
              onChange={(key, val) => setFormValues((prev) => ({...prev, [key]: val}))}
              errors={formErrors}
              inviteToken={token}
              senderName={respSenderName || portal.organization?.representativeName || 'Partner'}
            />
          </div>

          {/* Sticky Bottom Form Action Bar */}
          <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-slate-900/[0.10] bg-white/95 px-5 py-3.5 shadow-lg backdrop-blur-md dark:border-white/[0.10] dark:bg-[#16161A]/95">
            <div className="text-xs text-slate-500 dark:text-[#8E8883]">
              {portal.submission?.updatedAtIso
                ? `Last saved ${formatShortDate(portal.submission.updatedAtIso)}`
                : 'Save a draft at any time to continue later.'}
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={formBusy}
                onClick={() => void handleSaveForm(true)}
                className={mpBtnSecondary}
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                <span>Save Draft</span>
              </button>
              <button
                type="button"
                disabled={formBusy}
                onClick={() => void handleSaveForm(false)}
                className={mpBtnPrimary}
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>{formBusy ? 'Submitting…' : 'Submit Information'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 05. NEGOTIATION & RESPONSE ==================== */}
      {activeTab === 'negotiation' && (
        <div className="space-y-8">
          <header className="max-w-2xl border-b border-slate-900/[0.08] pb-5 dark:border-white/[0.08]">
            <div className="font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-[#C74602] dark:text-[#F09A5A]">
              Proposal Dialogue
            </div>
            <h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl dark:text-[#F5F3F1]">
              Response & Questions
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
              Accepting moves this proposal into Maple’s final review queue. It does not activate a
              partnership automatically.
            </p>
          </header>

          <div className="grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start">
            <form onSubmit={handleRespond} className={`${mpSurface} p-6 sm:p-7`}>
              <div className="grid gap-2 sm:grid-cols-2">
                {(
                  [
                    {
                      id: 'accept_for_review',
                      label: 'Accept for Review',
                      hint: 'Send to Maple for final approval',
                    },
                    {
                      id: 'request_changes',
                      label: 'Request Modifications',
                      hint: 'Propose clause adjustments',
                    },
                    {
                      id: 'question',
                      label: 'Ask a Question',
                      hint: 'Clarify scope or expectations',
                    },
                    {
                      id: 'decline',
                      label: 'Decline Proposal',
                      hint: 'Close this invitation politely',
                    },
                  ] as const
                ).map((opt) => {
                  const selected = respMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setRespMode(opt.id)}
                      className={`rounded-[11px] border p-3.5 text-left transition-colors ${
                        selected
                          ? 'border-[#E25303] bg-[#E25303]/[0.06] dark:border-[#E47735] dark:bg-[#C65A24]/[0.14]'
                          : 'border-slate-900/[0.10] bg-white hover:border-slate-900/[0.20] dark:border-white/[0.08] dark:bg-[#19191D] dark:hover:border-white/[0.18]'
                      }`}
                    >
                      <div
                        className={`text-xs font-semibold ${
                          selected
                            ? 'text-[#B83E00] dark:text-[#F5A870]'
                            : 'text-slate-900 dark:text-[#F5F3F1]'
                        }`}
                      >
                        {opt.label}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8E8883]">
                        {opt.hint}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="mt-6 space-y-4">
                <div>
                  <label
                    htmlFor="mp-resp-sender"
                    className="mb-1.5 block text-xs font-semibold text-slate-800 dark:text-[#D5CFC9]"
                  >
                    Your Name
                  </label>
                  <input
                    id="mp-resp-sender"
                    type="text"
                    value={respSenderName}
                    onChange={(e) => setRespSenderName(e.target.value)}
                    placeholder="Authorized representative name"
                    className={mpInputClass}
                  />
                </div>

                {(respMode === 'request_changes' || respMode === 'question') && portal.proposal && (
                  <div>
                    <label
                      htmlFor="mp-resp-section"
                      className="mb-1.5 block text-xs font-semibold text-slate-800 dark:text-[#D5CFC9]"
                    >
                      Related Proposal Section (Optional)
                    </label>
                    <select
                      id="mp-resp-section"
                      value={respSectionKey}
                      onChange={(e) => setRespSectionKey(e.target.value)}
                      className={mpSelectClass}
                    >
                      <option value="">General proposal</option>
                      {portal.proposal.sections.map((sec) => (
                        <option key={sec.id} value={sec.key}>
                          {sec.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="mp-resp-note"
                    className="mb-1.5 block text-xs font-semibold text-slate-800 dark:text-[#D5CFC9]"
                  >
                    {respMode === 'accept_for_review'
                      ? 'Optional Note'
                      : 'Details / Requested Changes'}
                  </label>
                  <textarea
                    id="mp-resp-note"
                    rows={5}
                    value={respNote}
                    onChange={(e) => setRespNote(e.target.value)}
                    placeholder="Share clear, concise context for your Maple representative."
                    className={mpInputClass}
                  />
                </div>

                <button type="submit" disabled={respBusy} className={`${mpBtnPrimary} w-full`}>
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>{respBusy ? 'Submitting…' : 'Submit Response'}</span>
                </button>
              </div>
            </form>

            {/* Chronological Ledger */}
            <aside className={`${mpSurface} p-6 sm:p-7`}>
              <div className="flex items-center justify-between border-b border-slate-900/[0.08] pb-4 dark:border-white/[0.08]">
                <h2 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                  Recorded Correspondence
                </h2>
                <span className="font-mono text-xs text-slate-400 tabular-nums dark:text-[#78726E]">
                  {portal.negotiations.length}
                </span>
              </div>

              {portal.negotiations.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500 dark:text-[#8E8883]">
                  No questions or modification requests have been recorded yet.
                </p>
              ) : (
                <ul className="divide-y divide-slate-900/[0.07] dark:divide-white/[0.07]">
                  {portal.negotiations.map((n) => (
                    <li key={n.id} className="py-4 first:pt-4 last:pb-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs">
                          <span className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                            {n.senderName}
                          </span>
                          <span className="ml-1.5 font-mono text-[10px] uppercase tracking-[0.06em] text-slate-400 dark:text-[#78726E]">
                            {n.senderSide === 'maple' ? 'Maple' : 'Partner'}
                          </span>
                        </div>
                        <StatusLabel
                          status={
                            n.resolutionStatus === 'open' ? 'negotiating' : n.resolutionStatus
                          }
                          label={n.resolutionStatus}
                        />
                      </div>
                      {n.subject && (
                        <div className="mt-1.5 text-xs font-semibold text-[#C74602] dark:text-[#F09A5A]">
                          {n.subject}
                        </div>
                      )}
                      <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-slate-700 dark:text-[#D5CFC9]">
                        {n.body}
                      </p>
                      <div className="mt-2 font-mono text-[11px] text-slate-400 tabular-nums dark:text-[#6E6864]">
                        {formatShortDate(n.createdAtIso)}
                        {n.sectionKey ? ` · Section: ${n.sectionKey}` : ''}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </aside>
          </div>
        </div>
      )}

      {/* ==================== 06. FORMAL AGREEMENT EXECUTION ==================== */}
      {activeTab === 'agreement' && (
        <div className="space-y-6">
          {!portal.agreement ? (
            <div className={`${mpSurface} px-6 py-16 text-center`}>
              <FileSignature
                className="mx-auto h-9 w-9 text-slate-300 dark:text-[#4F4A46]"
                aria-hidden="true"
              />
              <h1 className="mt-4 font-display text-xl font-bold text-slate-950 dark:text-[#F5F3F1]">
                Agreement Pending Maple Approval
              </h1>
              <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                A finalized agreement document will appear here once Maple reviews your submitted
                information and formally approves the proposal terms.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              <article className={`${mpSurface} overflow-hidden`}>
                <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-900/[0.08] px-6 py-7 sm:px-9 dark:border-white/[0.08]">
                  <div>
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-[#C74602] tabular-nums dark:text-[#F09A5A]">
                        {portal.agreement.referenceCode} · Proposal v
                        {portal.agreement.proposalVersion}.0
                      </span>
                      <StatusLabel status={portal.agreement.status} />
                    </div>
                    <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-slate-950 sm:text-[30px] dark:text-[#F5F3F1]">
                      {portal.agreement.title}
                    </h1>
                  </div>
                  <button
                    type="button"
                    onClick={downloadAgreementCopy}
                    className={mpBtnSecondary}
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span>Download Copy</span>
                  </button>
                </header>

                {/* Dual-Party Execution Status */}
                <div className="grid gap-4 border-b border-slate-900/[0.08] bg-[#FAF8F5] px-6 py-5 sm:grid-cols-2 sm:px-9 dark:border-white/[0.08] dark:bg-[#101013]">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400 dark:text-[#78726E]">
                        Partner Acceptance
                      </div>
                      <div className="mt-1 text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                        {orgName}
                      </div>
                    </div>
                    <StatusLabel
                      status={partnerAcceptedAgr ? 'accepted' : 'pending'}
                      label={partnerAcceptedAgr ? 'Recorded' : 'Awaiting'}
                    />
                  </div>
                  <div className="flex items-start justify-between gap-3 border-t border-slate-900/[0.07] pt-4 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0 dark:border-white/[0.07]">
                    <div>
                      <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400 dark:text-[#78726E]">
                        Maple Counter-Acceptance
                      </div>
                      <div className="mt-1 text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                        Maple Partnerships
                      </div>
                    </div>
                    <StatusLabel
                      status={mapleAcceptedAgr ? 'accepted' : 'pending'}
                      label={mapleAcceptedAgr ? 'Recorded' : 'Pending'}
                    />
                  </div>
                </div>

                {/* Agreement Terms Sheet */}
                <div className="px-6 py-7 sm:px-9">
                  <div className="max-h-[420px] overflow-y-auto whitespace-pre-line rounded-[12px] border border-slate-900/[0.08] bg-[#FCFBF9] p-6 font-sans text-sm leading-[1.75] text-slate-700 dark:border-white/[0.07] dark:bg-[#0F0F12] dark:text-[#D5CFC9]">
                    {portal.agreement.termsBody}
                  </div>

                  {portal.agreement.acceptances.length > 0 && (
                    <div className="mt-6 border-t border-slate-900/[0.08] pt-5 dark:border-white/[0.08]">
                      <h2 className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-400 dark:text-[#78726E]">
                        Audit Record of Acceptances
                      </h2>
                      <ul className="mt-3 divide-y divide-slate-900/[0.06] dark:divide-white/[0.06]">
                        {portal.agreement.acceptances.map((a) => (
                          <li
                            key={a.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <CheckCircle2
                                className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                                aria-hidden="true"
                              />
                              <span className="font-mono font-semibold uppercase text-slate-500 dark:text-[#8E8883]">
                                {a.partyRole}
                              </span>
                              <span className="font-semibold text-slate-900 dark:text-[#F5F3F1]">
                                {a.signerName}
                              </span>
                              <span className="text-slate-500 dark:text-[#8E8883]">
                                {a.signerTitle} · {a.signerEmail}
                              </span>
                            </div>
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums dark:text-[#78726E]">
                              {formatShortDate(a.acceptedAtIso)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {!partnerAcceptedAgr && portal.agreement.status !== 'completed' && (
                    <form
                      onSubmit={handleAcceptAgreement}
                      className="mt-7 space-y-5 border-t border-slate-900/[0.08] pt-7 dark:border-white/[0.08]"
                    >
                      <div>
                        <h2 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                          Record Formal Partner Acceptance
                        </h2>
                        <p className="mt-1 text-xs text-slate-500 dark:text-[#8E8883]">
                          Complete this execution block as an authorized representative of {orgName}.
                        </p>
                      </div>
                      <div className="grid gap-4 sm:grid-cols-3">
                        <div>
                          <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                            Authorized Signer Name
                          </label>
                          <input
                            type="text"
                            required
                            value={signerName}
                            onChange={(e) => setSignerName(e.target.value)}
                            className={mpInputClass}
                          />
                        </div>
                        <div>
                          <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                            Title / Position
                          </label>
                          <input
                            type="text"
                            required
                            value={signerTitle}
                            onChange={(e) => setSignerTitle(e.target.value)}
                            className={mpInputClass}
                          />
                        </div>
                        <div>
                          <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                            Business Email
                          </label>
                          <input
                            type="email"
                            required
                            value={signerEmail}
                            onChange={(e) => setSignerEmail(e.target.value)}
                            className={mpInputClass}
                          />
                        </div>
                      </div>
                      <label className="flex cursor-pointer items-start gap-3 rounded-[11px] border border-slate-900/[0.09] bg-[#FAF8F5] p-4 text-xs leading-relaxed text-slate-700 dark:border-white/[0.08] dark:bg-[#101013] dark:text-[#C8C2BC]">
                        <input
                          type="checkbox"
                          checked={signerAck}
                          onChange={(e) => setSignerAck(e.target.checked)}
                          className="mt-0.5 h-4 w-4 shrink-0 accent-[#E25303]"
                        />
                        <span>
                          I confirm I am authorized to submit formal acceptance of agreement{' '}
                          <span className="font-mono font-semibold">
                            {portal.agreement.referenceCode}
                          </span>
                          . Where legally binding e-signatures are required, an executed document
                          copy must also be attached.
                        </span>
                      </label>
                      <button type="submit" disabled={agreeBusy} className={mpBtnPrimary}>
                        <span>{agreeBusy ? 'Recording…' : 'Record Formal Acceptance'}</span>
                      </button>
                    </form>
                  )}
                </div>
              </article>
            </div>
          )}
        </div>
      )}
    </PartnerDossierShell>
  );
}
