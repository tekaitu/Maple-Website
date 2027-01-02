import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type {MapleSurface, StoreCategorySlug} from '../../shared/storeSurface';
import {
  AccountSubPage,
  buildDashboardPath,
  buildPath,
  buildStorePath,
  DashboardTab,
  PageRoute,
  parseLocation,
  ParsedRoute,
} from '../lib/router';
import {getCurrentMapleSurface, isAllowedCrossSubdomainOrigin} from '../lib/surface';
import {recordRecentMainPage} from '../lib/recentPage';
import {smoothScrollToHash, smoothScrollToY} from '../lib/smoothScroll';
import {
  DiscordBotLinkSessionInfo,
  DiscordLinkCodeResult,
  GiftRecord,
  MapleAccount,
  MaplePlusPlanId,
  PlatformCapabilities,
  ShardsTransaction,
  SupportAccessSummary,
  SupportTicketRecord,
  TebexCheckoutSessionStatus,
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

export interface SupportSubmitResult {
  ok: boolean;
  error?: string;
  message?: string;
  ticket?: SupportTicketRecord;
  emailDelivered?: boolean;
}

interface PlatformContextValue {
  route: ParsedRoute;
  surface: MapleSurface;
  isStoreSurface: boolean;
  isPanelSurface: boolean;
  isSupportSurface: boolean;
  navigate: (page: PageRoute, accountTab?: AccountSubPage, hash?: string, query?: string) => void;
  navigateDashboard: (tab: DashboardTab, query?: string) => void;
  navigateStore: (category?: StoreCategorySlug, itemSlug?: string, query?: string) => void;
  navigateSupport: (subPath?: string, query?: string, hash?: string) => void;
  pendingTradeCount: number;
  refreshPendingTradeCount: () => Promise<number>;
  shardsModalOpen: boolean;
  openShardsModal: () => void;
  closeShardsModal: () => void;
  maplePlusModalOpen: boolean;
  openMaplePlusModal: () => void;
  closeMaplePlusModal: () => void;
  customStatusModalOpen: boolean;
  openCustomStatusModal: () => void;
  closeCustomStatusModal: () => void;
  startStoreCheckout: (productId: string) => Promise<{
    ok: boolean;
    checkoutUrl?: string;
    sessionId?: string;
    error?: string;
  }>;
  getCheckoutSessionStatus: (sessionId: string) => Promise<{
    ok: boolean;
    session?: TebexCheckoutSessionStatus;
    error?: string;
  }>;
  subscribeToMaplePlus: (planId: MaplePlusPlanId) => Promise<AuthResult>;
  account: MapleAccount | null;
  supportAccess: SupportAccessSummary;
  isLoadingAuth: boolean;
  capabilities: PlatformCapabilities;
  hasLegacyLocalAccounts: boolean;
  dismissLegacyNotice: () => void;
  transactions: ShardsTransaction[];
  gifts: GiftRecord[];
  refreshSession: () => Promise<MapleAccount | null>;
  loginWithEmail: (email: string, password: string) => Promise<AuthResult>;
  registerWithEmail: (input: {
    handle?: string;
    email: string;
    password: string;
  }) => Promise<AuthResult>;
  verifyEmail: (token: string) => Promise<AuthResult>;
  resendVerification: () => Promise<AuthResult>;
  requestPasswordReset: (email: string) => Promise<AuthResult>;
  resetPassword: (token: string, newPassword: string) => Promise<AuthResult>;
  setOrChangePassword: (input: {
    currentPassword?: string;
    newPassword: string;
    email?: string;
  }) => Promise<AuthResult>;
  signOut: () => Promise<void>;
  signOutOtherSessions: () => Promise<AuthResult>;
  updateAccountHandle: (nextHandle: string) => Promise<AuthResult>;
  changeAccountEmail: (input: {newEmail: string; currentPassword?: string}) => Promise<AuthResult>;
  deleteOwnAccount: (input: {
    confirmText: string;
    currentPassword?: string;
    reauthToken?: string;
  }) => Promise<AuthResult>;
  startDeleteReauthFlow: () => Promise<
    {ok: true; reauthToken: string; expiresAtIso: string} | {ok: false; error: string}
  >;
  completeMapleAccount: (input: {
    handle?: string;
    email?: string;
    password?: string;
  }) => Promise<AuthResult>;
  claimLegacyEntitlements: () => Promise<AuthResult>;
  equipCosmetic: (cosmeticId: string, equipped: boolean) => Promise<AuthResult>;
  equipBadge: (badgeId: string) => Promise<AuthResult>;
  unequipBadge: () => Promise<AuthResult>;
  startOAuthFlow: (provider: 'discord' | 'microsoft', mode: 'login' | 'link') => Promise<AuthResult>;
  unlinkDiscord: () => Promise<AuthResult>;
  unlinkMinecraft: () => Promise<AuthResult>;
  createDiscordLinkCode: () => Promise<
    {ok: true; result: DiscordLinkCodeResult} | {ok: false; error: string}
  >;
  inspectDiscordBotLinkSession: (
    token: string,
  ) => Promise<{ok: true; session: DiscordBotLinkSessionInfo} | {ok: false; error: string}>;
  completeDiscordBotLinkSession: (token: string) => Promise<AuthResult>;
  submitSupportTicket: (input: {
    senderName: string;
    senderEmail: string;
    category: string;
    subject: string;
    message: string;
  }) => Promise<SupportSubmitResult>;
  backendNotice: BackendActionNotice | null;
  triggerBackendNotice: (notice: BackendActionNotice) => void;
  closeBackendNotice: () => void;
}

const LEGACY_ACCOUNTS_KEY = 'maple_player_accounts_v2';
const LEGACY_ACTIVE_KEY = 'maple_active_account_id_v2';

const DEFAULT_SUPPORT_ACCESS: SupportAccessSummary = {
  isSupportStaff: false,
  isAdminPanelEligible: false,
  roleSlug: null,
  roleName: null,
  teamId: null,
  availability: 'offline',
  permissions: [],
};

const DEFAULT_CAPABILITIES: PlatformCapabilities = {
  discordOAuthConfigured: false,
  discordAutoJoinConfigured: false,
  discordBotInteractionsConfigured: false,
  discordRedirectUri: '/api/auth/discord/callback',
  microsoftOAuthConfigured: false,
  microsoftSecretFormatWarning: false,
  microsoftRedirectUri: '/api/auth/microsoft/callback',
  emailDeliveryConfigured: false,
  tebexCheckoutConfigured: false,
  tebexWebhookConfigured: false,
  tebexProductAvailability: {},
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

export async function mapleApiRequest<T>(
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
  return isAllowedCrossSubdomainOrigin(origin);
}

export function PlatformProvider({children}: {children: ReactNode}) {
  const surface = useMemo<MapleSurface>(() => getCurrentMapleSurface(), []);
  const isStoreSurface = surface === 'store';
  const isPanelSurface = surface === 'panel';
  const isSupportSurface = surface === 'support';
  const routeSurfaceOptions = useMemo(
    () => ({isStoreSurface, isPanelSurface, isSupportSurface}),
    [isStoreSurface, isPanelSurface, isSupportSurface],
  );
  const [route, setRoute] = useState<ParsedRoute>(() =>
    parseLocation(window.location.pathname, window.location.hash, routeSurfaceOptions),
  );
  const [shardsModalOpen, setShardsModalOpen] = useState<boolean>(false);
  const [maplePlusModalOpen, setMaplePlusModalOpen] = useState<boolean>(false);
  const [customStatusModalOpen, setCustomStatusModalOpen] = useState<boolean>(false);
  const [account, setAccount] = useState<MapleAccount | null>(null);
  const [supportAccess, setSupportAccess] = useState<SupportAccessSummary>(DEFAULT_SUPPORT_ACCESS);
  const [transactions, setTransactions] = useState<ShardsTransaction[]>([]);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [capabilities, setCapabilities] = useState<PlatformCapabilities>(DEFAULT_CAPABILITIES);
  const [hasLegacyLocalAccounts, setHasLegacyLocalAccounts] = useState<boolean>(() =>
    detectLegacyLocalAccounts(),
  );
  const [backendNotice, setBackendNotice] = useState<BackendActionNotice | null>(null);

  const closeShardsModal = useCallback(() => setShardsModalOpen(false), []);
  const openMaplePlusModal = useCallback(() => setMaplePlusModalOpen(true), []);
  const closeMaplePlusModal = useCallback(() => setMaplePlusModalOpen(false), []);
  const openCustomStatusModal = useCallback(() => setCustomStatusModalOpen(true), []);
  const closeCustomStatusModal = useCallback(() => setCustomStatusModalOpen(false), []);

  const refreshSession = useCallback(async (): Promise<MapleAccount | null> => {
    try {
      const res = await mapleApiRequest<{
        account: MapleAccount | null;
        supportAccess?: SupportAccessSummary;
        transactions?: ShardsTransaction[];
        capabilities?: PlatformCapabilities;
      }>('/api/v1/auth/me');
      if (res.ok) {
        const nextAccount = res.data.account ?? null;
        setAccount(nextAccount);
        setSupportAccess(res.data.supportAccess ?? DEFAULT_SUPPORT_ACCESS);
        setTransactions(Array.isArray(res.data.transactions) ? res.data.transactions : []);
        if (res.data.capabilities) {
          setCapabilities(res.data.capabilities);
        }
        return nextAccount;
      }
      return null;
    } catch {
      // Keep current state if transient network issue
      return null;
    } finally {
      setIsLoadingAuth(false);
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  useEffect(() => {
    const onPopState = () => {
      setRoute(parseLocation(window.location.pathname, window.location.hash, routeSurfaceOptions));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [routeSurfaceOptions]);

  useEffect(() => {
    recordRecentMainPage(route, window.location.href);
  }, [route]);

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
    (page: PageRoute, accountTab: AccountSubPage = 'overview', hash = '', query = '') => {
      const nextPath = buildPath(page, accountTab, '', routeSurfaceOptions);
      const normalizedQuery = query && !query.startsWith('?') ? `?${query}` : query;
      const fullUrl = `${nextPath}${normalizedQuery}${hash}`;

      try {
        if (window.location.pathname + window.location.search + window.location.hash !== fullUrl) {
          window.history.pushState(null, '', fullUrl);
        }
      } catch {
        // Ignore history restrictions in sandboxed embeds
      }

      setRoute(parseLocation(nextPath, hash, routeSurfaceOptions));

      if (hash && page === 'home') {
        window.setTimeout(() => {
          smoothScrollToHash(hash, 72);
        }, 50);
      } else {
        smoothScrollToY(0, 320);
      }
    },
    [routeSurfaceOptions],
  );

  const [pendingTradeCount, setPendingTradeCount] = useState(0);

  const refreshPendingTradeCount = useCallback(async (): Promise<number> => {
    if (!account?.linkedMinecraft?.ownershipVerifiedViaMicrosoft) {
      setPendingTradeCount(0);
      return 0;
    }
    try {
      const res = await mapleApiRequest<{pendingIncomingCount?: number}>('/api/v1/market/trades?summary=1');
      if (!res.ok) return 0;
      const count = Math.max(0, Number(res.data?.pendingIncomingCount ?? 0));
      setPendingTradeCount(count);
      return count;
    } catch {
      return 0;
    }
  }, [account?.linkedMinecraft?.ownershipVerifiedViaMicrosoft]);

  useEffect(() => {
    if (!account?.linkedMinecraft?.ownershipVerifiedViaMicrosoft) {
      setPendingTradeCount(0);
      return;
    }
    void refreshPendingTradeCount();
  }, [account?.linkedMinecraft?.ownershipVerifiedViaMicrosoft, refreshPendingTradeCount]);

  const navigateDashboard = useCallback(
    (tab: DashboardTab, query = '') => {
      const nextPath = buildDashboardPath(tab);
      const normalizedQuery = query && !query.startsWith('?') ? `?${query}` : query;
      const fullUrl = `${nextPath}${normalizedQuery}`;

      try {
        if (window.location.pathname + window.location.search !== fullUrl) {
          window.history.pushState(null, '', fullUrl);
        }
      } catch {
        // Ignore history restrictions in sandboxed embeds
      }

      setRoute(parseLocation(nextPath, '', routeSurfaceOptions));
      smoothScrollToY(0, 260);
    },
    [routeSurfaceOptions],
  );

  const navigateStore = useCallback(
    (category: StoreCategorySlug = 'all', itemSlug?: string, query = '') => {
      const nextPath = buildStorePath(category, itemSlug, isStoreSurface);
      const normalizedQuery = query && !query.startsWith('?') ? `?${query}` : query;
      const fullUrl = `${nextPath}${normalizedQuery}`;

      try {
        if (window.location.pathname + window.location.search !== fullUrl) {
          window.history.pushState(null, '', fullUrl);
        }
      } catch {
        // Ignore history restrictions in sandboxed embeds
      }

      setRoute(parseLocation(nextPath, '', {isStoreSurface}));
      smoothScrollToY(0, 260);
    },
    [isStoreSurface],
  );

  const openShardsModal = useCallback(() => {
    setShardsModalOpen(false);
    navigate('shards');
  }, [navigate]);

  const navigateSupport = useCallback(
    (subPath = '', query = '', hash = '') => {
      const nextPath = buildPath('support', 'overview', subPath, routeSurfaceOptions);
      const normalizedQuery = query && !query.startsWith('?') ? `?${query}` : query;
      const fullUrl = `${nextPath}${normalizedQuery}${hash}`;

      try {
        if (window.location.pathname + window.location.search + window.location.hash !== fullUrl) {
          window.history.pushState(null, '', fullUrl);
        }
      } catch {
        // Ignore history restrictions in sandboxed embeds
      }

      setRoute(parseLocation(nextPath, hash, routeSurfaceOptions));
      if (hash) {
        window.setTimeout(() => {
          smoothScrollToHash(hash, 72);
        }, 60);
      } else {
        smoothScrollToY(0, 280);
      }
    },
    [routeSurfaceOptions],
  );

  const loginWithEmail = useCallback(
    async (email: string, password: string): Promise<AuthResult> => {
      const res = await mapleApiRequest<{account: MapleAccount}>('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({email, password}),
      });
      if (!res.ok) {
        return {ok: false, error: res.data.error ?? 'Could not sign in.'};
      }
      setAccount(res.data.account);
      void refreshSession();
      return {ok: true, message: `Signed in as @${res.data.account.handle}.`};
    },
    [refreshSession],
  );

  const registerWithEmail = useCallback(
    async (input: {handle?: string; email: string; password: string}): Promise<AuthResult> => {
      const res = await mapleApiRequest<{
        account: MapleAccount;
        emailSent?: boolean;
        message?: string;
      }>('/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        return {ok: false, error: res.data.error ?? 'Could not create Maple Account.'};
      }
      setAccount(res.data.account);
      return {
        ok: true,
        emailSent: res.data.emailSent,
        message: res.data.message ?? 'Maple Account created.',
      };
    },
    [],
  );

  const verifyEmail = useCallback(async (token: string): Promise<AuthResult> => {
    const res = await mapleApiRequest<{account: MapleAccount; message?: string}>(
      '/api/v1/auth/verify-email',
      {
        method: 'POST',
        body: JSON.stringify({token}),
      },
    );
    if (!res.ok) {
      return {ok: false, error: res.data.error ?? 'Could not verify email address.'};
    }
    setAccount(res.data.account);
    return {ok: true, message: res.data.message ?? 'Email address verified.'};
  }, []);

  const resendVerification = useCallback(async (): Promise<AuthResult> => {
    const res = await mapleApiRequest<{ok: boolean; emailSent?: boolean; message?: string}>(
      '/api/v1/auth/resend-verification',
      {method: 'POST'},
    );
    if (!res.ok) {
      return {ok: false, error: res.data.error ?? 'Could not send verification email.'};
    }
    return {
      ok: true,
      emailSent: res.data.emailSent,
      message: res.data.message ?? 'Verification email sent.',
    };
  }, []);

  const requestPasswordReset = useCallback(async (email: string): Promise<AuthResult> => {
    const res = await mapleApiRequest<{ok: boolean; message?: string}>(
      '/api/v1/auth/forgot-password',
      {
        method: 'POST',
        body: JSON.stringify({email}),
      },
    );
    if (!res.ok) {
      return {ok: false, error: res.data.error ?? 'Could not request password reset.'};
    }
    return {
      ok: true,
      message:
        res.data.message ??
        'If an email-backed account matches that address, reset instructions were sent.',
    };
  }, []);

  const resetPassword = useCallback(
    async (token: string, newPassword: string): Promise<AuthResult> => {
      const res = await mapleApiRequest<{ok: boolean; message?: string}>(
        '/api/v1/auth/reset-password',
        {
          method: 'POST',
          body: JSON.stringify({token, newPassword}),
        },
      );
      if (!res.ok) {
        return {ok: false, error: res.data.error ?? 'Could not reset password.'};
      }
      return {
        ok: true,
        message: res.data.message ?? 'Password reset complete. Sign in below.',
      };
    },
    [],
  );

  const setOrChangePassword = useCallback(
    async (input: {
      currentPassword?: string;
      newPassword: string;
      email?: string;
    }): Promise<AuthResult> => {
      const res = await mapleApiRequest<{account: MapleAccount; message?: string}>(
        '/api/v1/account/password',
        {
          method: 'POST',
          body: JSON.stringify(input),
        },
      );
      if (!res.ok) {
        return {ok: false, error: res.data.error ?? 'Could not update password.'};
      }
      setAccount(res.data.account);
      return {ok: true, message: res.data.message ?? 'Password updated.'};
    },
    [],
  );

  const signOut = useCallback(async () => {
    await mapleApiRequest<{ok: boolean}>('/api/v1/auth/logout', {method: 'POST'}).catch(() => null);
    setAccount(null);
    setSupportAccess(DEFAULT_SUPPORT_ACCESS);
    setTransactions([]);
  }, []);

  const signOutOtherSessions = useCallback(async (): Promise<AuthResult> => {
    const res = await mapleApiRequest<{ok: boolean; message?: string}>('/api/v1/auth/logout-all', {
      method: 'POST',
    });
    if (!res.ok) {
      return {ok: false, error: res.data.error ?? 'Could not revoke other sessions.'};
    }
    return {ok: true, message: res.data.message ?? 'Other active sessions signed out.'};
  }, []);

  const updateAccountHandle = useCallback(async (nextHandle: string): Promise<AuthResult> => {
    const res = await mapleApiRequest<{account: MapleAccount}>('/api/v1/account/handle', {
      method: 'PATCH',
      body: JSON.stringify({handle: nextHandle}),
    });
    if (!res.ok) {
      return {ok: false, error: res.data.error ?? 'Could not update Maple handle.'};
    }
    setAccount(res.data.account);
    return {ok: true};
  }, []);

  const changeAccountEmail = useCallback(
    async (input: {newEmail: string; currentPassword?: string}): Promise<AuthResult> => {
      const res = await mapleApiRequest<{
        account: MapleAccount;
        emailSent?: boolean;
        message?: string;
      }>('/api/v1/account/email', {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        return {ok: false, error: res.data.error ?? 'Could not update account email.'};
      }
      setAccount(res.data.account);
      return {
        ok: true,
        emailSent: res.data.emailSent,
        message: res.data.message ?? 'Email address updated.',
      };
    },
    [],
  );

  const deleteOwnAccount = useCallback(
    async (input: {
      confirmText: string;
      currentPassword?: string;
      reauthToken?: string;
    }): Promise<AuthResult> => {
      const res = await mapleApiRequest<{ok: boolean; message?: string}>('/api/v1/account', {
        method: 'DELETE',
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        return {ok: false, error: res.data.error ?? 'Could not delete account.'};
      }
      setAccount(null);
      setSupportAccess(DEFAULT_SUPPORT_ACCESS);
      setTransactions([]);
      return {
        ok: true,
        message: res.data.message ?? 'Your Maple Account has been permanently deleted.',
      };
    },
    [],
  );

  const startDeleteReauthFlow = useCallback(
    async (): Promise<
      {ok: true; reauthToken: string; expiresAtIso: string} | {ok: false; error: string}
    > => {
      let startRes: {
        status: number;
        ok: boolean;
        data: {configured?: boolean; authorizationUrl?: string; error?: string};
      };
      try {
        startRes = await mapleApiRequest<{configured?: boolean; authorizationUrl?: string}>(
          '/api/v1/account/delete/reauth/start',
          {method: 'POST', body: JSON.stringify({})},
        );
      } catch {
        return {
          ok: false,
          error: 'Could not reach the Maple authentication server. Please try again.',
        };
      }

      if (!startRes.ok || !startRes.data.authorizationUrl) {
        return {
          ok: false,
          error:
            startRes.data.error ??
            `Could not start Microsoft verification (HTTP ${startRes.status}).`,
        };
      }

      const popup = window.open(
        startRes.data.authorizationUrl,
        'maple_microsoft_delete_reauth',
        'width=540,height=720,resizable=yes,scrollbars=yes',
      );
      if (!popup) {
        return {
          ok: false,
          error: 'Browser blocked the Microsoft verification popup. Allow popups and try again.',
        };
      }

      return new Promise((resolve) => {
        let settled = false;
        let pollTimer: number | null = null;
        let closeFallbackTimer: number | null = null;

        const cleanup = () => {
          window.removeEventListener('message', onMessage);
          if (pollTimer !== null) {
            window.clearInterval(pollTimer);
            pollTimer = null;
          }
          if (closeFallbackTimer !== null) {
            window.clearTimeout(closeFallbackTimer);
            closeFallbackTimer = null;
          }
        };

        const finish = (
          res: {ok: true; reauthToken: string; expiresAtIso: string} | {ok: false; error: string},
        ) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(res);
        };

        const onMessage = (event: MessageEvent) => {
          if (!isAllowedOAuthOrigin(event.origin)) return;
          const payload = event.data as {
            type?: string;
            ok?: boolean;
            provider?: string;
            mode?: string;
            reauthToken?: string;
            expiresAtIso?: string;
            error?: string | null;
          } | null;
          if (
            !payload ||
            payload.type !== 'MAPLE_OAUTH_RESULT' ||
            payload.provider !== 'microsoft' ||
            payload.mode !== 'delete_reauth'
          ) {
            return;
          }
          if (payload.ok && payload.reauthToken && payload.expiresAtIso) {
            finish({
              ok: true,
              reauthToken: payload.reauthToken,
              expiresAtIso: payload.expiresAtIso,
            });
          } else {
            finish({
              ok: false,
              error: payload.error ?? 'Microsoft verification did not succeed. Please try again.',
            });
          }
        };

        window.addEventListener('message', onMessage);

        pollTimer = window.setInterval(() => {
          if (popup.closed && !settled) {
            if (pollTimer !== null) {
              window.clearInterval(pollTimer);
              pollTimer = null;
            }
            closeFallbackTimer = window.setTimeout(() => {
              if (!settled) {
                finish({
                  ok: false,
                  error: 'Microsoft verification was cancelled before completing.',
                });
              }
            }, 600);
          }
        }, 400);
      });
    },
    [],
  );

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
        startRes = await mapleApiRequest<{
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
        let messageReceived = false;
        let pollTimer: number | null = null;
        let closeFallbackTimer: number | null = null;

        const cleanup = () => {
          window.removeEventListener('message', onMessage);
          if (pollTimer !== null) {
            window.clearInterval(pollTimer);
            pollTimer = null;
          }
          if (closeFallbackTimer !== null) {
            window.clearTimeout(closeFallbackTimer);
            closeFallbackTimer = null;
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

          messageReceived = true;
          if (pollTimer !== null) {
            window.clearInterval(pollTimer);
            pollTimer = null;
          }
          if (closeFallbackTimer !== null) {
            window.clearTimeout(closeFallbackTimer);
            closeFallbackTimer = null;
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
          if (popup.closed && !messageReceived && !settled) {
            if (pollTimer !== null) {
              window.clearInterval(pollTimer);
              pollTimer = null;
            }
            closeFallbackTimer = window.setTimeout(() => {
              if (messageReceived || settled) return;
              void refreshSession().then((refreshed) => {
                if (messageReceived || settled) return;
                if (mode === 'login' && refreshed) {
                  finish({
                    ok: true,
                    message: refreshed.linkedMinecraft
                      ? `Signed in to Maple Account with Minecraft (${refreshed.linkedMinecraft.currentUsername}) linked.`
                      : 'Signed in with Microsoft.',
                  });
                  return;
                }
                if (
                  mode === 'link' &&
                  refreshed &&
                  ((provider === 'microsoft' && refreshed.linkedMinecraft) ||
                    (provider === 'discord' && refreshed.linkedDiscord))
                ) {
                  finish({
                    ok: true,
                    message:
                      provider === 'discord'
                        ? 'Discord account connected.'
                        : 'Microsoft account and Minecraft Java profile verified.',
                  });
                  return;
                }
                finish({ok: false, error: 'Authorization window was closed before completing.'});
              });
            }, 250);
          }
        }, 400);
      });
    },
    [refreshSession],
  );

  const unlinkDiscord = useCallback(async (): Promise<AuthResult> => {
    const res = await mapleApiRequest<{account: MapleAccount}>('/api/v1/account/links/discord', {
      method: 'DELETE',
    });
    if (!res.ok) {
      return {ok: false, error: res.data.error ?? 'Could not unlink Discord account.'};
    }
    setAccount(res.data.account);
    return {ok: true, message: 'Discord account disconnected.'};
  }, []);

  const unlinkMinecraft = useCallback(async (): Promise<AuthResult> => {
    const res = await mapleApiRequest<{account: MapleAccount}>('/api/v1/account/links/minecraft', {
      method: 'DELETE',
    });
    if (!res.ok) {
      return {ok: false, error: res.data.error ?? 'Could not unlink Minecraft account.'};
    }
    setAccount(res.data.account);
    return {ok: true, message: 'Microsoft / Minecraft identity disconnected.'};
  }, []);

  const completeMapleAccount = useCallback(
    async (input: {handle?: string; email?: string; password?: string}): Promise<AuthResult> => {
      const res = await mapleApiRequest<{
        account?: MapleAccount;
        message?: string;
        emailSent?: boolean;
      }>('/api/v1/account/complete', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      if (!res.ok || !res.data.account) {
        return {ok: false, error: res.data.error ?? 'Could not complete Maple Account setup.'};
      }
      setAccount(res.data.account);
      return {
        ok: true,
        message: res.data.message ?? 'Maple Account completed.',
        emailSent: res.data.emailSent,
      };
    },
    [],
  );

  const claimLegacyEntitlements = useCallback(async (): Promise<AuthResult> => {
    const res = await mapleApiRequest<{
      account?: MapleAccount;
      claimedCount?: number;
      message?: string;
    }>('/api/v1/account/claims/legacy', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    if (!res.ok || !res.data.account) {
      return {ok: false, error: res.data.error ?? 'Could not claim legacy purchases.'};
    }
    setAccount(res.data.account);
    return {
      ok: true,
      message: res.data.message ?? 'Legacy purchases claimed to your verified Minecraft UUID.',
    };
  }, []);

  const equipCosmetic = useCallback(
    async (cosmeticId: string, equipped: boolean): Promise<AuthResult> => {
      const res = await mapleApiRequest<{account?: MapleAccount}>(
        '/api/v1/account/cosmetics/equip',
        {
          method: 'PATCH',
          body: JSON.stringify({cosmeticId, equipped}),
        },
      );
      if (!res.ok || !res.data.account) {
        return {ok: false, error: res.data.error ?? 'Could not update cosmetic equip state.'};
      }
      setAccount(res.data.account);
      return {ok: true};
    },
    [],
  );

  const equipBadge = useCallback(async (badgeId: string): Promise<AuthResult> => {
    const res = await mapleApiRequest<{account?: MapleAccount}>(
      '/api/v1/account/badges/equip',
      {
        method: 'POST',
        body: JSON.stringify({badgeId}),
      },
    );
    if (!res.ok || !res.data.account) {
      return {ok: false, error: res.data.error ?? 'Could not equip badge.'};
    }
    setAccount(res.data.account);
    return {ok: true};
  }, []);

  const unequipBadge = useCallback(async (): Promise<AuthResult> => {
    const res = await mapleApiRequest<{account?: MapleAccount}>(
      '/api/v1/account/badges/unequip',
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    );
    if (!res.ok || !res.data.account) {
      return {ok: false, error: res.data.error ?? 'Could not unequip badge.'};
    }
    setAccount(res.data.account);
    return {ok: true};
  }, []);

  const createDiscordLinkCode = useCallback(async () => {
    const res = await mapleApiRequest<DiscordLinkCodeResult>('/api/v1/discord/link-code', {
      method: 'POST',
    });
    if (!res.ok || !res.data.code) {
      return {
        ok: false as const,
        error: res.data.error ?? 'Unable to create Discord verification code.',
      };
    }
    return {ok: true as const, result: res.data};
  }, []);

  const inspectDiscordBotLinkSession = useCallback(async (token: string) => {
    const res = await mapleApiRequest<{ok: boolean; session?: DiscordBotLinkSessionInfo}>(
      `/api/v1/discord/link-session?token=${encodeURIComponent(token)}`,
    );
    if (!res.ok || !res.data.session) {
      return {
        ok: false as const,
        error: res.data.error ?? 'Discord linking session is invalid or expired.',
      };
    }
    return {ok: true as const, session: res.data.session};
  }, []);

  const completeDiscordBotLinkSession = useCallback(async (token: string): Promise<AuthResult> => {
    const res = await mapleApiRequest<{account: MapleAccount; message?: string}>(
      '/api/v1/discord/link-session/complete',
      {
        method: 'POST',
        body: JSON.stringify({token}),
      },
    );
    if (!res.ok) {
      return {ok: false, error: res.data.error ?? 'Could not complete Discord linking session.'};
    }
    setAccount(res.data.account);
    return {ok: true, message: res.data.message ?? 'Discord account linked successfully.'};
  }, []);

  const submitSupportTicket = useCallback(
    async (input: {
      senderName: string;
      senderEmail: string;
      category: string;
      subject: string;
      message: string;
    }): Promise<SupportSubmitResult> => {
      const res = await mapleApiRequest<{
        ticket?: SupportTicketRecord;
        emailDelivered?: boolean;
        message?: string;
      }>('/api/v1/support/tickets', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        return {ok: false, error: res.data.error ?? 'Unable to submit support request.'};
      }
      return {
        ok: true,
        ticket: res.data.ticket,
        emailDelivered: res.data.emailDelivered,
        message: res.data.message ?? 'Support request submitted.',
      };
    },
    [],
  );

  const startStoreCheckout = useCallback(async (productId: string) => {
    const res = await mapleApiRequest<{
      checkoutUrl?: string;
      sessionId?: string;
      basketIdent?: string;
      productId?: string;
    }>('/api/v1/store/checkout', {
      method: 'POST',
      body: JSON.stringify({productId}),
    });
    if (!res.ok || !res.data.checkoutUrl) {
      return {
        ok: false,
        error: res.data.error ?? 'Tebex checkout could not be created right now.',
      };
    }
    return {
      ok: true,
      checkoutUrl: res.data.checkoutUrl,
      sessionId: res.data.sessionId,
    };
  }, []);

  const getCheckoutSessionStatus = useCallback(async (sessionId: string) => {
    const res = await mapleApiRequest<{session?: TebexCheckoutSessionStatus}>(
      `/api/v1/store/checkout/${encodeURIComponent(sessionId)}`,
    );
    if (!res.ok || !res.data.session) {
      return {
        ok: false,
        error: res.data.error ?? 'Could not verify checkout session status.',
      };
    }
    return {
      ok: true,
      session: res.data.session,
    };
  }, []);

  const subscribeToMaplePlus = useCallback(
    async (planId: MaplePlusPlanId): Promise<AuthResult> => {
      const checkout = await startStoreCheckout(`maple-plus-${planId}`);
      if (!checkout.ok || !checkout.checkoutUrl) {
        return {ok: false, error: checkout.error ?? 'Could not start Tebex checkout.'};
      }
      window.location.assign(checkout.checkoutUrl);
      return {ok: true, message: 'Redirecting to Tebex checkout…'};
    },
    [startStoreCheckout],
  );

  const gifts = useMemo<GiftRecord[]>(() => [], []);

  const value = useMemo<PlatformContextValue>(
    () => ({
      route,
      surface,
      isStoreSurface,
      isPanelSurface,
      isSupportSurface,
      navigate,
      navigateDashboard,
      navigateStore,
      navigateSupport,
      pendingTradeCount,
      refreshPendingTradeCount,
      shardsModalOpen,
      openShardsModal,
      closeShardsModal,
      maplePlusModalOpen,
      openMaplePlusModal,
      closeMaplePlusModal,
      customStatusModalOpen,
      openCustomStatusModal,
      closeCustomStatusModal,
      startStoreCheckout,
      getCheckoutSessionStatus,
      subscribeToMaplePlus,
      account,
      supportAccess,
      isLoadingAuth,
      capabilities,
      hasLegacyLocalAccounts,
      dismissLegacyNotice,
      transactions,
      gifts,
      refreshSession,
      loginWithEmail,
      registerWithEmail,
      verifyEmail,
      resendVerification,
      requestPasswordReset,
      resetPassword,
      setOrChangePassword,
      signOut,
      signOutOtherSessions,
      updateAccountHandle,
      changeAccountEmail,
      deleteOwnAccount,
      startDeleteReauthFlow,
      completeMapleAccount,
      claimLegacyEntitlements,
      equipCosmetic,
      equipBadge,
      unequipBadge,
      startOAuthFlow,
      unlinkDiscord,
      unlinkMinecraft,
      createDiscordLinkCode,
      inspectDiscordBotLinkSession,
      completeDiscordBotLinkSession,
      submitSupportTicket,
      backendNotice,
      triggerBackendNotice: setBackendNotice,
      closeBackendNotice: () => setBackendNotice(null),
    }),
    [
      route,
      surface,
      isStoreSurface,
      isPanelSurface,
      isSupportSurface,
      navigate,
      navigateDashboard,
      navigateStore,
      navigateSupport,
      pendingTradeCount,
      refreshPendingTradeCount,
      shardsModalOpen,
      openShardsModal,
      closeShardsModal,
      maplePlusModalOpen,
      openMaplePlusModal,
      closeMaplePlusModal,
      customStatusModalOpen,
      openCustomStatusModal,
      closeCustomStatusModal,
      startStoreCheckout,
      getCheckoutSessionStatus,
      subscribeToMaplePlus,
      account,
      supportAccess,
      isLoadingAuth,
      capabilities,
      hasLegacyLocalAccounts,
      dismissLegacyNotice,
      transactions,
      gifts,
      refreshSession,
      loginWithEmail,
      registerWithEmail,
      verifyEmail,
      resendVerification,
      requestPasswordReset,
      resetPassword,
      setOrChangePassword,
      signOut,
      signOutOtherSessions,
      updateAccountHandle,
      changeAccountEmail,
      deleteOwnAccount,
      startDeleteReauthFlow,
      completeMapleAccount,
      claimLegacyEntitlements,
      equipCosmetic,
      equipBadge,
      unequipBadge,
      startOAuthFlow,
      unlinkDiscord,
      unlinkMinecraft,
      createDiscordLinkCode,
      inspectDiscordBotLinkSession,
      completeDiscordBotLinkSession,
      submitSupportTicket,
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
