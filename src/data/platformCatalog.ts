import type {MaplePlusPlan, ShardsBundle} from '../types/platform';

export interface ShardsDiscountPhase {
  id: 'launch-40' | 'mid-30' | 'late-20';
  label: string;
  windowLabel: string;
  percent: 40 | 30 | 20;
  startsAfterDays: number;
  endsAfterDays: number | null;
}

/**
 * Staged Maple Leaf's Launch Discount Plan:
 * - Starts at 40% OFF (Days 0-3)
 * - Drops to 30% OFF after 3 days (Days 3-6)
 * - Drops to 20% OFF after 6 days (Day 6+)
 */
export const SHARDS_DISCOUNT_LAUNCH_AT_MS = Date.UTC(2026, 10, 28, 0, 0, 0);

export const SHARDS_DISCOUNT_SCHEDULE: ShardsDiscountPhase[] = [
  {
    id: 'launch-40',
    label: 'Launch Flash Sale',
    windowLabel: 'Now – Day 3',
    percent: 40,
    startsAfterDays: 0,
    endsAfterDays: 3,
  },
  {
    id: 'mid-30',
    label: 'Early Bird Window',
    windowLabel: 'After 3 Days',
    percent: 30,
    startsAfterDays: 3,
    endsAfterDays: 6,
  },
  {
    id: 'late-20',
    label: 'Extended Launch Rate',
    windowLabel: 'After 6 Days',
    percent: 20,
    startsAfterDays: 6,
    endsAfterDays: null,
  },
];

export interface ActiveShardsDiscountState {
  activePercent: 40 | 30 | 20;
  activePhase: ShardsDiscountPhase;
  nextPhase: ShardsDiscountPhase | null;
  daysUntilNextStep: number | null;
  elapsedDays: number;
}

export function getActiveShardsDiscount(
  nowInput: Date | number = Date.now(),
): ActiveShardsDiscountState {
  const nowMs = typeof nowInput === 'number' ? nowInput : nowInput.getTime();
  const elapsedDays = Math.max(0, (nowMs - SHARDS_DISCOUNT_LAUNCH_AT_MS) / 86_400_000);

  if (elapsedDays < 3) {
    return {
      activePercent: 40,
      activePhase: SHARDS_DISCOUNT_SCHEDULE[0],
      nextPhase: SHARDS_DISCOUNT_SCHEDULE[1],
      daysUntilNextStep: Math.max(1, Math.ceil(3 - elapsedDays)),
      elapsedDays,
    };
  }

  if (elapsedDays < 6) {
    return {
      activePercent: 30,
      activePhase: SHARDS_DISCOUNT_SCHEDULE[1],
      nextPhase: SHARDS_DISCOUNT_SCHEDULE[2],
      daysUntilNextStep: Math.max(1, Math.ceil(6 - elapsedDays)),
      elapsedDays,
    };
  }

  return {
    activePercent: 20,
    activePhase: SHARDS_DISCOUNT_SCHEDULE[2],
    nextPhase: null,
    daysUntilNextStep: null,
    elapsedDays,
  };
}

export function calculateDiscountedUsd(basePriceUsd: number, discountPercent: number): number {
  const factor = (100 - discountPercent) / 100;
  return Math.round(basePriceUsd * factor * 100) / 100;
}

export function formatUsdPrice(amountUsd: number): string {
  return `$${amountUsd.toFixed(2)}`;
}

/**
 * Official Maple Leaf's Currency Tiers (USD base pricing).
 */
export const MAPLE_SHARDS_BUNDLES: ShardsBundle[] = [
  {
    id: 'bundle-1200',
    name: "1,200 Maple Leaf's Pack",
    baseShards: 1200,
    bonusShards: 0,
    totalShards: 1200,
    basePriceUsd: 7.0,
    description: "Entry Maple Leaf's pack for cloaks, badges, and starter cosmetics.",
    pricingStatus: 'configurable_pending_provider',
  },
  {
    id: 'bundle-3000',
    name: "3,000 Maple Leaf's Pack",
    baseShards: 3000,
    bonusShards: 0,
    totalShards: 3000,
    basePriceUsd: 17.5,
    description: 'Balanced pack for animated capes, wings, and custom nametags.',
    pricingStatus: 'configurable_pending_provider',
  },
  {
    id: 'bundle-6000',
    name: "6,000 Maple Leaf's Pack",
    baseShards: 6000,
    bonusShards: 0,
    totalShards: 6000,
    basePriceUsd: 34.0,
    description: 'Most popular tier built for full cosmetic sets and seasonal drops.',
    pricingStatus: 'configurable_pending_provider',
    isFeatured: true,
  },
  {
    id: 'bundle-12000',
    name: "12,000 Maple Leaf's Pack",
    baseShards: 12000,
    bonusShards: 0,
    totalShards: 12000,
    basePriceUsd: 65.5,
    description: 'Maximum value tier for collectors, gifting, and upcoming store launches.',
    pricingStatus: 'configurable_pending_provider',
  },
];

export const MAPLE_PLUS_PLANS: MaplePlusPlan[] = [
  {
    id: '3m',
    label: '3 Months',
    months: 3,
    monthlyPriceUsd: 5.99,
    totalPriceUsd: 17.97,
  },
  {
    id: '6m',
    label: '6 Months',
    months: 6,
    monthlyPriceUsd: 5.39,
    totalPriceUsd: 32.34,
    discountBadge: '-10%',
  },
  {
    id: '12m',
    label: '12 Months',
    months: 12,
    monthlyPriceUsd: 3.99,
    totalPriceUsd: 47.88,
    discountBadge: '-33%',
    popular: true,
  },
];

export const MAPLE_PLUS_PERKS: string[] = [
  'Special Icon',
  'Discount in store',
  'Weekly special emotes (free)',
  'Rank in discord',
  'Special Maple+ Cosmetics (free)',
  'Early Access to new features',
];
