export interface ShardsBundle {
  id: string;
  name: string;
  baseShards: number;
  bonusShards: number;
  totalShards: number;
  description: string;
  pricingStatus: 'configurable_pending_provider';
  isFeatured?: boolean;
}

export type TransactionStatus = 'completed' | 'pending' | 'failed' | 'refunded';

export type TransactionType =
  | 'shards_bundle_purchase'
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

export interface LinkedDiscordIdentity {
  discordUserId: string;
  username: string;
  globalName: string;
  avatarUrl: string | null;
  linkedAtIso: string;
  guildMemberVerified: boolean;
}

export interface LinkedMinecraftIdentity {
  minecraftUuid: string;
  currentUsername: string;
  skinPreviewUrl: string;
  skinVariant: 'classic' | 'slim';
  verifiedAtIso: string;
  ownershipVerifiedViaMicrosoft: boolean;
}

export interface MapleAccount {
  id: string;
  handle: string;
  email: string | null;
  emailVerified: boolean;
  createdAtIso: string;
  authProviders: AuthProviderRecord[];
  linkedDiscord: LinkedDiscordIdentity | null;
  linkedMinecraft: LinkedMinecraftIdentity | null;
  shardsBalance: number;
  pendingShardsBalance: number;
}

export interface PlatformCapabilities {
  discordOAuthConfigured: boolean;
  discordRedirectUri: string;
  microsoftOAuthConfigured: boolean;
  microsoftRedirectUri: string;
  emailDeliveryConfigured: boolean;
}
