import {
  ArrowDownRight,
  Boxes,
  ChevronRight,
  HelpCircle,
  PanelLeftClose,
  PanelLeftOpen,
  Rocket,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  ComponentType,
  MouseEvent as ReactMouseEvent,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {useHomepageConfig} from '../context/HomepageConfigContext';
import {usePlatform} from '../context/PlatformContext';
import {DiscordIcon} from './Icons';

export interface HomepageSectionItem {
  label: string;
  hash: `#${string}`;
  icon: ComponentType<{className?: string}>;
}

/**
 * Ordered list of primary homepage sections displayed in the vertical directory.
 * Append entries here to add new sections automatically with sequential numbering.
 */
export const HOMEPAGE_SECTIONS: HomepageSectionItem[] = [
  {label: 'Mods', hash: '#mods', icon: Boxes},
  {label: 'Launcher', hash: '#launcher', icon: Rocket},
  {label: 'Features', hash: '#features', icon: SlidersHorizontal},
  {label: 'Discord', hash: '#discord', icon: DiscordIcon},
  {label: 'FAQ', hash: '#faq', icon: HelpCircle},
];

/**
 * All tracked homepage section IDs used for live location readout ("where you are anywhere").
 */
const TRACKED_SECTION_LABELS: {id: string; label: string}[] = [
  {id: 'home', label: 'Home'},
  {id: 'mods', label: 'Mods'},
  {id: 'performance', label: 'Performance'},
  {id: 'reviews', label: 'Reviews'},
  {id: 'launcher', label: 'Launcher'},
  {id: 'features', label: 'Features'},
  {id: 'download', label: 'Download'},
  {id: 'store', label: 'Store Preview'},
  {id: 'discord', label: 'Discord'},
  {id: 'faq', label: 'FAQ'},
];

const COLLAPSE_STORAGE_KEY = 'maple_home_nav_collapsed_v1';

function loadInitialCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(COLLAPSE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

interface ScrollState {
  activeNavHash: string;
  activeNavIndex: number;
  sectionProgress: number;
  currentSectionLabel: string;
  scrollProgress: number;
  isPastHero: boolean;
}

function useHomepageScrollSpy(
  visibleSections: HomepageSectionItem[],
  trackedLabels: {id: string; label: string}[],
): ScrollState {
  const [state, setState] = useState<ScrollState>({
    activeNavHash: '',
    activeNavIndex: -1,
    sectionProgress: 0,
    currentSectionLabel: 'Home',
    scrollProgress: 0,
    isPastHero: false,
  });

  const sectionsKey = visibleSections.map((s) => s.hash).join('|');
  const trackedKey = trackedLabels.map((t) => t.id).join('|');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId = 0;

    const compute = () => {
      rafId = 0;
      const scrollY = window.scrollY;
      const viewportHeight = window.innerHeight;
      const docHeight = document.documentElement.scrollHeight;
      const maxScroll = Math.max(1, docHeight - viewportHeight);
      const scrollProgress = Math.min(1, Math.max(0, scrollY / maxScroll));
      const focusLine = scrollY + viewportHeight * 0.34;
      const nearBottom = scrollY + viewportHeight >= docHeight - 64;

      const trackedElements = trackedLabels
        .map((item) => {
          const el = document.getElementById(item.id);
          return el ? {id: item.id, label: item.label, top: el.getBoundingClientRect().top + scrollY} : null;
        })
        .filter((item): item is {id: string; label: string; top: number} => item !== null)
        .sort((a, b) => a.top - b.top);

      let currentSectionLabel = 'Home';
      if (nearBottom && trackedElements.length > 0) {
        currentSectionLabel = trackedElements[trackedElements.length - 1].label;
      } else {
        for (const section of trackedElements) {
          if (section.top <= focusLine) {
            currentSectionLabel = section.label;
          }
        }
      }

      const navElements = visibleSections
        .map((item, idx) => {
          const el = document.getElementById(item.hash.slice(1));
          return el
            ? {idx, hash: item.hash, top: el.getBoundingClientRect().top + scrollY}
            : null;
        })
        .filter((item): item is {idx: number; hash: `#${string}`; top: number} => item !== null)
        .sort((a, b) => a.top - b.top);

      let activeNavHash = '';
      let activeNavIndex = -1;
      let sectionProgress = 0;

      if (navElements.length > 0) {
        const lastSlot = Math.max(1, navElements.length - 1);
        if (nearBottom || focusLine >= navElements[navElements.length - 1].top) {
          activeNavHash = navElements[navElements.length - 1].hash;
          activeNavIndex = navElements[navElements.length - 1].idx;
          sectionProgress = 1;
        } else if (focusLine < navElements[0].top) {
          activeNavHash = '';
          activeNavIndex = -1;
          sectionProgress = 0;
        } else {
          for (let i = 0; i < navElements.length - 1; i += 1) {
            const cur = navElements[i];
            const next = navElements[i + 1];
            if (focusLine >= cur.top && focusLine < next.top) {
              const span = Math.max(1, next.top - cur.top);
              const t = Math.min(1, Math.max(0, (focusLine - cur.top) / span));
              activeNavHash = cur.hash;
              activeNavIndex = cur.idx;
              sectionProgress = Math.min(1, Math.max(0, (i + t) / lastSlot));
              break;
            }
          }
        }
      }

      const heroEl = document.getElementById('home');
      const heroBottom = heroEl ? heroEl.getBoundingClientRect().bottom + scrollY : 520;
      const isPastHero = scrollY > Math.max(220, heroBottom - viewportHeight * 0.65);

      setState((prev) => {
        if (
          prev.activeNavHash === activeNavHash &&
          prev.activeNavIndex === activeNavIndex &&
          Math.abs(prev.sectionProgress - sectionProgress) < 0.002 &&
          prev.currentSectionLabel === currentSectionLabel &&
          Math.abs(prev.scrollProgress - scrollProgress) < 0.002 &&
          prev.isPastHero === isPastHero
        ) {
          return prev;
        }
        return {
          activeNavHash,
          activeNavIndex,
          sectionProgress,
          currentSectionLabel,
          scrollProgress,
          isPastHero,
        };
      });
    };

    const schedule = () => {
      if (rafId === 0) {
        rafId = window.requestAnimationFrame(compute);
      }
    };

    compute();
    window.addEventListener('scroll', schedule, {passive: true});
    window.addEventListener('resize', schedule, {passive: true});
    window.addEventListener('hashchange', schedule);
    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('hashchange', schedule);
    };
  }, [sectionsKey, trackedKey, visibleSections, trackedLabels]);

  return state;
}

