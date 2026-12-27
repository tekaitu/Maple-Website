export type PartnershipOrgSize =
  | 'individual'
  | 'small'
  | 'medium'
  | 'large'
  | 'enterprise';

export type PartnershipLevel =
  | 'community_partner'
  | 'creator_partner'
  | 'business_partner'
  | 'enterprise_partner'
  | 'strategic_partner';

export type PartnershipInvitationStatus =
  | 'pending'
  | 'viewed'
  | 'form_submitted'
  | 'under_review'
  | 'negotiating'
  | 'pending_approval'
  | 'accepted'
  | 'rejected'
  | 'expired'
  | 'revoked';

export type PartnershipFormFieldType =
  | 'text'
  | 'long_text'
  | 'url'
  | 'number_range'
  | 'dropdown'
  | 'multi_select'
  | 'date'
  | 'file_upload'
  | 'confirmation';

export type PartnershipPermission =
  | 'partnerships.view'
  | 'partnerships.invitations.create'
  | 'partnerships.invitations.manage'
  | 'partnerships.proposals.edit'
  | 'partnerships.submissions.review'
  | 'partnerships.approve'
  | 'partnerships.agreements.manage'
  | 'partnerships.active.manage'
  | 'partnerships.documents.confidential'
  | 'partnerships.settings.manage';

export const ALL_PARTNERSHIP_PERMISSIONS: readonly PartnershipPermission[] = [
  'partnerships.view',
  'partnerships.invitations.create',
  'partnerships.invitations.manage',
  'partnerships.proposals.edit',
  'partnerships.submissions.review',
  'partnerships.approve',
  'partnerships.agreements.manage',
  'partnerships.active.manage',
  'partnerships.documents.confidential',
  'partnerships.settings.manage',
] as const;

export const PARTNERSHIP_PERMISSION_LABELS: Record<
  PartnershipPermission,
  {label: string; description: string}
> = {
  'partnerships.view': {
    label: 'View Partnerships',
    description: 'View overview metrics, organizations, invitations, and non-confidential records.',
  },
  'partnerships.invitations.create': {
    label: 'Create Invitations',
    description: 'Draft and generate private partner invitation links.',
  },
  'partnerships.invitations.manage': {
    label: 'Manage Invitations',
    description: 'Extend, revoke, regenerate tokens, and edit organization classifications.',
  },
  'partnerships.proposals.edit': {
    label: 'Edit Proposals & Templates',
    description: 'Build, customize, version, and revise partnership proposals and form templates.',
  },
  'partnerships.submissions.review': {
    label: 'Review Submissions & Negotiations',
    description: 'Review partner applications, answer questions, and respond to change requests.',
  },
  'partnerships.approve': {
    label: 'Approve Partnerships',
    description: 'Grant final Maple approval, reject proposals, or activate partnerships.',
  },
  'partnerships.agreements.manage': {
    label: 'Manage Agreements',
    description: 'Finalize agreement versions, record formal acceptances, and configure signing.',
  },
  'partnerships.active.manage': {
    label: 'Manage Active Partners',
    description: 'Manage active workspaces, deliverables, updates, and partner support requests.',
  },
  'partnerships.documents.confidential': {
    label: 'Access Confidential Documents',
    description: 'Upload, view, and download confidential partner agreements and internal files.',
  },
  'partnerships.settings.manage': {
    label: 'Manage Hub Settings & Access',
    description: 'Configure org categories, default Maple-first policies, and staff permissions.',
  },
};

export const PARTNERSHIP_ORG_SIZES: readonly {
  id: PartnershipOrgSize;
  label: string;
  description: string;
}[] = [
  {id: 'individual', label: 'Individual', description: 'Solo creator, developer, or independent operator.'},
  {id: 'small', label: 'Small', description: 'Emerging team, server, community, or early-stage venture.'},
  {id: 'medium', label: 'Medium', description: 'Established operation with steady reach or dedicated staff.'},
  {id: 'large', label: 'Large', description: 'High-reach organization, network, or multi-team company.'},
  {id: 'enterprise', label: 'Enterprise', description: 'Major commercial entity or institutional technology organization.'},
] as const;

export const PARTNERSHIP_LEVELS: readonly {
  id: PartnershipLevel;
  label: string;
  description: string;
  inviteOnly: boolean;
}[] = [
  {
    id: 'community_partner',
    label: 'Community Partner',
    description: 'Collaborative community or server alignment tailored to mutual visibility.',
    inviteOnly: false,
  },
  {
    id: 'creator_partner',
    label: 'Creator Partner',
    description: 'Structured content and showcase deliverables with verified creators.',
    inviteOnly: false,
  },
  {
    id: 'business_partner',
    label: 'Business Partner',
    description: 'Commercially structured collaboration with explicit exchange of value.',
    inviteOnly: false,
  },
  {
    id: 'enterprise_partner',
    label: 'Enterprise Partner',
    description: 'Custom multi-team integration, commercial governance, and formal agreements.',
    inviteOnly: false,
  },
  {
    id: 'strategic_partner',
    label: 'Strategic Partner',
    description: 'Invitation-only, executive-approved collaboration with custom terms.',
    inviteOnly: true,
  },
] as const;

export const INVITATION_STATUS_LABELS: Record<PartnershipInvitationStatus, string> = {
  pending: 'Pending',
  viewed: 'Viewed',
  form_submitted: 'Form Submitted',
  under_review: 'Under Review',
  negotiating: 'Negotiating',
  pending_approval: 'Pending Approval',
  accepted: 'Accepted',
  rejected: 'Rejected',
  expired: 'Expired',
  revoked: 'Revoked',
};

