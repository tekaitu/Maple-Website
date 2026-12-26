import {MouseEvent as ReactMouseEvent} from 'react';
import {usePlatform} from '../../context/PlatformContext';
import {buildSupportPath} from '../../lib/router';

export function SupportHeader() {
  const {account, supportAccess, route, navigateSupport} = usePlatform();

  const handleNav = (event: ReactMouseEvent<HTMLAnchorElement>, subPath: string) => {
    event.preventDefault();
    navigateSupport(subPath);
  };

  const isStaff =
    account !== null &&
    (account.role === 'admin' || account.role === 'staff' || account.role === 'moderator');

  const navItems = [
    {
      subPath: '',
      label: 'Help Center',
      active: route.supportView === 'home' || route.supportView === 'article',
    },
    {
      subPath: 'requests/new',
      label: 'Submit Request',
      active: route.supportView === 'new_request',
    },
    {
      subPath: 'requests',
      label: 'My Requests',
      active:
        route.supportView === 'my_requests' || route.supportView === 'request_detail',
    },
    ...(supportAccess.isSupportStaff || isStaff
      ? [{subPath: 'agent', label: 'Agent', active: route.supportView === 'agent'}]
      : []),
    ...(supportAccess.isAdminPanelEligible || isStaff
      ? [{subPath: 'admin', label: 'Admin', active: route.supportView === 'admin'}]
      : []),
  ];

  return (
    <div className="border-b border-slate-900/10 bg-[#FFF8F4]/70 backdrop-blur-sm dark:border-white/10 dark:bg-[#111114]/70">
      <div className="mx-auto flex h-12 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <span className="hidden shrink-0 whitespace-nowrap font-display text-xs font-extrabold tracking-[0.08em] text-slate-500 uppercase sm:inline dark:text-[#9A948E]">
          Maple Support
        </span>

        <nav
          aria-label="Support navigation"
          className="flex min-w-0 flex-1 items-center gap-4 overflow-x-auto [scrollbar-width:none] sm:justify-end sm:gap-5 [&::-webkit-scrollbar]:hidden"
        >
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
      </div>
    </div>
  );
}
