import {BadgeCheck, Cpu, Gauge, Monitor} from 'lucide-react';
import {motion, useInView} from 'motion/react';
import {useCallback, useEffect, useRef, useState} from 'react';
import {
  computeBarPercent,
  computeFpsGainPercent,
  type CompetitorLogoKey,
  type FpsCompetitorEntry,
  type FpsRigBenchmarkEntry,
} from '../../shared/homepageConfig';
import {useHomepageConfig} from '../context/HomepageConfigContext';
import {
  FeatherClientMark,
  LunarClientMark,
  MapleClientMark,
  OptiFineClientMark,
} from './ClientLogos';
import {Reveal} from './Reveal';

function CompetitorBadge({
  logoKey,
  name,
  size = 'sm',
}: {
  logoKey: CompetitorLogoKey;
  name: string;
  size?: 'sm' | 'lg';
}) {
  if (logoKey === 'lunar') return <LunarClientMark size={size} />;
  if (logoKey === 'feather') return <FeatherClientMark size={size} />;
  if (logoKey === 'optifine') return <OptiFineClientMark size={size} />;
  const initials = name.trim().slice(0, 2).toUpperCase() || 'MC';
  const dim = size === 'lg' ? 'h-24 w-24 text-2xl sm:h-28 sm:w-28' : 'h-8 w-8 text-[11px]';
  return (
    <div
      className={`inline-flex shrink-0 items-center justify-center rounded-xl border border-slate-900/10 bg-slate-100 font-display font-extrabold text-slate-700 dark:border-white/15 dark:bg-white/[0.08] dark:text-white ${dim}`}
    >
      {initials}
    </div>
  );
}

function AnimatedFpsNumber({
  value,
  prefix = '',
  suffix = ' FPS',
  active,
  triggerKey,
  durationMs = 1400,
  onComplete,
}: {
  value: number;
  prefix?: string;
  suffix?: string;
  active: boolean;
  triggerKey?: string;
  durationMs?: number;
  onComplete?: () => void;
}) {
  const safeTarget = Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
  const [displayValue, setDisplayValue] = useState(safeTarget);
  const completedRef = useRef(false);

  useEffect(() => {
    completedRef.current = false;

    if (!active || safeTarget <= 0) {
      setDisplayValue(safeTarget);
      return;
    }

    let rafId = 0;
    const start = performance.now();

    const step = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 4);
      setDisplayValue(Math.round(safeTarget * eased));

      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        setDisplayValue(safeTarget);
        if (!completedRef.current) {
          completedRef.current = true;
          onComplete?.();
        }
      }
    };

    setDisplayValue(0);
    rafId = requestAnimationFrame(step);

    return () => cancelAnimationFrame(rafId);
  }, [safeTarget, active, triggerKey, durationMs, onComplete]);

  return (
    <>
      {prefix}
      {displayValue.toLocaleString()}
      {suffix}
    </>
  );
}

const FLOAT_DELAYS = [
  'cirrus-float-delay-1',
  'cirrus-float-delay-2',
  'cirrus-float-delay-3',
  'cirrus-float-delay-4',
  'cirrus-float-delay-5',
] as const;