export type ActivePartnershipStatus = 'active' | 'paused' | 'suspended' | 'ended';
export type DeliverableOwnerSide = 'maple' | 'partner' | 'shared';
export type DeliverableStatus = 'pending' | 'in_progress' | 'submitted' | 'completed' | 'blocked';
export type ProposalStatus = 'draft' | 'sent' | 'changes_requested' | 'partner_accepted' | 'maple_approved' | 'rejected';
export type AgreementStatus = 'draft' | 'pending_review' | 'pending_signatures' | 'completed' | 'superseded' | 'terminated';
export type SigningWorkflowMode = 'formal_acceptance' | 'document_execution';
export type DocumentVisibility = 'shared' | 'confidential';

export interface PartnershipOrgTypeSpec {
  id: string;
  slug: string;
  name: string;
  description: string;
  isEnabled: boolean;
  isSystem: boolean;
  sortOrder: number;
  defaultFormTemplateId?: string | null;
  defaultProposalTemplateId?: string | null;
}

export const DEFAULT_ORG_TYPES: readonly Omit<
  PartnershipOrgTypeSpec,
  'defaultFormTemplateId' | 'defaultProposalTemplateId'
>[] = [
  {id: 'org_type_mc_server', slug: 'minecraft_server', name: 'Minecraft Server', description: 'Multiplayer Minecraft server or network.', isEnabled: true, isSystem: true, sortOrder: 10},
  {id: 'org_type_mc_client', slug: 'minecraft_client', name: 'Minecraft Client', description: 'Custom Minecraft launcher, client, or performance suite.', isEnabled: true, isSystem: true, sortOrder: 20},
  {id: 'org_type_community', slug: 'gaming_community', name: 'Gaming Community', description: 'Discord community, forum, clan, or event collective.', isEnabled: true, isSystem: true, sortOrder: 30},
  {id: 'org_type_creator', slug: 'content_creator', name: 'Content Creator', description: 'Video creator, streamer, or editorial media channel.', isEnabled: true, isSystem: true, sortOrder: 40},
  {id: 'org_type_small_project', slug: 'small_project', name: 'Small Project', description: 'Focused open-source tool, mod, or independent build.', isEnabled: true, isSystem: true, sortOrder: 50},
  {id: 'org_type_medium_project', slug: 'medium_project', name: 'Medium Project', description: 'Growing product or ecosystem project with regular releases.', isEnabled: true, isSystem: true, sortOrder: 60},
  {id: 'org_type_large_project', slug: 'large_project', name: 'Large Project', description: 'High-reach community or multi-maintainer software project.', isEnabled: true, isSystem: true, sortOrder: 70},
  {id: 'org_type_small_business', slug: 'small_business', name: 'Small Business', description: 'Independent studio, hosting provider, or boutique business.', isEnabled: true, isSystem: true, sortOrder: 80},
  {id: 'org_type_medium_business', slug: 'medium_business', name: 'Medium Business', description: 'Operating business with dedicated commercial teams.', isEnabled: true, isSystem: true, sortOrder: 90},
  {id: 'org_type_large_company', slug: 'large_company', name: 'Large Company', description: 'Established multi-region company or gaming publisher.', isEnabled: true, isSystem: true, sortOrder: 100},
  {id: 'org_type_tech_org', slug: 'technology_organization', name: 'Technology Organization', description: 'Infrastructure, tooling, or software engineering organization.', isEnabled: true, isSystem: true, sortOrder: 110},
  {id: 'org_type_other', slug: 'other_custom', name: 'Other / Custom Organization', description: 'Custom partnership category configured by Maple.', isEnabled: true, isSystem: true, sortOrder: 120},
] as const;

export interface FormFieldCondition {
  fieldKey?: string;
  equals?: string;
  orgTypes?: string[];
  orgSizes?: PartnershipOrgSize[];
}

export interface PartnershipFormField {
  id: string;
  key: string;
  label: string;
  type: PartnershipFormFieldType;
  required: boolean;
  placeholder?: string;
  helpText?: string;
  options?: string[];
  condition?: FormFieldCondition;
  sortOrder: number;
}

export interface PartnershipProposalSection {
  id: string;
  key: string;
  title: string;
  category:
    | 'introduction'
    | 'maple_overview'
    | 'partner_profile'
    | 'objectives'
    | 'collaboration'
    | 'maple_offers'
    | 'maple_expects'
    | 'responsibilities'
    | 'deliverables'
    | 'marketing'
    | 'technical'
    | 'resources'
    | 'commercial'
    | 'confidentiality'
    | 'intellectual_property'
    | 'duration_renewal'
    | 'termination'
    | 'custom';
  body: string;
  enabled: boolean;
  sortOrder: number;
  orgTypes?: string[];
  orgSizes?: PartnershipOrgSize[];
}

export interface MapleFirstTermsConfig {
  exclusivityEnabled: boolean;
  brandAuthorizationRequired: boolean;
  mapleRetainsFinalApproval: boolean;
  partnerCannotModifyMapleBrand: boolean;
  customRestrictions: string;
}

export const DEFAULT_MAPLE_FIRST_TERMS: MapleFirstTermsConfig = {
  exclusivityEnabled: false,
  brandAuthorizationRequired: true,
  mapleRetainsFinalApproval: true,
  partnerCannotModifyMapleBrand: true,
  customRestrictions:
    'No partner receives ownership, governance, or modification rights over Maple branding, software, platform infrastructure, or intellectual property.',
};

export interface MapleOverviewPillar {
  title: string;
  body: string;
}

