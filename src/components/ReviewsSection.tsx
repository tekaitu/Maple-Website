import {useState} from 'react';
import {Check} from 'lucide-react';
import {DiscordIcon} from './Icons';
import {Reveal} from './Reveal';

interface ReviewItem {
  id: string;
  author: string;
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
    lines: ['bro W client', '+200FPS'],
    highlight: '+200 FPS',
    avatarSrc: '/assets/reviews/avatar-3nd.png',
    avatarInitials: '3N',
  },
  {
    id: 'bankai-ram',
    author: 'BANKAI<Bacon>',
    lines: ['the client is way too op', 'i have 4 gigs of ram and im in 18 chunks with no lag'],
    highlight: '4GB RAM · 18 Chunks',
    reactionCount: 1,
    avatarSrc: '/assets/reviews/avatar-bankai.png',
    avatarInitials: 'BK',
  },
  {
    id: 'hsvompir-1000fps',
    author: 'HsVomPir',
    lines: ['the best client ?', '1000 Fps with no sodium'],
    highlight: '1000+ FPS · No Sodium',
    avatarSrc: '/assets/reviews/avatar-hsvompir.png',
    avatarInitials: 'HV',
    screenshotSrc: '/assets/reviews/proof-hsvompir.png',
    screenshotAlt: 'HsVomPir in-game F3 screenshot running over 1000 FPS in Minecraft 1.21.11',
  },
  {
    id: 'viltica-maple-plus',
    author: 'Viltica',
    lines: [
      'i would kill every single one of my family members if it means i get maple+ forever',
    ],
    highlight: 'Maple+ Supporter',
    reactionCount: 1,
    avatarSrc: '/assets/reviews/avatar-viltica.png',
    avatarInitials: 'VL',
  },
  {
    id: 'ghazal-community',
    author: '!Ghazal',
    lines: ['my fav place to be in'],
    highlight: 'Community Favorite',
    reactionCount: 1,
    avatarSrc: '/assets/reviews/avatar-ghazal.png',
    avatarInitials: 'GZ',
  },
];

function ReviewCard({review}: {review: ReviewItem}) {
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [screenshotFailed, setScreenshotFailed] = useState(false);

  return (
    <div className="shrink-0 pr-4">
      <article className="flex h-full w-[280px] flex-col justify-between rounded-xl border border-[#E3E5E8] bg-[#F2F3F5] px-4 py-3.5 transition-colors duration-150 hover:bg-[#EAECEF] sm:w-[300px] dark:border-[#3F4147] dark:bg-[#313338] dark:hover:bg-[#35373C]">
        <div className="flex items-start gap-3">
          {avatarFailed ? (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#5865F2] text-[11px] font-bold text-white">
              {review.avatarInitials}
            </div>
          ) : (
            <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-[#2B2D31]">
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

          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[13px] font-semibold text-[#060607] dark:text-[#F2F3F5]">
                {review.author}
              </span>
              <DiscordIcon
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0 text-[#5865F2] dark:text-[#949CF7]"
              />
            </div>

            <div className="mt-1 space-y-0.5 text-[13px] leading-[1.375] text-[#2E3338] dark:text-[#DBDEE1]">
              {review.lines.map((line, lineIndex) => (
                <p key={lineIndex} className="break-words">
                  {line}
                </p>
              ))}
            </div>

            {review.screenshotSrc && !screenshotFailed ? (
              <div className="mt-2.5 overflow-hidden rounded-lg border border-black/10 dark:border-[#1E1F22]">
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
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 pl-12 text-[11px]">
          <span className="font-medium text-[#5865F2] dark:text-[#949CF7]">
            {review.highlight}
          </span>
          {review.reactionCount ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-[#5865F2]/35 bg-[#5865F2]/12 px-1.5 py-0.5 font-semibold tabular-nums text-[#4752C4] dark:border-[#5865F2]/50 dark:bg-[#5865F2]/20 dark:text-[#DEE0FC]">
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

      <div className="cirrus-review-group relative mt-10 overflow-hidden py-2">
        <div className="cirrus-review-flow flex w-max items-stretch">
          {REVIEWS.map((review) => (
            <ReviewCard key={review.id} review={review} />
          ))}
        </div>
      </div>
    </section>
  );
}

