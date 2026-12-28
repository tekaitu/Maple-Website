import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Cpu,
  Eye,
  FilePlus2,
  HelpCircle,
  Inbox,
  LifeBuoy,
  Rocket,
  Search,
  Shield,
  ShoppingBag,
  Sparkles,
  ThumbsUp,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import {mapleApiRequest, usePlatform} from '../../context/PlatformContext';
import {getSupportAccountSignInUrl} from '../../lib/surface';
import type {
  PublicSupportConfig,
  SupportKbArticleSummaryDto,
  SupportKbCategoryDto,
} from '../../types/support';
import {formatShortDate, MAPLE_SUPPORT_LOGO_URL} from './SupportBadges';

interface HelpCenterHomeProps {
  config: PublicSupportConfig | null;
}

interface CategoryVisualStyle {
  icon: typeof BookOpen;
  tileClass: string;
  iconClass: string;
  ringClass: string;
}

function getCategoryVisualStyle(category: SupportKbCategoryDto): CategoryVisualStyle {
  const key = `${category.iconName ?? ''} ${category.slug} ${category.name}`.toLowerCase();

  if (key.includes('rocket') || key.includes('getting') || key.includes('launcher') || key.includes('start')) {
    return {
      icon: Rocket,
      tileClass:
        'bg-gradient-to-br from-[#FF7B33] to-[#D94B02] shadow-[0_14px_30px_rgba(226,83,3,0.28)] dark:from-[#E26222] dark:to-[#9F3306]',
      iconClass: 'text-white',
      ringClass: 'ring-[#E25303]/20 dark:ring-[#F09A5A]/20',
    };
  }
  if (key.includes('user') || key.includes('account') || key.includes('link')) {
    return {
      icon: UserCheck,
      tileClass:
        'bg-gradient-to-br from-[#4F8EF7] to-[#2563EB] shadow-[0_14px_30px_rgba(37,99,235,0.25)] dark:from-[#3B82F6] dark:to-[#1D4ED8]',
      iconClass: 'text-white',
      ringClass: 'ring-blue-500/20 dark:ring-blue-400/20',
    };
  }
  if (key.includes('cpu') || key.includes('fps') || key.includes('crash') || key.includes('troubleshoot')) {
    return {
      icon: Cpu,
      tileClass:
        'bg-gradient-to-br from-[#10B981] to-[#047857] shadow-[0_14px_30px_rgba(16,185,129,0.25)] dark:from-[#10B981] dark:to-[#065F46]',
      iconClass: 'text-white',
      ringClass: 'ring-emerald-500/20 dark:ring-emerald-400/20',
    };
  }
  if (key.includes('shopping') || key.includes('store') || key.includes('shard') || key.includes('billing') || key.includes('maple')) {
    return {
      icon: ShoppingBag,
      tileClass:
        'bg-gradient-to-br from-[#F59E0B] to-[#D97706] shadow-[0_14px_30px_rgba(245,158,11,0.28)] dark:from-[#F59E0B] dark:to-[#B45309]',
      iconClass: 'text-white',
      ringClass: 'ring-amber-500/25 dark:ring-amber-400/20',
    };
  }
  if (key.includes('shield') || key.includes('safety') || key.includes('privacy') || key.includes('security')) {
    return {
      icon: Shield,
      tileClass:
        'bg-gradient-to-br from-[#8B5CF6] to-[#6D28D9] shadow-[0_14px_30px_rgba(139,92,246,0.25)]',
      iconClass: 'text-white',
      ringClass: 'ring-violet-500/20',
    };
  }
  if (key.includes('wrench') || key.includes('mod') || key.includes('setting')) {
    return {
      icon: Wrench,
      tileClass:
        'bg-gradient-to-br from-[#06B6D4] to-[#0E7490] shadow-[0_14px_30px_rgba(6,182,212,0.25)]',
      iconClass: 'text-white',
      ringClass: 'ring-cyan-500/20',
    };
  }
  if (key.includes('sparkle') || key.includes('cosmetic') || key.includes('cape')) {
    return {
      icon: Sparkles,
      tileClass:
        'bg-gradient-to-br from-[#EC4899] to-[#BE185D] shadow-[0_14px_30px_rgba(236,72,153,0.25)]',
      iconClass: 'text-white',
      ringClass: 'ring-pink-500/20',
    };
  }
  if (key.includes('life') || key.includes('support')) {
    return {
      icon: LifeBuoy,
      tileClass:
        'bg-gradient-to-br from-[#F97316] to-[#C2410C] shadow-[0_14px_30px_rgba(249,115,22,0.25)]',
      iconClass: 'text-white',
      ringClass: 'ring-orange-500/20',
    };
  }
  return {
    icon: HelpCircle,
    tileClass:
      'bg-gradient-to-br from-[#E25303] to-[#B43F02] shadow-[0_14px_30px_rgba(226,83,3,0.24)]',
    iconClass: 'text-white',
    ringClass: 'ring-[#E25303]/20',
  };
}

