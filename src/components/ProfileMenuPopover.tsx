import {
  ArrowLeftRight,
  BellOff,
  LayoutGrid,
  LifeBuoy,
  Link2,
  LogIn,
  LogOut,
  Settings,
  ShoppingBag,
  SmilePlus,
  User,
} from 'lucide-react';
import {
  type CSSProperties,
  type RefObject,
  useLayoutEffect,
  useState,
} from 'react';
import {createPortal} from 'react-dom';
import {usePlatform} from '../context/PlatformContext';
import {
  PRESENCE_OPTIONS,
  RESOLVED_PRESENCE_META,
  usePlayerPresence,
} from '../lib/presence';
import type {AccountSubPage, DashboardTab} from '../lib/router';
import {
  getMainSiteAbsoluteUrl,
  getPanelAccountSignInUrl,
  getStoreAbsoluteUrl,
  getStoreAccountSignInUrl,
  getSupportAbsoluteUrl,
  getSupportAccountSignInUrl,
} from '../lib/surface';
import {AccountAvatar} from './AccountAvatar';
import {EquippedBadgeEmblem, MapleAccountIcon} from './MaplePlusBadge';
import {MapleShardIcon} from './MapleShardIcon';

interface ProfileMenuPopoverProps {
  onClose: () => void;
  /** 'down' drops below top bar buttons; 'up' floats above the mobile drawer bottom bar. */
  placement?: 'down' | 'up';
  /** Trigger element ref used to portal the popover to document.body for true backdrop blur. */
  anchorRef?: RefObject<HTMLElement | null>;
  /** Optional class override for positioning. */
  className?: string;
}

const POPOVER_WIDTH = 282;
const VIEWPORT_MARGIN = 12;

