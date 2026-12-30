import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bug,
  Cpu,
  Download,
  Eye,
  FilePlus2,
  Gauge,
  HelpCircle,
  Inbox,
  LifeBuoy,
  Receipt,
  Rocket,
  Search,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  ThumbsUp,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import kbAccountLinkingIcon from '../../assets/images/kb-account-linking.png';
import kbFpsTroubleshootingIcon from '../../assets/images/kb-fps-troubleshooting.png';
import kbGettingStartedIcon from '../../assets/images/kb-getting-started.png';
import kbStoreShardsIcon from '../../assets/images/kb-store-shards.png';
import {mapleApiRequest, usePlatform} from '../../context/PlatformContext';
import {getSupportAccountSignInUrl} from '../../lib/surface';
import type {
  PublicSupportConfig,
  SupportKbArticleSummaryDto,
  SupportKbCategoryDto,
} from '../../types/support';
import {MapleSelect} from '../MapleSelect';
import {
  normalizeKbSortOrder,
  sortKbArticles,
  SUPPORT_KB_SORT_OPTIONS,
  type KbArticleSortOrder,
} from '../../../shared/supportKbVisuals';
import {getKbIconComponent, getKbIconTileClasses} from './KbVisual';
import {formatShortDate, MAPLE_SUPPORT_LOGO_URL} from './SupportBadges';
import {SupportBreadcrumbs, type SupportBreadcrumbItem} from './SupportBreadcrumbs';

interface HelpCenterHomeProps {
  config: PublicSupportConfig | null;
}

interface CategoryVisualStyle {
  imageSrc?: string;
  icon: typeof BookOpen;
  tileClass: string;
  iconClass: string;
}

function getCategoryVisualStyle(category: SupportKbCategoryDto): CategoryVisualStyle {
  if (category.imageUrl) {
    const pickedIcon = getKbIconComponent(category.iconName);
    const palette = getKbIconTileClasses(category.iconName);
    return {
      imageSrc: category.imageUrl,
      icon: pickedIcon ?? HelpCircle,
      tileClass: palette.tileClass,
      iconClass: palette.iconClass,
    };
  }

  const pickedIcon = getKbIconComponent(category.iconName);
  const slugKey = `${category.slug} ${category.name}`.toLowerCase();

  if (pickedIcon) {
    const palette = getKbIconTileClasses(category.iconName);
    // Preserve built-in illustrated icons on default seeded categories when no custom image is set.
    const matchesSeededGettingStarted =
      category.iconName === 'Rocket' &&
      (slugKey.includes('getting') || slugKey.includes('launcher') || slugKey.includes('start'));
    const matchesSeededAccount =
      category.iconName === 'UserCheck' &&
      (slugKey.includes('account') || slugKey.includes('link'));
    const matchesSeededPerformance =
      category.iconName === 'Cpu' &&
      (slugKey.includes('fps') || slugKey.includes('crash') || slugKey.includes('troubleshoot'));
    const matchesSeededStore =
      category.iconName === 'ShoppingBag' &&
      (slugKey.includes('store') || slugKey.includes('shard') || slugKey.includes('maple'));

    if (matchesSeededGettingStarted) return {...palette, icon: pickedIcon, imageSrc: kbGettingStartedIcon};
    if (matchesSeededAccount) return {...palette, icon: pickedIcon, imageSrc: kbAccountLinkingIcon};
    if (matchesSeededPerformance) return {...palette, icon: pickedIcon, imageSrc: kbFpsTroubleshootingIcon};
    if (matchesSeededStore) return {...palette, icon: pickedIcon, imageSrc: kbStoreShardsIcon};

    return {...palette, icon: pickedIcon};
  }

  const key = `${category.iconName ?? ''} ${category.slug} ${category.name}`.toLowerCase();

  if (key.includes('rocket') || key.includes('getting') || key.includes('launcher') || key.includes('start')) {
    return {
      imageSrc: kbGettingStartedIcon,
      icon: Rocket,
      tileClass: 'bg-[#FFF3EB] border border-[#E25303]/15 dark:bg-[#2A201B] dark:border-[#F09A5A]/20',
      iconClass: 'text-[#E25303] dark:text-[#F09A5A]',
    };
  }
  if (key.includes('user') || key.includes('account') || key.includes('link')) {
    return {
      imageSrc: kbAccountLinkingIcon,
      icon: UserCheck,
      tileClass: 'bg-[#EEF4FF] border border-blue-500/15 dark:bg-[#1B2230] dark:border-blue-400/20',
      iconClass: 'text-blue-600 dark:text-blue-400',
    };
  }
  if (key.includes('cpu') || key.includes('fps') || key.includes('crash') || key.includes('troubleshoot')) {
    return {
      imageSrc: kbFpsTroubleshootingIcon,
      icon: Cpu,
      tileClass: 'bg-[#ECFDF5] border border-emerald-500/15 dark:bg-[#172824] dark:border-emerald-400/20',
      iconClass: 'text-emerald-600 dark:text-emerald-400',
    };
  }
  if (key.includes('shopping') || key.includes('store') || key.includes('shard') || key.includes('billing') || key.includes('maple')) {
    return {
      imageSrc: kbStoreShardsIcon,
      icon: ShoppingBag,
      tileClass: 'bg-[#FFF8EB] border border-amber-500/15 dark:bg-[#2A2317] dark:border-amber-400/20',
      iconClass: 'text-amber-600 dark:text-amber-400',
    };
  }
  if (key.includes('shield') || key.includes('safety') || key.includes('privacy') || key.includes('security')) {
    return {
      icon: Shield,
      tileClass: 'bg-violet-50 border border-violet-500/15 dark:bg-violet-500/10 dark:border-violet-400/20',
      iconClass: 'text-violet-600 dark:text-violet-300',
    };
  }
  if (key.includes('wrench') || key.includes('mod') || key.includes('setting')) {
    return {
      icon: Wrench,
      tileClass: 'bg-cyan-50 border border-cyan-500/15 dark:bg-cyan-500/10 dark:border-cyan-400/20',
      iconClass: 'text-cyan-600 dark:text-cyan-300',
    };
  }
  if (key.includes('sparkle') || key.includes('cosmetic') || key.includes('cape')) {
    return {
      icon: Sparkles,
      tileClass: 'bg-pink-50 border border-pink-500/15 dark:bg-pink-500/10 dark:border-pink-400/20',
      iconClass: 'text-pink-600 dark:text-pink-300',
    };
  }
  if (key.includes('life') || key.includes('support')) {
    return {
      icon: LifeBuoy,
      tileClass: 'bg-orange-50 border border-orange-500/15 dark:bg-orange-500/10 dark:border-orange-400/20',
      iconClass: 'text-orange-600 dark:text-orange-300',
    };
  }
  return {
    icon: HelpCircle,
    tileClass: 'bg-slate-100 border border-slate-900/10 dark:bg-white/[0.06] dark:border-white/10',
    iconClass: 'text-slate-700 dark:text-slate-200',
  };
}

