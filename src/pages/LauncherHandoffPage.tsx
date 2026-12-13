import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Gamepad2,
  KeyRound,
  Laptop,
  LogOut,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import {AccountAvatar} from '../components/AccountAvatar';
import {MapleLogo} from '../components/CirrusLogo';
import {MicrosoftIcon} from '../components/Icons';
import {
  EquippedBadgeEmblem,
  MapleAccountIcon,
  MaplePlusGoldTag,
} from '../components/MaplePlusBadge';
import {mapleApiRequest, usePlatform} from '../context/PlatformContext';

interface ParsedPkceRequest {
  redirectUri: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  state: string | null;
  deviceLabel: string;
}

type PkceValidationResult =
  | {ok: true; request: ParsedPkceRequest; destinationLabel: string}
  | {ok: false; reason: string; safeRedirectUri: string | null; state: string | null};

function isSafeClientRedirectUri(rawUri: string): boolean {
  try {
    const trimmed = rawUri.trim();
    if (!trimmed || /[\r\n\0]/.test(trimmed)) return false;
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) {
      return false;
    }
    if (
      parsed.protocol === 'maple:' ||
      parsed.protocol === 'mapleclient:' ||
      parsed.protocol === 'maplelauncher:'
    ) {
      return true;
    }
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function formatDestinationLabel(redirectUri: string): string {
  try {
    const parsed = new URL(redirectUri);
    if (parsed.protocol === 'http:') {
      return `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
    }
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`.replace(/\/$/, '') || redirectUri;
  } catch {
    return redirectUri;
  }
}

function buildRedirectWithParams(
  redirectUri: string,
  params: Record<string, string | null | undefined>,
): string {
  const parsed = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') {
      parsed.searchParams.set(key, value);
    }
  }
  return parsed.toString();
}

function parsePkceQuery(search: string): PkceValidationResult {
  const params = new URLSearchParams(search);
  const rawRedirectUri = (params.get('redirect_uri') ?? params.get('redirectUri') ?? '').trim();
  const rawChallenge = (params.get('code_challenge') ?? params.get('codeChallenge') ?? '').trim();
  const rawMethodParam = params.get('code_challenge_method') ?? params.get('codeChallengeMethod');
  const rawMethod = rawMethodParam === null ? 'S256' : rawMethodParam.trim();
  const rawState = params.get('state');
  const state = rawState && rawState.length > 0 ? rawState.slice(0, 512) : null;
  const rawDeviceLabel = (params.get('device_label') ?? params.get('deviceLabel') ?? '').trim();
  const deviceLabel = rawDeviceLabel.slice(0, 80) || 'Maple Launcher';

  const safeRedirectUri = isSafeClientRedirectUri(rawRedirectUri) ? rawRedirectUri : null;

  if (!rawRedirectUri) {
    return {
      ok: false,
      reason: 'Missing redirect_uri parameter from Maple Launcher.',
      safeRedirectUri: null,
      state,
    };
  }
  if (!safeRedirectUri) {
    return {
      ok: false,
      reason:
        'Invalid redirect_uri. Only loopback http://127.0.0.1 / http://localhost or maple:// / mapleclient:// / maplelauncher:// callbacks are permitted.',
      safeRedirectUri: null,
      state,
    };
  }
  if (rawMethod !== 'S256') {
    return {
      ok: false,
      reason: 'Unsupported code_challenge_method. Only S256 PKCE challenges are accepted.',
      safeRedirectUri,
      state,
    };
  }
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(rawChallenge)) {
    return {
      ok: false,
      reason:
        'Missing or malformed PKCE code_challenge. Restart sign-in from Maple Launcher so a fresh S256 challenge is generated.',
      safeRedirectUri,
      state,
    };
  }

  return {
    ok: true,
    request: {
      redirectUri: rawRedirectUri,
      codeChallenge: rawChallenge,
      codeChallengeMethod: 'S256',
      state,
      deviceLabel,
    },
    destinationLabel: formatDestinationLabel(rawRedirectUri),
  };
}

