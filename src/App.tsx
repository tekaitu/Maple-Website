import {useEffect, useState} from 'react';
import {ExternalLinkType} from './config/site';
import {initSmoothWheelScrolling} from './lib/smoothScroll';
import {ActionNoticeModal} from './components/ActionNoticeModal';
import {BetaApplicationModal} from './components/BetaApplicationModal';
import {ChangelogSection} from './components/ChangelogSection';
import {CommunityStats} from './components/CommunityStats';
import {DiscordSection} from './components/DiscordSection';
import {DownloadSection} from './components/DownloadSection';
import {FaqSection} from './components/FaqSection';
import {Features} from './components/Features';
import {Footer} from './components/Footer';
import {Hero} from './components/Hero';
import {LauncherSection} from './components/LauncherSection';
import {ModsMarqueeSection} from './components/ModsMarqueeSection';
import {Navbar} from './components/Navbar';
import {PerformanceSection} from './components/PerformanceSection';
import {ReviewsSection} from './components/ReviewsSection';
import {ScrollProgressBar} from './components/ScrollProgressBar';
import {Showcase} from './components/Showcase';
import {TeamSection} from './components/TeamSection';

export function App() {
  const [activeModalLink, setActiveModalLink] = useState<ExternalLinkType | null>(null);
  const [betaModalOpen, setBetaModalOpen] = useState(false);
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  useEffect(() => {
    return initSmoothWheelScrolling();
  }, []);

  const openBetaModal = () => setBetaModalOpen(true);

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,#FFF8F3_0%,#FFE6D8_45%,#FFF2EA_100%)] text-slate-900 transition-colors duration-200 dark:bg-[radial-gradient(ellipse_at_top,#8A3202_0%,#592001_48%,#331100_100%)] dark:text-white">
      <ScrollProgressBar />
      <Navbar
        onExternalAction={setActiveModalLink}
        onApplyBeta={openBetaModal}
        isDark={isDark}
        onToggleTheme={() => setIsDark((prev) => !prev)}
      />
      <main>
        <Hero onExternalAction={setActiveModalLink} onApplyBeta={openBetaModal} />
        <ModsMarqueeSection />
        <PerformanceSection />
        <ReviewsSection />
        <LauncherSection />
        <Features />
        <Showcase />
        <CommunityStats />
        <DownloadSection
          onExternalAction={setActiveModalLink}
          onApplyBeta={openBetaModal}
        />
        <DiscordSection onExternalAction={setActiveModalLink} />
        <TeamSection />
        <ChangelogSection
          onExternalAction={setActiveModalLink}
          onApplyBeta={openBetaModal}
        />
        <FaqSection />
      </main>
      <Footer onExternalAction={setActiveModalLink} />
      <BetaApplicationModal
        isOpen={betaModalOpen}
        onClose={() => setBetaModalOpen(false)}
      />
      <ActionNoticeModal
        activeLinkType={activeModalLink}
        onClose={() => setActiveModalLink(null)}
      />
    </div>
  );
}

export default App;
