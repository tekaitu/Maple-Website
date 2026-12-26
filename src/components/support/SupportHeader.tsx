import {ArrowLeft} from 'lucide-react';
import {type MouseEvent as ReactMouseEvent, useMemo} from 'react';
import {usePlatform} from '../../context/PlatformContext';
import {readRecentPage} from '../../lib/recentPage';
import {buildSupportPath} from '../../lib/router';

export function SupportHeader() {
  const {account, supportAccess, route, navigateSupport} = usePlatform();

  const recentPage = useMemo(() => readRecentPage('Home'), []);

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
      label: 'Submit a Support Request',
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
    <header className="sticky top-0 z-50 border-b border-slate-900/10 bg-[#FFF8F4]/85 backdrop-blur-xl transition-colors dark:border-white/10 dark:bg-[#111114]/85">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <a
          href={recentPage.url}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-medium text-slate-500 transition-colors hover:text-slate-900 sm:text-sm dark:text-[#9A948E] dark:hover:text-[#F5F3F1]"
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
          <span>Back to {recentPage.label}</span>
        </a>

        <nav
          aria-label="Support navigation"
          className="flex min-w-0 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] sm:gap-2 [&::-webkit-scrollbar]:hidden"
        >
          {navItems.map((item) => (
            <a
              key={item.subPath || 'home'}
              href={buildSupportPath(item.subPath, true)}
              onClick={(e) => handleNav(e, item.subPath)}
              aria-current={item.active ? 'page' : undefined}
              className={`shrink-0 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-semibold transition-colors sm:px-3.5 sm:text-sm ${
                item.active
                  ? 'bg-[#E25303]/12 text-[#E25303] dark:bg-[#E25303]/20 dark:text-[#F09A5A]'
                  : 'text-slate-700 hover:bg-slate-900/[0.06] hover:text-slate-950 dark:text-[#C4BDB6] dark:hover:bg-white/[0.08] dark:hover:text-white'
              }`}
            >
              {item.label}
            </a>
          ))}
        </nav>
      </div>
    </header>
  );
}
