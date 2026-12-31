import {usePlatform} from '../context/PlatformContext';
import {
  DEFAULT_STORE_BAR_CATEGORIES,
  StoreCategoryBar,
} from '../components/store/StoreCategoryBar';

export function MaplePlusPage() {
  const {navigate, navigateStore} = usePlatform();

  return (
    <section
      aria-label="Maple+"
      className="min-h-[calc(100vh-8rem)] w-full pb-14"
    >
      <div className="border-b border-slate-900/[0.08] bg-gradient-to-br from-[#FFF3EC] via-[#FFF8F4] to-[#FFE6D8]/80 dark:border-white/[0.08] dark:bg-gradient-to-br dark:from-[#161210] dark:via-[#141416] dark:to-[#0D0D0F]">
        <div className="w-full px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <StoreCategoryBar
            activeCategory="all"
            isMaplePlusActive
            categories={DEFAULT_STORE_BAR_CATEGORIES}
            onSelectCategory={(category) => navigateStore(category)}
            onOpenMaplePlus={() => navigate('maple_plus')}
            onOpenShards={() => navigate('shards')}
          />
        </div>
      </div>

      {/* Empty Maple+ section — awaiting design instructions */}
      <div
        aria-label="Maple+ section"
        className="min-h-[58vh] w-full px-4 py-10 sm:px-6 lg:px-8"
      />
    </section>
  );
}
