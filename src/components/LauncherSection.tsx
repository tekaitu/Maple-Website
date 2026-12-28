import {useState} from 'react';
import {useHomepageConfig} from '../context/HomepageConfigContext';
import {Reveal} from './Reveal';

export function LauncherSection() {
  const {config} = useHomepageConfig();
  const [imageFailed, setImageFailed] = useState(false);
  const imageUrl = config.assets.launcherImageUrl;
  const showImage = Boolean(imageUrl && !imageFailed);

  return (
    <section id="launcher" className="relative overflow-hidden py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="font-display text-4xl font-light tracking-tight text-slate-900 sm:text-5xl text-balance dark:text-white">
              {config.copy.launcherTitlePrefix}{' '}
              <span className="font-extrabold text-slate-950 dark:text-white">
                {config.copy.launcherTitleHighlight}
              </span>
            </h2>
            <p className="mt-4 text-base leading-relaxed text-slate-600 sm:text-lg dark:text-[#D2CCC6]">
              {config.copy.launcherSubtitle}
            </p>
          </div>
        </Reveal>

        <Reveal delay={0.08} className="mt-12">
          {showImage ? (
            <div className="mx-auto max-w-5xl overflow-hidden rounded-2xl border border-[#E25303]/15 bg-[#0F131D] p-1.5 shadow-[0_24px_70px_rgba(15,23,42,0.16)] dark:border-white/[0.12] dark:bg-[#19191D]">
              <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-[#0D1017]">
                <img
                  src={imageUrl!}
                  alt="Maple Launcher preview"
                  loading="lazy"
                  onError={() => setImageFailed(true)}
                  className="h-full w-full object-cover object-center select-none"
                  draggable={false}
                />
              </div>
            </div>
          ) : (
            <div
              aria-label="Maple Launcher showcase frame"
              className="mx-auto min-h-[260px] w-full max-w-5xl rounded-2xl border border-dashed border-slate-900/15 bg-white/35 sm:min-h-[340px] dark:border-white/[0.12] dark:bg-white/[0.02]"
            />
          )}
        </Reveal>
      </div>
    </section>
  );
}