function getArticleSectionIcon(article: SupportKbArticleSummaryDto): {
  icon: typeof BookOpen;
  className: string;
} {
  const pickedIcon = getKbIconComponent(article.iconName);
  if (pickedIcon) {
    const palette = getKbIconTileClasses(article.iconName);
    return {icon: pickedIcon, className: palette.iconClass};
  }
  const key = `${article.sectionName ?? ''} ${article.title}`.toLowerCase();
  if (key.includes('install') || key.includes('download') || key.includes('beta') || key.includes('launch')) {
    return {icon: Download, className: 'text-[#E25303] dark:text-[#F09A5A]'};
  }
  if (key.includes('verif') || key.includes('link') || key.includes('account') || key.includes('discord')) {
    return {icon: ShieldCheck, className: 'text-blue-600 dark:text-blue-400'};
  }
  if (key.includes('fps') || key.includes('perform') || key.includes('setting') || key.includes('optim')) {
    return {icon: Gauge, className: 'text-emerald-600 dark:text-emerald-400'};
  }
  if (key.includes('crash') || key.includes('log') || key.includes('diagnost') || key.includes('bug')) {
    return {icon: Bug, className: 'text-rose-600 dark:text-rose-400'};
  }
  if (key.includes('bill') || key.includes('transact') || key.includes('tebex') || key.includes('shard') || key.includes('maple+')) {
    return {icon: Receipt, className: 'text-amber-600 dark:text-amber-400'};
  }
  return {icon: BookOpen, className: 'text-slate-600 dark:text-[#A5A09B]'};
}

