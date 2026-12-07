import {Cpu, Monitor} from 'lucide-react';
import {motion, useInView} from 'motion/react';
import {ComponentType, useCallback, useEffect, useRef, useState} from 'react';
import {
  MapleClientMark,
  FeatherClientMark,
  LunarClientMark,
  OptiFineClientMark,
} from './ClientLogos';
import {Reveal} from './Reveal';
import {SectionBetaTag, useSectionFlag} from './SectionBetaTag';

type CompetitorId = 'lunar' | 'feather' | 'optifine';

interface CompetitorData {
  id: CompetitorId;
  name: string;
  cirrusFps: number;
  competitorFps: number;
  mark: ComponentType<{size?: 'sm' | 'lg'; className?: string}>;
}

const COMPETITORS: CompetitorData[] = [
  {
    id: 'lunar',
    name: 'Lunar Client',
    cirrusFps: 910,
    competitorFps: 476,
    mark: LunarClientMark,
  },
  {
    id: 'feather',
    name: 'Feather Client',
    cirrusFps: 910,
    competitorFps: 560,
    mark: FeatherClientMark,
  },
  {
    id: 'optifine',
    name: 'OptiFine',
    cirrusFps: 910,
    competitorFps: 385,
    mark: OptiFineClientMark,
  },
];

interface RigBenchmark {
  id: string;
  tierLabel: string;
  cirrusFps: number;
  otherFps: number;
  maxFps: number;
  otherName: string;
  otherMark: ComponentType<{size?: 'sm' | 'lg'; className?: string}>;
  cpu: string;
  gpu: string;
}

const RIG_BENCHMARKS: RigBenchmark[] = [
  {
    id: 'optifine-desktop',
    tierLabel: 'Desktop GPU Test',
    cirrusFps: 800,
    otherFps: 530,
    maxFps: 900,
    otherName: 'OptiFine',
    otherMark: OptiFineClientMark,
    cpu: 'AMD Ryzen 7 2700X',
    gpu: 'AMD Radeon RX 580',
  },
  {
    id: 'lunar-ultrabook',
    tierLabel: 'Modern Ultrabook',
    cirrusFps: 280,
    otherFps: 200,
    maxFps: 340,
    otherName: 'Lunar Client',
    otherMark: LunarClientMark,
    cpu: 'Intel Core Ultra 7 155H',
    gpu: 'Integrated Intel Arc',
  },
  {
    id: 'feather-competitive',
    tierLabel: 'Competitive Rig',
    cirrusFps: 690,
    otherFps: 465,
    maxFps: 760,
    otherName: 'Feather Client',
    otherMark: FeatherClientMark,
    cpu: 'Intel Core i5-13600K',
    gpu: 'NVIDIA RTX 3060',
  },
  {
    id: 'lunar-budget',
    tierLabel: 'Budget APU Laptop',
    cirrusFps: 230,
    otherFps: 100,
    maxFps: 260,
    otherName: 'Lunar Client',
    otherMark: LunarClientMark,
    cpu: 'AMD Ryzen 5 3500U',
    gpu: 'AMD Radeon Vega 8',
  },
  {
    id: 'feather-laptop',
    tierLabel: 'Gaming Laptop',
    cirrusFps: 440,
    otherFps: 285,
    maxFps: 500,
    otherName: 'Feather Client',
    otherMark: FeatherClientMark,
    cpu: 'AMD Ryzen 7 6800H',
    gpu: 'NVIDIA RTX 3050 Mobile',
  },
  {
    id: 'optifine-entry',
    tierLabel: 'Entry Desktop',
    cirrusFps: 345,
    otherFps: 180,
    maxFps: 400,
    otherName: 'OptiFine',
    otherMark: OptiFineClientMark,
    cpu: 'Intel Core i3-12100F',
    gpu: 'AMD Radeon RX 6500 XT',
  },
];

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
  const [displayValue, setDisplayValue] = useState(0);
  const completedRef = useRef(false);

  useEffect(() => {
    completedRef.current = false;

    if (!active) {
      setDisplayValue(0);
      return;
    }

    let rafId = 0;
    const start = performance.now();

    const step = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 4);
      setDisplayValue(Math.round(value * eased));

      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        setDisplayValue(value);
        if (!completedRef.current) {
          completedRef.current = true;
          onComplete?.();
        }
      }
    };

    setDisplayValue(0);
    rafId = requestAnimationFrame(step);

    return () => cancelAnimationFrame(rafId);
  }, [value, active, triggerKey, durationMs, onComplete]);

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

