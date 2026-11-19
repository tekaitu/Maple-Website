import {useCallback, useEffect, useState} from 'react';
import {motion, useReducedMotion} from 'motion/react';
import {ExternalLink, RefreshCw, GitCommitHorizontal, AlertCircle} from 'lucide-react';
import {ExternalLinkType, getGitHubRepoSlug} from '../config/site';
import {fetchCirrusGitHubData, GitHubRelease} from '../lib/github';
import {ActionLink} from './ActionLink';
import {DiscordIcon} from './Icons';
import {Reveal} from './Reveal';

interface ChangelogSectionProps {
  onExternalAction: (type: ExternalLinkType) => void;
}

interface ProgressItem {
  id: string;
  area: string;
  stage: string;
  title: string;
  summary: string;
  points: string[];
}

const DEVELOPMENT_PROGRESS: ProgressItem[] = [
  {
    id: 'launcher-alpha',
    area: 'Launcher & Distribution',
    stage: 'Early Alpha',
    title: 'Windows Launcher & GitHub Releases Pipeline',
    summary:
      'The standalone Windows launcher is in early alpha while installation and update delivery are wired through GitHub Releases.',
    points: [
      'Windows 64-bit release packaging via GitHub Releases',
      'Early alpha launcher UI and account profile flow under active development',
    ],
  },
  {
    id: 'core-modules',
    area: 'Client Modules & HUD',
    stage: 'In Progress',
    title: 'HUD Modules, Crosshair & Visual Controls',
    summary:
      'Building out core everyday utilities with clean configuration options and minimal frame-time impact.',
    points: [
      'Show FPS and Show Ping overlay formatting options',
      'Motion Blur intensity tuning and Custom Crosshair presets',
    ],
  },
  {
    id: 'linux-port',
    area: 'Platform Expansion',
    stage: 'Planned / In Development',
    title: 'Native Linux Desktop Support',
    summary:
      'Linux compatibility and packaging are actively being worked on before publishing public builds.',
    points: [
      'Desktop distribution testing and launcher parity with Windows',
      'Release builds will appear on GitHub Releases once ready',
    ],
  },
];

const formatReleaseDate = (isoString: string | null): string => {
  if (!isoString) return 'Unpublished';
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return 'Recent';
  return parsed.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
};

