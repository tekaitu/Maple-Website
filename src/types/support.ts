import type {PunishmentAppealSnapshot} from '../../shared/punishmentAppeals';

export type {PunishmentAppealSnapshot};

export type TicketWorkflowStatus =
  | 'new'
  | 'open'
  | 'pending'
  | 'on_hold'
  | 'solved'
  | 'closed';

export type TicketPriority = 'low' | 'normal' | 'high' | 'urgent';

export type AgentTicketView =
  | 'all'
  | 'new'
  | 'unassigned'
  | 'my_tickets'
  | 'open'
  | 'pending'
  | 'on_hold'
  | 'recently_solved'
  | 'high_priority'
  | 'urgent'
  | 'escalated';

export interface SupportTeamDto {
  id: string;
  slug: string;
  name: string;
  description: string;
  defaultCategorySlug?: string | null;
  isActive: boolean;
}

export interface SupportCategoryDto {
  id: string;
  slug: string;
  name: string;
  description: string;
  iconName: string;
  defaultTeamId: string | null;
  sortOrder: number;
  requireAuth?: boolean;
  isActive?: boolean;
}

export interface SupportSubcategoryDto {
  id: string;
  categoryId: string;
  slug: string;
  name: string;
  description: string;
  defaultPriority: TicketPriority;
  defaultTeamId: string | null;
  requiredFields: string[];
  sortOrder: number;
  requireAuth?: boolean;
  isActive?: boolean;
}

export interface CustomFieldValidationRules {
  minLength?: number;
  maxLength?: number;
  pattern?: string;
}

export interface SupportCustomFieldDto {
  id: string;
  fieldKey: string;
  label: string;
  fieldType: 'text' | 'textarea' | 'select' | 'checkbox' | 'url' | 'version';
  placeholder: string;
  helpText: string;
  options: {value: string; label: string}[];
  categoryId: string | null;
  subcategoryId: string | null;
  required: boolean;
  validation?: CustomFieldValidationRules;
  sortOrder: number;
  isActive?: boolean;
}

export interface SupportStatusDto {
  slug: TicketWorkflowStatus;
  label: string;
  description: string;
  colorToken: string;
  sortOrder?: number;
  isActive?: boolean;
}

export interface SupportPriorityDto {
  slug: TicketPriority;
  label: string;
  colorToken: string;
  slaFirstResponseHours: number;
  sortOrder?: number;
  isActive?: boolean;
}

export interface SupportSettingsMap {
  attachments: {
    maxFileSizeBytes: number;
    maxFilesPerMessage: number;
    allowedExtensions: string[];
  };
  inactivity: {
    firstReminderHours: number;
    secondReminderHours: number;
    autoSolveHours: number;
    autoCloseHours: number;
  };
  csat: {
    delayHours: number;
    enabled: boolean;
  };
  tickets: {
    reopenWindowDays: number;
    defaultPriority: TicketPriority;
  };
}

export interface SupportAgentIconDto {
  id: string;
  name: string;
  mimeType: string;
  imageUrl: string;
  isActive: boolean;
  createdAtIso: string;
}

export interface SupportViewerStaffSummary {
  isSupportStaff: boolean;
  isAdminPanelEligible: boolean;
  roleSlug: string | null;
  roleName: string | null;
  teamId: string | null;
  teamName?: string | null;
  availability: 'online' | 'offline' | 'away';
  avatarIconId?: string | null;
  avatarIconUrl?: string | null;
  permissions: string[];
}

export interface PublicSupportConfig {
  categories: SupportCategoryDto[];
  subcategories: SupportSubcategoryDto[];
  customFields: SupportCustomFieldDto[];
  statuses: SupportStatusDto[];
  priorities: SupportPriorityDto[];
  teams: SupportTeamDto[];
  settings: SupportSettingsMap;
  viewerStaff: SupportViewerStaffSummary;
}

export interface SupportAttachmentDto {
  id: string;
  ticketId: string | null;
  messageId: string | null;
  articleId: string | null;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  isImage: boolean;
  downloadUrl: string;
  createdAtIso: string;
}

export interface SupportMessageDto {
  id: string;
  ticketId: string;
  authorUserId: string | null;
  authorName: string;
  authorFirstName?: string;
  authorTeamName?: string | null;
  authorIconUrl?: string | null;
  authorRole: 'customer' | 'agent' | 'system';
  visibility: 'public' | 'internal';
  body: string;
  attachments: SupportAttachmentDto[];
  createdAtIso: string;
}

export interface SupportActivityDto {
  id: string;
  ticketId: string;
  actorUserId: string | null;
  actorName: string;
  actionType: string;
  summary: string;
  createdAtIso: string;
}

