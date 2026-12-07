import {
  ArrowRight,
  BookOpen,
  Eye,
  FilePlus2,
  Inbox,
  Search,
  ThumbsUp,
} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import {mapleApiRequest, usePlatform} from '../../context/PlatformContext';
import type {
  PublicSupportConfig,
  SupportKbArticleSummaryDto,
  SupportKbCategoryDto,
} from '../../types/support';
import {formatShortDate, MAPLE_SUPPORT_LOGO_URL} from './SupportBadges';
import {SectionBetaTag} from '../SectionBetaTag';

interface HelpCenterHomeProps {
  config: PublicSupportConfig | null;
}

export function HelpCenterHome({config: _config}: HelpCenterHomeProps) {
  const {account, navigate, navigateSupport} = usePlatform();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedKbCategory, setSelectedKbCategory] = useState<string>('');
  const [kbCategories, setKbCategories] = useState<SupportKbCategoryDto[]>([]);
  const [articles, setArticles] = useState<SupportKbArticleSummaryDto[]>([]);
  const [loadingKb, setLoadingKb] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoadingKb(true);
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.set('search', searchQuery.trim());
    if (selectedKbCategory) params.set('category', selectedKbCategory);
    const qs = params.toString();
    void mapleApiRequest<{
      categories?: SupportKbCategoryDto[];
      articles?: SupportKbArticleSummaryDto[];
    }>(`/api/v1/support/kb/articles${qs ? `?${qs}` : ''}`)
      .then((res) => {
        if (cancelled) return;
        if (res.ok) {
          setKbCategories(res.data.categories ?? []);
          setArticles(res.data.articles ?? []);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingKb(false);
      });
    return () => {
      cancelled = true;
    };
  }, [searchQuery, selectedKbCategory]);

  const popularArticles = useMemo(
    () =>
      [...articles]
        .filter((a) => a.viewsCount > 0 || a.helpfulYes > 0 || a.isPopular)
        .sort(
          (a, b) =>
            b.viewsCount - a.viewsCount ||
            b.helpfulYes - a.helpfulYes ||
            Number(b.isPopular) - Number(a.isPopular),
        )
        .slice(0, 4),
    [articles],
  );

  const recentArticles = useMemo(
    () =>
      [...articles]
        .sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso))
        .slice(0, 4),
    [articles],
  );

  return (
    <div className="space-y-10">
      {/* Help Center Hero */}
      <section className="relative overflow-hidden rounded-2xl border border-[#E25303]/15 bg-white/95 p-6 shadow-xs sm:p-10 dark:border-[#302A27] dark:bg-[#19191D]">
        <div className="mx-auto max-w-3xl text-center">
          <div className="inline-flex items-center gap-2 text-xs font-bold tracking-wider text-[#E25303] uppercase dark:text-[#F09A5A]">
            <img
              src={MAPLE_SUPPORT_LOGO_URL}
              alt="Maple Support"
              className="h-5 w-5 rounded-md object-cover"
            />
            <span>Maple Help Center</span>
            <SectionBetaTag flagKey="feature_support_center" />
          </div>
          <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl dark:text-[#F5F3F1]">
            How can Maple Support help you today?
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-slate-600 sm:text-base dark:text-[#A5A09B]">
            Search official troubleshooting guides, check Maple+ or Tebex billing answers, or open
            a tracked support request linked to your Maple Account.
          </p>

          {/* Search Input */}
          <div className="relative mx-auto mt-6 max-w-2xl">
            <Search
              className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-[#A5A09B]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search articles, crash codes, Maple+ billing, or Minecraft linking…"
              aria-label="Search support articles"
              className="w-full rounded-xl border border-slate-900/12 bg-slate-50 py-3.5 pr-4 pl-11 text-sm text-slate-950 placeholder:text-slate-400 focus:border-[#E25303] focus:bg-white focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1] dark:placeholder:text-[#A5A09B] dark:focus:border-[#E47735]"
            />
          </div>

          {/* Primary Actions */}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => navigateSupport('requests/new')}
              className="inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
            >
              <FilePlus2 className="h-4 w-4" aria-hidden="true" />
              <span>Report an Issue</span>
            </button>
            <a
              href="#kb-solutions"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-900/12 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:border-[#E25303]/45 hover:text-[#E25303] dark:border-[#302A27] dark:bg-[#202024] dark:text-[#F5F3F1] dark:hover:border-[#E47735]/50 dark:hover:text-[#F09A5A]"
            >
              <BookOpen className="h-4 w-4" aria-hidden="true" />
              <span>Browse Solutions</span>
            </a>
            <button
              type="button"
              onClick={() =>
                account
                  ? navigateSupport('requests')
                  : navigate('account', 'overview', '', '?returnTo=/support/requests')
              }
              className="inline-flex items-center gap-2 rounded-xl border border-slate-900/12 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:border-[#E25303]/45 hover:text-[#E25303] dark:border-[#302A27] dark:bg-[#202024] dark:text-[#F5F3F1] dark:hover:border-[#E47735]/50 dark:hover:text-[#F09A5A]"
            >
              <Inbox className="h-4 w-4" aria-hidden="true" />
              <span>View My Tickets</span>
            </button>
          </div>
        </div>

      </section>

      {/* Popular & Recently Updated Articles */}
      <section id="kb-solutions" className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-950 dark:text-[#F5F3F1]">
              Knowledge Base &amp; Solutions
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-[#A5A09B]">
              {searchQuery
                ? `Showing ${articles.length} matching article${articles.length === 1 ? '' : 's'} for "${searchQuery}"`
                : 'Self-service guides maintained by the Maple Support team.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedKbCategory('')}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                selectedKbCategory === ''
                  ? 'border-[#E25303] bg-[#E25303] text-white dark:border-[#C65A24] dark:bg-[#C65A24]'
                  : 'border-slate-900/12 bg-white text-slate-700 hover:bg-slate-50 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#D2CCC6] dark:hover:bg-[#202024]'
              }`}
            >
              All Topics
            </button>
            {kbCategories.map((kc) => (
              <button
                key={kc.id}
                type="button"
                onClick={() => setSelectedKbCategory(kc.slug)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  selectedKbCategory === kc.slug
                    ? 'border-[#E25303] bg-[#E25303] text-white dark:border-[#C65A24] dark:bg-[#C65A24]'
                    : 'border-slate-900/12 bg-white text-slate-700 hover:bg-slate-50 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#D2CCC6] dark:hover:bg-[#202024]'
                }`}
              >
                {kc.name}
              </button>
            ))}
          </div>
        </div>

        {loadingKb ? (
          <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-8 text-center text-sm text-slate-500 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#A5A09B]">
            Loading Knowledge Base articles…
          </div>
        ) : searchQuery || selectedKbCategory ? (
          articles.length === 0 ? (
            <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-8 text-center dark:border-[#302A27] dark:bg-[#19191D]">
              <p className="text-sm font-semibold text-slate-900 dark:text-[#F5F3F1]">
                No matching help articles found.
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-[#A5A09B]">
                Try a different keyword or open a direct ticket with Maple Support.
              </p>
              <button
                type="button"
                onClick={() => navigateSupport('requests/new')}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
              >
                <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Submit a Support Request</span>
              </button>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {articles.map((article) => (
                <button
                  key={article.id}
                  type="button"
                  onClick={() => navigateSupport(`articles/${encodeURIComponent(article.slug)}`)}
                  className="flex flex-col justify-between rounded-2xl border border-slate-900/10 bg-white/95 p-5 text-left transition-all hover:border-[#E25303]/45 dark:border-[#302A27] dark:bg-[#19191D] dark:hover:border-[#E47735]/50 dark:hover:bg-[#202024]"
                >
                  <div>
                    <span className="text-[11px] font-semibold text-[#E25303] uppercase dark:text-[#F09A5A]">
                      {article.sectionName}
                    </span>
                    <h3 className="mt-1 font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                      {article.title}
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                      {article.excerpt}
                    </p>
                  </div>
                  <div className="mt-4 flex items-center justify-between text-[11px] text-slate-500 dark:text-[#A5A09B]">
                    <span className="inline-flex items-center gap-3 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Eye className="h-3 w-3" aria-hidden="true" />
                        {article.viewsCount}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                        {article.helpfulYes}
                      </span>
                    </span>
                    <span>Updated {formatShortDate(article.updatedAtIso)}</span>
                  </div>
                </button>
              ))}
            </div>
          )
        ) : (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-2">
              {/* Popular Articles */}
              <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-6 dark:border-[#302A27] dark:bg-[#19191D]">
                <h3 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                  Popular Articles
                </h3>
                {popularArticles.length === 0 ? (
                  <p className="mt-4 text-xs text-slate-500 dark:text-[#A5A09B]">
                    No article views or helpful votes recorded yet.
                  </p>
                ) : (
                  <div className="mt-4 divide-y divide-slate-900/8 dark:divide-[#302A27]">
                    {popularArticles.map((article) => (
                      <button
                        key={article.id}
                        type="button"
                        onClick={() => navigateSupport(`articles/${encodeURIComponent(article.slug)}`)}
                        className="flex w-full items-start justify-between gap-3 py-3 text-left transition-colors hover:text-[#E25303] dark:hover:text-[#F09A5A]"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-[#F5F3F1]">
                            {article.title}
                          </p>
                          <p className="mt-0.5 line-clamp-1 text-xs text-slate-500 dark:text-[#A5A09B]">
                            {article.excerpt}
                          </p>
                          <p className="mt-1 flex items-center gap-3 text-[11px] text-slate-500 tabular-nums dark:text-[#A5A09B]">
                            <span className="inline-flex items-center gap-1">
                              <Eye className="h-3 w-3" aria-hidden="true" />
                              {article.viewsCount} {article.viewsCount === 1 ? 'view' : 'views'}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                              {article.helpfulYes} helpful
                            </span>
                          </p>
                        </div>
                        <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-slate-400 dark:text-[#A5A09B]" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Recently Updated Articles */}
              <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-6 dark:border-[#302A27] dark:bg-[#19191D]">
                <h3 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                  Recently Updated Articles
                </h3>
                {recentArticles.length === 0 ? (
                  <p className="mt-4 text-xs text-slate-500 dark:text-[#A5A09B]">
                    No published help articles yet.
                  </p>
                ) : (
                  <div className="mt-4 divide-y divide-slate-900/8 dark:divide-[#302A27]">
                    {recentArticles.map((article) => (
                      <button
                        key={article.id}
                        type="button"
                        onClick={() => navigateSupport(`articles/${encodeURIComponent(article.slug)}`)}
                        className="flex w-full items-start justify-between gap-3 py-3 text-left transition-colors hover:text-[#E25303] dark:hover:text-[#F09A5A]"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-[#F5F3F1]">
                            {article.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums dark:text-[#A5A09B]">
                            {article.sectionName} · {article.viewsCount}{' '}
                            {article.viewsCount === 1 ? 'view' : 'views'} · Updated{' '}
                            {formatShortDate(article.updatedAtIso)}
                          </p>
                        </div>
                        <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-slate-400 dark:text-[#A5A09B]" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {articles.length > 0 && (
              <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-6 dark:border-[#302A27] dark:bg-[#19191D]">
                <h3 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                  All Guides
                </h3>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {articles.map((article) => (
                    <button
                      key={article.id}
                      type="button"
                      onClick={() => navigateSupport(`articles/${encodeURIComponent(article.slug)}`)}
                      className="flex flex-col justify-between rounded-xl border border-slate-900/10 bg-slate-50/75 p-4 text-left transition-colors hover:border-[#E25303]/45 dark:border-[#302A27] dark:bg-[#141416] dark:hover:border-[#E47735]/50"
                    >
                      <div>
                        <span className="text-[10px] font-semibold tracking-wider text-[#E25303] uppercase dark:text-[#F09A5A]">
                          {article.sectionName}
                        </span>
                        <p className="mt-1 text-sm font-bold text-slate-900 dark:text-[#F5F3F1]">
                          {article.title}
                        </p>
                        <p className="mt-1 line-clamp-2 text-xs text-slate-600 dark:text-[#A5A09B]">
                          {article.excerpt}
                        </p>
                      </div>
                      <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500 tabular-nums dark:text-[#A5A09B]">
                        <span className="inline-flex items-center gap-2.5">
                          <span className="inline-flex items-center gap-1">
                            <Eye className="h-3 w-3" aria-hidden="true" />
                            {article.viewsCount}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                            {article.helpfulYes}
                          </span>
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Contact Support Footer Card */}
      <section className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-slate-900/10 bg-white/95 p-6 sm:flex-row sm:items-center dark:border-[#302A27] dark:bg-[#19191D]">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-950 dark:text-[#F5F3F1]">
            Still need direct assistance?
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
            Open a support request with crash logs, screenshots, or transaction details and track
            every response in your Maple Support portal and email inbox.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigateSupport('requests/new')}
            className="inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
          >
            <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Contact Support</span>
          </button>
        </div>
      </section>
    </div>
  );
}