export const MAPLE_ECOSYSTEM_OVERVIEW: {
  tagline: string;
  summary: string;
  pillars: MapleOverviewPillar[];
} = {
  tagline: 'Building Better Experiences, Together.',
  summary:
    'Maple is an engineering-focused Minecraft client and account ecosystem built around performance, modular customization, and direct community trust. We pursue selective collaborations that create clear, measurable value for players and for every organization involved.',
  pillars: [
    {
      title: 'Our Vision',
      body: 'Deliver a fast, disciplined desktop and in-game ecosystem where performance, interface clarity, and account security come before short-term trends.',
    },
    {
      title: 'Our Ecosystem',
      body: 'The Maple Client, standalone launcher, unified account platform, verified cosmetics store, and dedicated support infrastructure operate together as one coherent product suite.',
    },
    {
      title: 'Our Philosophy',
      body: 'We prefer durable, well-defined collaborations over volume. Every partnership is scoped honestly around real deliverables rather than inflated promises.',
    },
    {
      title: 'Our Approach to Partnerships',
      body: 'Terms adapt to each partner’s actual profile—whether an independent project, creator, server network, or technology company. Exclusivity is off by default, and Maple retains final approval.',
    },
  ],
};

export function isSafeHttpUrl(raw: string | null | undefined): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeText(raw: unknown, maxLen = 4000): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\0/g, '').trim().slice(0, maxLen);
}

export function sanitizeSingleLine(raw: unknown, maxLen = 200): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\0\t]+/g, ' ').trim().slice(0, maxLen);
}

export function isFieldVisibleForContext(
  field: PartnershipFormField,
  context: {
    orgTypeSlug: string;
    orgSize: PartnershipOrgSize;
    answers?: Record<string, unknown>;
  },
): boolean {
  const cond = field.condition;
  if (!cond) return true;
  if (cond.orgTypes && cond.orgTypes.length > 0 && !cond.orgTypes.includes(context.orgTypeSlug)) {
    return false;
  }
  if (cond.orgSizes && cond.orgSizes.length > 0 && !cond.orgSizes.includes(context.orgSize)) {
    return false;
  }
  if (cond.fieldKey && cond.equals !== undefined) {
    const val = context.answers?.[cond.fieldKey];
    if (Array.isArray(val)) {
      return val.map(String).includes(cond.equals);
    }
    return String(val ?? '') === cond.equals;
  }
  return true;
}

export function isSectionVisibleForContext(
  section: PartnershipProposalSection,
  context: {orgTypeSlug: string; orgSize: PartnershipOrgSize},
): boolean {
  if (!section.enabled) return false;
  if (section.orgTypes && section.orgTypes.length > 0 && !section.orgTypes.includes(context.orgTypeSlug)) {
    return false;
  }
  if (section.orgSizes && section.orgSizes.length > 0 && !section.orgSizes.includes(context.orgSize)) {
    return false;
  }
  return true;
}

export function validateDynamicFormSubmission(
  fields: PartnershipFormField[],
  answers: Record<string, unknown>,
  context: {orgTypeSlug: string; orgSize: PartnershipOrgSize},
  options: {requireAll?: boolean} = {requireAll: true},
): {ok: true; cleaned: Record<string, unknown>} | {ok: false; errors: Record<string, string>} {
  const cleaned: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  const requireAll = options.requireAll !== false;

  for (const field of fields) {
    const visible = isFieldVisibleForContext(field, {
      orgTypeSlug: context.orgTypeSlug,
      orgSize: context.orgSize,
      answers,
    });
    if (!visible) continue;

    const raw = answers[field.key];
    if (field.type === 'confirmation') {
      const checked = raw === true || raw === 'true' || raw === 1;
      cleaned[field.key] = checked;
      if (requireAll && field.required && !checked) {
        errors[field.key] = `${field.label} must be confirmed.`;
      }
      continue;
    }

    if (field.type === 'multi_select') {
      const arr = Array.isArray(raw)
        ? raw.map((item) => sanitizeSingleLine(item, 120)).filter(Boolean).slice(0, 20)
        : [];
      cleaned[field.key] = arr;
      if (requireAll && field.required && arr.length === 0) {
        errors[field.key] = `Please select at least one option for ${field.label}.`;
      }
      continue;
    }

    if (field.type === 'file_upload') {
      if (raw && typeof raw === 'object') {
        const obj = raw as {documentId?: unknown; fileName?: unknown};
        const documentId = sanitizeSingleLine(obj.documentId, 120);
        const fileName = sanitizeSingleLine(obj.fileName, 160);
        if (documentId) {
          cleaned[field.key] = {documentId, fileName};
        } else if (requireAll && field.required) {
          errors[field.key] = `Please upload a file for ${field.label}.`;
        }
      } else if (requireAll && field.required) {
        errors[field.key] = `Please upload a file for ${field.label}.`;
      }
      continue;
    }

    const strVal =
      field.type === 'long_text' ? sanitizeText(raw, 5000) : sanitizeSingleLine(raw, 400);
    if (!strVal) {
      cleaned[field.key] = '';
      if (requireAll && field.required) {
        errors[field.key] = `${field.label} is required.`;
      }
      continue;
    }

    if (field.type === 'url' && !isSafeHttpUrl(strVal)) {
      errors[field.key] = `${field.label} must be a valid http:// or https:// URL.`;
      continue;
    }

    if (field.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(strVal)) {
      errors[field.key] = `${field.label} must use YYYY-MM-DD format.`;
      continue;
    }

    cleaned[field.key] = strVal;
  }

  if (Object.keys(errors).length > 0) {
    return {ok: false, errors};
  }
  return {ok: true, cleaned};
}

