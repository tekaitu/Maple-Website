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
    grantedAtIso: string;
  }[];
}

export interface SupportAccessSummary {
  isSupportStaff: boolean;
  isAdminPanelEligible: boolean;
  roleSlug: string | null;
  roleName: string | null;
  teamId: string | null;
  availability: 'online' | 'offline' | 'away';
  permissions: string[];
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
}

export interface TebexCheckoutSessionStatus {
  id: string;
  productId: string;
  productType: 'shards_bundle' | 'maple_plus' | 'cosmetic';
  status: string;
  tebexTransactionId: string | null;
  createdAtIso: string;
  completedAtIso: string | null;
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
