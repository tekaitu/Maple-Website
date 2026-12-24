import {BookOpen, FilePlus2, Inbox, LifeBuoy, Settings2, Shield, ShieldCheck} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {mapleApiRequest, usePlatform} from '../context/PlatformContext';
import {getPanelAbsoluteUrl} from '../lib/surface';
import type {PublicSupportConfig} from '../types/support';
import {AgentWorkspace} from '../components/support/AgentWorkspace';
import {CustomerRequestsList} from '../components/support/CustomerRequestsList';
import {CustomerTicketDetail} from '../components/support/CustomerTicketDetail';
import {HelpCenterHome} from '../components/support/HelpCenterHome';
import {KbArticleView} from '../components/support/KbArticleView';
import {NewTicketWizard} from '../components/support/NewTicketWizard';
import {SupportAdminPanel} from '../components/support/SupportAdminPanel';

export function SupportPage() {
  const {account, route, supportAccess, navigateSupport} = usePlatform();
  const [config, setConfig] = useState<PublicSupportConfig | null>(null);

  const reloadConfig = useCallback(async () => {
    const res = await mapleApiRequest<PublicSupportConfig>('/api/v1/support/config');
    if (res.ok) {
      setConfig(res.data);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void mapleApiRequest<PublicSupportConfig>('/api/v1/support/config').then((res) => {
      if (!cancelled && res.ok) {
        setConfig(res.data);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [account?.id, route.supportView]);

  const activeView = route.supportView;
  const isFullWidthWorkspace = activeView === 'agent' || activeView === 'admin';

  return (
    <section className={isFullWidthWorkspace ? 'py-5 sm:py-6' : 'py-8 sm:py-12'}>
      <div
        className={
          isFullWidthWorkspace
            ? 'w-full px-4 sm:px-6 lg:px-6 xl:px-8'
            : 'mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8'
        }
      >
        {/* Contextual Support Sub-Navigation */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-slate-900/10 pb-4 dark:border-[#302A27]">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => navigateSupport()}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'home' || activeView === 'article'
                  ? 'bg-[#C65A24] text-white'
                  : 'text-slate-700 hover:bg-slate-100 dark:text-[#D2CCC6] dark:hover:bg-[#202024]'
              }`}
            >
              <LifeBuoy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Help Center</span>
            </button>

            <button
              type="button"
              onClick={() => navigateSupport('requests/new')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'new_request'
                  ? 'bg-[#C65A24] text-white'
                  : 'text-slate-700 hover:bg-slate-100 dark:text-[#D2CCC6] dark:hover:bg-[#202024]'
              }`}
            >
              <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Submit Request</span>
            </button>

            <button
              type="button"
              onClick={() => navigateSupport('requests')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'my_requests' || activeView === 'request_detail'
                  ? 'bg-[#C65A24] text-white'
                  : 'text-slate-700 hover:bg-slate-100 dark:text-[#D2CCC6] dark:hover:bg-[#202024]'
              }`}
            >
              <Inbox className="h-3.5 w-3.5" aria-hidden="true" />
              <span>My Requests</span>
            </button>
          </div>

          {(activeView === 'agent' || activeView === 'admin') &&
            (supportAccess.isSupportStaff || supportAccess.isAdminPanelEligible) && (
              <div className="flex flex-wrap items-center gap-1.5">
                {account && ['staff', 'admin', 'moderator'].includes(account.role) && (
                  <button
                    type="button"
                    onClick={() => window.location.assign(getPanelAbsoluteUrl('/'))}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#D2CCC6] dark:hover:bg-[#202024]"
                  >
                    <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Panel</span>
                  </button>
                )}

                {supportAccess.isSupportStaff && (
                  <button
                    type="button"
                    onClick={() => navigateSupport('agent')}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      activeView === 'agent'
                        ? 'border-[#C65A24] bg-[#C65A24] text-white'
                        : 'border-slate-900/12 bg-white text-slate-800 hover:bg-slate-50 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#D2CCC6] dark:hover:bg-[#202024]'
                    }`}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Agent Workspace</span>
                  </button>
                )}

                {supportAccess.isAdminPanelEligible && (
                  <button
                    type="button"
                    onClick={() => navigateSupport('admin')}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      activeView === 'admin'
                        ? 'border-[#C65A24] bg-[#C65A24] text-white'
                        : 'border-slate-900/12 bg-white text-slate-800 hover:bg-slate-50 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#D2CCC6] dark:hover:bg-[#202024]'
                    }`}
                  >
                    <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Support Admin</span>
                  </button>
                )}
              </div>
            )}

          {activeView !== 'agent' && activeView !== 'admin' && (
            <button
              type="button"
              onClick={() => navigateSupport('', '', '#kb-solutions')}
              className="hidden items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 sm:inline-flex dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]"
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Browse Knowledge Base</span>
            </button>
          )}
        </div>

        {/* Active Support Route Module */}
        {activeView === 'home' && <HelpCenterHome config={config} />}
        {activeView === 'article' && <KbArticleView slug={route.supportArticleSlug ?? ''} />}
        {activeView === 'new_request' && <NewTicketWizard config={config} />}
        {activeView === 'my_requests' && <CustomerRequestsList />}
        {activeView === 'request_detail' && (
          <CustomerTicketDetail
            key={route.supportTicketId ?? ''}
            ticketId={route.supportTicketId ?? ''}
          />
        )}
        {activeView === 'agent' && <AgentWorkspace config={config} />}
        {activeView === 'admin' && <SupportAdminPanel onConfigChanged={() => void reloadConfig()} />}
      </div>
    </section>
  );
}