export function HelpCenterHome({config: _config}: HelpCenterHomeProps) {
  const {account, navigateSupport} = usePlatform();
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

  const activeCategory = useMemo(
    () => kbCategories.find((c) => c.slug === selectedKbCategory) ?? null,
    [kbCategories, selectedKbCategory],
  );

  const isViewingArticles = Boolean(searchQuery.trim() || selectedKbCategory);

  const handleSelectCategory = (slug: string) => {
    setSelectedKbCategory(slug);
    setSearchQuery('');
    const el = document.getElementById('kb-solutions');
    el?.scrollIntoView({behavior: 'smooth', block: 'start'});
  };

  return (
    <div className="space-y-10">
      {/* Help Center Hero */}
      <section className="relative overflow-hidden rounded-2xl border border-[#E25303]/15 bg-white/95 p-6 shadow-xs sm:p-10 dark:border-[#302A27] dark:bg-[#19191D]">
        <div className="mx-auto max-w-3xl text-center">
          <div className="inline-flex items-center gap-2.5 text-sm font-bold tracking-wider text-[#E25303] uppercase dark:text-[#F09A5A]">
            <img
              src={MAPLE_SUPPORT_LOGO_URL}
              alt="Maple Support"
              className="h-10 w-10 shrink-0 rounded-xl object-contain sm:h-11 sm:w-11"
            />
            <span>Maple Help Center</span>
          </div>
          <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl dark:text-[#F5F3F1]">
            How can Maple Support help you today?
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-slate-600 sm:text-base dark:text-[#A5A09B]">
            Choose a category below, search official troubleshooting guides, or open a tracked
            support request linked to your Maple Account.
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
              className="w-full rounded-xl border border-slate-900/12 bg-slate-50 py-3.5 pr-10 pl-11 text-sm text-slate-950 placeholder:text-slate-400 focus:border-[#E25303] focus:bg-white focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1] dark:placeholder:text-[#A5A09B] dark:focus:border-[#E47735] dark:focus:bg-[#19191D]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute top-1/2 right-3 -translate-y-1/2 rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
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
              <span>Browse Categories</span>
            </a>
            <button
              type="button"
              onClick={() =>
                account
                  ? navigateSupport('requests')
                  : window.location.assign(getSupportAccountSignInUrl('/requests'))
              }
              className="inline-flex items-center gap-2 rounded-xl border border-slate-900/12 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:border-[#E25303]/45 hover:text-[#E25303] dark:border-[#302A27] dark:bg-[#202024] dark:text-[#F5F3F1] dark:hover:border-[#E47735]/50 dark:hover:text-[#F09A5A]"
            >
              <Inbox className="h-4 w-4" aria-hidden="true" />
              <span>View My Requests</span>
            </button>
          </div>
        </div>
      </section>

      {/* Knowledge Base Categories Grid / Category Articles View */}
      <section id="kb-solutions" className="scroll-mt-24 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            {isViewingArticles && (
              <button
                type="button"
                onClick={() => {
                  setSelectedKbCategory('');
                  setSearchQuery('');
                }}
                className="mb-1 inline-flex items-center gap-1.5 text-xs font-semibold text-[#E25303] transition-colors hover:text-[#C74602] dark:text-[#F09A5A] dark:hover:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Back to Categories</span>
              </button>
            )}
            <h2 className="font-display text-2xl font-extrabold tracking-tight text-slate-950 dark:text-[#F5F3F1]">
              {searchQuery.trim()
                ? 'Search Results'
                : activeCategory
                  ? activeCategory.name
                  : 'Browse by Category'}
            </h2>
            <p className="text-sm text-slate-600 dark:text-[#A5A09B]">
              {searchQuery.trim()
                ? `Showing ${articles.length} matching article${articles.length === 1 ? '' : 's'} for "${searchQuery.trim()}"`
                : activeCategory
                  ? activeCategory.description
                  : 'Pick a topic to jump straight into its guides and troubleshooting articles.'}
            </p>
          </div>
        </div>

        {loadingKb && !isViewingArticles && kbCategories.length === 0 ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-[228px] animate-pulse rounded-3xl border border-slate-900/8 bg-white/80 dark:border-white/[0.08] dark:bg-[#19191D]"
              />
            ))}
          </div>
        ) : loadingKb && isViewingArticles ? (
          <div className="grid gap-4 md:grid-cols-2">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-36 animate-pulse rounded-2xl border border-slate-900/8 bg-white/80 dark:border-white/[0.08] dark:bg-[#19191D]"
              />
            ))}
          </div>
        ) : isViewingArticles ? (
          articles.length === 0 ? (
            <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-10 text-center dark:border-[#302A27] dark:bg-[#19191D]">
              <p className="text-sm font-semibold text-slate-900 dark:text-[#F5F3F1]">
                No matching help articles found.
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-[#A5A09B]">
                Try another category or open a direct ticket with Maple Support.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedKbCategory('');
                    setSearchQuery('');
                  }}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-900/12 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:border-[#E25303]/45 hover:text-[#E25303] dark:border-[#302A27] dark:bg-[#202024] dark:text-[#F5F3F1]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>All Categories</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigateSupport('requests/new')}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
                >
                  <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Submit a Support Request</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {articles.map((article) => (
                <button
                  key={article.id}
                  type="button"
                  onClick={() => navigateSupport(`articles/${encodeURIComponent(article.slug)}`)}
                  className="group flex flex-col justify-between rounded-2xl border border-slate-900/10 bg-white/95 p-5 text-left transition-all hover:-translate-y-0.5 hover:border-[#E25303]/45 hover:shadow-md dark:border-[#302A27] dark:bg-[#19191D] dark:hover:border-[#E47735]/50 dark:hover:bg-[#202024]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold tracking-wider text-[#E25303] uppercase dark:text-[#F09A5A]">
                        {article.sectionName || activeCategory?.name || 'Guide'}
                      </span>
                      <ArrowRight
                        className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-[#E25303] dark:text-[#A5A09B] dark:group-hover:text-[#F09A5A]"
                        aria-hidden="true"
                      />
                    </div>
                    <h3 className="mt-1.5 font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
                      {article.title}
                    </h3>
                    <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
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
        ) : kbCategories.length === 0 ? (
          <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-8 text-center text-sm text-slate-500 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#A5A09B]">
            No help categories are published yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {kbCategories.map((category) => {
              const visual = getCategoryVisualStyle(category);
              const Icon = visual.icon;
              const count = category.articleCount ?? 0;
              return (
                <button
                  key={category.id}
                  type="button"
                  onClick={() => handleSelectCategory(category.slug)}
                  className="group relative flex min-h-[228px] flex-col justify-between overflow-hidden rounded-3xl border border-slate-900/[0.08] bg-gradient-to-b from-white to-[#FFF4EC]/80 p-7 text-left shadow-[0_12px_32px_rgba(15,23,42,0.06)] transition-all duration-200 hover:-translate-y-1 hover:border-[#E25303]/40 hover:shadow-[0_20px_44px_rgba(226,83,3,0.14)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E25303] dark:border-white/[0.1] dark:bg-gradient-to-b dark:from-[#1D1D22] dark:to-[#151519] dark:shadow-[0_16px_38px_rgba(0,0,0,0.42)] dark:hover:border-[#F09A5A]/45 dark:hover:from-[#232127] dark:hover:to-[#18171C]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div
                      className={`inline-flex h-16 w-16 items-center justify-center rounded-2xl ring-4 transition-transform duration-200 group-hover:scale-105 group-hover:-rotate-2 ${visual.tileClass} ${visual.ringClass}`}
                    >
                      <Icon className={`h-8 w-8 ${visual.iconClass}`} aria-hidden="true" />
                    </div>
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-slate-900/[0.05] text-slate-500 transition-all group-hover:translate-x-0.5 group-hover:bg-[#E25303]/12 group-hover:text-[#E25303] dark:bg-white/[0.06] dark:text-[#A5A09B] dark:group-hover:bg-[#E25303]/20 dark:group-hover:text-[#F09A5A]">
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </span>
                  </div>

                  <div className="mt-7">
                    <h3 className="font-display text-xl font-extrabold tracking-tight text-slate-950 transition-colors group-hover:text-[#C74602] dark:text-[#F5F3F1] dark:group-hover:text-[#F09A5A]">
                      {category.name}
                    </h3>
                    <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                      {category.description}
                    </p>
                    {count > 0 && (
                      <p className="mt-3 text-xs font-semibold text-[#E25303] dark:text-[#F09A5A]">
                        {count} {count === 1 ? 'article' : 'articles'}
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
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
