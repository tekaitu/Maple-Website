import {useState} from 'react';
import {Check} from 'lucide-react';
import {DiscordIcon} from './Icons';
import {Reveal} from './Reveal';

interface ReviewItem {
  id: string;
  author: string;
  tag?: string;
  timestamp: string;
  lines: string[];
  highlight: string;
  reactionCount?: number;
  avatarSrc: string;
  avatarInitials: string;
  screenshotSrc?: string;
  screenshotAlt?: string;
}

const REVIEWS: ReviewItem[] = [
  {
    id: '3nd-fps',
    author: '! 3ND',
    tag: 'META',
    timestamp: '4:49 PM',
    lines: ['bro W client', '+200FPS'],
    highlight: '+200 FPS',
    avatarSrc: '/assets/reviews/avatar-3nd.png',
    avatarInitials: '3N',
  },
  {
    id: 'bankai-ram',
    author: 'BANKAI<Bacon>',
    timestamp: '8:53 AM',
    lines: ['the client is way too op', 'i have 4 gigs of ram and im in 18 chunks with no lag'],
    highlight: '4GB RAM · 18 Chunks',
    reactionCount: 1,
    avatarSrc: '/assets/reviews/avatar-bankai.png',
    avatarInitials: 'BK',
  },
  {
    id: 'hsvompir-1000fps',
    author: 'HsVomPir',
    tag: 'CC',
    timestamp: '7:25 PM',
    lines: ['the best client ?', '1000 Fps with no sodium'],
    highlight: '1000+ FPS · No Sodium',
    avatarSrc: '/assets/reviews/avatar-hsvompir.png',
    avatarInitials: 'HV',
    screenshotSrc: '/assets/reviews/proof-hsvompir.png',
    screenshotAlt: 'HsVomPir in-game F3 screenshot running over 1000 FPS in Minecraft 1.21.11',
  },
];

const FLOAT_DELAYS = [
  'cirrus-float-delay-1',
  'cirrus-float-delay-2',
  'cirrus-float-delay-3',
  'cirrus-float-delay-4',
  'cirrus-float-delay-5',
] as const;

function ReviewCard({review, index}: {review: ReviewItem; index: number}) {
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [screenshotFailed, setScreenshotFailed] = useState(false);
  const delayClass = FLOAT_DELAYS[index % FLOAT_DELAYS.length];

  return (
    <div className={`cirrus-float-soft ${delayClass} shrink-0 pr-4`}>
      <article className="flex h-full w-[258px] flex-col justify-between rounded-2xl border border-[#E25303]/15 bg-white/92 p-3.5 shadow-[0_12px_28px_rgba(15,23,42,0.06)] backdrop-blur-md transition-transform duration-200 hover:-translate-y-1 sm:w-[276px] dark:border-[#5865F2]/28 dark:bg-gradient-to-br dark:from-[#181B2E]/95 dark:to-[#1E1008]/95 dark:shadow-[0_12px_28px_rgba(0,0,0,0.45)]">
        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              {avatarFailed ? (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#E25303]/12 text-[11px] font-bold text-[#E25303] dark:bg-[#5865F2]/25 dark:text-indigo-200">
                  {review.avatarInitials}
                </div>
              ) : (
                <div className="h-8 w-8 shrink-0 overflow-hidden rounded-full ring-1 ring-slate-900/10 dark:ring-[#5865F2]/40">
                  <img
                    src={review.avatarSrc}
                    alt={`${review.author} Discord avatar`}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="h-full w-full scale-110 object-cover select-none"
                    draggable={false}
                  />
                </div>
              )}

              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-bold text-slate-950 dark:text-white">
                    {review.author}
                  </span>
                  {review.tag ? (
                    <span className="shrink-0 text-[10px] font-semibold tracking-wide text-slate-500 dark:text-indigo-300">
                      {review.tag}
                    </span>
                  ) : null}
                </div>
                <p className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  Discord · {review.timestamp}
                </p>
              </div>
            </div>

            <DiscordIcon
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0 text-[#E25303] dark:text-[#7289DA]"
            />
          </div>

          <div className="mt-2.5 space-y-0.5 text-[13px] leading-snug text-slate-700 dark:text-[#F4D9CA]">
            {review.lines.map((line, lineIndex) => (
              <p key={lineIndex} className="break-words">
                “{line}”
              </p>
            ))}
          </div>

          {review.screenshotSrc && !screenshotFailed ? (
            <div className="mt-2.5 overflow-hidden rounded-xl border border-slate-900/10 dark:border-white/[0.1]">
              <img
                src={review.screenshotSrc}
                alt={review.screenshotAlt ?? `${review.author} performance screenshot`}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setScreenshotFailed(true)}
                className="h-24 w-full object-cover object-center select-none"
                draggable={false}
              />
            </div>
          ) : null}
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-900/[0.06] pt-2 text-[11px] dark:border-white/[0.08]">
          <span className="font-semibold tabular-nums text-[#E25303] dark:text-amber-300">
            {review.highlight}
          </span>
          {review.reactionCount ? (
            <span className="inline-flex items-center gap-1 font-medium tabular-nums text-emerald-600 dark:text-emerald-400">
              <Check className="h-3 w-3 stroke-[2.5]" aria-hidden="true" />
              <span>{review.reactionCount}</span>
            </span>
          ) : (
            <span className="text-slate-400 dark:text-emerald-300/80">Verified player</span>
          )}
        </div>
      </article>
    </div>
  );
}

export function ReviewsSection() {
  return (
    <section
      id="reviews"
      className="relative overflow-hidden border-y border-[#E25303]/12 bg-white/60 py-16 backdrop-blur-xs sm:py-20 dark:border-white/[0.08] dark:bg-[#190801]/50"
    >
      <div className="mx-auto max-w-3xl px-4 text-center sm:px-6">
        <Reveal>
          <p className="text-sm font-semibold text-[#E25303] dark:text-[#FFB58A]">
            Player Reviews
          </p>
          <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl text-balance dark:text-white">
            Real feedback from Maple Client players.
          </h2>
          <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-[#F4D9CA]">
            Real Discord feedback from players running Maple Client on everyday
            hardware and high-refresh setups.
          </p>
        </Reveal>
      </div>

      <div className="cirrus-review-group relative mt-10 overflow-hidden py-4 [mask-image:linear-gradient(to_right,transparent,black_7%,black_93%,transparent)]">
        <div className="cirrus-review-flow flex w-max items-stretch">
          {REVIEWS.map((review, index) => (
            <ReviewCard key={review.id} review={review} index={index} />
          ))}
        </div>
      </div>
    </section>
  );
}

