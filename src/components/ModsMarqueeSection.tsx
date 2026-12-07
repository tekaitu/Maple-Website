import {Reveal} from './Reveal';
import {SectionBetaTag, useSectionFlag} from './SectionBetaTag';

interface MarqueeMod {
  id: string;
  name: string;
  bundled: boolean;
  iconSrc: string;
}

const TOP_ROW_MODS: MarqueeMod[] = [
  {id: 'sodium', name: 'Sodium', bundled: true, iconSrc: '/assets/mods/sodium.webp'},
  {
    id: 'ferritecore',
    name: 'FerriteCore',
    bundled: true,
    iconSrc: '/assets/mods/ferritecore.webp',
  },
  {
    id: 'controlify',
    name: 'Controlify (Controller)',
    bundled: false,
    iconSrc: '/assets/mods/controlify.webp',
  },
  {
    id: 'voice-chat',
    name: 'Simple Voice Chat',
    bundled: true,
    iconSrc: '/assets/mods/simple-voice-chat.png',
  },
  {id: 'lithium', name: 'Lithium', bundled: true, iconSrc: '/assets/mods/lithium.webp'},
  {id: 'zoomify', name: 'Zoomify', bundled: true, iconSrc: '/assets/mods/zoomify.webp'},
  {
    id: 'entity-culling',
    name: 'EntityCulling',
    bundled: true,
    iconSrc: '/assets/mods/entityculling.webp',
  },
  {
    id: 'immediatelyfast',
    name: 'ImmediatelyFast',
    bundled: true,
    iconSrc: '/assets/mods/immediatelyfast.webp',
  },
];

const BOTTOM_ROW_MODS: MarqueeMod[] = [
  {
    id: 'spark',
    name: 'spark Profiler',
    bundled: true,
    iconSrc: '/assets/mods/spark.webp',
  },
  {
    id: 'moreculling',
    name: 'MoreCulling',
    bundled: true,
    iconSrc: '/assets/mods/moreculling.webp',
  },
  {
    id: 'c2me',
    name: 'C2ME (Chunk Engine)',
    bundled: true,
    iconSrc: '/assets/mods/c2me.webp',
  },
  {
    id: 'modernfix',
    name: 'ModernFix',
    bundled: true,
    iconSrc: '/assets/mods/modernfix.webp',
  },
  {
    id: 'respackopts',
    name: 'Respackopts',
    bundled: true,
    iconSrc: '/assets/mods/respackopts.webp',
  },
  {
    id: 'iris',
    name: 'Iris Shaders',
    bundled: false,
    iconSrc: '/assets/mods/iris.webp',
  },
  {
    id: 'dynamic-fps',
    name: 'Dynamic FPS',
    bundled: true,
    iconSrc: '/assets/mods/dynamic-fps.webp',
  },
  {
    id: 'reeses-sodium',
    name: "Reese's Sodium Options",
    bundled: true,
    iconSrc: '/assets/mods/reeses-sodium-options.png',
  },
  {
    id: 'no-chat-reports',
    name: 'No Chat Reports',
    bundled: false,
    iconSrc: '/assets/mods/no-chat-reports.png',
  },
  {
    id: 'modmenu',
    name: 'Mod Menu',
    bundled: true,
    iconSrc: '/assets/mods/modmenu.png',
  },
];

const FLOAT_DELAYS = [
  'cirrus-float-delay-1',
  'cirrus-float-delay-2',
  'cirrus-float-delay-3',
  'cirrus-float-delay-4',
  'cirrus-float-delay-5',
] as const;

function MarqueeCard({mod, index}: {mod: MarqueeMod; index: number}) {
  const delayClass = FLOAT_DELAYS[index % FLOAT_DELAYS.length];
  return (
    <div className={`cirrus-float-soft ${delayClass} shrink-0 pr-4`}>
      <div className="relative flex w-56 flex-col overflow-hidden rounded-2xl border border-[#E25303]/15 bg-white/90 shadow-[0_12px_30px_rgba(15,23,42,0.06)] backdrop-blur-md transition-transform duration-200 hover:-translate-y-1 sm:w-64 dark:border-[#E47735]/22 dark:bg-gradient-to-br dark:from-[#291307]/92 dark:to-[#180A05]/95 dark:shadow-[0_12px_30px_rgba(0,0,0,0.48)]">
        <span
          aria-hidden="true"
          className={`absolute top-3 right-3 h-2 w-2 rounded-full ${
            mod.bundled
              ? 'bg-[#E25303] dark:bg-emerald-400 dark:shadow-[0_0_8px_rgba(52,211,153,0.6)]'
              : 'bg-slate-300 dark:bg-amber-300/75'
          }`}
        />
        <div className="flex h-24 items-center justify-center p-4">
          <img
            src={mod.iconSrc}
            alt={`${mod.name} mod icon`}
            loading="lazy"
            className="h-14 w-14 rounded-xl object-contain shadow-sm select-none"
            draggable={false}
          />
        </div>
        <div
          className={`flex min-h-[42px] items-center justify-center px-3 py-2 text-center text-xs font-semibold ${
            mod.bundled
              ? 'bg-[#E25303] text-white dark:bg-gradient-to-r dark:from-[#D44E04] dark:to-[#EA6A1A] dark:text-white'
              : 'bg-[#FFF3EC] text-slate-800 dark:bg-[#331708] dark:text-[#FFD7BE]'
          }`}
        >
          <span className="line-clamp-2 leading-tight">{mod.name}</span>
        </div>
      </div>
    </div>
  );
}

export function ModsMarqueeSection() {
  const {isVisible} = useSectionFlag('section_mods');
  if (!isVisible) return null;

  return (
    <section id="mods" className="relative overflow-hidden py-18 sm:py-24">
      <div className="mx-auto max-w-3xl px-4 text-center sm:px-6">
        <Reveal>
          <div className="mb-2 flex justify-center">
            <SectionBetaTag flagKey="section_mods" />
          </div>
          <p className="font-display text-base leading-relaxed font-medium text-slate-700 sm:text-lg dark:text-[#D2CCC6]">
            We constantly research and integrate the fastest performance and PvP mods across{' '}
            <span className="font-bold text-slate-950 dark:text-white">
              all Minecraft versions
            </span>
            . Drop in your own Fabric mods and configure everything cleanly inside{' '}
            <span className="font-bold text-slate-950 dark:text-white">Maple Client</span>.
          </p>
        </Reveal>
      </div>

      {/* Horizontal continuous streams: Top moves Left-to-Right, Bottom moves Right-to-Left */}
      <div className="cirrus-marquee-group relative mt-12 space-y-5 overflow-hidden py-4 [mask-image:linear-gradient(to_right,transparent,black_6%,black_94%,transparent)]">
        {/* Top Row: Left -> Right */}
        <div className="cirrus-marquee-track-ltr flex w-max">
          {[...TOP_ROW_MODS, ...TOP_ROW_MODS].map((mod, index) => (
            <MarqueeCard key={`ltr-${mod.id}-${index}`} mod={mod} index={index} />
          ))}
        </div>

        {/* Bottom Row: Right -> Left */}
        <div className="cirrus-marquee-track-rtl flex w-max">
          {[...BOTTOM_ROW_MODS, ...BOTTOM_ROW_MODS].map((mod, index) => (
            <MarqueeCard key={`rtl-${mod.id}-${index}`} mod={mod} index={index} />
          ))}
        </div>
      </div>
    </section>
  );
}