export function interpolateProposalText(
  text: string,
  vars: {
    organizationName: string;
    representativeName?: string | null;
    orgTypeName?: string;
    orgSizeLabel?: string;
    partnershipLevelLabel?: string;
    referenceCode?: string;
  },
): string {
  return text
    .replaceAll('{{organizationName}}', vars.organizationName || 'Partner Organization')
    .replaceAll('{{representativeName}}', vars.representativeName || 'Representative')
    .replaceAll('{{orgType}}', vars.orgTypeName || 'Organization')
    .replaceAll('{{orgSize}}', vars.orgSizeLabel || 'Custom')
    .replaceAll('{{partnershipLevel}}', vars.partnershipLevelLabel || 'Partner')
    .replaceAll('{{referenceCode}}', vars.referenceCode || 'PENDING');
}

export function canActivatePartnership(state: {
  proposalAcceptedByPartner: boolean;
  mapleApproved: boolean;
  agreementCompleted: boolean;
  invitationStatus: PartnershipInvitationStatus;
}): {allowed: boolean; reason?: string} {
  if (state.invitationStatus === 'revoked') {
    return {allowed: false, reason: 'Revoked invitations cannot be activated.'};
  }
  if (state.invitationStatus === 'expired') {
    return {allowed: false, reason: 'Expired invitations cannot be activated.'};
  }
  if (state.invitationStatus === 'rejected') {
    return {allowed: false, reason: 'Rejected proposals cannot be activated.'};
  }
  if (!state.proposalAcceptedByPartner) {
    return {allowed: false, reason: 'The partner has not accepted the proposal for review yet.'};
  }
  if (!state.mapleApproved) {
    return {allowed: false, reason: 'Explicit Maple administrator approval is required before activation.'};
  }
  if (!state.agreementCompleted) {
    return {allowed: false, reason: 'The final agreement acceptance process must be completed by both parties.'};
  }
  return {allowed: true};
}

export function getOrgSizeLabel(size: string): string {
  return PARTNERSHIP_ORG_SIZES.find((s) => s.id === size)?.label ?? 'Custom';
}

export function getPartnershipLevelLabel(level: string): string {
  return PARTNERSHIP_LEVELS.find((l) => l.id === level)?.label ?? 'Partner';
}

export function canUserAccessPermission(
  granted: ReadonlySet<string> | readonly string[],
  required: PartnershipPermission,
): boolean {
  if (Array.isArray(granted)) {
    return granted.includes(required);
  }
  return (granted as ReadonlySet<string>).has(required);
}

export interface SeedFormTemplateSpec {
  id: string;
  name: string;
  description: string;
  orgTypes: string[];
  orgSizes: PartnershipOrgSize[];
  fields: PartnershipFormField[];
}

export interface SeedProposalTemplateSpec {
  id: string;
  name: string;
  description: string;
  orgTypes: string[];
  orgSizes: PartnershipOrgSize[];
  sections: PartnershipProposalSection[];
}

