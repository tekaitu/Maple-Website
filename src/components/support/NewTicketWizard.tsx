import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Lock,
  Paperclip,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {FormEvent, useEffect, useMemo, useState} from 'react';
import {mapleApiRequest, usePlatform} from '../../context/PlatformContext';
import {getSupportAccountSignInUrl} from '../../lib/surface';
import type {
  PublicSupportConfig,
  SupportAttachmentDto,
  SupportTicketDetailDto,
} from '../../types/support';
import {
  PUNISHMENT_APPEALS_CATEGORY_SLUG,
  type PunishmentAppealSnapshot,
} from '../../../shared/punishmentAppeals';
import {MapleSelect} from '../MapleSelect';
import {LinkedPunishmentAppealCard} from './LinkedPunishmentAppealCard';
import {formatBytes, uploadSupportAttachment} from './SupportBadges';
import {SupportBreadcrumbs} from './SupportBreadcrumbs';

interface AppealContextResponse {
  punishment?: PunishmentAppealSnapshot;
  recommendedCategorySlug?: string;
  recommendedSubcategoryId?: string | null;
  recommendedSubcategorySlug?: string | null;
  suggestedSubject?: string;
  error?: string;
  code?: string;
  existingTicketId?: string | null;
  existingTicketCode?: string | null;
}

interface NewTicketWizardProps {
  config: PublicSupportConfig | null;
}