export interface SupportTicketSummaryDto {
  id: string;
  ticketCode: string;
  userId: string | null;
  senderName: string;
  senderEmail: string;
  categorySlug: string;
  categoryName: string;
  subcategoryId: string | null;
  subcategoryName: string | null;
  subject: string;
  workflowStatus: TicketWorkflowStatus;
  priority: TicketPriority;
  assignedAgentId: string | null;
  assignedAgentHandle: string | null;
  assignedAgentDisplayName?: string | null;
  assignedAgentIconUrl?: string | null;
  assignedTeamId: string | null;
  assignedTeamName: string | null;
  tags: string[];
  escalated: boolean;
  customerMapleHandle: string | null;
  customerMinecraftUsername: string | null;
  customerMinecraftUuid: string | null;
  customerDiscordUsername: string | null;
  customerMaplePlus: boolean;
  replyCount: number;
  createdAtIso: string;
  updatedAtIso: string;
  firstResponseAtIso: string | null;
  solvedAtIso: string | null;
  closedAtIso: string | null;
}

export interface SupportTicketDetailDto extends SupportTicketSummaryDto {
  appealPunishmentId?: string | null;
  appealPunishmentCode?: string | null;
  appealPunishment?: PunishmentAppealSnapshot | null;
  dynamicFields: Record<string, unknown>;
  escalationReason: string | null;
  inactivityReminderStage: number;
  solvedByMode: string | null;
  canReopen: boolean;
  csat: {
    id: string;
    rating: number;
    issueResolved: string;
    agentRating: number;
    feedbackText: string | null;
    suggestionsText: string | null;
    createdAtIso: string;
  } | null;
  messages: SupportMessageDto[];
  activities: SupportActivityDto[];
  links: {
    id: string;
    targetTicketId: string;
    targetTicketCode: string;
    targetSubject: string;
    linkType: string;
    createdAtIso: string;
  }[];
}

export interface SupportCustomerProfileDto {
  userId: string;
  handle: string;
  email: string | null;
  emailVerified: boolean;
  role: string;
  accountStatus: string;
  maplePlus: boolean;
  maplePlusPlanId: string | null;
  maplePlusExpiresAtIso: string | null;
  shardsBalance: number;
  createdAtIso: string;
  minecraftUsername: string | null;
  minecraftUuid: string | null;
  discordUsername: string | null;
  discordUserId: string | null;
  tags: string[];
  notes: {
    id: string;
    authorHandle: string;
    note: string;
    createdAtIso: string;
  }[];
  pastTickets: SupportTicketSummaryDto[];
  csatHistory: {
    id: string;
    ticketCode: string;
    rating: number;
    issueResolved: string;
    createdAtIso: string;
  }[];
}

export interface SupportAgentWithStatsDto {
  userId: string;
  handle: string;
  email: string | null;
  mapleRole: string;
  supportRoleSlug: string;
  supportRoleName: string;
  teamId: string | null;
  teamName: string | null;
  availability: 'online' | 'offline' | 'away';
  isActive: boolean;
  displayName?: string | null;
  signatureText: string | null;
  avatarIconId?: string | null;
  avatarIconUrl?: string | null;
  activeTicketsCount: number;
  openCount: number;
  pendingCount: number;
  solvedCount: number;
  avgHandlingHours: number;
  csatAverage: number | null;
  workloadLevel: 'Low' | 'Medium' | 'High';
  minecraftUsername: string | null;
  discordUsername: string | null;
}

export interface SupportKbCategoryDto {
  id: string;
  slug: string;
  name: string;
  description: string;
  iconName?: string | null;
  imageUrl?: string | null;
  articleCount?: number;
  sortOrder?: number;
  isActive?: boolean;
}

export interface SupportKbArticleSummaryDto {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  categoryId: string;
  sectionName: string;
  iconName?: string | null;
  imageUrl?: string | null;
  tags: string[];
  status: 'draft' | 'published';
  isPopular: boolean;
  viewsCount: number;
  helpfulYes: number;
  helpfulNo: number;
  authorName: string;
  publishedAtIso: string | null;
  updatedAtIso: string;
}

export interface SupportKbArticleDetailDto extends SupportKbArticleSummaryDto {
  content: string;
  relatedArticleIds: string[];
  relatedArticles: {id: string; slug: string; title: string; excerpt: string}[];
  viewerVote: 'yes' | 'no' | null;
}

export interface SupportCannedMessageDto {
  id: string;
  title: string;
  shortcut: string;
  categorySlug: string | null;
  visibility: 'public' | 'internal';
  body: string;
  tags?: string[];
  usageCount: number;
  isActive?: boolean;
}

export interface SupportAnalyticsDto {
  totalTickets: number;
  newTicketsCount: number;
  openTicketsCount: number;
  pendingTicketsCount: number;
  onHoldTicketsCount: number;
  solvedTicketsCount: number;
  closedTicketsCount: number;
  escalatedCount: number;
  unassignedCount: number;
  avgFirstResponseHours: number | null;
  avgResolutionHours: number | null;
  csatAverage: number | null;
  csatResponseCount: number;
  csatResponseRatePercent: number | null;
  reopenedCount: number;
  autoSolvedCount: number;
  byCategory: {category: string; count: number}[];
  byPriority: {priority: string; count: number}[];
  volumeByDay: {date: string; count: number}[];
  agentWorkload: {
    userId: string;
    handle: string;
    activeTickets: number;
    solvedTickets: number;
    workloadLevel: string;
  }[];
}
