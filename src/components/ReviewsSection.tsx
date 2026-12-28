import {BadgeCheck, Check} from 'lucide-react';
import {useState} from 'react';
import type {PlayerFeedbackReviewEntry} from '../../shared/homepageConfig';
import {useHomepageConfig} from '../context/HomepageConfigContext';
import {DiscordIcon} from './Icons';
import {Reveal} from './Reveal';

function ReviewCard({review, marquee}: {review: PlayerFeedbackReviewEntry; marquee?: boolean}) {
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [screenshotFailed, setScreenshotFailed] = useState(false);

  const showAvatar = Boolean(review.avatarUrl && !avatarFailed);
  const showScreenshot = Boolean(review.screenshotUrl && !screenshotFailed);

  return (
    <div className={marquee ? 'shrink-0 pr-4' : 'h-full'}>
      <article
        className={`flex h-full flex-col justify-between rounded-xl border border-[#3F4147] bg-[#313338] px-4 py-3.5 transition-colors duration-150 hover:bg-[#35373C] ${
          marquee ? 'w-[280px] sm:w-[300px]' : 'w-full'
        }`}
      >
        <div className="flex items-start gap-3">
          {showAvatar ? (
            <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-[#2B2D31]">
              <img
                src={review.avatarUrl!}
                alt={`${review.author} avatar`}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="h-full w-full scale-110 object-cover select-none"
                draggable={false}
              />
            </div>
          ) : (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E25303] text-[11px] font-bold text-white">
              {review.avatarInitials}
            </div>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[13px] font-semibold text-[#F2F3F5]">
                {review.author}
              </span>
              {review.verifiedFromFeedback ? (
                <BadgeCheck
                  aria-label="Verified feedback"
                  className="h-3.5 w-3.5 shrink-0 text-[#F09A5A]"
                />
              ) : (
                <DiscordIcon
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 text-[#949CF7]"
                />
              )}
            </div>

            <div className="mt-1 space-y-0.5 text-[13px] leading-[1.375] text-[#DBDEE1]">
              {review.lines.map((line, lineIndex) => (
                <p key={lineIndex} className="break-words">
                  {line}
                </p>
              ))}
            </div>

            {showScreenshot ? (
              <div className="mt-2.5 overflow-hidden rounded-lg border border-[#1E1F22]">
                <img
                  src={review.screenshotUrl!}
                  alt={`${review.author} feedback screenshot`}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={() => setScreenshotFailed(true)}
                  className="h-24 w-full object-cover object-center select-none"
                  draggable={false}
                />
              </div>
            ) : null}
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 pl-12 text-[11px]">
          <span className="truncate font-medium text-[#F09A5A]">
            {review.sourceLabel ? `${review.highlight} · ${review.sourceLabel}` : review.highlight}
          </span>
          {review.reactionCount ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#E25303]/45 bg-[#E25303]/20 px-1.5 py-0.5 font-semibold tabular-nums text-[#FFE6D8]">
              <Check className="h-3 w-3 stroke-[2.5]" aria-hidden="true" />
              <span>{review.reactionCount}</span>
            </span>
          ) : null}
        </div>
      </article>
    </div>
  );
}

export function ReviewsSection() {
  const {config} = useHomepageConfig();
  const reviews = config.reviews;

  if (!config.visibility.showReviews || reviews.length === 0) {
    return null;
  }

  const useMarquee = reviews.length >= 4;

  return (
    <section
      id="reviews"
      className="relative overflow-hidden border-y border-[#E25303]/12 bg-white/60 py-16 backdrop-blur-xs sm:py-20 dark:border-white/[0.08] dark:bg-[#141416]/50"
    >
      <div className="mx-auto max-w-3xl px-4 text-center sm:px-6">
        <Reveal>
          <p className="text-sm font-semibold text-[#E25303] dark:text-[#F09A5A]">
            {config.copy.reviewsEyebrow}
          </p>
          <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl text-balance dark:text-white">
            {config.copy.reviewsTitle}
          </h2>
          <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-[#D2CCC6]">
            {config.copy.reviewsSubtitle}
          </p>
        </Reveal>
      </div>

      {useMarquee ? (
        <div className="cirrus-review-group relative mt-10 overflow-hidden py-2">
          <div className="cirrus-review-flow flex w-max items-stretch">
            {reviews.map((review) => (
              <ReviewCard key={review.id} review={review} marquee />
            ))}
          </div>
        </div>
      ) : (
        <div
          className={`mx-auto mt-10 grid max-w-5xl gap-4 px-4 sm:px-6 lg:px-8 ${
            reviews.length === 1
              ? 'max-w-md grid-cols-1'
              : reviews.length === 2
                ? 'max-w-3xl grid-cols-1 sm:grid-cols-2'
                : 'grid-cols-1 md:grid-cols-3'
          }`}
        >
          {reviews.map((review) => (
            <ReviewCard key={review.id} review={review} />
          ))}
        </div>
      )}
    </section>
  );
}
