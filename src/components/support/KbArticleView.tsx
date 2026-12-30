import {ArrowRight, Eye, FilePlus2, ThumbsDown, ThumbsUp} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import {mapleApiRequest, usePlatform} from '../../context/PlatformContext';
import type {SupportKbArticleDetailDto, SupportKbCategoryDto} from '../../types/support';
import {getKbIconComponent, getKbIconTileClasses} from './KbVisual';
import {SafeArticleContent} from './SafeArticleContent';
import {formatShortDate} from './SupportBadges';
import {SupportBreadcrumbs, type SupportBreadcrumbItem} from './SupportBreadcrumbs';

const recentArticleFetches = new Map<
  string,
  {
    promise: Promise<{
      status: number;
      ok: boolean;
      data: {article?: SupportKbArticleDetailDto; error?: string};
    }>;
    expiresAt: number;
  }
>();

function fetchKbArticleOnce(slug: string) {
  const now = Date.now();
  const cached = recentArticleFetches.get(slug);
  if (cached && cached.expiresAt > now) {
    return cached.promise;
  }
  const promise = mapleApiRequest<{article?: SupportKbArticleDetailDto}>(
    `/api/v1/support/kb/articles/${encodeURIComponent(slug)}`,
  );
  recentArticleFetches.set(slug, {promise, expiresAt: now + 1500});
  return promise;
}

