import {MotionConfig} from 'motion/react';
import {useCallback, useEffect, useState} from 'react';
import type {StoreCategorySlug} from '../shared/storeSurface';
import {resolveOldStoreRedirectUrl} from '../shared/storeSurface';
import {AccessibilityWidget} from './components/AccessibilityWidget';
import {ActionNoticeModal} from './components/ActionNoticeModal';
import {BackendActionModal} from './components/BackendActionModal';
import {Footer} from './components/Footer';
import {MapleContextMenu} from './components/MapleContextMenu';
import {MaplePlusModal} from './components/MaplePlusModal';
import {Navbar} from './components/Navbar';
import {ScrollProgressBar} from './components/ScrollProgressBar';
import type {StoreHeaderNavItem} from './components/store/StoreHeader';
import {StoreShell} from './components/store/StoreShell';
import {resolveLinkPreviewForPath} from './config/linkPreview';
import {ExternalLinkType} from './config/site';
import {AccessibilityProvider, useAccessibility} from './context/AccessibilityContext';
import {PlatformProvider, usePlatform} from './context/PlatformContext';
import {initSmoothWheelScrolling} from './lib/smoothScroll';
import {
  getConfiguredStoreBaseUrl,
  getMainSiteAbsoluteUrl,
  getStoreAbsoluteUrl,
} from './lib/surface';
import {AccountPage} from './pages/AccountPage';
import {HomePage} from './pages/HomePage';
import {LauncherHandoffPage} from './pages/LauncherHandoffPage';
import {ShardsPage} from './pages/ShardsPage';
import {StaffPage} from './pages/StaffPage';
import {StorePage} from './pages/StorePage';
import {SupportPage} from './pages/SupportPage';
import {UninstallFeedbackPage} from './pages/UninstallFeedbackPage';

const THEME_STORAGE_KEY = 'maple_theme_v1';
const DEFAULT_STORE_NAV: StoreHeaderNavItem[] = [{id: 'all', label: 'Catalog'}];

function loadInitialTheme(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
  } catch {
    return document.documentElement.classList.contains('dark');
  }
}

