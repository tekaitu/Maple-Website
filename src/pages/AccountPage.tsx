import {FormEvent, useState} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  Gamepad2,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Search,
  Shield,
  ShieldCheck,
  Unlink,
  User,
} from 'lucide-react';
import {DiscordIcon, MicrosoftIcon} from '../components/Icons';
import {MapleShardIcon} from '../components/MapleShardIcon';
import {AuthResult, usePlatform} from '../context/PlatformContext';
import {AccountSubPage} from '../lib/router';

const ACCOUNT_TABS: {id: AccountSubPage; label: string; icon: typeof LayoutDashboard}[] = [
  {id: 'overview', label: 'Overview', icon: LayoutDashboard},
  {id: 'wallet', label: 'Maple Shards', icon: Coins},
  {id: 'minecraft', label: 'Minecraft Connection', icon: Gamepad2},
  {id: 'discord', label: 'Discord Connection', icon: ShieldCheck},
  {id: 'security', label: 'Security & Settings', icon: Shield},
];

interface MojangLookupResult {
  uuid: string;
  username: string;
  skinUrl: string;
}

export function AccountPage() {
  const {
    route,
    navigate,
    account,
    isLoadingAuth,
    capabilities,
    hasLegacyLocalAccounts,
    dismissLegacyNotice,
    transactions,
    signOut,
    signOutOtherSessions,
    updateAccountHandle,
    startOAuthFlow,
    unlinkDiscord,
  } = usePlatform();

  const [authError, setAuthError] = useState<string | null>(null);
  const [oauthSetupAlert, setOauthSetupAlert] = useState<AuthResult['unconfiguredOAuth'] | null>(
    null,
  );

  const [editHandle, setEditHandle] = useState('');
  const [handleFeedback, setHandleFeedback] = useState<{ok: boolean; text: string} | null>(null);
  const [securityFeedback, setSecurityFeedback] = useState<{ok: boolean; text: string} | null>(
    null,
  );

  const [statusBanner, setStatusBanner] = useState<{ok: boolean; text: string} | null>(null);
  const [linkFeedback, setLinkFeedback] = useState<{ok: boolean; text: string} | null>(null);
  const [isBusyOAuth, setIsBusyOAuth] = useState<'discord' | 'microsoft' | null>(null);

  const [mcLookupInput, setMcLookupInput] = useState('');
  const [mcLookupResult, setMcLookupResult] = useState<MojangLookupResult | null>(null);
  const [mcLookupError, setMcLookupError] = useState<string | null>(null);
  const [mcLookupLoading, setMcLookupLoading] = useState(false);

  const handleOAuthTrigger = async (
    provider: 'discord' | 'microsoft',
    mode: 'login' | 'link',
  ) => {
    setAuthError(null);
    setLinkFeedback(null);
    setStatusBanner(null);
    setOauthSetupAlert(null);
    setIsBusyOAuth(provider);

    try {
      const res = await startOAuthFlow(provider, mode);
      if (!res.ok) {
        if (res.unconfiguredOAuth) {
          setOauthSetupAlert(res.unconfiguredOAuth);
        }
        if (mode === 'login') {
          setAuthError(res.error ?? 'Microsoft sign-in failed.');
        } else {
          setLinkFeedback({ok: false, text: res.error ?? 'Connection failed.'});
        }
      } else {
        if (mode === 'link') {
          setLinkFeedback({ok: true, text: res.message ?? 'Identity connected.'});
        } else if (res.message) {
          setStatusBanner({ok: true, text: res.message});
        }
      }
    } finally {
      setIsBusyOAuth(null);
    }
  };

  const handleUpdateHandle = async (event: FormEvent) => {
    event.preventDefault();
    setHandleFeedback(null);
    const res = await updateAccountHandle(editHandle);
    if (!res.ok) {
      setHandleFeedback({ok: false, text: res.error ?? 'Could not update handle.'});
    } else {
      setHandleFeedback({ok: true, text: 'Maple handle updated.'});
      setEditHandle('');
    }
  };

  const handleMinecraftLookup = async (event: FormEvent) => {
    event.preventDefault();
    const username = mcLookupInput.trim();
    if (!username) return;

    setMcLookupLoading(true);
    setMcLookupError(null);
    setMcLookupResult(null);

    try {
      const res = await fetch(
        `/api/minecraft-skin?username=${encodeURIComponent(username)}`,
      );
      if (!res.ok) {
        setMcLookupError('Minecraft Java profile not found.');
        return;
      }
      const data = await res.json();
      if (!data.uuid || !data.username) {
        setMcLookupError('Could not resolve Mojang UUID for that username.');
        return;
      }
      setMcLookupResult({
        uuid: data.uuid,
        username: data.username,
        skinUrl: `https://mc-heads.net/avatar/${data.uuid}/96`,
      });
    } catch {
      setMcLookupError('Failed to reach Mojang lookup service.');
    } finally {
      setMcLookupLoading(false);
    }
  };

  if (isLoadingAuth) {
    return (
      <section className="py-16">
        <div className="mx-auto max-w-xl px-4 text-center text-sm text-slate-600 dark:text-[#E8C5B3]">
          Checking your Maple Account session...
        </div>
      </section>
    );
  }

  if (!account) {
    return (
      <section className="py-12 sm:py-16">
        <div className="mx-auto max-w-xl px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <p className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wider text-[#E25303] uppercase dark:text-[#FFB58A]">
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Maple Account</span>
            </p>
            <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl dark:text-white">
              Sign in with Microsoft
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-[#E8C5B3]">
              Sign in with your Microsoft account to access Maple, display your Minecraft head as
              your profile, and link your Discord account.
            </p>
          </div>

          {hasLegacyLocalAccounts && (
            <div className="mt-6 rounded-2xl border border-amber-500/30 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900 dark:border-amber-400/25 dark:bg-amber-950/40 dark:text-amber-100">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" />
                  <div>
                    <p className="font-bold">Microsoft sign-in required</p>
                    <p className="mt-1">
                      Previous browser-only accounts are not carried over. Sign in with Microsoft
                      below to load your verified Maple profile and link your Discord account.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={dismissLegacyNotice}
                  className="shrink-0 rounded-lg border border-amber-600/25 px-2.5 py-1 font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/40"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {statusBanner && (
            <div
              className={`mt-6 rounded-2xl border p-4 text-xs font-medium ${
                statusBanner.ok
                  ? 'border-emerald-500/30 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'border-red-500/30 bg-red-50 text-red-700 dark:border-red-500/35 dark:bg-red-950/45 dark:text-red-300'
              }`}
            >
              {statusBanner.text}
            </div>
          )}

          <div className="mt-8 rounded-2xl border border-slate-900/10 bg-white/95 p-6 shadow-sm dark:border-white/[0.12] dark:bg-[#2E1001]/90">
            {authError && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-red-500/30 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-500/35 dark:bg-red-950/50 dark:text-red-300"
              >
                {authError}
              </div>
            )}

            {oauthSetupAlert && (
              <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-400/25 dark:bg-amber-950/40 dark:text-amber-100">
                <p className="font-bold">Server configuration required for Microsoft OAuth:</p>
                <p className="mt-1 font-mono text-[11px]">
                  Callback URL: {oauthSetupAlert.redirectUri}
                </p>
                <p className="mt-1 font-mono text-[11px]">
                  Env vars: {oauthSetupAlert.requiredEnv.join(', ')}
                </p>
              </div>
            )}

            <button
              type="button"
              disabled={isBusyOAuth !== null}
              onClick={() => void handleOAuthTrigger('microsoft', 'login')}
              className="inline-flex w-full items-center justify-center gap-2.5 rounded-xl border border-slate-900/10 bg-slate-950 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 dark:border-white/15 dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
            >
              <MicrosoftIcon className="h-4 w-4 shrink-0" />
              <span>
                {isBusyOAuth === 'microsoft'
                  ? 'Connecting to Microsoft...'
                  : 'Continue with Microsoft'}
              </span>
            </button>

            <div className="mt-5 space-y-2 border-t border-slate-900/10 pt-4 text-xs leading-relaxed text-slate-600 dark:border-white/10 dark:text-[#E8C5B3]">
              <p>
                Manual account creation is disabled. Signing in with Microsoft links your Minecraft
                Java head as your Maple profile avatar when verified.
              </p>
              <p>
                After signing in with Microsoft, open the{' '}
                <strong className="font-semibold text-slate-950 dark:text-white">
                  Discord Connection
                </strong>{' '}
                tab to link your Discord account.
              </p>
            </div>
          </div>
        </div>
      </section>
    );
  }

  const activeTab = route.accountTab;

  return (
    <section className="py-10 sm:py-14">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        {statusBanner && (
          <div
            className={`mb-5 rounded-2xl border p-4 text-xs font-medium ${
              statusBanner.ok
                ? 'border-emerald-500/30 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-200'
                : 'border-red-500/30 bg-red-50 text-red-700 dark:border-red-500/35 dark:bg-red-950/45 dark:text-red-300'
            }`}
          >
            {statusBanner.text}
          </div>
        )}

        {/* Signed-In Player Header with Minecraft Head Profile */}
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-900/10 bg-white/95 p-5 shadow-xs sm:flex-row sm:items-center dark:border-white/[0.12] dark:bg-[#2E1001]/90">
          <div className="flex items-center gap-3.5">
            {account.linkedMinecraft ? (
              <img
                src={account.linkedMinecraft.skinPreviewUrl}
                alt={account.linkedMinecraft.currentUsername}
                className="h-14 w-14 rounded-xl border border-slate-900/15 bg-slate-100 object-cover [image-rendering:pixelated]"
              />
            ) : (
              <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-[#FFF3EC] text-[#E25303] dark:bg-[#381402] dark:text-[#FFB58A]">
                <User className="h-6 w-6" aria-hidden="true" />
              </div>
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-xl font-extrabold text-slate-950 dark:text-white">
                  {account.linkedMinecraft ? account.linkedMinecraft.currentUsername : `@${account.handle}`}
                </h1>
                {account.linkedMinecraft && (
                  <span className="font-mono text-xs font-medium text-slate-500 dark:text-[#C99B83]">
                    @{account.handle}
                  </span>
                )}
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-[#C99B83]">
                <span>Microsoft Maple Account</span>
                <span>·</span>
                <MapleShardIcon className="h-5 w-5" />
                <span className="font-mono font-semibold tabular-nums text-slate-950 dark:text-white">
                  {account.shardsBalance.toLocaleString()} Shards
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-900/12 bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-200 dark:border-white/15 dark:bg-[#381402] dark:text-[#F4D9CA] dark:hover:bg-[#491B03]"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>

        {/* Account Navigation + Subpages */}
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <aside className="lg:col-span-3">
            <nav
              aria-label="Account sections"
              className="flex flex-row gap-1 overflow-x-auto rounded-2xl border border-slate-900/10 bg-white/90 p-2 lg:flex-col dark:border-white/[0.12] dark:bg-[#2E1001]/90"
            >
              {ACCOUNT_TABS.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setLinkFeedback(null);
                      setOauthSetupAlert(null);
                      navigate('account', tab.id);
                    }}
                    aria-current={isActive ? 'page' : undefined}
                    className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition-colors ${
                      isActive
                        ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-[#F4D9CA] dark:hover:bg-[#381402]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="whitespace-nowrap">{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>

          <div className="lg:col-span-9">
            {activeTab === 'overview' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="rounded-2xl border border-[#E25303]/25 bg-white/95 p-5 dark:border-[#FF8A47]/25 dark:bg-[#2E1001]/90">
                    <p className="text-xs font-medium text-slate-500 dark:text-[#C99B83]">
                      Maple Shards
                    </p>
                    <div className="mt-2 flex items-center gap-2.5 font-mono text-2xl font-extrabold tabular-nums text-[#E25303] dark:text-[#FFB58A]">
                      <MapleShardIcon className="h-8 w-8" />
                      <span>{account.shardsBalance.toLocaleString()}</span>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/[0.12] dark:bg-[#2E1001]/90">
                    <p className="text-xs font-medium text-slate-500 dark:text-[#C99B83]">
                      Minecraft Java
                    </p>
                    <div className="mt-2 flex items-center gap-2">
                      {account.linkedMinecraft ? (
                        <>
                          <img
                            src={account.linkedMinecraft.skinPreviewUrl}
                            alt={account.linkedMinecraft.currentUsername}
                            className="h-7 w-7 rounded [image-rendering:pixelated]"
                          />
                          <span className="text-sm font-bold text-slate-950 dark:text-white">
                            {account.linkedMinecraft.currentUsername}
                          </span>
                          <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                        </>
                      ) : (
                        <span className="text-sm font-bold text-slate-950 dark:text-white">
                          Not Verified
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/[0.12] dark:bg-[#2E1001]/90">
                    <p className="text-xs font-medium text-slate-500 dark:text-[#C99B83]">
                      Discord Account
                    </p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      {account.linkedDiscord ? (
                        <div className="flex items-center gap-2">
                          {account.linkedDiscord.avatarUrl && (
                            <img
                              src={account.linkedDiscord.avatarUrl}
                              alt={account.linkedDiscord.username}
                              className="h-6 w-6 rounded-full"
                            />
                          )}
                          <span className="text-sm font-bold text-slate-950 dark:text-white">
                            @{account.linkedDiscord.username}
                          </span>
                          <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => navigate('account', 'discord')}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#5865F2] px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-[#4752C4]"
                        >
                          <DiscordIcon className="h-3.5 w-3.5" />
                          <span>Link Discord</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-6 dark:border-white/[0.12] dark:bg-[#2E1001]/90">
                  <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
                    Profile Details
                  </h2>
                  <dl className="mt-4 grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
                    <div>
                      <dt className="text-slate-500 dark:text-[#C99B83]">Maple Account ID</dt>
                      <dd className="mt-1 font-mono text-slate-950 dark:text-white">
                        {account.id}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500 dark:text-[#C99B83]">Member Since</dt>
                      <dd className="mt-1 font-mono text-slate-950 dark:text-white">
                        {new Date(account.createdAtIso).toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500 dark:text-[#C99B83]">Sign-In Method</dt>
                      <dd className="mt-1 font-semibold text-slate-950 dark:text-white">
                        Microsoft OAuth
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500 dark:text-[#C99B83]">Minecraft Profile</dt>
                      <dd className="mt-1 text-slate-950 dark:text-white">
                        {account.linkedMinecraft
                          ? `${account.linkedMinecraft.currentUsername} (Head active as profile)`
                          : 'Minecraft Java ownership not verified yet'}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>
            )}

            {activeTab === 'wallet' && (
              <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-6 dark:border-white/[0.12] dark:bg-[#2E1001]/90">
                <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white">
                  Maple Shards Wallet
                </h2>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E25303]/25 bg-[#FFF3EC] p-5 dark:border-[#FF8A47]/25 dark:bg-[#381402]">
                  <div>
                    <p className="text-xs font-semibold text-[#E25303] dark:text-[#FFB58A]">
                      Available Balance
                    </p>
                    <div className="mt-1.5 flex items-center gap-3 font-mono text-3xl font-extrabold tabular-nums text-[#E25303] dark:text-[#FFB58A]">
                      <MapleShardIcon className="h-9 w-9" />
                      <span>{account.shardsBalance.toLocaleString()}</span>
                      <span className="text-base font-bold">Shards</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('shards')}
                    className="rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
                  >
                    Open Maple Shards
                  </button>
                </div>

                <div className="mt-6">
                  <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                    Recent Transactions
                  </h3>
                  {transactions.length === 0 && (
                    <p className="mt-2 text-xs text-slate-500 dark:text-[#C99B83]">
                      No Maple Shards transactions recorded yet.
                    </p>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'minecraft' && (
              <div className="space-y-5 rounded-2xl border border-slate-900/10 bg-white/95 p-6 dark:border-white/[0.12] dark:bg-[#2E1001]/90">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white">
                      Minecraft Java Connection
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-[#E8C5B3]">
                      Verified automatically through Microsoft OAuth → Xbox Live → XSTS → Minecraft
                      Services. Your Minecraft head is used as your Maple profile avatar.
                    </p>
                  </div>

                  {!account.linkedMinecraft && (
                    <button
                      type="button"
                      disabled={isBusyOAuth !== null}
                      onClick={() => void handleOAuthTrigger('microsoft', 'link')}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60 dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
                    >
                      <MicrosoftIcon className="h-4 w-4 shrink-0" />
                      <span>
                        {isBusyOAuth === 'microsoft'
                          ? 'Verifying...'
                          : 'Re-check Minecraft Java'}
                      </span>
                    </button>
                  )}
                </div>

                {linkFeedback && (
                  <div
                    className={`rounded-xl border p-3.5 text-xs font-medium ${
                      linkFeedback.ok
                        ? 'border-emerald-500/30 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-200'
                        : 'border-red-500/30 bg-red-50 text-red-700 dark:border-red-500/35 dark:bg-red-950/45 dark:text-red-300'
                    }`}
                  >
                    {linkFeedback.text}
                  </div>
                )}

                {oauthSetupAlert?.provider === 'microsoft' && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-400/25 dark:bg-amber-950/40 dark:text-amber-100">
                    <p className="font-bold">Microsoft / Minecraft OAuth setup checklist:</p>
                    <ul className="mt-2 space-y-1 font-mono text-[11px]">
                      <li>• Env vars: {oauthSetupAlert.requiredEnv.join(', ')}</li>
                      <li>• Callback URI: {oauthSetupAlert.redirectUri}</li>
                      <li>• Mojang Xbox Title approval required via aka.ms/mce-review</li>
                    </ul>
                  </div>
                )}

                {account.linkedMinecraft ? (
                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-500/25 bg-emerald-50/80 p-4 dark:border-emerald-500/25 dark:bg-emerald-950/30">
                    <div className="flex items-center gap-3.5">
                      <img
                        src={account.linkedMinecraft.skinPreviewUrl}
                        alt={account.linkedMinecraft.currentUsername}
                        className="h-14 w-14 rounded-lg border border-emerald-500/30 bg-white [image-rendering:pixelated]"
                      />
                      <div>
                        <p className="flex items-center gap-1.5 text-sm font-bold text-slate-950 dark:text-white">
                          <span>{account.linkedMinecraft.currentUsername}</span>
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Minecraft Verified
                          </span>
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-600 dark:text-[#E8C5B3]">
                          UUID: {account.linkedMinecraft.minecraftUuid} · Model:{' '}
                          {account.linkedMinecraft.skinVariant}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#C99B83]">
                          Verified via Microsoft on{' '}
                          {new Date(account.linkedMinecraft.verifiedAtIso).toLocaleDateString()}
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-900/10 bg-slate-50 p-4 text-xs dark:border-white/10 dark:bg-[#160701]">
                    <p className="font-bold text-slate-950 dark:text-white">
                      Status: Minecraft Java Not Verified
                    </p>
                    <p className="mt-1 text-slate-600 dark:text-[#E8C5B3]">
                      {capabilities.microsoftOAuthConfigured
                        ? 'Your Microsoft account is signed in, but live Minecraft: Java Edition ownership was not verified yet (either no Java license on this Microsoft account or Mojang Xbox Title approval is pending).'
                        : `Pending server environment configuration (MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET) and Mojang API approval (aka.ms/mce-review). Callback URI: ${capabilities.microsoftRedirectUri}`}
                    </p>
                  </div>
                )}

                <div className="rounded-xl border border-slate-900/10 bg-slate-50 p-4 dark:border-white/10 dark:bg-[#160701]">
                  <p className="text-xs font-bold text-slate-950 dark:text-white">
                    Public Mojang Profile Preview (Read-Only)
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-[#C99B83]">
                    Preview any Minecraft Java UUID &amp; head. Public lookup does not verify
                    account ownership or link an account.
                  </p>

                  <form onSubmit={handleMinecraftLookup} className="mt-3 flex gap-2">
                    <input
                      type="text"
                      value={mcLookupInput}
                      onChange={(e) => setMcLookupInput(e.target.value)}
                      placeholder="Enter Minecraft Java username..."
                      className="w-full rounded-xl border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#220B02] dark:text-white"
                    />
                    <button
                      type="submit"
                      disabled={mcLookupLoading || !mcLookupInput.trim()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-900/12 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 dark:border-white/15 dark:bg-[#381402] dark:text-white"
                    >
                      <Search className="h-3.5 w-3.5" />
                      <span>{mcLookupLoading ? 'Looking up...' : 'Lookup'}</span>
                    </button>
                  </form>

                  {mcLookupError && (
                    <p className="mt-2 text-xs text-red-600 dark:text-red-400">{mcLookupError}</p>
                  )}

                  {mcLookupResult && (
                    <div className="mt-3 flex items-center gap-3 rounded-lg border border-slate-900/10 bg-white p-3 dark:border-white/10 dark:bg-[#220B02]">
                      <img
                        src={mcLookupResult.skinUrl}
                        alt={mcLookupResult.username}
                        className="h-10 w-10 rounded [image-rendering:pixelated]"
                      />
                      <div>
                        <p className="text-xs font-bold text-slate-950 dark:text-white">
                          {mcLookupResult.username}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500 dark:text-[#C99B83]">
                          UUID: {mcLookupResult.uuid}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-amber-500/25 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900 dark:border-amber-400/20 dark:bg-amber-950/35 dark:text-amber-200">
                  <p className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>Verification Policy</span>
                  </p>
                  <p className="mt-1">
                    Signing in with Microsoft alone does not prove Minecraft ownership. Maple marks
                    Minecraft Verified and displays your Minecraft head only after verifying a live
                    Mojang Java Edition profile.
                  </p>
                </div>
              </div>
            )}

            {activeTab === 'discord' && (
              <div className="space-y-4 rounded-2xl border border-slate-900/10 bg-white/95 p-6 dark:border-white/[0.12] dark:bg-[#2E1001]/90">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white">
                      Discord Connection
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-[#E8C5B3]">
                      Link your Discord account via official OAuth (`identify` scope). Each Discord
                      account can link to only one Maple Account.
                    </p>
                  </div>

                  {!account.linkedDiscord ? (
                    <button
                      type="button"
                      disabled={isBusyOAuth !== null}
                      onClick={() => void handleOAuthTrigger('discord', 'link')}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#5865F2] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#4752C4] disabled:opacity-60"
                    >
                      <DiscordIcon className="h-4 w-4" />
                      <span>
                        {isBusyOAuth === 'discord' ? 'Connecting...' : 'Connect Discord'}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        void unlinkDiscord().then((res) =>
                          setLinkFeedback({
                            ok: res.ok,
                            text: res.ok
                              ? (res.message ?? 'Discord disconnected.')
                              : (res.error ?? 'Failed to disconnect Discord.'),
                          }),
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300"
                    >
                      <Unlink className="h-3.5 w-3.5" />
                      <span>Disconnect Discord</span>
                    </button>
                  )}
                </div>

                {linkFeedback && (
                  <div
                    className={`rounded-xl border p-3.5 text-xs font-medium ${
                      linkFeedback.ok
                        ? 'border-emerald-500/30 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-200'
                        : 'border-red-500/30 bg-red-50 text-red-700 dark:border-red-500/35 dark:bg-red-950/45 dark:text-red-300'
                    }`}
                  >
                    {linkFeedback.text}
                  </div>
                )}

                {oauthSetupAlert?.provider === 'discord' && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-400/25 dark:bg-amber-950/40 dark:text-amber-100">
                    <p className="font-bold">Discord OAuth setup checklist:</p>
                    <ul className="mt-2 space-y-1 font-mono text-[11px]">
                      <li>• Env vars: {oauthSetupAlert.requiredEnv.join(', ')}</li>
                      <li>• Callback URI: {oauthSetupAlert.redirectUri}</li>
                    </ul>
                  </div>
                )}

                {account.linkedDiscord ? (
                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-500/25 bg-emerald-50/80 p-4 dark:border-emerald-500/25 dark:bg-emerald-950/30">
                    <div className="flex items-center gap-3.5">
                      {account.linkedDiscord.avatarUrl && (
                        <img
                          src={account.linkedDiscord.avatarUrl}
                          alt={account.linkedDiscord.username}
                          className="h-12 w-12 rounded-full border border-[#5865F2]/30 object-cover"
                        />
                      )}
                      <div>
                        <p className="flex items-center gap-1.5 text-sm font-bold text-slate-950 dark:text-white">
                          <span>{account.linkedDiscord.globalName}</span>
                          <span className="text-xs font-normal text-slate-500 dark:text-[#C99B83]">
                            (@{account.linkedDiscord.username})
                          </span>
                          <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-600 dark:text-[#E8C5B3]">
                          Discord ID: {account.linkedDiscord.discordUserId}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#C99B83]">
                          Connected on{' '}
                          {new Date(account.linkedDiscord.linkedAtIso).toLocaleDateString()}
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-900/10 bg-slate-50 p-4 text-xs text-slate-600 dark:border-white/10 dark:bg-[#160701] dark:text-[#E8C5B3]">
                    <p className="font-bold text-slate-950 dark:text-white">
                      Status: Not Connected
                    </p>
                    <p className="mt-1">
                      {capabilities.discordOAuthConfigured
                        ? 'Discord OAuth is active on this server. Click Connect Discord above to link your Discord identity.'
                        : `Pending server environment configuration (DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET). Callback URI: ${capabilities.discordRedirectUri}`}
                    </p>
                  </div>
                )}

                <div className="rounded-xl border border-slate-900/10 bg-slate-50 p-4 text-xs text-slate-600 dark:border-white/10 dark:bg-[#160701] dark:text-[#E8C5B3]">
                  <p className="font-bold text-slate-950 dark:text-white">
                    Identity Linking vs. Guild Roles
                  </p>
                  <p className="mt-1 leading-relaxed">
                    Discord OAuth verifies your Discord user identity only. Guild membership and
                    server roles on the Maple Discord server will be checked separately by the
                    dedicated Maple Discord Platform Bot.
                  </p>
                </div>
              </div>
            )}

            {activeTab === 'security' && (
              <div className="space-y-6 rounded-2xl border border-slate-900/10 bg-white/95 p-6 dark:border-white/[0.12] dark:bg-[#2E1001]/90">
                <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white">
                  Security &amp; Account Settings
                </h2>

                <form onSubmit={(e) => void handleUpdateHandle(e)} className="space-y-3">
                  <label
                    htmlFor="update-handle"
                    className="block text-xs font-semibold text-slate-700 dark:text-[#F4D9CA]"
                  >
                    Update Maple Handle (currently @{account.handle})
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      id="update-handle"
                      type="text"
                      value={editHandle}
                      onChange={(e) => setEditHandle(e.target.value)}
                      placeholder="New Maple handle"
                      className="w-full max-w-xs rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#160701] dark:text-white"
                    />
                    <button
                      type="submit"
                      disabled={!editHandle.trim()}
                      className="rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-black"
                    >
                      Save Handle
                    </button>
                  </div>
                  {handleFeedback && (
                    <p
                      className={`text-xs ${
                        handleFeedback.ok
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {handleFeedback.text}
                    </p>
                  )}
                </form>

                <div className="border-t border-slate-900/10 pt-4 text-xs text-slate-600 dark:border-white/10 dark:text-[#E8C5B3]">
                  <p className="font-bold text-slate-950 dark:text-white">
                    Active Sign-In Methods
                  </p>
                  <ul className="mt-2 space-y-1">
                    {account.authProviders.map((p) => (
                      <li key={p.provider}>
                        • <span className="font-semibold capitalize">{p.provider}</span>:{' '}
                        {p.providerSubjectLabel}{' '}
                        <span className="text-[11px] opacity-75">
                          ({p.verified ? 'verified' : 'unverified'})
                        </span>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() =>
                        void signOutOtherSessions().then((res) =>
                          setSecurityFeedback({
                            ok: res.ok,
                            text: res.ok
                              ? (res.message ?? 'Other sessions revoked.')
                              : (res.error ?? 'Failed to revoke sessions.'),
                          }),
                        )
                      }
                      className="rounded-xl border border-slate-900/12 bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-200 dark:border-white/15 dark:bg-[#381402] dark:text-[#F4D9CA]"
                    >
                      Sign Out All Other Sessions
                    </button>
                  </div>

                  {securityFeedback && (
                    <p
                      className={`mt-2 text-xs ${
                        securityFeedback.ok
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {securityFeedback.text}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
