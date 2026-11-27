import {ShardsBundle} from '../types/platform';

/**
 * Proposed Maple Shards bundle allocations.
 * Maple Shards is an internal platform virtual currency (not a cryptocurrency).
 * Real-money pricing, regional rates, bonuses, and payment providers remain server-configurable.
 */
export const MAPLE_SHARDS_BUNDLES: ShardsBundle[] = [
  {
    id: 'bundle-starter',
    name: 'Starter',
    baseShards: 500,
    bonusShards: 0,
    totalShards: 500,
    description: 'Entry Maple Shards bundle for player rewards or gifting a friend.',
    pricingStatus: 'configurable_pending_provider',
    isFeatured: false,
  },
  {
    id: 'bundle-explorer',
    name: 'Explorer',
    baseShards: 1100,
    bonusShards: 100,
    totalShards: 1200,
    description: 'Mid-tier Maple Shards bundle including +100 bonus Shards.',
    pricingStatus: 'configurable_pending_provider',
    isFeatured: true,
  },
  {
    id: 'bundle-adventurer',
    name: 'Adventurer',
    baseShards: 2500,
    bonusShards: 300,
    totalShards: 2800,
    description: 'Popular allocation with +300 bonus Maple Shards included.',
    pricingStatus: 'configurable_pending_provider',
    isFeatured: true,
  },
  {
    id: 'bundle-champion',
    name: 'Champion',
    baseShards: 5200,
    bonusShards: 800,
    totalShards: 6000,
    description: 'Expanded Maple Shards pack with +800 bonus Shards included.',
    pricingStatus: 'configurable_pending_provider',
    isFeatured: false,
  },
  {
    id: 'bundle-legendary',
    name: 'Legendary',
    baseShards: 11000,
    bonusShards: 2000,
    totalShards: 13000,
    description: 'Maximum Maple Shards tier with +2,000 configurable bonus Shards.',
    pricingStatus: 'configurable_pending_provider',
    isFeatured: true,
  },
];
