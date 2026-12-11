export interface ShardsBundle {
  id: string;
  name: string;
  baseShards: number;
  bonusShards: number;
  totalShards: number;
  basePriceUsd: number;
  description: string;
  pricingStatus: 'configurable_pending_provider';
  isFeatured?: boolean;
}

export type TransactionStatus = 'completed' | 'pending' | 'failed' | 'refunded' | 'disputed';

export type TransactionType =
  | 'shards_bundle_purchase'
  | 'maple_plus_subscription'
  | 'cosmetic_purchase'
  | 'shards_reversal'
  | 'shards_gift_sent'
  | 'shards_gift_received'
  | 'promo_code_redemption'
  | 'reward_grant';

export interface ShardsTransaction {
  id: string;
  type: TransactionType;
  amountShards: number;
  status: TransactionStatus;
  description: string;
  referenceId: string;
  productId?: string;
  amountCents?: number;
  currency?: string;
  verificationSource?: string;
  counterpartyLabel?: string;
  createdAtIso: string;
}

export interface GiftRecord {
  giftId: string;
  direction: 'sent' | 'received';
  bundleId: string;
  bundleName: string;
  amountShards: number;
  counterpartyMapleHandle: string;
  message?: string;
  status: 'pending_claim' | 'claimed' | 'expired' | 'failed';
  createdAtIso: string;
}

export interface AuthProviderRecord {
  provider: 'email' | 'discord' | 'microsoft';
  providerSubjectLabel: string;
  verified: boolean;
  addedAtIso: string;
}

export type DiscordGuildJoinStatus =
  | 'joined'
  | 'already_member'
  | 'authorization_required'
  | 'failed';

export interface LinkedDiscordIdentity {
  discordUserId: string;
  username: string;
  globalName: string;
  avatarUrl: string | null;
  linkedAtIso: string;
  guildMemberVerified: boolean;
  guildsJoinAuthorized: boolean;
  guildJoinStatus: DiscordGuildJoinStatus;
  guildJoinError: string | null;
  guildJoinUpdatedAtIso: string | null;
}

export interface LinkedMinecraftIdentity {
  minecraftUuid: string;
  currentUsername: string;
  skinPreviewUrl: string;
  skinVariant: 'classic' | 'slim';
  verifiedAtIso: string;
  ownershipVerifiedViaMicrosoft: boolean;
}

export type MapleUserRole = 'player' | 'moderator' | 'staff' | 'admin';
export type MapleAccountStatus = 'active' | 'suspended' | 'banned';
export type MaplePlusPlanId = '3m' | '6m' | '12m';

export interface MaplePlusPlan {
  id: MaplePlusPlanId;
  label: string;
  months: number;
  monthlyPriceUsd: number;
  totalPriceUsd: number;
  discountBadge?: string;
  popular?: boolean;
}

export interface PanelAccessEmailRecord {
  email: string;
  role: MapleUserRole;
  grantedByHandle: string | null;
  createdAtIso: string;
  linkedUserId: string | null;
  linkedHandle: string | null;
  linkedMinecraftUsername: string | null;
}

export interface MapleAccount {
  id: string;
  handle: string;
  email: string | null;
  emailVerified: boolean;
  mapleAccountCompleted?: boolean;
  mapleAccountCompletedAtIso?: string | null;
  role: MapleUserRole;
  accountStatus: MapleAccountStatus;
  betaAccess: boolean;
  maplePlus?: boolean;
  maplePlusActive: boolean;
  maplePlusPlanId: MaplePlusPlanId | null;
  maplePlusExpiresAtIso: string | null;
  createdAtIso: string;
  authProviders: AuthProviderRecord[];
  linkedDiscord: LinkedDiscordIdentity | null;
  linkedMinecraft: LinkedMinecraftIdentity | null;
  shardsBalance: number;
  pendingShardsBalance: number;
  ownedCosmetics?: {
    cosmeticId: string;
    cosmeticName: string;
    kind?: string;
    equipped?: boolean;
    textureUrl?: string | null;
    modelFormat?: 'bbmodel';
    assetVersion?: string;
    modelUrl?: string;
    modelSha256?: string;
    textureSha256?: string | null;
    grantedAtIso: string;
  }[];
  pendingLegacyClaims?: {
    count: number;
    totalShards: number;
    totalPendingShards: number;
    hasMaplePlus: boolean;
    betaAccess: boolean;
    cosmeticsCount: number;
  };
}

