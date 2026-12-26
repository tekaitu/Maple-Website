import {Menu, Moon, Sun, User, X} from 'lucide-react';
import {MouseEvent as ReactMouseEvent, useEffect, useRef, useState} from 'react';
import {usePlatform} from '../../context/PlatformContext';
import {buildSupportPath} from '../../lib/router';
import {
  getMainSiteAbsoluteUrl,
  getSupportAccountSignInUrl,
} from '../../lib/surface';
import {AccountAvatar} from '../AccountAvatar';
import {MapleLogo} from '../CirrusLogo';
import {MapleAccountIcon} from '../MaplePlusBadge';
import {ProfileMenuPopover} from '../ProfileMenuPopover';

interface SupportHeaderProps {
  isDark: boolean;
  onToggleTheme: () => void;
}

export function SupportHeader({isDark, onToggleTheme}: SupportHeaderProps) {
  const {account, supportAccess, route, navigateSupport} = usePlatform();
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

  const handleNav = (event: ReactMouseEvent<HTMLAnchorElement>, subPath: string) => {
    event.preventDefault();
    setMobileOpen(false);
    navigateSupport(subPath);
  };

  const signInHref = getSupportAccountSignInUrl(
    typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/',
  );
  const accountHref = getMainSiteAbsoluteUrl('/account');
  const isStaff =
    account !== null &&
    (account.role === 'admin' || account.role === 'staff' || account.role === 'moderator');

  const navItems = [
    {subPath: '', label: 'Help Center', active: route.supportView === 'home' || route.supportView === 'article'},
    {subPath: 'requests/new', label: 'Submit Request', active: route.supportView === 'new_request'},
    {
      subPath: 'requests',
      label: 'My Requests',
      active: route.supportView === 'my_requests' || route.supportView === 'request_detail',
    },
    ...(supportAccess.isSupportStaff || isStaff
      ? [{subPath: 'agent', label: 'Agent', active: route.supportView === 'agent'}]
      : []),
    ...(supportAccess.isAdminPanelEligible || isStaff
      ? [{subPath: 'admin', label: 'Admin', active: route.supportView === 'admin'}]
      : []),
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-slate-900/10 bg-[#FFF8F4]/90 backdrop-blur-md dark:border-white/10 dark:bg-[#0D0D0F]/90">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <a
          href={getMainSiteAbsoluteUrl('/')}
          aria-label="Maple Support — Return to Maple Client"
          className="flex shrink-0 items-center gap-2 whitespace-nowrap text-slate-950 transition-opacity hover:opacity-85 dark:text-white"
        >
          <MapleLogo size="md" />
          <span className="font-display text-sm font-extrabold tracking-[0.04em] uppercase">
            Maple Support
          </span>
        </a>

        <nav aria-label="Support navigation" className="hidden items-center gap-5 md:flex">
          {navItems.map((item) => (
            <a
              key={item.subPath || 'home'}
              href={buildSupportPath(item.subPath, true)}
              onClick={(e) => handleNav(e, item.subPath)}
              aria-current={item.active ? 'page' : undefined}
              className={`shrink-0 whitespace-nowrap text-sm transition-colors ${
                item.active
                  ? 'font-semibold text-[#E25303] dark:text-[#F09A5A]'
                  : 'font-medium text-slate-600 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-white'
              }`}
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-1 md:flex">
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
                  sizeClassName="h-[22px] w-[22px]"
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

        <div className="flex items-center gap-1 md:hidden">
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
            aria-label="Toggle support menu"
            aria-expanded={mobileOpen}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-transparent text-slate-700 transition-colors hover:bg-[#E25303]/[0.09] dark:text-[#D2CCC6] dark:hover:bg-white/[0.09]"
          >
            {mobileOpen ? <X className="h-[18px] w-[18px]" /> : <Menu className="h-[18px] w-[18px]" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-slate-900/10 bg-[#FFF8F4] px-4 py-4 md:hidden dark:border-white/10 dark:bg-[#0D0D0F]">
          <nav aria-label="Mobile support navigation" className="flex flex-col gap-1">
            {navItems.map((item) => (
              <a
                key={item.subPath || 'home'}
                href={buildSupportPath(item.subPath, true)}
                onClick={(e) => handleNav(e, item.subPath)}
                aria-current={item.active ? 'page' : undefined}
                className={`rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  item.active
                    ? 'bg-[#E25303]/10 text-[#E25303] dark:bg-[#E25303]/20 dark:text-[#F09A5A]'
                    : 'text-slate-700 hover:bg-slate-900/5 dark:text-[#D2CCC6] dark:hover:bg-white/10'
                }`}
              >
                {item.label}
              </a>
            ))}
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
