import {useCallback, useEffect, useState} from 'react';
import {mapleApiRequest, usePlatform} from '../context/PlatformContext';
import type {PublicSupportConfig} from '../types/support';
import {AgentWorkspace} from '../components/support/AgentWorkspace';
import {CustomerRequestsList} from '../components/support/CustomerRequestsList';
import {CustomerTicketDetail} from '../components/support/CustomerTicketDetail';
import {HelpCenterHome} from '../components/support/HelpCenterHome';
import {KbArticleView} from '../components/support/KbArticleView';
import {NewTicketWizard} from '../components/support/NewTicketWizard';
import {SupportAdminPanel} from '../components/support/SupportAdminPanel';

export function SupportPage() {
  const {account, route} = usePlatform();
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
