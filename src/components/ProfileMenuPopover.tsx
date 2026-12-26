import {
  Gift,
  Link2,
  LogIn,
  LogOut,
  ReceiptText,
  Settings,
  User,
  UserPlus,
} from 'lucide-react';
import {usePlatform} from '../context/PlatformContext';
import type {AccountSubPage} from '../lib/router';
import {getMainSiteAbsoluteUrl, getStoreAbsoluteUrl} from '../lib/surface';

interface ProfileMenuPopoverProps {
  onClose: () => void;
  /** 'down' drops below desktop top bar buttons; 'up' floats above the mobile drawer bottom bar. */
  placement?: 'down' | 'up';
  /** Optional class override for positioning. */
  className?: string;
}

export function ProfileMenuPopover({
  onClose,
  placement = 'down',
  className = '',
}: ProfileMenuPopoverProps) {
  const {
    account,
    isStoreSurface,
    isPanelSurface,
    isSupportSurface,
    navigate,
    signOut,
  } = usePlatform();

  const isExternalSubdomain = isStoreSurface || isPanelSurface || isSupportSurface;

  const goToAccountTab = (tab: AccountSubPage) => {
    onClose();
    if (isExternalSubdomain) {
      const target = tab === 'overview' ? '/account' : `/account/${tab}`;
      window.location.assign(getMainSiteAbsoluteUrl(target));
      return;
    }
    navigate('account', tab);
  };

  const goToGiftOrRedeem = () => {
    onClose();
    window.location.assign(getStoreAbsoluteUrl('/shards'));
  };

  const handleLogout = async () => {
    onClose();
    await signOut();
  };

  const isUp = placement === 'up';

  const positionClass = isUp
    ? 'right-0 bottom-[calc(100%+0.625rem)]'
    : 'right-0 top-[calc(100%+0.625rem)]';

  const containerPaddingClass = isUp ? 'p-1.5' : 'p-2';

  const rowClass = `flex w-full items-center gap-3 rounded-xl text-left font-medium text-slate-900 transition-colors hover:bg-[#FFF3EC] hover:text-[#E25303] dark:text-[#F5F3F1] dark:hover:bg-white/[0.08] dark:hover:text-[#F09A5A] ${
    isUp ? 'px-3 py-2 text-[13.5px]' : 'px-3.5 py-2.5 text-[14px]'
  }`;

  const iconClass = 'h-[18px] w-[18px] shrink-0 text-slate-700 dark:text-[#C8C2BC]';

  return (
    <div
      role="menu"
      aria-label="Account menu"
      className={`absolute z-[65] w-[232px] overflow-hidden rounded-2xl border border-slate-900/[0.08] bg-white shadow-[0_18px_48px_rgba(15,23,42,0.16),0_4px_12px_rgba(15,23,42,0.06)] dark:border-white/[0.12] dark:bg-[#19191D] dark:shadow-[0_22px_56px_rgba(0,0,0,0.68)] ${containerPaddingClass} ${positionClass} ${className}`}
    >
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
          onClick={() => goToAccountTab('security')}
          className={rowClass}
        >
          <Settings className={iconClass} aria-hidden="true" />
          <span>Settings</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => goToAccountTab('wallet')}
          className={rowClass}
        >
          <ReceiptText className={iconClass} aria-hidden="true" />
          <span>Transactions</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={goToGiftOrRedeem}
          className={rowClass}
        >
          <Gift className={iconClass} aria-hidden="true" />
          <span>Gift / Redeem Code</span>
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

        <button
          type="button"
          role="menuitem"
          onClick={() => goToAccountTab('overview')}
          className={rowClass}
        >
          <UserPlus className={iconClass} aria-hidden="true" />
          <span>Add Account</span>
        </button>
      </div>

      <div className={`${isUp ? 'my-1' : 'my-1.5'} border-t border-slate-900/[0.08] dark:border-white/[0.1]`} />

      {account ? (
        <button
          type="button"
          role="menuitem"
          onClick={handleLogout}
          className={`flex w-full items-center gap-3 rounded-xl text-left font-medium text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40 ${
            isUp ? 'px-3 py-2 text-[13.5px]' : 'px-3.5 py-2.5 text-[14px]'
          }`}
        >
          <LogOut className="h-[18px] w-[18px] shrink-0 text-red-500 dark:text-red-400" aria-hidden="true" />
          <span>Logout</span>
        </button>
      ) : (
        <button
          type="button"
          role="menuitem"
          onClick={() => goToAccountTab('overview')}
          className={`flex w-full items-center gap-3 rounded-xl text-left font-semibold text-[#E25303] transition-colors hover:bg-[#FFF3EC] dark:text-[#F09A5A] dark:hover:bg-white/[0.08] ${
            isUp ? 'px-3 py-2 text-[13.5px]' : 'px-3.5 py-2.5 text-[14px]'
          }`}
        >
          <LogIn className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
          <span>Sign in</span>
        </button>
      )}
    </div>
  );
}