interface HomepageSectionsNavProps {
  variant?: 'floating' | 'grid';
}

export function HomepageSectionsNav({variant = 'floating'}: HomepageSectionsNavProps) {
  const {navigate} = usePlatform();
  const {config} = useHomepageConfig();
  const {visibility, reviews} = config;

  const visibleSections = useMemo(
    () =>
      HOMEPAGE_SECTIONS.filter((item) => {
        if (item.hash === '#mods') return visibility.showModsMarquee;
        if (item.hash === '#launcher') return visibility.showLauncher;
        if (item.hash === '#features') return visibility.showCoreFeatures;
        if (item.hash === '#discord') return visibility.showDiscord;
        if (item.hash === '#faq') return visibility.showFaq;
        return true;
      }),
    [visibility],
  );

  const trackedLabels = useMemo(
    () =>
      TRACKED_SECTION_LABELS.filter((item) => {
        if (item.id === 'mods') return visibility.showModsMarquee;
        if (item.id === 'performance') return visibility.showFpsComparison;
        if (item.id === 'reviews') return visibility.showReviews && reviews.length > 0;
        if (item.id === 'launcher') return visibility.showLauncher;
        if (item.id === 'features') return visibility.showCoreFeatures;
        if (item.id === 'download') return visibility.showDownload;
        if (item.id === 'store') return visibility.showStorePreview;
        if (item.id === 'discord') return visibility.showDiscord;
        if (item.id === 'faq') return visibility.showFaq;
        return true;
      }),
    [visibility, reviews.length],
  );

  const {
    activeNavHash,
    activeNavIndex,
    sectionProgress,
    currentSectionLabel,
    scrollProgress,
    isPastHero,
  } = useHomepageScrollSpy(visibleSections, trackedLabels);
  const [isCollapsed, setIsCollapsed] = useState<boolean>(loadInitialCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);

  const toggleCollapsed = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(COLLAPSE_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors in restricted browsing modes
      }
      return next;
    });
  };

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  const handleSectionClick = (
    event: ReactMouseEvent<HTMLAnchorElement>,
    hash: string,
  ) => {
    event.preventDefault();
    setMobileOpen(false);
    navigate('home', 'overview', hash);
  };

  const progressPct = Math.round(scrollProgress * 100);

  if (variant === 'grid') {
    return (
      <nav aria-label="Homepage sections" className="relative">
        <div className="mb-2 flex items-center gap-2.5 px-1">
          <span
            className="h-px w-5 bg-gradient-to-r from-[#E25303]/80 to-transparent"
            aria-hidden="true"
          />
          <span className="font-display text-[10px] font-semibold tracking-[0.2em] text-slate-500/85 uppercase dark:text-[#8E8882]">
            On this page
          </span>
        </div>

        <ol className="grid grid-cols-1 border-t border-slate-900/[0.08] sm:grid-cols-2 dark:border-white/[0.08]">
          {visibleSections.map((item, idx) => {
            const Icon = item.icon;
            const indexLabel = String(idx + 1).padStart(2, '0');
            const isActive = activeNavHash === item.hash;
            const isOddLast =
              visibleSections.length % 2 === 1 && idx === visibleSections.length - 1;

            return (
              <li
                key={item.hash}
                className={`border-b border-slate-900/[0.07] dark:border-white/[0.07] ${
                  isOddLast ? 'sm:col-span-2' : 'sm:odd:border-r'
                }`}
              >
                <a
                  href={`/${item.hash}`}
                  onClick={(event) => handleSectionClick(event, item.hash)}
                  aria-current={isActive ? 'location' : undefined}
                  className="group relative flex min-h-[48px] items-center justify-between gap-3 px-2 py-3 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#E25303]"
                >
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-0 bg-gradient-to-r from-[#E25303]/[0.08] to-transparent transition-opacity duration-200 dark:from-[#E25303]/[0.14] ${
                      isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                  />

                  <div className="relative flex min-w-0 items-center gap-3">
                    <span
                      className={`font-mono text-xs font-bold tabular-nums transition-colors duration-200 ${
                        isActive
                          ? 'text-[#E25303] dark:text-[#F09A5A]'
                          : 'text-slate-900/25 group-hover:text-[#E25303] dark:text-white/20 dark:group-hover:text-[#F09A5A]'
                      }`}
                    >
                      {indexLabel}
                    </span>
                    <Icon
                      className={`h-3.5 w-3.5 shrink-0 transition-colors duration-200 ${
                        isActive
                          ? 'text-[#E25303] dark:text-[#F09A5A]'
                          : 'text-slate-500/75 group-hover:text-[#E25303] dark:text-[#8E8882] dark:group-hover:text-[#F09A5A]'
                      }`}
                      aria-hidden="true"
                    />
                    <span
                      className={`truncate text-sm font-medium transition-all duration-200 group-hover:translate-x-0.5 ${
                        isActive
                          ? 'font-semibold text-slate-950 dark:text-white'
                          : 'text-slate-700/90 group-hover:text-slate-950 dark:text-[#BEB8B2] dark:group-hover:text-white'
                      }`}
                    >
                      {item.label}
                    </span>
                  </div>

                  <ArrowDownRight
                    className={`relative h-3.5 w-3.5 shrink-0 transition-all duration-200 ${
                      isActive
                        ? 'translate-x-0.5 translate-y-0.5 text-[#E25303] opacity-100 dark:text-[#F09A5A]'
                        : 'text-[#E25303] opacity-0 group-hover:translate-x-0.5 group-hover:translate-y-0.5 group-hover:opacity-100 dark:text-[#F09A5A]'
                    }`}
                    aria-hidden="true"
                  />
                </a>
              </li>
            );
          })}
        </ol>
      </nav>
    );
  }

  return (
    <>
      {/* Whisper-soft feathered left-edge backdrop ONLY after scrolling past the hero so text stays legible without a heavy card box */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-y-0 left-0 z-20 hidden transition-opacity duration-300 lg:block [mask-image:linear-gradient(to_right,black_42%,transparent_100%)] ${
          isPastHero ? 'opacity-100' : 'opacity-0'
        } ${
          isCollapsed
            ? 'w-16 bg-gradient-to-r from-[#FFF8F4]/78 via-[#FFF8F4]/40 to-transparent dark:from-[#0D0D0F]/78 dark:via-[#0D0D0F]/40'
            : 'w-64 bg-gradient-to-r from-[#FFF8F4]/92 via-[#FFF8F4]/72 to-transparent backdrop-blur-[2px] dark:from-[#0D0D0F]/92 dark:via-[#0D0D0F]/72'
        }`}
      />

      {/* Desktop persistent left rail — follows down the entire homepage */}
      <aside
        aria-label="Homepage sections navigation"
        className={`fixed top-1/2 left-3 z-30 hidden -translate-y-1/2 transition-all duration-300 ease-out lg:block xl:left-5 ${
          isCollapsed ? 'w-11' : 'w-[196px] xl:w-[216px]'
        }`}
      >

        {isCollapsed ? (
          <div className="relative flex flex-col items-center gap-3 py-2">
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label="Expand section menu"
              aria-expanded={false}
              title={`Expand menu · ${currentSectionLabel} (${progressPct}%)`}
              className="group relative inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-900/10 bg-white/75 text-slate-600 backdrop-blur-sm transition-colors hover:border-[#E25303]/40 hover:text-[#E25303] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303] dark:border-white/12 dark:bg-[#17171B]/80 dark:text-[#B8B2AC] dark:hover:border-[#F09A5A]/50 dark:hover:text-[#F09A5A]"
            >
              <PanelLeftOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span
                role="tooltip"
                className="pointer-events-none invisible absolute left-full ml-2.5 whitespace-nowrap rounded-lg border border-slate-900/10 bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-slate-800 opacity-0 shadow-lg backdrop-blur-md transition-opacity duration-150 group-hover:visible group-hover:opacity-100 dark:border-white/15 dark:bg-[#1D1D22]/95 dark:text-white"
              >
                {currentSectionLabel} · {progressPct}%
              </span>
            </button>

            <ol className="relative flex flex-col items-center gap-2">
              {/* Vertical track synced strictly between center of row 01 and center of last row */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-4 bottom-4 left-1/2 w-px -translate-x-1/2 bg-slate-900/14 dark:bg-white/14"
              />
              <span
                aria-hidden="true"
                style={{transform: `scaleY(${sectionProgress})`}}
                className="pointer-events-none absolute top-4 bottom-4 left-1/2 w-[2px] origin-top -translate-x-1/2 rounded-full bg-[#E25303] transition-transform duration-150 ease-out dark:bg-[#F09A5A]"
              />

              {visibleSections.map((item, idx) => {
                const indexLabel = String(idx + 1).padStart(2, '0');
                const isActive = activeNavHash === item.hash;
                const isReached = activeNavIndex >= idx;
                return (
                  <li key={item.hash} className="relative z-10">
                    <a
                      href={`/${item.hash}`}
                      onClick={(event) => handleSectionClick(event, item.hash)}
                      aria-current={isActive ? 'location' : undefined}
                      aria-label={item.label}
                      className={`group relative flex h-8 w-8 items-center justify-center rounded-full font-mono text-[10px] font-bold tabular-nums transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303] ${
                        isActive
                          ? 'bg-[#FFF3EC] text-[#E25303] ring-1 ring-[#E25303]/55 dark:bg-[#1F1713] dark:text-[#F09A5A] dark:ring-[#F09A5A]/55'
                          : isReached
                            ? 'bg-[#FFF8F4] text-[#E25303]/85 ring-1 ring-[#E25303]/25 hover:ring-[#E25303]/55 dark:bg-[#121215] dark:text-[#F09A5A]/85 dark:ring-[#F09A5A]/25'
                            : 'bg-[#FFF8F4]/90 text-slate-600/75 ring-1 ring-slate-900/10 hover:text-[#E25303] hover:ring-[#E25303]/40 dark:bg-[#121215]/90 dark:text-[#9A948E] dark:ring-white/10 dark:hover:text-[#F09A5A]'
                      }`}
                    >
                      {indexLabel}
                      <span
                        role="tooltip"
                        className="pointer-events-none invisible absolute left-full ml-2.5 whitespace-nowrap rounded-lg border border-slate-900/10 bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-slate-800 opacity-0 shadow-lg backdrop-blur-md transition-opacity duration-150 group-hover:visible group-hover:opacity-100 dark:border-white/15 dark:bg-[#1D1D22]/95 dark:text-white"
                      >
                        {indexLabel} · {item.label}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ol>
          </div>
        ) : (
          <nav aria-label="Homepage sections" className="relative pl-1">
            <div className="mb-2.5 flex items-center justify-between gap-2 pl-4 pr-1">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="h-px w-3.5 shrink-0 bg-gradient-to-r from-[#E25303]/85 to-transparent"
                  />
                  <span className="truncate font-display text-[10px] font-semibold tracking-[0.2em] text-slate-500/85 uppercase dark:text-[#8E8882]">
                    On this page
                  </span>
                </div>
                <p className="mt-0.5 truncate pl-5 text-[11px] font-medium text-slate-700/80 dark:text-[#BEB8B2]">
                  {currentSectionLabel}{' '}
                  <span className="font-mono text-[10px] tabular-nums text-[#E25303]/85 dark:text-[#F09A5A]/85">
                    · {progressPct}%
                  </span>
                </p>
              </div>

              <button
                type="button"
                onClick={toggleCollapsed}
                aria-label="Collapse section menu"
                aria-expanded={true}
                title="Collapse section menu"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-500/75 transition-colors hover:bg-slate-900/[0.06] hover:text-[#E25303] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303] dark:text-[#8E8882] dark:hover:bg-white/[0.08] dark:hover:text-[#F09A5A]"
              >
                <PanelLeftClose className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <ol className="relative flex flex-col">
              {/* Background timeline track connecting exact center of row 01 to center of last row */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-[22px] bottom-[22px] left-[5px] w-px -translate-x-1/2 bg-slate-900/14 dark:bg-white/14"
              />
              {/* Synced progress fill moving seamlessly from row 01 dot to current scroll position */}
              <span
                aria-hidden="true"
                style={{transform: `scaleY(${sectionProgress})`}}
                className="pointer-events-none absolute top-[22px] bottom-[22px] left-[5px] w-[2px] origin-top -translate-x-1/2 rounded-full bg-gradient-to-b from-[#E25303]/80 via-[#E25303] to-[#F09A5A] transition-transform duration-150 ease-out"
              />

              {visibleSections.map((item, idx) => {
                const Icon = item.icon;
                const indexLabel = String(idx + 1).padStart(2, '0');
                const isActive = activeNavHash === item.hash;
                const isReached = activeNavIndex >= idx;
                const isLast = idx === visibleSections.length - 1;

                return (
                  <li key={item.hash} className="relative h-11">
                    <a
                      href={`/${item.hash}`}
                      onClick={(event) => handleSectionClick(event, item.hash)}
                      aria-current={isActive ? 'location' : undefined}
                      className="group relative flex h-full items-center justify-between gap-2.5 pl-5 pr-2 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303] focus-visible:ring-offset-2 focus-visible:ring-offset-transparent"
                    >
                      {/* Soft horizontal ambient tint on hover/active */}
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none absolute inset-y-0 right-0 left-[5px] bg-gradient-to-r from-[#E25303]/[0.09] via-[#E25303]/[0.03] to-transparent transition-opacity duration-200 dark:from-[#E25303]/[0.16] dark:via-[#E25303]/[0.05] ${
                          isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      />

                      {/* Section node dot anchored directly on the timeline spine */}
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none absolute top-1/2 left-[5px] -translate-x-1/2 -translate-y-1/2 rounded-full transition-all duration-200 ${
                          isActive
                            ? 'h-2.5 w-2.5 bg-[#E25303] ring-4 ring-[#E25303]/20 dark:bg-[#F09A5A] dark:ring-[#F09A5A]/22'
                            : isReached
                              ? 'h-2 w-2 bg-[#E25303]/85 dark:bg-[#F09A5A]/85'
                              : 'h-1.5 w-1.5 bg-slate-300 group-hover:h-2 group-hover:w-2 group-hover:bg-[#E25303] dark:bg-white/25 dark:group-hover:bg-[#F09A5A]'
                        }`}
                      />

                      <div className="relative flex min-w-0 items-center gap-2.5 transition-transform duration-200 group-hover:translate-x-1">
                        <span
                          className={`font-mono text-xs font-bold tabular-nums transition-colors duration-200 ${
                            isActive || isReached
                              ? 'text-[#E25303] dark:text-[#F09A5A]'
                              : 'text-slate-900/25 group-hover:text-[#E25303] dark:text-white/22 dark:group-hover:text-[#F09A5A]'
                          }`}
                        >
                          {indexLabel}
                        </span>

                        <Icon
                          className={`h-3.5 w-3.5 shrink-0 transition-colors duration-200 ${
                            isActive
                              ? 'text-[#E25303] dark:text-[#F09A5A]'
                              : 'text-slate-500/70 group-hover:text-[#E25303] dark:text-[#8E8882] dark:group-hover:text-[#F09A5A]'
                          }`}
                          aria-hidden="true"
                        />

                        <span
                          className={`truncate text-sm tracking-[-0.01em] transition-colors duration-200 ${
                            isActive
                              ? 'font-semibold text-slate-950 dark:text-white'
                              : 'font-medium text-slate-700/85 group-hover:text-slate-950 dark:text-[#B8B2AC] dark:group-hover:text-white'
                          }`}
                        >
                          {item.label}
                        </span>
                      </div>

                      <ArrowDownRight
                        className={`relative h-3.5 w-3.5 shrink-0 transition-all duration-200 ${
                          isActive
                            ? 'translate-x-0.5 translate-y-0.5 text-[#E25303] opacity-100 dark:text-[#F09A5A]'
                            : 'text-[#E25303] opacity-0 group-hover:translate-x-0.5 group-hover:translate-y-0.5 group-hover:opacity-100 dark:text-[#F09A5A]'
                        }`}
                        aria-hidden="true"
                      />
                    </a>

                    {!isLast && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute right-0 bottom-0 left-5 h-px bg-gradient-to-r from-slate-900/10 via-slate-900/[0.04] to-transparent dark:from-white/10 dark:via-white/[0.04]"
                      />
                    )}
                  </li>
                );
              })}
            </ol>
          </nav>
        )}
      </aside>

      {/* Mobile & Tablet floating location indicator + collapsible section drawer */}
      <div
        className={`fixed bottom-4 left-4 z-30 transition-all duration-200 lg:hidden ${
          isPastHero || mobileOpen
            ? 'translate-y-0 opacity-100'
            : 'pointer-events-none translate-y-3 opacity-0'
        }`}
      >
        {mobileOpen && (
          <nav
            aria-label="Mobile homepage sections"
            className="mb-2 w-56 overflow-hidden rounded-2xl border border-slate-900/12 bg-white/92 shadow-2xl backdrop-blur-xl dark:border-white/14 dark:bg-[#16161A]/95"
          >
            <div className="flex items-center justify-between border-b border-slate-900/[0.08] px-3.5 py-2.5 dark:border-white/[0.08]">
              <span className="font-display text-[10px] font-semibold tracking-[0.18em] text-slate-500 uppercase dark:text-[#8E8882]">
                On this page
              </span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close section menu"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 hover:bg-slate-900/5 hover:text-slate-900 dark:text-[#9A948E] dark:hover:bg-white/10 dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            <ol className="divide-y divide-slate-900/[0.06] dark:divide-white/[0.07]">
              {visibleSections.map((item, idx) => {
                const Icon = item.icon;
                const indexLabel = String(idx + 1).padStart(2, '0');
                const isActive = activeNavHash === item.hash;
                return (
                  <li key={item.hash}>
                    <a
                      href={`/${item.hash}`}
                      onClick={(event) => handleSectionClick(event, item.hash)}
                      aria-current={isActive ? 'location' : undefined}
                      className={`flex items-center justify-between px-3.5 py-2.5 text-sm transition-colors ${
                        isActive
                          ? 'bg-[#E25303]/[0.08] font-semibold text-slate-950 dark:bg-[#E25303]/[0.16] dark:text-white'
                          : 'font-medium text-slate-700 hover:bg-slate-900/[0.04] dark:text-[#C8C2BC] dark:hover:bg-white/[0.06]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <span className="font-mono text-[11px] font-bold tabular-nums text-[#E25303] dark:text-[#F09A5A]">
                          {indexLabel}
                        </span>
                        <Icon className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
                        <span>{item.label}</span>
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 opacity-50" aria-hidden="true" />
                    </a>
                  </li>
                );
              })}
            </ol>
          </nav>
        )}

        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-expanded={mobileOpen}
          aria-label="Toggle homepage section menu"
          className="inline-flex items-center gap-2.5 rounded-full border border-slate-900/12 bg-white/88 px-3.5 py-2 text-xs font-semibold text-slate-900 shadow-lg backdrop-blur-xl transition-colors hover:border-[#E25303]/45 dark:border-white/14 dark:bg-[#17171B]/92 dark:text-white"
        >
          <span className="h-2 w-2 rounded-full bg-[#E25303] dark:bg-[#F09A5A]" aria-hidden="true" />
          <span className="max-w-[120px] truncate">{currentSectionLabel}</span>
          <span className="font-mono text-[10px] font-bold tabular-nums text-[#E25303] dark:text-[#F09A5A]">
            {progressPct}%
          </span>
          {mobileOpen ? (
            <X className="h-3.5 w-3.5 text-slate-500 dark:text-[#9A948E]" aria-hidden="true" />
          ) : (
            <PanelLeftOpen className="h-3.5 w-3.5 text-slate-500 dark:text-[#9A948E]" aria-hidden="true" />
          )}
        </button>
      </div>
    </>
  );
}