export function LauncherHandoffPage() {
  const {account, isLoadingAuth, navigate, startOAuthFlow, signOut, refreshSession} = usePlatform();
  const [searchSnapshot, setSearchSnapshot] = useState<string>(() => window.location.search);
  const [busyAction, setBusyAction] = useState<'authorize' | 'microsoft' | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [authorizedCallbackUrl, setAuthorizedCallbackUrl] = useState<string | null>(null);
  const [authorizedMeta, setAuthorizedMeta] = useState<{
    username: string;
    minecraftUuid: string;
    expiresAtIso: string;
  } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    const syncSearch = () => {
      setSearchSnapshot(window.location.search);
    };
    window.addEventListener('popstate', syncSearch);
    return () => window.removeEventListener('popstate', syncSearch);
  }, []);

  const parsed = useMemo(() => parsePkceQuery(searchSnapshot), [searchSnapshot]);

  const currentReturnTo = useMemo(() => {
    return `/auth/launcher-handoff${searchSnapshot}`;
  }, [searchSnapshot]);

  const handleGoToAccount = (tab: 'overview' | 'minecraft' = 'overview') => {
    navigate('account', tab, '', `?returnTo=${encodeURIComponent(currentReturnTo)}`);
  };

  const handleMicrosoftAction = async (mode: 'login' | 'link') => {
    setErrorMessage(null);
    setBusyAction('microsoft');
    try {
      const res = await startOAuthFlow('microsoft', mode);
      if (!res.ok) {
        setErrorMessage(
          res.error ??
            (mode === 'login'
              ? 'Could not complete Microsoft sign-in.'
              : 'Could not verify Minecraft ownership via Microsoft.'),
        );
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleCancel = (reasonCode = 'access_denied') => {
    const targetBase = parsed.ok ? parsed.request.redirectUri : parsed.safeRedirectUri;
    if (!targetBase) {
      navigate('home');
      return;
    }
    const cancelUrl = buildRedirectWithParams(targetBase, {
      error: reasonCode,
      state: parsed.ok ? parsed.request.state : parsed.state,
    });
    window.location.assign(cancelUrl);
  };

  const handleAuthorize = async () => {
    if (!parsed.ok || busyAction !== null) return;
    setErrorMessage(null);
    setBusyAction('authorize');
    try {
      const res = await mapleApiRequest<{
        code?: string;
        expiresAtIso?: string;
        redirectUri?: string;
        minecraftUuid?: string;
        username?: string;
        status?: number;
      }>('/api/v1/client/auth/pkce/authorize', {
        method: 'POST',
        body: JSON.stringify({
          codeChallenge: parsed.request.codeChallenge,
          codeChallengeMethod: parsed.request.codeChallengeMethod,
          redirectUri: parsed.request.redirectUri,
          deviceLabel: parsed.request.deviceLabel,
        }),
      });

      if (!res.ok || !res.data.code || !res.data.redirectUri) {
        if (res.status === 401) {
          await refreshSession();
        }
        setErrorMessage(res.data.error ?? 'Could not authorize Maple Launcher.');
        return;
      }

      const callbackUrl = buildRedirectWithParams(res.data.redirectUri, {
        code: res.data.code,
        state: parsed.request.state,
      });
      setAuthorizedCallbackUrl(callbackUrl);
      setAuthorizedMeta({
        username: res.data.username ?? account?.linkedMinecraft?.currentUsername ?? account?.handle ?? '',
        minecraftUuid: res.data.minecraftUuid ?? account?.linkedMinecraft?.minecraftUuid ?? '',
        expiresAtIso: res.data.expiresAtIso ?? '',
      });
      window.setTimeout(() => {
        window.location.assign(callbackUrl);
      }, 150);
    } catch {
      setErrorMessage('Network error while contacting Maple authorization service.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyCallbackUrl = async () => {
    if (!authorizedCallbackUrl) return;
    try {
      await navigator.clipboard.writeText(authorizedCallbackUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  };

  const hasVerifiedMinecraft = Boolean(
    account?.linkedMinecraft?.ownershipVerifiedViaMicrosoft && account.linkedMinecraft.minecraftUuid,
  );
  const isAccountActive = account?.accountStatus === 'active';
  const isMaplePlus = Boolean(account?.maplePlus || account?.maplePlusActive);

  return (
    <section className="py-12 sm:py-16">
      <div className="mx-auto max-w-xl px-4 sm:px-6 lg:px-8">
        <div className="text-center">
          <div className="mx-auto mb-3 inline-flex items-center gap-2 rounded-full border border-[#E25303]/20 bg-[#FFF3EC] px-3 py-1 text-xs font-bold tracking-wider text-[#E25303] uppercase dark:border-[#F09A5A]/25 dark:bg-[#202024] dark:text-[#F09A5A]">
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Launcher Authorization</span>
          </div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl dark:text-white">
            Connect Maple Launcher
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
            Verify your Maple Account and Minecraft: Java Edition identity before handing off a
            single-use PKCE authorization code.
          </p>
        </div>

        <div className="mt-8 overflow-hidden rounded-2xl border border-slate-900/10 bg-white/95 p-6 shadow-sm dark:border-white/[0.12] dark:bg-[#19191D]/90">
          {!parsed.ok ? (
            <div className="space-y-4">
              <div
                role="alert"
                className="flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-50 p-4 text-xs leading-relaxed text-red-800 dark:border-red-500/35 dark:bg-red-950/45 dark:text-red-200"
              >
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                <div>
                  <p className="font-bold">Invalid Launcher Authorization Request</p>
                  <p className="mt-1">{parsed.reason}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {parsed.safeRedirectUri && (
                  <button
                    type="button"
                    onClick={() => handleCancel('invalid_request')}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-900/15 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  >
                    <span>Return to Launcher</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate('home')}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-white dark:text-black"
                >
                  <span>Back to Maple Client</span>
                </button>
              </div>
            </div>
          ) : isLoadingAuth ? (
            <div className="py-8 text-center text-sm text-slate-600 dark:text-[#A5A09B]">
              Checking your Maple Account session...
            </div>
          ) : authorizedCallbackUrl ? (
            <div className="space-y-5">
              <div className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-50 p-4 text-xs leading-relaxed text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-100">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <p className="text-sm font-bold">Maple Launcher Authorized</p>
                  <p className="mt-1">
                    Signed in as <strong>{authorizedMeta?.username}</strong>. Returning you to{' '}
                    <span className="font-mono">{parsed.destinationLabel}</span>.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <a
                  href={authorizedCallbackUrl}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#E25303] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
                >
                  <ExternalLink className="h-4 w-4 shrink-0" />
                  <span>Open Maple Launcher</span>
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopyCallbackUrl()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-900/15 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6]"
                >
                  {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedLink ? 'Copied' : 'Copy Callback URL'}</span>
                </button>
              </div>

              <p className="text-center text-[11px] text-slate-500 dark:text-[#A5A09B]">
                This single-use authorization code expires shortly and is bound to your device PKCE
                challenge. You can close this browser tab once the launcher finishes signing in.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Device & PKCE Request Summary */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-900/10 bg-slate-50/90 p-3.5 dark:border-white/10 dark:bg-[#141416]">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E25303]/20 bg-[#FFF3EC] dark:border-white/10 dark:bg-[#202024]">
                    <MapleLogo size="md" />
                  </div>
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs font-bold text-slate-950 dark:text-white">
                      <Laptop className="h-3.5 w-3.5 shrink-0 text-[#E25303] dark:text-[#F09A5A]" />
                      <span className="truncate">{parsed.request.deviceLabel}</span>
                    </p>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                      Callback: {parsed.destinationLabel}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold tracking-wide text-emerald-700 uppercase dark:text-emerald-300">
                  PKCE S256
                </span>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/30 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-500/35 dark:bg-red-950/50 dark:text-red-300"
                >
                  {errorMessage}
                </div>
              )}

              {!account ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-slate-900/10 bg-white p-4 text-xs leading-relaxed text-slate-600 dark:border-white/10 dark:bg-[#141416]/70 dark:text-[#A5A09B]">
                    <p className="font-semibold text-slate-900 dark:text-white">
                      Sign in required
                    </p>
                    <p className="mt-1">
                      Sign in with your Microsoft account or Maple Account to review your linked
                      Minecraft Java profile and authorize this launcher session.
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleMicrosoftAction('login')}
                      className="inline-flex w-full items-center justify-center gap-2.5 rounded-xl border border-slate-900/10 bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 dark:border-white/15 dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
                    >
                      <MicrosoftIcon className="h-4 w-4 shrink-0" />
                      <span>
                        {busyAction === 'microsoft'
                          ? 'Connecting to Microsoft...'
                          : 'Continue with Microsoft'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => handleGoToAccount('overview')}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#E25303] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60"
                    >
                      <span>Sign in with Maple Account</span>
                      <ArrowRight className="h-4 w-4 shrink-0" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCancel('access_denied')}
                      className="inline-flex w-full items-center justify-center rounded-xl border border-slate-900/12 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-white/15 dark:text-[#A5A09B] dark:hover:bg-white/[0.04]"
                    >
                      Cancel &amp; Return to Launcher
                    </button>
                  </div>
                </div>
              ) : !isAccountActive ? (
                <div className="space-y-4">
                  <div
                    role="alert"
                    className="flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-50 p-4 text-xs leading-relaxed text-red-800 dark:border-red-500/35 dark:bg-red-950/45 dark:text-red-200"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                    <div>
                      <p className="font-bold">
                        Maple Account {account.accountStatus === 'banned' ? 'Banned' : 'Suspended'}
                      </p>
                      <p className="mt-1">
                        Account <strong>@{account.handle}</strong> is currently{' '}
                        {account.accountStatus} and cannot authorize new launcher sessions.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void signOut()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-900/15 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:text-[#D2CCC6]"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Switch Account</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCancel('access_denied')}
                      className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white dark:bg-white dark:text-black"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : !hasVerifiedMinecraft ? (
                <div className="space-y-4">
                  {/* Signed in account card */}
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-900/10 bg-white p-3.5 dark:border-white/10 dark:bg-[#141416]">
                    <div className="flex items-center gap-3">
                      <AccountAvatar account={account} sizeClassName="h-10 w-10" />
                      <div>
                        <p className="text-sm font-bold text-slate-950 dark:text-white">
                          @{account.handle}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                          {account.email ?? 'Signed-in Maple Account'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void signOut()}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-900/10 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-white/12 dark:text-[#A5A09B]"
                    >
                      <LogOut className="h-3 w-3" />
                      <span>Switch</span>
                    </button>
                  </div>

                  <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900 dark:border-amber-400/25 dark:bg-amber-950/35 dark:text-amber-100">
                    <Gamepad2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
                    <div>
                      <p className="font-bold">Minecraft: Java Edition Verification Required</p>
                      <p className="mt-1">
                        Link and verify your Minecraft: Java Edition account via Microsoft before
                        authorizing Maple Launcher.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleMicrosoftAction('link')}
                      className="inline-flex w-full items-center justify-center gap-2.5 rounded-xl border border-slate-900/10 bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 dark:border-white/15 dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
                    >
                      <MicrosoftIcon className="h-4 w-4 shrink-0" />
                      <span>
                        {busyAction === 'microsoft'
                          ? 'Verifying with Microsoft...'
                          : 'Verify Minecraft with Microsoft'}
                      </span>
                    </button>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleGoToAccount('minecraft')}
                        className="flex-1 rounded-xl border border-slate-900/12 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:text-[#D2CCC6]"
                      >
                        Minecraft Settings
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCancel('access_denied')}
                        className="rounded-xl border border-slate-900/12 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-white/15 dark:text-[#A5A09B]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-5">
                  {/* Verified Maple Account & Minecraft Java Identity */}
                  <div className="rounded-xl border border-slate-900/10 bg-white p-4 dark:border-white/10 dark:bg-[#141416]">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <AccountAvatar account={account} sizeClassName="h-11 w-11" showOnlineDot />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <MapleAccountIcon
                              isMaplePlus={isMaplePlus}
                              primaryRoleId={account.primaryRole?.id}
                              iconColorHex={account.mapleIcon?.colorHex}
                              iconAssetPath={account.mapleIcon?.iconAssetPath}
                              source={account.mapleIcon?.source}
                              roleTitle={account.primaryRole?.name}
                              sizeClassName="h-4 w-4"
                            />
                            <p className="truncate text-sm font-bold text-slate-950 dark:text-white">
                              @{account.handle}
                            </p>
                            {isMaplePlus && <MaplePlusGoldTag />}
                            {account.equippedBadge && (
                              <EquippedBadgeEmblem
                                badge={account.equippedBadge}
                                sizeClassName="h-4 w-4"
                              />
                            )}
                          </div>
                          <p className="truncate text-xs text-slate-500 dark:text-[#A5A09B]">
                            {account.email ?? 'Microsoft-backed Maple Account'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void signOut()}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-900/10 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-white/12 dark:text-[#A5A09B] dark:hover:bg-white/[0.04]"
                      >
                        <LogOut className="h-3 w-3" />
                        <span>Switch Account</span>
                      </button>
                    </div>

                    {account.linkedMinecraft && (
                      <div className="mt-3.5 flex items-center justify-between gap-3 border-t border-slate-900/8 pt-3.5 dark:border-white/10">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <img
                            src={account.linkedMinecraft.skinPreviewUrl}
                            alt={account.linkedMinecraft.currentUsername}
                            className="h-8 w-8 rounded-md border border-slate-900/10 object-cover dark:border-white/15"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <MapleAccountIcon
                                isMaplePlus={isMaplePlus}
                                primaryRoleId={account.primaryRole?.id}
                                iconColorHex={account.mapleIcon?.colorHex}
                                iconAssetPath={account.mapleIcon?.iconAssetPath}
                                source={account.mapleIcon?.source}
                                roleTitle={account.primaryRole?.name}
                                sizeClassName="h-4 w-4"
                              />
                              <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                                {account.linkedMinecraft.currentUsername}
                              </p>
                              {isMaplePlus && <MaplePlusGoldTag />}
                              {account.equippedBadge && (
                                <EquippedBadgeEmblem
                                  badge={account.equippedBadge}
                                  sizeClassName="h-3.5 w-3.5"
                                />
                              )}
                            </div>
                            <p className="truncate font-mono text-[10px] text-slate-500 dark:text-[#A5A09B]">
                              {account.linkedMinecraft.minecraftUuid}
                            </p>
                          </div>
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          <span>Verified MC</span>
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Scope disclosure */}
                  <div className="rounded-xl border border-slate-900/10 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-[#141416]/70">
                    <p className="text-xs font-bold text-slate-900 dark:text-white">
                      Requested Launcher Permissions
                    </p>
                    <ul className="mt-2.5 space-y-2 text-xs text-slate-600 dark:text-[#D2CCC6]">
                      <li className="flex items-start gap-2">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E25303] dark:text-[#F09A5A]" />
                        <span>
                          Read your verified Minecraft identity, Maple+ status, cosmetics, badges,
                          and Maple Leaf&apos;s balance (<code className="text-[11px]">launcher:read</code>)
                        </span>
                      </li>
                      <li className="flex items-start gap-2">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E25303] dark:text-[#F09A5A]" />
                        <span>
                          Equip owned cosmetics and sync launcher settings (<code className="text-[11px]">launcher:write</code>)
                        </span>
                      </li>
                      <li className="flex items-start gap-2">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E25303] dark:text-[#F09A5A]" />
                        <span>
                          Mint scoped read-only tokens for the Maple Fabric Mod (<code className="text-[11px]">mod:read</code>)
                        </span>
                      </li>
                    </ul>
                  </div>

                  {/* Consent actions */}
                  <div className="flex flex-col-reverse gap-2.5 sm:flex-row">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => handleCancel('access_denied')}
                      className="inline-flex items-center justify-center rounded-xl border border-slate-900/15 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:bg-white/[0.04]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleAuthorize()}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#E25303] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60 dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
                    >
                      <ShieldCheck className="h-4 w-4 shrink-0" />
                      <span>
                        {busyAction === 'authorize'
                          ? 'Authorizing Launcher...'
                          : 'Authorize Maple Launcher'}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