function BenchmarkCard({rig, idx}: {rig: RigBenchmark; idx: number}) {
  const cardRef = useRef<HTMLElement>(null);
  const inView = useInView(cardRef, {once: false, amount: 0.18});
  const delayClass = FLOAT_DELAYS[idx % FLOAT_DELAYS.length];

  const OtherLogo = rig.otherMark;
  const cirrusPct = Math.min(100, Math.round((rig.cirrusFps / rig.maxFps) * 100));
  const otherPct = Math.min(100, Math.round((rig.otherFps / rig.maxFps) * 100));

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
        <span className="text-[11px] font-semibold text-[#E25303] dark:text-emerald-300">
          +{Math.round(((rig.cirrusFps - rig.otherFps) / rig.otherFps) * 100)}% more FPS
        </span>
      </div>

      <div className="mt-4 space-y-3">
        {/* Maple Bar + 0->Max Counter */}
        <div className="flex items-center gap-3">
          <MapleClientMark size="sm" />
          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/[0.08]">
            <motion.div
              initial={{width: 0}}
              animate={inView ? {width: `${cirrusPct}%`} : {width: 0}}
              transition={{duration: 1.4, ease: [0.16, 1, 0.3, 1]}}
              className="h-full rounded-full bg-[#E25303] dark:bg-gradient-to-r dark:from-[#FF7A2F] dark:to-amber-400"
            />
          </div>
          <span className="w-16 text-right font-mono text-xs font-semibold tabular-nums text-slate-950 dark:text-amber-200">
            <AnimatedFpsNumber value={rig.cirrusFps} active={inView} durationMs={1400} />
          </span>
        </div>

        {/* Competitor Bar + 0->Max Counter */}
        <div className="flex items-center gap-3">
          <OtherLogo size="sm" />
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
      </div>
    </motion.article>
    </div>
  );
}

export function PerformanceSection() {
  const {isVisible} = useSectionFlag('section_performance');
  const [selectedId, setSelectedId] = useState<CompetitorId>('lunar');
  const showdownRef = useRef<HTMLDivElement>(null);
  const showdownInView = useInView(showdownRef, {once: false, amount: 0.18});
  const advanceTimerRef = useRef<number | null>(null);

  const scheduleNextClient = useCallback(() => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
    }
    advanceTimerRef.current = window.setTimeout(() => {
      setSelectedId((prev) => {
        const currentIdx = COMPETITORS.findIndex((c) => c.id === prev);
        const nextIdx = (currentIdx + 1) % COMPETITORS.length;
        return COMPETITORS[nextIdx].id;
      });
    }, 1450);
  }, []);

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

  const active = COMPETITORS.find((item) => item.id === selectedId) ?? COMPETITORS[0];
  const CompetitorMark = active.mark;
  const gainPct = Math.round(((active.cirrusFps - active.competitorFps) / active.competitorFps) * 100);

  if (!isVisible) return null;

  return (
    <section id="performance" className="relative py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="mx-auto max-w-2xl text-center">
            <div className="mb-2 flex justify-center">
              <SectionBetaTag flagKey="section_performance" />
            </div>
            <h2 className="font-display text-4xl font-light tracking-tight text-slate-900 sm:text-5xl text-balance dark:text-white">
              Simply Insane{' '}
              <span className="font-extrabold text-slate-950 dark:text-white">Performance</span>
            </h2>
            <p className="mt-4 text-base leading-relaxed text-slate-600 sm:text-lg dark:text-[#D2CCC6]">
              Maple Client removes bloated background hooks and always delivers higher FPS than
              competing clients across desktops and laptops — achieving up to{' '}
              <span className="font-semibold text-[#E25303] dark:text-[#F09A5A]">
                +{gainPct}% more FPS
              </span>{' '}
              than {active.name}.
            </p>
          </div>
        </Reveal>

        {/* Big Head-to-Head Logo & Auto-Cycling 0->Max FPS Showdown */}
        <div
          ref={showdownRef}
          className="mt-12 flex flex-col items-center justify-center gap-8 sm:flex-row sm:gap-16"
        >
          <motion.div
            key={`maple-${selectedId}-${showdownInView ? 'in' : 'out'}`}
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
                value={active.cirrusFps}
                prefix="~"
                active={showdownInView}
                triggerKey={`c-${selectedId}`}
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
            key={`comp-${selectedId}-${showdownInView ? 'in' : 'out'}`}
            initial={{opacity: 0, scale: 0.85, y: 18}}
            animate={showdownInView ? {opacity: 1, scale: 1, y: 0} : {opacity: 0, scale: 0.9, y: 12}}
            transition={{duration: 0.45, delay: 0.08, ease: [0.16, 1, 0.3, 1]}}
            className="flex flex-col items-center text-center"
          >
            <div className="cirrus-float cirrus-float-delay-2">
              <CompetitorMark size="lg" />
            </div>
            <div className="mt-4 font-display text-2xl font-extrabold tracking-tight tabular-nums text-[#E25303] dark:text-[#FF9E66] sm:text-3xl">
              <AnimatedFpsNumber
                value={active.competitorFps}
                prefix="~"
                active={showdownInView}
                triggerKey={`o-${selectedId}`}
                durationMs={1400}
              />
            </div>
            <div className="mt-1 text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
              {active.name}
            </div>
          </motion.div>
        </div>

        <p className="mt-6 text-center text-xs text-slate-500 dark:text-[#A5A09B]">
          Internal 1080p benchmark at 12 render distance (Minecraft 1.21.1, Fast Graphics).
          Maple Client consistently leads in frame rate and stability across all hardware tiers.
        </p>

        {/* Per-card individual scroll triggers showing both client icons and 0->max FPS raising */}
        <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {RIG_BENCHMARKS.map((rig, idx) => (
            <BenchmarkCard key={rig.id} rig={rig} idx={idx} />
          ))}
        </div>
      </div>
    </section>
  );
}
