import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Compass,
  FileSignature,
  FileText,
  Home,
  MessageSquare,
  Save,
  Send,
  ShieldCheck,
} from 'lucide-react';
import {useCallback, useEffect, useState, type FormEvent} from 'react';
import {
  INVITATION_STATUS_LABELS,
  MAPLE_ECOSYSTEM_OVERVIEW,
  type MapleFirstTermsConfig,
  type PartnershipFormField,
  type PartnershipInvitationStatus,
  type PartnershipOrgSize,
  type PartnershipProposalSection,
} from '../../../shared/partnerships';
import {DynamicFormRenderer} from '../../components/partnerships/DynamicFormRenderer';
import {PartnershipsShell, type PartnershipsNavItem} from '../../components/partnerships/PartnershipsShell';
import {ProposalDocumentView} from '../../components/partnerships/ProposalDocumentView';
import {formatShortDate, partnershipTokenRequest, statusColorClass} from '../../lib/partnershipsApi';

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

  const [respMode, setRespMode] = useState<'accept_for_review' | 'request_changes' | 'question' | 'decline'>('accept_for_review');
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
      setError({code: res.code, message: res.error || 'This private partnership link could not be verified.'});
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

  const navItems: PartnershipsNavItem[] = [
    {id: 'welcome', label: 'Executive Welcome', icon: <Home className="h-4 w-4" />, group: 'Invitation'},
    {id: 'overview', label: 'Maple Overview', icon: <Compass className="h-4 w-4" />, group: 'Invitation'},
    {id: 'proposal', label: 'Partnership Proposal', icon: <FileText className="h-4 w-4" />, group: 'Review'},
    {id: 'form', label: 'Partner Information', icon: <ClipboardList className="h-4 w-4" />, group: 'Review'},
    {id: 'negotiation', label: 'Response & Questions', icon: <MessageSquare className="h-4 w-4" />, group: 'Review'},
    {id: 'agreement', label: 'Agreement', icon: <FileSignature className="h-4 w-4" />, group: 'Execution'},
  ];

  const handleSaveForm = async (isDraft: boolean) => {
    setFormBusy(true);
    setNotice(null);
    setFormErrors({});
    const res = await partnershipTokenRequest<{answers: Record<string, unknown>}>(
      '/invite/form',
      token,
      {
        method: 'POST',
        body: {answers: formValues, isDraft, senderName: respSenderName || portal?.organization?.representativeName || 'Partner'},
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
        senderName: respSenderName || portal?.organization?.representativeName || 'Partner Representative',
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
      setNotice({ok: false, text: 'Please confirm your authority and acknowledgement before recording acceptance.'});
      return;
    }
    setAgreeBusy(true);
    setNotice(null);
    const res = await partnershipTokenRequest<{agreementCompleted: boolean; activePartnershipId: string | null}>(
      '/invite/agreement/accept',
      token,
      {
        method: 'POST',
        body: {
          agreementId: portal.agreement.id,
          signerName,
          signerTitle,
          signerEmail,
          signatureMethod: portal.agreement.signingMode === 'document_execution' ? 'executed_document' : 'formal_acceptance',
          acknowledgementText: `Formal acceptance recorded for agreement ${portal.agreement.referenceCode} (proposal v${portal.agreement.proposalVersion}).`,
        },
      },
    );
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
        (a) => `- ${a.partyRole.toUpperCase()}: ${a.signerName}, ${a.signerTitle} (${a.signerEmail}) at ${a.acceptedAtIso}`,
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
      <PartnershipsShell
        portalLabel="Private Invitation"
        navItems={navItems}
        activeNavId={activeTab}
        onSelectNav={(id) => setActiveTab(id as InviteTab)}
        isDark={isDark}
        onToggleTheme={onToggleTheme}
      >
        <div className="space-y-4">
          <div className="h-8 w-64 animate-pulse rounded-lg bg-slate-200/80 dark:bg-white/[0.06]" />
          <div className="h-44 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-white/[0.04]" />
        </div>
      </PartnershipsShell>
    );
  }

  if (error || !portal) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF8F6] px-4 text-slate-900 dark:bg-[#0D0D0F] dark:text-[#F5F3F1]">
        <div className="w-full max-w-md rounded-2xl border border-slate-900/10 bg-white p-8 text-center dark:border-[#302A27] dark:bg-[#141418]">
          <AlertCircle className="mx-auto h-9 w-9 text-[#E25303]" aria-hidden="true" />
          <h1 className="mt-4 font-display text-xl font-bold text-slate-950 dark:text-[#F5F3F1]">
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
  const partnerAcceptedAgr = portal.agreement?.acceptances.some((a) => a.partyRole === 'partner') ?? false;

  return (
    <PartnershipsShell
      portalLabel="Private Invitation Portal"
      contextTitle={orgName}
      contextSubtitle={portal.invitation.referenceCode}
      navItems={navItems}
      activeNavId={activeTab}
      onSelectNav={(id) => {
        setNotice(null);
        setActiveTab(id as InviteTab);
      }}
      isDark={isDark}
      onToggleTheme={onToggleTheme}
      headerAction={
        portal.activePartnership ? (
          <button
            type="button"
            onClick={onOpenWorkspace}
            className="rounded-lg bg-[#E25303] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#C74602] whitespace-nowrap shrink-0"
          >
            Open Workspace
          </button>
        ) : undefined
      }
    >
      {notice && (
        <div
          role={notice.ok ? 'status' : 'alert'}
          className={`mb-6 rounded-xl border px-4 py-3 text-sm ${
            notice.ok
              ? 'border-emerald-500/25 bg-emerald-500/8 text-emerald-800 dark:text-emerald-300'
              : 'border-red-500/25 bg-red-500/8 text-red-700 dark:text-red-300'
          }`}
        >
          {notice.text}
        </div>
      )}

      {activeTab === 'welcome' && (
        <div className="space-y-8">
          <div className="rounded-2xl border border-slate-900/10 bg-white p-7 sm:p-10 dark:border-[#302A27] dark:bg-[#141418]">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-[#A5A09B]">
              <span className="font-mono tabular-nums">{portal.invitation.referenceCode}</span>
              <span aria-hidden="true">·</span>
              <span>{portal.invitation.orgTypeName}</span>
              <span aria-hidden="true">·</span>
              <span>{portal.invitation.orgSizeLabel}</span>
              <span aria-hidden="true">·</span>
              <span className={`font-medium ${statusColorClass(portal.invitation.status)}`}>
                {INVITATION_STATUS_LABELS[portal.invitation.status]}
              </span>
            </div>

            <h1 className="mt-4 max-w-3xl font-display text-3xl font-bold tracking-tight text-slate-950 text-balance sm:text-[40px] sm:leading-[1.12] dark:text-[#F5F3F1]">
              {portal.settings.portalHeadline}
            </h1>
            <p className="mt-3 text-base font-medium text-[#C74602] dark:text-[#F09A5A]">
              Prepared exclusively for {orgName}.
            </p>
            <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
              {MAPLE_ECOSYSTEM_OVERVIEW.summary}
            </p>

            <div className="mt-7 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => setActiveTab('proposal')}
                className="rounded-xl bg-[#E25303] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C74602] whitespace-nowrap"
              >
                Review Proposal
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('form')}
                className="rounded-xl border border-slate-900/14 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1] dark:hover:bg-[#202024]"
              >
                Complete Partner Form
              </button>
            </div>
          </div>

          <div className="grid gap-6 border-t border-slate-900/10 pt-6 sm:grid-cols-2 lg:grid-cols-4 dark:border-[#302A27]">
            <div>
              <div className="text-xs text-slate-500 dark:text-[#A5A09B]">Partnership Track</div>
              <div className="mt-1 text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                {portal.invitation.partnershipLevelLabel}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-[#A5A09B]">Prepared For</div>
              <div className="mt-1 text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                {portal.organization?.representativeName || orgName}
              </div>
              {portal.organization?.representativeTitle && (
                <div className="text-xs text-slate-500 dark:text-[#A5A09B]">
                  {portal.organization.representativeTitle}
                </div>
              )}
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-[#A5A09B]">Maple Representative</div>
              <div className="mt-1 text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                {portal.organization?.assignedRepHandle || 'Maple Partnerships Team'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-[#A5A09B]">Invitation Valid Until</div>
              <div className="mt-1 font-mono text-sm font-semibold text-slate-950 tabular-nums dark:text-[#F5F3F1]">
                {formatShortDate(portal.invitation.expiresAtIso)}
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'overview' && (
        <div className="space-y-8">
          <div>
            <p className="text-xs font-medium text-[#C74602] dark:text-[#F09A5A]">
              {MAPLE_ECOSYSTEM_OVERVIEW.tagline}
            </p>
            <h1 className="mt-1.5 font-display text-3xl font-bold tracking-tight text-slate-950 dark:text-[#F5F3F1]">
              About Maple
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
              {MAPLE_ECOSYSTEM_OVERVIEW.summary}
            </p>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            {MAPLE_ECOSYSTEM_OVERVIEW.pillars.map((pillar, idx) => (
              <div
                key={pillar.title}
                className="rounded-2xl border border-slate-900/10 bg-white p-6 dark:border-[#302A27] dark:bg-[#141418]"
              >
                <h2 className="font-display text-base font-semibold text-slate-950 dark:text-[#F5F3F1]">
                  {String(idx + 1).padStart(2, '0')}. {pillar.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                  {pillar.body}
                </p>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-900/10 bg-white p-6 dark:border-[#302A27] dark:bg-[#141418]">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#E25303]" aria-hidden="true" />
              <div>
                <h2 className="font-display text-base font-semibold text-slate-950 dark:text-[#F5F3F1]">
                  Principles Governing Every Partnership
                </h2>
                <ul className="mt-3 space-y-2 text-sm text-slate-600 dark:text-[#A5A09B]">
                  <li>Every partnership is individually structured around clear, written deliverables.</li>
                  <li>Organization size does not dictate automatic privileges or terms.</li>
                  <li>Exclusivity is disabled by default unless explicitly negotiated and signed.</li>
                  <li>No partnership becomes active without explicit Maple approval and completed agreement acceptance.</li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'proposal' && portal.proposal && (
        <div className="space-y-6">
          <ProposalDocumentView
            title={portal.proposal.title}
            subtitle={portal.proposal.subtitle}
            version={portal.proposal.currentVersion}
            status={portal.proposal.status}
            referenceCode={portal.invitation.referenceCode}
            sections={portal.proposal.sections}
            mapleFirstTerms={portal.proposal.mapleFirstTerms}
            updatedAtIso={portal.proposal.updatedAtIso}
          />

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-900/10 bg-white px-6 py-4 dark:border-[#302A27] dark:bg-[#141418]">
            <div className="text-xs text-slate-600 dark:text-[#A5A09B]">
              {portal.proposal.versions.length} recorded version{portal.proposal.versions.length === 1 ? '' : 's'}
              {portal.proposal.versions[0] && (
                <>
                  {' · '}Latest: <span className="font-mono">v{portal.proposal.versions[0].versionNumber}</span> ({portal.proposal.versions[0].changeSummary})
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('negotiation')}
              className="rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602] whitespace-nowrap"
            >
              Respond to Proposal
            </button>
          </div>
        </div>
      )}

      {activeTab === 'form' && portal.formTemplate && (
        <div className="rounded-2xl border border-slate-900/10 bg-white p-6 sm:p-8 dark:border-[#302A27] dark:bg-[#141418]">
          <div className="border-b border-slate-900/8 pb-5 dark:border-[#302A27]">
            <div className="text-xs text-slate-500 dark:text-[#A5A09B]">
              {portal.invitation.orgTypeName} · {portal.invitation.orgSizeLabel}
              {portal.submission?.submittedAtIso && (
                <> · Submitted {formatShortDate(portal.submission.submittedAtIso)}</>
              )}
            </div>
            <h1 className="mt-1 font-display text-2xl font-bold text-slate-950 dark:text-[#F5F3F1]">
              {portal.formTemplate.name}
            </h1>
            {portal.formTemplate.description && (
              <p className="mt-1 text-sm text-slate-600 dark:text-[#A5A09B]">
                {portal.formTemplate.description}
              </p>
            )}
          </div>

          <div className="mt-6">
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

          <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-slate-900/8 pt-6 dark:border-[#302A27]">
            <button
              type="button"
              disabled={formBusy}
              onClick={() => void handleSaveForm(false)}
              className="inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#C74602] disabled:opacity-60"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span>{formBusy ? 'Submitting…' : 'Submit Information'}</span>
            </button>
            <button
              type="button"
              disabled={formBusy}
              onClick={() => void handleSaveForm(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-900/14 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>Save Draft</span>
            </button>
          </div>
        </div>
      )}

      {activeTab === 'negotiation' && (
        <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
          <form
            onSubmit={handleRespond}
            className="rounded-2xl border border-slate-900/10 bg-white p-6 dark:border-[#302A27] dark:bg-[#141418]"
          >
            <h1 className="font-display text-xl font-bold text-slate-950 dark:text-[#F5F3F1]">
              Respond to Proposal
            </h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-[#A5A09B]">
              Accepting moves this proposal into Maple’s review process. It does not activate a partnership automatically.
            </p>

            <div className="mt-5 grid grid-cols-2 gap-2">
              {[
                {id: 'accept_for_review', label: 'Accept for Review'},
                {id: 'request_changes', label: 'Request Modifications'},
                {id: 'question', label: 'Ask a Question'},
                {id: 'decline', label: 'Decline Proposal'},
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRespMode(opt.id as typeof respMode)}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                    respMode === opt.id
                      ? 'border-[#E25303] bg-[#E25303]/10 text-[#C74602] dark:border-[#E47735] dark:bg-[#C65A24]/20 dark:text-[#F09A5A]'
                      : 'border-slate-900/12 text-slate-700 hover:bg-slate-50 dark:border-[#302A27] dark:text-[#C8C2BC] dark:hover:bg-white/[0.04]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <label htmlFor="mp-resp-sender" className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                  Your Name
                </label>
                <input
                  id="mp-resp-sender"
                  type="text"
                  value={respSenderName}
                  onChange={(e) => setRespSenderName(e.target.value)}
                  placeholder="Representative name"
                  className="w-full rounded-xl border border-slate-900/14 bg-white px-3.5 py-2 text-sm dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
                />
              </div>

              {(respMode === 'request_changes' || respMode === 'question') && portal.proposal && (
                <div>
                  <label htmlFor="mp-resp-section" className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                    Related Proposal Section (Optional)
                  </label>
                  <select
                    id="mp-resp-section"
                    value={respSectionKey}
                    onChange={(e) => setRespSectionKey(e.target.value)}
                    className="w-full rounded-xl border border-slate-900/14 bg-white px-3.5 py-2 text-sm dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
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
                <label htmlFor="mp-resp-note" className="mb-1 block text-xs font-medium text-slate-700 dark:text-[#C8C2BC]">
                  {respMode === 'accept_for_review' ? 'Optional Note' : 'Details / Requested Changes'}
                </label>
                <textarea
                  id="mp-resp-note"
                  rows={4}
                  value={respNote}
                  onChange={(e) => setRespNote(e.target.value)}
                  placeholder="Provide clear context for the Maple representative."
                  className="w-full rounded-xl border border-slate-900/14 bg-white px-3.5 py-2.5 text-sm dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
                />
              </div>

              <button
                type="submit"
                disabled={respBusy}
                className="w-full rounded-xl bg-[#E25303] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#C74602] disabled:opacity-60"
              >
                {respBusy ? 'Submitting…' : 'Submit Response'}
              </button>
            </div>
          </form>

          <div className="rounded-2xl border border-slate-900/10 bg-white p-6 dark:border-[#302A27] dark:bg-[#141418]">
            <h2 className="font-display text-base font-semibold text-slate-950 dark:text-[#F5F3F1]">
              Negotiation History
            </h2>
            {portal.negotiations.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500 dark:text-[#A5A09B]">
                No questions or modification requests have been recorded yet.
              </p>
            ) : (
              <ul className="mt-4 space-y-4">
                {portal.negotiations.map((n) => (
                  <li key={n.id} className="border-b border-slate-900/8 pb-4 last:border-0 last:pb-0 dark:border-[#302A27]">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-[#A5A09B]">
                      <span className="font-semibold text-slate-800 dark:text-[#F5F3F1]">{n.senderName}</span>
                      <span>·</span>
                      <span>{n.senderSide === 'maple' ? 'Maple' : 'Partner'}</span>
                      <span>·</span>
                      <span className="tabular-nums">{formatShortDate(n.createdAtIso)}</span>
                    </div>
                    {n.subject && (
                      <div className="mt-1 text-xs font-medium text-[#C74602] dark:text-[#F09A5A]">
                        {n.subject}
                      </div>
                    )}
                    <p className="mt-1.5 whitespace-pre-line text-sm text-slate-700 dark:text-[#D5CFC9]">
                      {n.body}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {activeTab === 'agreement' && (
        <div className="space-y-6">
          {!portal.agreement ? (
            <div className="rounded-2xl border border-slate-900/10 bg-white p-8 text-center dark:border-[#302A27] dark:bg-[#141418]">
              <FileSignature className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
              <h1 className="mt-3 font-display text-lg font-semibold text-slate-950 dark:text-[#F5F3F1]">
                Agreement Pending Maple Approval
              </h1>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-600 dark:text-[#A5A09B]">
                A finalized agreement copy will appear here once Maple reviews and approves the proposal terms.
              </p>
            </div>
          ) : (
            <>
              <div className="rounded-2xl border border-slate-900/10 bg-white p-6 sm:p-8 dark:border-[#302A27] dark:bg-[#141418]">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-900/8 pb-5 dark:border-[#302A27]">
                  <div>
                    <div className="font-mono text-xs text-slate-500 tabular-nums dark:text-[#A5A09B]">
                      {portal.agreement.referenceCode} · Proposal v{portal.agreement.proposalVersion} · {portal.agreement.status.replace(/_/g, ' ')}
                    </div>
                    <h1 className="mt-1 font-display text-2xl font-bold text-slate-950 dark:text-[#F5F3F1]">
                      {portal.agreement.title}
                    </h1>
                  </div>
                  <button
                    type="button"
                    onClick={downloadAgreementCopy}
                    className="rounded-xl border border-slate-900/14 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-[#302A27] dark:text-[#F5F3F1] dark:hover:bg-white/[0.06]"
                  >
                    Download Copy
                  </button>
                </div>

                <div className="mt-6 max-h-[380px] overflow-y-auto whitespace-pre-line rounded-xl border border-slate-900/8 bg-[#FAF8F6] p-5 text-sm leading-relaxed text-slate-700 dark:border-[#302A27] dark:bg-[#111114] dark:text-[#D5CFC9]">
                  {portal.agreement.termsBody}
                </div>

                <div className="mt-6 border-t border-slate-900/8 pt-5 dark:border-[#302A27]">
                  <h2 className="text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                    Recorded Party Acceptances
                  </h2>
                  {portal.agreement.acceptances.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500 dark:text-[#A5A09B]">
                      No acceptances recorded yet.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-1.5 text-xs text-slate-700 dark:text-[#D5CFC9]">
                      {portal.agreement.acceptances.map((a) => (
                        <li key={a.id} className="flex flex-wrap items-center gap-2">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                          <span className="font-semibold uppercase">{a.partyRole}</span>
                          <span>{a.signerName}, {a.signerTitle} ({a.signerEmail})</span>
                          <span className="font-mono text-slate-500 tabular-nums">· {formatShortDate(a.acceptedAtIso)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {!partnerAcceptedAgr && portal.agreement.status !== 'completed' && (
                  <form onSubmit={handleAcceptAgreement} className="mt-6 space-y-4 border-t border-slate-900/8 pt-6 dark:border-[#302A27]">
                    <h2 className="text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
                      Record Partner Acceptance
                    </h2>
                    <div className="grid gap-4 sm:grid-cols-3">
                      <input
                        type="text"
                        required
                        placeholder="Authorized Signer Name"
                        value={signerName}
                        onChange={(e) => setSignerName(e.target.value)}
                        className="rounded-xl border border-slate-900/14 bg-white px-3.5 py-2 text-sm dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
                      />
                      <input
                        type="text"
                        required
                        placeholder="Title / Position"
                        value={signerTitle}
                        onChange={(e) => setSignerTitle(e.target.value)}
                        className="rounded-xl border border-slate-900/14 bg-white px-3.5 py-2 text-sm dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
                      />
                      <input
                        type="email"
                        required
                        placeholder="Business Email"
                        value={signerEmail}
                        onChange={(e) => setSignerEmail(e.target.value)}
                        className="rounded-xl border border-slate-900/14 bg-white px-3.5 py-2 text-sm dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
                      />
                    </div>
                    <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-[#C8C2BC]">
                      <input
                        type="checkbox"
                        checked={signerAck}
                        onChange={(e) => setSignerAck(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#E25303]"
                      />
                      <span>
                        I confirm I am authorized to submit formal acceptance of agreement {portal.agreement.referenceCode}. Where legally binding e-signatures are required, an executed document copy must also be attached.
                      </span>
                    </label>
                    <button
                      type="submit"
                      disabled={agreeBusy}
                      className="rounded-xl bg-[#E25303] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#C74602] disabled:opacity-60"
                    >
                      {agreeBusy ? 'Recording…' : 'Record Formal Acceptance'}
                    </button>
                  </form>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </PartnershipsShell>
  );
}
