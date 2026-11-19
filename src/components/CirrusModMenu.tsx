import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'motion/react';
import {PointerEvent, useRef} from 'react';
import {siteConfig} from '../config/site';
import {CirrusLogo} from './CirrusLogo';

export const BUILT_IN_MODULE_COUNT = 18;

/**
 * Clean non-interactive Cirrus Client in-game screen showcase that reacts in 3D
 * perspective to vertical scroll (up/down) and subtle mouse hover motion.
 */
export function CirrusModMenu() {
  const frameRef = useRef<HTMLDivElement>(null);
  const shouldReduceMotion = useReducedMotion();

  const {scrollYProgress} = useScroll({
    target: frameRef,
    offset: ['start end', 'end start'],
  });

  // Reacts smoothly to scrolling down/up
  const scrollRotateX = useTransform(scrollYProgress, [0, 0.45, 1], [11, 2, -9]);
  const scrollTranslateY = useTransform(scrollYProgress, [0, 0.5, 1], [24, 0, -24]);
  const scrollScale = useTransform(scrollYProgress, [0, 0.45, 1], [0.95, 1, 0.97]);

  // Subtle hover depth tilt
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
          className="relative overflow-hidden rounded-2xl border border-slate-900/12 bg-[#0F131D] shadow-[0_38px_95px_rgba(15,23,42,0.28),0_12px_32px_rgba(36,107,253,0.12)] dark:border-white/[0.14] dark:shadow-[0_38px_95px_rgba(0,0,0,0.75)]"
        >
          {/* Minimalist Cirrus Client Screen Chrome */}
          <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#141926] px-4 py-2.5 text-white">
            <div className="flex items-center gap-2.5">
              <CirrusLogo size="sm" tone="white" className="h-5 w-5" />
              <span className="font-display text-xs font-extrabold tracking-wider text-white uppercase">
                CIRRUS CLIENT
              </span>
            </div>
            <span className="text-[11px] font-medium text-slate-300/85">
              v0.3.1 · All Minecraft Versions
            </span>
          </div>

          {/* Crisp Cirrus Client Interior Screen Image (adapts to Light/Dark mode & viewport) */}
          <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#0D1017]">
            {/* Light mode previews */}
            <div className="h-full w-full dark:hidden">
              <img
                src={siteConfig.assets.clientUiLightWide}
                alt="Cirrus Client 0.3.1 light interface showing 1.21.11 Fabric, 1.20.6 Vanilla, and navigation tabs"
                className="hidden h-full w-full object-cover object-center select-none md:block"
                draggable={false}
              />
              <img
                src={siteConfig.assets.clientUiLightCompact}
                alt="Cirrus Client 0.3.1 light interface with compact navigation bar"
                className="block h-full w-full object-cover object-center select-none md:hidden"
                draggable={false}
              />
            </div>

            {/* Dark mode previews */}
            <div className="hidden h-full w-full dark:block">
              <img
                src={siteConfig.assets.clientUiDarkWide}
                alt="Cirrus Client 0.3.1 dark interface showing 1.21.11 Fabric, 1.20.6 Vanilla, and navigation tabs"
                className="hidden h-full w-full object-cover object-center select-none md:block"
                draggable={false}
              />
              <img
                src={siteConfig.assets.clientUiDarkCompact}
                alt="Cirrus Client 0.3.1 dark interface with compact navigation bar"
                className="block h-full w-full object-cover object-center select-none md:hidden"
                draggable={false}
              />
            </div>

            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0D1017]/20 via-transparent to-transparent" />
          </div>

          {/* Cursor hover highlight sheen */}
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
