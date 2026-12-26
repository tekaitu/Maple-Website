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
    <header className="sticky top-0 z-40 border-b border-slate-900/10 bg-[#FFF8F4]/90 backdrop-blur-md dark:border-white/10 dark:bg-[#0D0D0F]/90">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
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

        <nav aria-label="Panel navigation" className="hidden items-center gap-5 md:flex">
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

        <div className="hidden items-center gap-2 md:flex">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-900/10 bg-white/80 text-slate-700 transition-colors hover:text-[#E25303] dark:border-white/12 dark:bg-[#19191D] dark:text-[#D2CCC6] dark:hover:text-white"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {account ? (
            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => setProfileOpen((prev) => !prev)}
                aria-expanded={profileOpen}
                aria-haspopup="menu"
                aria-label={`Account menu (${displayName})`}
                className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-slate-900/10 bg-white/90 px-3 text-xs font-semibold text-slate-900 transition-colors hover:border-[#E25303]/45 hover:text-[#E25303] dark:border-white/12 dark:bg-[#19191D] dark:text-white dark:hover:border-[#F09A5A]/50"
              >
                <AccountAvatar
                  account={account}
                  sizeClassName="h-5 w-5"
                  roundedClassName="rounded-md"
                  textSizeClassName="text-[10px]"
                />
                <span className="max-w-[110px] truncate">{displayName}</span>
              </button>
              {profileOpen && (
                <ProfileMenuPopover placement="down" onClose={() => setProfileOpen(false)} />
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

        <div className="flex items-center gap-2 md:hidden">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-900/10 bg-white/80 text-slate-700 dark:border-white/12 dark:bg-[#19191D] dark:text-[#D2CCC6]"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label="Toggle panel menu"
            aria-expanded={mobileOpen}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-900/10 bg-white/80 text-slate-700 dark:border-white/12 dark:bg-[#19191D] dark:text-[#D2CCC6]"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-slate-900/10 bg-[#FFF8F4] px-4 py-4 md:hidden dark:border-white/10 dark:bg-[#0D0D0F]">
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
