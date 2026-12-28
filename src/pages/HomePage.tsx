import {ExternalLinkType} from '../config/site';
import {useHomepageConfig} from '../context/HomepageConfigContext';
import {CommunityStats} from '../components/CommunityStats';
import {DiscordSection} from '../components/DiscordSection';
import {DownloadSection} from '../components/DownloadSection';
import {FaqSection} from '../components/FaqSection';
import {Features} from '../components/Features';
import {Hero} from '../components/Hero';
import {LauncherSection} from '../components/LauncherSection';
import {ModsMarqueeSection} from '../components/ModsMarqueeSection';
import {PerformanceSection} from '../components/PerformanceSection';
import {ReviewsSection} from '../components/ReviewsSection';
import {Showcase} from '../components/Showcase';
import {StorePreviewSection} from '../components/StorePreviewSection';

interface HomePageProps {
  onExternalAction: (type: ExternalLinkType) => void;
}

export function HomePage({onExternalAction}: HomePageProps) {
  const {config} = useHomepageConfig();
  const {visibility} = config;

  return (
    <>
      <Hero onExternalAction={onExternalAction} />
      {visibility.showModsMarquee && <ModsMarqueeSection />}
      {visibility.showFpsComparison && <PerformanceSection />}
      {visibility.showReviews && <ReviewsSection />}
      {visibility.showLauncher && <LauncherSection />}
      {visibility.showCoreFeatures && <Features />}
      {visibility.showShowcase && <Showcase />}
      {visibility.showCommunityStats && <CommunityStats />}
      {visibility.showDownload && <DownloadSection onExternalAction={onExternalAction} />}
      {visibility.showStorePreview && <StorePreviewSection />}
      {visibility.showDiscord && <DiscordSection onExternalAction={onExternalAction} />}
      {visibility.showFaq && <FaqSection />}
    </>
  );
}
