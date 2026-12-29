import {motion, useReducedMotion} from 'motion/react';
import {useEffect, useMemo, useRef, useState} from 'react';

const REVEAL_LEAF_ASSET_URL = '/assets/aistudio/image_64_3ddd22b0.png';

const DEFIANT_EASE: [number, number, number, number] = [0.19, 1, 0.22, 1];
const WORDMARK_DURATION = 0.46;
const TAGLINE_START_DELAY = 0.88;
const CHAR_STAGGER = 0.025;
const CHAR_DURATION = 0.28;

/**
 * Module-scoped flag so navigating away and back to Home within the same SPA visit
 * shows the settled brand composition immediately without replaying the entrance,
 * while a fresh page load still presents Maple's full opening reveal.
 */
let hasPlayedBrandReveal = false;

function readReducedMotionAttr(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.getAttribute('data-a11y-reduced-motion') === 'true';
}

interface ParsedTagline {
  fullText: string;
  words: Array<{
    key: string;
    chars: Array<{
      char: string;
      globalIndex: number;
      isTrailingPeriod: boolean;
    }>;
  }>;
  totalChars: number;
}

function parseTagline(raw: string): ParsedTagline {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  const normalized = cleaned.length > 0 ? cleaned.toUpperCase() : 'BORN FROM DISCONTENT.';
  const rawWords = normalized.split(' ').filter(Boolean);
  let cursor = 0;

  const words = rawWords.map((word, wordIdx) => {
    const isLastWord = wordIdx === rawWords.length - 1;
    const chars = Array.from(word).map((char, charIdx) => {
      const globalIndex = cursor;
      cursor += 1;
      return {
        char,
        globalIndex,
        isTrailingPeriod: isLastWord && charIdx === word.length - 1 && char === '.',
      };
    });
    return {
      key: `w-${wordIdx}-${word}`,
      chars,
    };
  });

  return {
    fullText: normalized,
    words,
    totalChars: cursor,
  };
}

interface MapleBrandRevealProps {
  wordmark?: string;
  tagline?: string;
}

