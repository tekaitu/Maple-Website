import {
  Award,
  Backpack,
  Crown,
  Feather,
  Flag,
  Layers,
  PawPrint,
  Sparkles,
  Star,
  Tag,
} from 'lucide-react';
import {useEffect, useRef, type ComponentType} from 'react';
import {COSMETIC_CATEGORY_LABELS} from '../../../shared/bbmodel';
import type {StoreCategorySlug} from '../../../shared/storeSurface';
import {MaplePlusBadge} from '../MaplePlusBadge';
import {MapleShardIcon} from '../MapleShardIcon';

export interface StoreCategoryBarItem {
  id: StoreCategorySlug;
  label: string;
  title?: string;
}

interface StoreCategoryBarProps {
  activeCategory: StoreCategorySlug;
  categories: StoreCategoryBarItem[];
  onSelectCategory: (category: StoreCategorySlug) => void;
  onOpenMaplePlus: () => void;
  onOpenShards: () => void;
}

const CATEGORY_ICON_MAP: Record<
  Exclude<StoreCategorySlug, 'all'>,
  ComponentType<{className?: string; 'aria-hidden'?: boolean | 'true' | 'false'}>
> = {
  cloaks: Flag,
  wings: Feather,
  hats: Crown,
  back_items: Backpack,
  nametags: Tag,
  pets: PawPrint,
  other: Sparkles,
  badges: Award,
  bundles: Layers,
};

export const STORE_CATEGORY_BAR_LABELS: Record<StoreCategorySlug, string> = {
  all: 'Featured',
  cloaks: 'Capes',
  wings: 'Wings',
  hats: 'Hats',
  back_items: 'Back Items',
  nametags: 'Nametags',
  pets: 'Pets',
  other: 'Custom',
  badges: 'Badges',
  bundles: 'Bundles',
};

export const DEFAULT_STORE_BAR_CATEGORIES: StoreCategoryBarItem[] = [
  {id: 'cloaks', label: STORE_CATEGORY_BAR_LABELS.cloaks, title: COSMETIC_CATEGORY_LABELS.cloaks},
  {id: 'wings', label: STORE_CATEGORY_BAR_LABELS.wings, title: COSMETIC_CATEGORY_LABELS.wings},
  {id: 'hats', label: STORE_CATEGORY_BAR_LABELS.hats, title: COSMETIC_CATEGORY_LABELS.hats},
  {
    id: 'back_items',
    label: STORE_CATEGORY_BAR_LABELS.back_items,
    title: COSMETIC_CATEGORY_LABELS.back_items,
  },
  {
    id: 'nametags',
    label: STORE_CATEGORY_BAR_LABELS.nametags,
    title: COSMETIC_CATEGORY_LABELS.nametags,
  },
  {id: 'pets', label: STORE_CATEGORY_BAR_LABELS.pets, title: COSMETIC_CATEGORY_LABELS.pets},
  {id: 'badges', label: STORE_CATEGORY_BAR_LABELS.badges, title: 'Badges'},
  {id: 'bundles', label: STORE_CATEGORY_BAR_LABELS.bundles, title: 'Bundles'},
];

const ACTIVE_TAB_CLASS =
  'bg-gradient-to-b from-[#F06414] to-[#D44A02] text-white shadow-[0_6px_16px_rgba(226,83,3,0.34),inset_0_1px_0_rgba(255,255,255,0.32)] ring-1 ring-[#B83E04]/40 dark:from-[#E85B0A] dark:to-[#C14103] dark:shadow-[0_6px_18px_rgba(226,83,3,0.4),inset_0_1px_0_rgba(255,255,255,0.22)] dark:ring-[#FF8B47]/35';

const INACTIVE_TAB_CLASS =
  'text-slate-700 hover:bg-[#E25303]/[0.08] hover:text-[#B83E04] dark:text-[#BEB7B0] dark:hover:bg-white/[0.07] dark:hover:text-white';

export function StoreCategoryBar({
  activeCategory,
  categories,
  onSelectCategory,
  onOpenMaplePlus,
  onOpenShards,
}: StoreCategoryBarProps) {
  const isFeaturedActive = activeCategory === 'all';
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>('[aria-current="page"]');
    if (!activeEl) return;
    const targetLeft = activeEl.offsetLeft - container.clientWidth / 2 + activeEl.offsetWidth / 2;
    container.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: 'smooth',
    });
  }, [activeCategory]);

  return (
    <div
      ref={scrollRef}
      className="maple-widget-snow-cap w-full overflow-x-auto rounded-2xl border border-slate-900/[0.11] bg-white/[0.94] shadow-[0_10px_28px_rgba(15,23,42,0.07),inset_0_1px_0_rgba(255,255,255,0.95)] backdrop-blur-xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden dark:border-white/[0.12] dark:bg-[#141416]/[0.95] dark:shadow-[0_14px_34px_rgba(0,0,0,0.52),inset_0_1px_0_rgba(255,255,255,0.07)]"
    >
      <nav
        aria-label="Store categories"
        className="flex min-w-max items-center justify-between gap-1 p-1.5"
      >
        {/* Left spotlight actions */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-current={isFeaturedActive ? 'page' : undefined}
            onClick={() => onSelectCategory('all')}
            className={`inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-[13px] font-semibold leading-none transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303] focus-visible:ring-offset-1 dark:focus-visible:ring-offset-[#141416] ${
              isFeaturedActive ? ACTIVE_TAB_CLASS : INACTIVE_TAB_CLASS
            }`}
          >
            <Star
              className={`h-4 w-4 shrink-0 ${
                isFeaturedActive ? 'fill-white/20 text-white' : 'text-current opacity-85'
              }`}
              aria-hidden="true"
            />
            <span>Featured</span>
          </button>

          <button
            type="button"
            onClick={onOpenMaplePlus}
            className="inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-[13px] font-semibold leading-none text-slate-700 transition-all hover:bg-amber-500/12 hover:text-amber-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-1 dark:text-[#DDD6CE] dark:hover:bg-amber-400/14 dark:hover:text-amber-200 dark:focus-visible:ring-offset-[#141416]"
          >
            <MaplePlusBadge sizeClassName="h-4 w-4 shrink-0" />
            <span>Maple+</span>
          </button>

          <button
            type="button"
            onClick={onOpenShards}
            className="inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-[13px] font-semibold leading-none text-slate-700 transition-all hover:bg-[#E25303]/[0.08] hover:text-[#B83E04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303] focus-visible:ring-offset-1 dark:text-[#BEB7B0] dark:hover:bg-white/[0.07] dark:hover:text-white dark:focus-visible:ring-offset-[#141416]"
          >
            <MapleShardIcon className="h-4 w-4 shrink-0" />
            <span>Shards</span>
          </button>
        </div>

        <span
          className="mx-1.5 h-5 w-px shrink-0 bg-slate-900/12 dark:bg-white/14"
          aria-hidden="true"
        />

        {/* Right cosmetic categories */}
        <div className="flex shrink-0 flex-1 items-center justify-around gap-0.5 sm:gap-1">
          {categories.map((cat) => {
            if (cat.id === 'all') return null;
            const Icon = CATEGORY_ICON_MAP[cat.id];
            const active = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                title={cat.title ?? cat.label}
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectCategory(cat.id)}
                className={`inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-[13px] font-semibold leading-none transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303] focus-visible:ring-offset-1 dark:focus-visible:ring-offset-[#141416] ${
                  active ? ACTIVE_TAB_CLASS : INACTIVE_TAB_CLASS
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${active ? 'text-white' : 'opacity-80'}`}
                  aria-hidden="true"
                />
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
