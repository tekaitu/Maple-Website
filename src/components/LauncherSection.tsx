import {Reveal} from './Reveal';

export function LauncherSection() {
  return (
    <section id="launcher" className="relative overflow-hidden py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="font-display text-4xl font-light tracking-tight text-slate-900 sm:text-5xl text-balance dark:text-white">
              The Perfect{' '}
              <span className="font-extrabold text-slate-950 dark:text-white">Launcher</span>
            </h2>
            <p className="mt-4 text-base leading-relaxed text-slate-600 sm:text-lg dark:text-[#D2CCC6]">
              With zero unnecessary bloat, the Maple Launcher supports{' '}
              <span className="font-semibold text-slate-900 dark:text-white">
                all Minecraft versions
              </span>{' '}
              from 1.8.9 to 1.21.4+ so managing profiles and launches stays instant.
            </p>
          </div>
        </Reveal>

        <Reveal delay={0.08} className="mt-12">
          <div
            aria-label="Maple Launcher showcase placeholder"
            className="mx-auto min-h-[260px] w-full max-w-5xl rounded-2xl border border-dashed border-slate-900/15 bg-white/35 sm:min-h-[340px] dark:border-white/[0.12] dark:bg-white/[0.02]"
          />
        </Reveal>
      </div>
    </section>
  );
}
