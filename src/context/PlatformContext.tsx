import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  AccountSubPage,
  buildPath,
  PageRoute,
  parseLocation,
  ParsedRoute,
} from '../lib/router';
import {smoothScrollToHash, smoothScrollToY} from '../lib/smoothScroll';
import {
  GiftRecord,
  MapleAccount,
  PlatformCapabilities,
  ShardsTransaction,
} from '../types/platform';

export interface BackendActionNotice {
  title: string;
  endpoint: string;
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  summary: string;
  details: string[];
}

export interface AuthResult {
  ok: boolean;
  error?: string;
  message?: string;
  emailSent?: boolean;
  unconfiguredOAuth?: {
    provider: 'discord' | 'microsoft';
    redirectUri: string;
    requiredEnv: string[];
  };
}

interface PlatformContextValue {
  route: ParsedRoute;
  navigate: (page: PageRoute, accountTab?: AccountSubPage, hash?: string) => void;
  account: MapleAccount | null;
  isLoadingAuth: boolean;
  capabilities: PlatformCapabilities;
  hasLegacyLocalAccounts: boolean;
  dismissLegacyNotice: () => void;
  transactions: ShardsTransaction[];
  gifts: GiftRecord[];
  refreshSession: () => Promise<void>;
  signOut: () => Promise<void>;
  signOutOtherSessions: () => Promise<AuthResult>;
  updateAccountHandle: (nextHandle: string) => Promise<AuthResult>;
  startOAuthFlow: (provider: 'discord' | 'microsoft', mode: 'login' | 'link') => Promise<AuthResult>;
  unlinkDiscord: () => Promise<AuthResult>;
  backendNotice: BackendActionNotice | null;
  triggerBackendNotice: (notice: BackendActionNotice) => void;
  closeBackendNotice: () => void;
}

const LEGACY_ACCOUNTS_KEY = 'maple_player_accounts_v2';
const LEGACY_ACTIVE_KEY = 'maple_active_account_id_v2';

const DEFAULT_CAPABILITIES: PlatformCapabilities = {
  discordOAuthConfigured: false,
  discordRedirectUri: '/api/auth/discord/callback',
  microsoftOAuthConfigured: false,
  microsoftRedirectUri: '/api/auth/microsoft/callback',
  emailDeliveryConfigured: false,
};

const PlatformContext = createContext<PlatformContextValue | null>(null);

function detectLegacyLocalAccounts(): boolean {
  try {
    const raw = window.localStorage.getItem(LEGACY_ACCOUNTS_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0;
  } catch {
    return false;
  }
}

async function apiRequest<T>(
  url: string,
  options: RequestInit = {},
): Promise<{status: number; ok: boolean; data: T & {error?: string}}> {
  const headers = new Headers(options.headers);
  headers.set('X-Requested-With', 'maple-web');
  try {
    if (window.self !== window.top) {
      headers.set('X-Maple-Embedded', '1');
    }
  } catch {
    headers.set('X-Maple-Embedded', '1');
  }
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });
  const data = (await res.json().catch(() => ({}))) as T & {error?: string};
  return {status: res.status, ok: res.ok, data};
}

function isAllowedOAuthOrigin(origin: string): boolean {
  if (origin === window.location.origin) return true;
  try {
    const host = new URL(origin).hostname;
    return (
      host === 'mapleclient.net' ||
      host.endsWith('.mapleclient.net') ||
      host.endsWith('.vercel.app') ||
      host.endsWith('.run.app') ||
      host === 'localhost' ||
      host === '127.0.0.1'
    );
  } catch {
    return false;
  }
}