function CategoryIconArtwork({
  category,
  visual,
}: {
  category: SupportKbCategoryDto;
  visual: CategoryVisualStyle;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const Icon = visual.icon;

  useEffect(() => {
    setImgFailed(false);
  }, [visual.imageSrc]);

  if (visual.imageSrc && !imgFailed) {
    return (
      <div className="flex h-20 w-20 shrink-0 items-center justify-center transition-transform duration-200 group-hover:-translate-y-0.5">
        <img
          src={visual.imageSrc}
          alt={`${category.name} icon`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-20 w-20 rounded-2xl object-contain select-none"
          draggable={false}
        />
      </div>
    );
  }

  return (
    <div
      className={`inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl ${visual.tileClass}`}
    >
      <Icon className={`h-7 w-7 ${visual.iconClass}`} aria-hidden="true" />
    </div>
  );
}

function ArticleVisualBadge({article}: {article: SupportKbArticleSummaryDto}) {
  const [imgFailed, setImgFailed] = useState(false);
  const sectionMeta = getArticleSectionIcon(article);
  const ArticleIcon = sectionMeta.icon;

  useEffect(() => {
    setImgFailed(false);
  }, [article.imageUrl]);

  if (article.imageUrl && !imgFailed) {
    return (
      <img
        src={article.imageUrl}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className="h-9 w-9 shrink-0 rounded-xl border border-slate-900/10 bg-slate-50 object-cover dark:border-[#302A27] dark:bg-[#141416]"
        draggable={false}
      />
    );
  }

  return <ArticleIcon className={`h-3.5 w-3.5 shrink-0 ${sectionMeta.className}`} aria-hidden="true" />;
}

function readCategoryFromUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (new URLSearchParams(window.location.search).get('category') ?? '').trim();
  } catch {
    return '';
  }
}

function readSortFromUrl(): KbArticleSortOrder {
  if (typeof window === 'undefined') return 'best_match';
  try {
    return normalizeKbSortOrder(new URLSearchParams(window.location.search).get('sort'));
  } catch {
    return 'best_match';
  }
}

function syncCategoryUrl(slug: string, sortOrder?: KbArticleSortOrder): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (slug) url.searchParams.set('category', slug);
    else url.searchParams.delete('category');
    if (sortOrder !== undefined) {
      if (slug && sortOrder !== 'best_match') url.searchParams.set('sort', sortOrder);
      else if (sortOrder !== 'best_match' && url.searchParams.get('category')) {
        url.searchParams.set('sort', sortOrder);
      } else url.searchParams.delete('sort');
    }
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // Ignore restricted history API contexts
  }
}

function syncSortUrl(sortOrder: KbArticleSortOrder): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (sortOrder !== 'best_match') url.searchParams.set('sort', sortOrder);
    else url.searchParams.delete('sort');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // Ignore restricted history API contexts
  }
}