function PlatformShell() {
  const {route, isStoreSurface, navigate, navigateStore, account} = usePlatform();
  const {settings} = useAccessibility();
  const [activeModalLink, setActiveModalLink] = useState<ExternalLinkType | null>(null);
  const [isDark, setIsDark] = useState<boolean>(loadInitialTheme);
  const [storeNavItems, setStoreNavItems] = useState<StoreHeaderNavItem[]>(DEFAULT_STORE_NAV);
  const [storeActiveCategory, setStoreActiveCategory] = useState<StoreCategorySlug>('all');

  const isStaff =
    account !== null &&
    (account.role === 'admin' || account.role === 'staff' || account.role === 'moderator');

  const handleToggleTheme = useCallback(() => setIsDark((prev) => !prev), []);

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
    if (isStoreSurface) return;
    return initSmoothWheelScrolling();
  }, [isStoreSurface]);

  // Redirect non-Store platform paths (e.g., /support, /feedback, /auth) off the Store domain.
  useEffect(() => {
    if (!isStoreSurface || route.storeBlocked !== 'redirect_main') return;
    const target = getMainSiteAbsoluteUrl(`${window.location.pathname}${window.location.search}`);
    window.location.replace(target);
  }, [isStoreSurface, route.storeBlocked]);

  // Redirect legacy main-site /store and /shop routes to the dedicated Store domain.
  useEffect(() => {
    if (isStoreSurface || route.page !== 'store') return;
    const target =
      resolveOldStoreRedirectUrl(
        window.location.pathname,
        window.location.search,
        getConfiguredStoreBaseUrl(),
      ) ?? getStoreAbsoluteUrl('/');
    window.location.replace(target);
  }, [isStoreSurface, route.page]);

  useEffect(() => {
    const preview = resolveLinkPreviewForPath(window.location.pathname, {isStoreSurface});
    const isDeniedStaffRoute = !isStoreSurface && route.page === 'staff' && !isStaff;
    const isBlockedStoreRoute = isStoreSurface && route.storeBlocked === 'not_found';
    const title = isDeniedStaffRoute
      ? 'Page Not Found — Maple Client'
      : isBlockedStoreRoute
        ? 'Page Not Found — Maple Store'
        : preview.title;
    const robots = isDeniedStaffRoute || isBlockedStoreRoute ? 'noindex, nofollow' : preview.robots;
    const origin = window.location.origin;
    const canonicalUrl = `${origin}${isDeniedStaffRoute || isBlockedStoreRoute ? '/' : preview.canonicalPath}`;
    const imageUrl = `${origin}${preview.imagePath}`;

    document.title = title;

    const setMetaContent = (selector: string, content: string) => {
      const el = document.querySelector<HTMLMetaElement>(selector);
      if (el) el.content = content;
    };

    const canonicalEl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonicalEl) canonicalEl.href = canonicalUrl;

    setMetaContent('meta[name="robots"]', robots);
    setMetaContent('meta[name="description"]', preview.description);
    setMetaContent('meta[property="og:url"]', canonicalUrl);
    setMetaContent('meta[property="og:title"]', title);
    setMetaContent('meta[property="og:description"]', preview.description);
    setMetaContent('meta[property="og:image"]', imageUrl);
    setMetaContent('meta[property="og:image:alt"]', preview.imageAlt);
    setMetaContent('meta[name="twitter:title"]', title);
    setMetaContent('meta[name="twitter:description"]', preview.description);
    setMetaContent('meta[name="twitter:image"]', imageUrl);
    setMetaContent('meta[name="twitter:image:alt"]', preview.imageAlt);
  }, [
    isStoreSurface,
    route.page,
    route.supportView,
    route.accountTab,
    route.storeCategory,
    route.storeItemSlug,
    route.storeBlocked,
    isStaff,
  ]);

  if (isStoreSurface) {
    const activeStorePage = route.page === 'shards' ? 'shards' : 'store';
    return (
      <MotionConfig reducedMotion={settings.reducedMotion ? 'always' : 'user'}>
        <StoreShell
          activePage={activeStorePage}
          activeCategory={storeActiveCategory}
          onSelectCategory={(cat) => navigateStore(cat)}
          onSelectShards={() => navigate('shards')}
          navItems={storeNavItems}
          isDark={isDark}
          onToggleTheme={handleToggleTheme}
        >
          {activeStorePage === 'shards' ? (
            <ShardsPage />
          ) : (
            <StorePage
              onNavItemsChange={setStoreNavItems}
              onActiveCategoryChange={setStoreActiveCategory}
            />
          )}
        </StoreShell>
      </MotionConfig>
    );
  }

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
          onToggleTheme={handleToggleTheme}
        />

        <main className="flex-1 pt-16">
          {route.page === 'home' && <HomePage onExternalAction={setActiveModalLink} />}
          {route.page === 'store' && (
            <section className="flex min-h-[60vh] flex-col items-center justify-center px-4 py-20 text-center">
              <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
                Redirecting to Maple Store…
              </h1>
              <p className="mt-2 max-w-md text-sm text-slate-600 dark:text-[#A5A09B]">
                The Maple Store has moved to its dedicated domain.
              </p>
              <a
                href={getStoreAbsoluteUrl('/')}
                className="mt-5 inline-flex items-center rounded-xl bg-[#E25303] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C74602]"
              >
                Open store.mapleclient.net
              </a>
            </section>
          )}
          {route.page === 'shards' && <ShardsPage />}
          {route.page === 'account' && <AccountPage />}
          {route.page === 'launcher_handoff' && <LauncherHandoffPage />}
          {route.page === 'support' && <SupportPage />}
          {route.page === 'staff' && <StaffPage />}
          {route.page === 'uninstall_feedback' && <UninstallFeedbackPage />}
        </main>

        <Footer onExternalAction={setActiveModalLink} />
        <MaplePlusModal />
        <BackendActionModal />
        <ActionNoticeModal
          activeLinkType={activeModalLink}
          onClose={() => setActiveModalLink(null)}
        />
        <AccessibilityWidget />
        <MapleContextMenu
          isDark={isDark}
          onToggleTheme={handleToggleTheme}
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
