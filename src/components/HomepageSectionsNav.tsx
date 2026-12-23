import {
  ArrowDownRight,
  Boxes,
  HelpCircle,
  Rocket,
  SlidersHorizontal,
} from 'lucide-react';
import {ComponentType, MouseEvent as ReactMouseEvent, useEffect, useState} from 'react';
import {usePlatform} from '../context/PlatformContext';
import {DiscordIcon} from './Icons';

export interface HomepageSectionItem {
  label: string;
  hash: `#${string}`;
  icon: ComponentType<{className?: string}>;
}

/**
 * Ordered list of homepage sections displayed in the vertical Hero directory.
 * Append entries here to add new sections automatically with sequential numbering.
 */
export const HOMEPAGE_SECTIONS: HomepageSectionItem[] = [
  {label: 'Features', hash: '#features', icon: SlidersHorizontal},
  {label: 'Mods', hash: '#mods', icon: Boxes},
  {label: 'Launcher', hash: '#launcher', icon: Rocket},
  {label: 'Discord', hash: '#discord', icon: DiscordIcon},
  {label: 'FAQ', hash: '#faq', icon: HelpCircle},
];

interface HomepageSectionsNavProps {
  variant?: 'rail' | 'grid';
}

export function HomepageSectionsNav({variant = 'rail'}: HomepageSectionsNavProps) {
  const {navigate} = usePlatform();
  const [activeHash, setActiveHash] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.hash || '' : '',
  );

  useEffect(() => {
    const syncHash = () => setActiveHash(window.location.hash || '');
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) return;
    const elements = HOMEPAGE_SECTIONS.map((item) =>
      document.getElementById(item.hash.slice(1)),
    ).filter((el): el is HTMLElement => el !== null);

    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target?.id) {
          setActiveHash(`#${visible[0].target.id}`);
        }
      },
      {rootMargin: '-20% 0px -65% 0px', threshold: 0.05},
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  const handleSectionClick = (
    event: ReactMouseEvent<HTMLAnchorElement>,
    hash: string,
  ) => {
    event.preventDefault();
    setActiveHash(hash);
    navigate('home', 'overview', hash);
  };

  if (variant === 'grid') {
    return (
      <nav aria-label="Homepage sections" className="relative">
        <div className="mb-2 flex items-center gap-2.5 px-1">
          <span className="h-px w-5 bg-gradient-to-r from-[#E25303]/80 to-transparent" aria-hidden="true" />
          <span className="font-display text-[10px] font-semibold tracking-[0.2em] text-slate-500/85 uppercase dark:text-[#8E8882]">
            On this page
          </span>
        </div>

        <ol className="grid grid-cols-1 border-t border-slate-900/[0.08] sm:grid-cols-2 dark:border-white/[0.08]">
          {HOMEPAGE_SECTIONS.map((item, idx) => {
            const Icon = item.icon;
            const indexLabel = String(idx + 1).padStart(2, '0');
            const isActive = activeHash === item.hash;
            const isOddLast =
              HOMEPAGE_SECTIONS.length % 2 === 1 && idx === HOMEPAGE_SECTIONS.length - 1;
            const isLastRowOnSm =
              isOddLast ||
              (HOMEPAGE_SECTIONS.length % 2 === 0 && idx >= HOMEPAGE_SECTIONS.length - 2);

            return (
              <li
                key={item.hash}
                className={`border-b border-slate-900/[0.07] dark:border-white/[0.07] ${
                  isOddLast
                    ? 'sm:col-span-2'
                    : isLastRowOnSm
                      ? 'sm:odd:border-r'
                      : 'sm:odd:border-r'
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
    <nav aria-label="Homepage sections" className="relative pl-5">
      {/* Subtle spine line dissolving into the hero background */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 bottom-0 left-0 w-px bg-gradient-to-b from-transparent via-slate-900/15 to-transparent dark:via-white/14"
      />

      <div className="mb-4 flex items-center gap-2.5">
        <span
          aria-hidden="true"
          className="h-px w-4 bg-gradient-to-r from-[#E25303]/85 to-transparent"
        />
        <span className="font-display text-[10px] font-semibold tracking-[0.2em] text-slate-500/80 uppercase dark:text-[#8E8882]">
          On this page
        </span>
      </div>

      <ol className="flex flex-col">
        {HOMEPAGE_SECTIONS.map((item, idx) => {
          const Icon = item.icon;
          const indexLabel = String(idx + 1).padStart(2, '0');
          const isActive = activeHash === item.hash;
          const isLast = idx === HOMEPAGE_SECTIONS.length - 1;

          return (
            <li key={item.hash} className="relative">
              <a
                href={`/${item.hash}`}
                onClick={(event) => handleSectionClick(event, item.hash)}
                aria-current={isActive ? 'location' : undefined}
                className="group relative -ml-5 flex items-center justify-between gap-3 py-3.5 pl-5 pr-2 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303] focus-visible:ring-offset-2 focus-visible:ring-offset-transparent"
              >
                {/* Soft ambient highlight emerging directly from the canvas */}
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-y-0 left-0 right-0 bg-gradient-to-r from-[#E25303]/[0.09] via-[#E25303]/[0.03] to-transparent transition-opacity duration-250 dark:from-[#E25303]/[0.16] dark:via-[#E25303]/[0.05] ${
                    isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  }`}
                />

                {/* Crisp orange spine tick emerging on hover/active */}
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute top-2.5 bottom-2.5 left-0 w-[2px] rounded-full bg-[#E25303] transition-all duration-200 dark:bg-[#F09A5A] ${
                    isActive
                      ? 'scale-y-100 opacity-100'
                      : 'scale-y-50 opacity-0 group-hover:scale-y-100 group-hover:opacity-100'
                  }`}
                />

                <div className="relative flex min-w-0 items-center gap-3.5 transition-transform duration-200 group-hover:translate-x-1">
                  <span
                    className={`font-mono text-sm font-bold tracking-tight tabular-nums transition-colors duration-200 ${
                      isActive
                        ? 'text-[#E25303] dark:text-[#F09A5A]'
                        : 'text-slate-900/20 group-hover:text-[#E25303] dark:text-white/18 dark:group-hover:text-[#F09A5A]'
                    }`}
                  >
                    {indexLabel}
                  </span>

                  <Icon
                    className={`h-4 w-4 shrink-0 transition-colors duration-200 ${
                      isActive
                        ? 'text-[#E25303] dark:text-[#F09A5A]'
                        : 'text-slate-500/65 group-hover:text-[#E25303] dark:text-[#7E7872] dark:group-hover:text-[#F09A5A]'
                    }`}
                    aria-hidden="true"
                  />

                  <span
                    className={`truncate text-[15px] tracking-[-0.01em] transition-colors duration-200 ${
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

              {/* Hairline divider that fades seamlessly into the background on the right */}
              {!isLast && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none block h-px w-full bg-gradient-to-r from-slate-900/10 via-slate-900/[0.04] to-transparent dark:from-white/10 dark:via-white/[0.04]"
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