export function PlatformProvider({children}: {children: ReactNode}) {
  const [route, setRoute] = useState<ParsedRoute>(() => parseLocation());
  const [account, setAccount] = useState<MapleAccount | null>(null);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [capabilities, setCapabilities] = useState<PlatformCapabilities>(DEFAULT_CAPABILITIES);
  const [hasLegacyLocalAccounts, setHasLegacyLocalAccounts] = useState<boolean>(() =>
    detectLegacyLocalAccounts(),
  );
  const [backendNotice, setBackendNotice] = useState<BackendActionNotice | null>(null);

  const refreshSession = useCallback(async () => {
    try {
      const res = await apiRequest<{
        account: MapleAccount | null;
        capabilities?: PlatformCapabilities;
      }>('/api/v1/auth/me');
      if (res.ok) {
        setAccount(res.data.account ?? null);
        if (res.data.capabilities) {
          setCapabilities(res.data.capabilities);
        }
      }
    } catch {
      // Keep current state if transient network issue
    } finally {
      setIsLoadingAuth(false);
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  useEffect(() => {
    const onPopState = () => {
      setRoute(parseLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const dismissLegacyNotice = useCallback(() => {
    try {
      window.localStorage.removeItem(LEGACY_ACCOUNTS_KEY);
      window.localStorage.removeItem(LEGACY_ACTIVE_KEY);
    } catch {
      // Ignore storage error
    }
    setHasLegacyLocalAccounts(false);
  }, []);

  const navigate = useCallback(
    (page: PageRoute, accountTab: AccountSubPage = 'overview', hash = '') => {
      const nextPath = buildPath(page, accountTab);
      const fullUrl = hash ? `${nextPath}${hash}` : nextPath;

      try {
        if (window.location.pathname + window.location.hash !== fullUrl) {
          window.history.pushState(null, '', fullUrl);
        }
      } catch {
        // Ignore history restrictions in sandboxed embeds
      }

      setRoute({page, accountTab, hash});

      if (hash && page === 'home') {
        window.setTimeout(() => {
          smoothScrollToHash(hash, 72);
        }, 50);
      } else {
        smoothScrollToY(0, 320);
      }
    },
    [],
  );

  const signOut = useCallback(async () => {
    await apiRequest<{ok: boolean}>('/api/v1/auth/logout', {method: 'POST'}).catch(() => null);
    setAccount(null);
  }, []);

  const signOutOtherSessions = useCallback(async (): Promise<AuthResult> => {
    const res = await apiRequest<{ok: boolean; message?: string}>('/api/v1/auth/logout-all', {
      method: 'POST',
    });
    if (!res.ok) {
      return {ok: false, error: res.data.error ?? 'Could not revoke other sessions.'};
    }
    return {ok: true, message: res.data.message ?? 'Other active sessions signed out.'};
  }, []);

  const updateAccountHandle = useCallback(async (nextHandle: string): Promise<AuthResult> => {
    const res = await apiRequest<{account: MapleAccount}>('/api/v1/account/handle', {
      method: 'PATCH',
      body: JSON.stringify({handle: nextHandle}),
    });
    if (!res.ok) {
      return {ok: false, error: res.data.error ?? 'Could not update Maple handle.'};
    }
    setAccount(res.data.account);
    return {ok: true};
  }, []);

  const startOAuthFlow = useCallback(
    async (provider: 'discord' | 'microsoft', mode: 'login' | 'link'): Promise<AuthResult> => {
      let startRes: {
        status: number;
        ok: boolean;
        data: {
          configured?: boolean;
          authorizationUrl?: string;
          redirectUri?: string;
          requiredEnv?: string[];
          error?: string;
        };
      };

      try {
        startRes = await apiRequest<{
          configured?: boolean;
          authorizationUrl?: string;
          redirectUri?: string;
          requiredEnv?: string[];
        }>(`/api/v1/oauth/${provider}/start`, {
          method: 'POST',
          body: JSON.stringify({mode}),
        });
      } catch {
        return {
          ok: false,
          error: 'Could not reach the Maple authentication server. Please try again.',
        };
      }

      if (!startRes.ok || !startRes.data.authorizationUrl) {
        if (startRes.status === 503 && startRes.data.configured === false) {
          return {
            ok: false,
            error: startRes.data.error ?? `${provider} OAuth is not configured on the server.`,
            unconfiguredOAuth: {
              provider,
              redirectUri: startRes.data.redirectUri ?? '',
              requiredEnv: startRes.data.requiredEnv ?? [],
            },
          };
        }
        return {
          ok: false,
          error:
            startRes.data.error ??
            `Could not start OAuth authorization (HTTP ${startRes.status}).`,
        };
      }

      const authUrl = startRes.data.authorizationUrl;
      try {
        const redirectParam = new URL(authUrl).searchParams.get('redirect_uri');
        if (redirectParam) {
          const cbHost = new URL(redirectParam).hostname.toLowerCase();
          const curHost = window.location.hostname.toLowerCase();
          const bothMaple =
            (cbHost === 'mapleclient.net' || cbHost.endsWith('.mapleclient.net')) &&
            (curHost === 'mapleclient.net' || curHost.endsWith('.mapleclient.net'));
          if (!bothMaple && cbHost !== curHost && curHost.endsWith('.vercel.app')) {
            return {
              ok: false,
              error: `Sign in from ${new URL(redirectParam).origin} instead of this preview URL so your browser cookie matches the OAuth callback.`,
            };
          }
        }
      } catch {
        // Ignore URL parsing issues and proceed with popup
      }

      const popup = window.open(
        authUrl,
        `maple_${provider}_oauth`,
        'width=540,height=720,resizable=yes,scrollbars=yes',
      );
      if (!popup) {
        return {
          ok: false,
          error:
            'Browser blocked the OAuth popup window. Allow popups for this site and try again.',
        };
      }

      return new Promise<AuthResult>((resolve) => {
        let settled = false;
        let pollTimer: number | null = null;

        const cleanup = () => {
          window.removeEventListener('message', onMessage);
          if (pollTimer !== null) {
            window.clearInterval(pollTimer);
            pollTimer = null;
          }
        };

        const finish = (result: AuthResult) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(result);
        };

        const onMessage = (event: MessageEvent) => {
          if (!isAllowedOAuthOrigin(event.origin)) return;
          const payload = event.data as {
            type?: string;
            ok?: boolean;
            provider?: string;
            notice?: string | null;
            error?: string | null;
          } | null;
          if (!payload || payload.type !== 'MAPLE_OAUTH_RESULT' || payload.provider !== provider) {
            return;
          }

          void refreshSession().then(() => {
            if (payload.ok) {
              finish({
                ok: true,
                message:
                  payload.notice ??
                  (provider === 'discord'
                    ? 'Discord account connected.'
                    : 'Microsoft account verified.'),
              });
            } else {
              finish({
                ok: false,
                error: payload.error ?? 'OAuth authorization failed.',
              });
            }
          });
        };

        window.addEventListener('message', onMessage);

        pollTimer = window.setInterval(() => {
          if (popup.closed) {
            void refreshSession().then(() => {
              finish({ok: false, error: 'Authorization window was closed before completing.'});
            });
          }
        }, 500);
      });
    },
    [refreshSession],
  );

  const unlinkDiscord = useCallback(async (): Promise<AuthResult> => {
    const res = await apiRequest<{account: MapleAccount}>('/api/v1/account/links/discord', {
      method: 'DELETE',
    });
    if (!res.ok) {
      return {ok: false, error: res.data.error ?? 'Could not unlink Discord account.'};
    }
    setAccount(res.data.account);
    return {ok: true, message: 'Discord account disconnected.'};
  }, []);

  const transactions = useMemo<ShardsTransaction[]>(() => [], []);
  const gifts = useMemo<GiftRecord[]>(() => [], []);

  const value = useMemo<PlatformContextValue>(
    () => ({
      route,
      navigate,
      account,
      isLoadingAuth,
      capabilities,
      hasLegacyLocalAccounts,
      dismissLegacyNotice,
      transactions,
      gifts,
      refreshSession,
      signOut,
      signOutOtherSessions,
      updateAccountHandle,
      startOAuthFlow,
      unlinkDiscord,
      backendNotice,
      triggerBackendNotice: setBackendNotice,
      closeBackendNotice: () => setBackendNotice(null),
    }),
    [
      route,
      navigate,
      account,
      isLoadingAuth,
      capabilities,
      hasLegacyLocalAccounts,
      dismissLegacyNotice,
      transactions,
      gifts,
      refreshSession,
      signOut,
      signOutOtherSessions,
      updateAccountHandle,
      startOAuthFlow,
      unlinkDiscord,
      backendNotice,
    ],
  );

  return <PlatformContext.Provider value={value}>{children}</PlatformContext.Provider>;
}

export function usePlatform(): PlatformContextValue {
  const ctx = useContext(PlatformContext);
  if (!ctx) {
    throw new Error('usePlatform must be used within PlatformProvider');
  }
  return ctx;
}
