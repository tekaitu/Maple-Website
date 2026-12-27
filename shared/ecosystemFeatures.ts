export const ECOSYSTEM_FEATURE_KEYS = {
  DAILY_REWARDS: 'feature_daily_rewards',
  SELLING: 'feature_selling',
  TRADING: 'feature_trading',
  MARKETPLACE: 'feature_marketplace',
  GIFTING: 'feature_gifting',
  STORE_CHECKOUT: 'feature_store_checkout',
  FRIEND_REQUESTS: 'feature_friend_requests',
} as const;

export type EcosystemFeatureKey =
  (typeof ECOSYSTEM_FEATURE_KEYS)[keyof typeof ECOSYSTEM_FEATURE_KEYS];

export interface EcosystemFeatureSeed {
  key: EcosystemFeatureKey;
  label: string;
  description: string;
  buttonLabel: string;
  targetPath: string;
  sortOrder: number;
}

export const ECOSYSTEM_FEATURE_SEEDS: readonly EcosystemFeatureSeed[] = [
  {
    key: ECOSYSTEM_FEATURE_KEYS.DAILY_REWARDS,
    label: 'Daily Rewards',
    description: 'Allow players to claim daily Maple Shards and streak milestone rewards.',
    buttonLabel: 'Daily Rewards',
    targetPath: '/dashboard',
    sortOrder: 110,
  },
  {
    key: ECOSYSTEM_FEATURE_KEYS.SELLING,
    label: 'Player Selling',
    description: 'Allow players to list owned cosmetics for sale on the Marketplace.',
    buttonLabel: 'Sell Items',
    targetPath: '/marketplace',
    sortOrder: 111,
  },
  {
    key: ECOSYSTEM_FEATURE_KEYS.MARKETPLACE,
    label: 'Marketplace Buying',
    description: 'Allow players to browse and purchase cosmetics listed by other players.',
    buttonLabel: 'Marketplace',
    targetPath: '/marketplace',
    sortOrder: 112,
  },
  {
    key: ECOSYSTEM_FEATURE_KEYS.TRADING,
    label: 'Player Trading',
    description: 'Allow players to create and accept direct item and shard trades.',
    buttonLabel: 'Trading',
    targetPath: '/dashboard',
    sortOrder: 113,
  },
  {
    key: ECOSYSTEM_FEATURE_KEYS.GIFTING,
    label: 'Cosmetic Gifting',
    description: 'Allow players to gift Store cosmetics to other players using Maple Shards.',
    buttonLabel: 'Gifting',
    targetPath: '/store',
    sortOrder: 114,
  },
  {
    key: ECOSYSTEM_FEATURE_KEYS.STORE_CHECKOUT,
    label: 'Store Checkout',
    description: 'Allow real-money Store checkouts and cosmetic/bundle purchases with Shards.',
    buttonLabel: 'Store Checkout',
    targetPath: '/store',
    sortOrder: 115,
  },
  {
    key: ECOSYSTEM_FEATURE_KEYS.FRIEND_REQUESTS,
    label: 'Friend Requests',
    description: 'Allow players to send new friend requests across Maple Client and Dashboard.',
    buttonLabel: 'Friends',
    targetPath: '/dashboard',
    sortOrder: 116,
  },
];

export const ECOSYSTEM_FEATURE_KEY_SET: ReadonlySet<string> = new Set(
  ECOSYSTEM_FEATURE_SEEDS.map((s) => s.key),
);
