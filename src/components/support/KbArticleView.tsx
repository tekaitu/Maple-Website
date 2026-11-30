import {ArrowLeft, ArrowRight, Eye, FilePlus2, ThumbsDown, ThumbsUp} from 'lucide-react';
import {useEffect, useState} from 'react';
import {mapleApiRequest, usePlatform} from '../../context/PlatformContext';
import type {SupportKbArticleDetailDto} from '../../types/support';
import {SafeArticleContent} from './SafeArticleContent';
import {formatShortDateTime} from './SupportBadges';

export function KbArticleView({slug}: {slug: string}) {
  const {navigateSupport} = usePlatform();
  const [article, setArticle] = useState<SupportKbArticleDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [voting, setVoting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void mapleApiRequest<{article?: SupportKbArticleDetailDto}>(
      `/api/v1/support/kb/articles/${encodeURIComponent(slug)}`,
    )
      .then((res) => {
        if (cancelled) return;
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

  const handleVote = async (vote: 'yes' | 'no') => {
    if (!article || voting) return;
    setVoting(true);
    const res = await mapleApiRequest<{
      helpfulYes: number;
      helpfulNo: number;
      viewerVote: 'yes' | 'no';
    }>(`/api/v1/support/kb/articles/${encodeURIComponent(article.slug)}/vote`, {
      method: 'POST',
      body: JSON.stringify({vote}),
    });
    setVoting(false);
    if (res.ok) {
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
      <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-8 text-center dark:border-[#302A27] dark:bg-[#19191D]">
        <p className="text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
          {error ?? 'Article not found.'}
        </p>
        <button
          type="button"
          onClick={() => navigateSupport()}
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Help Center</span>
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <button
        type="button"
        onClick={() => navigateSupport()}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#E25303] dark:text-[#A5A09B] dark:hover:text-[#F09A5A]"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Back to Help Center</span>
      </button>

      <article className="rounded-2xl border border-slate-900/10 bg-white/95 p-6 shadow-xs sm:p-8 dark:border-[#302A27] dark:bg-[#19191D]">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-[#A5A09B]">
          <span className="font-semibold text-[#E25303] uppercase dark:text-[#F09A5A]">
            {article.sectionName}
          </span>
          <span>·</span>
          <span>By {article.authorName}</span>
          <span>·</span>
          <span>Updated {formatShortDateTime(article.updatedAtIso)}</span>
          <span>·</span>
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            {article.viewsCount} views
          </span>
        </div>

        <h1 className="mt-3 font-display text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl dark:text-[#F5F3F1]">
          {article.title}
        </h1>
        {article.excerpt && (
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
            {article.excerpt}
          </p>
        )}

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

        {/* Helpfulness Vote */}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-900/10 bg-slate-50/90 px-5 py-4 dark:border-[#302A27] dark:bg-[#141416]">
          <div>
            <p className="text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
              Was this article helpful?
            </p>
            <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
              {article.helpfulYes} found this helpful · {article.helpfulNo} did not
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={voting}
              onClick={() => void handleVote('yes')}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                article.viewerVote === 'yes'
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-slate-900/12 bg-white text-slate-800 hover:border-emerald-600/40 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]'
              }`}
            >
              <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Yes ({article.helpfulYes})</span>
            </button>
            <button
              type="button"
              disabled={voting}
              onClick={() => void handleVote('no')}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                article.viewerVote === 'no'
                  ? 'border-red-600 bg-red-600 text-white'
                  : 'border-slate-900/12 bg-white text-slate-800 hover:border-red-600/40 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]'
              }`}
            >
              <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
              <span>No ({article.helpfulNo})</span>
            </button>
          </div>
        </div>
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
