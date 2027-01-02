import {
  Activity,
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Download,
  FolderKanban,
  ImagePlus,
  Lock,
  Mail,
  MessageSquarePlus,
  Pencil,
  Play,
  Plus,
  Send,
  Settings,
  Shield,
  Sliders,
  Star,
  Trash2,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import {FormEvent, useCallback, useEffect, useState} from 'react';
import {mapleApiRequest, usePlatform} from '../../context/PlatformContext';
import {getSupportAccountSignInUrl} from '../../lib/surface';
import type {
  SupportAgentIconDto,
  SupportAgentWithStatsDto,
  SupportAnalyticsDto,
  SupportCannedMessageDto,
  SupportCategoryDto,
  SupportCustomFieldDto,
  SupportKbArticleDetailDto,
  SupportKbCategoryDto,
  SupportPriorityDto,
  SupportStatusDto,
  SupportSubcategoryDto,
  SupportTeamDto,
} from '../../types/support';
import {MapleSelect} from '../MapleSelect';
import {getKbIconComponent, getKbIconTileClasses, KbVisualPicker} from './KbVisual';
import {RichArticleEditor} from './RichArticleEditor';
import {AgentIconAvatar, formatBytes, formatShortDateTime} from './SupportBadges';

type AdminTab =
  | 'overview'
  | 'staff'
  | 'structure'
  | 'canned_tags'
  | 'automations'
  | 'emails'
  | 'kb'
  | 'settings'
  | 'csat_audit';

interface RoleDto {
  slug: string;
  name: string;
  description: string;
  permissions: string[];
  priorityOrder: number;
  isSystem: boolean;
}

interface AutomationConditionRow {
  field: string;
  operator: string;
  value: string;
}

interface AutomationActionRow {
  type: string;
  value: string;
}

interface AutomationRuleDto {
  id: string;
  name: string;
  description: string;
  triggerEvent: 'ticket_created' | 'customer_reply' | 'agent_reply' | 'schedule_tick';
  conditions: AutomationConditionRow[];
  actions: AutomationActionRow[];
  priorityOrder: number;
  runOncePerTicket: boolean;
  isEnabled: boolean;
  lastRunAtIso: string | null;
  runCount: number;
}

interface AutomationRunDto {
  id: string;
  ruleId: string;
  ruleName: string;
  ticketId: string;
  status: string;
  details: Record<string, unknown>;
  errorMessage: string | null;
  executedAtIso: string;
}

interface EmailTemplateDto {
  id: string;
  templateKey: string;
  name: string;
  description: string;
  subjectTemplate: string;
  bodyTemplate: string;
  isEnabled: boolean;
  updatedAtIso: string;
}

interface EmailLogDto {
  id: string;
  ticketId: string | null;
  templateKey: string;
  recipientEmail: string;
  subject: string;
  status: string;
  provider: string;
  errorMessage: string | null;
  createdAtIso: string;
}

interface TagDto {
  id: string;
  name: string;
  colorToken: string;
  description: string;
  isActive: boolean;
}

interface CsatRowDto {
  id: string;
  ticketId: string;
  ticketCode: string;
  ticketSubject: string;
  customerHandle: string | null;
  agentHandle: string | null;
  rating: number;
  issueResolved: string;
  agentRating: number;
  feedbackText: string | null;
  suggestionsText: string | null;
  createdAtIso: string;
}

interface AuditLogDto {
  id: string;
  actorHandle: string;
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown>;
  createdAtIso: string;
}

interface BackendSettingsPayload {
  attachments: {
    maxFilesPerUpload: number;
    maxFileSizeBytes: number;
    allowedExtensions: string[];
  };
  inactivity: {
    enabled: boolean;
    reminder1AfterHours: number;
    reminder2AfterHours: number;
    autoSolveAfterHours: number;
    autoCloseAfterHours: number;
  };
  csat: {
    enabled: boolean;
    sendDelayHours: number;
  };
  tickets: {
    allowReopenDays: number;
    supportInboxEmail: string;
    brandName: string;
  };
}

interface AdminBootstrapPayload {
  allPermissions: string[];
  roles: RoleDto[];
  teams: SupportTeamDto[];
  categories: SupportCategoryDto[];
  subcategories: SupportSubcategoryDto[];
  customFields: SupportCustomFieldDto[];
  statuses: SupportStatusDto[];
  priorities: SupportPriorityDto[];
  cannedMessages: SupportCannedMessageDto[];
  automationRules: AutomationRuleDto[];
  automationRuns: AutomationRunDto[];
  emailTemplates: EmailTemplateDto[];
  emailLogs: EmailLogDto[];
  kbCategories: SupportKbCategoryDto[];
  kbArticles: SupportKbArticleDetailDto[];
  tags: TagDto[];
  csatFeedback: CsatRowDto[];
  auditLogs: AuditLogDto[];
  settings: BackendSettingsPayload;
  agents: SupportAgentWithStatsDto[];
  agentIcons: SupportAgentIconDto[];
  analytics: SupportAnalyticsDto;
}

type DeleteResourceTarget =
  | {type: 'team'; id: string; name: string}
  | {type: 'category'; id: string; name: string}
  | {type: 'subcategory'; id: string; name: string}
  | {type: 'custom_field'; id: string; name: string}
  | {type: 'kb_category'; id: string; name: string};

const REPLY_PLACEHOLDER_REGEX = /\{\{\s*(?:last_comment|reply_message)\s*\}\}/i;

function splitReplyTemplate(body: string): {above: string; below: string} {
  const match = REPLY_PLACEHOLDER_REGEX.exec(body);
  if (!match) {
    return {above: body.trim(), below: ''};
  }
  const above = body.slice(0, match.index).trim();
  const below = body
    .slice(match.index + match[0].length)
    .replace(/\{\{\s*(?:last_comment|reply_message)\s*\}\}/gi, '')
    .trim();
  return {above, below};
}

function composeReplyTemplate(above: string, below: string): string {
  return [above.trim(), '{{last_comment}}', below.trim()].filter(Boolean).join('\n\n');
}

export function SupportAdminPanel({
  onConfigChanged,
}: {
  onConfigChanged?: () => void;
} = {}) {
  const {account, isLoadingAuth, supportAccess, navigateSupport} = usePlatform();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [data, setData] = useState<AdminBootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ok: boolean; text: string} | null>(null);

  // Tick runner state
  const [runningTick, setRunningTick] = useState(false);

  // Staff assignment form
  const [staffIdentifier, setStaffIdentifier] = useState('');
  const [staffRoleSlug, setStaffRoleSlug] = useState('support_agent');
  const [staffTeamId, setStaffTeamId] = useState('');
  const [staffAvailability, setStaffAvailability] = useState<'online' | 'away' | 'offline'>('online');
  const [staffDisplayName, setStaffDisplayName] = useState('');
  const [staffSignature, setStaffSignature] = useState('');
  const [staffActive, setStaffActive] = useState(true);

  // Role permission editor
  const [selectedRoleSlug, setSelectedRoleSlug] = useState('support_agent');
  const [roleName, setRoleName] = useState('');
  const [roleDesc, setRoleDesc] = useState('');
  const [rolePerms, setRolePerms] = useState<string[]>([]);

  // Agent Profile Icons Gallery
  const [iconName, setIconName] = useState('');
  const [iconImageUrl, setIconImageUrl] = useState('');
  const [iconUploadBase64, setIconUploadBase64] = useState('');
  const [iconUploadMime, setIconUploadMime] = useState('');
  const [iconUploadPreview, setIconUploadPreview] = useState('');
  const [savingIcon, setSavingIcon] = useState(false);

  // Teams / Categories / Subcategories / Custom Fields
  const [editingTeamId, setEditingTeamId] = useState<string | undefined>(undefined);
  const [teamName, setTeamName] = useState('');
  const [teamSlug, setTeamSlug] = useState('');
  const [teamDesc, setTeamDesc] = useState('');
  const [teamDefaultCatSlug, setTeamDefaultCatSlug] = useState('');
  const [teamActive, setTeamActive] = useState(true);
  const [savingTeam, setSavingTeam] = useState(false);

  const [editingCatId, setEditingCatId] = useState<string | undefined>(undefined);
  const [catName, setCatName] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catTeamId, setCatTeamId] = useState('');
  const [catSortOrder, setCatSortOrder] = useState('10');
  const [catRequireAuth, setCatRequireAuth] = useState(false);
  const [catActive, setCatActive] = useState(true);
  const [savingCategory, setSavingCategory] = useState(false);

  const [editingSubId, setEditingSubId] = useState<string | undefined>(undefined);
  const [subCatId, setSubCatId] = useState('');
  const [subName, setSubName] = useState('');
  const [subSlug, setSubSlug] = useState('');
  const [subDesc, setSubDesc] = useState('');
  const [subPriority, setSubPriority] = useState('normal');
  const [subTeamId, setSubTeamId] = useState('');
  const [subRequiredFields, setSubRequiredFields] = useState<string[]>([]);
  const [subSortOrder, setSubSortOrder] = useState('10');
  const [subRequireAuth, setSubRequireAuth] = useState(false);
  const [subActive, setSubActive] = useState(true);
  const [savingSubcategory, setSavingSubcategory] = useState(false);

  const [editingFldId, setEditingFldId] = useState<string | undefined>(undefined);
  const [fldKey, setFldKey] = useState('');
  const [fldLabel, setFldLabel] = useState('');
  const [fldType, setFldType] = useState<'text' | 'textarea' | 'select' | 'checkbox' | 'url' | 'version'>('text');
  const [fldPlaceholder, setFldPlaceholder] = useState('');
  const [fldHelpText, setFldHelpText] = useState('');
  const [fldOptionsText, setFldOptionsText] = useState('');
  const [fldCatId, setFldCatId] = useState('');
  const [fldSubCatId, setFldSubCatId] = useState('');
  const [fldRequired, setFldRequired] = useState(false);
  const [fldMinLength, setFldMinLength] = useState('');
  const [fldMaxLength, setFldMaxLength] = useState('');
  const [fldPattern, setFldPattern] = useState('');
  const [fldSortOrder, setFldSortOrder] = useState('10');
  const [fldActive, setFldActive] = useState(true);
  const [savingField, setSavingField] = useState(false);

  // Safe Delete Confirmation Dialog
  const [deleteConfirm, setDeleteConfirm] = useState<{
    target: DeleteResourceTarget;
    requiresAgentHandling: boolean;
    assignedAgentsCount: number;
    reassignTeamId: string;
    unassignAgents: boolean;
    errorMsg: string | null;
  } | null>(null);
  const [deletingResource, setDeletingResource] = useState(false);

  // Canned + Tags
  const [canId, setCanId] = useState<string | undefined>(undefined);
  const [canTitle, setCanTitle] = useState('');
  const [canShortcut, setCanShortcut] = useState('/macro');
  const [canVisibility, setCanVisibility] = useState<'public' | 'internal'>('public');
  const [canBody, setCanBody] = useState('');
  const [tagName, setTagName] = useState('');
  const [tagDesc, setTagDesc] = useState('');

  // Automation Rule builder
  const [ruleId, setRuleId] = useState<string | undefined>(undefined);
  const [ruleName, setRuleName] = useState('');
  const [ruleDesc, setRuleDesc] = useState('');
  const [ruleTrigger, setRuleTrigger] = useState<AutomationRuleDto['triggerEvent']>('ticket_created');
  const [ruleCondField, setRuleCondField] = useState('category_slug');
  const [ruleCondOp, setRuleCondOp] = useState('equals');
  const [ruleCondVal, setRuleCondVal] = useState('store-billing');
  const [ruleActType, setRuleActType] = useState('set_priority');
  const [ruleActVal, setRuleActVal] = useState('high');
  const [ruleRunOnce, setRuleRunOnce] = useState(true);
  const [ruleEnabled, setRuleEnabled] = useState(true);

  // Email Templates
  const [selectedTplKey, setSelectedTplKey] = useState('');
  const [tplSubject, setTplSubject] = useState('');
  const [tplBody, setTplBody] = useState('');
  const [tplReplyAbove, setTplReplyAbove] = useState('');
  const [tplReplyBelow, setTplReplyBelow] = useState('');
  const [tplEnabled, setTplEnabled] = useState(true);
  const [testEmailTo, setTestEmailTo] = useState('');
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const [emailPreview, setEmailPreview] = useState<{
    templateKey: string;
    subject: string;
    html: string;
    status: string;
    toEmail: string;
  } | null>(null);

  // KB Categories Editor
  const [kbCatId, setKbCatId] = useState<string | undefined>(undefined);
  const [kbCatName, setKbCatName] = useState('');
  const [kbCatSlug, setKbCatSlug] = useState('');
  const [kbCatDesc, setKbCatDesc] = useState('');
  const [kbCatIconName, setKbCatIconName] = useState('BookOpen');
  const [kbCatImageUrl, setKbCatImageUrl] = useState('');
  const [kbCatSortOrder, setKbCatSortOrder] = useState('10');
  const [kbCatActive, setKbCatActive] = useState(true);
  const [savingKbCategory, setSavingKbCategory] = useState(false);

  // KB Editor
  const [kbId, setKbId] = useState<string | undefined>(undefined);
  const [kbTitle, setKbTitle] = useState('');
  const [kbSlug, setKbSlug] = useState('');
  const [kbExcerpt, setKbExcerpt] = useState('');
  const [kbContent, setKbContent] = useState('');
  const [kbCategoryId, setKbCategoryId] = useState('');
  const [kbSection, setKbSection] = useState('Getting Started');
  const [kbIconName, setKbIconName] = useState('');
  const [kbImageUrl, setKbImageUrl] = useState('');
  const [kbTags, setKbTags] = useState('');
  const [kbStatus, setKbStatus] = useState<'draft' | 'published'>('published');
  const [kbPopular, setKbPopular] = useState(false);
  const [kbAttachmentIds, setKbAttachmentIds] = useState<string[]>([]);

  // Settings drafts
  const [attMaxFiles, setAttMaxFiles] = useState(5);
  const [attMaxSizeMb, setAttMaxSizeMb] = useState(2.5);
  const [attExtensions, setAttExtensions] = useState('png, jpg, jpeg, webp, gif, txt, log, json, zip');
  const [inactEnabled, setInactEnabled] = useState(true);
  const [inactRem1, setInactRem1] = useState(48);
  const [inactRem2, setInactRem2] = useState(24);
  const [inactSolve, setInactSolve] = useState(24);
  const [inactClose, setInactClose] = useState(72);
  const [csatEnabled, setCsatEnabled] = useState(true);
  const [csatDelay, setCsatDelay] = useState(24);
  const [reopenDays, setReopenDays] = useState(14);
  const [inboxEmail, setInboxEmail] = useState('support@mapleclient.net');
  const [brandName, setBrandName] = useState('Maple Support');

  const hydrateFromBootstrap = useCallback((boot: AdminBootstrapPayload) => {
    setData(boot);
    const activeRole = boot.roles.find((r) => r.slug === selectedRoleSlug) ?? boot.roles[0];
    if (activeRole) {
      setSelectedRoleSlug(activeRole.slug);
      setRoleName(activeRole.name);
      setRoleDesc(activeRole.description);
      setRolePerms(activeRole.permissions);
    }
    if (!subCatId && boot.categories[0]) setSubCatId(boot.categories[0].id);
    if (!kbCategoryId && boot.kbCategories[0]) setKbCategoryId(boot.kbCategories[0].id);

    const activeTpl =
      boot.emailTemplates.find((t) => t.templateKey === selectedTplKey) ?? boot.emailTemplates[0];
    if (activeTpl) {
      setSelectedTplKey(activeTpl.templateKey);
      setTplSubject(activeTpl.subjectTemplate);
      setTplBody(activeTpl.bodyTemplate);
      const split = splitReplyTemplate(activeTpl.bodyTemplate);
      setTplReplyAbove(split.above);
      setTplReplyBelow(split.below);
      setTplEnabled(activeTpl.isEnabled);
    }

    if (boot.settings) {
      setAttMaxFiles(boot.settings.attachments.maxFilesPerUpload);
      setAttMaxSizeMb(Number((boot.settings.attachments.maxFileSizeBytes / (1024 * 1024)).toFixed(2)));
      setAttExtensions(boot.settings.attachments.allowedExtensions.join(', '));
      setInactEnabled(boot.settings.inactivity.enabled);
      setInactRem1(boot.settings.inactivity.reminder1AfterHours);
      setInactRem2(boot.settings.inactivity.reminder2AfterHours);
      setInactSolve(boot.settings.inactivity.autoSolveAfterHours);
      setInactClose(boot.settings.inactivity.autoCloseAfterHours);
      setCsatEnabled(boot.settings.csat.enabled);
      setCsatDelay(boot.settings.csat.sendDelayHours);
      setReopenDays(boot.settings.tickets.allowReopenDays);
      setInboxEmail(boot.settings.tickets.supportInboxEmail);
      setBrandName(boot.settings.tickets.brandName);
    }
  }, [kbCategoryId, selectedRoleSlug, selectedTplKey, subCatId]);

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await mapleApiRequest<AdminBootstrapPayload>('/api/v1/support/admin/bootstrap');
    if (!res.ok) {
      setError(res.data.error ?? 'Unable to load Support Admin Panel.');
    } else {
      hydrateFromBootstrap(res.data);
    }
    setLoading(false);
  }, [hydrateFromBootstrap]);

  useEffect(() => {
    if (account && supportAccess.isAdminPanelEligible) {
      void loadBootstrap();
    } else {
      setLoading(false);
    }
  }, [account, supportAccess.isAdminPanelEligible, loadBootstrap]);

  const hasPerm = (perm: string) =>
    supportAccess.permissions.includes(perm) ||
    account?.role === 'admin' ||
    supportAccess.roleSlug === 'support_admin';

  const notify = (ok: boolean, text: string) => {
    setNotice({ok, text});
  };

  if (isLoadingAuth || loading) {
    return (
      <div className="rounded-xl border border-slate-900/10 bg-white p-10 text-center text-sm text-slate-600 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#A5A09B]">
        Loading Support Admin Console…
      </div>
    );
  }

  if (!account) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-slate-900/10 bg-white p-8 text-center dark:border-[#302A27] dark:bg-[#19191D]">
        <Lock className="mx-auto h-8 w-8 text-[#C65A24] dark:text-[#F09A5A]" />
        <h1 className="mt-3 font-display text-xl font-bold text-slate-950 dark:text-[#F5F3F1]">
          Sign in required for Support Admin
        </h1>
        <button
          type="button"
          onClick={() => window.location.assign(getSupportAccountSignInUrl('/admin'))}
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#C65A24] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8F3518]"
        >
          <span>Sign In</span>
        </button>
      </div>
    );
  }

  if (!supportAccess.isAdminPanelEligible) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-red-500/30 bg-white p-8 text-center dark:border-red-500/35 dark:bg-[#19191D]">
        <Shield className="mx-auto h-8 w-8 text-red-600 dark:text-red-400" />
        <h1 className="mt-3 font-display text-xl font-bold text-slate-950 dark:text-[#F5F3F1]">
          Support Administrator access required
        </h1>
        <p className="mt-2 text-xs text-slate-600 dark:text-[#A5A09B]">
          Only Support Admins can manage staff roles, email templates, and support settings.
        </p>
        <button
          type="button"
          onClick={() => navigateSupport(supportAccess.isSupportStaff ? 'agent' : '')}
          className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-900/15 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800 dark:border-[#302A27] dark:bg-[#202024] dark:text-[#D2CCC6]"
        >
          <span>{supportAccess.isSupportStaff ? 'Return to Agent Workspace' : 'Return to Help Center'}</span>
        </button>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-red-500/30 bg-red-50 p-6 text-sm text-red-700 dark:bg-red-950/35 dark:text-red-300">
        {error ?? 'Support Admin data failed to load.'}
      </div>
    );
  }

  const handleRunEngineTick = async () => {
    setRunningTick(true);
    setNotice(null);
    const res = await mapleApiRequest<{
      summary?: {
        processedPendingTickets: number;
        reminder1Sent: number;
        reminder2Sent: number;
        autoSolvedCount: number;
        autoClosedCount: number;
        csatEmailsSent: number;
        scheduledRulesExecuted: number;
      };
    }>('/api/v1/support/admin/automation-rules/run-tick', {method: 'POST'});
    setRunningTick(false);
    if (!res.ok) {
      notify(false, res.data.error ?? 'Engine tick failed.');
      return;
    }
    const s = res.data.summary;
    notify(
      true,
      `Engine tick complete: checked ${s?.processedPendingTickets ?? 0} pending tickets · Reminder 1: ${s?.reminder1Sent ?? 0} · Reminder 2: ${s?.reminder2Sent ?? 0} · Auto-Solved: ${s?.autoSolvedCount ?? 0} · Auto-Closed: ${s?.autoClosedCount ?? 0} · CSAT sent: ${s?.csatEmailsSent ?? 0}.`,
    );
    await loadBootstrap();
  };

  const handleSaveStaff = async (e: FormEvent) => {
    e.preventDefault();
    const res = await mapleApiRequest('/api/v1/support/admin/staff', {
      method: 'PUT',
      body: JSON.stringify({
        userIdentifier: staffIdentifier,
        roleSlug: staffRoleSlug,
        teamId: staffTeamId || null,
        availability: staffAvailability,
        displayName: staffDisplayName.trim() ? staffDisplayName.trim() : null,
        signatureText: staffSignature || null,
        isActive: staffActive,
      }),
    });
    if (!res.ok) {
      notify(false, res.data.error ?? 'Could not save staff assignment.');
      return;
    }
    setStaffIdentifier('');
    setStaffDisplayName('');
    setStaffSignature('');
    notify(true, 'Support staff permissions saved.');
    await loadBootstrap();
  };

  const handleSaveRole = async (e: FormEvent) => {
    e.preventDefault();
    const res = await mapleApiRequest('/api/v1/support/admin/roles', {
      method: 'PUT',
      body: JSON.stringify({
        slug: selectedRoleSlug,
        name: roleName,
        description: roleDesc,
        permissions: rolePerms,
      }),
    });
    if (!res.ok) {
      notify(false, res.data.error ?? 'Could not save role permissions.');
      return;
    }
    notify(true, `Permissions updated for role "${roleName}".`);
    await loadBootstrap();
  };

  const handleSelectIconFile = async (file: File | null) => {
    if (!file) return;
    const result = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(new Error('Could not read image file.'));
      reader.readAsDataURL(file);
    }).catch(() => '');
    if (!result) {
      notify(false, 'Unable to read selected image file.');
      return;
    }
    const commaIdx = result.indexOf(',');
    setIconUploadBase64(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    setIconUploadMime(file.type || 'image/png');
    setIconUploadPreview(result);
    if (!iconName.trim()) {
      setIconName(file.name.replace(/\.[^.]+$/, '').slice(0, 60));
    }
  };

  const handleAddAgentIcon = async (e: FormEvent) => {
    e.preventDefault();
    setSavingIcon(true);
    const payload = iconUploadBase64
      ? {
          name: iconName.trim(),
          contentBase64: iconUploadBase64,
          mimeType: iconUploadMime || 'image/png',
        }
      : {
          name: iconName.trim(),
          imageUrl: iconImageUrl.trim(),
        };
    const res = await mapleApiRequest('/api/v1/support/admin/icons', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setSavingIcon(false);
    if (!res.ok) {
      notify(false, res.data.error ?? 'Could not add agent profile icon.');
      return;
    }
    setIconName('');
    setIconImageUrl('');
    setIconUploadBase64('');
    setIconUploadMime('');
    setIconUploadPreview('');
    notify(true, 'Agent profile icon added to gallery.');
    await loadBootstrap();
  };

  const handleToggleAgentIcon = async (ic: SupportAgentIconDto) => {
    const res = await mapleApiRequest(`/api/v1/support/admin/icons/${encodeURIComponent(ic.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({isActive: !ic.isActive}),
    });
    if (!res.ok) {
      notify(false, res.data.error ?? 'Could not update icon status.');
      return;
    }
    notify(true, `Icon "${ic.name}" ${!ic.isActive ? 'activated' : 'disabled'}.`);
    await loadBootstrap();
  };

  const handleDeleteAgentIcon = async (ic: SupportAgentIconDto) => {
    const res = await mapleApiRequest(`/api/v1/support/admin/icons/${encodeURIComponent(ic.id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      notify(false, res.data.error ?? 'Could not remove icon.');
      return;
    }
    notify(true, `Removed icon "${ic.name}".`);
    await loadBootstrap();
  };

  const resetTeamForm = () => {
    setEditingTeamId(undefined);
    setTeamName('');
    setTeamSlug('');
    setTeamDesc('');
    setTeamDefaultCatSlug('');
    setTeamActive(true);
  };

  const resetCategoryForm = () => {
    setEditingCatId(undefined);
    setCatName('');
    setCatSlug('');
    setCatDesc('');
    setCatTeamId('');
    setCatSortOrder('10');
    setCatRequireAuth(false);
    setCatActive(true);
  };

  const resetSubcategoryForm = (defaultCatId?: string) => {
    setEditingSubId(undefined);
    setSubCatId(defaultCatId ?? data.categories[0]?.id ?? '');
    setSubName('');
    setSubSlug('');
    setSubDesc('');
    setSubPriority('normal');
    setSubTeamId('');
    setSubRequiredFields([]);
    setSubSortOrder('10');
    setSubRequireAuth(false);
    setSubActive(true);
  };

  const resetFieldForm = () => {
    setEditingFldId(undefined);
    setFldKey('');
    setFldLabel('');
    setFldType('text');
    setFldPlaceholder('');
    setFldHelpText('');
    setFldOptionsText('');
    setFldCatId('');
    setFldSubCatId('');
    setFldRequired(false);
    setFldMinLength('');
    setFldMaxLength('');
    setFldPattern('');
    setFldSortOrder('10');
    setFldActive(true);
  };

  const handleSaveTeam = async (e: FormEvent) => {
    e.preventDefault();
    setSavingTeam(true);
    const res = await mapleApiRequest('/api/v1/support/admin/teams', {
      method: 'PUT',
      body: JSON.stringify({
        id: editingTeamId,
        slug: editingTeamId && teamSlug.trim() ? teamSlug.trim() : undefined,
        name: teamName,
        description: teamDesc,
        defaultCategorySlug: teamDefaultCatSlug || null,
        isActive: editingTeamId ? teamActive : true,
      }),
    });
    setSavingTeam(false);
    if (!res.ok) return notify(false, res.data.error ?? 'Unable to save team.');
    const wasEdit = Boolean(editingTeamId);
    resetTeamForm();
    notify(true, wasEdit ? 'Support team updated.' : 'Support team created.');
    onConfigChanged?.();
    await loadBootstrap();
  };

  const handleSaveCategory = async (e: FormEvent) => {
    e.preventDefault();
    setSavingCategory(true);
    const res = await mapleApiRequest('/api/v1/support/admin/categories', {
      method: 'PUT',
      body: JSON.stringify({
        id: editingCatId,
        slug: editingCatId && catSlug.trim() ? catSlug.trim() : undefined,
        name: catName,
        description: catDesc,
        defaultTeamId: catTeamId || null,
        sortOrder: Number.isFinite(Number(catSortOrder)) ? Number(catSortOrder) : 10,
        requireAuth: catRequireAuth,
        isActive: editingCatId ? catActive : true,
      }),
    });
    setSavingCategory(false);
    if (!res.ok) return notify(false, res.data.error ?? 'Unable to save category.');
    const wasEdit = Boolean(editingCatId);
    resetCategoryForm();
    notify(true, wasEdit ? 'Support category updated.' : 'Support category created.');
    onConfigChanged?.();
    await loadBootstrap();
  };

  const handleSaveSubcategory = async (e: FormEvent) => {
    e.preventDefault();
    if (!subCatId) {
      return notify(false, 'Please select a parent category.');
    }
    setSavingSubcategory(true);
    const res = await mapleApiRequest('/api/v1/support/admin/subcategories', {
      method: 'PUT',
      body: JSON.stringify({
        id: editingSubId,
        categoryId: subCatId,
        slug: editingSubId && subSlug.trim() ? subSlug.trim() : undefined,
        name: subName,
        description: subDesc,
        defaultPriority: subPriority,
        defaultTeamId: subTeamId || null,
        requiredFields: subRequiredFields,
        sortOrder: Number.isFinite(Number(subSortOrder)) ? Number(subSortOrder) : 10,
        requireAuth: subRequireAuth,
        isActive: editingSubId ? subActive : true,
      }),
    });
    setSavingSubcategory(false);
    if (!res.ok) return notify(false, res.data.error ?? 'Unable to save subcategory.');
    const wasEdit = Boolean(editingSubId);
    resetSubcategoryForm();
    notify(true, wasEdit ? 'Subcategory updated.' : 'Subcategory added.');
    onConfigChanged?.();
    await loadBootstrap();
  };

  const handleSaveCustomField = async (e: FormEvent) => {
    e.preventDefault();
    const parsedOptions = fldOptionsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const pipeIdx = line.indexOf('|');
        if (pipeIdx === -1) {
          return {value: line, label: line};
        }
        const val = line.slice(0, pipeIdx).trim();
        const lbl = line.slice(pipeIdx + 1).trim();
        return {value: val || lbl, label: lbl || val};
      });

    if (fldType === 'select' && parsedOptions.length === 0) {
      return notify(false, 'Dropdown fields require at least one option (one per line).');
    }

    const validation: {minLength?: number; maxLength?: number; pattern?: string} = {};
    if (fldMinLength.trim() && Number.isFinite(Number(fldMinLength))) {
      validation.minLength = Number(fldMinLength);
    }
    if (fldMaxLength.trim() && Number.isFinite(Number(fldMaxLength))) {
      validation.maxLength = Number(fldMaxLength);
    }
    if (fldPattern.trim()) {
      validation.pattern = fldPattern.trim();
    }

    setSavingField(true);
    const res = await mapleApiRequest('/api/v1/support/admin/custom-fields', {
      method: 'PUT',
      body: JSON.stringify({
        id: editingFldId,
        fieldKey: fldKey,
        label: fldLabel,
        fieldType: fldType,
        placeholder: fldPlaceholder,
        helpText: fldHelpText,
        options: parsedOptions,
        categoryId: fldCatId || null,
        subcategoryId: fldSubCatId || null,
        required: fldRequired,
        validation,
        sortOrder: Number.isFinite(Number(fldSortOrder)) ? Number(fldSortOrder) : 10,
        isActive: editingFldId ? fldActive : true,
      }),
    });
    setSavingField(false);
    if (!res.ok) return notify(false, res.data.error ?? 'Unable to save custom field.');
    const wasEdit = Boolean(editingFldId);
    resetFieldForm();
    notify(true, wasEdit ? 'Custom field updated.' : 'Custom field created.');
    onConfigChanged?.();
    await loadBootstrap();
  };

  const openDeleteConfirm = (target: DeleteResourceTarget) => {
    const assignedAgentsCount =
      target.type === 'team' ? data.agents.filter((ag) => ag.teamId === target.id).length : 0;
    const altTeam =
      target.type === 'team'
        ? data.teams.find((t) => t.id !== target.id && t.isActive !== false)
        : undefined;
    setDeleteConfirm({
      target,
      requiresAgentHandling: assignedAgentsCount > 0,
      assignedAgentsCount,
      reassignTeamId: altTeam?.id ?? '',
      unassignAgents: assignedAgentsCount > 0 && !altTeam,
      errorMsg: null,
    });
  };

  const executeConfirmedDelete = async () => {
    if (!deleteConfirm) return;
    const {target} = deleteConfirm;
    setDeletingResource(true);
    setDeleteConfirm((prev) => (prev ? {...prev, errorMsg: null} : null));

    let url = '';
    const init: RequestInit = {method: 'DELETE'};
    if (target.type === 'team') {
      url = `/api/v1/support/admin/teams/${encodeURIComponent(target.id)}`;
      init.body = JSON.stringify({
        reassignTeamId: deleteConfirm.unassignAgents ? null : deleteConfirm.reassignTeamId || null,
        unassignAgents: deleteConfirm.unassignAgents,
      });
    } else if (target.type === 'category') {
      url = `/api/v1/support/admin/categories/${encodeURIComponent(target.id)}`;
    } else if (target.type === 'subcategory') {
      url = `/api/v1/support/admin/subcategories/${encodeURIComponent(target.id)}`;
    } else if (target.type === 'kb_category') {
      url = `/api/v1/support/admin/kb-categories/${encodeURIComponent(target.id)}`;
    } else {
      url = `/api/v1/support/admin/custom-fields/${encodeURIComponent(target.id)}`;
    }

    const res = await mapleApiRequest<{
      mode?: 'deleted' | 'archived';
      message?: string;
      code?: string;
      dependencies?: {assignedAgents?: number};
    }>(url, init);
    setDeletingResource(false);

    if (!res.ok) {
      if (res.data.code === 'TEAM_HAS_AGENTS') {
        const count = res.data.dependencies?.assignedAgents ?? deleteConfirm.assignedAgentsCount;
        setDeleteConfirm((prev) =>
          prev
            ? {
                ...prev,
                requiresAgentHandling: true,
                assignedAgentsCount: count,
                errorMsg: res.data.error ?? 'Handle assigned agents before deleting this team.',
              }
            : null,
        );
        return;
      }
      setDeleteConfirm((prev) =>
        prev ? {...prev, errorMsg: res.data.error ?? 'Delete request failed.'} : null,
      );
      return;
    }

    if (target.type === 'team' && editingTeamId === target.id) resetTeamForm();
    if (target.type === 'category' && editingCatId === target.id) resetCategoryForm();
    if (target.type === 'subcategory' && editingSubId === target.id) resetSubcategoryForm();
    if (target.type === 'custom_field' && editingFldId === target.id) resetFieldForm();
    if (target.type === 'kb_category' && kbCatId === target.id) resetKbCategoryForm();

    setDeleteConfirm(null);
    notify(true, res.data.message ?? 'Record updated.');
    onConfigChanged?.();
    await loadBootstrap();
  };

  const handleSaveCanned = async (e: FormEvent) => {
    e.preventDefault();
    const res = await mapleApiRequest('/api/v1/support/admin/canned-messages', {
      method: 'PUT',
      body: JSON.stringify({
        id: canId,
        title: canTitle,
        shortcut: canShortcut,
        visibility: canVisibility,
        body: canBody,
        isActive: true,
      }),
    });
    if (!res.ok) return notify(false, res.data.error ?? 'Unable to save canned message.');
    setCanId(undefined);
    setCanTitle('');
    setCanBody('');
    notify(true, 'Canned response saved.');
    await loadBootstrap();
  };

  const handleDeleteCanned = async (id: string) => {
    const res = await mapleApiRequest(`/api/v1/support/admin/canned-messages/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) return notify(false, res.data.error ?? 'Unable to delete canned message.');
    notify(true, 'Canned response deleted.');
    await loadBootstrap();
  };

  const handleSaveTag = async (e: FormEvent) => {
    e.preventDefault();
    const res = await mapleApiRequest('/api/v1/support/admin/tags', {
      method: 'PUT',
      body: JSON.stringify({name: tagName, colorToken: 'orange', description: tagDesc}),
    });
    if (!res.ok) return notify(false, res.data.error ?? 'Unable to save tag.');
    setTagName('');
    setTagDesc('');
    notify(true, 'Tag saved.');
    await loadBootstrap();
  };

  const handleSaveRule = async (e: FormEvent) => {
    e.preventDefault();
    const res = await mapleApiRequest('/api/v1/support/admin/automation-rules', {
      method: 'PUT',
      body: JSON.stringify({
        id: ruleId,
        name: ruleName,
        description: ruleDesc,
        triggerEvent: ruleTrigger,
        conditions: ruleCondVal.trim()
          ? [{field: ruleCondField, operator: ruleCondOp, value: ruleCondVal.trim()}]
          : [],
        actions: [{type: ruleActType, value: ruleActVal.trim()}],
        runOncePerTicket: ruleRunOnce,
        isEnabled: ruleEnabled,
      }),
    });
    if (!res.ok) return notify(false, res.data.error ?? 'Unable to save automation rule.');
    setRuleId(undefined);
    setRuleName('');
    setRuleDesc('');
    notify(true, 'Automation rule saved.');
    await loadBootstrap();
  };

  const handleToggleRule = async (rule: AutomationRuleDto) => {
    const res = await mapleApiRequest('/api/v1/support/admin/automation-rules', {
      method: 'PUT',
      body: JSON.stringify({...rule, isEnabled: !rule.isEnabled}),
    });
    if (!res.ok) return notify(false, res.data.error ?? 'Unable to update rule.');
    notify(true, `Rule "${rule.name}" ${!rule.isEnabled ? 'enabled' : 'paused'}.`);
    await loadBootstrap();
  };

  const handleDeleteRule = async (id: string) => {
    const res = await mapleApiRequest(`/api/v1/support/admin/automation-rules/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) return notify(false, res.data.error ?? 'Unable to delete automation rule.');
    notify(true, 'Automation rule deleted.');
    await loadBootstrap();
  };

  const handleSaveTemplate = async (e: FormEvent) => {
    e.preventDefault();
    const res = await mapleApiRequest('/api/v1/support/admin/email-templates', {
      method: 'PUT',
      body: JSON.stringify({
        templateKey: selectedTplKey,
        subjectTemplate: tplSubject,
        bodyTemplate: tplBody,
        isEnabled: tplEnabled,
      }),
    });
    if (!res.ok) return notify(false, res.data.error ?? 'Unable to save email template.');
    notify(true, `Email template "${selectedTplKey}" updated.`);
    await loadBootstrap();
  };

  const handleSendTestEmail = async () => {
    const recipient = testEmailTo.trim() || account.email || '';
    if (!recipient) {
      return notify(false, 'Enter a recipient email address to send a test email.');
    }
    setSendingTestEmail(true);
    const res = await mapleApiRequest<{
      status?: string;
      subject?: string;
      previewHtml?: string;
    }>('/api/v1/support/admin/email-templates/test', {
      method: 'POST',
      body: JSON.stringify({
        templateKey: selectedTplKey,
        toEmail: recipient,
        subjectTemplate: tplSubject,
        bodyTemplate: tplBody,
      }),
    });
    setSendingTestEmail(false);
    if (!res.ok) {
      return notify(false, res.data.error ?? 'Unable to dispatch test email.');
    }
    if (res.data.previewHtml) {
      setEmailPreview({
        templateKey: selectedTplKey,
        subject: res.data.subject ?? tplSubject,
        html: res.data.previewHtml,
        status: res.data.status ?? 'sent',
        toEmail: recipient,
      });
    }
    notify(
      true,
      `Test "${selectedTplKey}" email processed for ${recipient} (${res.data.status ?? 'logged'}).`,
    );
    await loadBootstrap();
  };

  const resetKbCategoryForm = () => {
    setKbCatId(undefined);
    setKbCatName('');
    setKbCatSlug('');
    setKbCatDesc('');
    setKbCatIconName('BookOpen');
    setKbCatImageUrl('');
    setKbCatSortOrder('10');
    setKbCatActive(true);
  };

  const handleSaveKbCategory = async (e: FormEvent) => {
    e.preventDefault();
    setSavingKbCategory(true);
    const wasEdit = Boolean(kbCatId);
    const res = await mapleApiRequest<{id?: string}>('/api/v1/support/admin/kb-categories', {
      method: 'PUT',
      body: JSON.stringify({
        id: kbCatId,
        name: kbCatName,
        slug: kbCatSlug || undefined,
        description: kbCatDesc,
        iconName: kbCatIconName || 'BookOpen',
        imageUrl: kbCatImageUrl.trim() ? kbCatImageUrl.trim() : null,
        sortOrder: Number.parseInt(kbCatSortOrder, 10) || 10,
        isActive: kbCatActive,
      }),
    });
    setSavingKbCategory(false);
    if (!res.ok) return notify(false, res.data.error ?? 'Unable to save Knowledge Base category.');
    if (res.data.id && !kbCategoryId) {
      setKbCategoryId(res.data.id);
    }
    resetKbCategoryForm();
    notify(true, wasEdit ? 'Knowledge Base category updated.' : 'Knowledge Base category created.');
    onConfigChanged?.();
    await loadBootstrap();
  };

  const extractInlineAttachmentIds = (content: string): string[] => {
    const matches = content.match(/\/api\/v1\/support\/attachments\/(att_[a-zA-Z0-9_-]+)/g) ?? [];
    const ids = matches
      .map((match) => match.split('/').pop() ?? '')
      .filter((id) => id.startsWith('att_'));
    return Array.from(new Set(ids));
  };

  const handleSaveKbArticle = async (e: FormEvent) => {
    e.preventDefault();
    const mergedAttachmentIds = Array.from(
      new Set([...kbAttachmentIds, ...extractInlineAttachmentIds(kbContent)]),
    );
    const res = await mapleApiRequest('/api/v1/support/admin/kb-articles', {
      method: 'PUT',
      body: JSON.stringify({
        id: kbId,
        title: kbTitle,
        slug: kbSlug || undefined,
        excerpt: kbExcerpt || kbTitle,
        content: kbContent,
        categoryId: kbCategoryId || data.kbCategories[0]?.id,
        sectionName: kbSection,
        iconName: kbIconName.trim() ? kbIconName.trim() : null,
        imageUrl: kbImageUrl.trim() ? kbImageUrl.trim() : null,
        tags: kbTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        status: kbStatus,
        isPopular: kbPopular,
        ...(mergedAttachmentIds.length > 0 ? {attachmentIds: mergedAttachmentIds} : {}),
      }),
    });
    if (!res.ok) return notify(false, res.data.error ?? 'Unable to save Knowledge Base article.');
    setKbId(undefined);
    setKbTitle('');
    setKbSlug('');
    setKbExcerpt('');
    setKbContent('');
    setKbIconName('');
    setKbImageUrl('');
    setKbTags('');
    setKbAttachmentIds([]);
    notify(true, 'Knowledge Base article saved.');
    await loadBootstrap();
  };

  const handleDeleteKbArticle = async (id: string) => {
    const res = await mapleApiRequest(`/api/v1/support/admin/kb-articles/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) return notify(false, res.data.error ?? 'Unable to delete Knowledge Base article.');
    notify(true, 'Article removed.');
    await loadBootstrap();
  };

  const handleSaveSettingsGroup = async (
    key: 'attachments' | 'inactivity' | 'csat' | 'tickets',
    value: Record<string, unknown>,
    label: string,
  ) => {
    const res = await mapleApiRequest('/api/v1/support/admin/settings', {
      method: 'PUT',
      body: JSON.stringify({key, value}),
    });
    if (!res.ok) return notify(false, res.data.error ?? `Unable to update ${label}.`);
    notify(true, `${label} saved.`);
    await loadBootstrap();
  };

  const TABS: {id: AdminTab; label: string; icon: typeof Shield}[] = [
    {id: 'overview', label: 'Overview', icon: Activity},
    {id: 'staff', label: 'Staff & Roles', icon: Users},
    {id: 'structure', label: 'Teams & Fields', icon: FolderKanban},
    {id: 'canned_tags', label: 'Macros & Tags', icon: MessageSquarePlus},
    {id: 'automations', label: 'Automations', icon: Workflow},
    {id: 'emails', label: 'Email Templates', icon: Mail},
    {id: 'kb', label: 'Knowledge Base', icon: BookOpen},
    {id: 'settings', label: 'Settings', icon: Sliders},
    {id: 'csat_audit', label: 'CSAT & Audit', icon: Star},
  ];

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-900/10 pb-5 dark:border-[#302A27]">
        <div>
          <p className="text-xs font-semibold text-[#C65A24] dark:text-[#F09A5A]">
            Maple Support Administration
          </p>
          <h1 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-slate-950 dark:text-[#F5F3F1]">
            Support Settings
          </h1>
          <p className="mt-1 text-xs text-slate-600 dark:text-[#A5A09B]">
            Role: {supportAccess.roleName ?? account.role} · Signed in as {account.handle.replace(/^@+/, '')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasPerm('admin.automations') && (
            <button
              type="button"
              disabled={runningTick}
              onClick={() => void handleRunEngineTick()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#C65A24] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#8F3518] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{runningTick ? 'Running Tick…' : 'Run Engine Tick'}</span>
            </button>
          )}
          <a
            href="/api/v1/support/admin/reports/csv"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-[#302A27] dark:bg-[#202024] dark:text-[#D2CCC6] dark:hover:bg-[#28282D] whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </a>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium ${
            notice.ok
              ? 'border-emerald-500/35 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
              : 'border-red-500/35 bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
          }`}
        >
          <span className="flex items-center gap-2">
            {notice.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
            <span>{notice.text}</span>
          </span>
          <button type="button" onClick={() => setNotice(null)} className="text-[11px] underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-900/10 pb-3 dark:border-[#302A27]">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#C65A24] text-white'
                  : 'border border-transparent text-slate-600 hover:bg-slate-100 dark:text-[#D2CCC6] dark:hover:bg-[#202024]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* OVERVIEW TAB */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {[
              {label: 'Total Tickets', val: data.analytics.totalTickets},
              {label: 'Open / New', val: data.analytics.openTicketsCount + data.analytics.newTicketsCount},
              {label: 'Pending Customer', val: data.analytics.pendingTicketsCount},
              {label: 'Auto-Solved', val: data.analytics.autoSolvedCount},
              {label: 'CSAT Avg', val: data.analytics.csatAverage ? `${data.analytics.csatAverage.toFixed(2)} / 5` : '—'},
              {label: 'Active Staff', val: data.agents.filter((a) => a.isActive).length},
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="rounded-xl border border-slate-900/10 bg-white p-4 dark:border-[#302A27] dark:bg-[#19191D]"
              >
                <p className="text-xs text-slate-500 dark:text-[#A5A09B]">{kpi.label}</p>
                <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-slate-950 dark:text-[#F5F3F1]">
                  {kpi.val}
                </p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#19191D]">
              <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                Inactivity &amp; CSAT Automation Policy
              </h2>
              <div className="mt-3 space-y-2 text-xs text-slate-600 dark:text-[#D2CCC6]">
                <div className="flex justify-between border-b border-slate-900/8 pb-2 dark:border-[#302A27]">
                  <span>Pending Reminder 1</span>
                  <span className="font-mono tabular-nums font-semibold">After {data.settings.inactivity.reminder1AfterHours}h</span>
                </div>
                <div className="flex justify-between border-b border-slate-900/8 pb-2 dark:border-[#302A27]">
                  <span>Pending Reminder 2</span>
                  <span className="font-mono tabular-nums font-semibold">+{data.settings.inactivity.reminder2AfterHours}h</span>
                </div>
                <div className="flex justify-between border-b border-slate-900/8 pb-2 dark:border-[#302A27]">
                  <span>Auto-Solve Inactivity</span>
                  <span className="font-mono tabular-nums font-semibold">+{data.settings.inactivity.autoSolveAfterHours}h</span>
                </div>
                <div className="flex justify-between border-b border-slate-900/8 pb-2 dark:border-[#302A27]">
                  <span>Auto-Close Solved</span>
                  <span className="font-mono tabular-nums font-semibold">+{data.settings.inactivity.autoCloseAfterHours}h</span>
                </div>
                <div className="flex justify-between">
                  <span>CSAT Survey Delay</span>
                  <span className="font-mono tabular-nums font-semibold">
                    {data.settings.csat.enabled ? `${data.settings.csat.sendDelayHours}h after Solve` : 'Disabled'}
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#19191D]">
              <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                Recent Admin Audit Activity
              </h2>
              <div className="mt-3 space-y-2 text-xs">
                {data.auditLogs.slice(0, 6).map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between gap-2 border-b border-slate-900/8 pb-2 last:border-b-0 dark:border-[#302A27]"
                  >
                    <div className="min-w-0 truncate text-slate-800 dark:text-[#D2CCC6]">
                      <span className="font-semibold">{log.actorHandle.replace(/^@+/, '')}</span> · {log.action} ·{' '}
                      <span className="font-mono text-[11px]">{log.targetId}</span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#A5A09B]">
                      {formatShortDateTime(log.createdAtIso)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STAFF & RBAC TAB */}
      {tab === 'staff' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-5">
            <form
              onSubmit={(e) => void handleSaveStaff(e)}
              className="space-y-3 rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#19191D]"
            >
              <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                Assign Support Staff Member
              </h2>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                  Minecraft IGN, Email, or User ID
                </label>
                <input
                  required
                  value={staffIdentifier}
                  onChange={(e) => setStaffIdentifier(e.target.value)}
                  placeholder="Steve or user@example.com"
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-[#C65A24] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                    Support Role
                  </label>
                  <MapleSelect
                    id="admin-staff-role"
                    value={staffRoleSlug}
                    onChange={setStaffRoleSlug}
                    options={data.roles.map((r) => ({value: r.slug, label: r.name}))}
                    className="mt-1"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                    Team
                  </label>
                  <MapleSelect
                    id="admin-staff-team"
                    value={staffTeamId}
                    onChange={setStaffTeamId}
                    options={[
                      {value: '', label: 'Unassigned'},
                      ...data.teams.map((t) => ({value: t.id, label: t.name})),
                    ]}
                    className="mt-1"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                    Availability
                  </label>
                  <MapleSelect
                    id="admin-staff-avail"
                    value={staffAvailability}
                    onChange={(v) => setStaffAvailability(v as 'online' | 'away' | 'offline')}
                    options={[
                      {value: 'online', label: 'Online'},
                      {value: 'away', label: 'Away'},
                      {value: 'offline', label: 'Offline'},
                    ]}
                    className="mt-1"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                    <input
                      type="checkbox"
                      checked={staffActive}
                      onChange={(e) => setStaffActive(e.target.checked)}
                    />
                    <span>Active staff access</span>
                  </label>
                </div>
              </div>
              <div>
                <label
                  htmlFor="admin-staff-display-name"
                  className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
                >
                  Displayed Name (optional)
                </label>
                <input
                  id="admin-staff-display-name"
                  maxLength={48}
                  value={staffDisplayName}
                  onChange={(e) => setStaffDisplayName(e.target.value)}
                  placeholder="e.g. Alex or Maple Support"
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-[#C65A24] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
                <p className="mt-1 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                  Shown to customers in support requests and emails. Leave blank to use their handle.
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                  Reply Signature (optional)
                </label>
                <input
                  value={staffSignature}
                  onChange={(e) => setStaffSignature(e.target.value)}
                  placeholder="Best regards, Maple Team"
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-[#C65A24] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-lg bg-[#C65A24] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8F3518]"
              >
                Save Staff Assignment
              </button>
            </form>

            <div className="rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#19191D]">
              <h3 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                Current Support Roster ({data.agents.length})
              </h3>
              <div className="mt-3 divide-y divide-slate-900/8 dark:divide-[#302A27]">
                {data.agents.map((ag) => {
                  const cleanHandle = ag.handle.replace(/^@+/, '');
                  const shownName = (ag.displayName || '').trim().replace(/^@+/, '') || cleanHandle;
                  const hasCustomName =
                    Boolean(ag.displayName?.trim()) &&
                    shownName.toLowerCase() !== cleanHandle.toLowerCase();
                  return (
                    <div key={ag.userId} className="flex items-center justify-between py-2.5 text-xs">
                      <div className="flex items-center gap-2.5">
                        <AgentIconAvatar iconUrl={ag.avatarIconUrl} name={shownName} size="sm" />
                        <div>
                          <p className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                            {shownName}{' '}
                            {hasCustomName && (
                              <span className="font-normal text-slate-500 dark:text-[#A5A09B]">
                                (@{cleanHandle}){' '}
                              </span>
                            )}
                            <span className="font-normal text-slate-500 dark:text-[#A5A09B]">
                              · {ag.supportRoleName} · {ag.teamName ?? 'No Team'}
                            </span>
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                            {ag.availability} · {ag.activeTicketsCount} active · {ag.solvedCount} solved
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setStaffIdentifier(ag.handle);
                          setStaffRoleSlug(ag.supportRoleSlug);
                          setStaffTeamId(ag.teamId ?? '');
                          setStaffAvailability(ag.availability);
                          setStaffDisplayName(ag.displayName ?? '');
                          setStaffSignature(ag.signatureText ?? '');
                          setStaffActive(ag.isActive);
                        }}
                        className="rounded-md border border-slate-900/12 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#302A27] dark:text-[#D2CCC6] dark:hover:bg-[#202024]"
                      >
                        Edit
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <form
            onSubmit={(e) => void handleSaveRole(e)}
            className="space-y-4 rounded-xl border border-slate-900/10 bg-white p-5 lg:col-span-7 dark:border-[#302A27] dark:bg-[#19191D]"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                Role Permissions
              </h2>
              <div className="w-56">
                <MapleSelect
                  id="admin-role-select"
                  value={selectedRoleSlug}
                  onChange={(slug) => {
                    setSelectedRoleSlug(slug);
                    const found = data.roles.find((r) => r.slug === slug);
                    if (found) {
                      setRoleName(found.name);
                      setRoleDesc(found.description);
                      setRolePerms(found.permissions);
                    }
                  }}
                  options={data.roles.map((r) => ({value: r.slug, label: r.name}))}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                required
                value={roleName}
                onChange={(e) => setRoleName(e.target.value)}
                placeholder="Role display name"
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
              <input
                value={roleDesc}
                onChange={(e) => setRoleDesc(e.target.value)}
                placeholder="Role summary"
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
              {data.allPermissions.map((perm) => {
                const checked = rolePerms.includes(perm);
                return (
                  <label
                    key={perm}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs ${
                      checked
                        ? 'border-[#C65A24]/45 bg-[#FFF4EE] text-slate-950 dark:border-[#C65A24]/50 dark:bg-[#C65A24]/15 dark:text-[#F5F3F1]'
                        : 'border-slate-900/10 bg-slate-50 text-slate-700 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#A5A09B]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setRolePerms((prev) =>
                          e.target.checked
                            ? Array.from(new Set([...prev, perm]))
                            : prev.filter((p) => p !== perm),
                        )
                      }
                    />
                    <span className="font-mono text-[11px]">{perm}</span>
                  </label>
                );
              })}
            </div>

            <button
              type="submit"
              className="rounded-lg bg-[#C65A24] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8F3518]"
            >
              Save Role Permissions
            </button>
          </form>

          {/* Agent Profile Icons Gallery */}
          <div className="space-y-4 rounded-xl border border-slate-900/10 bg-white p-5 lg:col-span-12 dark:border-[#302A27] dark:bg-[#19191D]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                  <ImagePlus className="h-4 w-4 text-[#C65A24] dark:text-[#F09A5A]" />
                  <span>Agent Profile Icons Gallery ({(data.agentIcons ?? []).length})</span>
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-[#A5A09B]">
                  Upload PNG/JPG/WEBP/GIF icons or paste an image URL. Support agents can choose one from this gallery for emails and ticket replies.
                </p>
              </div>
            </div>

            <form
              onSubmit={(e) => void handleAddAgentIcon(e)}
              className="grid grid-cols-1 gap-3 rounded-xl border border-slate-900/10 bg-slate-50/70 p-4 md:grid-cols-12 dark:border-[#302A27] dark:bg-[#141416]"
            >
              <div className="md:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-[#D2CCC6]">
                  Icon Name
                </label>
                <input
                  required
                  value={iconName}
                  onChange={(e) => setIconName(e.target.value)}
                  placeholder="e.g., Froggy Support"
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
                />
              </div>
              <div className="md:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-[#D2CCC6]">
                  Image URL (or upload file)
                </label>
                <input
                  value={iconImageUrl}
                  onChange={(e) => {
                    setIconImageUrl(e.target.value);
                    if (e.target.value.trim()) {
                      setIconUploadBase64('');
                      setIconUploadPreview('');
                    }
                  }}
                  placeholder="https://... or /assets/..."
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
                />
              </div>
              <div className="flex items-end gap-2 md:col-span-3">
                <label className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-900/15 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#232329] dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#D2CCC6]">
                  {iconUploadPreview && (
                    <img
                      src={iconUploadPreview}
                      alt="Selected preview"
                      className="h-5 w-5 rounded object-cover"
                    />
                  )}
                  <span>{iconUploadPreview ? 'Change File' : 'Upload PNG/JPG/WEBP'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={(e) => {
                      void handleSelectIconFile(e.target.files?.[0] ?? null);
                      e.currentTarget.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              </div>
              <div className="flex items-end md:col-span-2">
                <button
                  type="submit"
                  disabled={savingIcon || (!iconUploadBase64 && !iconImageUrl.trim())}
                  className="w-full rounded-lg bg-[#C65A24] px-3 py-2 text-xs font-semibold text-white hover:bg-[#8F3518] disabled:opacity-60"
                >
                  {savingIcon ? 'Adding…' : 'Add Icon'}
                </button>
              </div>
            </form>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {(data.agentIcons ?? []).map((ic) => (
                <div
                  key={ic.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-900/10 bg-slate-50/70 p-3 dark:border-[#302A27] dark:bg-[#141416]"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <img
                      src={ic.imageUrl}
                      alt={ic.name}
                      className="h-10 w-10 shrink-0 rounded-lg border border-slate-900/10 object-cover dark:border-[#302A27]"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-slate-950 dark:text-[#F5F3F1]">
                        {ic.name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                        {ic.isActive ? 'Active' : 'Disabled'}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleToggleAgentIcon(ic)}
                      className="rounded border border-slate-900/12 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-white dark:hover:bg-white/[0.08] dark:border-[#302A27] dark:text-[#D2CCC6]"
                    >
                      {ic.isActive ? 'Disable' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete icon ${ic.name}`}
                      onClick={() => void handleDeleteAgentIcon(ic)}
                      className="rounded border border-red-500/30 p-1 text-red-600 hover:bg-red-50 dark:text-red-400"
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

      {/* TEAMS, CATEGORIES, SUBCATEGORIES, CUSTOM FIELDS TAB */}
      {tab === 'structure' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* A. Support Teams */}
          <div className="space-y-4 rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#19191D]">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                Support Teams ({data.teams.length})
              </h2>
              {editingTeamId && (
                <button
                  type="button"
                  onClick={resetTeamForm}
                  className="rounded-md border border-slate-900/12 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#302A27] dark:text-[#D2CCC6] dark:hover:bg-[#202024]"
                >
                  Cancel Edit
                </button>
              )}
            </div>
            <form onSubmit={(e) => void handleSaveTeam(e)} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                required
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="Team name"
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
              <MapleSelect
                id="admin-team-default-cat"
                value={teamDefaultCatSlug}
                onChange={setTeamDefaultCatSlug}
                options={[
                  {value: '', label: 'Default category (optional)'},
                  ...data.categories.map((c) => ({value: c.slug, label: c.name})),
                ]}
              />
              {editingTeamId && (
                <input
                  value={teamSlug}
                  onChange={(e) => setTeamSlug(e.target.value)}
                  placeholder="Team slug"
                  className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs sm:col-span-2 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
              )}
              <input
                value={teamDesc}
                onChange={(e) => setTeamDesc(e.target.value)}
                placeholder="Team description"
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs sm:col-span-2 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
              {editingTeamId && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 sm:col-span-2 dark:text-[#D2CCC6]">
                  <input
                    type="checkbox"
                    checked={teamActive}
                    onChange={(e) => setTeamActive(e.target.checked)}
                  />
                  <span>Team is active</span>
                </label>
              )}
              <button
                type="submit"
                disabled={savingTeam}
                className="rounded-lg bg-[#C65A24] px-3 py-2 text-xs font-semibold text-white hover:bg-[#8F3518] disabled:opacity-60 sm:col-span-2"
              >
                {savingTeam ? 'Saving…' : editingTeamId ? 'Save Team Changes' : 'Add Team'}
              </button>
            </form>
            {data.teams.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500 dark:text-[#A5A09B]">
                No support teams configured yet.
              </p>
            ) : (
              <div className="max-h-72 divide-y divide-slate-900/8 overflow-y-auto text-xs dark:divide-[#302A27]">
                {data.teams.map((tm) => {
                  const agentCount = data.agents.filter((ag) => ag.teamId === tm.id).length;
                  return (
                    <div key={tm.id} className="flex items-start justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                          {tm.name}{' '}
                          <span className="font-mono text-[11px] font-normal text-slate-500 dark:text-[#A5A09B]">
                            /{tm.slug}
                          </span>
                          {!tm.isActive && (
                            <span className="ml-2 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                              Archived
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                          {agentCount} agent{agentCount === 1 ? '' : 's'}
                          {tm.defaultCategorySlug ? ` · Default: ${tm.defaultCategorySlug}` : ''}
                          {tm.description ? ` · ${tm.description}` : ''}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={`Edit team ${tm.name}`}
                          onClick={() => {
                            setEditingTeamId(tm.id);
                            setTeamName(tm.name);
                            setTeamSlug(tm.slug);
                            setTeamDesc(tm.description);
                            setTeamDefaultCatSlug(tm.defaultCategorySlug ?? '');
                            setTeamActive(tm.isActive);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-slate-900/12 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#302A27] dark:text-[#D2CCC6] dark:hover:bg-[#202024]"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete team ${tm.name}`}
                          onClick={() => openDeleteConfirm({type: 'team', id: tm.id, name: tm.name})}
                          className="rounded border border-red-500/30 p-1 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* B. Support Categories */}
          <div className="space-y-4 rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#19191D]">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                Ticket Categories ({data.categories.length})
              </h2>
              {editingCatId && (
                <button
                  type="button"
                  onClick={resetCategoryForm}
                  className="rounded-md border border-slate-900/12 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#302A27] dark:text-[#D2CCC6] dark:hover:bg-[#202024]"
                >
                  Cancel Edit
                </button>
              )}
            </div>
            <form onSubmit={(e) => void handleSaveCategory(e)} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                required
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="Category name"
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
              <MapleSelect
                id="admin-cat-team"
                value={catTeamId}
                onChange={setCatTeamId}
                options={[
                  {value: '', label: 'Default team (none)'},
                  ...data.teams.filter((t) => t.isActive !== false || t.id === catTeamId).map((t) => ({value: t.id, label: t.name})),
                ]}
              />
              {editingCatId && (
                <input
                  value={catSlug}
                  onChange={(e) => setCatSlug(e.target.value)}
                  placeholder="Category slug"
                  className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
              )}
              <input
                type="number"
                value={catSortOrder}
                onChange={(e) => setCatSortOrder(e.target.value)}
                placeholder="Sort order (10)"
                className={`rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1] ${
                  editingCatId ? '' : 'sm:col-span-2'
                }`}
              />
              <input
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
                placeholder="Category description"
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs sm:col-span-2 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 sm:col-span-2 dark:text-[#D2CCC6]">
                <input
                  type="checkbox"
                  checked={catRequireAuth}
                  onChange={(e) => setCatRequireAuth(e.target.checked)}
                />
                <span>Require Microsoft sign-in to submit requests</span>
              </label>
              {editingCatId && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 sm:col-span-2 dark:text-[#D2CCC6]">
                  <input
                    type="checkbox"
                    checked={catActive}
                    onChange={(e) => setCatActive(e.target.checked)}
                  />
                  <span>Visible to customers (active)</span>
                </label>
              )}
              <button
                type="submit"
                disabled={savingCategory}
                className="rounded-lg bg-[#C65A24] px-3 py-2 text-xs font-semibold text-white hover:bg-[#8F3518] disabled:opacity-60 sm:col-span-2"
              >
                {savingCategory ? 'Saving…' : editingCatId ? 'Save Category Changes' : 'Add Category'}
              </button>
            </form>
            {data.categories.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500 dark:text-[#A5A09B]">
                No ticket categories configured yet.
              </p>
            ) : (
              <div className="max-h-72 divide-y divide-slate-900/8 overflow-y-auto text-xs dark:divide-[#302A27]">
                {data.categories.map((c) => {
                  const teamNameMatch = c.defaultTeamId
                    ? data.teams.find((t) => t.id === c.defaultTeamId)?.name
                    : null;
                  return (
                    <div key={c.id} className="flex items-start justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                          {c.name}{' '}
                          <span className="font-mono text-[11px] font-normal text-slate-500 dark:text-[#A5A09B]">
                            /{c.slug}
                          </span>
                          {c.requireAuth && (
                            <span className="ml-2 text-[11px] font-semibold text-[#C65A24] dark:text-[#F09A5A]">
                              Sign-in required
                            </span>
                          )}
                          {c.isActive === false && (
                            <span className="ml-2 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                              Archived
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                          Order {c.sortOrder}
                          {teamNameMatch ? ` · Team: ${teamNameMatch}` : ''}
                          {c.description ? ` · ${c.description}` : ''}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={`Edit category ${c.name}`}
                          onClick={() => {
                            setEditingCatId(c.id);
                            setCatName(c.name);
                            setCatSlug(c.slug);
                            setCatDesc(c.description);
                            setCatTeamId(c.defaultTeamId ?? '');
                            setCatSortOrder(String(c.sortOrder ?? 10));
                            setCatRequireAuth(Boolean(c.requireAuth));
                            setCatActive(c.isActive !== false);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-slate-900/12 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#302A27] dark:text-[#D2CCC6] dark:hover:bg-[#202024]"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete category ${c.name}`}
                          onClick={() => openDeleteConfirm({type: 'category', id: c.id, name: c.name})}
                          className="rounded border border-red-500/30 p-1 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* C. Subcategories */}
          <div className="space-y-4 rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#19191D]">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                Subcategories ({data.subcategories.length})
              </h2>
              {editingSubId && (
                <button
                  type="button"
                  onClick={() => resetSubcategoryForm()}
                  className="rounded-md border border-slate-900/12 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#302A27] dark:text-[#D2CCC6] dark:hover:bg-[#202024]"
                >
                  Cancel Edit
                </button>
              )}
            </div>
            <form onSubmit={(e) => void handleSaveSubcategory(e)} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <MapleSelect
                id="admin-sub-cat"
                value={subCatId}
                onChange={setSubCatId}
                options={data.categories.map((c) => ({value: c.id, label: c.name}))}
              />
              <MapleSelect
                id="admin-sub-prio"
                value={subPriority}
                onChange={setSubPriority}
                options={data.priorities.map((p) => ({value: p.slug, label: p.label}))}
              />
              <input
                required
                value={subName}
                onChange={(e) => setSubName(e.target.value)}
                placeholder="Subcategory name"
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
              <MapleSelect
                id="admin-sub-team"
                value={subTeamId}
                onChange={setSubTeamId}
                options={[
                  {value: '', label: 'Inherit category team'},
                  ...data.teams.filter((t) => t.isActive !== false || t.id === subTeamId).map((t) => ({value: t.id, label: t.name})),
                ]}
              />
              {editingSubId && (
                <input
                  value={subSlug}
                  onChange={(e) => setSubSlug(e.target.value)}
                  placeholder="Subcategory slug"
                  className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
              )}
              <input
                type="number"
                value={subSortOrder}
                onChange={(e) => setSubSortOrder(e.target.value)}
                placeholder="Sort order (10)"
                className={`rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1] ${
                  editingSubId ? '' : 'sm:col-span-2'
                }`}
              />
              <input
                value={subDesc}
                onChange={(e) => setSubDesc(e.target.value)}
                placeholder="Subcategory description"
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs sm:col-span-2 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
              {data.customFields.length > 0 && (
                <div className="space-y-1 sm:col-span-2">
                  <p className="text-[11px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                    Require custom fields for this subcategory:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {data.customFields
                      .filter((f) => f.isActive !== false || subRequiredFields.includes(f.fieldKey))
                      .map((f) => {
                        const checked = subRequiredFields.includes(f.fieldKey);
                        return (
                          <label
                            key={f.id}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-slate-900/10 bg-slate-50 px-2 py-1 text-[11px] text-slate-700 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#D2CCC6]"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setSubRequiredFields((prev) =>
                                  e.target.checked
                                    ? Array.from(new Set([...prev, f.fieldKey]))
                                    : prev.filter((k) => k !== f.fieldKey),
                                )
                              }
                            />
                            <span className="font-mono">{f.fieldKey}</span>
                          </label>
                        );
                      })}
                  </div>
                </div>
              )}
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 sm:col-span-2 dark:text-[#D2CCC6]">
                <input
                  type="checkbox"
                  checked={subRequireAuth}
                  onChange={(e) => setSubRequireAuth(e.target.checked)}
                />
                <span>Require Microsoft sign-in to submit requests</span>
              </label>
              {editingSubId && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 sm:col-span-2 dark:text-[#D2CCC6]">
                  <input
                    type="checkbox"
                    checked={subActive}
                    onChange={(e) => setSubActive(e.target.checked)}
                  />
                  <span>Visible to customers (active)</span>
                </label>
              )}
              <button
                type="submit"
                disabled={savingSubcategory}
                className="rounded-lg bg-[#C65A24] px-3 py-2 text-xs font-semibold text-white hover:bg-[#8F3518] disabled:opacity-60 sm:col-span-2"
              >
                {savingSubcategory
                  ? 'Saving…'
                  : editingSubId
                    ? 'Save Subcategory Changes'
                    : 'Add Subcategory'}
              </button>
            </form>
            {data.subcategories.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500 dark:text-[#A5A09B]">
                No subcategories configured yet.
              </p>
            ) : (
              <div className="max-h-72 divide-y divide-slate-900/8 overflow-y-auto text-xs dark:divide-[#302A27]">
                {data.subcategories.map((s) => {
                  const parentName =
                    data.categories.find((c) => c.id === s.categoryId)?.name ?? 'Unknown Category';
                  return (
                    <div key={s.id} className="flex items-start justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                          {s.name}{' '}
                          <span className="font-normal text-slate-500 dark:text-[#A5A09B]">
                            ({parentName})
                          </span>
                          {s.requireAuth && (
                            <span className="ml-2 text-[11px] font-semibold text-[#C65A24] dark:text-[#F09A5A]">
                              Sign-in required
                            </span>
                          )}
                          {s.isActive === false && (
                            <span className="ml-2 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                              Archived
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                          Priority: {s.defaultPriority}
                          {s.requiredFields.length > 0
                            ? ` · Required: ${s.requiredFields.join(', ')}`
                            : ''}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={`Edit subcategory ${s.name}`}
                          onClick={() => {
                            setEditingSubId(s.id);
                            setSubCatId(s.categoryId);
                            setSubName(s.name);
                            setSubSlug(s.slug);
                            setSubDesc(s.description);
                            setSubPriority(s.defaultPriority);
                            setSubTeamId(s.defaultTeamId ?? '');
                            setSubRequiredFields(s.requiredFields ?? []);
                            setSubSortOrder(String(s.sortOrder ?? 10));
                            setSubRequireAuth(Boolean(s.requireAuth));
                            setSubActive(s.isActive !== false);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-slate-900/12 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#302A27] dark:text-[#D2CCC6] dark:hover:bg-[#202024]"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete subcategory ${s.name}`}
                          onClick={() =>
                            openDeleteConfirm({type: 'subcategory', id: s.id, name: s.name})
                          }
                          className="rounded border border-red-500/30 p-1 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* D. Dynamic Form Fields */}
          <div className="space-y-4 rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#19191D]">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                Dynamic Form Fields ({data.customFields.length})
              </h2>
              {editingFldId && (
                <button
                  type="button"
                  onClick={resetFieldForm}
                  className="rounded-md border border-slate-900/12 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#302A27] dark:text-[#D2CCC6] dark:hover:bg-[#202024]"
                >
                  Cancel Edit
                </button>
              )}
            </div>
            <form onSubmit={(e) => void handleSaveCustomField(e)} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                required
                value={fldKey}
                onChange={(e) => setFldKey(e.target.value)}
                placeholder="field_key (e.g. launcher_version)"
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
              <input
                required
                value={fldLabel}
                onChange={(e) => setFldLabel(e.target.value)}
                placeholder="Display label"
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
              <MapleSelect
                id="admin-fld-type"
                value={fldType}
                onChange={(v) => setFldType(v as typeof fldType)}
                options={[
                  {value: 'text', label: 'Text'},
                  {value: 'textarea', label: 'Textarea'},
                  {value: 'version', label: 'Version String'},
                  {value: 'url', label: 'URL'},
                  {value: 'select', label: 'Select Dropdown'},
                  {value: 'checkbox', label: 'Checkbox'},
                ]}
              />
              <MapleSelect
                id="admin-fld-cat"
                value={fldCatId}
                onChange={(val) => {
                  setFldCatId(val);
                  if (val && fldSubCatId) {
                    const sub = data.subcategories.find((s) => s.id === fldSubCatId);
                    if (sub && sub.categoryId !== val) {
                      setFldSubCatId('');
                    }
                  }
                }}
                options={[
                  {value: '', label: 'All categories'},
                  ...data.categories.map((c) => ({value: c.id, label: c.name})),
                ]}
              />
              <MapleSelect
                id="admin-fld-subcat"
                value={fldSubCatId}
                onChange={setFldSubCatId}
                options={[
                  {value: '', label: 'All subcategories'},
                  ...data.subcategories
                    .filter((s) => !fldCatId || s.categoryId === fldCatId)
                    .map((s) => ({value: s.id, label: s.name})),
                ]}
              />
              <input
                type="number"
                value={fldSortOrder}
                onChange={(e) => setFldSortOrder(e.target.value)}
                placeholder="Sort order (10)"
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
              <input
                value={fldPlaceholder}
                onChange={(e) => setFldPlaceholder(e.target.value)}
                placeholder="Placeholder text (optional)"
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
              <input
                value={fldHelpText}
                onChange={(e) => setFldHelpText(e.target.value)}
                placeholder="Help text shown below input (optional)"
                className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
              {fldType === 'select' && (
                <textarea
                  rows={3}
                  value={fldOptionsText}
                  onChange={(e) => setFldOptionsText(e.target.value)}
                  placeholder={'Dropdown options (one per line, value | Label):\nwindows_11 | Windows 11\nmacos | macOS'}
                  className="rounded-lg border border-slate-900/12 bg-slate-50 p-2.5 font-mono text-xs sm:col-span-2 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
              )}
              {(fldType === 'text' || fldType === 'textarea' || fldType === 'version' || fldType === 'url') && (
                <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                  <input
                    type="number"
                    min={0}
                    value={fldMinLength}
                    onChange={(e) => setFldMinLength(e.target.value)}
                    placeholder="Min chars"
                    className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                  />
                  <input
                    type="number"
                    min={1}
                    value={fldMaxLength}
                    onChange={(e) => setFldMaxLength(e.target.value)}
                    placeholder="Max chars"
                    className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                  />
                  <input
                    value={fldPattern}
                    onChange={(e) => setFldPattern(e.target.value)}
                    placeholder="Regex pattern"
                    className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                  />
                </div>
              )}
              <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-[#D2CCC6]">
                  <input
                    type="checkbox"
                    checked={fldRequired}
                    onChange={(e) => setFldRequired(e.target.checked)}
                  />
                  <span>Required field when displayed</span>
                </label>
                {editingFldId && (
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-[#D2CCC6]">
                    <input
                      type="checkbox"
                      checked={fldActive}
                      onChange={(e) => setFldActive(e.target.checked)}
                    />
                    <span>Active on customer form</span>
                  </label>
                )}
              </div>
              <button
                type="submit"
                disabled={savingField}
                className="rounded-lg bg-[#C65A24] px-3 py-2 text-xs font-semibold text-white hover:bg-[#8F3518] disabled:opacity-60 sm:col-span-2"
              >
                {savingField ? 'Saving…' : editingFldId ? 'Save Field Changes' : 'Add Custom Field'}
              </button>
            </form>
            {data.customFields.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500 dark:text-[#A5A09B]">
                No dynamic custom fields configured yet.
              </p>
            ) : (
              <div className="max-h-72 divide-y divide-slate-900/8 overflow-y-auto text-xs dark:divide-[#302A27]">
                {data.customFields.map((f) => {
                  const catLabel = f.categoryId
                    ? data.categories.find((c) => c.id === f.categoryId)?.name ?? f.categoryId
                    : 'All categories';
                  const subLabel = f.subcategoryId
                    ? data.subcategories.find((s) => s.id === f.subcategoryId)?.name
                    : null;
                  const valRules = [
                    f.validation?.minLength ? `min ${f.validation.minLength}` : null,
                    f.validation?.maxLength ? `max ${f.validation.maxLength}` : null,
                    f.validation?.pattern ? 'regex' : null,
                  ].filter(Boolean);
                  return (
                    <div key={f.id} className="flex items-start justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                          {f.label}{' '}
                          {f.isActive === false && (
                            <span className="ml-1.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                              Archived
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                          {f.fieldKey} · {f.fieldType}
                          {f.required ? ' · required' : ''}
                          {valRules.length > 0 ? ` · ${valRules.join(', ')}` : ''} · {catLabel}
                          {subLabel ? ` / ${subLabel}` : ''}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={`Edit custom field ${f.label}`}
                          onClick={() => {
                            setEditingFldId(f.id);
                            setFldKey(f.fieldKey);
                            setFldLabel(f.label);
                            setFldType(f.fieldType);
                            setFldPlaceholder(f.placeholder ?? '');
                            setFldHelpText(f.helpText ?? '');
                            setFldOptionsText(
                              (f.options ?? [])
                                .map((o) => (o.value === o.label ? o.value : `${o.value} | ${o.label}`))
                                .join('\n'),
                            );
                            setFldCatId(f.categoryId ?? '');
                            setFldSubCatId(f.subcategoryId ?? '');
                            setFldRequired(Boolean(f.required));
                            setFldMinLength(
                              f.validation?.minLength !== undefined ? String(f.validation.minLength) : '',
                            );
                            setFldMaxLength(
                              f.validation?.maxLength !== undefined ? String(f.validation.maxLength) : '',
                            );
                            setFldPattern(f.validation?.pattern ?? '');
                            setFldSortOrder(String(f.sortOrder ?? 10));
                            setFldActive(f.isActive !== false);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-slate-900/12 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#302A27] dark:text-[#D2CCC6] dark:hover:bg-[#202024]"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete custom field ${f.label}`}
                          onClick={() =>
                            openDeleteConfirm({type: 'custom_field', id: f.id, name: f.label})
                          }
                          className="rounded border border-red-500/30 p-1 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* CANNED MESSAGES & TAGS TAB */}
      {tab === 'canned_tags' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 rounded-xl border border-slate-900/10 bg-white p-5 lg:col-span-7 dark:border-[#302A27] dark:bg-[#19191D]">
            <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
              Canned Responses &amp; Macros ({data.cannedMessages.length})
            </h2>
            <form onSubmit={(e) => void handleSaveCanned(e)} className="space-y-2.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  required
                  value={canTitle}
                  onChange={(e) => setCanTitle(e.target.value)}
                  placeholder="Macro title"
                  className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
                <input
                  required
                  value={canShortcut}
                  onChange={(e) => setCanShortcut(e.target.value)}
                  placeholder="/shortcut"
                  className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
                <MapleSelect
                  id="admin-can-vis"
                  value={canVisibility}
                  onChange={(v) => setCanVisibility(v as 'public' | 'internal')}
                  options={[
                    {value: 'public', label: 'Public Reply'},
                    {value: 'internal', label: 'Internal Note'},
                  ]}
                />
              </div>
              <textarea
                required
                rows={3}
                value={canBody}
                onChange={(e) => setCanBody(e.target.value)}
                placeholder="Macro body (supports {{customer_name}}, {{minecraft_username}}, {{ticket_id}})"
                className="w-full rounded-lg border border-slate-900/12 bg-slate-50 p-3 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="rounded-lg bg-[#C65A24] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8F3518]"
                >
                  {canId ? 'Update Macro' : 'Create Macro'}
                </button>
                {canId && (
                  <button
                    type="button"
                    onClick={() => {
                      setCanId(undefined);
                      setCanTitle('');
                      setCanBody('');
                    }}
                    className="rounded-lg border border-slate-900/12 px-3 py-2 text-xs font-semibold text-slate-700 dark:border-[#302A27] dark:text-[#D2CCC6]"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>
            </form>

            <div className="divide-y divide-slate-900/8 dark:divide-[#302A27]">
              {data.cannedMessages.map((c) => (
                <div key={c.id} className="flex items-start justify-between gap-3 py-3 text-xs">
                  <div>
                    <p className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                      {c.title}{' '}
                      <span className="font-mono text-[11px] text-[#C65A24] dark:text-[#F09A5A]">
                        {c.shortcut}
                      </span>{' '}
                      <span className="text-slate-500 dark:text-[#A5A09B]">
                        · {c.visibility} · {c.usageCount} uses
                      </span>
                    </p>
                    <p className="mt-1 line-clamp-2 text-slate-600 dark:text-[#A5A09B]">{c.body}</p>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setCanId(c.id);
                        setCanTitle(c.title);
                        setCanShortcut(c.shortcut);
                        setCanVisibility(c.visibility);
                        setCanBody(c.body);
                      }}
                      className="rounded border border-slate-900/12 px-2 py-1 text-[11px] dark:border-[#302A27] dark:text-[#D2CCC6]"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteCanned(c.id)}
                      className="rounded border border-red-500/30 p-1 text-red-600 dark:text-red-400"
                      title="Delete macro"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4 rounded-xl border border-slate-900/10 bg-white p-5 lg:col-span-5 dark:border-[#302A27] dark:bg-[#19191D]">
            <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
              Support Tags ({data.tags.length})
            </h2>
            <form onSubmit={(e) => void handleSaveTag(e)} className="space-y-2">
              <input
                required
                value={tagName}
                onChange={(e) => setTagName(e.target.value)}
                placeholder="Tag slug (e.g. vip, refund, crash-log)"
                className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
              <input
                value={tagDesc}
                onChange={(e) => setTagDesc(e.target.value)}
                placeholder="Description"
                className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
              <button
                type="submit"
                className="w-full rounded-lg bg-[#C65A24] px-3 py-2 text-xs font-semibold text-white hover:bg-[#8F3518]"
              >
                Save Tag
              </button>
            </form>
            <div className="divide-y divide-slate-900/8 text-xs dark:divide-[#302A27]">
              {data.tags.map((tg) => (
                <div key={tg.id} className="flex justify-between py-2">
                  <span className="font-mono font-semibold text-slate-950 dark:text-[#F5F3F1]">
                    #{tg.name}
                  </span>
                  <span className="text-slate-500 dark:text-[#A5A09B]">{tg.description || 'Active'}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* AUTOMATIONS TAB */}
      {tab === 'automations' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <form
              onSubmit={(e) => void handleSaveRule(e)}
              className="space-y-3 rounded-xl border border-slate-900/10 bg-white p-5 lg:col-span-5 dark:border-[#302A27] dark:bg-[#19191D]"
            >
              <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                {ruleId ? 'Edit Automation Rule' : 'Create Automation Rule'}
              </h2>
              <input
                required
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                placeholder="Rule name (e.g. Auto-assign Billing)"
                className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
              <input
                value={ruleDesc}
                onChange={(e) => setRuleDesc(e.target.value)}
                placeholder="Description"
                className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                  Trigger Event
                </label>
                <MapleSelect
                  id="admin-rule-trigger"
                  value={ruleTrigger}
                  onChange={(v) => setRuleTrigger(v as AutomationRuleDto['triggerEvent'])}
                  options={[
                    {value: 'ticket_created', label: 'When Ticket Created'},
                    {value: 'customer_reply', label: 'When Customer Replies'},
                    {value: 'agent_reply', label: 'When Agent Replies'},
                    {value: 'schedule_tick', label: 'Scheduled Engine Tick'},
                  ]}
                  className="mt-1"
                />
              </div>

              <div className="space-y-2 rounded-lg border border-slate-900/8 bg-slate-50 p-3 dark:border-[#302A27] dark:bg-[#141416]">
                <p className="text-[11px] font-bold text-slate-700 dark:text-[#D2CCC6]">Condition</p>
                <div className="grid grid-cols-3 gap-1.5">
                  <MapleSelect
                    id="admin-rule-cf"
                    value={ruleCondField}
                    onChange={setRuleCondField}
                    options={[
                      {value: 'category_slug', label: 'Category'},
                      {value: 'workflow_status', label: 'Status'},
                      {value: 'priority', label: 'Priority'},
                      {value: 'keywords', label: 'Keywords'},
                      {value: 'tags', label: 'Tags'},
                      {value: 'hours_since_update', label: 'Hours Idle'},
                    ]}
                  />
                  <MapleSelect
                    id="admin-rule-co"
                    value={ruleCondOp}
                    onChange={setRuleCondOp}
                    options={[
                      {value: 'equals', label: 'Equals'},
                      {value: 'not_equals', label: 'Not Equals'},
                      {value: 'contains_any', label: 'Contains'},
                      {value: 'gte', label: '>= Hours'},
                    ]}
                  />
                  <input
                    value={ruleCondVal}
                    onChange={(e) => setRuleCondVal(e.target.value)}
                    placeholder="Value"
                    className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
                  />
                </div>
              </div>

              <div className="space-y-2 rounded-lg border border-slate-900/8 bg-slate-50 p-3 dark:border-[#302A27] dark:bg-[#141416]">
                <p className="text-[11px] font-bold text-slate-700 dark:text-[#D2CCC6]">Action</p>
                <div className="grid grid-cols-2 gap-2">
                  <MapleSelect
                    id="admin-rule-act"
                    value={ruleActType}
                    onChange={setRuleActType}
                    options={[
                      {value: 'set_priority', label: 'Set Priority'},
                      {value: 'set_status', label: 'Set Status'},
                      {value: 'add_tag', label: 'Add Tag'},
                      {value: 'assign_team', label: 'Assign Team'},
                      {value: 'assign_agent', label: 'Assign Agent ID'},
                      {value: 'escalate', label: 'Escalate Ticket'},
                      {value: 'add_internal_note', label: 'Add Internal Note'},
                    ]}
                  />
                  <input
                    value={ruleActVal}
                    onChange={(e) => setRuleActVal(e.target.value)}
                    placeholder="Action value (e.g. high)"
                    className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-4 text-xs text-slate-700 dark:text-[#D2CCC6]">
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={ruleRunOnce}
                    onChange={(e) => setRuleRunOnce(e.target.checked)}
                  />
                  <span>Run once per ticket</span>
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={ruleEnabled}
                    onChange={(e) => setRuleEnabled(e.target.checked)}
                  />
                  <span>Rule enabled</span>
                </label>
              </div>

              <button
                type="submit"
                className="w-full rounded-lg bg-[#C65A24] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8F3518]"
              >
                <Plus className="mr-1 inline h-3.5 w-3.5" />
                <span>{ruleId ? 'Update Rule' : 'Save Automation Rule'}</span>
              </button>
            </form>

            <div className="space-y-4 rounded-xl border border-slate-900/10 bg-white p-5 lg:col-span-7 dark:border-[#302A27] dark:bg-[#19191D]">
              <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                Configured Rules ({data.automationRules.length})
              </h2>
              <div className="divide-y divide-slate-900/8 dark:divide-[#302A27]">
                {data.automationRules.map((rule) => (
                  <div key={rule.id} className="flex items-start justify-between gap-3 py-3 text-xs">
                    <div>
                      <p className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                        {rule.name}{' '}
                        <span className="font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                          · {rule.triggerEvent} · {rule.runCount} runs ·{' '}
                          {rule.isEnabled ? 'Active' : 'Paused'}
                        </span>
                      </p>
                      <p className="mt-0.5 text-slate-600 dark:text-[#A5A09B]">{rule.description}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleRule(rule)}
                        className="rounded border border-slate-900/12 px-2 py-1 text-[11px] font-semibold dark:border-[#302A27] dark:text-[#D2CCC6]"
                      >
                        {rule.isEnabled ? 'Pause' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteRule(rule.id)}
                        className="rounded border border-red-500/30 p-1 text-red-600 dark:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#19191D]">
            <h3 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
              Recent Automation Executions
            </h3>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-900/10 text-slate-500 dark:border-[#302A27] dark:text-[#A5A09B]">
                  <tr>
                    <th className="py-2 pr-4">Rule</th>
                    <th className="py-2 pr-4">Ticket</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2">Executed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900/8 dark:divide-[#302A27]">
                  {data.automationRuns.slice(0, 15).map((run) => (
                    <tr key={run.id} className="text-slate-800 dark:text-[#D2CCC6]">
                      <td className="py-2 pr-4 font-medium">{run.ruleName}</td>
                      <td className="py-2 pr-4 font-mono text-[11px]">{run.ticketId}</td>
                      <td className="py-2 pr-4">{run.status}</td>
                      <td className="py-2 font-mono text-[11px] tabular-nums">
                        {formatShortDateTime(run.executedAtIso)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* EMAIL TEMPLATES & LOGS TAB */}
      {tab === 'emails' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-1.5 rounded-xl border border-slate-900/10 bg-white p-4 lg:col-span-4 dark:border-[#302A27] dark:bg-[#19191D]">
              <h2 className="mb-2 font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                Email Templates
              </h2>
              {data.emailTemplates.map((tpl) => (
                <button
                  key={tpl.templateKey}
                  type="button"
                  onClick={() => {
                    setSelectedTplKey(tpl.templateKey);
                    setTplSubject(tpl.subjectTemplate);
                    setTplBody(tpl.bodyTemplate);
                    const split = splitReplyTemplate(tpl.bodyTemplate);
                    setTplReplyAbove(split.above);
                    setTplReplyBelow(split.below);
                    setTplEnabled(tpl.isEnabled);
                  }}
                  className={`w-full rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                    selectedTplKey === tpl.templateKey
                      ? 'bg-[#C65A24] text-white'
                      : 'text-slate-800 hover:bg-slate-100 dark:text-[#D2CCC6] dark:hover:bg-[#202024]'
                  }`}
                >
                  <p className="font-semibold">{tpl.name}</p>
                  <p className="text-[11px] opacity-80">
                    {tpl.templateKey} · {tpl.isEnabled ? 'Enabled' : 'Disabled'}
                  </p>
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => void handleSaveTemplate(e)}
              className="space-y-3 rounded-xl border border-slate-900/10 bg-white p-5 lg:col-span-8 dark:border-[#302A27] dark:bg-[#19191D]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                  Edit Template: <span className="font-mono">{selectedTplKey}</span>
                </h2>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                  <input
                    type="checkbox"
                    checked={tplEnabled}
                    onChange={(e) => setTplEnabled(e.target.checked)}
                  />
                  <span>Template enabled</span>
                </label>
              </div>
              <p className="font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                Variables: {'{{ticket_id}}'}, {'{{customer_name}}'}, {'{{ticket_subject}}'},{' '}
                {'{{ticket_status}}'}, {'{{agent_name}}'}, {'{{agent_first_name}}'},{' '}
                {'{{support_team}}'}, {'{{reply_time}}'},{' '}
                <strong className="text-[#C65A24]">{'{{last_comment}}'}</strong> (Last Comment),{' '}
                {'{{button}}'} / {'{{action_button}}'}, {'{{ticket_url}}'}, {'{{csat_survey_url}}'}
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                  Subject Template
                </label>
                <input
                  required
                  value={tplSubject}
                  onChange={(e) => setTplSubject(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
              </div>
              {selectedTplKey === 'agent_public_reply' ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                      Content Above Last Comment Box (Greeting &amp; Update Intro)
                    </label>
                    <textarea
                      rows={4}
                      value={tplReplyAbove}
                      onChange={(e) => {
                        const nextAbove = e.target.value;
                        setTplReplyAbove(nextAbove);
                        setTplBody(composeReplyTemplate(nextAbove, tplReplyBelow));
                      }}
                      placeholder="Hello {{customer_name}},&#10;&#10;Your support request ({{ticket_id}}) has received a new reply from {{agent_name}} on Maple Support."
                      className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 p-3 font-mono text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                    />
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-100 px-4 py-3 dark:border-[#302A27] dark:bg-[#141416]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-[#A5A09B]">
                        <Lock className="h-3.5 w-3.5 text-[#C65A24]" />
                        Last Comment Box · <span className="font-mono text-[#C65A24]">{'{{last_comment}}'}</span>
                      </span>
                      <span className="text-[11px] font-medium text-slate-500 dark:text-[#8E8983]">
                        Compact width · Optional {'{{button}}'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600 dark:text-[#A5A09B]">
                      Renders the reply or comment inside a light gray box with the agent&apos;s icon, name, support team, UTC time, and reply type placed above the message. Supports bold, italic, underline, lists, and code blocks.
                    </p>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                      Content Below Reply Box (Closing &amp; Next Steps)
                    </label>
                    <textarea
                      rows={3}
                      value={tplReplyBelow}
                      onChange={(e) => {
                        const nextBelow = e.target.value;
                        setTplReplyBelow(nextBelow);
                        setTplBody(composeReplyTemplate(tplReplyAbove, nextBelow));
                      }}
                      placeholder="Reply directly to this email if you need anything else."
                      className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 p-3 font-mono text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                    Body Template
                  </label>
                  <textarea
                    required
                    rows={8}
                    value={tplBody}
                    onChange={(e) => setTplBody(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 p-3 font-mono text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                  />
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="submit"
                  className="rounded-lg bg-[#C65A24] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8F3518]"
                >
                  Save Email Template
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="email"
                    value={testEmailTo}
                    onChange={(e) => setTestEmailTo(e.target.value)}
                    placeholder={account.email ?? 'recipient@example.com'}
                    className="w-56 rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                  />
                  <button
                    type="button"
                    disabled={sendingTestEmail}
                    onClick={() => void handleSendTestEmail()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/15 bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-200 disabled:opacity-60 dark:border-[#302A27] dark:bg-[#202024] dark:text-[#F5F3F1] dark:hover:bg-[#28282D]"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{sendingTestEmail ? 'Sending Test…' : 'Send Test & Preview'}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>

          {emailPreview && (
            <div className="space-y-3 rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#19191D]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                    Rendered Email Preview: {emailPreview.subject}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                    Template: <span className="font-mono">{emailPreview.templateKey}</span> · Recipient:{' '}
                    {emailPreview.toEmail} · Status: {emailPreview.status}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEmailPreview(null)}
                  className="rounded-md border border-slate-900/12 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:border-[#302A27] dark:text-[#D2CCC6]"
                >
                  Close Preview
                </button>
              </div>
              <iframe
                title="Rendered Maple Support Email Preview"
                srcDoc={emailPreview.html}
                sandbox=""
                className="h-[560px] w-full rounded-lg border border-slate-900/12 bg-white dark:border-[#302A27]"
              />
            </div>
          )}

          <div className="rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#19191D]">
            <h3 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
              Email Delivery Logs
            </h3>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-900/10 text-slate-500 dark:border-[#302A27] dark:text-[#A5A09B]">
                  <tr>
                    <th className="py-2 pr-4">Template</th>
                    <th className="py-2 pr-4">Recipient</th>
                    <th className="py-2 pr-4">Subject</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2">Sent At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900/8 dark:divide-[#302A27]">
                  {data.emailLogs.slice(0, 20).map((log) => (
                    <tr key={log.id} className="text-slate-800 dark:text-[#D2CCC6]">
                      <td className="py-2 pr-4 font-mono text-[11px]">{log.templateKey}</td>
                      <td className="py-2 pr-4">{log.recipientEmail}</td>
                      <td className="py-2 pr-4">{log.subject}</td>
                      <td className="py-2 pr-4 font-semibold">{log.status}</td>
                      <td className="py-2 font-mono text-[11px] tabular-nums">
                        {formatShortDateTime(log.createdAtIso)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* KNOWLEDGE BASE TAB */}
      {tab === 'kb' && (
        <div className="space-y-6">
          {/* Knowledge Base Categories Management */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <form
              onSubmit={(e) => void handleSaveKbCategory(e)}
              className="space-y-3 rounded-xl border border-slate-900/10 bg-white p-5 lg:col-span-6 dark:border-[#302A27] dark:bg-[#19191D]"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                  {kbCatId ? 'Edit Knowledge Base Category' : 'Add Knowledge Base Category'}
                </h2>
                {kbCatId && (
                  <button
                    type="button"
                    onClick={resetKbCategoryForm}
                    className="rounded-md border border-slate-900/12 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#302A27] dark:text-[#D2CCC6] dark:hover:bg-[#202024]"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>
              <input
                required
                value={kbCatName}
                onChange={(e) => setKbCatName(e.target.value)}
                placeholder="Category name (e.g., Shaders & Cosmetics)"
                className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={kbCatSlug}
                  onChange={(e) => setKbCatSlug(e.target.value)}
                  placeholder="Slug (auto if blank)"
                  className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
                <input
                  type="number"
                  min={0}
                  max={999}
                  value={kbCatSortOrder}
                  onChange={(e) => setKbCatSortOrder(e.target.value)}
                  placeholder="Sort order"
                  className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
              </div>
              <input
                value={kbCatDesc}
                onChange={(e) => setKbCatDesc(e.target.value)}
                placeholder="Short category description shown to staff and help center filters"
                className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
              <KbVisualPicker
                key={kbCatId ?? 'new-kb-cat'}
                idPrefix="admin-kb-cat"
                label="Category Icon or Image"
                iconName={kbCatIconName}
                imageUrl={kbCatImageUrl}
                onIconNameChange={setKbCatIconName}
                onImageUrlChange={setKbCatImageUrl}
              />
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-[#D2CCC6]">
                <input
                  type="checkbox"
                  checked={kbCatActive}
                  onChange={(e) => setKbCatActive(e.target.checked)}
                />
                <span>Visible on Help Center (active)</span>
              </label>
              <div>
                <button
                  type="submit"
                  disabled={savingKbCategory}
                  className="rounded-lg bg-[#C65A24] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8F3518] disabled:opacity-60"
                >
                  {savingKbCategory
                    ? 'Saving…'
                    : kbCatId
                      ? 'Save Category Changes'
                      : 'Add KB Category'}
                </button>
              </div>
            </form>

            <div className="space-y-3 rounded-xl border border-slate-900/10 bg-white p-5 lg:col-span-6 dark:border-[#302A27] dark:bg-[#19191D]">
              <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                Knowledge Base Categories ({data.kbCategories.length})
              </h2>
              {data.kbCategories.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-500 dark:text-[#A5A09B]">
                  No Knowledge Base categories configured yet. Add one on the left before publishing articles.
                </p>
              ) : (
                <div className="max-h-72 divide-y divide-slate-900/8 overflow-y-auto text-xs dark:divide-[#302A27]">
                  {data.kbCategories.map((kc) => {
                    const articleCount = data.kbArticles.filter((a) => a.categoryId === kc.id).length;
                    const CatIcon = getKbIconComponent(kc.iconName) ?? BookOpen;
                    const palette = getKbIconTileClasses(kc.iconName);
                    return (
                      <div key={kc.id} className="flex items-start justify-between gap-3 py-2.5">
                        <div className="flex min-w-0 items-start gap-2.5">
                          {kc.imageUrl ? (
                            <img
                              src={kc.imageUrl}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="h-8 w-8 shrink-0 rounded-lg border border-slate-900/10 bg-slate-50 object-contain dark:border-[#302A27] dark:bg-[#141416]"
                            />
                          ) : (
                            <span
                              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${palette.tileClass}`}
                            >
                              <CatIcon className={`h-4 w-4 ${palette.iconClass}`} aria-hidden="true" />
                            </span>
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                              {kc.name}
                              {kc.isActive === false && (
                                <span className="ml-2 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                                  Hidden
                                </span>
                              )}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                              <span className="font-mono">{kc.slug}</span> · {articleCount} article
                              {articleCount === 1 ? '' : 's'}
                              {kc.description ? ` · ${kc.description}` : ''}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            aria-label={`Edit KB category ${kc.name}`}
                            onClick={() => {
                              setKbCatId(kc.id);
                              setKbCatName(kc.name);
                              setKbCatSlug(kc.slug);
                              setKbCatDesc(kc.description);
                              setKbCatIconName(kc.iconName || 'BookOpen');
                              setKbCatImageUrl(kc.imageUrl || '');
                              setKbCatSortOrder(String(kc.sortOrder ?? 10));
                              setKbCatActive(kc.isActive !== false);
                            }}
                            className="inline-flex items-center gap-1 rounded border border-slate-900/12 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#302A27] dark:text-[#D2CCC6] dark:hover:bg-[#202024]"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete KB category ${kc.name}`}
                            onClick={() =>
                              openDeleteConfirm({type: 'kb_category', id: kc.id, name: kc.name})
                            }
                            className="rounded border border-red-500/30 p-1 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Knowledge Base Articles */}
          <div className="grid grid-cols-1 gap-6">
            <form
              onSubmit={(e) => void handleSaveKbArticle(e)}
              className="space-y-3 rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#19191D]"
            >
              <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                {kbId ? 'Edit Knowledge Base Article' : 'Publish Knowledge Base Article'}
              </h2>
              <input
                required
                value={kbTitle}
                onChange={(e) => setKbTitle(e.target.value)}
                placeholder="Article title"
                className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={kbSlug}
                  onChange={(e) => setKbSlug(e.target.value)}
                  placeholder="Slug (auto if blank)"
                  className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
                <input
                  value={kbSection}
                  onChange={(e) => setKbSection(e.target.value)}
                  placeholder="Section name"
                  className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <MapleSelect
                  id="admin-kb-cat"
                  value={kbCategoryId}
                  onChange={setKbCategoryId}
                  options={data.kbCategories.map((c) => ({
                    value: c.id,
                    label: c.isActive === false ? `${c.name} (Hidden)` : c.name,
                  }))}
                />
                <MapleSelect
                  id="admin-kb-status"
                  value={kbStatus}
                  onChange={(v) => setKbStatus(v as 'draft' | 'published')}
                  options={[
                    {value: 'published', label: 'Published'},
                    {value: 'draft', label: 'Draft (Hidden)'},
                  ]}
                />
              </div>
              <input
                value={kbExcerpt}
                onChange={(e) => setKbExcerpt(e.target.value)}
                placeholder="Short summary excerpt"
                className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
              <KbVisualPicker
                key={kbId ?? 'new-kb-art'}
                idPrefix="admin-kb-art"
                label="Article Icon or Image"
                iconName={kbIconName}
                imageUrl={kbImageUrl}
                onIconNameChange={setKbIconName}
                onImageUrlChange={setKbImageUrl}
                allowEmptyIcon
                articleId={kbId}
              />
              <RichArticleEditor
                value={kbContent}
                onChange={setKbContent}
                onImageUploaded={(attId) =>
                  setKbAttachmentIds((prev) => (prev.includes(attId) ? prev : [...prev, attId]))
                }
                required
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <input
                  value={kbTags}
                  onChange={(e) => setKbTags(e.target.value)}
                  placeholder="Comma tags (install, crash)"
                  className="flex-1 rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-[#D2CCC6]">
                  <input
                    type="checkbox"
                    checked={kbPopular}
                    onChange={(e) => setKbPopular(e.target.checked)}
                  />
                  <span>Featured Popular</span>
                </label>
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="rounded-lg bg-[#C65A24] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8F3518]"
                >
                  {kbId ? 'Update Article' : 'Save Article'}
                </button>
                {kbId && (
                  <button
                    type="button"
                    onClick={() => {
                      setKbId(undefined);
                      setKbTitle('');
                      setKbSlug('');
                      setKbExcerpt('');
                      setKbContent('');
                      setKbIconName('');
                      setKbImageUrl('');
                      setKbAttachmentIds([]);
                    }}
                    className="rounded-lg border border-slate-900/12 px-3 py-2 text-xs font-semibold dark:border-[#302A27] dark:text-[#D2CCC6]"
                  >
                    New Article
                  </button>
                )}
              </div>
            </form>

            <div className="space-y-3 rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#19191D]">
              <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                Articles ({data.kbArticles.length})
              </h2>
              <div className="divide-y divide-slate-900/8 dark:divide-[#302A27]">
                {data.kbArticles.map((art) => {
                  const catName =
                    data.kbCategories.find((c) => c.id === art.categoryId)?.name ?? 'Uncategorized';
                  const ArtIcon = getKbIconComponent(art.iconName) ?? BookOpen;
                  const palette = getKbIconTileClasses(art.iconName);
                  return (
                    <div key={art.id} className="flex items-start justify-between gap-3 py-3 text-xs">
                      <div className="flex min-w-0 items-start gap-2.5">
                        {art.imageUrl ? (
                          <img
                            src={art.imageUrl}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="h-8 w-8 shrink-0 rounded-lg border border-slate-900/10 bg-slate-50 object-cover dark:border-[#302A27] dark:bg-[#141416]"
                          />
                        ) : (
                          <span
                            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${palette.tileClass}`}
                          >
                            <ArtIcon className={`h-4 w-4 ${palette.iconClass}`} aria-hidden="true" />
                          </span>
                        )}
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                            {art.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                            {art.status.toUpperCase()} · {catName} · {art.sectionName} · {art.viewsCount}{' '}
                            views · {art.helpfulYes} Yes / {art.helpfulNo} No
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setKbId(art.id);
                            setKbTitle(art.title);
                            setKbSlug(art.slug);
                            setKbExcerpt(art.excerpt);
                            setKbContent(art.content);
                            setKbCategoryId(art.categoryId);
                            setKbSection(art.sectionName);
                            setKbIconName(art.iconName || '');
                            setKbImageUrl(art.imageUrl || '');
                            setKbTags(art.tags.join(', '));
                            setKbStatus(art.status);
                            setKbPopular(art.isPopular);
                            setKbAttachmentIds(extractInlineAttachmentIds(art.content));
                          }}
                          className="rounded border border-slate-900/12 px-2 py-1 text-[11px] dark:border-[#302A27] dark:text-[#D2CCC6]"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteKbArticle(art.id)}
                          className="rounded border border-red-500/30 p-1 text-red-600 dark:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SETTINGS TAB */}
      {tab === 'settings' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#19191D]">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
              <Settings className="h-4 w-4 text-[#C65A24] dark:text-[#F09A5A]" />
              <span>Attachment Security Limits</span>
            </h2>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 dark:text-[#D2CCC6]">Max Files / Message</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={attMaxFiles}
                  onChange={(e) => setAttMaxFiles(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 dark:text-[#D2CCC6]">Max Size (MB)</label>
                <input
                  type="number"
                  step={0.5}
                  min={0.5}
                  max={5}
                  value={attMaxSizeMb}
                  onChange={(e) => setAttMaxSizeMb(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
              </div>
            </div>
            <div className="text-xs">
              <label className="font-semibold text-slate-700 dark:text-[#D2CCC6]">
                Allowed Extensions ({formatBytes(Math.round(attMaxSizeMb * 1024 * 1024))} max)
              </label>
              <input
                value={attExtensions}
                onChange={(e) => setAttExtensions(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
            </div>
            <button
              type="button"
              onClick={() =>
                void handleSaveSettingsGroup(
                  'attachments',
                  {
                    maxFilesPerUpload: attMaxFiles,
                    maxFileSizeBytes: Math.round(attMaxSizeMb * 1024 * 1024),
                    allowedExtensions: attExtensions
                      .split(',')
                      .map((x) => x.trim().toLowerCase().replace(/^\./, ''))
                      .filter(Boolean),
                  },
                  'Attachment Settings',
                )
              }
              className="rounded-lg bg-[#C65A24] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8F3518]"
            >
              Save Attachment Settings
            </button>
          </div>

          <div className="space-y-3 rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#19191D]">
            <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
              Inactivity &amp; Auto-Close Timings (Hours)
            </h2>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
              <input
                type="checkbox"
                checked={inactEnabled}
                onChange={(e) => setInactEnabled(e.target.checked)}
              />
              <span>Enable automated inactivity engine</span>
            </label>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-slate-600 dark:text-[#A5A09B]">Reminder 1 (hrs)</label>
                <input
                  type="number"
                  min={1}
                  value={inactRem1}
                  onChange={(e) => setInactRem1(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-[#A5A09B]">Reminder 2 (+hrs)</label>
                <input
                  type="number"
                  min={1}
                  value={inactRem2}
                  onChange={(e) => setInactRem2(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-[#A5A09B]">Auto-Solve (+hrs)</label>
                <input
                  type="number"
                  min={1}
                  value={inactSolve}
                  onChange={(e) => setInactSolve(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-[#A5A09B]">Auto-Close (+hrs)</label>
                <input
                  type="number"
                  min={1}
                  value={inactClose}
                  onChange={(e) => setInactClose(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                void handleSaveSettingsGroup(
                  'inactivity',
                  {
                    enabled: inactEnabled,
                    reminder1AfterHours: inactRem1,
                    reminder2AfterHours: inactRem2,
                    autoSolveAfterHours: inactSolve,
                    autoCloseAfterHours: inactClose,
                  },
                  'Inactivity Timings',
                )
              }
              className="rounded-lg bg-[#C65A24] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8F3518]"
            >
              Save Inactivity Policy
            </button>
          </div>

          <div className="space-y-3 rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#19191D]">
            <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
              CSAT Survey Schedule
            </h2>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
              <input
                type="checkbox"
                checked={csatEnabled}
                onChange={(e) => setCsatEnabled(e.target.checked)}
              />
              <span>Send automated post-resolution CSAT survey</span>
            </label>
            <div className="text-xs">
              <label className="text-slate-600 dark:text-[#A5A09B]">Send Delay After Solved (hours)</label>
              <input
                type="number"
                min={1}
                value={csatDelay}
                onChange={(e) => setCsatDelay(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
              />
            </div>
            <button
              type="button"
              onClick={() =>
                void handleSaveSettingsGroup(
                  'csat',
                  {enabled: csatEnabled, sendDelayHours: csatDelay},
                  'CSAT Settings',
                )
              }
              className="rounded-lg bg-[#C65A24] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8F3518]"
            >
              Save CSAT Settings
            </button>
          </div>

          <div className="space-y-3 rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#19191D]">
            <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
              Ticket Reopen &amp; Brand Configuration
            </h2>
            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div>
                <label className="text-slate-600 dark:text-[#A5A09B]">Customer Reopen Window (Days)</label>
                <input
                  type="number"
                  min={1}
                  value={reopenDays}
                  onChange={(e) => setReopenDays(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-[#A5A09B]">Brand Name</label>
                <input
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-slate-600 dark:text-[#A5A09B]">Support Reply Inbox</label>
                <input
                  type="email"
                  value={inboxEmail}
                  onChange={(e) => setInboxEmail(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                void handleSaveSettingsGroup(
                  'tickets',
                  {allowReopenDays: reopenDays, supportInboxEmail: inboxEmail, brandName},
                  'Ticket Settings',
                )
              }
              className="rounded-lg bg-[#C65A24] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8F3518]"
            >
              Save Ticket Settings
            </button>
          </div>
        </div>
      )}

      {/* CSAT & AUDIT TAB */}
      {tab === 'csat_audit' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#19191D]">
            <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
              Customer Satisfaction Responses ({data.csatFeedback.length})
            </h2>
            {data.csatFeedback.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500 dark:text-[#A5A09B]">
                No CSAT ratings submitted yet.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-slate-900/8 dark:divide-[#302A27]">
                {data.csatFeedback.map((row) => (
                  <div key={row.id} className="py-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                        {row.ticketCode} · {row.ticketSubject}
                      </span>
                      <span className="font-mono text-[#C65A24] dark:text-[#F09A5A]">
                        Overall {row.rating}/5 · Agent {row.agentRating}/5 · Resolved: {row.issueResolved}
                      </span>
                    </div>
                    {row.feedbackText && (
                      <p className="mt-1 text-slate-600 dark:text-[#D2CCC6]">{row.feedbackText}</p>
                    )}
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                      Customer: {(row.customerHandle ?? 'user').replace(/^@+/, '')} · Agent:{' '}
                      {(row.agentHandle ?? 'unassigned').replace(/^@+/, '')} ·{' '}
                      {formatShortDateTime(row.createdAtIso)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-900/10 bg-white p-5 dark:border-[#302A27] dark:bg-[#19191D]">
            <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
              Full Security &amp; Configuration Audit Log
            </h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-900/10 text-slate-500 dark:border-[#302A27] dark:text-[#A5A09B]">
                  <tr>
                    <th className="py-2 pr-4">Actor</th>
                    <th className="py-2 pr-4">Action</th>
                    <th className="py-2 pr-4">Target</th>
                    <th className="py-2">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900/8 dark:divide-[#302A27]">
                  {data.auditLogs.map((log) => (
                    <tr key={log.id} className="text-slate-800 dark:text-[#D2CCC6]">
                      <td className="py-2 pr-4 font-semibold">{log.actorHandle.replace(/^@+/, '')}</td>
                      <td className="py-2 pr-4">{log.action}</td>
                      <td className="py-2 pr-4 font-mono text-[11px]">
                        {log.targetType} / {log.targetId}
                      </td>
                      <td className="py-2 font-mono text-[11px] tabular-nums">
                        {formatShortDateTime(log.createdAtIso)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      {deleteConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-resource-dialog-title"
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md space-y-4 rounded-xl border border-slate-900/15 bg-white p-5 shadow-xl dark:border-[#302A27] dark:bg-[#19191D]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="delete-resource-dialog-title"
                  className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]"
                >
                  Delete{' '}
                  {deleteConfirm.target.type === 'kb_category'
                    ? 'Knowledge Base category'
                    : deleteConfirm.target.type.replace('_', ' ')}
                  ?
                </h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-[#A5A09B]">
                  You selected{' '}
                  <span className="font-semibold text-slate-900 dark:text-[#F5F3F1]">
                    {deleteConfirm.target.name}
                  </span>
                  .{' '}
                  {deleteConfirm.target.type === 'kb_category'
                    ? 'Categories containing Knowledge Base articles cannot be deleted until those articles are moved or removed.'
                    : 'If existing support tickets reference this item, Maple Support will safely archive it instead of deleting it so ticket history remains intact.'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close confirmation dialog"
                onClick={() => !deletingResource && setDeleteConfirm(null)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:text-[#A5A09B] dark:hover:bg-[#202024]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {deleteConfirm.target.type === 'team' && deleteConfirm.requiresAgentHandling && (
              <div className="space-y-3 rounded-lg border border-amber-500/35 bg-amber-50/70 p-3 text-xs dark:bg-amber-950/25">
                <p className="font-semibold text-amber-900 dark:text-amber-200">
                  {deleteConfirm.assignedAgentsCount} staff agent(s) are currently assigned to this team.
                </p>
                {data.teams.some((t) => t.id !== deleteConfirm.target.id && t.isActive !== false) && (
                  <label className="flex items-start gap-2 text-slate-800 dark:text-[#D2CCC6]">
                    <input
                      type="radio"
                      name="team-agent-handling"
                      checked={!deleteConfirm.unassignAgents}
                      onChange={() =>
                        setDeleteConfirm((prev) => (prev ? {...prev, unassignAgents: false} : null))
                      }
                    />
                    <div className="flex-1 space-y-1.5">
                      <span className="font-semibold">Reassign agents &amp; open tickets to another team</span>
                      {!deleteConfirm.unassignAgents && (
                        <MapleSelect
                          id="confirm-reassign-team"
                          value={deleteConfirm.reassignTeamId}
                          onChange={(val) =>
                            setDeleteConfirm((prev) => (prev ? {...prev, reassignTeamId: val} : null))
                          }
                          options={data.teams
                            .filter((t) => t.id !== deleteConfirm.target.id && t.isActive !== false)
                            .map((t) => ({value: t.id, label: t.name}))}
                        />
                      )}
                    </div>
                  </label>
                )}
                <label className="flex items-center gap-2 text-slate-800 dark:text-[#D2CCC6]">
                  <input
                    type="radio"
                    name="team-agent-handling"
                    checked={deleteConfirm.unassignAgents}
                    onChange={() =>
                      setDeleteConfirm((prev) => (prev ? {...prev, unassignAgents: true} : null))
                    }
                  />
                  <span>Unassign agents from this team</span>
                </label>
              </div>
            )}

            {deleteConfirm.errorMsg && (
              <div className="rounded-lg border border-red-500/35 bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/35 dark:text-red-300">
                {deleteConfirm.errorMsg}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deletingResource}
                onClick={() => setDeleteConfirm(null)}
                className="rounded-lg border border-slate-900/15 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#302A27] dark:text-[#D2CCC6] dark:hover:bg-[#202024]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  deletingResource ||
                  (deleteConfirm.target.type === 'team' &&
                    deleteConfirm.requiresAgentHandling &&
                    !deleteConfirm.unassignAgents &&
                    !deleteConfirm.reassignTeamId)
                }
                onClick={() => void executeConfirmedDelete()}
                className="rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {deletingResource ? 'Processing…' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
