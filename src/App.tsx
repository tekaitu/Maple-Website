import {useEffect, useState} from 'react';
import {ExternalLinkType} from './config/site';
import {ActionNoticeModal} from './components/ActionNoticeModal';
import {AlphaNotice} from './components/AlphaNotice';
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
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,#FFF8F3_0%,#FFE6D8_45%,#FFF2EA_100%)] text-slate-900 transition-colors duration-200 dark:bg-[radial-gradient(ellipse_at_top,#8A3202_0%,#592001_48%,#331100_100%)] dark:text-white">
      <ScrollProgressBar />
      <Navbar
        onExternalAction={setActiveModalLink}
        isDark={isDark}
        onToggleTheme={() => setIsDark((prev) => !prev)}
      />
      <main>
        <Hero onExternalAction={setActiveModalLink} />
        <ModsMarqueeSection />
        <PerformanceSection />
        <ReviewsSection />
        <LauncherSection />
        <Features />
        <Showcase />
        <CommunityStats />
        <DownloadSection onExternalAction={setActiveModalLink} />
        <DiscordSection onExternalAction={setActiveModalLink} />
        <TeamSection />
        <ChangelogSection onExternalAction={setActiveModalLink} />
        <FaqSection />
      </main>
      <Footer onExternalAction={setActiveModalLink} />
      <AlphaNotice />
      <ActionNoticeModal
        activeLinkType={activeModalLink}
        onClose={() => setActiveModalLink(null)}
      />
    </div>
  );
}

export default App;
