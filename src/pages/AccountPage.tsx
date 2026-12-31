import {FormEvent, useEffect, useRef, useState} from 'react';
import {
  AlertTriangle,
  Award,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  KeyRound,
  LayoutDashboard,
  Link2,
  Lock,
  Mail,
  RefreshCw,
  Search,
  Server,
  Share2,
  Shield,
  Trash2,
  Unlink,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import {AccountAvatar} from '../components/AccountAvatar';
import {DiscordIcon, MicrosoftIcon} from '../components/Icons';
import {
  EquippedBadgeEmblem,
  MapleAccountIcon,
  MaplePlusGoldTag,
} from '../components/MaplePlusBadge';
import {MapleShardIcon} from '../components/MapleShardIcon';
import {StaffCountryFlagCard} from '../components/StaffCountryFlagCard';
import {DashboardSnowLayer} from '../components/dashboard/DashboardSnowLayer';
import {ProfileBadgesModal} from '../components/dashboard/ProfileBadgesModal';
import {SocialLinksModal} from '../components/dashboard/SocialLinksModal';
import {AuthResult, mapleApiRequest, usePlatform} from '../context/PlatformContext';
import {dashboardApiFetch} from '../lib/dashboardApi';
import {announceOverlayOpen} from '../lib/overlayCoordination';
import {AccountSubPage, normalizeSafeReturnTo} from '../lib/router';
import {
  getPanelAbsoluteUrl,
  getSupportAbsoluteUrl,
} from '../lib/surface';
import type {UserSocialLinkDto} from '../../shared/socialLinks';
import {
  buildPunishmentAppealUrlPath,
  formatPunishmentPlatformLabel,
  formatPunishmentTypeLabel,
  isSupportBlacklistPunishment,
} from '../../shared/punishmentAppeals';
import {
  DiscordBotLinkSessionInfo,
  PartnerOverviewResponse,
  PUNISHMENT_TYPE_LABELS,
  PunishmentNotifyPreference,
  PunishmentRecordDto,
} from '../types/platform';

const ACCOUNT_TABS: {id: AccountSubPage; label: string; icon: typeof LayoutDashboard}[] = [
  {id: 'overview', label: 'My Profile', icon: LayoutDashboard},
  {id: 'security', label: 'Settings', icon: Shield},
];

interface MojangLookupResult {
  uuid: string;
  username: string;
  skinUrl: string;
}

function hasSpecialChar(value: string): boolean {
  return /[^A-Za-z0-9\s]/.test(value);
}

function PasswordPolicyChecklist({password}: {password: string}) {
  const lengthOk = password.length >= 8 && password.length <= 128;
  const specialOk = hasSpecialChar(password);

  return (
    <div className="mt-2 space-y-1 text-[11px]">
      <p
        className={`flex items-center gap-1.5 font-medium ${
          lengthOk
            ? 'text-emerald-700 dark:text-emerald-300'
            : 'text-slate-500 dark:text-[#A5A09B]'
        }`}
      >
        <Check className={`h-3 w-3 ${lengthOk ? 'opacity-100' : 'opacity-35'}`} />
        <span>8–128 characters</span>
      </p>
      <p
        className={`flex items-center gap-1.5 font-medium ${
          specialOk
            ? 'text-emerald-700 dark:text-emerald-300'
            : 'text-slate-500 dark:text-[#A5A09B]'
        }`}
      >
        <Check className={`h-3 w-3 ${specialOk ? 'opacity-100' : 'opacity-35'}`} />
        <span>At least one special character (e.g. ! @ # $ % ^ &amp; *)</span>
      </p>
    </div>
  );
}

export function AccountPage() {
  const {
    route,
    navigate,
    navigateDashboard,
    openMaplePlusModal,
    account,
    isLoadingAuth,
    capabilities,
    hasLegacyLocalAccounts,
    dismissLegacyNotice,
    loginWithEmail,
    registerWithEmail,
    verifyEmail,
    resendVerification,
    requestPasswordReset,
    resetPassword,
    setOrChangePassword,
    signOutOtherSessions,
    updateAccountHandle,
    changeAccountEmail,
    deleteOwnAccount,
    completeMapleAccount,
    claimLegacyEntitlements,
    startOAuthFlow,
    unlinkDiscord,
    unlinkMinecraft,
    createDiscordLinkCode,
    inspectDiscordBotLinkSession,
    completeDiscordBotLinkSession,
    refreshSession,
    navigateSupport,
  } = usePlatform();

  const [authMode, setAuthMode] = useState<'login' | 'register' | 'forgot' | 'reset'>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('mode') === 'register' ? 'register' : 'login';
  });
  const [pendingReturnTo, setPendingReturnTo] = useState<string | null>(() => {
    const returnTo = new URLSearchParams(window.location.search).get('returnTo');
    return normalizeSafeReturnTo(returnTo);
  });
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [regHandle, setRegHandle] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [submittingAuth, setSubmittingAuth] = useState(false);

  const [authError, setAuthError] = useState<string | null>(null);
  const [oauthSetupAlert, setOauthSetupAlert] = useState<AuthResult['unconfiguredOAuth'] | null>(
    null,
  );

  const [editHandle, setEditHandle] = useState('');
  const [handleFeedback, setHandleFeedback] = useState<{ok: boolean; text: string} | null>(null);
  const [securityFeedback, setSecurityFeedback] = useState<{ok: boolean; text: string} | null>(
    null,
  );

  const [curPasswordInput, setCurPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [linkEmailInput, setLinkEmailInput] = useState('');
  const [passwordFeedback, setPasswordFeedback] = useState<{ok: boolean; text: string} | null>(
    null,
  );

  const [newEmailInput, setNewEmailInput] = useState('');
  const [emailCurPasswordInput, setEmailCurPasswordInput] = useState('');
  const [emailFeedback, setEmailFeedback] = useState<{ok: boolean; text: string} | null>(null);
  const [emailBusy, setEmailBusy] = useState(false);

  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [deleteCurPasswordInput, setDeleteCurPasswordInput] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [discordCode, setDiscordCode] = useState<{
    code: string;
    expiresAtIso: string;
    baselineDiscordUserId: string | null;
    baselineUpdatedAtIso: string | null;
  } | null>(null);
  const [discordCodeBusy, setDiscordCodeBusy] = useState(false);
  const [discordCodeCopied, setDiscordCodeCopied] = useState<'code' | 'command' | null>(null);

  const [pendingBotLinkToken, setPendingBotLinkToken] = useState<string | null>(null);
  const [botLinkSession, setBotLinkSession] = useState<DiscordBotLinkSessionInfo | null>(null);
  const [botLinkError, setBotLinkError] = useState<string | null>(null);
  const [botLinkBusy, setBotLinkBusy] = useState(false);

  const [statusBanner, setStatusBanner] = useState<{ok: boolean; text: string} | null>(null);
  const [linkFeedback, setLinkFeedback] = useState<{ok: boolean; text: string} | null>(null);
  const [isBusyOAuth, setIsBusyOAuth] = useState<'discord' | 'microsoft' | null>(null);

  const [mcLookupInput, setMcLookupInput] = useState('');
  const [mcLookupResult, setMcLookupResult] = useState<MojangLookupResult | null>(null);
  const [mcLookupError, setMcLookupError] = useState<string | null>(null);
  const [mcLookupLoading, setMcLookupLoading] = useState(false);

  const [completeHandleInput, setCompleteHandleInput] = useState('');
  const [completeEmailInput, setCompleteEmailInput] = useState('');
  const [completePasswordInput, setCompletePasswordInput] = useState('');
  const [completeBusy, setCompleteBusy] = useState(false);
  const [claimBusy, setClaimBusy] = useState(false);
  const [connectionModal, setConnectionModal] = useState<'minecraft' | 'discord' | null>(null);
  const [connectionsMenuOpen, setConnectionsMenuOpen] = useState(false);
  const connectionsMenuRef = useRef<HTMLDivElement | null>(null);
  const [copiedMapleId, setCopiedMapleId] = useState(false);
  const [socialModalOpen, setSocialModalOpen] = useState(false);
  const [socialCount, setSocialCount] = useState<number | null>(null);
  const [badgesModalOpen, setBadgesModalOpen] = useState(false);
  const [partnerOverview, setPartnerOverview] = useState<PartnerOverviewResponse | null>(null);
  const [settingsCategory, setSettingsCategory] = useState<
    'profile' | 'notifications' | 'email_login' | 'security' | 'danger'
  >('profile');

  const [accountPunishments, setAccountPunishments] = useState<PunishmentRecordDto[]>([]);
  const [notifyPref, setNotifyPref] = useState<PunishmentNotifyPreference>(
    account?.punishmentNotifyPreference ?? 'both',
  );
  const [notifySaving, setNotifySaving] = useState(false);
  const [notifyFeedback, setNotifyFeedback] = useState<{ok: boolean; text: string} | null>(null);

  useEffect(() => {
    if (account?.punishmentNotifyPreference) {
      setNotifyPref(account.punishmentNotifyPreference);
    }
  }, [account?.punishmentNotifyPreference]);

  const handleSaveNotifyPref = async (nextPref: PunishmentNotifyPreference) => {
    setNotifyPref(nextPref);
    setNotifySaving(true);
    setNotifyFeedback(null);
    try {
      const res = await mapleApiRequest<{
        punishmentNotifyPreference?: PunishmentNotifyPreference;
        message?: string;
      }>('/api/v1/account/preferences', {
        method: 'PATCH',
        body: JSON.stringify({punishmentNotifyPreference: nextPref}),
      });
      if (!res.ok) {
        setNotifyFeedback({
          ok: false,
          text: res.data.error ?? 'Could not save notification preferences.',
        });
        return;
      }
      setNotifyFeedback({
        ok: true,
        text: res.data.message ?? 'Moderation notification preference saved.',
      });
    } finally {
      setNotifySaving(false);
    }
  };

  useEffect(() => {
    if (!deleteModalOpen) return;
    announceOverlayOpen('modal');
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !deleteBusy) {
        setDeleteModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteModalOpen, deleteBusy]);

  useEffect(() => {
    if (!connectionModal) return;
    announceOverlayOpen('modal');
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setConnectionModal(null);
        if (route.accountTab === 'minecraft' || route.accountTab === 'discord') {
          navigate('account', 'overview');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [connectionModal, route.accountTab, navigate]);

  useEffect(() => {
    if (!connectionsMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        connectionsMenuRef.current &&
        !connectionsMenuRef.current.contains(event.target as Node)
      ) {
        setConnectionsMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setConnectionsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [connectionsMenuOpen]);

  useEffect(() => {
    if (isLoadingAuth || !account) return;
    if (route.accountTab === 'wallet') {
      navigateDashboard('shards');
    } else if (route.accountTab === 'minecraft') {
      setConnectionModal('minecraft');
    } else if (route.accountTab === 'discord') {
      setConnectionModal('discord');
    }
  }, [isLoadingAuth, account, route.accountTab, navigateDashboard]);

  useEffect(() => {
    if (!account) {
      setAccountPunishments([]);
      setPartnerOverview(null);
      setSocialCount(null);
      return;
    }
    let cancelled = false;
    void Promise.all([
      mapleApiRequest<{punishments: PunishmentRecordDto[]}>('/api/v1/account/punishments'),
      mapleApiRequest<PartnerOverviewResponse>('/api/v1/account/partners'),
      dashboardApiFetch<{
        links?: UserSocialLinkDto[];
        linkedDiscord?: {id: string} | null;
      }>('/api/v1/account/socials'),
    ]).then(([punRes, partRes, socialRes]) => {
      if (cancelled) return;
      if (punRes.ok) {
        setAccountPunishments(punRes.data.punishments ?? []);
      }
      if (partRes.ok && Array.isArray(partRes.data.servers)) {
        setPartnerOverview(partRes.data);
      }
      if (socialRes.ok) {
        const nextLinks = socialRes.data.links ?? [];
        const hasDiscord = Boolean(socialRes.data.linkedDiscord);
        setSocialCount(
          nextLinks.length + (hasDiscord && !nextLinks.some((l) => l.platform === 'discord') ? 1 : 0),
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [account?.id]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const vToken = params.get('verify_token');
    const rToken = params.get('reset_token');
    const botSessionToken = params.get('discord_link_session');

    if (vToken) {
      params.delete('verify_token');
      const nextUrl =
        window.location.pathname + (params.toString() ? `?${params.toString()}` : '');
      window.history.replaceState(null, '', nextUrl);
      void verifyEmail(vToken).then((res) => {
        setStatusBanner({
          ok: res.ok,
          text: res.ok
            ? (res.message ?? 'Your email address is verified.')
            : (res.error ?? 'Invalid verification token.'),
        });
      });
    } else if (rToken) {
      params.delete('reset_token');
      const nextUrl =
        window.location.pathname + (params.toString() ? `?${params.toString()}` : '');
      window.history.replaceState(null, '', nextUrl);
      setResetToken(rToken);
      setAuthMode('reset');
    } else if (botSessionToken) {
      params.delete('discord_link_session');
      const nextUrl =
        window.location.pathname + (params.toString() ? `?${params.toString()}` : '');
      window.history.replaceState(null, '', nextUrl);
      setPendingBotLinkToken(botSessionToken);
    }
  }, [verifyEmail]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const safeReturnTo = normalizeSafeReturnTo(params.get('returnTo'));
    if (safeReturnTo) {
      setPendingReturnTo(safeReturnTo);
    }
    if (params.get('mode') === 'register') {
      setAuthMode('register');
    }
  }, [route.page, route.accountTab]);

  useEffect(() => {
    if (isLoadingAuth || !account || !pendingReturnTo) return;
    if (pendingReturnTo.startsWith('https://')) {
      setPendingReturnTo(null);
      window.location.assign(pendingReturnTo);
      return;
    }
    if (pendingReturnTo === '/support' || pendingReturnTo.startsWith('/support/')) {
      const subPath = pendingReturnTo.replace(/^\/support\/?/, '');
      setPendingReturnTo(null);
      window.location.assign(getSupportAbsoluteUrl(subPath ? `/${subPath}` : '/'));
    } else if (
      pendingReturnTo === '/panel' ||
      pendingReturnTo.startsWith('/panel/') ||
      pendingReturnTo === '/staff' ||
      pendingReturnTo.startsWith('/staff/') ||
      pendingReturnTo === '/admin' ||
      pendingReturnTo.startsWith('/admin/')
    ) {
      setPendingReturnTo(null);
      window.location.assign(getPanelAbsoluteUrl('/'));
    } else if (
      pendingReturnTo === '/requests' ||
      pendingReturnTo.startsWith('/requests/') ||
      pendingReturnTo === '/articles' ||
      pendingReturnTo.startsWith('/articles/') ||
      pendingReturnTo === '/agent' ||
      pendingReturnTo.startsWith('/agent/')
    ) {
      const target = pendingReturnTo;
      setPendingReturnTo(null);
      window.location.assign(getSupportAbsoluteUrl(target));
    } else if (
      pendingReturnTo === '/store' ||
      pendingReturnTo.startsWith('/store/') ||
      pendingReturnTo.startsWith('/category/') ||
      pendingReturnTo.startsWith('/item/') ||
      pendingReturnTo.startsWith('/items/') ||
      pendingReturnTo.startsWith('/capes/')
    ) {
      const target = pendingReturnTo;
      setPendingReturnTo(null);
      window.history.pushState(null, '', target);
      window.dispatchEvent(new PopStateEvent('popstate'));
    } else if (pendingReturnTo === '/shards') {
      setPendingReturnTo(null);
      navigate('shards');
    } else if (pendingReturnTo.startsWith('/auth/launcher-handoff')) {
      if (
        route.accountTab === 'minecraft' &&
        !account.linkedMinecraft?.ownershipVerifiedViaMicrosoft
      ) {
        return;
      }
      const qIdx = pendingReturnTo.indexOf('?');
      const query = qIdx >= 0 ? pendingReturnTo.slice(qIdx) : '';
      setPendingReturnTo(null);
      navigate('launcher_handoff', 'overview', '', query);
    } else if (pendingReturnTo === 'maple-plus') {
      setPendingReturnTo(null);
      const params = new URLSearchParams(window.location.search);
      if (params.has('returnTo')) {
        params.delete('returnTo');
        const nextUrl =
          window.location.pathname + (params.toString() ? `?${params.toString()}` : '');
        window.history.replaceState(null, '', nextUrl);
      }
      if (account.maplePlus || account.maplePlusActive) {
        openMaplePlusModal();
      } else {
        navigate('maple_plus');
      }
    }
  }, [
    isLoadingAuth,
    account,
    pendingReturnTo,
    route.accountTab,
    navigate,
    navigateSupport,
    openMaplePlusModal,
  ]);

  useEffect(() => {
    if (!pendingBotLinkToken) {
      setBotLinkSession(null);
      setBotLinkError(null);
      return;
    }
    let cancelled = false;
    void inspectDiscordBotLinkSession(pendingBotLinkToken).then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setBotLinkSession(res.session);
        setBotLinkError(null);
      } else {
        setBotLinkSession(null);
        setBotLinkError(res.error);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [pendingBotLinkToken, account?.id, inspectDiscordBotLinkSession]);

  const handleConfirmBotLink = async () => {
    if (!pendingBotLinkToken) return;
    setBotLinkBusy(true);
    setBotLinkError(null);
    setLinkFeedback(null);
    setStatusBanner(null);
    try {
      const res = await completeDiscordBotLinkSession(pendingBotLinkToken);
      if (!res.ok) {
        setBotLinkError(res.error ?? 'Could not complete Discord account linking.');
        return;
      }
      setPendingBotLinkToken(null);
      setBotLinkSession(null);
      setStatusBanner({
        ok: true,
        text: res.message ?? 'Discord account linked successfully.',
      });
      setLinkFeedback({
        ok: true,
        text: res.message ?? 'Discord account linked successfully.',
      });
    } finally {
      setBotLinkBusy(false);
    }
  };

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
        } else {
          if (!pendingReturnTo) {
            navigate('account', 'overview');
          }
          if (res.message) {
            setStatusBanner({ok: true, text: res.message});
          }
        }
      }
    } finally {
      setIsBusyOAuth(null);
    }
  };

  const handleLoginSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setAuthError(null);
    setStatusBanner(null);
    setSubmittingAuth(true);
    try {
      const res = await loginWithEmail(loginEmail, loginPassword);
      if (!res.ok) {
        setAuthError(res.error ?? 'Invalid email or password.');
        return;
      }
      setLoginPassword('');
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleRegisterSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setAuthError(null);
    setStatusBanner(null);
    if (regPassword.length < 8 || !hasSpecialChar(regPassword)) {
      setAuthError('Password must be 8–128 characters and include at least one special character.');
      return;
    }
    setSubmittingAuth(true);
    try {
      const res = await registerWithEmail({
        handle: regHandle.trim() || undefined,
        email: regEmail,
        password: regPassword,
      });
      if (!res.ok) {
        setAuthError(res.error ?? 'Could not create account.');
        return;
      }
      setRegPassword('');
      if (res.message) {
        setStatusBanner({ok: true, text: res.message});
      }
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleForgotSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setAuthError(null);
    setStatusBanner(null);
    setSubmittingAuth(true);
    try {
      const res = await requestPasswordReset(forgotEmail);
      if (!res.ok) {
        setAuthError(res.error ?? 'Could not send reset email.');
        return;
      }
      setStatusBanner({
        ok: true,
        text: res.message ?? 'Password reset link sent if your account exists.',
      });
      setAuthMode('login');
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleResetSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setAuthError(null);
    if (resetNewPassword.length < 8 || !hasSpecialChar(resetNewPassword)) {
      setAuthError('Password must be 8–128 characters and include at least one special character.');
      return;
    }
    setSubmittingAuth(true);
    try {
      const res = await resetPassword(resetToken, resetNewPassword);
      if (!res.ok) {
        setAuthError(res.error ?? 'Could not reset password.');
        return;
      }
      setResetToken('');
      setResetNewPassword('');
      setAuthMode('login');
      setStatusBanner({ok: true, text: res.message ?? 'Password updated. Sign in below.'});
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleUpdateHandle = async (event: FormEvent) => {
    event.preventDefault();
    setHandleFeedback(null);
    const res = await updateAccountHandle(editHandle);
    if (!res.ok) {
      setHandleFeedback({ok: false, text: res.error ?? 'Could not update username.'});
    } else {
      setHandleFeedback({ok: true, text: 'Maple username updated.'});
      setEditHandle('');
    }
  };

  const handlePasswordChangeSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setPasswordFeedback(null);
    if (newPasswordInput.length < 8 || !hasSpecialChar(newPasswordInput)) {
      setPasswordFeedback({
        ok: false,
        text: 'Password must be 8–128 characters and include at least one special character.',
      });
      return;
    }
    const hasEmailAuth = account?.authProviders.some((p) => p.provider === 'email');
    const res = await setOrChangePassword({
      currentPassword: hasEmailAuth ? curPasswordInput : undefined,
      newPassword: newPasswordInput,
      email: hasEmailAuth ? undefined : linkEmailInput,
    });
    if (!res.ok) {
      setPasswordFeedback({ok: false, text: res.error ?? 'Could not update password.'});
      return;
    }
    setCurPasswordInput('');
    setNewPasswordInput('');
    setLinkEmailInput('');
    setPasswordFeedback({ok: true, text: res.message ?? 'Password saved.'});
  };

  const handleEmailChangeSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setEmailFeedback(null);
    const hasEmailAuth = account?.authProviders.some((p) => p.provider === 'email') ?? false;
    setEmailBusy(true);
    try {
      const res = await changeAccountEmail({
        newEmail: newEmailInput,
        currentPassword: hasEmailAuth ? emailCurPasswordInput : undefined,
      });
      if (!res.ok) {
        setEmailFeedback({ok: false, text: res.error ?? 'Could not update email address.'});
        return;
      }
      setNewEmailInput('');
      setEmailCurPasswordInput('');
      setEmailFeedback({ok: true, text: res.message ?? 'Account email updated.'});
    } finally {
      setEmailBusy(false);
    }
  };

  const handleDeleteOwnAccountSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setDeleteError(null);
    const hasEmailAuth = account?.authProviders.some((p) => p.provider === 'email') ?? false;
    setDeleteBusy(true);
    try {
      const res = await deleteOwnAccount({
        confirmText: deleteConfirmInput,
        currentPassword: hasEmailAuth ? deleteCurPasswordInput : undefined,
      });
      if (!res.ok) {
        setDeleteError(res.error ?? 'Could not delete account.');
        return;
      }
      setDeleteModalOpen(false);
      setDeleteConfirmInput('');
      setDeleteCurPasswordInput('');
      setStatusBanner({
        ok: true,
        text: res.message ?? 'Your Maple Account has been permanently deleted.',
      });
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleGenerateDiscordCode = async () => {
    setDiscordCodeBusy(true);
    setLinkFeedback(null);
    setDiscordCodeCopied(null);
    try {
      const res = await createDiscordLinkCode();
      if (!res.ok) {
        setLinkFeedback({ok: false, text: res.error});
        return;
      }
      setDiscordCode({
        ...res.result,
        baselineDiscordUserId: account?.linkedDiscord?.discordUserId ?? null,
        baselineUpdatedAtIso: account?.linkedDiscord?.guildJoinUpdatedAtIso ?? null,
      });
    } finally {
      setDiscordCodeBusy(false);
    }
  };

  const currentAccountId = account?.id ?? null;
  const currentLinkedDiscordId = account?.linkedDiscord?.discordUserId ?? null;

  useEffect(() => {
    if (currentLinkedDiscordId && discordCode) {
      setDiscordCode(null);
      setDiscordCodeCopied(null);
    }
  }, [currentLinkedDiscordId, discordCode]);

  useEffect(() => {
    if (!currentAccountId) return;
    const isCodeActive =
      !currentLinkedDiscordId &&
      Boolean(discordCode) &&
      Date.parse(discordCode!.expiresAtIso) > Date.now();
    let cancelled = false;
    let inFlight = false;

    const checkLinkedState = async () => {
      if (inFlight || cancelled) return;
      inFlight = true;
      try {
        const refreshed = await refreshSession();
        if (cancelled) return;
        const linked = refreshed?.linkedDiscord;
        if (!linked || !discordCode) return;

        const isNewlyLinked = linked.discordUserId !== discordCode.baselineDiscordUserId;
        const isReverified =
          Boolean(linked.guildJoinUpdatedAtIso) &&
          linked.guildJoinUpdatedAtIso !== discordCode.baselineUpdatedAtIso;

        if (isNewlyLinked || isReverified) {
          setDiscordCode(null);
          setLinkFeedback({
            ok: true,
            text: isNewlyLinked
              ? `Discord account @${linked.username} linked successfully!`
              : `Discord account @${linked.username} re-verified and synced!`,
          });
        }
      } finally {
        inFlight = false;
      }
    };

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void checkLinkedState();
      }
    };

    if (isCodeActive) {
      const interval = window.setInterval(() => {
        if (Date.parse(discordCode!.expiresAtIso) <= Date.now()) {
          window.clearInterval(interval);
          return;
        }
        void checkLinkedState();
      }, 3000);
      window.addEventListener('focus', onFocusOrVisible);
      document.addEventListener('visibilitychange', onFocusOrVisible);
      return () => {
        cancelled = true;
        window.clearInterval(interval);
        window.removeEventListener('focus', onFocusOrVisible);
        document.removeEventListener('visibilitychange', onFocusOrVisible);
      };
    }

    if ((route.accountTab === 'discord' || connectionModal === 'discord') && !currentLinkedDiscordId) {
      window.addEventListener('focus', onFocusOrVisible);
      document.addEventListener('visibilitychange', onFocusOrVisible);
      return () => {
        cancelled = true;
        window.removeEventListener('focus', onFocusOrVisible);
        document.removeEventListener('visibilitychange', onFocusOrVisible);
      };
    }
  }, [currentAccountId, currentLinkedDiscordId, route.accountTab, connectionModal, discordCode, refreshSession]);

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
      <section className="relative isolate min-h-[calc(100vh-4rem)] overflow-x-clip bg-gradient-to-b from-[#FFF3EC] via-[#FFF8F4] to-[#FFE6D8]/60 py-16 dark:bg-gradient-to-b dark:from-[#0D0D0F] dark:via-[#111114] dark:to-[#0D0D0F]">
        <DashboardSnowLayer intensity="subtle" />
        <div className="relative z-10 mx-auto max-w-xl px-4 text-center text-sm text-slate-600 dark:text-[#A5A09B]">
          Checking your Maple Account session...
        </div>
      </section>
    );
  }

  if (!account) {
    return (
      <section className="relative isolate min-h-[calc(100vh-4rem)] overflow-x-clip bg-gradient-to-b from-[#FFF3EC] via-[#FFF8F4] to-[#FFE6D8]/60 py-12 sm:py-16 dark:bg-gradient-to-b dark:from-[#0D0D0F] dark:via-[#111114] dark:to-[#0D0D0F]">
        <DashboardSnowLayer intensity="subtle" />
        <div className="relative z-10 mx-auto max-w-xl px-4 sm:px-6 lg:px-8 maple-widget-enter">
          <div className="text-center">
            <p className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wider text-[#E25303] uppercase dark:text-[#F09A5A]">
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Maple Account</span>
            </p>
            <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl dark:text-white">
              {authMode === 'register'
                ? 'Create your Maple Account'
                : authMode === 'forgot'
                  ? 'Reset your password'
                  : authMode === 'reset'
                    ? 'Choose a new password'
                    : 'Sign in to Maple'}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-[#A5A09B]">
              Sign in quickly with your email and password or Microsoft account, then link your
              Discord profile.
            </p>
          </div>

          {hasLegacyLocalAccounts && (
            <div className="mt-6 rounded-2xl border border-amber-500/30 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900 dark:border-amber-400/25 dark:bg-amber-950/40 dark:text-amber-100">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" />
                  <div>
                    <p className="font-bold">Account session update</p>
                    <p className="mt-1">
                      Previous browser-only drafts are not carried over. Sign in with Email or
                      Microsoft below.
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

          {pendingBotLinkToken && (botLinkSession || botLinkError) && (
            <div className="mt-6 rounded-2xl border border-[#5865F2]/30 bg-[#5865F2]/[0.07] p-4 text-xs dark:border-[#5865F2]/40 dark:bg-[#171A31]/90">
              {botLinkError ? (
                <p className="font-medium text-red-700 dark:text-red-300">{botLinkError}</p>
              ) : (
                botLinkSession && (
                  <div className="flex items-center gap-3.5">
                    {botLinkSession.discordAvatarUrl && (
                      <img
                        src={botLinkSession.discordAvatarUrl}
                        alt={botLinkSession.discordUsername}
                        className="h-11 w-11 rounded-full border border-[#5865F2]/40 object-cover"
                      />
                    )}
                    <div>
                      <p className="font-bold text-slate-950 dark:text-white">
                        Sign in to finish linking Discord ({botLinkSession.discordUsername})
                      </p>
                      <p className="mt-0.5 text-slate-600 dark:text-[#A5A09B]">
                        Single-use Maple Bot linking session active until{' '}
                        {new Date(botLinkSession.expiresAtIso).toLocaleTimeString()}. Sign in or
                        create your Maple Account below to confirm.
                      </p>
                    </div>
                  </div>
                )
              )}
            </div>
          )}

          {pendingReturnTo &&
            (pendingReturnTo === '/support' ||
              pendingReturnTo.startsWith('/support/') ||
              pendingReturnTo.startsWith('https://support.mapleclient.net')) && (
            <div className="mt-6 rounded-2xl border border-[#E25303]/25 bg-[#FFF3EC] p-4 text-xs text-slate-800 dark:border-[#F09A5A]/25 dark:bg-[#202024]/80 dark:text-[#D2CCC6]">
              <p className="font-bold text-[#E25303] dark:text-[#F09A5A]">
                Sign in to continue to Maple Support
              </p>
              <p className="mt-1 leading-relaxed">
                A registered Maple Account is required before submitting or managing support tickets.
                Sign in or create an account below to return to Support.
              </p>
            </div>
          )}

          {pendingReturnTo &&
            (pendingReturnTo === '/store' ||
              pendingReturnTo.startsWith('/store/') ||
              pendingReturnTo === '/shards' ||
              pendingReturnTo.startsWith('/shards?') ||
              pendingReturnTo.startsWith('/category/') ||
              pendingReturnTo.startsWith('/item/') ||
              pendingReturnTo.startsWith('https://store.')) && (
            <div className="mt-6 rounded-2xl border border-[#E25303]/25 bg-[#FFF3EC] p-4 text-xs text-slate-800 dark:border-[#F09A5A]/25 dark:bg-[#202024]/80 dark:text-[#D2CCC6]">
              <p className="font-bold text-[#E25303] dark:text-[#F09A5A]">
                Sign in to continue to Maple Store
              </p>
              <p className="mt-1 leading-relaxed">
                Sign in or create a Maple Account below to buy Maple Shards or unlock, buy, and
                equip cosmetics in the Store.
              </p>
            </div>
          )}

          {pendingReturnTo?.startsWith('/auth/launcher-handoff') && (
            <div className="mt-6 rounded-2xl border border-[#E25303]/25 bg-[#FFF3EC] p-4 text-xs text-slate-800 dark:border-[#F09A5A]/25 dark:bg-[#202024]/80 dark:text-[#D2CCC6]">
              <p className="font-bold text-[#E25303] dark:text-[#F09A5A]">
                Sign in to authorize Maple Launcher
              </p>
              <p className="mt-1 leading-relaxed">
                Sign in with your Microsoft or Maple Account below to return to the Launcher
                authorization consent screen.
              </p>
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

          <div className="mt-8 rounded-2xl border border-slate-900/10 bg-white/95 p-6 shadow-sm dark:border-white/[0.12] dark:bg-[#19191D]/90">
            {authMode !== 'reset' && (
              <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl border border-slate-900/10 bg-slate-100 p-1 dark:border-white/10 dark:bg-[#141416]">
                <button
                  type="button"
                  onClick={() => {
                    setAuthError(null);
                    setAuthMode('login');
                  }}
                  className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                    authMode === 'login' || authMode === 'forgot'
                      ? 'bg-white text-slate-950 shadow-xs dark:bg-[#202024] dark:text-white'
                      : 'text-slate-600 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-white'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthError(null);
                    setAuthMode('register');
                  }}
                  className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                    authMode === 'register'
                      ? 'bg-white text-slate-950 shadow-xs dark:bg-[#202024] dark:text-white'
                      : 'text-slate-600 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-white'
                  }`}
                >
                  Create Account
                </button>
              </div>
            )}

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

            {authMode === 'login' && (
              <form onSubmit={(e) => void handleLoginSubmit(e)} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="login-email"
                    className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
                  >
                    Email Address
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="player@example.com"
                    className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-950 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
                    >
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthError(null);
                        setForgotEmail(loginEmail);
                        setAuthMode('forgot');
                      }}
                      className="text-[11px] font-semibold text-[#E25303] hover:underline dark:text-[#F09A5A]"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <input
                    id="login-password"
                    type="password"
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-950 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submittingAuth}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#E25303] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60 dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
                >
                  <Mail className="h-4 w-4 shrink-0" />
                  <span>{submittingAuth ? 'Signing in...' : 'Sign In with Email'}</span>
                </button>
              </form>
            )}

            {authMode === 'register' && (
              <form onSubmit={(e) => void handleRegisterSubmit(e)} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="register-email"
                    className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
                  >
                    Email Address
                  </label>
                  <input
                    id="register-email"
                    type="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="player@example.com"
                    className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-950 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                </div>
                <div>
                  <label
                    htmlFor="register-handle"
                    className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
                  >
                    Maple Username <span className="font-normal opacity-75">(optional)</span>
                  </label>
                  <input
                    id="register-handle"
                    type="text"
                    value={regHandle}
                    onChange={(e) => setRegHandle(e.target.value)}
                    placeholder="Auto-generated if left blank"
                    className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-950 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                </div>
                <div>
                  <label
                    htmlFor="register-password"
                    className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
                  >
                    Password
                  </label>
                  <input
                    id="register-password"
                    type="password"
                    required
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="At least 8 characters + 1 special symbol"
                    className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-950 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                  <PasswordPolicyChecklist password={regPassword} />
                </div>

                <button
                  type="submit"
                  disabled={submittingAuth}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#E25303] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60 dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
                >
                  <Mail className="h-4 w-4 shrink-0" />
                  <span>{submittingAuth ? 'Creating Account...' : 'Create Maple Account'}</span>
                </button>
              </form>
            )}

            {authMode === 'forgot' && (
              <form onSubmit={(e) => void handleForgotSubmit(e)} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="forgot-email"
                    className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
                  >
                    Account Email Address
                  </label>
                  <input
                    id="forgot-email"
                    type="email"
                    required
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    placeholder="player@gmail.com"
                    className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-950 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500 dark:text-[#A5A09B]">
                    Works for accounts registered with Email &amp; Password (or Microsoft accounts
                    that added an email password in Security Settings). Check your Gmail Spam folder
                    if not in Primary.
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setAuthMode('login')}
                    className="rounded-xl border border-slate-900/12 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:border-white/15 dark:text-[#D2CCC6]"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={submittingAuth}
                    className="flex-1 rounded-xl bg-[#E25303] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#C74602] disabled:opacity-60 dark:bg-white dark:text-black"
                  >
                    {submittingAuth ? 'Sending...' : 'Send Reset Link'}
                  </button>
                </div>
              </form>
            )}

            {authMode === 'reset' && (
              <form onSubmit={(e) => void handleResetSubmit(e)} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="reset-password"
                    className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
                  >
                    New Password
                  </label>
                  <input
                    id="reset-password"
                    type="password"
                    required
                    value={resetNewPassword}
                    onChange={(e) => setResetNewPassword(e.target.value)}
                    placeholder="At least 8 characters + 1 special symbol"
                    className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-950 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                  <PasswordPolicyChecklist password={resetNewPassword} />
                </div>
                <button
                  type="submit"
                  disabled={submittingAuth}
                  className="w-full rounded-xl bg-[#E25303] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#C74602] disabled:opacity-60 dark:bg-white dark:text-black"
                >
                  {submittingAuth ? 'Updating...' : 'Reset Password'}
                </button>
              </form>
            )}

            <div className="my-5 flex items-center gap-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-[#A5A09B]">
              <span className="h-px flex-1 bg-slate-900/10 dark:bg-white/10" />
              <span>or</span>
              <span className="h-px flex-1 bg-slate-900/10 dark:bg-white/10" />
            </div>

            <button
              type="button"
              disabled={isBusyOAuth !== null}
              onClick={() => void handleOAuthTrigger('microsoft', 'login')}
              className="inline-flex w-full items-center justify-center gap-2.5 rounded-xl border border-slate-900/10 bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 dark:border-white/15 dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
            >
              <MicrosoftIcon className="h-4 w-4 shrink-0" />
              <span>
                {isBusyOAuth === 'microsoft'
                  ? 'Connecting to Microsoft...'
                  : 'Continue with Microsoft'}
              </span>
            </button>

            <p className="mt-4 text-center text-xs leading-relaxed text-slate-500 dark:text-[#A5A09B]">
              Need to open a support ticket?{' '}
              <button
                type="button"
                onClick={() => {
                  const target = getSupportAbsoluteUrl('/');
                  setPendingReturnTo(target);
                  navigate('account', 'overview', '', `?returnTo=${encodeURIComponent(target)}`);
                }}
                className="font-semibold text-[#E25303] hover:underline dark:text-[#F09A5A]"
              >
                Sign in to continue to Support
              </button>
            </p>
          </div>
        </div>
      </section>
    );
  }

  const activeTab = route.accountTab;
  const isSettingsTab = activeTab === 'security';
  const hasEmailAuth = account.authProviders.some((p) => p.provider === 'email');
  const isStaff =
    account.role === 'admin' || account.role === 'staff' || account.role === 'moderator';

  const closeConnectionModal = () => {
    setConnectionModal(null);
    if (route.accountTab === 'minecraft' || route.accountTab === 'discord') {
      navigate('account', 'overview');
    }
  };

  return (
    <section className="relative isolate min-h-[calc(100vh-4rem)] overflow-x-clip bg-gradient-to-b from-[#FFF3EC] via-[#FFF8F4] to-[#FFE6D8]/60 py-10 sm:py-14 dark:bg-gradient-to-b dark:from-[#0D0D0F] dark:via-[#111114] dark:to-[#0D0D0F]">
      <DashboardSnowLayer intensity="subtle" />
      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 maple-widget-enter">
        {pendingBotLinkToken && (botLinkSession || botLinkError) && (
          <div className="mb-5 rounded-2xl border border-[#5865F2]/35 bg-[#5865F2]/[0.07] p-5 dark:border-[#5865F2]/40 dark:bg-gradient-to-r dark:from-[#171B36]/95 dark:to-[#24132C]/90">
            {botLinkError && (
              <div className="mb-3 rounded-xl border border-red-500/30 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-500/35 dark:bg-red-950/50 dark:text-red-300">
                {botLinkError}
              </div>
            )}

            {botLinkSession && (
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  {botLinkSession.discordAvatarUrl && (
                    <img
                      src={botLinkSession.discordAvatarUrl}
                      alt={botLinkSession.discordUsername}
                      className="h-12 w-12 rounded-full border border-[#5865F2]/45 object-cover"
                    />
                  )}
                  <div>
                    <p className="flex items-center gap-2 text-xs font-bold tracking-wide text-[#4752C4] uppercase dark:text-indigo-300">
                      <DiscordIcon className="h-3.5 w-3.5" />
                      <span>Confirm Discord Link Request</span>
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-slate-950 dark:text-white">
                      {botLinkSession.discordGlobalName}{' '}
                      <span className="text-xs font-normal text-slate-600 dark:text-[#A5A09B]">
                        ({botLinkSession.discordUsername})
                      </span>{' '}
                      → Maple Account <span className="text-[#E25303] dark:text-[#F09A5A]">{account.handle}</span>
                    </p>
                    <p className="mt-1 text-xs text-slate-600 dark:text-[#A5A09B]">
                      {botLinkSession.alreadyLinkedToAnotherAccount
                        ? 'This Discord account is currently linked to another Maple Account. Run /unlink inside Discord first.'
                        : botLinkSession.currentAccountHasDifferentDiscord
                          ? 'Your Maple Account already has a different Discord account connected. Disconnect it first.'
                          : botLinkSession.alreadyLinkedToCurrentUser
                            ? 'Already linked to this Maple Account — confirm to refresh your Discord profile sync.'
                            : 'Single-use session verified. Confirm below to bind this Discord account.'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={
                      botLinkBusy ||
                      botLinkSession.alreadyLinkedToAnotherAccount ||
                      botLinkSession.currentAccountHasDifferentDiscord
                    }
                    onClick={() => void handleConfirmBotLink()}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#5865F2] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#4752C4] disabled:opacity-50"
                  >
                    <DiscordIcon className="h-3.5 w-3.5" />
                    <span>
                      {botLinkBusy
                        ? 'Linking...'
                        : botLinkSession.alreadyLinkedToCurrentUser
                          ? 'Sync & Confirm Discord Link'
                          : 'Confirm & Link Discord Account'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingBotLinkToken(null);
                      setBotLinkSession(null);
                      setBotLinkError(null);
                    }}
                    className="rounded-xl border border-slate-900/15 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#232329] dark:border-white/15 dark:bg-[#19191D] dark:text-[#D2CCC6]"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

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

        {account.email && !account.emailVerified && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-400/25 dark:bg-amber-950/35 dark:text-amber-100">
            <span>
              Your email <strong className="font-semibold">{account.email}</strong> is not verified
              yet.
            </span>
            <button
              type="button"
              onClick={() =>
                void resendVerification().then((res) =>
                  setStatusBanner({
                    ok: res.ok,
                    text: res.ok
                      ? (res.message ?? 'Verification email sent.')
                      : (res.error ?? 'Unable to send verification email.'),
                  }),
                )
              }
              className="rounded-lg border border-amber-600/30 bg-white px-3 py-1 font-semibold text-amber-900 hover:bg-amber-100 dark:bg-[#19191D] dark:text-amber-100"
            >
              Resend Verification Email
            </button>
          </div>
        )}

        {account.mapleAccountCompleted === false && (
          <div className="mb-5 rounded-2xl border border-[#E25303]/30 bg-[#FFF8F3] p-5 text-xs dark:border-[#C65A24]/40 dark:bg-[#24130A]">
            <p className="font-display text-sm font-bold text-slate-950 dark:text-white">
              Complete Your Maple Account
            </p>
            <p className="mt-1 text-slate-600 dark:text-[#D2CCC6]">
              You signed in with Microsoft. Finish configuring your Maple Account username, email, and
              password to unlock opening new Support Tickets. Your Minecraft purchases stay safely
              anchored to your verified Minecraft UUID.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setCompleteBusy(true);
                void completeMapleAccount({
                  handle: completeHandleInput.trim() || account.handle.replace(/^@+/, ''),
                  email: completeEmailInput.trim() || account.email || undefined,
                  password: completePasswordInput,
                }).then((res) => {
                  setCompleteBusy(false);
                  setStatusBanner({
                    ok: res.ok,
                    text: res.ok
                      ? (res.message ?? 'Maple Account completed.')
                      : (res.error ?? 'Could not complete Maple Account.'),
                  });
                  if (res.ok) {
                    setCompletePasswordInput('');
                  }
                });
              }}
              className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-4"
            >
              <input
                type="text"
                placeholder={`Username (${account.handle.replace(/^@+/, '')})`}
                value={completeHandleInput}
                onChange={(e) => setCompleteHandleInput(e.target.value)}
                className="rounded-xl border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
              <input
                type="email"
                required={!account.email}
                placeholder={account.email ?? 'Support email address'}
                value={completeEmailInput}
                onChange={(e) => setCompleteEmailInput(e.target.value)}
                className="rounded-xl border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
              <input
                type="password"
                required
                minLength={8}
                placeholder="Password (8+ chars & symbol)"
                value={completePasswordInput}
                onChange={(e) => setCompletePasswordInput(e.target.value)}
                className="rounded-xl border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
              <button
                type="submit"
                disabled={completeBusy}
                className="rounded-xl bg-[#E25303] px-4 py-2 font-semibold text-white hover:bg-[#C74602] disabled:opacity-60 dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
              >
                {completeBusy ? 'Completing...' : 'Complete Account'}
              </button>
            </form>
          </div>
        )}

        {account.pendingLegacyClaims && account.pendingLegacyClaims.count > 0 && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-50 p-4 text-xs text-amber-950 dark:border-amber-400/35 dark:bg-amber-950/35 dark:text-amber-100">
            <div>
              <p className="font-bold">
                Pending Legacy Purchases Ready to Claim ({account.pendingLegacyClaims.count})
              </p>
              <p className="mt-0.5 opacity-90">
                Preserved entitlements:{' '}
                {account.pendingLegacyClaims.totalShards > 0
                  ? `${account.pendingLegacyClaims.totalShards.toLocaleString()} Maple Shards `
                  : ''}
                {account.pendingLegacyClaims.hasMaplePlus ? '· Maple+ ' : ''}
                {account.pendingLegacyClaims.cosmeticsCount > 0
                  ? `· ${account.pendingLegacyClaims.cosmeticsCount} cosmetic(s) `
                  : ''}
                {account.pendingLegacyClaims.betaAccess ? '· Beta Access' : ''}
              </p>
            </div>
            {account.linkedMinecraft?.ownershipVerifiedViaMicrosoft ? (
              <button
                type="button"
                disabled={claimBusy}
                onClick={() => {
                  setClaimBusy(true);
                  void claimLegacyEntitlements().then((res) => {
                    setClaimBusy(false);
                    setStatusBanner({
                      ok: res.ok,
                      text: res.ok
                        ? (res.message ?? 'Claimed legacy entitlements.')
                        : (res.error ?? 'Could not claim legacy entitlements.'),
                    });
                  });
                }}
                className="rounded-xl bg-[#E25303] px-3.5 py-2 font-semibold text-white hover:bg-[#C74602] disabled:opacity-60"
              >
                {claimBusy
                  ? 'Claiming...'
                  : `Claim to ${account.linkedMinecraft.currentUsername}`}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConnectionModal('minecraft')}
                className="rounded-xl bg-[#E25303] px-3.5 py-2 font-semibold text-white hover:bg-[#C74602]"
              >
                Connect Minecraft to Claim
              </button>
            )}
          </div>
        )}

        {/* Signed-In Player Header */}
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-900/10 bg-white/95 p-5 shadow-xs sm:flex-row sm:items-center dark:border-white/[0.12] dark:bg-[#19191D]/90">
          <div className="flex items-center gap-3.5">
            <AccountAvatar
              account={account}
              sizeClassName="h-14 w-14"
              roundedClassName="rounded-xl"
              textSizeClassName="text-xl"
              className="border border-[#E25303]/25 dark:border-white/15"
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <MapleAccountIcon
                  isMaplePlus={Boolean(account.maplePlus || account.maplePlusActive)}
                  primaryRoleId={account.primaryRole?.id}
                  iconColorHex={account.mapleIcon?.colorHex}
                  iconAssetPath={account.mapleIcon?.iconAssetPath}
                  source={account.mapleIcon?.source}
                  sizeClassName="h-6 w-6"
                />
                <h1 className="font-display text-xl font-extrabold text-slate-950 dark:text-white">
                  {account.linkedMinecraft
                    ? account.linkedMinecraft.currentUsername
                    : account.handle}
                </h1>
                {(account.maplePlus || account.maplePlusActive) && <MaplePlusGoldTag />}
                {account.equippedBadge && (
                  <EquippedBadgeEmblem
                    badge={account.equippedBadge}
                    sizeClassName="h-6 w-6"
                  />
                )}
                {account.linkedMinecraft && (
                  <span className="font-mono text-xs font-medium text-slate-500 dark:text-[#A5A09B]">
                    {account.handle}
                  </span>
                )}
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-[#A5A09B]">
                <span>{account.email ?? 'Microsoft Maple Account'}</span>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => navigateDashboard('shards')}
                  className="inline-flex items-center gap-1 font-mono font-semibold tabular-nums text-slate-950 hover:text-[#E25303] dark:text-white dark:hover:text-[#F09A5A]"
                >
                  <MapleShardIcon className="h-4 w-4" />
                  <span>{account.shardsBalance.toLocaleString()} Maple Shards</span>
                </button>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div ref={connectionsMenuRef} className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={connectionsMenuOpen}
                onClick={() => setConnectionsMenuOpen((prev) => !prev)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-900/12 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-slate-900/24 hover:bg-slate-50 dark:border-white/15 dark:bg-[#202024] dark:text-[#F5F3F1] dark:hover:border-white/28 dark:hover:bg-[#2A2A30]"
              >
                <Link2 className="h-3.5 w-3.5 text-slate-500 dark:text-[#A5A09B]" aria-hidden="true" />
                <span>Connections</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-slate-400 transition-transform duration-150 dark:text-[#A5A09B] ${
                    connectionsMenuOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {connectionsMenuOpen && (
                <div
                  role="menu"
                  aria-label="Profile connections"
                  className="absolute right-0 z-[80] mt-2 w-72 overflow-hidden rounded-2xl border border-white/75 bg-white/72 p-1.5 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_22px_54px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.92)] dark:border-white/[0.16] dark:bg-[#19191D]/76 dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)]"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setConnectionsMenuOpen(false);
                      setLinkFeedback(null);
                      setOauthSetupAlert(null);
                      setConnectionModal('minecraft');
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.09]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {account.linkedMinecraft ? (
                        <img
                          src={account.linkedMinecraft.skinPreviewUrl}
                          alt={account.linkedMinecraft.currentUsername}
                          className="h-8 w-8 shrink-0 rounded-lg border border-slate-900/10 bg-white [image-rendering:pixelated] dark:border-white/15"
                        />
                      ) : (
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-900/10 bg-white/80 dark:border-white/10 dark:bg-[#202024]">
                          <MicrosoftIcon className="h-4 w-4" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-[10.5px] font-medium text-slate-500 dark:text-[#A5A09B]">
                          Minecraft Java
                        </p>
                        <p className="truncate text-xs font-bold text-slate-950 dark:text-white">
                          {account.linkedMinecraft
                            ? account.linkedMinecraft.currentUsername
                            : 'Not connected'}
                        </p>
                      </div>
                    </div>
                    {account.linkedMinecraft ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-[#A5A09B]" />
                    )}
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setConnectionsMenuOpen(false);
                      setLinkFeedback(null);
                      setOauthSetupAlert(null);
                      setConnectionModal('discord');
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.09]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {account.linkedDiscord?.avatarUrl ? (
                        <img
                          src={account.linkedDiscord.avatarUrl}
                          alt={account.linkedDiscord.username}
                          className="h-8 w-8 shrink-0 rounded-full border border-slate-900/10 object-cover dark:border-white/15"
                        />
                      ) : (
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-900/10 bg-white/80 text-[#5865F2] dark:border-white/10 dark:bg-[#202024] dark:text-[#8B9EFF]">
                          <DiscordIcon className="h-4 w-4" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-[10.5px] font-medium text-slate-500 dark:text-[#A5A09B]">
                          Discord
                        </p>
                        <p className="truncate text-xs font-bold text-slate-950 dark:text-white">
                          {account.linkedDiscord
                            ? account.linkedDiscord.username
                            : 'Not connected'}
                        </p>
                      </div>
                    </div>
                    {account.linkedDiscord ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-[#A5A09B]" />
                    )}
                  </button>

                  <div className="my-1 border-t border-slate-900/[0.08] dark:border-white/[0.08]" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setConnectionsMenuOpen(false);
                      setSocialModalOpen(true);
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.09]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-900/10 bg-white/80 text-slate-700 dark:border-white/10 dark:bg-[#202024] dark:text-[#D2CCC6]">
                        <Share2 className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10.5px] font-medium text-slate-500 dark:text-[#A5A09B]">
                          Social Links
                        </p>
                        <p className="truncate text-xs font-bold tabular-nums text-slate-950 dark:text-white">
                          {socialCount === null
                            ? 'Manage links'
                            : socialCount === 0
                              ? 'Add profiles'
                              : `${socialCount} connected`}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-[#A5A09B]" />
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setConnectionsMenuOpen(false);
                      setBadgesModalOpen(true);
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.09]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-900/10 bg-white/80 text-slate-700 dark:border-white/10 dark:bg-[#202024] dark:text-[#D2CCC6]">
                        {account.equippedBadge ? (
                          <EquippedBadgeEmblem
                            badge={account.equippedBadge}
                            sizeClassName="h-5 w-5"
                          />
                        ) : (
                          <Award className="h-4 w-4" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10.5px] font-medium text-slate-500 dark:text-[#A5A09B]">
                          Player Badges
                        </p>
                        <p className="truncate text-xs font-bold tabular-nums text-slate-950 dark:text-white">
                          {account.equippedBadge
                            ? account.equippedBadge.name
                            : `${account.badges?.length ?? 0} unlocked`}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-[#A5A09B]" />
                  </button>
                </div>
              )}
            </div>

            {isStaff && (
              <button
                type="button"
                onClick={() => window.location.assign(getPanelAbsoluteUrl('/'))}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
              >
                <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Panel</span>
              </button>
            )}
          </div>
        </div>

        {/* Account Navigation + Subpages */}
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <aside className="lg:col-span-3">
            <nav
              aria-label="Account sections"
              className="flex flex-row gap-1 overflow-x-auto rounded-2xl border border-slate-900/10 bg-white/95 p-2 lg:flex-col dark:border-white/[0.12] dark:bg-[#19191D]/95"
            >
              {ACCOUNT_TABS.map((tab) => {
                const Icon = tab.icon;
                const isActive = tab.id === 'overview' ? !isSettingsTab : isSettingsTab;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setLinkFeedback(null);
                      setOauthSetupAlert(null);
                      setConnectionModal(null);
                      navigate('account', tab.id);
                    }}
                    aria-current={isActive ? 'page' : undefined}
                    className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition-colors ${
                      isActive
                        ? 'bg-[#E25303] text-white dark:bg-[#C65A24] dark:text-white'
                        : 'text-slate-600 hover:bg-[#FFF3EC] hover:text-slate-950 dark:text-[#D2CCC6] dark:hover:bg-[#202024] dark:hover:text-white'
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
            {!isSettingsTab && (
              <div className="space-y-6">
                <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-6 dark:border-white/[0.12] dark:bg-[#19191D]/90">
                  <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
                    Profile Details
                  </h2>
                  <dl className="mt-4 grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
                    <div>
                      <dt className="text-slate-500 dark:text-[#A5A09B]">Maple ID</dt>
                      <dd className="mt-1 flex items-center gap-2 font-mono font-semibold text-slate-950 dark:text-white">
                        <span>{account.mapleId ?? account.id}</span>
                        <button
                          type="button"
                          onClick={() => {
                            const idVal = account.mapleId ?? account.id;
                            void navigator.clipboard?.writeText(idVal);
                            setCopiedMapleId(true);
                            window.setTimeout(() => setCopiedMapleId(false), 1800);
                          }}
                          aria-label="Copy Maple ID"
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-900/10 bg-slate-50 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-white/10 dark:bg-[#202024] dark:text-[#A5A09B] dark:hover:bg-[#2A2A30] dark:hover:text-white"
                        >
                          {copiedMapleId ? (
                            <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                          ) : (
                            <Copy className="h-3 w-3" aria-hidden="true" />
                          )}
                        </button>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500 dark:text-[#A5A09B]">Username</dt>
                      <dd className="mt-1 font-mono font-semibold text-slate-950 dark:text-white">
                        {account.handle}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500 dark:text-[#A5A09B]">Member Since</dt>
                      <dd className="mt-1 font-mono text-slate-950 dark:text-white">
                        {new Date(account.createdAtIso).toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500 dark:text-[#A5A09B]">Sign-In Methods</dt>
                      <dd className="mt-1 font-semibold capitalize text-slate-950 dark:text-white">
                        {account.authProviders.map((p) => p.provider).join(', ') || 'Maple Auth'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500 dark:text-[#A5A09B]">Beta Access</dt>
                      <dd className="mt-1 font-mono uppercase text-slate-950 dark:text-white">
                        {account.betaAccess ? 'Beta Enabled' : 'Standard Access'}
                      </dd>
                    </div>
                  </dl>
                </div>



                {/* Partner Servers & Time-Limited Campaigns */}
                {partnerOverview && partnerOverview.servers.length > 0 && (
                  <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-6 dark:border-white/[0.12] dark:bg-[#19191D]/90">
                    <div className="flex items-center gap-2">
                      <Server className="h-4 w-4 text-[#E25303]" aria-hidden="true" />
                      <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
                        Partner Servers &amp; Badge Campaigns
                      </h2>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-[#A5A09B]">
                      Play on official Maple Partner Servers with your linked Minecraft account to
                      unlock time-limited partner badges.
                    </p>
                    <div className="mt-4 space-y-3">
                      {partnerOverview.servers.map((srv) => (
                        <div
                          key={srv.id}
                          className="rounded-xl border border-slate-900/10 bg-slate-50 p-4 text-xs dark:border-white/10 dark:bg-[#141416]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="font-bold text-slate-950 dark:text-white">{srv.name}</p>
                              <p className="font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                                {srv.minecraftAddress} · {srv.category}
                              </p>
                            </div>
                            {srv.playerStats && (
                              <span className="font-mono text-[11px] text-slate-700 dark:text-[#D2CCC6]">
                                {srv.playerStats.visitCount} visit(s)
                                {srv.playerStats.badgeGranted ? ' · Partner Badge Unlocked' : ''}
                              </span>
                            )}
                          </div>

                          {srv.campaigns.length > 0 && (
                            <div className="mt-3 space-y-2 border-t border-slate-900/10 pt-3 dark:border-white/10">
                              {srv.campaigns.map((camp) => {
                                const prog = srv.playerProgress?.find(
                                  (p) => p.campaignId === camp.id,
                                );
                                const requiredSec = camp.requiredPlaytimeMinutes * 60;
                                const trackedSec =
                                  camp.playtimeMode === 'continuous'
                                    ? (prog?.maxContinuousSeconds ?? 0)
                                    : (prog?.eligibleSecondsTotal ?? 0);
                                const pct = Math.min(
                                  100,
                                  requiredSec > 0 ? Math.round((trackedSec / requiredSec) * 100) : 0,
                                );
                                return (
                                  <div key={camp.id} className="space-y-1">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="font-semibold text-slate-900 dark:text-white">
                                        {camp.name} ({camp.status})
                                      </span>
                                      <span className="font-mono text-[11px] text-slate-600 dark:text-[#A5A09B]">
                                        {Math.floor(trackedSec / 60)}/{camp.requiredPlaytimeMinutes}m
                                        ({camp.playtimeMode}) · {prog?.separateVisitCount ?? 0}/
                                        {camp.minSeparateVisits} visits
                                      </span>
                                    </div>
                                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
                                      <div
                                        className="h-full rounded-full bg-[#E25303]"
                                        style={{width: `${pct}%`}}
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-6 dark:border-white/[0.12] dark:bg-[#19191D]/90">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
                        Punishment History
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-[#A5A09B]">
                        Linked across Discord, Maple Account, and Support Center.
                      </p>
                    </div>
                  </div>
                  {accountPunishments.length === 0 ? (
                    <div className="mt-4 flex items-center gap-3 rounded-xl border border-emerald-500/20 bg-emerald-50/70 px-4 py-3.5 text-xs text-emerald-800 dark:border-emerald-500/25 dark:bg-emerald-950/30 dark:text-emerald-200">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      <span>No punishments on record. Your account is in good standing.</span>
                    </div>
                  ) : (
                    <div className="mt-4 space-y-3">
                      {accountPunishments.map((pun) => {
                        const isSupportBlacklist = isSupportBlacklistPunishment(pun);
                        const eligibility = pun.appealEligibility;
                        const canAppeal =
                          !isSupportBlacklist &&
                          (eligibility ? eligibility.eligible : pun.status === 'active');
                        const openAppealCode = eligibility?.existingTicketCode ?? null;
                        const statusClass =
                          pun.status === 'active'
                            ? 'bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300'
                            : pun.status === 'expired'
                              ? 'bg-slate-200/80 text-slate-700 dark:bg-[#2A2A31] dark:text-[#D2CCC6]'
                              : pun.status === 'appealed'
                                ? 'bg-sky-100 text-sky-700 dark:bg-sky-950/70 dark:text-sky-300'
                                : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300';

                        return (
                          <div
                            key={pun.id}
                            className="rounded-xl border border-slate-900/10 bg-slate-50 p-4 text-xs dark:border-white/10 dark:bg-[#141416]"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono font-bold text-[#E25303] dark:text-[#F09A5A]">
                                    {pun.punishmentCode}
                                  </span>
                                  <span className="rounded bg-white px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700 dark:bg-[#202024] dark:text-[#D2CCC6]">
                                    {formatPunishmentPlatformLabel(pun.platform)}
                                  </span>
                                  <span className="font-semibold text-slate-950 dark:text-white">
                                    {PUNISHMENT_TYPE_LABELS[pun.punishmentType] ??
                                      formatPunishmentTypeLabel(pun.punishmentType)}
                                  </span>
                                  {pun.offenseNumber > 1 && (
                                    <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                      Offense #{pun.offenseNumber}
                                    </span>
                                  )}
                                  <span
                                    className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${statusClass}`}
                                  >
                                    {pun.status}
                                  </span>
                                </div>

                                <p className="mt-2 text-slate-700 dark:text-[#D2CCC6]">
                                  {pun.reasons.length > 0 ? pun.reasons.join(', ') : ''}
                                  {pun.reasons.length > 0 && pun.reasonText ? ' — ' : ''}
                                  {pun.reasonText || (pun.reasons.length === 0 ? 'No reason specified.' : '')}
                                </p>

                                <p className="mt-1.5 font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                                  Issued {new Date(pun.createdAtIso).toLocaleDateString()}
                                  {' · '}
                                  {pun.expiresAtIso
                                    ? `Expires ${new Date(pun.expiresAtIso).toLocaleDateString()}`
                                    : 'Permanent'}
                                  {pun.issuedByHandle
                                    ? ` · Issued by ${pun.issuedByHandle.replace(/^@+/, '')}`
                                    : ''}
                                  {pun.revokedReason ? ` · ${pun.revokedReason}` : ''}
                                </p>
                              </div>

                              <div className="shrink-0">
                                {isSupportBlacklist ? (
                                  <span className="inline-block text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                                    Cannot be appealed via Support
                                  </span>
                                ) : canAppeal ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      window.location.assign(
                                        getSupportAbsoluteUrl(
                                          buildPunishmentAppealUrlPath(pun.punishmentCode),
                                        ),
                                      )
                                    }
                                    className="rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
                                  >
                                    Appeal
                                  </button>
                                ) : openAppealCode ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      window.location.assign(
                                        getSupportAbsoluteUrl(
                                          `/requests/${encodeURIComponent(openAppealCode.replace(/^#/, ''))}`,
                                        ),
                                      )
                                    }
                                    className="rounded-lg border border-sky-500/35 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 transition-colors hover:bg-sky-100 dark:border-sky-500/35 dark:bg-sky-950/45 dark:text-sky-300 dark:hover:bg-sky-950/65"
                                  >
                                    View Appeal {openAppealCode}
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {isSettingsTab && (
              <div className="space-y-5">
                <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-5 sm:p-6 dark:border-white/[0.12] dark:bg-[#19191D]/90">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                      <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white">
                        Settings
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-[#A5A09B]">
                        Organized by category so you can find and update account options quickly.
                      </p>
                    </div>
                  </div>

                  <div
                    role="tablist"
                    aria-label="Settings categories"
                    className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-900/[0.08] pt-4 dark:border-white/[0.08]"
                  >
                    {(
                      [
                        {id: 'profile', label: 'Profile & Identity', icon: User},
                        {id: 'notifications', label: 'Notifications', icon: Bell},
                        {id: 'email_login', label: 'Email & Login', icon: Mail},
                        {id: 'security', label: 'Security & Sessions', icon: Shield},
                        {id: 'danger', label: 'Danger Zone', icon: AlertTriangle},
                      ] as const
                    ).map((cat) => {
                      const Icon = cat.icon;
                      const active = settingsCategory === cat.id;
                      const isDanger = cat.id === 'danger';
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setSettingsCategory(cat.id)}
                          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                            active
                              ? isDanger
                                ? 'bg-red-600 text-white shadow-xs dark:bg-red-500'
                                : 'bg-[#E25303] text-white shadow-xs dark:bg-white dark:text-black'
                              : isDanger
                                ? 'border border-red-500/20 bg-red-50/70 text-red-700 hover:bg-red-100/80 dark:border-red-500/25 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-950/50'
                                : 'border border-slate-900/10 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:bg-[#202024]'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{cat.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 1. Profile & Identity */}
                {settingsCategory === 'profile' && (
                  <section
                    aria-labelledby="settings-cat-profile"
                    className="space-y-5 rounded-2xl border border-slate-900/10 bg-white/95 p-5 sm:p-6 dark:border-white/[0.12] dark:bg-[#19191D]/90"
                  >
                    <header className="flex items-start gap-3 border-b border-slate-900/[0.08] pb-4 dark:border-white/[0.08]">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/20 dark:text-[#F09A5A]">
                        <User className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div>
                        <h3
                          id="settings-cat-profile"
                          className="font-display text-base font-bold text-slate-950 dark:text-white"
                        >
                          Profile &amp; Identity
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-[#A5A09B]">
                          Manage your Maple username{isStaff ? ' and staff directory display' : ''}.
                        </p>
                      </div>
                    </header>

                    <form onSubmit={(e) => void handleUpdateHandle(e)} className="space-y-3">
                      <label
                        htmlFor="update-handle"
                        className="block text-xs font-bold text-slate-800 dark:text-[#EFEAE4]"
                      >
                        Maple Username{' '}
                        <span className="font-normal text-slate-500 dark:text-[#A5A09B]">
                          (currently {account.handle})
                        </span>
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <input
                          id="update-handle"
                          type="text"
                          value={editHandle}
                          onChange={(e) => setEditHandle(e.target.value)}
                          placeholder="New Maple username"
                          className="w-full max-w-xs rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-slate-900/35 focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white dark:focus:border-white/35 dark:focus:bg-[#19191D]"
                        />
                        <button
                          type="submit"
                          disabled={!editHandle.trim()}
                          className="rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-black"
                        >
                          Save Username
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

                    <div className="border-t border-slate-900/[0.08] pt-5 dark:border-white/[0.08]">
                      <StaffCountryFlagCard />
                    </div>
                  </section>
                )}

                {/* 2. Notifications */}
                {settingsCategory === 'notifications' && (
                  <section
                    aria-labelledby="settings-cat-notifications"
                    className="space-y-4 rounded-2xl border border-slate-900/10 bg-white/95 p-5 sm:p-6 dark:border-white/[0.12] dark:bg-[#19191D]/90"
                  >
                    <header className="flex items-start gap-3 border-b border-slate-900/[0.08] pb-4 dark:border-white/[0.08]">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/20 dark:text-[#F09A5A]">
                        <Bell className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div>
                        <h3
                          id="settings-cat-notifications"
                          className="font-display text-base font-bold text-slate-950 dark:text-white"
                        >
                          Notifications
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-[#A5A09B]">
                          Control how you receive moderation and account alerts.
                        </p>
                      </div>
                    </header>

                    <div className="space-y-3">
                      <div>
                        <p className="text-xs font-bold text-slate-800 dark:text-[#EFEAE4]">
                          Punishment Notification Preferences
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                          Choose how you want to be notified if a moderation action is issued on your account.
                          Discord DM requires a linked Discord account
                          {account.linkedDiscord ? ' (connected)' : ' (not connected)'}; Email sends to{' '}
                          {account.email ? account.email : 'your account email (not set)'}.
                        </p>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {(
                          [
                            {
                              value: 'both',
                              title: 'Both Discord DM & Email',
                              desc: 'Receive notices via bot DM and Maple email.',
                            },
                            {
                              value: 'discord',
                              title: 'Discord DM Only',
                              desc: 'Only receive bot DMs on your linked Discord.',
                            },
                            {
                              value: 'email',
                              title: 'Email Only',
                              desc: 'Only receive moderation notices by email.',
                            },
                            {
                              value: 'none',
                              title: 'Off',
                              desc: 'Do not send DM or email notifications.',
                            },
                          ] as const
                        ).map((option) => {
                          const active = notifyPref === option.value;
                          return (
                            <button
                              key={option.value}
                              type="button"
                              disabled={notifySaving}
                              onClick={() => void handleSaveNotifyPref(option.value)}
                              className={`rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                                active
                                  ? 'border-[#E25303] bg-[#FFF3EC] text-slate-950 dark:border-[#F09A5A] dark:bg-[#2E1406] dark:text-white'
                                  : 'border-slate-900/12 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:bg-[#202024]'
                              }`}
                            >
                              <p className="text-xs font-bold">{option.title}</p>
                              <p className="mt-0.5 text-[11px] opacity-80">{option.desc}</p>
                            </button>
                          );
                        })}
                      </div>
                      {notifyFeedback && (
                        <p
                          className={`text-xs ${
                            notifyFeedback.ok
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {notifyFeedback.text}
                        </p>
                      )}
                    </div>
                  </section>
                )}

                {/* 3. Email & Login */}
                {settingsCategory === 'email_login' && (
                  <section
                    aria-labelledby="settings-cat-email-login"
                    className="space-y-5 rounded-2xl border border-slate-900/10 bg-white/95 p-5 sm:p-6 dark:border-white/[0.12] dark:bg-[#19191D]/90"
                  >
                    <header className="flex items-start gap-3 border-b border-slate-900/[0.08] pb-4 dark:border-white/[0.08]">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/20 dark:text-[#F09A5A]">
                        <Mail className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div>
                        <h3
                          id="settings-cat-email-login"
                          className="font-display text-base font-bold text-slate-950 dark:text-white"
                        >
                          Email &amp; Login
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-[#A5A09B]">
                          Update your email address and password credentials.
                        </p>
                      </div>
                    </header>

                    <form onSubmit={(e) => void handleEmailChangeSubmit(e)} className="space-y-3">
                      <p className="flex items-center gap-1.5 text-xs font-bold text-slate-950 dark:text-white">
                        <Mail className="h-3.5 w-3.5 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
                        <span>Change Account Email</span>
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                        Current email:{' '}
                        <span className="font-semibold text-slate-800 dark:text-white">
                          {account.email ?? 'None attached'}
                        </span>
                        {account.email && (
                          <span className="ml-1.5 opacity-80">
                            ({account.emailVerified ? 'verified' : 'unverified'})
                          </span>
                        )}
                        . Changing your email resets verification and sends a link to the new address.
                      </p>
                      <input
                        type="email"
                        required
                        value={newEmailInput}
                        onChange={(e) => setNewEmailInput(e.target.value)}
                        placeholder="New email address"
                        className="block w-full max-w-sm rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                      />
                      {hasEmailAuth && (
                        <input
                          type="password"
                          required
                          value={emailCurPasswordInput}
                          onChange={(e) => setEmailCurPasswordInput(e.target.value)}
                          placeholder="Current password to confirm"
                          className="block w-full max-w-sm rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                        />
                      )}
                      <button
                        type="submit"
                        disabled={emailBusy || !newEmailInput.trim()}
                        className="rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
                      >
                        {emailBusy ? 'Updating Email...' : 'Update Email'}
                      </button>
                      {emailFeedback && (
                        <p
                          className={`text-xs ${
                            emailFeedback.ok
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {emailFeedback.text}
                        </p>
                      )}
                    </form>

                    <form
                      onSubmit={(e) => void handlePasswordChangeSubmit(e)}
                      className="space-y-3 border-t border-slate-900/[0.08] pt-5 dark:border-white/[0.08]"
                    >
                      <p className="flex items-center gap-1.5 text-xs font-bold text-slate-950 dark:text-white">
                        <Lock className="h-3.5 w-3.5 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
                        <span>{hasEmailAuth ? 'Change Account Password' : 'Add Email & Password Login'}</span>
                      </p>

                      {!hasEmailAuth && (
                        <input
                          type="email"
                          required
                          value={linkEmailInput}
                          onChange={(e) => setLinkEmailInput(e.target.value)}
                          placeholder="Email address to attach"
                          className="block w-full max-w-sm rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                        />
                      )}
                      {hasEmailAuth && (
                        <input
                          type="password"
                          required
                          value={curPasswordInput}
                          onChange={(e) => setCurPasswordInput(e.target.value)}
                          placeholder="Current password"
                          className="block w-full max-w-sm rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                        />
                      )}
                      <div>
                        <input
                          type="password"
                          required
                          value={newPasswordInput}
                          onChange={(e) => setNewPasswordInput(e.target.value)}
                          placeholder="New password (8+ chars + special character)"
                          className="block w-full max-w-sm rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                        />
                        <PasswordPolicyChecklist password={newPasswordInput} />
                      </div>
                      <button
                        type="submit"
                        className="rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-white dark:text-black"
                      >
                        {hasEmailAuth ? 'Update Password' : 'Save Email & Password'}
                      </button>
                      {passwordFeedback && (
                        <p
                          className={`text-xs ${
                            passwordFeedback.ok
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {passwordFeedback.text}
                        </p>
                      )}
                    </form>
                  </section>
                )}

                {/* 4. Security & Sessions */}
                {settingsCategory === 'security' && (
                  <section
                    aria-labelledby="settings-cat-security"
                    className="space-y-4 rounded-2xl border border-slate-900/10 bg-white/95 p-5 sm:p-6 dark:border-white/[0.12] dark:bg-[#19191D]/90"
                  >
                    <header className="flex items-start gap-3 border-b border-slate-900/[0.08] pb-4 dark:border-white/[0.08]">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/20 dark:text-[#F09A5A]">
                        <Shield className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div>
                        <h3
                          id="settings-cat-security"
                          className="font-display text-base font-bold text-slate-950 dark:text-white"
                        >
                          Security &amp; Sessions
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-[#A5A09B]">
                          Review your sign-in providers and manage active sessions across devices.
                        </p>
                      </div>
                    </header>

                    <div className="text-xs text-slate-600 dark:text-[#A5A09B]">
                      <p className="font-bold text-slate-950 dark:text-white">
                        Active Sign-In Methods
                      </p>
                      <ul className="mt-2.5 divide-y divide-slate-900/[0.06] rounded-xl border border-slate-900/[0.08] bg-slate-50/70 dark:divide-white/[0.08] dark:border-white/[0.08] dark:bg-[#141416]">
                        {account.authProviders.map((p) => (
                          <li
                            key={p.provider}
                            className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                          >
                            <div className="min-w-0">
                              <span className="font-semibold text-slate-900 capitalize dark:text-white">
                                {p.provider}
                              </span>
                              <span className="ml-2 truncate text-[11px] text-slate-500 dark:text-[#A5A09B]">
                                {p.providerSubjectLabel}
                              </span>
                            </div>
                            <span
                              className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                                p.verified
                                  ? 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                                  : 'bg-amber-500/12 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                              }`}
                            >
                              {p.verified ? 'Verified' : 'Unverified'}
                            </span>
                          </li>
                        ))}
                      </ul>

                      <div className="mt-4 flex flex-wrap gap-2">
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
                          className="rounded-xl border border-slate-900/12 bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-200 dark:hover:bg-[#2A2A31] dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6]"
                        >
                          Sign Out All Other Sessions
                        </button>

                        {isStaff && (
                          <button
                            type="button"
                            onClick={() => window.location.assign(getPanelAbsoluteUrl('/'))}
                            className="rounded-xl border border-slate-900/12 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:hover:bg-[#1F1F25] dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                          >
                            Open Panel
                          </button>
                        )}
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
                  </section>
                )}

                {/* 5. Danger Zone */}
                {settingsCategory === 'danger' && (
                  <section
                    aria-labelledby="settings-cat-danger"
                    className="rounded-2xl border border-red-500/25 bg-red-50/75 p-5 sm:p-6 dark:border-red-500/30 dark:bg-red-950/25"
                  >
                    <header className="flex items-start gap-3 border-b border-red-500/20 pb-4 dark:border-red-500/20">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-500/15 text-red-700 dark:bg-red-500/20 dark:text-red-300">
                        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div>
                        <h3
                          id="settings-cat-danger"
                          className="font-display text-base font-bold text-red-800 dark:text-red-200"
                        >
                          Danger Zone
                        </h3>
                        <p className="mt-0.5 text-xs text-red-900/75 dark:text-red-200/75">
                          Irreversible account actions. Proceed with caution.
                        </p>
                      </div>
                    </header>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-red-700 dark:text-red-300">
                          Delete Maple Account
                        </p>
                        <p className="mt-1 text-[11px] leading-relaxed text-red-900/80 dark:text-red-200/80">
                          Permanently removes your Maple Account, active sessions, linked Discord and
                          Minecraft identities, and Maple Shards balance. This cannot be undone.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteConfirmInput('');
                          setDeleteCurPasswordInput('');
                          setDeleteError(null);
                          setDeleteModalOpen(true);
                        }}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 dark:bg-red-500 dark:hover:bg-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Delete Account</span>
                      </button>
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {deleteModalOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-xs dark:bg-black/45"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deleteBusy) {
              setDeleteModalOpen(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-own-account-title"
            className="w-full max-w-md rounded-2xl border border-red-500/40 bg-white/58 p-6 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_22px_54px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.92)] dark:border-red-400/40 dark:bg-[#19191D]/62 dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300">
                  <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h3
                    id="delete-own-account-title"
                    className="font-display text-base font-extrabold text-slate-950 dark:text-white"
                  >
                    Delete Account Permanently
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                    {account.handle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={deleteBusy}
                aria-label="Close delete account dialog"
                onClick={() => setDeleteModalOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:text-[#A5A09B] dark:hover:bg-[#202024]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <p className="mt-4 rounded-xl border border-red-500/25 bg-red-50/80 p-3 text-xs leading-relaxed text-red-900 dark:border-red-400/25 dark:bg-red-950/40 dark:text-red-200">
              All linked profiles, active sessions, Maple+ status, and Maple Shards balance
              for <strong>{account.handle}</strong> will be permanently deleted.
            </p>

            <form onSubmit={(e) => void handleDeleteOwnAccountSubmit(e)} className="mt-4 space-y-3">
              {hasEmailAuth && (
                <div>
                  <label
                    htmlFor="delete-own-password"
                    className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
                  >
                    Current Password
                  </label>
                  <input
                    id="delete-own-password"
                    type="password"
                    required
                    value={deleteCurPasswordInput}
                    onChange={(e) => setDeleteCurPasswordInput(e.target.value)}
                    placeholder="Enter your current password"
                    className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-red-500 focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="delete-own-confirm"
                  className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
                >
                  Type <span className="font-mono font-bold text-red-600 dark:text-red-300">DELETE</span> to confirm
                </label>
                <input
                  id="delete-own-confirm"
                  type="text"
                  required
                  value={deleteConfirmInput}
                  onChange={(e) => setDeleteConfirmInput(e.target.value)}
                  placeholder="DELETE"
                  className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 focus:border-red-500 focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
                />
              </div>

              {deleteError && (
                <p className="text-xs font-medium text-red-600 dark:text-red-400">{deleteError}</p>
              )}

              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={deleteBusy}
                  onClick={() => setDeleteModalOpen(false)}
                  className="rounded-xl border border-slate-900/15 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#2A2A31] dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={deleteBusy || deleteConfirmInput.trim() !== 'DELETE'}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 dark:bg-red-500 dark:hover:bg-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{deleteBusy ? 'Deleting...' : 'Permanently Delete Account'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {connectionModal === 'minecraft' && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-xs dark:bg-black/45"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeConnectionModal();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="minecraft-connection-modal-title"
            className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/75 bg-white/58 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_22px_54px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.92)] dark:border-white/[0.16] dark:bg-[#19191D]/62 dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)]"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-900/[0.08] px-6 py-4 dark:border-white/[0.1]">
              <div>
                <h2
                  id="minecraft-connection-modal-title"
                  className="font-display text-lg font-bold text-slate-950 dark:text-white"
                >
                  Minecraft Java Connection
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-[#A5A09B]">
                  Verified through Microsoft OAuth → Xbox Live → Minecraft Services.
                </p>
              </div>
              <button
                type="button"
                onClick={closeConnectionModal}
                aria-label="Close Minecraft connection popup"
                className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-[#A5A09B] dark:hover:bg-white/10 dark:hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="max-w-md text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                  Your Minecraft head takes top priority as your Maple profile avatar.
                </p>
                {!account.linkedMinecraft ? (
                  <button
                    type="button"
                    disabled={isBusyOAuth !== null}
                    onClick={() => void handleOAuthTrigger('microsoft', 'link')}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60 dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
                  >
                    <MicrosoftIcon className="h-4 w-4 shrink-0" />
                    <span>
                      {isBusyOAuth === 'microsoft'
                        ? 'Verifying...'
                        : 'Connect Microsoft / Minecraft'}
                    </span>
                  </button>
                ) : (
                  hasEmailAuth && (
                    <button
                      type="button"
                      onClick={() =>
                        void unlinkMinecraft().then((res) =>
                          setLinkFeedback({
                            ok: res.ok,
                            text: res.ok
                              ? (res.message ?? 'Minecraft disconnected.')
                              : (res.error ?? 'Failed to disconnect Minecraft.'),
                          }),
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-300"
                    >
                      <Unlink className="h-3.5 w-3.5" />
                      <span>Disconnect Microsoft</span>
                    </button>
                  )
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
                          Verified
                        </span>
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-600 dark:text-[#A5A09B]">
                        UUID: {account.linkedMinecraft.minecraftUuid} · Model:{' '}
                        {account.linkedMinecraft.skinVariant}
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-900/[0.08] bg-white/45 p-4 text-xs dark:border-white/[0.1] dark:bg-white/[0.05]">
                  <p className="font-bold text-slate-950 dark:text-white">
                    Status: Minecraft Java Not Verified
                  </p>
                  <p className="mt-1 text-slate-600 dark:text-[#A5A09B]">
                    Click Connect Microsoft / Minecraft above to verify Java Edition ownership.
                  </p>
                </div>
              )}

              <div className="rounded-xl border border-slate-900/[0.08] bg-white/45 p-4 dark:border-white/[0.1] dark:bg-white/[0.05]">
                <p className="text-xs font-bold text-slate-950 dark:text-white">
                  Public Mojang Profile Preview (Read-Only)
                </p>
                <form onSubmit={handleMinecraftLookup} className="mt-3 flex gap-2">
                  <input
                    type="text"
                    value={mcLookupInput}
                    onChange={(e) => setMcLookupInput(e.target.value)}
                    placeholder="Enter Minecraft Java username..."
                    className="w-full rounded-xl border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                  />
                  <button
                    type="submit"
                    disabled={mcLookupLoading || !mcLookupInput.trim()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-900/12 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 dark:border-white/15 dark:bg-[#202024] dark:text-white"
                  >
                    <Search className="h-3.5 w-3.5" />
                    <span>{mcLookupLoading ? 'Looking up...' : 'Lookup'}</span>
                  </button>
                </form>
                {mcLookupError && (
                  <p className="mt-2 text-xs text-red-600 dark:text-red-400">{mcLookupError}</p>
                )}
                {mcLookupResult && (
                  <div className="mt-3 flex items-center gap-3 rounded-lg border border-slate-900/10 bg-white p-3 dark:border-white/10 dark:bg-[#0D0D0F]">
                    <img
                      src={mcLookupResult.skinUrl}
                      alt={mcLookupResult.username}
                      className="h-10 w-10 rounded [image-rendering:pixelated]"
                    />
                    <div>
                      <p className="text-xs font-bold text-slate-950 dark:text-white">
                        {mcLookupResult.username}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                        UUID: {mcLookupResult.uuid}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {connectionModal === 'discord' && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-xs dark:bg-black/45"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeConnectionModal();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="discord-connection-modal-title"
            className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/75 bg-white/58 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_22px_54px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.92)] dark:border-white/[0.16] dark:bg-[#19191D]/62 dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)]"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-900/[0.08] px-6 py-4 dark:border-white/[0.1]">
              <div>
                <h2
                  id="discord-connection-modal-title"
                  className="font-display text-lg font-bold text-slate-950 dark:text-white"
                >
                  Discord Connection
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-[#A5A09B]">
                  Connect your Discord account to sync server roles and join the Maple Discord.
                </p>
              </div>
              <button
                type="button"
                onClick={closeConnectionModal}
                aria-label="Close Discord connection popup"
                className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-[#A5A09B] dark:hover:bg-white/10 dark:hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="max-w-md text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                  Link via OAuth or generate a 10-minute verification code for the Maple Bot.
                </p>
                {!account.linkedDiscord ? (
                  <button
                    type="button"
                    disabled={isBusyOAuth !== null}
                    onClick={() => void handleOAuthTrigger('discord', 'link')}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#5865F2] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#4752C4] disabled:opacity-60"
                  >
                    <DiscordIcon className="h-4 w-4" />
                    <span>
                      {isBusyOAuth === 'discord'
                        ? 'Connecting...'
                        : 'Link Discord & Join Server'}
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
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-500/35 dark:bg-red-950/45 dark:text-red-300"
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
                      ? 'border-emerald-500/30 bg-emerald-50 text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-950/45 dark:text-emerald-200'
                      : 'border-red-500/30 bg-red-50 text-red-700 dark:border-red-500/35 dark:bg-red-950/45 dark:text-red-300'
                  }`}
                >
                  {linkFeedback.text}
                </div>
              )}

              {oauthSetupAlert?.provider === 'discord' && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-400/30 dark:bg-amber-950/45 dark:text-amber-100">
                  <p className="font-bold">Discord OAuth setup checklist:</p>
                  <ul className="mt-2 space-y-1 font-mono text-[11px]">
                    <li>• Env vars: {oauthSetupAlert.requiredEnv.join(', ')}</li>
                    <li>• Callback URI: {oauthSetupAlert.redirectUri}</li>
                  </ul>
                </div>
              )}

              {account.linkedDiscord ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-500/25 bg-emerald-50/80 p-4 dark:border-emerald-400/30 dark:bg-emerald-950/35">
                    <div className="flex items-center gap-3.5">
                      {account.linkedDiscord.avatarUrl && (
                        <img
                          src={account.linkedDiscord.avatarUrl}
                          alt={account.linkedDiscord.username}
                          className="h-12 w-12 rounded-full border border-[#5865F2]/40 object-cover"
                        />
                      )}
                      <div>
                        <p className="text-[11px] font-semibold tracking-wide text-emerald-700 uppercase dark:text-emerald-300">
                          Linked Account Status: Connected
                        </p>
                        <p className="mt-0.5 flex items-center gap-1.5 text-sm font-bold text-slate-950 dark:text-white">
                          <span>{account.linkedDiscord.globalName}</span>
                          <span className="text-xs font-normal text-slate-500 dark:text-[#A5A09B]">
                            ({account.linkedDiscord.username})
                          </span>
                          <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-600 dark:text-[#A5A09B]">
                          Discord ID: {account.linkedDiscord.discordUserId}
                        </p>
                      </div>
                    </div>
                  </div>

                  {(() => {
                    const joinStatus = account.linkedDiscord.guildJoinStatus;
                    if (joinStatus === 'joined') {
                      return (
                        <div className="rounded-xl border border-emerald-500/30 bg-emerald-50/70 p-4 dark:border-emerald-400/30 dark:bg-emerald-950/30">
                          <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                            <CheckCircle2 className="h-4 w-4 shrink-0" />
                            <span>Server Status: Joined successfully.</span>
                          </p>
                          <p className="mt-1 text-xs text-emerald-900/80 dark:text-emerald-100/80">
                            Your Discord account was added to the official Maple Discord server.
                          </p>
                        </div>
                      );
                    }
                    if (joinStatus === 'already_member') {
                      return (
                        <div className="rounded-xl border border-slate-900/10 bg-[#FFF8F4] p-4 dark:border-white/10 dark:bg-[#141416]">
                          <p className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            <span>Server Status: Already a member.</span>
                          </p>
                          <p className="mt-1 text-xs text-slate-600 dark:text-[#A5A09B]">
                            Your linked Discord account is already inside the official Maple Discord server.
                          </p>
                        </div>
                      );
                    }
                    if (joinStatus === 'failed') {
                      return (
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-50/80 p-4 dark:border-rose-400/35 dark:bg-rose-950/35">
                          <div className="max-w-md">
                            <p className="flex items-center gap-1.5 text-xs font-bold text-rose-800 dark:text-rose-300">
                              <AlertTriangle className="h-4 w-4 shrink-0" />
                              <span>Server Status: Join failed — retry available.</span>
                            </p>
                            <p className="mt-1 text-xs text-rose-900/85 dark:text-rose-100/85">
                              {account.linkedDiscord.guildJoinError ||
                                'Your Discord profile is linked, but automatic server joining did not complete.'}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={isBusyOAuth !== null}
                            onClick={() => void handleOAuthTrigger('discord', 'link')}
                            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-700 disabled:opacity-60"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            <span>{isBusyOAuth === 'discord' ? 'Retrying...' : 'Retry Join'}</span>
                          </button>
                        </div>
                      );
                    }
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-50/80 p-4 dark:border-amber-400/30 dark:bg-[#24130A]">
                        <div className="max-w-md">
                          <p className="flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                            <UserPlus className="h-4 w-4 shrink-0" />
                            <span>Server Status: Authorization required.</span>
                          </p>
                          <p className="mt-1 text-xs text-amber-900/85 dark:text-amber-100/85">
                            Authorize permission to automatically add you to the official Maple Discord server.
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={isBusyOAuth !== null}
                          onClick={() => void handleOAuthTrigger('discord', 'link')}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#5865F2] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#4752C4] disabled:opacity-60"
                        >
                          <DiscordIcon className="h-3.5 w-3.5" />
                          <span>
                            {isBusyOAuth === 'discord'
                              ? 'Authorizing...'
                              : 'Authorize & Join Server'}
                          </span>
                        </button>
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-xl border border-slate-900/[0.08] bg-white/45 p-4 text-xs text-slate-600 dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-[#A5A09B]">
                    <p className="font-bold text-slate-950 dark:text-white">
                      Linked Account Status: Not Connected
                    </p>
                    <p className="mt-1">
                      {capabilities.discordOAuthConfigured
                        ? 'Click Link Discord & Join Server above to connect your Discord account.'
                        : 'Generate a one-time link code below to connect your Discord account.'}
                    </p>
                  </div>
                </div>
              )}

              {!account.linkedDiscord && (
                <div className="rounded-xl border border-slate-900/[0.08] bg-white/45 p-4 dark:border-white/[0.1] dark:bg-white/[0.05]">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-slate-950 dark:text-white">
                        Link with a Discord Code
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                        Generate a 10-minute code and run{' '}
                        <code className="font-mono font-semibold">/link code:&lt;code&gt;</code> in Discord.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={discordCodeBusy}
                      onClick={() => void handleGenerateDiscordCode()}
                      className="rounded-xl border border-[#5865F2]/40 bg-white px-3.5 py-2 text-xs font-semibold text-[#4752C4] hover:bg-[#5865F2] hover:text-white dark:bg-[#19191D] dark:text-white"
                    >
                      {discordCodeBusy ? 'Generating...' : 'Generate Link Code'}
                    </button>
                  </div>

                  {discordCode && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-900/10 bg-white px-3.5 py-2.5 dark:border-white/15 dark:bg-[#0D0D0F]">
                      <div>
                        <p className="font-mono text-base font-extrabold tracking-wider text-[#E25303] dark:text-[#F09A5A]">
                          {discordCode.code}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                          Expires at {new Date(discordCode.expiresAtIso).toLocaleTimeString()} · Waiting for{' '}
                          <code className="font-mono">/link code:{discordCode.code}</code> in Discord
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(discordCode.code);
                            setDiscordCodeCopied('code');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:hover:bg-white/[0.08] dark:border-white/15 dark:text-white"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>{discordCodeCopied === 'code' ? 'Copied!' : 'Copy code'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(`/link code:${discordCode.code}`);
                            setDiscordCodeCopied('command');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:hover:bg-white/[0.08] dark:border-white/15 dark:text-white"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>{discordCodeCopied === 'command' ? 'Copied!' : 'Copy /link command'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <SocialLinksModal
        open={socialModalOpen}
        onClose={() => setSocialModalOpen(false)}
        onOpenDiscordConnection={() => {
          setSocialModalOpen(false);
          setConnectionModal('discord');
        }}
        onLinksUpdated={setSocialCount}
      />

      <ProfileBadgesModal
        open={badgesModalOpen}
        onClose={() => setBadgesModalOpen(false)}
        onError={(text) => setStatusBanner({ok: false, text})}
      />
    </section>
  );
}