export function MapleBrandReveal({
  wordmark = 'Maple',
  tagline = 'BORN FROM DISCONTENT.',
}: MapleBrandRevealProps) {
  const prefersReduced = useReducedMotion();
  const [domReduced] = useState<boolean>(readReducedMotionAttr);
  const reducedMotion = Boolean(prefersReduced || domReduced);

  // Freeze playback decision on initial mount so StrictMode or state updates never flicker mid-reveal.
  const shouldPlayRef = useRef<boolean | null>(null);
  if (shouldPlayRef.current === null) {
    shouldPlayRef.current = !reducedMotion && !hasPlayedBrandReveal;
  }
  const shouldAnimate = shouldPlayRef.current && !reducedMotion;

  const displayWordmark = useMemo(() => {
    const trimmed = wordmark.trim().replace(/[—–-]+$/, '').trim();
    return (trimmed || 'Maple').toUpperCase();
  }, [wordmark]);

  const parsedTagline = useMemo(() => parseTagline(tagline), [tagline]);

  useEffect(() => {
    if (!shouldAnimate) {
      hasPlayedBrandReveal = true;
      return;
    }
    const totalMs = Math.round(
      (TAGLINE_START_DELAY + parsedTagline.totalChars * CHAR_STAGGER + CHAR_DURATION) * 1000,
    );
    const timer = window.setTimeout(() => {
      hasPlayedBrandReveal = true;
    }, Math.min(totalMs, 2200));
    return () => window.clearTimeout(timer);
  }, [shouldAnimate, parsedTagline.totalChars]);

  return (
    <div className="relative flex flex-col items-center justify-center text-center">
      {/* Subtle directional accent line — grounds the wordmark with precision and zero glow */}
      <h1 className="sr-only">
        {displayWordmark} — {parsedTagline.fullText}
      </h1>

      {/* Beat 1: Official Maple leaf + bold wordmark — sharp scale-up, zero bounce */}
      <div
        aria-hidden="true"
        className="flex flex-col items-center gap-3 sm:flex-row sm:gap-5 lg:gap-6"
      >
        <motion.div
          initial={shouldAnimate ? {opacity: 0, scale: 0.72, y: 6} : false}
          animate={{opacity: 1, scale: 1, y: 0}}
          transition={
            shouldAnimate
              ? {duration: 0.44, ease: DEFIANT_EASE}
              : {duration: 0}
          }
          className="relative flex h-12 w-12 shrink-0 items-center justify-center will-change-transform sm:h-14 sm:w-14 lg:h-[72px] lg:w-[72px]"
        >
          <img
            src={REVEAL_LEAF_ASSET_URL}
            alt="Maple leaf mark"
            className="h-full w-full object-contain select-none"
            draggable={false}
          />
        </motion.div>

        <motion.span
          initial={shouldAnimate ? {opacity: 0, scale: 0.88, y: 10} : false}
          animate={{opacity: 1, scale: 1, y: 0}}
          transition={
            shouldAnimate
              ? {duration: WORDMARK_DURATION, delay: 0.06, ease: DEFIANT_EASE}
              : {duration: 0}
          }
          className="font-display text-[44px] leading-none font-extrabold tracking-[0.14em] text-[#F7F4F1] uppercase select-none will-change-transform sm:text-[60px] lg:text-[78px]"
        >
          {displayWordmark}
        </motion.span>
      </div>

      {/* Beat 2: Taut #E25303 horizon rule settles the eye between brand and manifesto */}
      <motion.div
        aria-hidden="true"
        initial={shouldAnimate ? {scaleX: 0, opacity: 0} : false}
        animate={{scaleX: 1, opacity: 1}}
        transition={
          shouldAnimate
            ? {duration: 0.46, delay: 0.22, ease: DEFIANT_EASE}
            : {duration: 0}
        }
        className="mt-6 h-[1.5px] w-16 origin-center bg-[#E25303] will-change-transform sm:mt-7 sm:w-20 lg:w-24"
      />

      {/* Beat 3: Secondary tracked tagline reveals letter-by-letter after deliberate settle */}
      <p
        aria-hidden="true"
        className="mt-5 flex max-w-[92vw] flex-wrap items-center justify-center gap-x-[0.65em] gap-y-1.5 font-display text-[12px] leading-tight font-semibold tracking-[0.26em] text-[#CFC9C2] uppercase select-none sm:mt-6 sm:text-[14px] sm:tracking-[0.34em] lg:text-[16px] lg:tracking-[0.38em]"
      >
        {parsedTagline.words.map((word) => (
          <span key={word.key} className="inline-flex whitespace-nowrap">
            {word.chars.map((item, charIdx) => {
              const nextIsTrailingPeriod = word.chars[charIdx + 1]?.isTrailingPeriod === true;
              return (
                <motion.span
                  key={`${word.key}-${item.globalIndex}`}
                  initial={shouldAnimate ? {opacity: 0, y: 10} : false}
                  animate={{opacity: 1, y: 0}}
                  transition={
                    shouldAnimate
                      ? {
                          duration: CHAR_DURATION,
                          delay: TAGLINE_START_DELAY + item.globalIndex * CHAR_STAGGER,
                          ease: DEFIANT_EASE,
                        }
                      : {duration: 0}
                  }
                  className={`inline-block will-change-transform ${
                    item.isTrailingPeriod
                      ? 'tracking-normal text-[#E25303]'
                      : nextIsTrailingPeriod
                        ? 'tracking-[0.04em]'
                        : ''
                  }`}
                >
                  {item.char}
                </motion.span>
              );
            })}
          </span>
        ))}
      </p>
    </div>
  );
}

/**
 * Exposes the intro choreography duration so companion Hero elements (subtitle, CTA)
 * can settle cleanly in sync without duplicating timing constants.
 */
export function shouldAnimateBrandRevealNow(reducedMotion: boolean): boolean {
  return !reducedMotion && !hasPlayedBrandReveal;
}