export const SEED_FORM_TEMPLATES: readonly SeedFormTemplateSpec[] = [
  {
    id: 'tpl_form_mc_server',
    name: 'Minecraft Server Intake',
    description: 'Tailored intake for Minecraft servers and multiplayer networks.',
    orgTypes: ['minecraft_server'],
    orgSizes: ['small', 'medium', 'large', 'enterprise'],
    fields: [
      {id: 'f_srv_1', key: 'server_name', label: 'Server Name', type: 'text', required: true, placeholder: 'e.g. ExampleCraft Network', sortOrder: 10},
      {id: 'f_srv_2', key: 'website', label: 'Website', type: 'url', required: false, placeholder: 'https://example.net', sortOrder: 20},
      {id: 'f_srv_3', key: 'server_address', label: 'Server Address', type: 'text', required: false, placeholder: 'play.example.net', sortOrder: 30},
      {id: 'f_srv_4', key: 'supported_versions', label: 'Supported Minecraft Versions', type: 'multi_select', required: true, options: ['1.8.9', '1.12.2', '1.16.5', '1.19.4', '1.20.4', '1.21+'], sortOrder: 40},
      {id: 'f_srv_5', key: 'active_player_range', label: 'Estimated Active Player Range', type: 'number_range', required: true, options: ['Under 50', '50–250', '250–1,000', '1,000–5,000', '5,000+'], sortOrder: 50},
      {id: 'f_srv_6', key: 'community_platforms', label: 'Community Platforms', type: 'multi_select', required: false, options: ['Discord', 'Website / Forums', 'YouTube', 'TikTok', 'X / Twitter'], sortOrder: 60},
      {id: 'f_srv_7', key: 'existing_partnerships', label: 'Existing Partnerships', type: 'long_text', required: false, placeholder: 'List relevant current partnerships or integrations.', sortOrder: 70},
      {id: 'f_srv_8', key: 'server_offer', label: 'What your server can offer Maple', type: 'long_text', required: true, placeholder: 'Visibility, testing feedback, events, or technical integration.', sortOrder: 80},
      {id: 'f_srv_9', key: 'server_expectations', label: 'What you expect from Maple', type: 'long_text', required: true, placeholder: 'Specific collaboration scope, deliverables, or support.', sortOrder: 90},
      {id: 'f_srv_10', key: 'collaboration_ideas', label: 'Proposed Collaboration Ideas', type: 'long_text', required: false, placeholder: 'Describe concrete joint initiatives and timelines.', sortOrder: 100},
      {id: 'f_srv_11', key: 'dedicated_infra_notes', label: 'Dedicated Engineering & Security Contact', type: 'text', required: false, placeholder: 'Name or email for technical coordination', condition: {orgSizes: ['large', 'enterprise']}, sortOrder: 110},
      {id: 'f_srv_12', key: 'accuracy_confirm', label: 'I confirm this information is accurate and submitted on behalf of the server.', type: 'confirmation', required: true, sortOrder: 120},
    ],
  },
  {
    id: 'tpl_form_mc_client',
    name: 'Minecraft Client Technical Intake',
    description: 'Technical and ecosystem intake for Minecraft clients, launchers, and tooling suites.',
    orgTypes: ['minecraft_client'],
    orgSizes: ['small', 'medium', 'large', 'enterprise'],
    fields: [
      {id: 'f_cli_1', key: 'client_name', label: 'Client Name', type: 'text', required: true, sortOrder: 10},
      {id: 'f_cli_2', key: 'website', label: 'Website or Repository', type: 'url', required: true, placeholder: 'https://', sortOrder: 20},
      {id: 'f_cli_3', key: 'supported_versions', label: 'Supported Minecraft Versions', type: 'multi_select', required: true, options: ['1.8.9', '1.12.2', '1.16.5', '1.20.x', '1.21+'], sortOrder: 30},
      {id: 'f_cli_4', key: 'main_features', label: 'Main Features & Differentiators', type: 'long_text', required: true, sortOrder: 40},
      {id: 'f_cli_5', key: 'user_reach', label: 'Verifiable User / Community Reach', type: 'number_range', required: false, options: ['Early Alpha (<1k)', '1k–10k', '10k–50k', '50k–250k', '250k+'], sortOrder: 50},
      {id: 'f_cli_6', key: 'tech_stack', label: 'Technology Stack', type: 'text', required: false, placeholder: 'e.g. Java, Fabric, Rust, Tauri, TypeScript', sortOrder: 60},
      {id: 'f_cli_7', key: 'existing_integrations', label: 'Existing Integrations', type: 'long_text', required: false, sortOrder: 70},
      {id: 'f_cli_8', key: 'technical_collaboration', label: 'Potential Technical Collaboration', type: 'long_text', required: true, sortOrder: 80},
      {id: 'f_cli_9', key: 'marketing_opportunities', label: 'Marketing & Ecosystem Opportunities', type: 'long_text', required: false, sortOrder: 90},
      {id: 'f_cli_10', key: 'maple_contribution', label: 'What you can contribute to Maple', type: 'long_text', required: true, sortOrder: 100},
      {id: 'f_cli_11', key: 'security_compliance_doc', label: 'Security / Architecture Brief (Optional)', type: 'file_upload', required: false, condition: {orgSizes: ['large', 'enterprise']}, sortOrder: 110},
      {id: 'f_cli_12', key: 'confirm_ip', label: 'I confirm submission rights and understand Maple retains full control of its IP and brand.', type: 'confirmation', required: true, sortOrder: 120},
    ],
  },
  {
    id: 'tpl_form_community',
    name: 'Gaming Community Intake',
    description: 'Intake for Discord servers, gaming collectives, tournaments, and forums.',
    orgTypes: ['gaming_community'],
    orgSizes: ['small', 'medium', 'large', 'enterprise'],
    fields: [
      {id: 'f_com_1', key: 'community_name', label: 'Community Name', type: 'text', required: true, sortOrder: 10},
      {id: 'f_com_2', key: 'primary_platform', label: 'Primary Platform', type: 'dropdown', required: true, options: ['Discord', 'Website / Forum', 'Reddit', 'Guilded', 'Other'], sortOrder: 20},
      {id: 'f_com_3', key: 'platform_url', label: 'Community URL', type: 'url', required: true, placeholder: 'https://', sortOrder: 30},
      {id: 'f_com_4', key: 'size_range', label: 'Community Size Range', type: 'number_range', required: true, options: ['Under 500', '500–2,500', '2,500–10,000', '10,000–50,000', '50,000+'], sortOrder: 40},
      {id: 'f_com_5', key: 'activity_level', label: 'Typical Activity Level', type: 'dropdown', required: true, options: ['Emerging / Weekly Events', 'Steady Daily Chat', 'High Daily Activity', 'Tournament / Seasonal Peaks'], sortOrder: 50},
      {id: 'f_com_6', key: 'audience_interests', label: 'Audience & Interests', type: 'long_text', required: true, sortOrder: 60},
      {id: 'f_com_7', key: 'moderation_structure', label: 'Moderation & Organization Structure', type: 'long_text', required: true, sortOrder: 70},
      {id: 'f_com_8', key: 'promotion_opportunities', label: 'Promotion Opportunities', type: 'long_text', required: false, sortOrder: 80},
      {id: 'f_com_9', key: 'proposed_collaboration', label: 'Proposed Collaboration', type: 'long_text', required: true, sortOrder: 90},
      {id: 'f_com_10', key: 'confirm_guidelines', label: 'I confirm this community enforces active moderation and safe conduct standards.', type: 'confirmation', required: true, sortOrder: 100},
    ],
  },
  {
    id: 'tpl_form_creator',
    name: 'Content Creator Intake',
    description: 'Intake for individual and team content creators.',
    orgTypes: ['content_creator'],
    orgSizes: ['individual', 'small', 'medium', 'large'],
    fields: [
      {id: 'f_crt_1', key: 'creator_name', label: 'Creator Name / Channel', type: 'text', required: true, sortOrder: 10},
      {id: 'f_crt_2', key: 'main_platforms', label: 'Main Platforms', type: 'multi_select', required: true, options: ['YouTube', 'Twitch', 'TikTok', 'Instagram', 'X / Twitter', 'Kick'], sortOrder: 20},
      {id: 'f_crt_3', key: 'content_category', label: 'Content Category', type: 'text', required: true, placeholder: 'e.g. PvP, Modded SMP, Client Reviews, Tech', sortOrder: 30},
      {id: 'f_crt_4', key: 'audience_size', label: 'Audience Size Range', type: 'number_range', required: true, options: ['Under 5k', '5k–25k', '25k–100k', '100k–500k', '500k+'], sortOrder: 40},
      {id: 'f_crt_5', key: 'engagement_range', label: 'Typical Engagement Range', type: 'text', required: false, placeholder: 'Average views or live concurrent viewers', sortOrder: 50},
      {id: 'f_crt_6', key: 'content_examples', label: 'Primary Channel / Content Link', type: 'url', required: true, placeholder: 'https://', sortOrder: 60},
      {id: 'f_crt_7', key: 'previous_collaborations', label: 'Previous Collaborations', type: 'long_text', required: false, sortOrder: 70},
      {id: 'f_crt_8', key: 'proposed_deliverables', label: 'Proposed Deliverables', type: 'long_text', required: true, sortOrder: 80},
      {id: 'f_crt_9', key: 'confirm_disclosure', label: 'I agree to follow applicable sponsorship disclosure standards when publishing partner content.', type: 'confirmation', required: true, sortOrder: 90},
    ],
  },
  {
    id: 'tpl_form_project',
    name: 'Project & Open-Source Intake',
    description: 'Tailored intake for small, medium, and large independent or open-source projects.',
    orgTypes: ['small_project', 'medium_project', 'large_project', 'other_custom'],
    orgSizes: ['individual', 'small', 'medium', 'large'],
    fields: [
      {id: 'f_prj_1', key: 'project_name', label: 'Project Name', type: 'text', required: true, sortOrder: 10},
      {id: 'f_prj_2', key: 'project_url', label: 'Project Website or Repository', type: 'url', required: false, placeholder: 'https://', sortOrder: 20},
      {id: 'f_prj_3', key: 'description', label: 'Project Description', type: 'long_text', required: true, sortOrder: 30},
      {id: 'f_prj_4', key: 'dev_stage', label: 'Current Development Stage', type: 'dropdown', required: true, options: ['Concept / Prototype', 'Alpha / Private Testing', 'Public Beta', 'Production / Stable'], sortOrder: 40},
      {id: 'f_prj_5', key: 'team_size', label: 'Team Size Range', type: 'number_range', required: true, options: ['Solo (1)', '2–5', '6–15', '16–50', '50+'], sortOrder: 50},
      {id: 'f_prj_6', key: 'audience_range', label: 'Current User or Audience Range', type: 'text', required: false, sortOrder: 60},
      {id: 'f_prj_7', key: 'tech_ecosystem', label: 'Technology & Ecosystem', type: 'text', required: false, sortOrder: 70},
      {id: 'f_prj_8', key: 'project_goals', label: 'Project Goals (Next 6–12 Months)', type: 'long_text', required: true, sortOrder: 80},
      {id: 'f_prj_9', key: 'collaboration_opportunities', label: 'Collaboration Opportunities with Maple', type: 'long_text', required: true, sortOrder: 90},
      {id: 'f_prj_10', key: 'confirm_authority', label: 'I am authorized to discuss collaboration on behalf of this project.', type: 'confirmation', required: true, sortOrder: 100},
    ],
  },
  {
    id: 'tpl_form_business',
    name: 'Business & Enterprise Intake',
    description: 'Commercial and strategic intake for businesses, large companies, and technology organizations.',
    orgTypes: ['small_business', 'medium_business', 'large_company', 'technology_organization'],
    orgSizes: ['small', 'medium', 'large', 'enterprise'],
    fields: [
      {id: 'f_biz_1', key: 'business_name', label: 'Registered or Operating Business Name', type: 'text', required: true, sortOrder: 10},
      {id: 'f_biz_2', key: 'industry', label: 'Industry / Sector', type: 'text', required: true, sortOrder: 20},
      {id: 'f_biz_3', key: 'website', label: 'Company Website', type: 'url', required: true, placeholder: 'https://', sortOrder: 30},
      {id: 'f_biz_4', key: 'representative_name', label: 'Representative Name', type: 'text', required: true, sortOrder: 40},
      {id: 'f_biz_5', key: 'representative_title', label: 'Position / Title', type: 'text', required: true, sortOrder: 50},
      {id: 'f_biz_6', key: 'business_contact', label: 'Business Email Contact', type: 'text', required: true, sortOrder: 60},
      {id: 'f_biz_7', key: 'relevant_experience', label: 'Relevant Ecosystem or Industry Experience', type: 'long_text', required: false, sortOrder: 70},
      {id: 'f_biz_8', key: 'commercial_contribution', label: 'Potential Commercial or Technical Contribution', type: 'long_text', required: true, sortOrder: 80},
      {id: 'f_biz_9', key: 'partnership_objectives', label: 'Partnership Objectives', type: 'long_text', required: true, sortOrder: 90},
      {id: 'f_biz_10', key: 'mutual_value', label: 'Proposed Mutual Value Exchange', type: 'long_text', required: true, sortOrder: 100},
      {id: 'f_biz_11', key: 'target_start_date', label: 'Target Start Date', type: 'date', required: false, condition: {orgSizes: ['medium', 'large', 'enterprise']}, sortOrder: 110},
      {id: 'f_biz_12', key: 'company_deck', label: 'Supporting Brief or Deck (Optional)', type: 'file_upload', required: false, condition: {orgSizes: ['large', 'enterprise']}, sortOrder: 120},
      {id: 'f_biz_13', key: 'confirm_business_auth', label: 'I confirm I am authorized to submit preliminary partnership terms for this organization.', type: 'confirmation', required: true, sortOrder: 130},
    ],
  },
];

