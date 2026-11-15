import {Suspense, lazy, useState} from 'react';
import {ExternalLinkType} from './config/site';
import {Navbar} from './components/Navbar';
import {Hero} from './components/Hero';
import {Features} from './components/Features';
import {Showcase} from './components/Showcase';
import {CommunityStats} from './components/CommunityStats';
import {DownloadSection} from './components/DownloadSection';
import {ChangelogSection} from './components/ChangelogSection';
import {DiscordSection} from './components/DiscordSection';
import {FaqSection} from './components/FaqSection';
import {Footer} from './components/Footer';
import {ActionNoticeModal} from './components/ActionNoticeModal';
import {ScrollProgressBar} from './components/ScrollProgressBar';
import {AlphaNotice} from './components/AlphaNotice';

const PlayerStageSection = lazy(() =>
  import('./components/PlayerStageSection').then((m) => ({default: m.PlayerStageSection})),
);

export default function App() {
  const [modalLinkType, setModalLinkType] = useState<ExternalLinkType | null>(null);

  return (
    <div className="min-h-screen bg-[#111214] text-white">
      <ScrollProgressBar />
      <Navbar onExternalAction={setModalLinkType} />

      <main>
        <Hero onExternalAction={setModalLinkType} />
        <Suspense
          fallback={
            <section
              id="stage"
              className="border-t border-white/[0.06] bg-[#111214] py-20 sm:py-24"
            >
              <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
                <div className="h-[520px] w-full rounded-lg border border-white/[0.08] bg-[#0D0F13] sm:h-[580px]" />
              </div>
            </section>
          }
        >
          <PlayerStageSection />
        </Suspense>
        <Features />
        <Showcase />
        <CommunityStats />
        <DownloadSection onExternalAction={setModalLinkType} />
        <ChangelogSection onExternalAction={setModalLinkType} />
        <DiscordSection onExternalAction={setModalLinkType} />
        <FaqSection />
      </main>

      <Footer onExternalAction={setModalLinkType} />

      <AlphaNotice />

      <ActionNoticeModal
        activeLinkType={modalLinkType}
        onClose={() => setModalLinkType(null)}
      />
    </div>
  );
}