const extractHighlights = (markdown: string | null): string[] => {
  if (!markdown) return ['Release published on GitHub Releases.'];
  const lines = markdown
    .split('\n')
    .map((line) => line.replace(/^[-*#>\s]+/, '').trim())
    .filter((line) => line.length > 0 && !line.startsWith('**Full Changelog**'));
  return lines.slice(0, 4);
};

export function ChangelogSection({onExternalAction}: ChangelogSectionProps) {
  const repoSlug = getGitHubRepoSlug();
  const [releases, setReleases] = useState<GitHubRelease[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>(
    repoSlug ? 'loading' : 'idle',
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const shouldReduceMotion = useReducedMotion();

  const loadReleases = useCallback(
    async (force = false, signal?: AbortSignal) => {
      if (!repoSlug) {
        setStatus('idle');
        return;
      }

      setStatus('loading');
      setErrorMessage(null);

      try {
        const result = await fetchCirrusGitHubData({force, signal});
        setReleases(result.releases.slice(0, 4));
        setStatus('success');
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        setErrorMessage('Unable to load release notes from GitHub right now.');
        setStatus('error');
      }
    },
    [repoSlug],
  );

  useEffect(() => {
    if (!repoSlug) return;
    const controller = new AbortController();
    void loadReleases(false, controller.signal);
    return () => controller.abort();
  }, [repoSlug, loadReleases]);

  return (
    <section
      id="changelog"
      className="border-y border-[#246BFD]/[0.08] bg-white/40 py-20 backdrop-blur-xs sm:py-24 dark:border-white/[0.08] dark:bg-[#12151E]/60"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
            <div className="max-w-2xl">
              <p className="text-sm font-semibold text-[#246BFD] dark:text-[#689BFF]">
                Changelog
              </p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl text-balance dark:text-white">
                Development progress and releases.
              </h2>
              <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-[#A0A5B0]">
                {repoSlug
                  ? `Live release notes fetched directly from GitHub (${repoSlug}).`
                  : 'Follow active early-alpha milestones and upcoming release announcements.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {repoSlug && (
                <button
                  type="button"
                  onClick={() => void loadReleases(true)}
                  disabled={status === 'loading'}
                  className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-lg border border-slate-900/[0.08] bg-white/85 px-4 py-2.5 text-sm font-medium text-slate-700 transition-all duration-150 hover:bg-white hover:text-[#246BFD] active:translate-y-px disabled:cursor-wait disabled:opacity-60 dark:border-white/12 dark:bg-[#191D28] dark:text-[#A0A5B0] dark:hover:text-white"
                >
                  <RefreshCw
                    className={`h-4 w-4 ${status === 'loading' ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>Refresh</span>
                </button>
              )}

              <ActionLink
                linkType="githubReleases"
                onMissingLink={onExternalAction}
                className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-lg border border-slate-900/[0.08] bg-white/85 px-4 py-2.5 text-sm font-semibold text-slate-900 transition-all duration-150 hover:border-[#246BFD]/50 hover:bg-white active:translate-y-px dark:border-white/12 dark:bg-[#191D28] dark:text-white"
              >
                <ExternalLink className="h-4 w-4 text-[#246BFD] dark:text-[#689BFF]" aria-hidden="true" />
                <span>GitHub Releases</span>
              </ActionLink>
            </div>
          </div>
        </Reveal>

        {repoSlug && status === 'loading' && (
          <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-2">
            {[0, 1].map((skeleton) => (
              <div
                key={skeleton}
                className="rounded-2xl border border-[#246BFD]/12 bg-white/80 p-6 dark:border-white/[0.08] dark:bg-[#161A24]"
              >
                <div className="h-4 w-28 rounded bg-slate-200 dark:bg-[#232838]" />
                <div className="mt-4 h-6 w-56 rounded bg-slate-200 dark:bg-[#232838]" />
                <div className="mt-4 space-y-2">
                  <div className="h-3.5 w-full rounded bg-slate-200 dark:bg-[#232838]" />
                  <div className="h-3.5 w-4/5 rounded bg-slate-200 dark:bg-[#232838]" />
                </div>
              </div>
            ))}
          </div>
        )}

        {repoSlug && status === 'error' && (
          <div className="mt-10 rounded-2xl border border-[#246BFD]/15 bg-white/85 p-6 sm:p-8 dark:border-white/10 dark:bg-[#161A24]">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3">
                <AlertCircle
                  className="mt-0.5 h-5 w-5 shrink-0 text-[#246BFD] dark:text-[#689BFF]"
                  aria-hidden="true"
                />
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Could not reach GitHub Releases
                  </h3>
                  <p className="mt-1 text-sm text-slate-600 dark:text-[#A0A5B0]">
                    {errorMessage} You can still view the full release archive directly on
                    GitHub.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void loadReleases(true)}
                className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-lg bg-[#246BFD] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#1455FF]"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Try Again</span>
              </button>
            </div>
          </div>
        )}

        {repoSlug && status === 'success' && releases.length > 0 && (
          <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-2">
            {releases.map((release, idx) => {
              const highlights = extractHighlights(release.body);
              const delayClass = `cirrus-float-delay-${(idx % 4) + 1}`;
              return (
                <div key={release.id} className={`cirrus-float-soft ${delayClass} h-full`}>
                  <motion.article
                    initial={shouldReduceMotion ? undefined : {opacity: 0, y: 16}}
                    whileInView={shouldReduceMotion ? undefined : {opacity: 1, y: 0}}
                    viewport={{once: true, amount: 0.15}}
                    transition={{
                      duration: 0.35,
                      delay: shouldReduceMotion ? 0 : idx * 0.06,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    whileHover={shouldReduceMotion ? undefined : {y: -3}}
                    className="flex h-full flex-col justify-between rounded-2xl border border-[#246BFD]/12 bg-white/85 p-6 shadow-[0_12px_30px_rgba(36,107,253,0.06)] transition-colors duration-150 hover:border-[#246BFD]/45 dark:border-white/[0.08] dark:bg-[#161A24]/95 dark:shadow-[0_12px_30px_rgba(0,0,0,0.4)]"
                  >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 font-mono font-semibold text-[#246BFD] dark:text-[#689BFF]">
                        <span>{release.tag_name}</span>
                        <span aria-hidden="true" className="text-slate-400">
                          ·
                        </span>
                        <span className="font-sans font-medium text-slate-500 dark:text-[#A0A5B0]">
                          {release.prerelease ? 'Pre-release' : 'Stable Release'}
                        </span>
                      </div>
                      <time
                        dateTime={release.published_at ?? undefined}
                        className="font-mono tabular-nums text-slate-500 dark:text-[#A0A5B0]"
                      >
                        {formatReleaseDate(release.published_at)}
                      </time>
                    </div>

                    <h3 className="mt-3 font-display text-lg font-bold text-slate-900 dark:text-white">
                      {release.name || release.tag_name}
                    </h3>

                    <ul className="mt-4 space-y-2 text-sm text-slate-600 dark:text-[#A0A5B0]">
                      {highlights.map((line, lineIdx) => (
                        <li key={lineIdx} className="flex items-start gap-2.5">
                          <GitCommitHorizontal
                            className="mt-0.5 h-4 w-4 shrink-0 text-[#246BFD]"
                            aria-hidden="true"
                          />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-6 flex items-center justify-between border-t border-slate-900/[0.07] pt-4 dark:border-white/[0.06]">
                    <a
                      href={release.html_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#246BFD] transition-colors hover:text-[#1455FF] dark:text-[#689BFF] dark:hover:text-white"
                    >
                      <span>Read full release notes</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                    {release.assets && release.assets.length > 0 && (
                      <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-[#A0A5B0]">
                        {release.assets
                          .reduce((acc, asset) => acc + asset.download_count, 0)
                          .toLocaleString()}{' '}
                        downloads
                      </span>
                    )}
                  </div>
                  </motion.article>
                </div>
              );
            })}
          </div>
        )}

        {(!repoSlug || (status === 'success' && releases.length === 0)) && (
          <div className="mt-10 space-y-6">
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
              {DEVELOPMENT_PROGRESS.map((item, idx) => {
                const delayClass = `cirrus-float-delay-${(idx % 3) + 1}`;
                return (
                  <div key={item.id} className={`cirrus-float-soft ${delayClass} h-full`}>
                    <motion.article
                      initial={shouldReduceMotion ? undefined : {opacity: 0, y: 16}}
                      whileInView={shouldReduceMotion ? undefined : {opacity: 1, y: 0}}
                      viewport={{once: true, amount: 0.15}}
                      transition={{
                        duration: 0.35,
                        delay: shouldReduceMotion ? 0 : idx * 0.06,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                      whileHover={shouldReduceMotion ? undefined : {y: -3}}
                      className="flex h-full flex-col justify-between rounded-2xl border border-[#246BFD]/12 bg-white/85 p-6 shadow-[0_12px_30px_rgba(36,107,253,0.06)] transition-colors duration-150 hover:border-[#246BFD]/45 dark:border-white/[0.08] dark:bg-[#161A24]/95 dark:shadow-[0_12px_30px_rgba(0,0,0,0.4)]"
                    >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#246BFD] dark:text-[#689BFF]">
                        {item.area}
                      </span>
                      <span className="text-slate-500 dark:text-[#A0A5B0]">{item.stage}</span>
                    </div>

                    <h3 className="mt-3 font-display text-lg font-bold text-slate-900 dark:text-white">
                      {item.title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-[#A0A5B0]">
                      {item.summary}
                    </p>

                    <ul className="mt-4 space-y-2 border-t border-slate-900/[0.07] pt-4 text-xs text-slate-600 dark:border-white/[0.06] dark:text-[#A0A5B0]">
                      {item.points.map((point) => (
                        <li key={point} className="flex items-start gap-2">
                          <GitCommitHorizontal
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#246BFD]"
                            aria-hidden="true"
                          />
                          <span>{point}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                    </motion.article>
                  </div>
                );
              })}
            </div>

            <div className="cirrus-float-soft cirrus-float-delay-2 flex flex-col justify-between gap-4 rounded-2xl border border-[#246BFD]/12 bg-white/85 px-6 py-4 sm:flex-row sm:items-center dark:border-white/[0.08] dark:bg-[#161A24]/95">
              <p className="text-xs leading-relaxed text-slate-600 dark:text-[#A0A5B0]">
                {repoSlug
                  ? `Connected to ${repoSlug} — no public GitHub Releases have been published yet.`
                  : 'Connect VITE_GITHUB_REPO_URL to automatically display live GitHub Releases here as new builds are published.'}
              </p>

              <ActionLink
                linkType="discord"
                onMissingLink={onExternalAction}
                className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-lg border border-slate-900/[0.08] bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-800 transition-all duration-150 hover:border-[#246BFD]/45 hover:bg-[#EEF3FF] dark:border-white/12 dark:bg-[#1E2331] dark:text-white"
              >
                <DiscordIcon className="h-3.5 w-3.5 text-[#246BFD] dark:text-[#689BFF]" />
                <span>Dev Updates on Discord</span>
              </ActionLink>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
