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
  | 'shards_gift_sent'
  | 'shards_gift_received'
  | 'promo_code_redemption'
  | 'reward_grant'
  | 'cosmetic_purchase'
  | 'maple_plus_subscription';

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

export interface PendingLegacyClaimsSummary {
  count: number;
  totalShards: number;
  totalPendingShards: number;
  hasMaplePlus: boolean;
  betaAccess: boolean;
  cosmeticsCount: number;
}

export interface SupportAccessContext {
  isSupportStaff: boolean;
  isAdminPanelEligible: boolean;
  roleSlug: string | null;
  roleName: string | null;
  teamId: string | null;
  teamName: string | null;
  availability: string | null;
  avatarIconId: string | null;
  avatarIconUrl: string | null;
  permissions: string[];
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
  ownedCosmetics?: OwnedCosmeticRecord[];
  pendingLegacyClaims?: PendingLegacyClaimsSummary;
}

export interface OwnedCosmeticRecord {
  cosmeticId: string;
  cosmeticName: string;
  kind: string;
  equipped: boolean;
  textureUrl: string | null;
  grantedAtIso: string;
}

export type FeatureFlagKind = 'section' | 'feature';

export interface PublicFeatureMapEntry {
  enabled: boolean;
  isBeta: boolean;
  kind?: FeatureFlagKind;
}

export interface PublicFeatureButtonDto {
  key: string;
  label: string;
  buttonLabel: string;
  targetPath: string;
  kind?: FeatureFlagKind;
  isBeta: boolean;
}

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

export type PaymentStatus = 'pending' | 'completed' | 'refunded' | 'disputed' | 'failed';
export type SupportTicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export interface SupportTicketRecord {
  id: string;
  userId: string | null;
  senderName: string;
  senderEmail: string;
  category: string;
  subject: string;
  message: string;
  status: SupportTicketStatus;
  emailDelivered: boolean;
  assignedStaffId: string | null;
  staffReplyNote: string | null;
  createdAtIso: string;
  updatedAtIso: string;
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
  linkedRecordsCount: number;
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
  existingLinkGroupId: string | null;
  priorPunishmentsCount: number;
}

export type {CosmeticCategory, StoreCosmeticDto} from '../../shared/bbmodel';

