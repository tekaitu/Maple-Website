import {useState} from 'react';
import {ExternalLinkType} from './config/site';
import {Navbar} from './components/Navbar';
import {Hero} from './components/Hero';
import {Features} from './components/Features';
import {Showcase} from './components/Showcase';
import {DownloadSection} from './components/DownloadSection';
import {FaqSection} from './components/FaqSection';
import {Footer} from './components/Footer';
import {ActionNoticeModal} from './components/ActionNoticeModal';
import {ScrollProgressBar} from './components/ScrollProgressBar';

export default function App() {
  const [modalLinkType, setModalLinkType] = useState<ExternalLinkType | null>(null);

  return (
    <div className="min-h-screen bg-[#111214] text-white">
      <ScrollProgressBar />
      <Navbar onExternalAction={setModalLinkType} />

      <main>
        <Hero onExternalAction={setModalLinkType} />
        <Features />
        <Showcase />
        <DownloadSection onExternalAction={setModalLinkType} />
        <FaqSection />
      </main>

      <Footer onExternalAction={setModalLinkType} />

      <ActionNoticeModal
        activeLinkType={modalLinkType}
        onClose={() => setModalLinkType(null)}
      />
    </div>
  );
}
