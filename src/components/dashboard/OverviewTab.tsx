import type {DashboardTab} from '../../lib/router';

interface OverviewTabProps {
  onNavigateDashboardTab: (tab: DashboardTab) => void;
  onDataMutated: () => void;
}

interface EmptyWidgetProps {
  title: string;
  className?: string;
  minHeightClassName?: string;
}

function EmptyWidget({
  title,
  className = '',
  minHeightClassName = 'min-h-[156px]',
}: EmptyWidgetProps) {
  return (
    <section
      aria-label={title}
      className={`flex flex-col rounded-2xl border border-[#E25303]/14 bg-white p-5 shadow-xs dark:border-[#302A27] dark:bg-[#19191D] ${minHeightClassName} ${className}`}
    >
      <h3 className="text-xs font-bold tracking-wide text-slate-500 uppercase dark:text-[#A5A09B]">
        {title}
      </h3>
      <div className="mt-3 flex-1 rounded-xl border border-dashed border-slate-900/10 dark:border-white/10" />
    </section>
  );
}

export function OverviewTab(_props: OverviewTabProps) {
  return (
    <div className="flex flex-col gap-5">
      {/* Row 1: Player Profile | Total Playtime | Maple Shards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-12">
        <EmptyWidget title="Player Profile" className="lg:col-span-6" />
        <EmptyWidget title="Total Playtime" className="lg:col-span-3" />
        <EmptyWidget title="Maple Shards" className="lg:col-span-3" />
      </div>

      {/* Row 2: Streak Counter | Streak Rewards | Skins */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <EmptyWidget title="Streak Counter" className="lg:col-span-4" minHeightClassName="min-h-[190px]" />
        <EmptyWidget title="Streak Rewards" className="lg:col-span-4" minHeightClassName="min-h-[190px]" />
        <EmptyWidget title="Skins" className="lg:col-span-4" minHeightClassName="min-h-[190px]" />
      </div>

      {/* Row 3: Cosmetics */}
      <EmptyWidget title="Cosmetics" minHeightClassName="min-h-[210px]" />

      {/* Row 4: Recent Activities | Notifications */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <EmptyWidget title="Recent Activities" minHeightClassName="min-h-[220px]" />
        <EmptyWidget title="Notifications" minHeightClassName="min-h-[220px]" />
      </div>
    </div>
  );
}
