import type {NormalizedBbmodel} from '../../shared/bbmodel';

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

export interface IdentityRoleDto {
  id: string;
  slug: string;
  name: string;
  iconColorHex: string;
  iconColorName: string;
  iconAssetPath?: string;
  iconAssetUrl?: string;
  displayOrder: number;
  isStaffRole: boolean;
  staffPanelRole: MapleUserRole | null;
  description: string;
}

export interface PlayerSecondaryRoleDto {
  id: string;
  roleId: string;
  slug: string;
  name: string;
  iconColorHex: string;
  iconColorName: string;
  iconAssetPath?: string;
  iconAssetUrl?: string;
  assignedByHandle: string | null;
  reason: string | null;
  assignedAtIso: string;
  expiresAtIso: string | null;
}

export interface MapleIconPresentationDto {
  permanent: true;
  unequippable: true;
  colorHex: string;
  colorName: string;
  iconAssetPath?: string;
  iconAssetUrl?: string;
  source: 'primary_role' | 'maple_plus' | 'default';
  roleId: string;
  roleName: string;
}

export interface RoleManagementPlayerDto {
  minecraftUuid: string;
  minecraftUsername: string | null;
  ownershipVerified: boolean;
  mapleAccountId: string | null;
  mapleHandle: string | null;
  adminPermissionRole: MapleUserRole | null;
  maplePlusActive: boolean;
  primaryRole: IdentityRoleDto;
  primaryAssignedAtIso: string | null;
  primaryAssignedByHandle: string | null;
  primaryReason: string | null;
  secondaryRoles: PlayerSecondaryRoleDto[];
  mapleIcon: MapleIconPresentationDto;
}

export interface RoleAuditLogDto {
  id: string;
  minecraftUuid: string;
  targetUserId: string | null;
  targetUsername: string | null;
  actorUserId: string;
  actorHandle: string;
  actionType:
    | 'assign_primary'
    | 'change_primary'
    | 'clear_primary'
    | 'assign_secondary'
    | 'revoke_secondary'
    | 'expire_secondary';
  roleId: string;
  previousRoleId: string | null;
  reason: string | null;
  expiresAtIso: string | null;
  createdAtIso: string;
}

export type BadgeCategory =
  | 'staff'
  | 'partner'
  | 'subscription'
  | 'purchasable'
  | 'earned'
  | 'event'
  | 'special'
  | 'creator'
  | 'community';

export type MapleBadgeAssociationType = 'partner_server' | 'event';

export interface PlayerBadgeDto {
  id: string;
  name: string;
  category: BadgeCategory;
  colorHex: string;
  colorToken: string;
  iconKey: string;
  iconAssetUrl: string | null;
  previewImageUrl: string | null;
  associationType?: MapleBadgeAssociationType;
  eventName?: string | null;
  associatedPartnerId?: string | null;
  associatedPartnerName?: string | null;
  priority: number;
  source: string;
  equipped: boolean;
  expiresAtIso: string | null;
}

export interface BadgeOwnershipHistoryDto {
  id: string;
  minecraftUuid: string;
  minecraftUsername: string | null;
  badgeId: string;
  badgeName: string | null;
  actionType: string;
  source: string | null;
  actorUserId: string | null;
  actorHandle: string | null;
  partnerServerId: string | null;
  reason: string | null;
  createdAtIso: string;
}

export interface CustomStatusDto {
  label: string;
  colorHex: string;
  muteNotifications: boolean;
  updatedAtIso?: string;
}

