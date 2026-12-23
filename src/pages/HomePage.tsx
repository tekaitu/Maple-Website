import {ExternalLinkType} from '../config/site';
import {CommunityStats} from '../components/CommunityStats';
import {DiscordSection} from '../components/DiscordSection';
import {DownloadSection} from '../components/DownloadSection';
import {FaqSection} from '../components/FaqSection';
import {Features} from '../components/Features';
import {Hero} from '../components/Hero';
import {HomepageSectionsNav} from '../components/HomepageSectionsNav';
import {LauncherSection} from '../components/LauncherSection';
import {ModsMarqueeSection} from '../components/ModsMarqueeSection';
import {PerformanceSection} from '../components/PerformanceSection';
import {ReviewsSection} from '../components/ReviewsSection';
import {Showcase} from '../components/Showcase';
import {StorePreviewSection} from '../components/StorePreviewSection';
import {TeamSection} from '../components/TeamSection';

interface HomePageProps {
  onExternalAction: (type: ExternalLinkType) => void;
}

export function HomePage({onExternalAction}: HomePageProps) {
  return (
    <>
      <HomepageSectionsNav variant="floating" />
      <Hero onExternalAction={onExternalAction} />
      <ModsMarqueeSection />
      <PerformanceSection />
      <ReviewsSection />
      <LauncherSection />
      <Features />
      <Showcase />
      <CommunityStats />
      <DownloadSection onExternalAction={onExternalAction} />
      <StorePreviewSection />
      <DiscordSection onExternalAction={onExternalAction} />
      <TeamSection />
      <FaqSection />
    </>
  );
}
