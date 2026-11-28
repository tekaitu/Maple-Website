import {useEffect, useState} from 'react';
import {ActionNoticeModal} from './components/ActionNoticeModal';
import {BackendActionModal} from './components/BackendActionModal';
import {Footer} from './components/Footer';
import {Navbar} from './components/Navbar';
import {ScrollProgressBar} from './components/ScrollProgressBar';
import {ShardsModal} from './components/ShardsModal';
import {ExternalLinkType} from './config/site';
import {PlatformProvider, usePlatform} from './context/PlatformContext';
import {initSmoothWheelScrolling} from './lib/smoothScroll';
import {AccountPage} from './pages/AccountPage';
import {HomePage} from './pages/HomePage';
import {StaffPage} from './pages/StaffPage';
import {SupportPage} from './pages/SupportPage';

function PlatformShell() {
  const {route} = usePlatform();
  const [activeModalLink, setActiveModalLink] = useState<ExternalLinkType | null>(null);
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  useEffect(() => {
    return initSmoothWheelScrolling();
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-[radial-gradient(ellipse_at_top,#FFFFFF_0%,#FFF3EC_55%,#FFE6D8_100%)] text-slate-900 transition-colors duration-200 dark:bg-[radial-gradient(ellipse_at_top,#3E1603_0%,#2A0E01_52%,#220B02_100%)] dark:text-white">
      <ScrollProgressBar />
      <Navbar
        onExternalAction={setActiveModalLink}
        isDark={isDark}
        onToggleTheme={() => setIsDark((prev) => !prev)}
      />

      <main className="flex-1 pt-16">
        {route.page === 'home' && <HomePage onExternalAction={setActiveModalLink} />}
        {route.page === 'account' && <AccountPage />}
        {route.page === 'support' && <SupportPage />}
        {route.page === 'staff' && <StaffPage />}
      </main>

      <Footer onExternalAction={setActiveModalLink} />
      <ShardsModal />
      <BackendActionModal />
      <ActionNoticeModal
        activeLinkType={activeModalLink}
        onClose={() => setActiveModalLink(null)}
      />
    </div>
  );
}

export function App() {
  return (
    <PlatformProvider>
      <PlatformShell />
    </PlatformProvider>
  );
}

export default App;
