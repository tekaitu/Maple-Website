import {
  Award,
  Backpack,
  ChevronDown,
  Crown,
  Feather,
  Flag,
  Layers,
  PawPrint,
  Shirt,
  Sparkles,
  Star,
  Tag,
} from 'lucide-react';
import {
  type CSSProperties,
  type ComponentType,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {createPortal} from 'react-dom';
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
  all: 'All',
  cloaks: 'Cloak',
  wings: 'Wings',
  hats: 'Headwear',
  back_items: 'Back Items',
  nametags: 'Nametags',
  pets: 'Pets',
  other: 'Custom',
  badges: 'Badges',
  bundles: 'Bundles',
};

export const DEFAULT_STORE_BAR_CATEGORIES: StoreCategoryBarItem[] = [
  {id: 'wings', label: STORE_CATEGORY_BAR_LABELS.wings, title: COSMETIC_CATEGORY_LABELS.wings},
  {id: 'cloaks', label: STORE_CATEGORY_BAR_LABELS.cloaks, title: COSMETIC_CATEGORY_LABELS.cloaks},
  {id: 'pets', label: STORE_CATEGORY_BAR_LABELS.pets, title: COSMETIC_CATEGORY_LABELS.pets},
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
  {id: 'badges', label: STORE_CATEGORY_BAR_LABELS.badges, title: 'Badges'},
  {id: 'bundles', label: STORE_CATEGORY_BAR_LABELS.bundles, title: 'Bundles'},
];

const PRIMARY_ORDER: StoreCategorySlug[] = ['wings', 'cloaks', 'pets'];
const ACCESSORY_SLUGS = new Set<StoreCategorySlug>([
  'hats',
  'back_items',
  'nametags',
  'badges',
  'other',
]);

const GROUP_SHELL_CLASS =
  'flex shrink-0 items-center gap-1 rounded-2xl border border-slate-900/[0.11] bg-white/[0.94] p-1 shadow-[0_8px_24px_rgba(15,23,42,0.06),inset_0_1px_0_rgba(255,255,255,0.95)] backdrop-blur-xl dark:border-white/[0.12] dark:bg-[#141418]/[0.95] dark:shadow-[0_12px_28px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.06)]';

const ACTIVE_TAB_CLASS =
  'bg-gradient-to-b from-[#F06414] to-[#D44A02] text-white shadow-[0_6px_16px_rgba(226,83,3,0.32),inset_0_1px_0_rgba(255,255,255,0.3)] ring-1 ring-[#B83E04]/40 dark:from-[#E85B0A] dark:to-[#C14103] dark:shadow-[0_6px_18px_rgba(226,83,3,0.38),inset_0_1px_0_rgba(255,255,255,0.2)] dark:ring-[#FF8B47]/35';

const INACTIVE_TAB_CLASS =
  'text-slate-700 hover:bg-[#E25303]/[0.08] hover:text-[#B83E04] dark:text-[#C4BDB6] dark:hover:bg-white/[0.07] dark:hover:text-white';

const ACCESSORY_MENU_WIDTH = 188;
const VIEWPORT_MARGIN = 12;