export interface SupportAccessSummary {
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

export type PunishmentType = 'warning' | 'mute' | 'kick' | 'temp_ban' | 'perm_ban';
export type PunishmentPlatform = 'discord' | 'client' | 'website' | 'support';
export type PunishmentStatus = 'active' | 'expired' | 'revoked' | 'appealed';
export type PunishmentEvidenceType =
  | 'file'
  | 'image'
  | 'text'
  | 'video'
  | 'link'
  | 'log'
  | 'url'
  | 'note';

export interface PunishmentEscalationStep {
  offenseNumber: number;
  punishmentType: PunishmentType;
  durationMinutes: number | null;
  label: string;
}

export interface PunishmentReasonDto {
  id: string;
  platform: PunishmentPlatform;
  label: string;
  description: string;
  escalationSteps: PunishmentEscalationStep[];
  sortOrder: number;
  isActive: boolean;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface EscalationPreviewResult {
  reasonId: string;
  reasonLabel: string;
  platform: PunishmentPlatform;
  priorOffensesCount: number;
  nextOffenseNumber: number;
  recommendedPunishmentType: PunishmentType;
  recommendedDurationMinutes: number | null;
  recommendedLabel: string;
  matchedStep: PunishmentEscalationStep | null;
}

export interface PunishmentTargetCandidate {
  userId: string | null;
  handle: string | null;
  email: string | null;
  accountStatus: string | null;
  discordId: string | null;
  discordUsername: string | null;
  minecraftUuid: string | null;
  minecraftUsername: string | null;
  existingLinkGroupId?: string | null;
  priorPunishmentsCount: number;
}

export interface PunishmentEvidenceDto {
  id: string;
  punishmentId: string;
  evidenceType: PunishmentEvidenceType;
  title: string;
  url: string | null;
  note: string | null;
  originalName: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  downloadUrl: string | null;
  addedByHandle: string;
  createdAtIso: string;
}

export interface PunishmentRecordDto {
  id: string;
  punishmentNumber: number | null;
  punishmentCode: string;
  linkGroupId: string;
  targetUserId: string | null;
  targetHandle: string | null;
  targetEmail: string | null;
  targetDiscordId: string | null;
  targetDiscordUsername: string | null;
  targetMinecraftUuid: string | null;
  targetMinecraftUsername: string | null;
  punishmentType: PunishmentType;
  platform: PunishmentPlatform;
  reasonId: string | null;
  offenseNumber: number;
  reasons: string[];
  reasonText: string;
  durationMinutes: number | null;
  expiresAtIso: string | null;
  status: PunishmentStatus;
  issuedByUserId: string | null;
  issuedByHandle: string;
  revokedByHandle: string | null;
  revokedReason: string | null;
  revokedAtIso: string | null;
  createdAtIso: string;
  updatedAtIso: string;
  evidences: PunishmentEvidenceDto[];
  linkedRecordsCount?: number;
}

export type FeatureFlagKind = 'section' | 'feature';

export interface PlatformFeatureFlagDto {
  key: string;
  label: string;
  description: string;
  buttonLabel: string;
  targetPath: string;
  kind: FeatureFlagKind;
  sortOrder: number;
  isBeta: boolean;
  isEnabled: boolean;
  isSystem: boolean;
  updatedByHandle: string | null;
  updatedAtIso: string;
}

export interface PublicFeatureButtonDto {
  key: string;
  label: string;
  buttonLabel: string;
  targetPath: string;
  kind: FeatureFlagKind;
  isBeta: boolean;
}

export interface PublicFeatureMapEntry {
  enabled: boolean;
  isBeta: boolean;
  kind: FeatureFlagKind;
}

export interface PlatformCapabilities {
  discordOAuthConfigured: boolean;
  discordAutoJoinConfigured?: boolean;
  discordBotInteractionsConfigured?: boolean;
  discordRedirectUri: string;
  microsoftOAuthConfigured: boolean;
  microsoftSecretFormatWarning?: boolean;
  microsoftRedirectUri: string;
  emailDeliveryConfigured: boolean;
  tebexCheckoutConfigured?: boolean;
  tebexWebhookConfigured?: boolean;
  tebexProductAvailability?: Record<string, boolean>;
  featureFlags?: Record<string, PublicFeatureMapEntry>;
  publicBetaFeatures?: PublicFeatureButtonDto[];
}

export interface TebexCheckoutSessionStatus {
  id: string;
  productId: string;
  productType: 'shards_bundle' | 'maple_plus' | 'cosmetic' | 'cosmetic_bundle' | 'badge';
  status: string;
  tebexTransactionId: string | null;
  createdAtIso: string;
  completedAtIso: string | null;
}

export interface StoreCosmeticItem {
  id: string;
  slug: string;
  name: string;
  category: 'cloaks' | 'wings' | 'hats' | 'nametags' | 'pets' | 'other';
  description: string;
  priceShards: number;
  priceUsdCents: number | null;
  compatibility: string;
  tebexPackageId: string | null;
  isPublished: boolean;
  sortOrder: number;
  modelFormat?: 'bbmodel';
  assetVersion?: string;
  modelUrl?: string;
  modelSha256?: string;
  textureUrl?: string | null;
  textureSha256?: string | null;
}

export interface StoreCosmeticBundleItem {
  id: string;
  name: string;
  description: string;
  tebexPackageId: string | null;
  priceShards: number;
  priceUsdCents: number | null;
  cosmeticIds: string[];
  isActive: boolean;
  checkoutEnabled?: boolean;
}

export interface StoreBadgeCatalogItem {
  id: string;
  name: string;
  category: 'staff' | 'partner' | 'subscription' | 'purchasable' | 'earned';
  colorHex: string;
  colorToken: string;
  iconKey: string;
  description: string;
  tebexPackageId: string | null;
  priceShards: number;
  priceUsdCents: number;
  isPurchasable: boolean;
  isPublic: boolean;
  priority: number;
  isActive: boolean;
  checkoutEnabled?: boolean;
}

export interface StoreCatalogResponse {
  tebexCheckoutConfigured: boolean;
  tebexWebhookConfigured: boolean;
  productAvailability: Record<string, boolean>;
  cosmeticBundles?: StoreCosmeticBundleItem[];
  purchasableBadges?: StoreBadgeCatalogItem[];
}

export type PaymentStatus = 'pending' | 'completed' | 'refunded' | 'disputed' | 'failed';
export type SupportTicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
export type SupportTicketPriority = 'low' | 'normal' | 'high' | 'urgent';
export type AutomationTriggerType = 'ticket_created' | 'hourly_sla' | 'resolved_idle';

export interface KnowledgeArticleRecord {
  id: string;
  slug: string;
  title: string;
  category: string;
  summary: string;
  body: string;
  tags: string[];
  isPublished: boolean;
  helpfulYes: number;
  helpfulNo: number;
  authorUserId: string | null;
  authorHandle: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface SupportTicketMessageRecord {
  id: string;
  ticketId: string;
  authorUserId: string | null;
  authorHandle: string;
  authorType: 'customer' | 'agent' | 'system';
  isInternalNote: boolean;
  body: string;
  emailSent: boolean;
  createdAtIso: string;
}

export interface SupportCsatRecord {
  id: string;
  ticketId: string;
  userId: string;
  rating: number;
  comment: string | null;
  createdAtIso: string;
}

export interface SupportTicketRecord {
  id: string;
  ticketCode?: string;
  ticketNumber?: number | null;
  userId: string | null;
  senderName: string;
  senderEmail: string;
  category: string;
  subject: string;
  message: string;
  status: SupportTicketStatus;
  priority?: SupportTicketPriority;
  emailDelivered: boolean;
  assignedStaffId: string | null;
  assignedStaffHandle?: string | null;
  staffReplyNote: string | null;
  slaDueAtIso?: string | null;
  firstResponseAtIso?: string | null;
  resolvedAtIso?: string | null;
  closedAtIso?: string | null;
  lastCustomerReplyAtIso?: string | null;
  lastStaffReplyAtIso?: string | null;
  messageCount?: number;
  csat?: SupportCsatRecord | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface SupportTicketDetail {
  ticket: SupportTicketRecord;
  messages: SupportTicketMessageRecord[];
  requesterAccount: {
    id: string;
    handle: string;
    email: string | null;
    role: string;
    accountStatus: string;
    shardsBalance: number;
    betaAccess: boolean;
    discordUsername: string | null;
    minecraftUsername: string | null;
  } | null;
}

export interface SupportAgentPermissions {
  canReply: boolean;
  canAssign: boolean;
  canManageKb: boolean;
  canViewAnalytics: boolean;
  canManageRules: boolean;
  canManageSettings: boolean;
  isAvailableForAssignment: boolean;
}

export interface SupportAgentRecord {
  userId: string;
  handle: string;
  email: string | null;
  role: MapleUserRole;
  accountStatus: string;
  permissions: SupportAgentPermissions;
  openAssignedCount: number;
  resolvedCount: number;
  updatedAtIso: string;
}

export interface SupportSettingsRecord {
  id: string;
  autoAssignEnabled: boolean;
  defaultSlaHours: number;
  autoCloseResolvedDays: number;
  csatEnabled: boolean;
  emailNotificationsEnabled: boolean;
  updatedByUserId: string | null;
  updatedAtIso: string;
}

export interface SupportAutomationRuleRecord {
  id: string;
  name: string;
  description: string | null;
  enabled: boolean;
  triggerType: AutomationTriggerType;
  condition: {
    category?: string;
    keywords?: string[];
    pastSlaDue?: boolean;
    idleResolvedDays?: number;
  };
  action: {
    setPriority?: SupportTicketPriority;
    assignLeastLoaded?: boolean;
    closeTicket?: boolean;
    addSystemNote?: string;
  };
  lastRunAtIso: string | null;
  executionCount: number;
  createdByUserId: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface SupportCronRunRecord {
  id: string;
  triggerSource: string;
  status: 'running' | 'completed' | 'skipped_duplicate' | 'failed';
  rulesEvaluated: number;
  actionsApplied: number;
  retriesAttempted: number;
  errorMessage: string | null;
  startedAtIso: string;
  finishedAtIso: string | null;
}

export interface SupportAnalyticsSummary {
  totalTickets: number;
  openCount: number;
  inProgressCount: number;
  resolvedCount: number;
  closedCount: number;
  unassignedCount: number;
  slaBreachedCount: number;
  avgFirstResponseHours: number | null;
  avgResolutionHours: number | null;
  csatAverage: number | null;
  csatCount: number;
  byPriority: Record<SupportTicketPriority, number>;
  byCategory: {category: string; count: number}[];
  recentCronRuns: SupportCronRunRecord[];
}

export interface SupportAuditLogRecord {
  id: string;
  actorUserId: string | null;
  actorHandle: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  metadata: Record<string, unknown>;
  createdAtIso: string;
}

export interface StaffPaymentRecord {
  id: string;
  userId: string | null;
  playerHandle: string;
  playerEmail: string | null;
  bundleId: string;
  bundleName: string;
  shardsAmount: number;
  amountCents: number;
  currency: string;
  provider: string;
  providerTxId: string | null;
  payerEmail: string | null;
  paymentMethod: string | null;
  status: PaymentStatus;
  shardsCredited: boolean;
  verificationSource?: string;
  deliveryStatus?: string;
  tebexBasketIdent?: string | null;
  tebexPackageId?: string | null;
  tebexRecurringReference?: string | null;
  notes: string | null;
  reviewedByUserId: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface TebexWebhookEventRecord {
  id: string;
  tebexWebhookId: string | null;
  eventType: string;
  tebexTransactionId: string | null;
  tebexRecurringReference?: string | null;
  tebexBasketIdent: string | null;
  signatureValid: boolean;
  processingStatus: string;
  errorMessage: string | null;
  paymentRecordId: string | null;
  userId: string | null;
  receivedAtIso: string;
  processedAtIso: string | null;
}

export interface FinancialAuditLogRecord {
  id: string;
  eventType: string;
  source: string;
  actorType: string;
  actorId: string | null;
  userId: string | null;
  paymentRecordId: string | null;
  tebexTransactionId: string | null;
  tebexWebhookId: string | null;
  productId: string | null;
  tebexPackageId: string | null;
  amountCents: number;
  currency: string;
  details: Record<string, unknown> | null;
  createdAtIso: string;
}

export interface StaffPlayerSummary {
  id: string;
  handle: string;
  email: string | null;
  emailVerified: boolean;
  role: MapleUserRole;
  accountStatus: MapleAccountStatus;
  betaAccess: boolean;
  maplePlus?: boolean;
  maplePlusActive: boolean;
  maplePlusPlanId: MaplePlusPlanId | null;
  maplePlusExpiresAtIso: string | null;
  shardsBalance: number;
  pendingShardsBalance: number;
  createdAtIso: string;
  updatedAtIso: string;
  discordUsername: string | null;
  discordUserId: string | null;
  guildMemberVerified: boolean;
  minecraftUsername: string | null;
  minecraftUuid: string | null;
  activeSessionsCount: number;
}

export interface AdminAuditLogRecord {
  id: string;
  actorUserId: string;
  actorHandle: string;
  targetUserId: string;
  targetHandle: string;
  actionType: string;
  previousBalance: number;
  amountRemoved: number;
  newBalance: number;
  reason: string | null;
  createdAtIso: string;
}

export interface StaffPlayerDetail extends StaffPlayerSummary {
  staffNote: string | null;
  authProviders: {provider: string; label: string; verified: boolean; addedAtIso: string}[];
  recentPayments: StaffPaymentRecord[];
  supportTickets: SupportTicketRecord[];
  auditLogs: AdminAuditLogRecord[];
}

export interface StaffOverviewStats {
  totalPlayers: number;
  activePlayers: number;
  suspendedPlayers: number;
  bannedPlayers: number;
  betaTesters: number;
  maplePlusSubscribersCount: number;
  discordLinkedCount: number;
  minecraftLinkedCount: number;
  totalPaymentsCount: number;
  completedPaymentsCount: number;
  pendingPaymentsCount: number;
  completedRevenueCents: number;
  totalShardsIssued: number;
  openTicketsCount: number;
  inProgressTicketsCount: number;
}

export interface DiscordLinkCodeResult {
  code: string;
  expiresAtIso: string;
}

export interface DiscordBotLinkSessionInfo {
  discordUserId: string;
  discordUsername: string;
  discordGlobalName: string;
  discordAvatarUrl: string | null;
  guildMemberVerified: boolean;
  expiresAtIso: string;
  alreadyLinkedToCurrentUser: boolean;
  alreadyLinkedToAnotherAccount: boolean;
  currentAccountHasDifferentDiscord: boolean;
}
