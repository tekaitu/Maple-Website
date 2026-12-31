import {MotionConfig} from 'motion/react';
import {useCallback, useEffect, useState} from 'react';
import type {StoreCategorySlug} from '../shared/storeSurface';
import {
  resolveOldPanelRedirectUrl,
  resolveOldStoreRedirectUrl,
  resolveOldSupportRedirectUrl,
} from '../shared/storeSurface';
import {AccessibilityWidget} from './components/AccessibilityWidget';
import {ActionNoticeModal} from './components/ActionNoticeModal';
import {BackendActionModal} from './components/BackendActionModal';
import {CookieConsentBanner} from './components/CookieConsentBanner';
import {Footer} from './components/Footer';
import {CustomStatusModal} from './components/CustomStatusModal';
import {MapleContextMenu} from './components/MapleContextMenu';
import {MaplePlusModal} from './components/MaplePlusModal';
import {Navbar} from './components/Navbar';
import {PanelShell} from './components/panel/PanelShell';
import {ScrollProgressBar} from './components/ScrollProgressBar';
import type {StoreHeaderNavItem} from './components/store/StoreHeader';
import {StoreShell} from './components/store/StoreShell';
import {SupportShell} from './components/support/SupportShell';
import {resolveLinkPreviewForPath} from './config/linkPreview';
import {ExternalLinkType} from './config/site';
import {AccessibilityProvider, useAccessibility} from './context/AccessibilityContext';
import {HomepageConfigProvider} from './context/HomepageConfigContext';
import {PlatformProvider, usePlatform} from './context/PlatformContext';
import {StoreCurrencyProvider} from './context/StoreCurrencyContext';
import {initSmoothWheelScrolling} from './lib/smoothScroll';
import {
  getConfiguredPanelBaseUrl,
  getConfiguredStoreBaseUrl,
  getConfiguredSupportBaseUrl,
  getMainSiteAbsoluteUrl,
  getPanelAbsoluteUrl,
  getStoreAbsoluteUrl,
  getSupportAbsoluteUrl,
} from './lib/surface';
import {AccountPage} from './pages/AccountPage';
import {DashboardPage} from './pages/DashboardPage';
import {HomePage} from './pages/HomePage';
import {LauncherHandoffPage} from './pages/LauncherHandoffPage';
import {MaplePlusPage} from './pages/MaplePlusPage';
import {ShardsPage} from './pages/ShardsPage';
import {StaffPage} from './pages/StaffPage';
import {StorePage} from './pages/StorePage';
import {SupportPage} from './pages/SupportPage';
import {TeamPage} from './pages/TeamPage';
import {UninstallFeedbackPage} from './pages/UninstallFeedbackPage';
import {PartnershipInvitePage} from './pages/partnerships/PartnershipInvitePage';
import {PartnerWorkspacePage} from './pages/partnerships/PartnerWorkspacePage';
import {PartnershipsAdminPage} from './pages/partnerships/PartnershipsAdminPage';

import {
  persistThemePreference,
  readCurrentThemePreference,
  THEME_STORAGE_KEY,
} from './lib/theme';

const DEFAULT_STORE_NAV: StoreHeaderNavItem[] = [{id: 'all', label: 'Catalog'}];

function loadInitialTheme(): boolean {
  return readCurrentThemePreference();
}