export function StoreCategoryBar({
  activeCategory,
  categories,
  onSelectCategory,
  onOpenMaplePlus,
  onOpenShards,
}: StoreCategoryBarProps) {
  const isAllActive = activeCategory === 'all';
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const accessoriesTriggerRef = useRef<HTMLButtonElement | null>(null);
  const accessoriesMenuRef = useRef<HTMLDivElement | null>(null);
  const [accessoriesOpen, setAccessoriesOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<CSSProperties | null>(null);

  const {primaryItems, accessoryItems, bundlesItem} = useMemo(() => {
    const byId = new Map<StoreCategorySlug, StoreCategoryBarItem>();
    for (const item of categories) {
      if (item.id !== 'all') byId.set(item.id, item);
    }

    const primary: StoreCategoryBarItem[] = [];
    for (const slug of PRIMARY_ORDER) {
      const found = byId.get(slug);
      if (found) primary.push(found);
    }

    const accessories: StoreCategoryBarItem[] = [];
    for (const item of categories) {
      if (ACCESSORY_SLUGS.has(item.id)) accessories.push(item);
    }

    return {
      primaryItems: primary,
      accessoryItems: accessories,
      bundlesItem: byId.get('bundles') ?? null,
    };
  }, [categories]);

  const activeAccessory = accessoryItems.find((item) => item.id === activeCategory) ?? null;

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

  useLayoutEffect(() => {
    if (!accessoriesOpen) return;
    const updatePosition = () => {
      const el = accessoriesTriggerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const rawLeft = rect.left;
      const clampedLeft = Math.max(
        VIEWPORT_MARGIN,
        Math.min(rawLeft, window.innerWidth - ACCESSORY_MENU_WIDTH - VIEWPORT_MARGIN),
      );
      setMenuStyle({
        position: 'fixed',
        top: rect.bottom + 8,
        left: clampedLeft,
        width: ACCESSORY_MENU_WIDTH,
      });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [accessoriesOpen]);

  useEffect(() => {
    if (!accessoriesOpen) return;
    const onOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (accessoriesTriggerRef.current?.contains(target)) return;
      if (accessoriesMenuRef.current?.contains(target)) return;
      setAccessoriesOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAccessoriesOpen(false);
        accessoriesTriggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [accessoriesOpen]);

  const accessoriesPopover =
    accessoriesOpen && accessoryItems.length > 0 && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={accessoriesMenuRef}
            role="menu"
            aria-label="Accessories categories"
            data-maple-popover="true"
            style={
              menuStyle ?? {
                visibility: 'hidden',
                position: 'fixed',
                top: 0,
                left: 0,
                width: ACCESSORY_MENU_WIDTH,
              }
            }
            className="maple-popover-in z-[85] flex flex-col gap-0.5 rounded-2xl border border-slate-900/[0.1] bg-white/[0.97] p-1.5 text-slate-900 shadow-[0_20px_48px_rgba(15,23,42,0.16)] backdrop-blur-xl dark:border-white/[0.14] dark:bg-[#17171B]/[0.98] dark:text-[#F5F3F1] dark:shadow-[0_22px_54px_rgba(0,0,0,0.72)]"
          >
            {accessoryItems.map((cat) => {
              const Icon = CATEGORY_ICON_MAP[cat.id as Exclude<StoreCategorySlug, 'all'>];
              const active = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAccessoriesOpen(false);
                    onSelectCategory(cat.id);
                  }}
                  className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-semibold transition-colors ${
                    active
                      ? 'bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/22 dark:text-[#F09A5A]'
                      : 'text-slate-700 hover:bg-slate-900/[0.06] hover:text-slate-950 dark:text-[#DDD6CE] dark:hover:bg-white/[0.08] dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0 opacity-85" aria-hidden="true" />
                  <span>{cat.label}</span>
                </button>
              );
            })}
          </div>,
          document.body,
        )
      : null;

  return (
    <div
      ref={scrollRef}
      className="w-full overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <nav
        aria-label="Store categories"
        className="flex min-w-max items-center justify-between gap-2.5"
      >
        {/* Left spotlight group: All · Maple+ · Shards */}
        <div className={GROUP_SHELL_CLASS}>
          <button
            type="button"
            aria-current={isAllActive ? 'page' : undefined}
            onClick={() => {
              setAccessoriesOpen(false);
              onSelectCategory('all');
            }}
            className={`inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-[13px] font-semibold leading-none transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303] ${
              isAllActive ? ACTIVE_TAB_CLASS : INACTIVE_TAB_CLASS
            }`}
          >
            <Star
              className={`h-4 w-4 shrink-0 ${
                isAllActive ? 'fill-white/25 text-white' : 'text-current opacity-85'
              }`}
              aria-hidden="true"
            />
            <span>All</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAccessoriesOpen(false);
              onOpenMaplePlus();
            }}
            className="inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-[13px] font-semibold leading-none text-slate-700 transition-all hover:bg-amber-500/12 hover:text-amber-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:text-[#DDD6CE] dark:hover:bg-amber-400/14 dark:hover:text-amber-200"
          >
            <MaplePlusBadge sizeClassName="h-4 w-4 shrink-0" />
            <span>Maple+</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAccessoriesOpen(false);
              onOpenShards();
            }}
            className="inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-[13px] font-semibold leading-none text-slate-700 transition-all hover:bg-[#E25303]/[0.08] hover:text-[#B83E04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303] dark:text-[#BEB7B0] dark:hover:bg-white/[0.07] dark:hover:text-white"
          >
            <MapleShardIcon className="h-4 w-4 shrink-0" />
            <span>Shards</span>
          </button>
        </div>

        {/* Center primary categories group */}
        <div className={`${GROUP_SHELL_CLASS} flex-1 justify-around`}>
          {primaryItems.map((cat) => {
            const Icon = CATEGORY_ICON_MAP[cat.id as Exclude<StoreCategorySlug, 'all'>];
            const active = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                title={cat.title ?? cat.label}
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  setAccessoriesOpen(false);
                  onSelectCategory(cat.id);
                }}
                className={`inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-[13px] font-semibold leading-none transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303] ${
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

          {accessoryItems.length > 0 && (
            <button
              ref={accessoriesTriggerRef}
              type="button"
              aria-expanded={accessoriesOpen}
              aria-haspopup="menu"
              aria-current={activeAccessory ? 'page' : undefined}
              onClick={() => setAccessoriesOpen((prev) => !prev)}
              className={`inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-[13px] font-semibold leading-none transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303] ${
                activeAccessory ? ACTIVE_TAB_CLASS : INACTIVE_TAB_CLASS
              }`}
            >
              <Shirt
                className={`h-4 w-4 shrink-0 ${activeAccessory ? 'text-white' : 'opacity-80'}`}
                aria-hidden="true"
              />
              <span>{activeAccessory ? activeAccessory.label : 'Accessories'}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 shrink-0 opacity-75 transition-transform ${
                  accessoriesOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>
          )}
        </div>

        {/* Right group: Bundles */}
        {bundlesItem && (
          <div className={GROUP_SHELL_CLASS}>
            <button
              type="button"
              title={bundlesItem.title ?? bundlesItem.label}
              aria-current={activeCategory === 'bundles' ? 'page' : undefined}
              onClick={() => {
                setAccessoriesOpen(false);
                onSelectCategory('bundles');
              }}
              className={`inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-[13px] font-semibold leading-none transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303] ${
                activeCategory === 'bundles' ? ACTIVE_TAB_CLASS : INACTIVE_TAB_CLASS
              }`}
            >
              <Layers
                className={`h-4 w-4 shrink-0 ${
                  activeCategory === 'bundles' ? 'text-white' : 'opacity-80'
                }`}
                aria-hidden="true"
              />
              <span>{bundlesItem.label}</span>
            </button>
          </div>
        )}
      </nav>

      {accessoriesPopover}
    </div>
  );
}