export function ProfileMenuPopover({
  onClose,
  placement = 'down',
  anchorRef,
  className = '',
}: ProfileMenuPopoverProps) {
  const {
    account,
    pendingTradeCount,
    isStoreSurface,
    isPanelSurface,
    isSupportSurface,
    navigate,
    navigateDashboard,
    openCustomStatusModal,
    signOut,
  } = usePlatform();

  const [portalStyle, setPortalStyle] = useState<CSSProperties | null>(null);
  const {preference: presencePref, status: presenceStatus, setPreference: setPresencePref} =
    usePlayerPresence(Boolean(account));
  const isUp = placement === 'up';
  const isExternalSubdomain = isStoreSurface || isPanelSurface || isSupportSurface;
  const isMaplePlusSubscriber = Boolean(account?.maplePlus || account?.maplePlusActive);
  const displayUsername = account
    ? account.linkedMinecraft?.currentUsername ??
      account.linkedDiscord?.globalName ??
      account.handle
    : null;

  useLayoutEffect(() => {
    if (!anchorRef) return;

    const updatePosition = () => {
      const el = anchorRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const right = Math.max(VIEWPORT_MARGIN, window.innerWidth - rect.right);

      if (isUp) {
        setPortalStyle({
          position: 'fixed',
          bottom: Math.max(VIEWPORT_MARGIN, window.innerHeight - rect.top + 10),
          right,
          width: POPOVER_WIDTH,
        });
      } else {
        setPortalStyle({
          position: 'fixed',
          top: rect.bottom + 12,
          right,
          width: POPOVER_WIDTH,
        });
      }
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [anchorRef, isUp]);

  const goToAccountTab = (tab: AccountSubPage) => {
    onClose();
    if (isExternalSubdomain) {
      const target = tab === 'overview' ? '/account' : `/account/${tab}`;
      window.location.assign(getMainSiteAbsoluteUrl(target));
      return;
    }
    navigate('account', tab);
  };

  const goToDashboardTab = (tab: DashboardTab) => {
    onClose();
    if (isExternalSubdomain) {
      window.location.assign(getMainSiteAbsoluteUrl(`/dashboard/${tab}`));
      return;
    }
    navigateDashboard(tab);
  };

  const goToSignIn = () => {
    onClose();
    const returnPath =
      typeof window !== 'undefined'
        ? `${window.location.pathname}${window.location.search}`
        : '/';
    if (isStoreSurface) {
      window.location.assign(getStoreAccountSignInUrl(returnPath));
      return;
    }
    if (isSupportSurface) {
      window.location.assign(getSupportAccountSignInUrl(returnPath));
      return;
    }
    if (isPanelSurface) {
      window.location.assign(getPanelAccountSignInUrl(returnPath));
      return;
    }
    navigate('account', 'overview');
  };

  const goToShards = () => {
    onClose();
    window.location.assign(getStoreAbsoluteUrl('/shards'));
  };

  const goToStore = () => {
    onClose();
    window.location.assign(getStoreAbsoluteUrl('/'));
  };

  const goToSupport = () => {
    onClose();
    window.location.assign(getSupportAbsoluteUrl('/'));
  };

  const handleSwitchAccount = async () => {
    onClose();
    await signOut();
    if (isExternalSubdomain) {
      window.location.assign(getMainSiteAbsoluteUrl('/account'));
      return;
    }
    navigate('account', 'overview');
  };

  const handleLogout = async () => {
    onClose();
    await signOut();
  };

  const positionClass = isUp
    ? 'right-0 bottom-[calc(100%+0.625rem)]'
    : 'right-0 top-[calc(100%+0.625rem)]';

  const rowClass = `group flex w-full items-center gap-3 rounded-xl text-left font-medium text-slate-900 transition-colors hover:bg-[#E25303]/[0.1] hover:text-[#C74602] dark:text-[#F5F3F1] dark:hover:bg-white/[0.1] dark:hover:text-[#F09A5A] ${
    isUp ? 'px-3 py-2 text-[13.5px]' : 'px-3 py-2.5 text-[14px]'
  }`;

  const iconClass =
    'h-[18px] w-[18px] shrink-0 text-slate-600 transition-colors group-hover:text-[#E25303] dark:text-[#B5AEA8] dark:group-hover:text-[#F09A5A]';

  const glassSurfaceClass = `${
    isUp ? 'maple-popover-in-up' : 'maple-popover-in'
  } overflow-hidden rounded-2xl border border-white/75 bg-white/58 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_22px_54px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.92)] dark:border-white/[0.16] dark:bg-[#19191D]/62 dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)]`;

  const content = (
    <div
      role="menu"
      aria-label="Account menu"
      data-maple-popover="true"
      style={
        anchorRef
          ? (portalStyle ?? {visibility: 'hidden', position: 'fixed', top: 0, right: 0})
          : undefined
      }
      className={`${
        anchorRef ? 'z-[90]' : `absolute z-[65] w-[282px] ${positionClass}`
      } ${isUp ? 'p-1.5' : 'p-2'} ${glassSurfaceClass} ${className}`}
    >
      {account ? (
        <>
          {/* Compact identity summary */}
          <div className="mb-1.5 flex items-center gap-2.5 rounded-xl bg-white/50 px-2.5 py-2 dark:bg-white/[0.06]">
            <AccountAvatar
              account={account}
              sizeClassName="h-9 w-9"
              roundedClassName="rounded-lg"
              textSizeClassName="text-sm"
              showOnlineDot
              customStatusColorHex={isMaplePlusSubscriber ? account.customStatus?.colorHex : null}
              customStatusLabel={isMaplePlusSubscriber ? account.customStatus?.label : null}
              muteNotifications={Boolean(isMaplePlusSubscriber && account.customStatus?.muteNotifications)}
            />
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-1.5">
                <MapleAccountIcon
                  isMaplePlus={isMaplePlusSubscriber}
                  primaryRoleId={account.primaryRole?.id}
                  iconColorHex={account.mapleIcon?.colorHex}
                  iconAssetPath={account.mapleIcon?.iconAssetPath}
                  source={account.mapleIcon?.source}
                  sizeClassName="h-5 w-5"
                />
                <span className="truncate text-[13.5px] font-bold text-slate-950 dark:text-white">
                  {displayUsername}
                </span>
                {account.equippedBadge && (
                  <EquippedBadgeEmblem badge={account.equippedBadge} sizeClassName="h-4 w-4" />
                )}
              </div>
              <button
                type="button"
                onClick={goToShards}
                className="mt-0.5 inline-flex items-center gap-1 text-[11.5px] font-semibold text-slate-700 transition-colors hover:text-[#C74602] dark:text-[#C7C1BC] dark:hover:text-[#F09A5A]"
              >
                <MapleShardIcon className="h-3.5 w-3.5" />
                <span className="tabular-nums">{account.shardsBalance.toLocaleString()} Shards</span>
              </button>
            </div>
          </div>

          {/* Adjustable Presence Status Selector (Auto / Online / Away / DND / Offline) */}
          <div className="mb-1.5 rounded-xl bg-white/40 p-1.5 dark:bg-white/[0.04]">
            <div className="mb-1 flex items-center justify-between px-1">
              <span className="text-[10px] font-bold tracking-wider text-slate-500 uppercase dark:text-[#A5A09B]">
                Status
              </span>
              <span className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-slate-700 dark:text-[#DCD6D0]">
                <span
                  aria-hidden="true"
                  className={`flex h-2 w-2 items-center justify-center rounded-full ${RESOLVED_PRESENCE_META[presenceStatus].dotClass}`}
                >
                  {presenceStatus === 'dnd' && (
                    <span className="h-[1.5px] w-[5px] rounded-full bg-white" />
                  )}
                </span>
                <span>
                  {presencePref === 'auto'
                    ? `Auto · ${RESOLVED_PRESENCE_META[presenceStatus].label}`
                    : RESOLVED_PRESENCE_META[presenceStatus].label}
                </span>
              </span>
            </div>
            <div
              role="group"
              aria-label="Set online status"
              className="grid grid-cols-5 gap-1"
            >
              {PRESENCE_OPTIONS.map((opt) => {
                const selected = presencePref === opt.value;
                const isDndOpt = opt.value === 'dnd';
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={selected}
                    aria-label={opt.label}
                    title={opt.description}
                    onClick={() => setPresencePref(opt.value)}
                    className={`flex flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                      selected
                        ? isDndOpt
                          ? 'bg-red-500/15 text-red-700 ring-1 ring-red-500/35 dark:bg-red-500/22 dark:text-red-300 dark:ring-red-400/40'
                          : 'bg-[#E25303]/16 text-[#C74602] ring-1 ring-[#E25303]/30 dark:bg-[#E25303]/28 dark:text-[#F09A5A] dark:ring-[#F09A5A]/35'
                        : 'text-slate-600 hover:bg-white/70 hover:text-slate-900 dark:text-[#B5AEA8] dark:hover:bg-white/[0.08] dark:hover:text-white'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`flex h-2.5 w-2.5 items-center justify-center rounded-full ${opt.dotClass}`}
                    >
                      {isDndOpt && (
                        <span className="h-[1.5px] w-[5.5px] rounded-full bg-white" />
                      )}
                    </span>
                    <span>{opt.shortLabel}</span>
                  </button>
                );
              })}
            </div>

            {isMaplePlusSubscriber && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onClose();
                  openCustomStatusModal();
                }}
                className="mt-1.5 flex w-full items-center gap-2 rounded-lg border border-slate-900/[0.08] bg-white/65 px-2.5 py-1.5 text-left text-[11.5px] font-semibold text-slate-800 transition-colors hover:border-[#E25303]/35 hover:bg-white dark:border-white/[0.1] dark:bg-white/[0.06] dark:text-[#EFEAE4] dark:hover:border-[#F09A5A]/35 dark:hover:bg-white/[0.1]"
              >
                {account.customStatus ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/20"
                      style={{backgroundColor: account.customStatus.colorHex}}
                    />
                    <span className="min-w-0 flex-1 truncate">{account.customStatus.label}</span>
                    {account.customStatus.muteNotifications && (
                      <BellOff
                        className="h-3 w-3 shrink-0 text-red-500 dark:text-red-400"
                        aria-label="Do not disturb"
                      />
                    )}
                  </>
                ) : (
                  <>
                    <SmilePlus className="h-3.5 w-3.5 shrink-0 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">Custom status</span>
                  </>
                )}
              </button>
            )}
          </div>

          <div className="flex flex-col gap-0.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => goToAccountTab('overview')}
              className={rowClass}
            >
              <User className={iconClass} aria-hidden="true" />
              <span>My Profile</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => goToDashboardTab('overview')}
              className={rowClass}
            >
              <LayoutGrid className={iconClass} aria-hidden="true" />
              <span>Dashboard</span>
              {pendingTradeCount > 0 && (
                <span className="ml-auto inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#E25303] px-1.5 font-mono text-[10px] font-bold tabular-nums text-white dark:bg-[#E47735]">
                  {pendingTradeCount > 9 ? '9+' : pendingTradeCount}
                </span>
              )}
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => goToAccountTab('security')}
              className={rowClass}
            >
              <Settings className={iconClass} aria-hidden="true" />
              <span>Settings</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => goToAccountTab('minecraft')}
              className={rowClass}
            >
              <Link2 className={iconClass} aria-hidden="true" />
              <span>Linked Accounts</span>
            </button>
          </div>

          <div
            className={`${isUp ? 'my-1' : 'my-1.5'} border-t border-slate-900/[0.1] dark:border-white/[0.12]`}
          />

          <div className="flex flex-col gap-0.5">
            <button
              type="button"
              role="menuitem"
              onClick={handleSwitchAccount}
              className={rowClass}
            >
              <ArrowLeftRight className={iconClass} aria-hidden="true" />
              <span>Switch Account</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={handleLogout}
              className={`group flex w-full items-center gap-3 rounded-xl text-left font-medium text-red-600 transition-colors hover:bg-red-500/12 dark:text-red-400 dark:hover:bg-red-500/16 ${
                isUp ? 'px-3 py-2 text-[13.5px]' : 'px-3 py-2.5 text-[14px]'
              }`}
            >
              <LogOut
                className="h-[18px] w-[18px] shrink-0 text-red-500 dark:text-red-400"
                aria-hidden="true"
              />
              <span>Logout</span>
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="px-2.5 pt-2 pb-1.5">
            <p className="font-display text-[14px] font-bold text-slate-950 dark:text-white">
              Maple Account
            </p>
            <p className="mt-0.5 text-[11.5px] leading-snug text-slate-600 dark:text-[#B5AEA8]">
              Sign in to sync cosmetics, shards &amp; friends.
            </p>
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={goToSignIn}
            className="mt-1 mb-1.5 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#E25303] to-[#C74602] px-3 py-2.5 text-[13.5px] font-bold text-white shadow-[0_6px_18px_rgba(226,83,3,0.34),inset_0_1px_0_rgba(255,255,255,0.28)] transition-all hover:brightness-110 dark:from-[#C65A24] dark:to-[#9B3B13]"
          >
            <LogIn className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Sign in with Microsoft</span>
          </button>

          <div
            className={`${isUp ? 'my-1' : 'my-1.5'} border-t border-slate-900/[0.1] dark:border-white/[0.12]`}
          />

          <div className="flex flex-col gap-0.5">
            <button
              type="button"
              role="menuitem"
              onClick={goToShards}
              className={rowClass}
            >
              <MapleShardIcon className="h-[18px] w-[18px] shrink-0" />
              <span>Shards &amp; Bundles</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={goToStore}
              className={rowClass}
            >
              <ShoppingBag className={iconClass} aria-hidden="true" />
              <span>Cosmetics Store</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={goToSupport}
              className={rowClass}
            >
              <LifeBuoy className={iconClass} aria-hidden="true" />
              <span>Help &amp; Support</span>
            </button>
          </div>
        </>
      )}
    </div>
  );

  if (anchorRef && typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
}