function BenchmarkCard({rig, idx}: {rig: FpsRigBenchmarkEntry; idx: number}) {
  const cardRef = useRef<HTMLElement>(null);
  const inView = useInView(cardRef, {once: false, amount: 0.18});
  const delayClass = FLOAT_DELAYS[idx % FLOAT_DELAYS.length];

  const maxScale = Math.max(rig.maxFps, rig.mapleFps, rig.otherFps, 1);
  const maplePct = computeBarPercent(rig.mapleFps, maxScale);
  const otherPct = computeBarPercent(rig.otherFps, maxScale);
  const gainPct = computeFpsGainPercent(rig.mapleFps, rig.otherFps);

  return (
    <div className={`cirrus-float-soft ${delayClass} h-full`}>
      <motion.article
        ref={cardRef}
        initial={{opacity: 0, y: 20, scale: 0.97}}
        animate={inView ? {opacity: 1, y: 0, scale: 1} : {opacity: 0.35, y: 14, scale: 0.98}}
        transition={{
          duration: 0.42,
          delay: (idx % 3) * 0.06,
          ease: [0.16, 1, 0.3, 1],
        }}
        whileHover={{y: -4}}
        className="h-full rounded-2xl border border-[#E25303]/15 bg-white/90 p-5 shadow-[0_14px_34px_rgba(15,23,42,0.06)] backdrop-blur-md transition-colors hover:border-[#E25303]/45 dark:border-[#E47735]/22 dark:bg-gradient-to-br dark:from-[#291307]/95 dark:to-[#180A05]/95 dark:shadow-[0_14px_34px_rgba(0,0,0,0.48)] dark:hover:border-amber-400/45"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-display text-sm font-bold text-slate-950 dark:text-white">
            {rig.tierLabel}{' '}
            <span className="text-xs font-medium text-slate-500 dark:text-[#A5A09B]">
              · vs {rig.otherName}
            </span>
          </span>
          {gainPct !== null && (
            <span className="text-[11px] font-semibold text-[#E25303] dark:text-emerald-300">
              {gainPct >= 0 ? `+${gainPct}%` : `${gainPct}%`} FPS
            </span>
          )}
        </div>

        <div className="mt-4 space-y-3">
          <div className="flex items-center gap-3">
            <MapleClientMark size="sm" />
            <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/[0.08]">
              <motion.div
                initial={{width: 0}}
                animate={inView ? {width: `${maplePct}%`} : {width: 0}}
                transition={{duration: 1.4, ease: [0.16, 1, 0.3, 1]}}
                className="h-full rounded-full bg-[#E25303] dark:bg-gradient-to-r dark:from-[#FF7A2F] dark:to-amber-400"
              />
            </div>
            <span className="w-16 text-right font-mono text-xs font-semibold tabular-nums text-slate-950 dark:text-amber-200">
              <AnimatedFpsNumber value={rig.mapleFps} active={inView} durationMs={1400} />
            </span>
          </div>

          <div className="flex items-center gap-3">
            <CompetitorBadge logoKey={rig.logoKey} name={rig.otherName} size="sm" />
            <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/[0.08]">
              <motion.div
                initial={{width: 0}}
                animate={inView ? {width: `${otherPct}%`} : {width: 0}}
                transition={{duration: 1.4, delay: 0.08, ease: [0.16, 1, 0.3, 1]}}
                className="h-full rounded-full bg-slate-400 dark:bg-[#9C6B53]/55"
              />
            </div>
            <span className="w-16 text-right font-mono text-xs font-medium tabular-nums text-slate-600 dark:text-[#A5A09B]">
              <AnimatedFpsNumber value={rig.otherFps} active={inView} durationMs={1400} />
            </span>
          </div>
        </div>

        <div className="mt-5 space-y-1.5 border-t border-slate-900/[0.06] pt-3.5 text-xs text-slate-600 dark:border-white/[0.08] dark:text-[#D2CCC6]">
          <div className="flex items-center gap-2">
            <Cpu className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-amber-300" aria-hidden="true" />
            <span className="truncate">{rig.cpu}</span>
          </div>
          <div className="flex items-center gap-2">
            <Monitor className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-[#F09A5A]" aria-hidden="true" />
            <span className="truncate">{rig.gpu}</span>
          </div>
          {(rig.verifiedFromFeedback || rig.sourceLabel) && (
            <div className="flex items-center gap-1.5 pt-1 text-[11px] font-medium text-[#E25303] dark:text-[#F09A5A]">
              <BadgeCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{rig.sourceLabel ?? 'Verified Player Feedback'}</span>
            </div>
          )}
        </div>
      </motion.article>
    </div>
  );
}

export function PerformanceSection() {
  const {config} = useHomepageConfig();
  const competitors: FpsCompetitorEntry[] = config.fpsCompetitors;
  const rigBenchmarks: FpsRigBenchmarkEntry[] = config.fpsRigBenchmarks;

  const [selectedId, setSelectedId] = useState<string>('');
  const showdownRef = useRef<HTMLDivElement>(null);
  const showdownInView = useInView(showdownRef, {once: false, amount: 0.18});
  const advanceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (competitors.length === 0) {
      setSelectedId('');
      return;
    }
    if (!competitors.some((c) => c.id === selectedId)) {
      setSelectedId(competitors[0].id);
    }
  }, [competitors, selectedId]);

  const scheduleNextClient = useCallback(() => {
    if (competitors.length < 2) return;
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
    }
    advanceTimerRef.current = window.setTimeout(() => {
      setSelectedId((prev) => {
        const currentIdx = competitors.findIndex((c) => c.id === prev);
        const nextIdx = (currentIdx + 1) % competitors.length;
        return competitors[nextIdx].id;
      });
    }, 1450);
  }, [competitors]);

  useEffect(() => {
    if (!showdownInView && advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    return () => {
      if (advanceTimerRef.current !== null) {
        window.clearTimeout(advanceTimerRef.current);
      }
    };
  }, [showdownInView]);

  if (!config.visibility.showFpsComparison) {
    return null;
  }

  const active = competitors.find((item) => item.id === selectedId) ?? competitors[0] ?? null;
  const gainPct = active ? computeFpsGainPercent(active.mapleFps, active.competitorFps) : null;
  const isEmpty = competitors.length === 0 && rigBenchmarks.length === 0;

  return (
    <section id="performance" className="relative py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="font-display text-4xl font-light tracking-tight text-slate-900 sm:text-5xl text-balance dark:text-white">
              {config.copy.fpsTitlePrefix}{' '}
              <span className="font-extrabold text-slate-950 dark:text-white">
                {config.copy.fpsTitleHighlight}
              </span>
            </h2>
            <p className="mt-4 text-base leading-relaxed text-slate-600 sm:text-lg dark:text-[#D2CCC6]">
              {config.copy.fpsSubtitle}
              {active && gainPct !== null && (
                <>
                  {' '}
                  Currently comparing{' '}
                  <span className="font-semibold text-[#E25303] dark:text-[#F09A5A]">
                    {gainPct >= 0 ? `+${gainPct}%` : `${gainPct}%`} FPS
                  </span>{' '}
                  versus {active.name}.
                </>
              )}
            </p>
          </div>
        </Reveal>

        {isEmpty ? (
          <div className="mx-auto mt-12 flex max-w-xl flex-col items-center justify-center rounded-2xl border border-dashed border-slate-900/15 bg-white/40 px-6 py-12 text-center dark:border-white/[0.12] dark:bg-white/[0.02]">
            <Gauge className="h-8 w-8 text-[#E25303]/70 dark:text-[#F09A5A]/70" aria-hidden="true" />
            <p className="mt-3 font-display text-base font-bold text-slate-900 dark:text-white">
              Benchmark data coming soon
            </p>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-[#A5A09B]">
              Client comparisons will appear here once verified benchmarks are collected from player feedback.
            </p>
          </div>
        ) : (
          <>
            {active && (
              <div
                ref={showdownRef}
                className="mt-12 flex flex-col items-center justify-center gap-8 sm:flex-row sm:gap-16"
              >
                <motion.div
                  key={`maple-${active.id}-${showdownInView ? 'in' : 'out'}`}
                  initial={{opacity: 0, scale: 0.85, y: 18}}
                  animate={showdownInView ? {opacity: 1, scale: 1, y: 0} : {opacity: 0, scale: 0.9, y: 12}}
                  transition={{duration: 0.45, ease: [0.16, 1, 0.3, 1]}}
                  className="flex flex-col items-center text-center"
                >
                  <div className="cirrus-float">
                    <MapleClientMark size="lg" />
                  </div>
                  <div className="mt-4 font-display text-2xl font-extrabold tracking-tight tabular-nums text-slate-950 sm:text-3xl dark:text-white">
                    <AnimatedFpsNumber
                      value={active.mapleFps}
                      prefix="~"
                      active={showdownInView}
                      triggerKey={`c-${active.id}`}
                      durationMs={1400}
                      onComplete={scheduleNextClient}
                    />
                  </div>
                  <div className="mt-1 text-xs font-semibold text-slate-950 dark:text-white">
                    Maple Client
                  </div>
                </motion.div>

                <div className="font-display text-2xl font-extrabold tracking-wider text-slate-900 uppercase sm:text-3xl dark:text-white">
                  VS
                </div>

                <motion.div
                  key={`comp-${active.id}-${showdownInView ? 'in' : 'out'}`}
                  initial={{opacity: 0, scale: 0.85, y: 18}}
                  animate={showdownInView ? {opacity: 1, scale: 1, y: 0} : {opacity: 0, scale: 0.9, y: 12}}
                  transition={{duration: 0.45, delay: 0.08, ease: [0.16, 1, 0.3, 1]}}
                  className="flex flex-col items-center text-center"
                >
                  <div className="cirrus-float cirrus-float-delay-2">
                    <CompetitorBadge logoKey={active.logoKey} name={active.name} size="lg" />
                  </div>
                  <div className="mt-4 font-display text-2xl font-extrabold tracking-tight tabular-nums text-[#E25303] dark:text-[#FF9E66] sm:text-3xl">
                    <AnimatedFpsNumber
                      value={active.competitorFps}
                      prefix="~"
                      active={showdownInView}
                      triggerKey={`o-${active.id}`}
                      durationMs={1400}
                    />
                  </div>
                  <div className="mt-1 text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                    {active.name}
                  </div>
                </motion.div>
              </div>
            )}

            <p className="mt-6 text-center text-xs text-slate-500 dark:text-[#A5A09B]">
              {config.copy.fpsFootnote}
            </p>

            {rigBenchmarks.length > 0 && (
              <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                {rigBenchmarks.map((rig, idx) => (
                  <BenchmarkCard key={rig.id} rig={rig} idx={idx} />
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
