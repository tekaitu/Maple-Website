import {useState} from 'react';
import {useHomepageConfig} from '../context/HomepageConfigContext';
import {Reveal} from './Reveal';

export function Showcase() {
  const {config} = useHomepageConfig();
  const [imageFailed, setImageFailed] = useState(false);
  const imageUrl = config.assets.showcaseImageUrl;
  const showImage = Boolean(imageUrl && !imageFailed);

  return (
    <section id="showcase" className="py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="max-w-2xl">
            <p className="text-sm font-semibold text-[#E25303] dark:text-[#F09A5A]">
              {config.copy.showcaseEyebrow}
            </p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl text-balance dark:text-white">
              {config.copy.showcaseTitle}
            </h2>
            <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-[#D2CCC6]">
              {config.copy.showcaseSubtitle}
            </p>
          </div>
        </Reveal>

        <Reveal delay={0.08} className="mt-10">
          {showImage ? (
            <div className="cirrus-float cirrus-float-delay-2 overflow-hidden rounded-2xl border border-[#E25303]/15 bg-[#0F131D] p-1.5 shadow-[0_24px_70px_rgba(15,23,42,0.16)] dark:border-white/[0.12] dark:bg-[#19191D] dark:shadow-[0_24px_70px_rgba(0,0,0,0.45)]">
              <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-[#0D1017]">
                <img
                  src={imageUrl!}
                  alt="Maple Client HUD and interface preview"
                  loading="lazy"
                  onError={() => setImageFailed(true)}
                  className="h-full w-full object-cover object-center select-none"
                  draggable={false}
                />
              </div>
            </div>
          ) : (
            <div
              aria-label="HUD and interface preview frame"
              className="aspect-[16/10] w-full rounded-2xl border border-dashed border-slate-900/15 bg-white/35 dark:border-white/[0.12] dark:bg-white/[0.02]"
            />
          )}
        </Reveal>
      </div>
    </section>
  );
}
