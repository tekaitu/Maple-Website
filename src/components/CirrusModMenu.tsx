import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'motion/react';
import {PointerEvent, useEffect, useRef, useState} from 'react';
import {ACTIVE_SEASONAL_THEME} from '../../shared/seasonalTheme';
import {MapleLogo} from './CirrusLogo';
import {SeasonalTrim} from './seasonal/SeasonalTrim';

export const BUILT_IN_MODULE_COUNT = 18;

interface CirrusModMenuProps {
  imageUrl?: string | null;
  frameLabel?: string;
}

/**
 * Clean Maple Client hero preview frame that reacts subtly in 3D perspective
 * to scroll and pointer motion. Renders an understated empty frame until an
 * image asset is configured.
 */
export function CirrusModMenu({
  imageUrl = null,
  frameLabel = 'v0.4.0 · All Minecraft Versions',
}: CirrusModMenuProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const shouldReduceMotion = useReducedMotion();
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [imageUrl]);

  const {scrollYProgress} = useScroll({
    target: frameRef,
    offset: ['start end', 'end start'],
  });

  const scrollRotateX = useTransform(scrollYProgress, [0, 0.45, 1], [11, 2, -9]);
  const scrollTranslateY = useTransform(scrollYProgress, [0, 0.5, 1], [24, 0, -24]);
  const scrollScale = useTransform(scrollYProgress, [0, 0.45, 1], [0.95, 1, 0.97]);

  const hoverRotateX = useMotionValue(0);
  const hoverRotateY = useMotionValue(0);
  const hoverSpringX = useSpring(hoverRotateX, {stiffness: 150, damping: 22});
  const hoverSpringY = useSpring(hoverRotateY, {stiffness: 150, damping: 22});
  const sheenX = useMotionValue(50);
  const sheenY = useMotionValue(20);
  const sheenGradient = useMotionTemplate`radial-gradient(620px circle at ${sheenX}% ${sheenY}%, rgba(255, 255, 255, 0.14), transparent 58%)`;

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (shouldReduceMotion) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    hoverRotateY.set((px - 0.5) * 9);
    hoverRotateX.set((0.5 - py) * 7);
    sheenX.set(px * 100);
    sheenY.set(py * 100);
  };

  const handlePointerLeave = () => {
    hoverRotateX.set(0);
    hoverRotateY.set(0);
    sheenX.set(50);
    sheenY.set(20);
  };

  const showImage = Boolean(imageUrl && !imageFailed);

  return (
    <div
      ref={frameRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="mx-auto max-w-4xl [perspective:1400px]"
    >
      <div className="cirrus-float [transform-style:preserve-3d]">
        <motion.div
          style={
            shouldReduceMotion
              ? undefined
              : {
                  rotateX: scrollRotateX,
                  y: scrollTranslateY,
                  scale: scrollScale,
                  transformStyle: 'preserve-3d',
                }
          }
        >
          <motion.div
            style={
              shouldReduceMotion
                ? undefined
                : {
                    rotateX: hoverSpringX,
                    rotateY: hoverSpringY,
                    transformStyle: 'preserve-3d',
                  }
            }
            whileHover={shouldReduceMotion ? undefined : {scale: 1.015}}
            transition={{duration: 0.28, ease: [0.16, 1, 0.3, 1]}}
            className="relative overflow-hidden rounded-2xl border border-slate-900/12 bg-white/60 shadow-[0_28px_72px_rgba(15,23,42,0.12),0_10px_28px_rgba(226,83,3,0.08)] backdrop-blur-sm dark:border-white/[0.14] dark:bg-[#121216] dark:shadow-[0_38px_95px_rgba(0,0,0,0.65)]"
          >
            <SeasonalTrim season={ACTIVE_SEASONAL_THEME} size="wide" surface="auto" edge="flush" />
            {/* Minimalist Maple Client Screen Chrome */}
            <div className="relative z-10 flex items-center justify-between border-b border-slate-900/[0.08] bg-white/80 px-4 pt-4 pb-2.5 text-slate-900 dark:border-white/[0.08] dark:bg-[#16171C] dark:text-white">
              <div className="flex items-center gap-2.5">
                <MapleLogo size="sm" className="h-5 w-5" />
                <span className="font-display text-xs font-extrabold tracking-wider uppercase">
                  MAPLE CLIENT
                </span>
              </div>
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-300/85">
                {frameLabel}
              </span>
            </div>

            {showImage ? (
              <div className="relative aspect-[1439/850] w-full overflow-hidden bg-[#0D1017]">
                <img
                  src={imageUrl!}
                  alt="Maple Client preview"
                  onError={() => setImageFailed(true)}
                  className="block h-full w-full object-cover object-center select-none"
                  draggable={false}
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0D1017]/20 via-transparent to-transparent" />
              </div>
            ) : (
              <div
                aria-label="Maple Client preview frame"
                className="relative flex aspect-[16/9] w-full items-center justify-center border-t border-dashed border-slate-900/10 bg-white/30 dark:border-white/[0.08] dark:bg-white/[0.015]"
              >
                <div className="flex flex-col items-center gap-3 opacity-35">
                  <MapleLogo size="lg" className="h-14 w-14 grayscale" />
                </div>
              </div>
            )}

            <motion.div
              aria-hidden="true"
              style={{background: sheenGradient}}
              className="pointer-events-none absolute inset-0"
            />
          </motion.div>
        </motion.div>
      </div>
    </div>
  );
}
