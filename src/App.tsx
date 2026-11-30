import {MotionConfig} from 'motion/react';
import {useEffect, useState} from 'react';
import {AccessibilityWidget} from './components/AccessibilityWidget';
import {ActionNoticeModal} from './components/ActionNoticeModal';
import {BackendActionModal} from './components/BackendActionModal';
import {Footer} from './components/Footer';
import {MapleContextMenu} from './components/MapleContextMenu';
import {MaplePlusModal} from './components/MaplePlusModal';
import {Navbar} from './components/Navbar';
import {ScrollProgressBar} from './components/ScrollProgressBar';
import {ShardsModal} from './components/ShardsModal';
import {ExternalLinkType} from './config/site';
import {AccessibilityProvider, useAccessibility} from './context/AccessibilityContext';
import {PlatformProvider, usePlatform} from './context/PlatformContext';
import {initSmoothWheelScrolling} from './lib/smoothScroll';
import {AccountPage} from './pages/AccountPage';
import {HomePage} from './pages/HomePage';
import {StaffPage} from './pages/StaffPage';
import {StorePage} from './pages/StorePage';
import {SupportPage} from './pages/SupportPage';

const THEME_STORAGE_KEY = 'maple_theme_v1';

function loadInitialTheme(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
  } catch {
    return document.documentElement.classList.contains('dark');
  }
}

function PlatformShell() {
  const {route, account} = usePlatform();
  const {settings} = useAccessibility();
  const [activeModalLink, setActiveModalLink] = useState<ExternalLinkType | null>(null);
  const [isDark, setIsDark] = useState<boolean>(loadInitialTheme);

  const isStaff =
    account !== null &&
    (account.role === 'admin' || account.role === 'staff' || account.role === 'moderator');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage write errors in restricted browsing modes
    }
  }, [isDark]);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY) return;
      setIsDark(event.newValue === 'dark');
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  useEffect(() => {
    return initSmoothWheelScrolling();
  }, []);

  useEffect(() => {
    const pageMeta: Record<
      typeof route.page,
      {title: string; canonicalPath: string; robots: string}
    > = {
      home: {
        title: 'Maple Client — Built for Maximum FPS',
        canonicalPath: '/',
        robots: 'index, follow',
      },
      store: {
        title: 'Store (Coming Soon) — Maple Client',
        canonicalPath: '/store',
        robots: 'index, follow',
      },
      support: {
        title:
          route.supportView === 'agent'
            ? 'Agent Workspace — Maple Support'
            : route.supportView === 'admin'
              ? 'Support Admin — Maple Support'
              : route.supportView === 'new_request'
                ? 'Submit a Request — Maple Support'
                : 'Maple Support — Help Center',
        canonicalPath: '/support',
        robots:
          route.supportView === 'agent' || route.supportView === 'admin'
            ? 'noindex, nofollow'
            : 'index, follow',
      },
      account: {
        title: 'Maple Account — Maple Client',
        canonicalPath: '/account',
        robots: 'index, follow',
      },
      staff: isStaff
        ? {
            title: 'Panel — Maple Client',
            canonicalPath: '/staff',
            robots: 'noindex, nofollow',
          }
        : {
            title: 'Page Not Found — Maple Client',
            canonicalPath: '/',
            robots: 'noindex, nofollow',
          },
    };
    const meta = pageMeta[route.page];
    document.title = meta.title;

    const canonicalEl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonicalEl) {
      canonicalEl.href = `https://mapleclient.net${meta.canonicalPath}`;
    }
    const robotsEl = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (robotsEl) {
      robotsEl.content = meta.robots;
    }
  }, [route.page, isStaff]);

  return (
    <MotionConfig reducedMotion={settings.reducedMotion ? 'always' : 'user'}>
      <div
        id="maple-app-shell"
        className="flex min-h-screen flex-col bg-[radial-gradient(ellipse_at_top,#FFFFFF_0%,#FFF3EC_55%,#FFE6D8_100%)] text-slate-900 transition-colors duration-200 dark:bg-[radial-gradient(ellipse_at_top,#1B1412_0%,#111114_48%,#0D0D0F_100%)] dark:text-[#F5F3F1]"
      >
        <ScrollProgressBar />
        <Navbar
          onExternalAction={setActiveModalLink}
          isDark={isDark}
          onToggleTheme={() => setIsDark((prev) => !prev)}
        />

        <main className="flex-1 pt-16">
          {route.page === 'home' && <HomePage onExternalAction={setActiveModalLink} />}
          {route.page === 'store' && <StorePage onExternalAction={setActiveModalLink} />}
          {route.page === 'account' && <AccountPage />}
          {route.page === 'support' && <SupportPage />}
          {route.page === 'staff' && <StaffPage />}
        </main>

        <Footer onExternalAction={setActiveModalLink} />
        <ShardsModal />
        <MaplePlusModal />
        <BackendActionModal />
        <ActionNoticeModal
          activeLinkType={activeModalLink}
          onClose={() => setActiveModalLink(null)}
        />
        <AccessibilityWidget />
        <MapleContextMenu
          isDark={isDark}
          onToggleTheme={() => setIsDark((prev) => !prev)}
        />
      </div>
    </MotionConfig>
  );
}

export function App() {
  return (
    <PlatformProvider>
      <AccessibilityProvider>
        <PlatformShell />
      </AccessibilityProvider>
    </PlatformProvider>
  );
}

export default App;