export function NewTicketWizard({config}: NewTicketWizardProps) {
  const {account, isLoadingAuth, completeMapleAccount, navigateSupport} = usePlatform();

  const initialCategoryFromQuery = useMemo(() => {
    try {
      const q = new URLSearchParams(window.location.search).get('category');
      return q ?? '';
    } catch {
      return '';
    }
  }, []);

  const initialPunishmentFromQuery = useMemo(() => {
    try {
      const p = new URLSearchParams(window.location.search).get('punishment');
      return p?.trim() ?? '';
    } catch {
      return '';
    }
  }, []);

  const [step, setStep] = useState<1 | 2>(1);
  const [selectedCategorySlug, setSelectedCategorySlug] = useState<string>(
    initialCategoryFromQuery || (initialPunishmentFromQuery ? PUNISHMENT_APPEALS_CATEGORY_SLUG : ''),
  );
  const [selectedSubcategoryId, setSelectedSubcategoryId] = useState<string>('');
  const [senderName, setSenderName] = useState('');
  const [senderEmail, setSenderEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [dynamicFields, setDynamicFields] = useState<Record<string, unknown>>({});
  const [attachments, setAttachments] = useState<SupportAttachmentDto[]>([]);
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorTicketCode, setErrorTicketCode] = useState<string | null>(null);
  const [appealLoading, setAppealLoading] = useState(Boolean(initialPunishmentFromQuery));
  const [appealContext, setAppealContext] = useState<{
    punishment: PunishmentAppealSnapshot;
    recommendedCategorySlug: string;
    recommendedSubcategoryId: string | null;
  } | null>(null);
  const [appealBlocked, setAppealBlocked] = useState<{
    message: string;
    code: string | null;
    existingTicketCode: string | null;
  } | null>(null);
  const [completeHandle, setCompleteHandle] = useState('');
  const [completeEmail, setCompleteEmail] = useState('');
  const [completePassword, setCompletePassword] = useState('');
  const [completingAccount, setCompletingAccount] = useState(false);
  const [completeError, setCompleteError] = useState<string | null>(null);

  useEffect(() => {
    setStep(1);
    setSubject('');
    setDescription('');
    setDynamicFields({});
    setAttachments([]);
    setError(null);
    setErrorTicketCode(null);
    setCompleteError(null);
    setCompletePassword('');
    if (account) {
      setSenderName(account.handle);
      setSenderEmail(account.email || '');
      setCompleteHandle(account.handle.replace(/^@+/, ''));
      setCompleteEmail(account.email || '');
    } else {
      setSenderName('');
      setSenderEmail('');
      setCompleteHandle('');
      setCompleteEmail('');
    }
  }, [account?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!initialPunishmentFromQuery || !account) {
      setAppealLoading(false);
      setAppealContext(null);
      setAppealBlocked(null);
      return;
    }

    let cancelled = false;
    setAppealLoading(true);
    setAppealBlocked(null);
    setError(null);
    setErrorTicketCode(null);

    void mapleApiRequest<AppealContextResponse>(
      `/api/v1/account/punishments/${encodeURIComponent(initialPunishmentFromQuery)}/appeal-context`,
    ).then((res) => {
      if (cancelled) return;
      setAppealLoading(false);
      if (!res.ok || !res.data.punishment) {
        setAppealContext(null);
        setAppealBlocked({
          message:
            res.data.error ??
            'This punishment cannot be appealed or was not found on your account.',
          code: res.data.code ?? null,
          existingTicketCode: res.data.existingTicketCode ?? null,
        });
        return;
      }
      const nextCategorySlug =
        res.data.recommendedCategorySlug || PUNISHMENT_APPEALS_CATEGORY_SLUG;
      setAppealContext({
        punishment: res.data.punishment,
        recommendedCategorySlug: nextCategorySlug,
        recommendedSubcategoryId: res.data.recommendedSubcategoryId ?? null,
      });
      setSelectedCategorySlug(nextCategorySlug);
      if (res.data.recommendedSubcategoryId) {
        setSelectedSubcategoryId(res.data.recommendedSubcategoryId);
      }
      if (res.data.suggestedSubject) {
        setSubject(res.data.suggestedSubject);
      }
      setStep(2);
    });

    return () => {
      cancelled = true;
    };
  }, [account?.id, initialPunishmentFromQuery]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (config && !selectedCategorySlug && config.categories.length > 0) {
      setSelectedCategorySlug(config.categories[0].slug);
    }
  }, [config, selectedCategorySlug]);

  const activeCategory = useMemo(
    () => config?.categories.find((c) => c.slug === selectedCategorySlug) ?? null,
    [config, selectedCategorySlug],
  );

  const availableSubcategories = useMemo(
    () =>
      (config?.subcategories ?? []).filter(
        (s) => activeCategory && s.categoryId === activeCategory.id,
      ),
    [config, activeCategory],
  );

  useEffect(() => {
    if (availableSubcategories.length > 0) {
      const preferred =
        appealContext?.recommendedSubcategoryId &&
        availableSubcategories.some((s) => s.id === appealContext.recommendedSubcategoryId)
          ? appealContext.recommendedSubcategoryId
          : null;
      const exists = availableSubcategories.some((s) => s.id === selectedSubcategoryId);
      if (preferred && selectedSubcategoryId !== preferred) {
        setSelectedSubcategoryId(preferred);
      } else if (!exists) {
        setSelectedSubcategoryId(availableSubcategories[0].id);
      }
    } else {
      setSelectedSubcategoryId('');
    }
  }, [availableSubcategories, selectedSubcategoryId, appealContext?.recommendedSubcategoryId]);

  const activeSubcategory = useMemo(
    () => availableSubcategories.find((s) => s.id === selectedSubcategoryId) ?? null,
    [availableSubcategories, selectedSubcategoryId],
  );

  const applicableCustomFields = useMemo(() => {
    if (!config) return [];
    return config.customFields.filter((f) => {
      if (f.subcategoryId && activeSubcategory) return f.subcategoryId === activeSubcategory.id;
      if (f.categoryId && activeCategory) return f.categoryId === activeCategory.id && !f.subcategoryId;
      return !f.categoryId && !f.subcategoryId;
    });
  }, [config, activeCategory, activeSubcategory]);

  useEffect(() => {
    const allowedKeys = new Set(applicableCustomFields.map((f) => f.fieldKey));
    setDynamicFields((prev) => {
      let changed = false;
      const next: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (allowedKeys.has(k)) {
          next[k] = v;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [applicableCustomFields]);

  if (isLoadingAuth) {
    return (
      <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-10 text-center text-sm text-slate-500 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#A5A09B]">
        Verifying your Maple session…
      </div>
    );
  }

  if (!account) {
    return (
      <div className="mx-auto max-w-xl space-y-5">
        <SupportBreadcrumbs
          items={[
            {label: 'Support Home', onClick: () => navigateSupport('', '')},
            {label: 'Submit a Request'},
          ]}
        />
        <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-8 text-center dark:border-[#302A27] dark:bg-[#19191D]">
          <Lock className="mx-auto h-8 w-8 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
          <h1 className="mt-3 font-display text-xl font-bold text-slate-950 dark:text-[#F5F3F1]">
            Sign in to open a Maple Support Ticket
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
            Tickets are securely tied to your Maple Account, Minecraft identity, and purchase records
            so agents can verify ownership and respond to your inbox.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              onClick={() =>
                window.location.assign(
                  getSupportAccountSignInUrl(
                    `/requests/new${window.location.search || ''}`,
                  ),
                )
              }
              className="inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
            >
              <span>Sign In with Maple Account</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleCompleteMapleAccount = async (e: FormEvent) => {
    e.preventDefault();
    setCompleteError(null);
    setCompletingAccount(true);
    const res = await completeMapleAccount({
      handle: completeHandle.trim() || undefined,
      email: completeEmail.trim(),
      password: completePassword,
    });
    setCompletingAccount(false);
    if (!res.ok) {
      setCompleteError(res.error ?? 'Could not complete your Maple Account.');
      return;
    }
    setCompletePassword('');
  };

  if (account.mapleAccountCompleted === false) {
    return (
      <div className="mx-auto max-w-xl space-y-5">
        <SupportBreadcrumbs
          items={[
            {label: 'Support Home', onClick: () => navigateSupport('', '')},
            {label: 'Submit a Request'},
          ]}
        />
        <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-7 dark:border-[#302A27] dark:bg-[#19191D]">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-7 w-7 shrink-0 text-[#E25303] dark:text-[#F09A5A]" />
          <div>
            <h1 className="font-display text-xl font-bold text-slate-950 dark:text-[#F5F3F1]">
              Complete Your Maple Account to Open New Tickets
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
              You signed in with Microsoft. Complete your Maple Account profile with a reply email
              and password so our support team can securely verify your Maple identity and notify
              you of replies. Your Help Center browsing and existing tickets remain available.
            </p>
          </div>
        </div>

        {completeError && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-500/35 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:bg-red-950/45 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{completeError}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleCompleteMapleAccount(e)} className="mt-5 space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
              Maple Handle
            </label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={24}
              value={completeHandle}
              onChange={(e) => setCompleteHandle(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
              Support &amp; Account Email
            </label>
            <input
              type="email"
              required
              value={completeEmail}
              onChange={(e) => setCompleteEmail(e.target.value)}
              placeholder="you@example.com"
              className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
              Account Password
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={completePassword}
              onChange={(e) => setCompletePassword(e.target.value)}
              placeholder="At least 8 characters + 1 special symbol"
              className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <button
              type="submit"
              disabled={completingAccount}
              className="rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602] disabled:opacity-60 dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
            >
              {completingAccount ? 'Completing Account…' : 'Complete Maple Account & Continue'}
            </button>
          </div>
        </form>
        </div>
      </div>
    );
  }

  const maxFiles = config?.settings.attachments.maxFilesPerMessage ?? 5;
  const allowedExts = config?.settings.attachments.allowedExtensions ?? [
    '.png',
    '.jpg',
    '.jpeg',
    '.webp',
    '.gif',
    '.txt',
    '.log',
    '.json',
  ];

  const handleFileChange = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    if (attachments.length + files.length > maxFiles) {
      setError(`You can attach up to ${maxFiles} files per message.`);
      return;
    }
    setUploadingFiles(true);
    for (const file of Array.from(files)) {
      const uploaded = await uploadSupportAttachment(file);
      if (!uploaded.ok) {
        setError(uploaded.error);
        break;
      }
      setAttachments((prev) => [...prev, uploaded.attachment]);
    }
    setUploadingFiles(false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrorTicketCode(null);

    if (appealBlocked) {
      setError(appealBlocked.message);
      setErrorTicketCode(appealBlocked.existingTicketCode);
      return;
    }

    if (!activeCategory) {
      setError('Select a support category.');
      return;
    }

    const scopedDynamicFields: Record<string, unknown> = {};
    for (const f of applicableCustomFields) {
      if (Object.prototype.hasOwnProperty.call(dynamicFields, f.fieldKey)) {
        scopedDynamicFields[f.fieldKey] = dynamicFields[f.fieldKey];
      }
    }

    setSubmitting(true);
    const res = await mapleApiRequest<{
      ticket?: SupportTicketDetailDto;
      message?: string;
      code?: string;
      existingTicketCode?: string | null;
    }>('/api/v1/support/requests', {
      method: 'POST',
      body: JSON.stringify({
        senderName,
        senderEmail,
        category: activeCategory.slug,
        subcategoryId: activeSubcategory?.id ?? null,
        subject,
        description,
        dynamicFields: scopedDynamicFields,
        attachmentIds: attachments.map((a) => a.id),
        ...(appealContext ? {appealPunishmentId: appealContext.punishment.id} : {}),
      }),
    });
    setSubmitting(false);

    if (!res.ok || !res.data.ticket) {
      setError(res.data.error ?? 'Unable to create support request.');
      setErrorTicketCode(res.data.existingTicketCode ?? null);
      return;
    }

    setSubject('');
    setDescription('');
    setDynamicFields({});
    setAttachments([]);
    setStep(1);
    const ticketSlug = res.data.ticket.ticketCode.replace(/^#/, '');
    navigateSupport(`requests/${encodeURIComponent(ticketSlug)}`);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SupportBreadcrumbs
          items={[
            {label: 'Support Home', onClick: () => navigateSupport('', '')},
            {label: 'Submit a Request'},
          ]}
        />

        <div className="flex items-center gap-2 text-xs font-semibold">
          <span
            className={`rounded-md px-2.5 py-1 ${
              step === 1
                ? 'bg-[#E25303] text-white dark:bg-[#C65A24]'
                : 'bg-emerald-600/15 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
            }`}
          >
            1. Category &amp; Details
          </span>
          <span className="text-slate-400">&rarr;</span>
          <span
            className={`rounded-md px-2.5 py-1 ${
              step === 2
                ? 'bg-[#E25303] text-white dark:bg-[#C65A24]'
                : 'bg-slate-200/70 text-slate-600 dark:bg-[#202024] dark:text-[#A5A09B]'
            }`}
          >
            2. Issue &amp; Attachments
          </span>
        </div>
      </div>

      {/* Verified Account Snapshot */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-900/10 bg-white/95 px-5 py-3.5 dark:border-[#302A27] dark:bg-[#19191D]">
        <div className="flex items-center gap-2.5 text-xs">
          <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <span className="font-semibold text-slate-900 dark:text-[#F5F3F1]">
            Verified Account: {account.handle.replace(/^@+/, '')}
          </span>
          {account.linkedMinecraft && (
            <span className="rounded border border-slate-900/10 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-700 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#D2CCC6]">
              MC: {account.linkedMinecraft.currentUsername}
            </span>
          )}
          {(account.maplePlus || account.maplePlusActive) && (
            <span className="rounded border border-[#C65A24]/40 bg-[#FFF0E6] px-2 py-0.5 text-[11px] font-bold text-[#B44100] dark:bg-[#C65A24]/20 dark:text-[#F09A5A]">
              Maple+
            </span>
          )}
        </div>
        <span className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
          Account details are attached automatically for faster resolution.
        </span>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-6 rounded-2xl border border-slate-900/10 bg-white/95 p-6 shadow-xs sm:p-8 dark:border-[#302A27] dark:bg-[#19191D]"
      >
        <div>
          <h1 className="font-display text-2xl font-extrabold text-slate-950 dark:text-[#F5F3F1]">
            {appealContext ? 'Appeal a Punishment' : 'Submit a Support Request'}
          </h1>
          <p className="mt-1 text-xs text-slate-600 dark:text-[#A5A09B]">
            {appealContext
              ? 'Your punishment record and account details are attached automatically. Explain why your appeal should be reviewed.'
              : 'Complete both steps to generate a tracked Maple Support ticket (#1, #2, ...).'}
          </p>
        </div>

        {appealLoading && (
          <div className="rounded-xl border border-slate-900/10 bg-slate-50 px-4 py-3 text-xs text-slate-600 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#A5A09B]">
            Loading punishment record details…
          </div>
        )}

        {appealBlocked && (
          <div className="space-y-3 rounded-xl border border-red-500/35 bg-red-50 px-4 py-3.5 text-xs text-red-700 dark:border-red-500/35 dark:bg-red-950/45 dark:text-red-300">
            <div className="flex items-start gap-2 font-medium">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{appealBlocked.message}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {appealBlocked.existingTicketCode && (
                <button
                  type="button"
                  onClick={() =>
                    navigateSupport(
                      `requests/${encodeURIComponent(
                        appealBlocked.existingTicketCode!.replace(/^#/, ''),
                      )}`,
                    )
                  }
                  className="rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-800"
                >
                  View Existing Appeal {appealBlocked.existingTicketCode}
                </button>
              )}
              <button
                type="button"
                onClick={() => navigateSupport('requests/new', '')}
                className="rounded-lg border border-slate-900/15 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-[#302A27] dark:bg-[#202024] dark:text-[#D2CCC6]"
              >
                Submit a General Support Request
              </button>
            </div>
          </div>
        )}

        {appealContext && (
          <LinkedPunishmentAppealCard
            punishment={appealContext.punishment}
            heading="Appealing Punishment"
          />
        )}

        {error && (
          <div className="space-y-2 rounded-xl border border-red-500/35 bg-red-50 px-4 py-3 text-xs font-medium text-red-700 dark:border-red-500/35 dark:bg-red-950/45 dark:text-red-300">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
            {errorTicketCode && (
              <button
                type="button"
                onClick={() =>
                  navigateSupport(`requests/${encodeURIComponent(errorTicketCode.replace(/^#/, ''))}`)
                }
                className="rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-800"
              >
                View Appeal {errorTicketCode}
              </button>
            )}
          </div>
        )}

        {appealBlocked ? null : step === 1 ? (
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                  Category
                </label>
                <div className="mt-1.5">
                  <MapleSelect
                    value={selectedCategorySlug}
                    onChange={(val) => {
                      if (!appealContext) setSelectedCategorySlug(val);
                    }}
                    disabled={Boolean(appealContext)}
                    aria-label="Support category"
                    options={(config?.categories ?? []).map((c) => ({
                      value: c.slug,
                      label: c.name,
                    }))}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                  Issue Type (Subcategory)
                </label>
                <div className="mt-1.5">
                  <MapleSelect
                    value={selectedSubcategoryId}
                    onChange={(val) => {
                      if (!appealContext) setSelectedSubcategoryId(val);
                    }}
                    disabled={Boolean(appealContext)}
                    aria-label="Support subcategory"
                    options={availableSubcategories.map((s) => ({
                      value: s.id,
                      label: s.name,
                    }))}
                  />
                </div>
              </div>
            </div>

            {activeSubcategory?.description && (
              <p className="rounded-xl border border-slate-900/8 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#A5A09B]">
                {activeSubcategory.description}
              </p>
            )}

            {/* Dynamic Conditional Custom Fields */}
            {applicableCustomFields.length > 0 && (
              <div className="space-y-4 rounded-xl border border-slate-900/10 bg-slate-50/70 p-4 dark:border-[#302A27] dark:bg-[#141416]">
                <p className="text-xs font-bold tracking-wide text-[#E25303] uppercase dark:text-[#F09A5A]">
                  Category-Specific Diagnostics
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  {applicableCustomFields.map((field) => {
                    const val = dynamicFields[field.fieldKey];
                    const isWide = field.fieldType === 'textarea';
                    const isRequired =
                      field.required || (activeSubcategory?.requiredFields ?? []).includes(field.fieldKey);
                    const minLen = field.validation?.minLength;
                    const maxLen = field.validation?.maxLength;
                    return (
                      <div key={field.id} className={isWide ? 'sm:col-span-2' : ''}>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                          {field.label}
                          {isRequired && <span className="ml-1 text-red-500">*</span>}
                        </label>
                        {field.fieldType === 'select' ? (
                          <div className="mt-1.5">
                            <MapleSelect
                              value={typeof val === 'string' ? val : ''}
                              onChange={(nextVal) =>
                                setDynamicFields((prev) => ({...prev, [field.fieldKey]: nextVal}))
                              }
                              aria-label={field.label}
                              options={[
                                {value: '', label: `Select ${field.label}…`},
                                ...field.options,
                              ]}
                            />
                          </div>
                        ) : field.fieldType === 'textarea' ? (
                          <textarea
                            rows={3}
                            minLength={minLen}
                            maxLength={maxLen}
                            value={typeof val === 'string' ? val : ''}
                            onChange={(e) =>
                              setDynamicFields((prev) => ({
                                ...prev,
                                [field.fieldKey]: e.target.value,
                              }))
                            }
                            placeholder={field.placeholder}
                            className="mt-1.5 w-full rounded-xl border border-slate-900/12 bg-white px-3 py-2 font-mono text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1] dark:focus:border-[#E47735]"
                          />
                        ) : field.fieldType === 'checkbox' ? (
                          <label className="mt-2 flex items-center gap-2 text-xs text-slate-700 dark:text-[#D2CCC6]">
                            <input
                              type="checkbox"
                              checked={Boolean(val)}
                              onChange={(e) =>
                                setDynamicFields((prev) => ({
                                  ...prev,
                                  [field.fieldKey]: e.target.checked,
                                }))
                              }
                            />
                            <span>{field.helpText || field.placeholder || 'Yes'}</span>
                          </label>
                        ) : (
                          <input
                            type={field.fieldType === 'url' ? 'url' : 'text'}
                            minLength={minLen}
                            maxLength={maxLen}
                            value={typeof val === 'string' ? val : ''}
                            onChange={(e) =>
                              setDynamicFields((prev) => ({
                                ...prev,
                                [field.fieldKey]: e.target.value,
                              }))
                            }
                            placeholder={field.placeholder}
                            className="mt-1.5 w-full rounded-xl border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1] dark:focus:border-[#E47735]"
                          />
                        )}
                        {field.helpText && field.fieldType !== 'checkbox' && (
                          <p className="mt-1 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                            {field.helpText}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  for (const f of applicableCustomFields) {
                    const isReq =
                      f.required || (activeSubcategory?.requiredFields ?? []).includes(f.fieldKey);
                    if (f.fieldType === 'checkbox') {
                      if (isReq && !Boolean(dynamicFields[f.fieldKey])) {
                        setError(`Please confirm "${f.label}" before continuing.`);
                        return;
                      }
                      continue;
                    }
                    const valStr = String(dynamicFields[f.fieldKey] ?? '').trim();
                    if (isReq && !valStr) {
                      setError(`Please fill in "${f.label}" before continuing.`);
                      return;
                    }
                    if (valStr) {
                      if (f.fieldType === 'url') {
                        try {
                          const parsed = new URL(valStr);
                          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
                            setError(`"${f.label}" must be a valid http(s) URL.`);
                            return;
                          }
                        } catch {
                          setError(`"${f.label}" must be a valid http(s) URL.`);
                          return;
                        }
                      }
                      const rules = f.validation;
                      if (typeof rules?.minLength === 'number' && valStr.length < rules.minLength) {
                        setError(`"${f.label}" must be at least ${rules.minLength} characters.`);
                        return;
                      }
                      if (typeof rules?.maxLength === 'number' && valStr.length > rules.maxLength) {
                        setError(`"${f.label}" must be ${rules.maxLength} characters or fewer.`);
                        return;
                      }
                      if (typeof rules?.pattern === 'string' && rules.pattern.trim()) {
                        try {
                          if (!new RegExp(rules.pattern.trim()).test(valStr)) {
                            setError(`"${f.label}" does not match the required format.`);
                            return;
                          }
                        } catch {
                          // Skip malformed pattern
                        }
                      }
                    }
                  }
                  setError(null);
                  setStep(2);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
              >
                <span>Continue to Description &amp; Files</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                  Your Name
                </label>
                <input
                  type="text"
                  required
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1] dark:focus:border-[#E47735]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                  Reply Email
                </label>
                <input
                  type="email"
                  required
                  value={senderEmail}
                  onChange={(e) => setSenderEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="mt-1.5 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1] dark:focus:border-[#E47735]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                Subject
              </label>
              <input
                type="text"
                required
                minLength={4}
                maxLength={140}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Brief summary of the issue"
                className="mt-1.5 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2.5 text-sm text-slate-950 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1] dark:focus:border-[#E47735]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                {appealContext ? 'Your Explanation & Appeal Details' : 'Full Description'}
              </label>
              <textarea
                required
                minLength={10}
                maxLength={8000}
                rows={6}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={
                  appealContext
                    ? 'Explain what happened, why you believe this punishment should be reviewed or lifted, and attach any supporting evidence…'
                    : 'Include steps to reproduce, what happened vs. what you expected, or payment receipt details…'
                }
                className="mt-1.5 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2.5 text-sm text-slate-950 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1] dark:focus:border-[#E47735]"
              />
            </div>

            {/* File Attachments */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                  Attachments (up to {maxFiles} files · images, logs, txt, json)
                </label>
                <span className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                  {attachments.length}/{maxFiles} attached
                </span>
              </div>

              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-900/20 bg-slate-50/70 px-4 py-5 text-center transition-colors hover:border-[#E25303]/60 dark:border-[#302A27] dark:bg-[#141416] dark:hover:border-[#E47735]/60">
                <Upload className="h-5 w-5 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
                <span className="mt-1.5 text-xs font-semibold text-slate-800 dark:text-[#F5F3F1]">
                  {uploadingFiles ? 'Validating and uploading…' : 'Click to upload screenshots or crash logs'}
                </span>
                <span className="mt-0.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                  Allowed: {allowedExts.join(', ')}
                </span>
                <input
                  type="file"
                  multiple
                  accept={allowedExts.join(',')}
                  disabled={uploadingFiles || attachments.length >= maxFiles}
                  onChange={(e) => {
                    void handleFileChange(e.target.files);
                    e.currentTarget.value = '';
                  }}
                  className="hidden"
                />
              </label>

              {attachments.length > 0 && (
                <ul className="space-y-2">
                  {attachments.map((att) => (
                    <li
                      key={att.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-900/10 bg-slate-50 px-3.5 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416]"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <Paperclip className="h-3.5 w-3.5 shrink-0 text-[#E25303] dark:text-[#F09A5A]" />
                        <span className="truncate font-semibold text-slate-900 dark:text-[#F5F3F1]">
                          {att.originalName}
                        </span>
                        <span className="shrink-0 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                          {formatBytes(att.sizeBytes)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                        }
                        aria-label={`Remove ${att.originalName}`}
                        className="text-slate-400 hover:text-red-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-900/10 pt-4 dark:border-[#302A27]">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-900/12 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 dark:border-[#302A27] dark:bg-[#202024] dark:text-[#D2CCC6]"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Back to Category</span>
              </button>

              <button
                type="submit"
                disabled={submitting || uploadingFiles}
                className="inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60 dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
              >
                {submitting ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Creating Ticket…</span>
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" aria-hidden="true" />
                    <span>Submit Request</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
