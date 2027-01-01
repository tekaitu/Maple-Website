import {Menu, Moon, Sun, User, X} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {usePlatform} from '../../context/PlatformContext';
import {
  getMainSiteAbsoluteUrl,
  getPanelAccountSignInUrl,
  getStoreAbsoluteUrl,
  getSupportAbsoluteUrl,
} from '../../lib/surface';
import {AccountAvatar} from '../AccountAvatar';
import {MapleLogo} from '../CirrusLogo';
import {MapleAccountIcon} from '../MaplePlusBadge';
import {ProfileMenuPopover} from '../ProfileMenuPopover';

interface PanelHeaderProps {
  isDark: boolean;
  onToggleTheme: () => void;
}

export function PanelHeader({isDark, onToggleTheme}: PanelHeaderProps) {
  const {account, supportAccess, navigate} = usePlatform();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement | null>(null);

  const displayName = account
    ? account.linkedMinecraft?.currentUsername ??
      account.linkedDiscord?.globalName ??
      account.handle
    : null;

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  useEffect(() => {
    if (!profileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setProfileOpen(false);
    };
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('[data-maple-popover="true"]')) return;
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
        setProfileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [profileOpen]);

  const signInHref = getPanelAccountSignInUrl(
    typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/',
  );
  const accountHref = getMainSiteAbsoluteUrl('/account');
  const canAccessSupportAgent = supportAccess.isSupportStaff || supportAccess.isAdminPanelEligible;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-900/[0.08] bg-[#FCFBFA]/92 backdrop-blur-md dark:border-white/[0.08] dark:bg-[#0D0D0F]/92">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            setMobileOpen(false);
            navigate('staff');
          }}
          className="flex shrink-0 items-center gap-2 whitespace-nowrap text-slate-950 dark:text-white"
        >
          <MapleLogo size="md" />
          <span className="font-display text-sm font-extrabold tracking-[0.04em] uppercase">
            Maple Panel
          </span>
        </a>

        <nav aria-label="Panel navigation" className="hidden items-center gap-5 lg:flex">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              navigate('staff');
            }}
            aria-current="page"
            className="shrink-0 whitespace-nowrap text-sm font-semibold text-[#E25303] dark:text-[#F09A5A]"
          >
            Dashboard
          </a>
          {canAccessSupportAgent && (
            <a
              href={getSupportAbsoluteUrl('/agent')}
              className="shrink-0 whitespace-nowrap text-sm font-medium text-slate-600 transition-colors hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-white"
            >
              Support Queue
            </a>
          )}
          <a
            href="/partnerships/admin"
            onClick={(e) => {
              e.preventDefault();
              window.history.pushState({}, '', '/partnerships/admin');
              window.dispatchEvent(new PopStateEvent('popstate'));
            }}
            className="shrink-0 whitespace-nowrap text-sm font-medium text-slate-600 transition-colors hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-white"
          >
            Partnerships
          </a>
          <span className="h-4 w-px bg-slate-900/12 dark:bg-white/15" aria-hidden="true" />
          <a
            href={getStoreAbsoluteUrl('/')}
            className="shrink-0 whitespace-nowrap text-sm font-medium text-slate-600 transition-colors hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-white"
          >
            Store
          </a>
          <a
            href={getSupportAbsoluteUrl('/')}
            className="shrink-0 whitespace-nowrap text-sm font-medium text-slate-600 transition-colors hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-white"
          >
            Support
          </a>
          <a
            href={getMainSiteAbsoluteUrl('/')}
            className="shrink-0 whitespace-nowrap text-sm font-medium text-slate-600 transition-colors hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-white"
          >
            Website
          </a>
        </nav>

        <div className="hidden items-center gap-1 lg:flex">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-transparent text-slate-700 transition-colors hover:bg-[#E25303]/[0.09] hover:text-[#E25303] dark:text-[#D2CCC6] dark:hover:bg-white/[0.09] dark:hover:text-white"
          >
            {isDark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
          </button>

          {account ? (
            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => setProfileOpen((prev) => !prev)}
                aria-expanded={profileOpen}
                aria-haspopup="menu"
                aria-label={`Account menu (${displayName})`}
                className={`inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-transparent px-2.5 text-xs font-semibold transition-colors ${
                  profileOpen
                    ? 'bg-[#E25303]/12 text-[#E25303] dark:bg-white/[0.12] dark:text-white'
                    : 'text-slate-900 hover:bg-[#E25303]/[0.09] hover:text-[#E25303] dark:text-white dark:hover:bg-white/[0.09]'
                }`}
              >
                <AccountAvatar
                  account={account}
                  sizeClassName="h-6 w-6"
                  roundedClassName="rounded-md"
                  textSizeClassName="text-[10px]"
                  showOnlineDot
                />
                <MapleAccountIcon
                  isMaplePlus={Boolean(account.maplePlus || account.maplePlusActive)}
                  primaryRoleId={account.primaryRole?.id}
                  iconColorHex={account.mapleIcon?.colorHex}
                  iconAssetPath={account.mapleIcon?.iconAssetPath}
                  source={account.mapleIcon?.source}
                  sizeClassName="h-[18px] w-[18px]"
                />
                <span className="max-w-[110px] truncate">{displayName}</span>
              </button>
              {profileOpen && (
                <ProfileMenuPopover
                  anchorRef={profileRef}
                  placement="down"
                  onClose={() => setProfileOpen(false)}
                />
              )}
            </div>
          ) : (
            <a
              href={signInHref}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#E25303] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#C74602]"
            >
              <User className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign in</span>
            </a>
          )}
        </div>

        <div className="flex items-center gap-1 lg:hidden">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-transparent text-slate-700 transition-colors hover:bg-[#E25303]/[0.09] dark:text-[#D2CCC6] dark:hover:bg-white/[0.09]"
          >
            {isDark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label="Toggle panel menu"
            aria-expanded={mobileOpen}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-transparent text-slate-700 transition-colors hover:bg-[#E25303]/[0.09] dark:text-[#D2CCC6] dark:hover:bg-white/[0.09]"
          >
            {mobileOpen ? <X className="h-[18px] w-[18px]" /> : <Menu className="h-[18px] w-[18px]" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-slate-900/[0.08] bg-[#FCFBFA] px-4 py-4 lg:hidden dark:border-white/[0.08] dark:bg-[#0D0D0F]">
          <nav aria-label="Mobile panel navigation" className="flex flex-col gap-1">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                setMobileOpen(false);
                navigate('staff');
              }}
              aria-current="page"
              className="rounded-lg bg-[#E25303]/10 px-3 py-2.5 text-sm font-semibold text-[#E25303] dark:bg-[#E25303]/20 dark:text-[#F09A5A]"
            >
              Dashboard
            </a>
            {canAccessSupportAgent && (
              <a
                href={getSupportAbsoluteUrl('/agent')}
                className="rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-900/5 dark:text-[#D2CCC6] dark:hover:bg-white/10"
              >
                Support Queue
              </a>
            )}
            <a
              href="/partnerships/admin"
              onClick={(e) => {
                e.preventDefault();
                setMobileOpen(false);
                window.history.pushState({}, '', '/partnerships/admin');
                window.dispatchEvent(new PopStateEvent('popstate'));
              }}
              className="rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-900/5 dark:text-[#D2CCC6] dark:hover:bg-white/10"
            >
              Partnerships
            </a>
            <a
              href={getStoreAbsoluteUrl('/')}
              className="rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-900/5 dark:text-[#D2CCC6] dark:hover:bg-white/10"
            >
              Store
            </a>
            <a
              href={getSupportAbsoluteUrl('/')}
              className="rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-900/5 dark:text-[#D2CCC6] dark:hover:bg-white/10"
            >
              Support
            </a>
            <a
              href={getMainSiteAbsoluteUrl('/')}
              className="rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-900/5 dark:text-[#D2CCC6] dark:hover:bg-white/10"
            >
              Website
            </a>
            <div className="mt-2 border-t border-slate-900/10 pt-3 dark:border-white/10">
              {account ? (
                <a
                  href={accountHref}
                  className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-semibold text-slate-900 dark:text-white"
                >
                  <AccountAvatar
                    account={account}
                    sizeClassName="h-5 w-5"
                    roundedClassName="rounded-md"
                    textSizeClassName="text-[10px]"
                  />
                  <span>{displayName}</span>
                </a>
              ) : (
                <a
                  href={signInHref}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#E25303] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#C74602]"
                >
                  <User className="h-4 w-4" aria-hidden="true" />
                  <span>Sign in</span>
                </a>
              )}
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