export const SEED_PROPOSAL_TEMPLATES: readonly SeedProposalTemplateSpec[] = [
  {
    id: 'tpl_prop_mc_server',
    name: 'Minecraft Server Collaboration Proposal',
    description: 'Tailored server collaboration terms with explicit deliverables and non-exclusivity.',
    orgTypes: ['minecraft_server'],
    orgSizes: ['small', 'medium', 'large', 'enterprise'],
    sections: [
      {id: 'p_srv_1', key: 'introduction', title: 'Introduction', category: 'introduction', enabled: true, sortOrder: 10, body: 'Prepared exclusively for {{organizationName}} (Ref: {{referenceCode}}). Maple invites {{representativeName}} to review a structured collaboration framework designed around real player value and operational clarity.'},
      {id: 'p_srv_2', key: 'objectives', title: 'Partnership Objectives', category: 'objectives', enabled: true, sortOrder: 20, body: 'Establish a transparent, non-exclusive relationship connecting Maple Client players with {{organizationName}} through clearly defined visibility, technical testing feedback, and coordinated community milestones.'},
      {id: 'p_srv_3', key: 'maple_offers', title: 'What Maple Offers', category: 'maple_offers', enabled: true, sortOrder: 30, body: '• Approved listing review and placement terms as individually scheduled.\n• Direct communication channel with a designated Maple representative.\n• Optional evaluation of verified server-side compatibility and player feedback.'},
      {id: 'p_srv_4', key: 'maple_expects', title: 'What Maple Expects in Return', category: 'maple_expects', enabled: true, sortOrder: 40, body: '• Accurate representation of Maple Client using approved brand assets only.\n• Timely reporting of compatibility or client-side issues affecting shared players.\n• Adherence to Maple safety, moderation, and non-deceptive marketing standards.'},
      {id: 'p_srv_5', key: 'deliverables', title: 'Proposed Deliverables', category: 'deliverables', enabled: true, sortOrder: 50, body: 'Specific launch dates, channel announcements, and milestone checkpoints will be confirmed after review of your submitted server profile. No benefit is implied unless explicitly listed here.'},
      {id: 'p_srv_6', key: 'technical', title: 'Enterprise Technical Coordination', category: 'technical', enabled: true, orgSizes: ['large', 'enterprise'], sortOrder: 60, body: 'For large-scale networks, technical integration scopes, version support matrices, and staging tests are documented in an attached technical addendum prior to activation.'},
      {id: 'p_srv_7', key: 'governance', title: 'Brand Rights, Exclusivity & Approval', category: 'intellectual_property', enabled: true, sortOrder: 70, body: 'Exclusivity is disabled by default. Maple retains full ownership of its brand, software, and platform rights. Brand usage requires explicit written authorization. Acceptance of this proposal initiates Maple review and does not activate a partnership automatically.'},
      {id: 'p_srv_8', key: 'duration', title: 'Duration, Renewal & Termination', category: 'duration_renewal', enabled: true, sortOrder: 80, body: 'Initial term is subject to written agreement following final review. Either party may suspend or terminate collaboration in accordance with the executed agreement terms and notice obligations.'},
    ],
  },
  {
    id: 'tpl_prop_mc_client',
    name: 'Minecraft Client Technical Proposal',
    description: 'Ecosystem and technical collaboration framework for Minecraft clients and launchers.',
    orgTypes: ['minecraft_client'],
    orgSizes: ['small', 'medium', 'large', 'enterprise'],
    sections: [
      {id: 'p_cli_1', key: 'introduction', title: 'Introduction', category: 'introduction', enabled: true, sortOrder: 10, body: 'Prepared exclusively for {{organizationName}} ({{orgSize}} · {{orgType}}). Maple values serious engineering work in the Minecraft ecosystem and proposes exploring scoped technical and product alignment.'},
      {id: 'p_cli_2', key: 'technical', title: 'Technical Collaboration Scope', category: 'technical', enabled: true, sortOrder: 20, body: 'Any interoperability, shared specification, or launcher-level integration must be documented with explicit security review, API boundaries, and non-interference commitments before work begins.'},
      {id: 'p_cli_3', key: 'maple_offers', title: 'What Maple Offers', category: 'maple_offers', enabled: true, sortOrder: 30, body: '• Structured engineering dialogue with authorized Maple representatives.\n• Scoped sandbox review or documentation access strictly as approved.\n• Co-authored ecosystem notices only after mutual written sign-off.'},
      {id: 'p_cli_4', key: 'maple_expects', title: 'What Maple Expects in Return', category: 'maple_expects', enabled: true, sortOrder: 40, body: '• Strict protection of Maple trademarks, source integrity, and user trust.\n• Zero unauthorized bundling, token interception, or modification of Maple software.\n• Transparent disclosure of dependencies and security contact ownership.'},
      {id: 'p_cli_5', key: 'confidentiality', title: 'Confidentiality & Intellectual Property', category: 'confidentiality', enabled: true, sortOrder: 50, body: 'Each party retains sole ownership of its pre-existing and independently developed intellectual property. Non-public architecture notes shared during negotiation remain confidential and may not be redistributed.'},
      {id: 'p_cli_6', key: 'governance', title: 'Approval & Non-Exclusivity', category: 'termination', enabled: true, sortOrder: 60, body: 'Exclusivity is disabled by default. No technical integration or public announcement proceeds until Maple grants explicit final approval and both parties complete the required agreement.'},
    ],
  },
  {
    id: 'tpl_prop_community_creator',
    name: 'Community & Creator Collaboration Proposal',
    description: 'Clear collaboration outline for gaming communities and content creators.',
    orgTypes: ['gaming_community', 'content_creator'],
    orgSizes: ['individual', 'small', 'medium', 'large', 'enterprise'],
    sections: [
      {id: 'p_cc_1', key: 'introduction', title: 'Introduction', category: 'introduction', enabled: true, sortOrder: 10, body: 'Prepared exclusively for {{organizationName}}. This document outlines a focused {{partnershipLevel}} proposal built around authentic community alignment rather than generic sponsorship scripts.'},
      {id: 'p_cc_2', key: 'maple_offers', title: 'What Maple Offers', category: 'maple_offers', enabled: true, sortOrder: 20, body: '• Approved press assets and accurate product briefing notes.\n• Direct scheduling coordination with a Maple representative.\n• Any custom perks or promotional consideration explicitly enumerated in the final schedule.'},
      {id: 'p_cc_3', key: 'maple_expects', title: 'What Maple Expects in Return', category: 'maple_expects', enabled: true, sortOrder: 30, body: '• Honest, accurately disclosed content or community activity aligned with agreed deliverables.\n• Respectful community moderation and adherence to Maple brand guidelines.\n• Timely deliverable updates inside the private Partner Workspace.'},
      {id: 'p_cc_4', key: 'deliverables', title: 'Deliverables & Visibility', category: 'deliverables', enabled: true, sortOrder: 40, body: 'Deliverables, publication windows, and approval checkpoints will be finalized following review of your intake responses and any requested revisions.'},
      {id: 'p_cc_5', key: 'governance', title: 'Brand Usage & Final Authority', category: 'intellectual_property', enabled: true, sortOrder: 50, body: 'Exclusivity is disabled by default. Brand assets may only be used as authorized by Maple. Partner acceptance moves this proposal into review and does not constitute activation.'},
    ],
  },
  {
    id: 'tpl_prop_business_enterprise',
    name: 'Commercial & Enterprise Partnership Proposal',
    description: 'Formal business proposal for commercial companies, technology organizations, and strategic projects.',
    orgTypes: ['small_business', 'medium_business', 'large_company', 'technology_organization', 'small_project', 'medium_project', 'large_project', 'other_custom'],
    orgSizes: ['individual', 'small', 'medium', 'large', 'enterprise'],
    sections: [
      {id: 'p_biz_1', key: 'introduction', title: 'Executive Introduction', category: 'introduction', enabled: true, sortOrder: 10, body: 'Prepared exclusively for {{organizationName}} (Reference {{referenceCode}}). Maple approaches commercial and organizational relationships with disciplined scope, transparent value exchange, and explicit governance.'},
      {id: 'p_biz_2', key: 'objectives', title: 'Strategic Objectives', category: 'objectives', enabled: true, sortOrder: 20, body: 'Define a mutually beneficial collaboration aligned with Maple’s long-term product roadmap and {{organizationName}}’s core capabilities. Organization size alone does not dictate scope or privileges; value is structured individually.'},
      {id: 'p_biz_3', key: 'maple_offers', title: 'Maple Commitments & Offerings', category: 'maple_offers', enabled: true, sortOrder: 30, body: 'All Maple commitments—including technical resources, co-marketing visibility, or ecosystem access—are limited strictly to items expressly itemized in the finalized agreement schedule.'},
      {id: 'p_biz_4', key: 'maple_expects', title: 'Partner Commitments & Expectations', category: 'maple_expects', enabled: true, sortOrder: 40, body: 'Clear accountability for assigned deliverables, representative responsiveness, accurate representation of Maple, and compliance with confidentiality and brand authorization clauses.'},
      {id: 'p_biz_5', key: 'commercial', title: 'Commercial Terms & Resource Commitments', category: 'commercial', enabled: true, orgSizes: ['medium', 'large', 'enterprise'], sortOrder: 50, body: 'Any commercial consideration, fee schedules, revenue expectations, or resource allocations are negotiated individually and attached to the executed agreement.'},
      {id: 'p_biz_6', key: 'confidentiality', title: 'Confidentiality & Data Protection', category: 'confidentiality', enabled: true, sortOrder: 60, body: 'Confidential information exchanged during evaluation or active collaboration is restricted strictly to authorized representatives and protected against unauthorized disclosure.'},
      {id: 'p_biz_7', key: 'intellectual_property', title: 'Intellectual Property & Brand Authorization', category: 'intellectual_property', enabled: true, sortOrder: 70, body: 'Nothing in this proposal transfers ownership or control over Maple branding, software, platform operations, or intellectual property. All brand usage requires explicit prior authorization.'},
      {id: 'p_biz_8', key: 'duration_renewal', title: 'Duration, Renewal & Termination', category: 'duration_renewal', enabled: true, sortOrder: 80, body: 'Initial agreement period, renewal review criteria, suspension triggers, and termination notice obligations will be set in the final agreement executed after Maple approval.'},
    ],
  },
];

export function selectDefaultFormTemplateId(orgTypeSlug: string): string {
  const match = SEED_FORM_TEMPLATES.find((t) => t.orgTypes.includes(orgTypeSlug));
  return match?.id ?? 'tpl_form_business';
}

export function selectDefaultProposalTemplateId(orgTypeSlug: string): string {
  const match = SEED_PROPOSAL_TEMPLATES.find((t) => t.orgTypes.includes(orgTypeSlug));
  return match?.id ?? 'tpl_prop_business_enterprise';
}