export function HelpCenterHome({config: _config}: HelpCenterHomeProps) {
  const {account, navigateSupport} = usePlatform();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedKbCategory, setSelectedKbCategory] = useState<string>(() => readCategoryFromUrl());
  const [sortOrder, setSortOrder] = useState<KbArticleSortOrder>(() => readSortFromUrl());
  const [kbCategories, setKbCategories] = useState<SupportKbCategoryDto[]>([]);
  const [articles, setArticles] = useState<SupportKbArticleSummaryDto[]>([]);
  const [loadingKb, setLoadingKb] = useState(true);

  useEffect(() => {
    const handlePop = () => {
      setSelectedKbCategory(readCategoryFromUrl());
      setSortOrder(readSortFromUrl());
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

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

  const orderedArticles = useMemo(
    () => sortKbArticles(articles, sortOrder, Boolean(searchQuery.trim())),
    [articles, sortOrder, searchQuery],
  );

  const isViewingArticles = Boolean(searchQuery.trim() || selectedKbCategory);

  const handleSortChange = (next: KbArticleSortOrder) => {
    setSortOrder(next);
    syncSortUrl(next);
  };

  const handleResetHome = () => {
    setSelectedKbCategory('');
    setSearchQuery('');
    syncCategoryUrl('', sortOrder);
  };

  const handleSelectCategory = (slug: string) => {
    setSelectedKbCategory(slug);
    setSearchQuery('');
    syncCategoryUrl(slug, sortOrder);
    const el = document.getElementById('kb-solutions');
    el?.scrollIntoView({behavior: 'smooth', block: 'start'});
  };

  const breadcrumbItems = useMemo<SupportBreadcrumbItem[]>(() => {
    if (!isViewingArticles) return [];
    const items: SupportBreadcrumbItem[] = [{label: 'Support Home', onClick: handleResetHome}];
    if (selectedKbCategory && activeCategory) {
      if (searchQuery.trim()) {
        items.push({
          label: activeCategory.name,
          onClick: () => setSearchQuery(''),
        });
        items.push({label: `Search: "${searchQuery.trim()}"`});
      } else {
        items.push({label: activeCategory.name});
      }
    } else if (searchQuery.trim()) {
      items.push({label: `Search: "${searchQuery.trim()}"`});
    } else if (selectedKbCategory) {
      items.push({label: selectedKbCategory});
    }
    return items;
  }, [isViewingArticles, selectedKbCategory, activeCategory, searchQuery]);

  return (
    <div className="space-y-10">
      {/* Help Center Hero */}
      <section className="relative overflow-hidden rounded-2xl border border-slate-900/10 bg-white/95 p-6 sm:p-10 dark:border-[#302A27] dark:bg-[#19191D]">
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
              className="inline-flex items-center gap-2 rounded-xl border border-slate-900/12 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:border-slate-900/25 hover:text-[#E25303] dark:border-[#302A27] dark:bg-[#202024] dark:text-[#F5F3F1] dark:hover:border-white/25 dark:hover:text-[#F09A5A]"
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
              className="inline-flex items-center gap-2 rounded-xl border border-slate-900/12 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:border-slate-900/25 hover:text-[#E25303] dark:border-[#302A27] dark:bg-[#202024] dark:text-[#F5F3F1] dark:hover:border-white/25 dark:hover:text-[#F09A5A]"
            >
              <Inbox className="h-4 w-4" aria-hidden="true" />
              <span>View My Requests</span>
            </button>
          </div>
        </div>
      </section>

      {/* Knowledge Base Categories Grid / Category Articles View */}
      <section id="kb-solutions" className="scroll-mt-24 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1.5">
            {isViewingArticles && <SupportBreadcrumbs items={breadcrumbItems} className="mb-1" />}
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
          {isViewingArticles && (
            <div className="flex shrink-0 items-center gap-2.5">
              <label
                htmlFor="kb-article-sort"
                className="text-xs font-semibold text-slate-600 dark:text-[#A5A09B]"
              >
                Sort by
              </label>
              <MapleSelect
                id="kb-article-sort"
                value={sortOrder}
                options={SUPPORT_KB_SORT_OPTIONS}
                onChange={handleSortChange}
                ariaLabel="Sort articles"
                className="w-44"
                buttonClassName="rounded-xl border-slate-900/12 bg-white px-3.5 py-2.5 text-xs font-semibold shadow-xs dark:border-[#302A27] dark:bg-[#19191D] dark:hover:border-white/25"
              />
            </div>
          )}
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
                  onClick={handleResetHome}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-900/12 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-slate-900/25 hover:text-[#E25303] dark:border-[#302A27] dark:bg-[#202024] dark:text-[#F5F3F1]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>All Categories</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigateSupport('requests/new')}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
                >
                  <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Submit a Support Request</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {orderedArticles.map((article) => (
                <button
                  key={article.id}
                  type="button"
                  onClick={() => navigateSupport(`articles/${encodeURIComponent(article.slug)}`)}
                  className="group flex flex-col justify-between rounded-2xl border border-slate-900/10 bg-white/95 p-5 text-left transition-colors hover:border-slate-900/25 hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E25303] dark:border-[#302A27] dark:bg-[#19191D] dark:hover:border-white/25 dark:hover:bg-[#202025]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-[11px] font-semibold tracking-wider text-slate-500 uppercase dark:text-[#A5A09B]">
                        <ArticleVisualBadge article={article} />
                        <span>{article.sectionName || activeCategory?.name || 'Guide'}</span>
                      </span>
                      <ArrowRight
                        className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-700 dark:text-[#A5A09B] dark:group-hover:text-[#F5F3F1]"
                        aria-hidden="true"
                      />
                    </div>
                    <h3 className="mt-2 font-display text-base font-bold text-slate-950 transition-colors group-hover:text-[#C74602] dark:text-[#F5F3F1] dark:group-hover:text-[#F09A5A]">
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
              const count = category.articleCount ?? 0;
              return (
                <button
                  key={category.id}
                  type="button"
                  onClick={() => handleSelectCategory(category.slug)}
                  className="group relative flex min-h-[228px] flex-col justify-between rounded-3xl border border-slate-900/[0.08] bg-white/95 p-7 text-left transition-colors duration-150 hover:border-slate-900/20 hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E25303] dark:border-white/[0.08] dark:bg-[#19191D] dark:hover:border-white/20 dark:hover:bg-[#202025]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <CategoryIconArtwork category={category} visual={visual} />
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-slate-900/[0.05] text-slate-500 transition-colors group-hover:bg-slate-900/[0.09] group-hover:text-slate-900 dark:bg-white/[0.06] dark:text-[#A5A09B] dark:group-hover:bg-white/[0.12] dark:group-hover:text-white">
                      <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </span>
                  </div>

                  <div className="mt-5">
                    <h3 className="font-display text-xl font-extrabold tracking-tight text-slate-950 transition-colors group-hover:text-[#C74602] dark:text-[#F5F3F1] dark:group-hover:text-[#F09A5A]">
                      {category.name}
                    </h3>
                    <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                      {category.description}
                    </p>
                    {count > 0 && (
                      <p className="mt-3 text-xs font-semibold text-slate-500 dark:text-[#A5A09B]">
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
