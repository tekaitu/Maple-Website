import {ArrowRight, Link2, Settings, Share2, Shield, User} from 'lucide-react';
import {useEffect, useState} from 'react';
import {usePlatform} from '../../context/PlatformContext';
import {dashboardApiFetch} from '../../lib/dashboardApi';
import type {DashboardTab} from '../../lib/router';
import {AccountAvatar} from '../AccountAvatar';
import {EquippedBadgeEmblem, MaplePlusBadge} from '../MaplePlusBadge';
import {DashboardSkinHero} from './DashboardSkinHero';
import {ProfileBadgesModal} from './ProfileBadgesModal';
import {SocialLinksModal} from './SocialLinksModal';

interface ProfileTabProps {
  onNavigateDashboardTab: (tab: DashboardTab) => void;
  initialOpenSocialModal?: boolean;
}

export function ProfileTab({
  onNavigateDashboardTab,
  initialOpenSocialModal = false,
}: ProfileTabProps) {
  const {account, navigate} = usePlatform();
  const [socialModalOpen, setSocialModalOpen] = useState(initialOpenSocialModal);
  const [badgesModalOpen, setBadgesModalOpen] = useState(false);
  const [socialCount, setSocialCount] = useState<number | null>(null);

  useEffect(() => {
    if (initialOpenSocialModal) {
      setSocialModalOpen(true);
    }
  }, [initialOpenSocialModal]);

  useEffect(() => {
    if (!account) return;
    let cancelled = false;
    void dashboardApiFetch<{links?: Array<{platform: string}>; linkedDiscord?: unknown}>(
      '/api/v1/account/socials',
    ).then((res) => {
      if (cancelled || !res.ok) return;
      const list = res.data.links ?? [];
      const hasOAuthDiscord = Boolean(res.data.linkedDiscord);
      const hasDiscordLink = list.some((l) => l.platform === 'discord');
      setSocialCount(list.length + (hasOAuthDiscord && !hasDiscordLink ? 1 : 0));
    });
    return () => {
      cancelled = true;
    };
  }, [account?.id]);

  if (!account) return null;

  const linkedMc = account.linkedMinecraft;
  const linkedDiscord = account.linkedDiscord;
  const isMaplePlus = Boolean(account.maplePlus || account.maplePlusActive);
  const badgesCount = account.badges?.length ?? 0;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
      <div className="maple-dash-surface maple-widget-snow-cap flex min-h-[380px] flex-col items-center justify-center rounded-2xl border border-[#E25303]/15 bg-gradient-to-b from-[#FFF8F4] via-[#FFF0E6] to-[#FFE2D1] p-6 ring-1 ring-slate-900/[0.04] lg:col-span-4 dark:border-white/[0.1] dark:bg-gradient-to-b dark:from-[#201A17] dark:via-[#19191D] dark:to-[#141416] dark:ring-white/[0.03]">
        {linkedMc?.currentUsername ? (
          <div className="h-[340px] w-full max-w-[280px]">
            <DashboardSkinHero
              minecraftUsername={linkedMc.currentUsername}
              minecraftUuid={linkedMc.minecraftUuid}
              displayName={linkedMc.currentUsername}
              equippedCape={null}
            />
          </div>
        ) : (
          <AccountAvatar
            account={account}
            sizeClassName="h-24 w-24"
            roundedClassName="rounded-2xl"
            textSizeClassName="text-3xl"
          />
        )}
        <p className="mt-3 text-xs text-slate-600 dark:text-[#A5A09B]">
          {linkedMc?.currentUsername
            ? `Active skin synced for ${linkedMc.currentUsername}`
            : 'Link Minecraft to display your 3D skin'}
        </p>
      </div>

      <div className="maple-dash-surface maple-widget-snow-cap flex flex-col justify-between gap-6 rounded-2xl border border-slate-900/[0.08] bg-white/[0.97] p-6 ring-1 ring-slate-900/[0.04] lg:col-span-8 dark:border-white/[0.1] dark:bg-[#19191D]/[0.96] dark:ring-white/[0.03]">
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-4">
            <AccountAvatar
              account={account}
              sizeClassName="h-14 w-14"
              roundedClassName="rounded-xl"
              textSizeClassName="text-xl"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate font-display text-2xl font-extrabold text-slate-950 dark:text-[#F5F3F1]">
                  {linkedMc?.currentUsername ?? linkedDiscord?.globalName ?? account.handle}
                </h2>
                {isMaplePlus && <MaplePlusBadge sizeClassName="h-4 w-4" />}
                {account.equippedBadge && (
                  <EquippedBadgeEmblem badge={account.equippedBadge} sizeClassName="h-5 w-5" />
                )}
              </div>
              <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-[#A5A09B]">
                @{account.handle}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => navigate('account', 'overview')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
              >
                <User className="h-3.5 w-3.5" aria-hidden="true" />
                <span>My Profile</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('account', 'security')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-900/12 bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-200 dark:border-white/12 dark:bg-[#202024] dark:text-[#F5F3F1] dark:hover:bg-[#2A2A2F]"
              >
                <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Settings</span>
              </button>
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-slate-600 dark:text-[#A5A09B]">
              Connections &amp; Profile Display
            </p>
            <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <button
                type="button"
                onClick={() => navigate('account', 'minecraft')}
                className="flex flex-col justify-between rounded-xl border border-slate-900/[0.08] bg-slate-50 p-4 text-left transition-colors hover:border-[#E25303]/45 dark:border-white/[0.08] dark:bg-[#141416] dark:hover:border-[#E47735]/45"
              >
                <span className="text-[11px] font-semibold text-slate-500 dark:text-[#A5A09B]">
                  Minecraft
                </span>
                <p className="mt-1.5 truncate text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                  {linkedMc?.currentUsername ?? 'Not linked'}
                </p>
                <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#C74602] dark:text-[#F09A5A]">
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{linkedMc ? 'Manage' : 'Connect'}</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => navigate('account', 'discord')}
                className="flex flex-col justify-between rounded-xl border border-slate-900/[0.08] bg-slate-50 p-4 text-left transition-colors hover:border-[#E25303]/45 dark:border-white/[0.08] dark:bg-[#141416] dark:hover:border-[#E47735]/45"
              >
                <span className="text-[11px] font-semibold text-slate-500 dark:text-[#A5A09B]">
                  Discord
                </span>
                <p className="mt-1.5 truncate text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                  {linkedDiscord?.username ?? 'Not linked'}
                </p>
                <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#C74602] dark:text-[#F09A5A]">
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{linkedDiscord ? 'Manage' : 'Connect'}</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSocialModalOpen(true)}
                className="flex flex-col justify-between rounded-xl border border-slate-900/[0.08] bg-slate-50 p-4 text-left transition-colors hover:border-[#E25303]/45 dark:border-white/[0.08] dark:bg-[#141416] dark:hover:border-[#E47735]/45"
              >
                <span className="text-[11px] font-semibold text-slate-500 dark:text-[#A5A09B]">
                  Social Links
                </span>
                <p className="mt-1.5 truncate text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                  {socialCount === null
                    ? 'Manage links'
                    : socialCount === 0
                      ? 'None linked'
                      : `${socialCount} linked`}
                </p>
                <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#C74602] dark:text-[#F09A5A]">
                  <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Edit links</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => setBadgesModalOpen(true)}
                className="flex flex-col justify-between rounded-xl border border-slate-900/[0.08] bg-slate-50 p-4 text-left transition-colors hover:border-[#E25303]/45 dark:border-white/[0.08] dark:bg-[#141416] dark:hover:border-[#E47735]/45"
              >
                <span className="text-[11px] font-semibold text-slate-500 dark:text-[#A5A09B]">
                  Badges
                </span>
                <p className="mt-1.5 truncate text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                  {account.equippedBadge?.name ??
                    (badgesCount > 0 ? `${badgesCount} unlocked` : 'None yet')}
                </p>
                <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#C74602] dark:text-[#F09A5A]">
                  <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Manage</span>
                </span>
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-900/[0.08] pt-4 dark:border-white/[0.08]">
          <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
            Skin textures refresh automatically whenever you update your Minecraft skin.
          </p>
          <button
            type="button"
            onClick={() => onNavigateDashboardTab('inventory')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C74602] hover:underline dark:text-[#F09A5A]"
          >
            <span>Manage Cosmetics &amp; Capes</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <SocialLinksModal
        open={socialModalOpen}
        onClose={() => setSocialModalOpen(false)}
        onOpenDiscordConnection={() => navigate('account', 'discord')}
        onLinksUpdated={setSocialCount}
      />

      <ProfileBadgesModal
        open={badgesModalOpen}
        onClose={() => setBadgesModalOpen(false)}
      />
    </div>
  );
}