function PlatformShell() {
  const {
    route,
    isStoreSurface,
    isPanelSurface,
    isSupportSurface,
    navigate,
    navigateStore,
    account,
  } = usePlatform();
  const {settings} = useAccessibility();
  const [activeModalLink, setActiveModalLink] = useState<ExternalLinkType | null>(null);
  const [isDark, setIsDark] = useState<boolean>(loadInitialTheme);
  const [storeNavItems, setStoreNavItems] = useState<StoreHeaderNavItem[]>(DEFAULT_STORE_NAV);
  const [storeActiveCategory, setStoreActiveCategory] = useState<StoreCategorySlug>('all');
  const [activePartnerToken, setActivePartnerToken] = useState<string>('');

  const isPartnershipRoute =
    route.page === 'partnership_invite' ||
    route.page === 'partnership_workspace' ||
    route.page === 'partnership_admin';

  const isStaff =
    account !== null &&
    (account.role === 'admin' || account.role === 'staff' || account.role === 'moderator');

  const handleToggleTheme = useCallback(() => setIsDark((prev) => !prev), []);

  useEffect(() => {
    persistThemePreference(isDark);
  }, [isDark]);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY) return;
      setIsDark(event.newValue === 'dark');
    };
    const handleVisibility = () => {
      if (document.hidden) return;
      setIsDark(readCurrentThemePreference());
    };
    window.addEventListener('storage', handleStorage);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('storage', handleStorage);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  useEffect(() => {
    if (isStoreSurface || isPanelSurface || isSupportSurface || isPartnershipRoute) return;
    return initSmoothWheelScrolling();
  }, [isStoreSurface, isPanelSurface, isSupportSurface, isPartnershipRoute]);

  // Redirect non-Store platform paths (e.g., /support, /feedback, /auth) off the Store domain.
  useEffect(() => {
    if (!isStoreSurface || route.storeBlocked !== 'redirect_main') return;
    const target = getMainSiteAbsoluteUrl(`${window.location.pathname}${window.location.search}`);
    window.location.replace(target);
  }, [isStoreSurface, route.storeBlocked]);

  // Redirect cross-domain paths off the dedicated Panel domain.
  useEffect(() => {
    if (!isPanelSurface) return;
    if (route.panelBlocked === 'redirect_main') {
      window.location.replace(getMainSiteAbsoluteUrl(`${window.location.pathname}${window.location.search}`));
    } else if (route.panelBlocked === 'redirect_store') {
      const target =
        resolveOldStoreRedirectUrl(window.location.pathname, window.location.search, getConfiguredStoreBaseUrl()) ??
        getStoreAbsoluteUrl(window.location.pathname === '/shards' ? '/shards' : '/');
      window.location.replace(target);
    } else if (route.panelBlocked === 'redirect_support') {
      const target =
        resolveOldSupportRedirectUrl(window.location.pathname, window.location.search, getConfiguredSupportBaseUrl()) ??
        getSupportAbsoluteUrl('/');
      window.location.replace(target);
    }
  }, [isPanelSurface, route.panelBlocked]);

  // Redirect cross-domain paths off the dedicated Support domain.
  useEffect(() => {
    if (!isSupportSurface) return;
    if (route.supportBlocked === 'redirect_main') {
      window.location.replace(getMainSiteAbsoluteUrl(`${window.location.pathname}${window.location.search}`));
    } else if (route.supportBlocked === 'redirect_store') {
      const target =
        resolveOldStoreRedirectUrl(window.location.pathname, window.location.search, getConfiguredStoreBaseUrl()) ??
        getStoreAbsoluteUrl(window.location.pathname === '/shards' ? '/shards' : '/');
      window.location.replace(target);
    } else if (route.supportBlocked === 'redirect_panel') {
      window.location.replace(getPanelAbsoluteUrl('/'));
    }
  }, [isSupportSurface, route.supportBlocked]);

  // Redirect legacy main-site /store, /shop, /panel, /staff, /admin, and /support routes to dedicated subdomains.
  useEffect(() => {
    if (isStoreSurface || isPanelSurface || isSupportSurface) return;
    if (route.page === 'store') {
      const target =
        resolveOldStoreRedirectUrl(
          window.location.pathname,
          window.location.search,
          getConfiguredStoreBaseUrl(),
        ) ?? getStoreAbsoluteUrl('/');
      window.location.replace(target);
    } else if (route.page === 'staff') {
      const target =
        resolveOldPanelRedirectUrl(
          window.location.pathname,
          window.location.search,
          getConfiguredPanelBaseUrl(),
        ) ?? getPanelAbsoluteUrl('/');
      window.location.replace(target);
    } else if (route.page === 'support') {
      const target =
        resolveOldSupportRedirectUrl(
          window.location.pathname,
          window.location.search,
          getConfiguredSupportBaseUrl(),
        ) ?? getSupportAbsoluteUrl('/');
      window.location.replace(target);
    }
  }, [isStoreSurface, isPanelSurface, isSupportSurface, route.page]);

  useEffect(() => {
    const preview = resolveLinkPreviewForPath(window.location.pathname, {
      isStoreSurface,
      isPanelSurface,
      isSupportSurface,
    });
    const isDeniedStaffRoute =
      (!isStoreSurface && !isSupportSurface && route.page === 'staff' && !isStaff) ||
      (isPanelSurface && route.panelBlocked === 'not_found');
    const isBlockedStoreRoute = isStoreSurface && route.storeBlocked === 'not_found';
    const isBlockedSupportRoute = isSupportSurface && route.supportBlocked === 'not_found';
    const title = isPartnershipRoute
      ? route.page === 'partnership_admin'
        ? 'Maple Partnerships — Admin Control Center'
        : route.page === 'partnership_workspace'
          ? 'Maple Partnerships — Partner Workspace'
          : 'Maple Partnerships — Private Invitation'
      : isDeniedStaffRoute
        ? `Page Not Found — ${isPanelSurface ? 'Maple Panel' : 'Maple Client'}`
        : isBlockedStoreRoute
          ? 'Page Not Found — Maple Store'
          : isBlockedSupportRoute
            ? 'Page Not Found — Maple Support'
            : preview.title;
    const robots =
      isPartnershipRoute || isDeniedStaffRoute || isBlockedStoreRoute || isBlockedSupportRoute
        ? 'noindex, nofollow'
        : preview.robots;
    const origin = window.location.origin;
    const canonicalUrl = `${origin}${
      isPartnershipRoute || isDeniedStaffRoute || isBlockedStoreRoute || isBlockedSupportRoute ? '/' : preview.canonicalPath
    }`;
    const imageUrl = `${origin}${preview.imagePath}`;

    document.title = title;

    const setMetaContent = (selector: string, content: string) => {
      const el = document.querySelector<HTMLMetaElement>(selector);
      if (el) el.content = content;
    };

    const ensureMeta = (name: string, content: string) => {
      let el = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
      if (!el) {
        el = document.createElement('meta');
        el.name = name;
        document.head.appendChild(el);
      }
      el.content = content;
    };

    const canonicalEl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonicalEl) canonicalEl.href = canonicalUrl;

    setMetaContent('meta[name="robots"]', robots);
    ensureMeta('referrer', isPartnershipRoute ? 'no-referrer' : 'strict-origin-when-cross-origin');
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
    isPanelSurface,
    isSupportSurface,
    isPartnershipRoute,
    route.page,
    route.supportView,
    route.accountTab,
    route.storeCategory,
    route.storeItemSlug,
    route.storeBlocked,
    route.panelBlocked,
    route.supportBlocked,
    isStaff,
  ]);

  // Render Maple Partnerships Hub as a strictly standalone, invitation-only portal (no public Navbar/Footer).
  if (isPartnershipRoute) {
    return (
      <MotionConfig reducedMotion={settings.reducedMotion ? 'always' : 'user'}>
        {route.page === 'partnership_invite' && route.partnershipToken ? (
          <PartnershipInvitePage
            token={route.partnershipToken}
            isDark={isDark}
            onToggleTheme={handleToggleTheme}
            onOpenWorkspace={() => {
              setActivePartnerToken(route.partnershipToken ?? '');
              window.history.pushState({}, '', '/partnerships/workspace');
              window.dispatchEvent(new PopStateEvent('popstate'));
            }}
          />
        ) : route.page === 'partnership_workspace' ? (
          <PartnerWorkspacePage
            token={activePartnerToken}
            isDark={isDark}
            onToggleTheme={handleToggleTheme}
          />
        ) : (
          <PartnershipsAdminPage
            initialSection={route.partnershipAdminSection}
            isDark={isDark}
            onToggleTheme={handleToggleTheme}
            onNavigateSection={(sec) => {
              const target = sec === 'overview' ? '/partnerships/admin' : `/partnerships/admin/${encodeURIComponent(sec)}`;
              if (window.location.pathname !== target) {
                window.history.pushState({}, '', target);
              }
            }}
          />
        )}
      </MotionConfig>
    );
  }

  if (isStoreSurface) {
    const activeStorePage =
      route.page === 'shards'
        ? 'shards'
        : route.page === 'maple_plus'
          ? 'maple_plus'
          : 'store';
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
          onExternalAction={setActiveModalLink}
          activeModalLink={activeModalLink}
          onCloseModalLink={() => setActiveModalLink(null)}
        >
          {activeStorePage === 'shards' ? (
            <ShardsPage />
          ) : activeStorePage === 'maple_plus' ? (
            <MaplePlusPage />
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

  if (isPanelSurface) {
    return (
      <MotionConfig reducedMotion={settings.reducedMotion ? 'always' : 'user'}>
        <PanelShell isDark={isDark} onToggleTheme={handleToggleTheme}>
          {route.page === 'account' ? (
            <AccountPage />
          ) : route.panelBlocked === 'not_found' ? (
            <section className="flex min-h-[60vh] flex-col items-center justify-center px-4 py-20 text-center">
              <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
                Page not found
              </h1>
              <p className="mt-2 max-w-md text-sm text-slate-600 dark:text-[#A5A09B]">
                This route is not available on Maple Panel.
              </p>
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('staff');
                }}
                className="mt-5 inline-flex items-center rounded-xl bg-[#E25303] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C74602]"
              >
                Back to Dashboard
              </a>
            </section>
          ) : (
            <StaffPage />
          )}
        </PanelShell>
      </MotionConfig>
    );
  }

  if (isSupportSurface) {
    return (
      <MotionConfig reducedMotion={settings.reducedMotion ? 'always' : 'user'}>
        <SupportShell
          isDark={isDark}
          onToggleTheme={handleToggleTheme}
          onExternalAction={setActiveModalLink}
          activeModalLink={activeModalLink}
          onCloseModalLink={() => setActiveModalLink(null)}
        >
          {route.page === 'account' ? (
            <AccountPage />
          ) : route.supportBlocked === 'not_found' ? (
            <section className="flex min-h-[60vh] flex-col items-center justify-center px-4 py-20 text-center">
              <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
                Page not found
              </h1>
              <p className="mt-2 max-w-md text-sm text-slate-600 dark:text-[#A5A09B]">
                This route is not available on Maple Support.
              </p>
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('support');
                }}
                className="mt-5 inline-flex items-center rounded-xl bg-[#E25303] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C74602]"
              >
                Go to Support Home
              </a>
            </section>
          ) : (
            <SupportPage />
          )}
        </SupportShell>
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
          {route.page === 'maple_plus' && <MaplePlusPage />}
          {route.page === 'account' && <AccountPage />}
          {route.page === 'dashboard' && <DashboardPage />}
          {route.page === 'launcher_handoff' && <LauncherHandoffPage />}
          {route.page === 'support' && (
            <section className="flex min-h-[60vh] flex-col items-center justify-center px-4 py-20 text-center">
              <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
                Redirecting to Maple Support…
              </h1>
              <p className="mt-2 max-w-md text-sm text-slate-600 dark:text-[#A5A09B]">
                The Maple Support Center has moved to its dedicated domain.
              </p>
              <a
                href={getSupportAbsoluteUrl('/')}
                className="mt-5 inline-flex items-center rounded-xl bg-[#E25303] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C74602]"
              >
                Open support.mapleclient.net
              </a>
            </section>
          )}
          {route.page === 'staff' && (
            <section className="flex min-h-[60vh] flex-col items-center justify-center px-4 py-20 text-center">
              <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
                Redirecting to Maple Panel…
              </h1>
              <p className="mt-2 max-w-md text-sm text-slate-600 dark:text-[#A5A09B]">
                The Maple Staff Panel has moved to its dedicated domain.
              </p>
              <a
                href={getPanelAbsoluteUrl('/')}
                className="mt-5 inline-flex items-center rounded-xl bg-[#E25303] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C74602]"
              >
                Open panel.mapleclient.net
              </a>
            </section>
          )}
          {route.page === 'team' && <TeamPage />}
          {route.page === 'uninstall_feedback' && <UninstallFeedbackPage />}
        </main>

        <Footer onExternalAction={setActiveModalLink} />
        <MaplePlusModal />
        <CustomStatusModal />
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
        <HomepageConfigProvider>
          <StoreCurrencyProvider>
            <PlatformShell />
            <CookieConsentBanner />
          </StoreCurrencyProvider>
        </HomepageConfigProvider>
      </AccessibilityProvider>
    </PlatformProvider>
  );
}

export default App;