export interface MapleAccount {
  id: string;
  mapleId?: string | null;
  handle: string;
  email: string | null;
  emailVerified: boolean;
  mapleAccountCompleted?: boolean;
  mapleAccountCompletedAtIso?: string | null;
  role: MapleUserRole;
  accountStatus: MapleAccountStatus;
  punishmentNotifyPreference?: PunishmentNotifyPreference;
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
  primaryRole?: IdentityRoleDto | null;
  secondaryRoles?: PlayerSecondaryRoleDto[];
  teamRole?: {
    key: string;
    label: string;
    colorHex: string;
    title?: string | null;
  } | null;
  customStatus?: CustomStatusDto | null;
  mapleIcon?: MapleIconPresentationDto | null;
  badges?: PlayerBadgeDto[];
  equippedBadge?: PlayerBadgeDto | null;
  ownedCosmetics?: {
    cosmeticId: string;
    cosmeticName: string;
    kind?: string;
    equipped?: boolean;
    textureUrl?: string | null;
    previewImageUrl?: string | null;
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
  displayName?: string | null;
  avatarIconId?: string | null;
  avatarIconUrl?: string | null;
  permissions: string[];
}

export type PunishmentType =
  | 'warning'
  | 'mute'
  | 'kick'
  | 'temp_ban'
  | 'perm_ban'
  | 'block'
  | 'temp_block'
  | 'chat_block'
  | 'blacklist';
export type PunishmentPlatform = 'discord' | 'account' | 'support';
export type PunishmentStatus = 'active' | 'expired' | 'revoked' | 'appealed';
export type PunishmentNotifyPreference = 'both' | 'discord' | 'email' | 'none';

export const PLATFORM_ALLOWED_PUNISHMENT_TYPES: Record<PunishmentPlatform, PunishmentType[]> = {
  discord: ['warning', 'mute', 'temp_ban', 'perm_ban'],
  account: ['warning', 'temp_block', 'block'],
  support: ['blacklist'],
};

export const PUNISHMENT_PLATFORM_LABELS: Record<PunishmentPlatform, string> = {
  discord: 'Discord',
  account: 'Maple Account',
  support: 'Support Center',
};

export const PUNISHMENT_PLATFORM_ORDER: PunishmentPlatform[] = ['discord', 'account', 'support'];

export const PUNISHMENT_TYPE_LABELS: Record<PunishmentType, string> = {
  warning: 'Warning',
  mute: 'Mute / Timeout',
  kick: 'Kick',
  temp_ban: 'Temporary Ban',
  perm_ban: 'Permanent Ban',
  block: 'Permanent Block',
  temp_block: 'Temporary Block',
  chat_block: 'In-Client Chat Block',
  blacklist: 'Temporary Blacklist',
};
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

export type MaxOffenseMode = 'repeat_last' | 'custom' | 'multiply_duration' | 'reset_cycle';

export interface MaxOffensePolicy {
  mode: MaxOffenseMode;
  punishmentType?: PunishmentType | null;
  durationMinutes?: number | null;
  label?: string | null;
  durationMultiplier?: number | null;
  maxDurationMinutes?: number | null;
}

export const MAX_OFFENSE_MODE_LABELS: Record<MaxOffenseMode, string> = {
  repeat_last: 'Repeat last tier',
  custom: 'Apply custom punishment',
  multiply_duration: 'Extend duration each offense',
  reset_cycle: 'Reset back to Offense #1',
};

export interface PunishmentReasonDto {
  id: string;
  platform: PunishmentPlatform;
  label: string;
  description: string;
  escalationSteps: PunishmentEscalationStep[];
  maxOffensePolicy: MaxOffensePolicy;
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
  overflowApplied: boolean;
  maxOffenseMode: MaxOffenseMode | null;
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
  targetIp?: string | null;
  punishmentType: PunishmentType;
  platform: PunishmentPlatform;
  reasonId: string | null;
  offenseNumber: number;
  reasons: string[];
  reasonText: string;
  durationMinutes: number | null;
  expiresAtIso: string | null;
  status: PunishmentStatus;
  notifyDiscordStatus?: string | null;
  notifyEmailStatus?: string | null;
  issuedByUserId: string | null;
  issuedByHandle: string;
  revokedByHandle: string | null;
  revokedReason: string | null;
  revokedAtIso: string | null;
  createdAtIso: string;
  updatedAtIso: string;
  evidences: PunishmentEvidenceDto[];
  linkedRecordsCount?: number;
  sourceType?: string | null;
  sourceReportId?: string | null;
  appealEligibility?: import('../../shared/punishmentAppeals').PunishmentAppealEligibility;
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
  category: 'cloaks' | 'wings' | 'hats' | 'back_items' | 'nametags' | 'pets' | 'other';
  description: string;
  priceShards: number;
  originalPriceShards?: number | null;
  priceUsdCents: number | null;
  originalPriceUsdCents?: number | null;
  discountPercent?: number | null;
  compatibility: string;
  compatibilityWarnings?: {
    code: string;
    severity: 'info' | 'warning';
    message: string;
  }[];
  tebexPackageId: string | null;
  isPublished: boolean;
  isArchived?: boolean;
  archivedAtIso?: string | null;
  previewImageUrl?: string | null;
  sortOrder: number;
  modelFormat?: 'bbmodel';
  assetVersion?: string;
  modelUrl?: string;
  modelSha256?: string;
  textureUrl?: string | null;
  textureSha256?: string | null;
  previewUrl?: string | null;
  thumbnailUrl?: string | null;
  thumbnailSha256?: string | null;
  isAnimated?: boolean;
  animationSpriteUrl?: string | null;
  animationSpriteSha256?: string | null;
  animationMetadata?: {
    frameWidth: number;
    frameHeight: number;
    frameCount: number;
    frameTimeMs: number;
    frameDelaysMs?: number[];
    loop?: boolean;
  } | null;
  storageBackend?: 'database' | 'hybrid' | 'r2';
  bbmodel?: NormalizedBbmodel;
  availability?: import('../../shared/cosmeticAvailability').CosmeticAvailabilitySnapshot;
  createdAtIso?: string;
  updatedAtIso?: string;
  // Management & independent distribution fields
  isFree?: boolean;
  priceCurrency?: 'LEAF' | 'USD' | 'FREE';
  promoPriceShards?: number | null;
  promoPriceUsdCents?: number | null;
  promoStartsAtIso?: string | null;
  promoEndsAtIso?: string | null;
  purchaseEnabled?: boolean;
  giftable?: boolean;
  visibilityMode?: 'public' | 'unlisted' | 'hidden';
  availabilityMode?: 'unlimited' | 'limited';
  maxTotalPurchases?: number | null;
  purchasesCount?: number;
  maxPurchasesPerAccount?: number;
  maxTotalClaims?: number | null;
  claimsCount?: number;
  maxClaimsPerAccount?: number;
  autoCloseAtLimit?: boolean;
  manuallyDisabled?: boolean;
  publishStartsAtIso?: string | null;
  publishEndsAtIso?: string | null;
  claimEnabled?: boolean;
  claimStartsAtIso?: string | null;
  claimEndsAtIso?: string | null;
  claimEligibilityMode?: 'everyone' | 'restricted';
  claimRequireVerifiedMinecraft?: boolean;
  claimAllowedUserIds?: string[];
  claimAllowedMinecraftUuids?: string[];
  autoGrantEnabled?: boolean;
  equippable?: boolean;
  allowDuplicateOwnership?: boolean;
  ownershipDurationType?: 'permanent' | 'time_limited';
  ownershipDurationDays?: number | null;
  retainAfterCampaignEnd?: boolean;
  staffNotes?: string;
  publicClaimEnabled?: boolean;
  claimVisibility?: 'public' | 'restricted' | 'disabled' | 'targeted';
  claimAllowedRoles?: string[];
  claimAllowedUuids?: string[];
  claimRequireVerifiedMc?: boolean;
  claimRequireMaplePlus?: boolean;
  autoGrantOnEligible?: boolean;
  storeListed?: boolean;
  distributionState?: {
    mode: 'owned' | 'free_claim' | 'purchase' | 'unavailable';
    source: 'owned' | 'direct_free' | 'campaign' | 'purchase' | 'unavailable';
    isFreeDisplay: boolean;
    canClaimFree: boolean;
    canPurchase: boolean;
    requiresCheckout: boolean;
    requiresSignIn: boolean;
    requiresMinecraftLink: boolean;
    priceLabel: string;
    actionLabel: string;
    statusBadge: string;
    reason: string | null;
    message: string | null;
    campaignId: string | null;
    autoGrantOnEligible: boolean;
    remainingClaims: number | null;
    remainingPurchases: number | null;
  } | null;
  activeClaimCampaign?: {
    id: string;
    cosmeticId: string;
    name: string;
    description: string;
    status: 'draft' | 'active' | 'paused' | 'closed' | 'ended';
    effectiveStatus: 'upcoming' | 'active' | 'paused' | 'sold_out' | 'ended' | 'closed' | 'draft';
    visibility: 'public' | 'targeted';
    maxTotalClaims: number | null;
    claimedCount: number;
    remainingCount: number | null;
    perAccountLimit: number;
    startsAtIso: string | null;
    endsAtIso: string | null;
    autoCloseAtLimit: boolean;
    requiredRole: string | null;
    requireVerifiedMinecraft: boolean;
    requireMaplePlus: boolean;
    retainAfterEnd: boolean;
    emergencyPaused: boolean;
    userEligible?: boolean;
    userAlreadyClaimed?: boolean;
    userRejectionReason?: string | null;
    userRejectionMessage?: string | null;
  } | null;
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
  category: BadgeCategory;
  colorHex: string;
  colorToken: string;
  iconKey: string;
  iconAssetUrl?: string | null;
  previewImageUrl?: string | null;
  hasUploadedImage?: boolean;
  imageMimeType?: string | null;
  imageSha256?: string | null;
  description: string;
  acquisitionSource?: string;
  availabilityCondition?: string | null;
  associationType?: MapleBadgeAssociationType;
  associatedPartnerId?: string | null;
  associatedPartnerName?: string | null;
  eventName?: string | null;
  campaignDeadlineIso?: string | null;
  tebexPackageId: string | null;
  priceShards: number;
  priceUsdCents: number;
  isPurchasable: boolean;
  isPublic: boolean;
  isPublished?: boolean;
  publishedAtIso?: string | null;
  isArchived?: boolean;
  archivedAtIso?: string | null;
  priority: number;
  isActive: boolean;
  checkoutEnabled?: boolean;
}

export interface StoreCatalogProductDto {
  id: string;
  name: string;
  productType: 'shards_bundle' | 'maple_plus' | 'cosmetic' | 'cosmetic_bundle' | 'badge';
  priceCents: number;
  shardsAmount: number;
  baseShardsAmount?: number;
  bonusShards?: number;
  description?: string;
  imageUrl?: string | null;
  isFeatured?: boolean;
  isPublished?: boolean;
  sortOrder?: number;
  maplePlusPlanId: string | null;
  checkoutEnabled: boolean;
}

export interface ShardPackageAdminDto {
  id: string;
  name: string;
  description: string;
  shardsAmount: number;
  bonusShards: number;
  totalShards: number;
  priceCents: number;
  imageUrl: string | null;
  isFeatured: boolean;
  isPublished: boolean;
  sortOrder: number;
  tebexPackageId: string | null;
  updatedByUserId: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface StoreCatalogResponse {
  tebexCheckoutConfigured: boolean;
  tebexWebhookConfigured: boolean;
  productAvailability: Record<string, boolean>;
  products?: StoreCatalogProductDto[];
  cosmeticBundles?: StoreCosmeticBundleItem[];
  purchasableBadges?: StoreBadgeCatalogItem[];
}

export type PartnerServerStatus = 'draft' | 'published' | 'archived';
export type PartnerBadgePolicy = 'none' | 'first_join' | 'min_visits' | 'only_while_active';
export type PartnerCampaignMode = 'cumulative' | 'continuous';
export type PartnerCampaignStatus = 'active' | 'paused' | 'extended' | 'ended';

export interface PartnerServerDto {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  description: string;
  minecraftAddress: string;
  category: string;
  websiteUrl: string | null;
  discordInvite: string | null;
  status: PartnerServerStatus;
  isFeatured: boolean;
  displayPriority: number;
  partnerBadgeId: string | null;
  badgePolicy: PartnerBadgePolicy;
  badgeMinVisits: number;
  revokeBadgeWhenInactive: boolean;
  createdByUserId: string | null;
  createdAtIso: string;
  updatedAtIso: string;
  archivedAtIso: string | null;
}

export interface PartnerIntegrationDto {
  id: string;
  partnerServerId: string;
  keyId: string;
  label: string;
  secretLast4: string;
  allowedScopes: string[];
  isEnabled: boolean;
  revokedAtIso: string | null;
  lastEventAtIso: string | null;
  lastEventStatus: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface PartnerIntegrationEventDto {
  id: string;
  partnerServerId: string;
  keyId: string;
  eventId: string;
  eventType: string;
  minecraftUuid: string | null;
  minecraftUsername: string | null;
  processingResult: string;
  badgeGrantedId: string | null;
  signatureValid: boolean;
  receivedAtIso: string;
}

export interface PartnerCampaignDto {
  id: string;
  partnerServerId: string;
  badgeId: string;
  name: string;
  description: string;
  status: PartnerCampaignStatus;
  startsAtIso: string;
  endsAtIso: string;
  requiredPlaytimeMinutes: number;
  playtimeMode: PartnerCampaignMode;
  minSeparateVisits: number;
  retainAfterEnd: boolean;
  createdByUserId: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface PartnerCampaignProgressDto {
  campaignId: string;
  partnerServerId: string;
  minecraftUuid: string;
  lastUsername: string | null;
  eligibleSecondsTotal: number;
  maxContinuousSeconds: number;
  separateVisitCount: number;
  eligibleUnlocked: boolean;
  badgeGrantedAtIso: string | null;
  entitlementGrantId: string | null;
  updatedAtIso: string;
}

export interface PartnerOverviewResponse {
  servers: (PartnerServerDto & {
    campaigns: PartnerCampaignDto[];
    playerStats?: {
      visitCount: number;
      activeOnPartner: boolean;
      lastSeenAtIso: string | null;
      badgeGranted: boolean;
    } | null;
    playerProgress?: PartnerCampaignProgressDto[];
  })[];
  campaigns: PartnerCampaignDto[];
  progress: PartnerCampaignProgressDto[];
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
  primaryRole?: IdentityRoleDto | null;
  mapleIcon?: MapleIconPresentationDto | null;
  equippedBadge?: PlayerBadgeDto | null;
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