export function KbArticleView({slug}: {slug: string}) {
  const {navigateSupport} = usePlatform();
  const [article, setArticle] = useState<SupportKbArticleDetailDto | null>(null);
  const [categories, setCategories] = useState<SupportKbCategoryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [voting, setVoting] = useState<'yes' | 'no' | null>(null);
  const [voteError, setVoteError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setVoteError(null);
    void Promise.all([
      fetchKbArticleOnce(slug),
      mapleApiRequest<{categories?: SupportKbCategoryDto[]}>('/api/v1/support/kb/articles'),
    ])
      .then(([res, catRes]) => {
        if (cancelled) return;
        if (catRes.ok) {
          setCategories(catRes.data.categories ?? []);
        }
        if (!res.ok || !res.data.article) {
          setError(res.data.error ?? 'Article not found.');
          setArticle(null);
        } else {
          setArticle(res.data.article);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const articleCategory = useMemo(
    () => (article ? categories.find((c) => c.id === article.categoryId) ?? null : null),
    [article, categories],
  );

  const breadcrumbItems = useMemo<SupportBreadcrumbItem[]>(() => {
    const items: SupportBreadcrumbItem[] = [
      {label: 'Support Home', onClick: () => navigateSupport('', '')},
    ];
    if (!article) {
      items.push({label: 'Article Not Found'});
      return items;
    }
    if (articleCategory) {
      items.push({
        label: articleCategory.name,
        onClick: () =>
          navigateSupport('', `category=${encodeURIComponent(articleCategory.slug)}`),
      });
    } else if (article.sectionName) {
      items.push({
        label: article.sectionName,
        onClick: () => navigateSupport('', ''),
      });
    }
    items.push({label: article.title});
    return items;
  }, [article, articleCategory, navigateSupport]);

  const handleVote = async (vote: 'yes' | 'no') => {
    if (!article || voting) return;
    setVoting(vote);
    setVoteError(null);
    try {
      const res = await mapleApiRequest<{
        helpfulYes: number;
        helpfulNo: number;
        viewerVote: 'yes' | 'no' | null;
      }>(`/api/v1/support/kb/articles/${encodeURIComponent(article.slug)}/vote`, {
        method: 'POST',
        body: JSON.stringify({vote}),
      });
      if (!res.ok) {
        setVoteError(res.data.error ?? 'Unable to record your vote.');
        return;
      }
      setArticle((prev) =>
        prev
          ? {
              ...prev,
              helpfulYes: res.data.helpfulYes,
              helpfulNo: res.data.helpfulNo,
              viewerVote: res.data.viewerVote,
            }
          : prev,
      );
    } finally {
      setVoting(null);
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-10 text-center text-sm text-slate-500 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#A5A09B]">
        Loading Knowledge Base article…
      </div>
    );
  }

  if (error || !article) {
    return (
      <div className="mx-auto max-w-4xl space-y-5">
        <SupportBreadcrumbs items={breadcrumbItems} />
        <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-8 text-center dark:border-[#302A27] dark:bg-[#19191D]">
          <p className="text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
            {error ?? 'Article not found.'}
          </p>
          <button
            type="button"
            onClick={() => navigateSupport('', '')}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
          >
            <span>Browse Support Home</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <SupportBreadcrumbs items={breadcrumbItems} />

      <article className="rounded-2xl border border-slate-900/10 bg-white/95 p-6 shadow-xs sm:p-8 dark:border-[#302A27] dark:bg-[#19191D]">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-[#A5A09B]">
          {(() => {
            const ArticleIcon = getKbIconComponent(article.iconName);
            const palette = getKbIconTileClasses(article.iconName);
            return ArticleIcon ? (
              <ArticleIcon className={`h-4 w-4 shrink-0 ${palette.iconClass}`} aria-hidden="true" />
            ) : null;
          })()}
          <span className="font-semibold text-[#E25303] uppercase dark:text-[#F09A5A]">
            {article.sectionName}
          </span>
          <span>·</span>
          <span>Updated {formatShortDate(article.updatedAtIso)}</span>
          <span>·</span>
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            {article.viewsCount} {article.viewsCount === 1 ? 'view' : 'views'}
          </span>
          <span>·</span>
          <span className="inline-flex items-center gap-1 tabular-nums">
            <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
            {article.helpfulYes} helpful
          </span>
        </div>

        <div className="mt-3 flex items-start gap-4">
          {article.imageUrl && (
            <img
              src={article.imageUrl}
              alt={`${article.title} image`}
              referrerPolicy="no-referrer"
              className="h-14 w-14 shrink-0 rounded-2xl border border-slate-900/10 bg-slate-50 object-contain dark:border-[#302A27] dark:bg-[#141416]"
            />
          )}
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl dark:text-[#F5F3F1]">
              {article.title}
            </h1>
            {article.excerpt && (
              <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                {article.excerpt}
              </p>
            )}
          </div>
        </div>

        <hr className="my-6 border-slate-900/10 dark:border-[#302A27]" />

        <SafeArticleContent content={article.content} />

        {article.tags.length > 0 && (
          <div className="mt-6 flex flex-wrap gap-1.5 border-t border-slate-900/8 pt-4 dark:border-[#302A27]">
            {article.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-md border border-slate-900/10 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-600 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#A5A09B]"
              >
                #{tag}
              </span>
            ))}
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-slate-900/10 pt-5 dark:border-[#302A27]">
          <div>
            <p className="text-xs font-bold text-slate-950 dark:text-[#F5F3F1]">
              Was this article helpful?
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
              {article.viewerVote
                ? `You voted "${article.viewerVote === 'yes' ? 'Yes' : 'No'}". You can update your vote anytime.`
                : 'Your feedback helps Maple Support prioritize documentation updates.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={voting !== null}
              onClick={() => void handleVote('yes')}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold tabular-nums transition-colors ${
                article.viewerVote === 'yes'
                  ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-600'
                  : 'border-slate-900/12 bg-slate-50 text-slate-700 hover:border-emerald-500/45 hover:text-emerald-700 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:text-emerald-300'
              }`}
            >
              <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Yes ({article.helpfulYes})</span>
            </button>
            <button
              type="button"
              disabled={voting !== null}
              onClick={() => void handleVote('no')}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold tabular-nums transition-colors ${
                article.viewerVote === 'no'
                  ? 'border-rose-600 bg-rose-600 text-white dark:border-rose-500 dark:bg-rose-600'
                  : 'border-slate-900/12 bg-slate-50 text-slate-700 hover:border-rose-500/45 hover:text-rose-700 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:text-rose-300'
              }`}
            >
              <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
              <span>No ({article.helpfulNo})</span>
            </button>
          </div>
        </div>
        {voteError && (
          <p className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">{voteError}</p>
        )}
      </article>

      {/* Related Articles */}
      {article.relatedArticles.length > 0 && (
        <section className="rounded-2xl border border-slate-900/10 bg-white/95 p-6 dark:border-[#302A27] dark:bg-[#19191D]">
          <h2 className="font-display text-base font-bold text-slate-950 dark:text-[#F5F3F1]">
            Related Articles
          </h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {article.relatedArticles.map((rel) => (
              <button
                key={rel.id}
                type="button"
                onClick={() => navigateSupport(`articles/${encodeURIComponent(rel.slug)}`)}
                className="flex items-start justify-between gap-2 rounded-xl border border-slate-900/10 bg-slate-50/80 p-3.5 text-left hover:border-[#E25303]/45 dark:border-[#302A27] dark:bg-[#141416] dark:hover:border-[#E47735]/50"
              >
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-[#F5F3F1]">
                    {rel.title}
                  </p>
                  <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                    {rel.excerpt}
                  </p>
                </div>
                <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-900/10 bg-white/95 p-5 dark:border-[#302A27] dark:bg-[#19191D]">
        <p className="text-xs text-slate-600 dark:text-[#A5A09B]">
          Didn&apos;t solve your issue? Our support team is ready to investigate directly.
        </p>
        <button
          type="button"
          onClick={() => navigateSupport('requests/new')}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
        >
          <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Submit a Request</span>
        </button>
      </div>
    </div>
  );
}
