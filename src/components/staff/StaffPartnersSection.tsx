import {FormEvent, useCallback, useEffect, useState} from 'react';
import {
  Activity,
  Archive,
  ArchiveRestore,
  Check,
  Clock,
  Copy,
  Edit3,
  KeyRound,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {EquippedBadgeEmblem} from '../MaplePlusBadge';
import {mapleApiRequest} from '../../context/PlatformContext';
import {StaffServerBannersPanel} from './StaffServerBannersPanel';
import type {
  MapleUserRole,
  PartnerBadgePolicy,
  PartnerCampaignDto,
  PartnerCampaignMode,
  PartnerCampaignProgressDto,
  PartnerIntegrationDto,
  PartnerIntegrationEventDto,
  PartnerServerDto,
  PartnerServerStatus,
  StoreBadgeCatalogItem,
} from '../../types/platform';

interface StaffPartnersSectionProps {
  actorRole: MapleUserRole;
  onFeedback: (feedback: {ok: boolean; text: string} | null) => void;
}

export function StaffPartnersSection({actorRole, onFeedback}: StaffPartnersSectionProps) {
  const [servers, setServers] = useState<PartnerServerDto[]>([]);
  const [badges, setBadges] = useState<StoreBadgeCatalogItem[]>([]);
  const [selectedServer, setSelectedServer] = useState<PartnerServerDto | null>(null);
  const [detailTab, setDetailTab] = useState<'integrations' | 'campaigns' | 'events'>('integrations');

  const [integrations, setIntegrations] = useState<PartnerIntegrationDto[]>([]);
  const [events, setEvents] = useState<PartnerIntegrationEventDto[]>([]);
  const [campaigns, setCampaigns] = useState<PartnerCampaignDto[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  const [campaignProgress, setCampaignProgress] = useState<PartnerCampaignProgressDto[]>([]);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // One-time secret reveal modal state
  const [revealedSecret, setRevealedSecret] = useState<{
    serverName: string;
    keyId: string;
    plaintextSecret: string;
  } | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Server CRUD form
  const [showServerForm, setShowServerForm] = useState(false);
  const [editingServerId, setEditingServerId] = useState<string | null>(null);
  const [srvName, setSrvName] = useState('');
  const [srvAddress, setSrvAddress] = useState('');
  const [srvCategory, setSrvCategory] = useState('SMP');
  const [srvDescription, setSrvDescription] = useState('');
  const [srvLogoUrl, setSrvLogoUrl] = useState('');
  const [srvWebsiteUrl, setSrvWebsiteUrl] = useState('');
  const [srvDiscordInvite, setSrvDiscordInvite] = useState('');
  const [srvStatus, setSrvStatus] = useState<PartnerServerStatus>('published');
  const [srvFeatured, setSrvFeatured] = useState(false);
  const [srvBadgeId, setSrvBadgeId] = useState('');
  const [srvBadgePolicy, setSrvBadgePolicy] = useState<PartnerBadgePolicy>('none');
  const [srvMinVisits, setSrvMinVisits] = useState('1');
  const [srvRevokeInactive, setSrvRevokeInactive] = useState(false);

  // New Integration key label
  const [keyLabelInput, setKeyLabelInput] = useState('Production Paper/Velocity Plugin');

  // New Campaign form
  const [showCampaignForm, setShowCampaignForm] = useState(false);
  const [campName, setCampName] = useState('');
  const [campBadgeId, setCampBadgeId] = useState('');
  const [campDescription, setCampDescription] = useState('');
  const [campStartsAt, setCampStartsAt] = useState('');
  const [campEndsAt, setCampEndsAt] = useState('');
  const [campMinutes, setCampMinutes] = useState('60');
  const [campMode, setCampMode] = useState<PartnerCampaignMode>('cumulative');
  const [campVisits, setCampVisits] = useState('1');
  const [campRetain, setCampRetain] = useState(true);

  const canEdit = actorRole === 'admin' || actorRole === 'staff';
  const isAdmin = actorRole === 'admin';
  const publishableBadges = badges.filter(
    (b) => b.isActive && b.isPublished !== false && !b.isArchived,
  );

  const loadServers = useCallback(async () => {
    setLoading(true);
    try {
      const [srvRes, bdgRes] = await Promise.all([
        mapleApiRequest<{servers?: PartnerServerDto[]}>(
          '/api/v1/staff/partners?includeArchived=true',
        ),
        mapleApiRequest<{badges?: StoreBadgeCatalogItem[]}>(
          '/api/v1/staff/badges?includeArchived=false',
        ),
      ]);
      if (srvRes.ok && Array.isArray(srvRes.data.servers)) {
        setServers(srvRes.data.servers);
      }
      if (bdgRes.ok && Array.isArray(bdgRes.data.badges)) {
        setBadges(bdgRes.data.badges);
        const publishedOnly = bdgRes.data.badges.filter(
          (b) => b.isActive && b.isPublished !== false && !b.isArchived,
        );
        if (!campBadgeId && publishedOnly.length > 0) {
          setCampBadgeId(publishedOnly[0].id);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [campBadgeId]);

  const loadServerDetails = useCallback(async (serverId: string) => {
    const [intRes, evtRes, cmpRes] = await Promise.all([
      mapleApiRequest<{integrations?: PartnerIntegrationDto[]}>(
        `/api/v1/staff/partners/${encodeURIComponent(serverId)}/integrations`,
      ),
      mapleApiRequest<{events?: PartnerIntegrationEventDto[]}>(
        `/api/v1/staff/partners/${encodeURIComponent(serverId)}/events?limit=50`,
      ),
      mapleApiRequest<{campaigns?: PartnerCampaignDto[]}>(
        `/api/v1/staff/partners/${encodeURIComponent(serverId)}/campaigns?includeEnded=true`,
      ),
    ]);
    setIntegrations(intRes.ok && Array.isArray(intRes.data.integrations) ? intRes.data.integrations : []);
    setEvents(evtRes.ok && Array.isArray(evtRes.data.events) ? evtRes.data.events : []);
    setCampaigns(cmpRes.ok && Array.isArray(cmpRes.data.campaigns) ? cmpRes.data.campaigns : []);
  }, []);

  useEffect(() => {
    void loadServers();
  }, [loadServers]);

  const selectServer = async (server: PartnerServerDto) => {
    setSelectedServer(server);
    setSelectedCampaignId(null);
    setCampaignProgress([]);
    await loadServerDetails(server.id);
  };

  const resetServerForm = () => {
    setEditingServerId(null);
    setSrvName('');
    setSrvAddress('');
    setSrvCategory('SMP');
    setSrvDescription('');
    setSrvLogoUrl('');
    setSrvWebsiteUrl('');
    setSrvDiscordInvite('');
    setSrvStatus('published');
    setSrvFeatured(false);
    setSrvBadgeId('');
    setSrvBadgePolicy('none');
    setSrvMinVisits('1');
    setSrvRevokeInactive(false);
  };

  const startEditServer = (s: PartnerServerDto) => {
    setEditingServerId(s.id);
    setSrvName(s.name);
    setSrvAddress(s.minecraftAddress);
    setSrvCategory(s.category);
    setSrvDescription(s.description);
    setSrvLogoUrl(s.logoUrl ?? '');
    setSrvWebsiteUrl(s.websiteUrl ?? '');
    setSrvDiscordInvite(s.discordInvite ?? '');
    setSrvStatus(s.status);
    setSrvFeatured(s.isFeatured);
    setSrvBadgeId(s.partnerBadgeId ?? '');
    setSrvBadgePolicy(s.badgePolicy);
    setSrvMinVisits(String(s.badgeMinVisits));
    setSrvRevokeInactive(s.revokeBadgeWhenInactive);
    setShowServerForm(true);
  };

  const handleSaveServer = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    onFeedback(null);
    try {
      const payload = {
        name: srvName.trim(),
        minecraftAddress: srvAddress.trim(),
        category: srvCategory.trim() || 'SMP',
        description: srvDescription.trim(),
        logoUrl: srvLogoUrl.trim() || null,
        websiteUrl: srvWebsiteUrl.trim() || null,
        discordInvite: srvDiscordInvite.trim() || null,
        status: srvStatus,
        isFeatured: srvFeatured,
        partnerBadgeId: srvBadgeId.trim() || null,
        badgePolicy: srvBadgePolicy,
        badgeMinVisits: Math.max(1, Math.round(Number(srvMinVisits) || 1)),
        revokeBadgeWhenInactive: srvRevokeInactive,
      };
      const url = editingServerId
        ? `/api/v1/staff/partners/${encodeURIComponent(editingServerId)}`
        : '/api/v1/staff/partners';
      const method = editingServerId ? 'PATCH' : 'POST';
      const res = await mapleApiRequest<{server?: PartnerServerDto}>(url, {
        method,
        body: JSON.stringify(payload),
      });
      if (!res.ok || !res.data.server) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not save partner server.'});
        return;
      }
      onFeedback({
        ok: true,
        text: editingServerId
          ? `Updated partner server ${res.data.server.name}.`
          : `Created partner server ${res.data.server.name}.`,
      });
      resetServerForm();
      setShowServerForm(false);
      await loadServers();
      setSelectedServer(res.data.server);
      await loadServerDetails(res.data.server.id);
    } finally {
      setBusy(false);
    }
  };

  const handleArchiveServer = async (s: PartnerServerDto) => {
    if (!canEdit) return;
    setBusy(true);
    onFeedback(null);
    try {
      const archive = s.status !== 'archived';
      const res = await mapleApiRequest<{server?: PartnerServerDto}>(
        `/api/v1/staff/partners/${encodeURIComponent(s.id)}/archive`,
        {
          method: 'POST',
          body: JSON.stringify({archive}),
        },
      );
      if (!res.ok || !res.data.server) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not update archive status.'});
        return;
      }
      onFeedback({
        ok: true,
        text: `${s.name} ${archive ? 'archived' : 'restored to draft'}.`,
      });
      await loadServers();
      if (selectedServer?.id === s.id) setSelectedServer(res.data.server);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteServer = async (s: PartnerServerDto) => {
    if (!isAdmin) return;
    setBusy(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{ok?: boolean}>(
        `/api/v1/staff/partners/${encodeURIComponent(s.id)}`,
        {method: 'DELETE', body: JSON.stringify({})},
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Unable to delete partner server.'});
        return;
      }
      onFeedback({ok: true, text: `Deleted partner server ${s.name}.`});
      if (selectedServer?.id === s.id) setSelectedServer(null);
      await loadServers();
    } finally {
      setBusy(false);
    }
  };

  const handleCreateIntegration = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedServer || !canEdit) return;
    setBusy(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{
        integration?: PartnerIntegrationDto;
        plaintextSecret?: string;
      }>(`/api/v1/staff/partners/${encodeURIComponent(selectedServer.id)}/integrations`, {
        method: 'POST',
        body: JSON.stringify({label: keyLabelInput.trim() || 'Partner Plugin Key'}),
      });
      if (!res.ok || !res.data.integration || !res.data.plaintextSecret) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not create integration key.'});
        return;
      }
      setCopiedSecret(false);
      setRevealedSecret({
        serverName: selectedServer.name,
        keyId: res.data.integration.keyId,
        plaintextSecret: res.data.plaintextSecret,
      });
      await loadServerDetails(selectedServer.id);
    } finally {
      setBusy(false);
    }
  };

  const handleRotateSecret = async (integration: PartnerIntegrationDto) => {
    if (!selectedServer || !canEdit) return;
    setBusy(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{
        integration?: PartnerIntegrationDto;
        plaintextSecret?: string;
      }>(
        `/api/v1/staff/partners/${encodeURIComponent(selectedServer.id)}/integrations/${encodeURIComponent(integration.id)}/rotate`,
        {method: 'POST', body: JSON.stringify({})},
      );
      if (!res.ok || !res.data.integration || !res.data.plaintextSecret) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not rotate partner secret.'});
        return;
      }
      setCopiedSecret(false);
      setRevealedSecret({
        serverName: selectedServer.name,
        keyId: res.data.integration.keyId,
        plaintextSecret: res.data.plaintextSecret,
      });
      await loadServerDetails(selectedServer.id);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleIntegration = async (integration: PartnerIntegrationDto) => {
    if (!selectedServer || !canEdit) return;
    setBusy(true);
    try {
      const res = await mapleApiRequest<{integration?: PartnerIntegrationDto}>(
        `/api/v1/staff/partners/${encodeURIComponent(selectedServer.id)}/integrations/${encodeURIComponent(integration.id)}/toggle`,
        {
          method: 'PATCH',
          body: JSON.stringify({isEnabled: !integration.isEnabled}),
        },
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not toggle key status.'});
        return;
      }
      await loadServerDetails(selectedServer.id);
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeIntegration = async (integration: PartnerIntegrationDto) => {
    if (!selectedServer || !canEdit) return;
    setBusy(true);
    try {
      const res = await mapleApiRequest<{integration?: PartnerIntegrationDto}>(
        `/api/v1/staff/partners/${encodeURIComponent(selectedServer.id)}/integrations/${encodeURIComponent(integration.id)}/revoke`,
        {method: 'POST', body: JSON.stringify({})},
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not revoke integration key.'});
        return;
      }
      onFeedback({ok: true, text: `Revoked key ${integration.keyId}.`});
      await loadServerDetails(selectedServer.id);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCampaign = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedServer || !canEdit) return;
    setBusy(true);
    onFeedback(null);
    try {
      const startsAtIso = campStartsAt ? new Date(campStartsAt).toISOString() : new Date().toISOString();
      const endsAtIso = campEndsAt
        ? new Date(campEndsAt).toISOString()
        : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const res = await mapleApiRequest<{campaign?: PartnerCampaignDto}>(
        `/api/v1/staff/partners/${encodeURIComponent(selectedServer.id)}/campaigns`,
        {
          method: 'POST',
          body: JSON.stringify({
            badgeId: campBadgeId,
            name: campName.trim(),
            description: campDescription.trim(),
            startsAtIso,
            endsAtIso,
            requiredPlaytimeMinutes: Math.max(1, Math.round(Number(campMinutes) || 1)),
            playtimeMode: campMode,
            minSeparateVisits: Math.max(1, Math.round(Number(campVisits) || 1)),
            retainAfterEnd: campRetain,
          }),
        },
      );
      if (!res.ok || !res.data.campaign) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not create partner campaign.'});
        return;
      }
      onFeedback({ok: true, text: `Created campaign ${res.data.campaign.name}.`});
      setShowCampaignForm(false);
      setCampName('');
      setCampDescription('');
      await loadServerDetails(selectedServer.id);
    } finally {
      setBusy(false);
    }
  };

  const handleCampaignAction = async (
    campaign: PartnerCampaignDto,
    action: 'pause' | 'resume' | 'extend' | 'end',
  ) => {
    if (!selectedServer || !canEdit) return;
    setBusy(true);
    try {
      const body =
        action === 'extend' ? JSON.stringify({extendMinutes: 1440}) : JSON.stringify({});
      const res = await mapleApiRequest<{campaign?: PartnerCampaignDto}>(
        `/api/v1/staff/partners/${encodeURIComponent(selectedServer.id)}/campaigns/${encodeURIComponent(campaign.id)}/${action}`,
        {method: 'POST', body},
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? `Unable to ${action} campaign.`});
        return;
      }
      onFeedback({ok: true, text: `Campaign ${campaign.name} ${action}d.`});
      await loadServerDetails(selectedServer.id);
    } finally {
      setBusy(false);
    }
  };

  const loadCampaignProgress = async (campaignId: string) => {
    if (!selectedServer) return;
    setSelectedCampaignId(campaignId);
    const res = await mapleApiRequest<{progress?: PartnerCampaignProgressDto[]}>(
      `/api/v1/staff/partners/${encodeURIComponent(selectedServer.id)}/campaigns/${encodeURIComponent(campaignId)}/progress?limit=50`,
    );
    setCampaignProgress(res.ok && Array.isArray(res.data.progress) ? res.data.progress : []);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-extrabold text-slate-950 dark:text-white">
            Partner Servers &amp; Official Plugin Integrations
          </h2>
          <p className="text-xs text-slate-600 dark:text-[#A5A09B]">
            Configure partner servers, generate HMAC plugin keys, and run time-limited playtime badge campaigns.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => {
              if (showServerForm) {
                setShowServerForm(false);
                resetServerForm();
              } else {
                resetServerForm();
                setShowServerForm(true);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-white dark:text-black"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{showServerForm ? 'Cancel' : 'Add Partner Server'}</span>
          </button>
        )}
      </div>

      {/* Create / Edit Partner Server Form */}
      {showServerForm && canEdit && (
        <form
          onSubmit={(e) => void handleSaveServer(e)}
          className="space-y-4 rounded-xl border border-[#E25303]/30 bg-white p-5 dark:border-white/15 dark:bg-[#19191D]"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-extrabold text-slate-950 dark:text-white">
              {editingServerId ? 'Edit Partner Server' : 'New Partner Server'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowServerForm(false);
                resetServerForm();
              }}
              className="rounded p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Server Name
              </label>
              <input
                required
                value={srvName}
                onChange={(e) => setSrvName(e.target.value)}
                placeholder="Maple Partner SMP"
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Minecraft Server Address
              </label>
              <input
                required
                value={srvAddress}
                onChange={(e) => setSrvAddress(e.target.value)}
                placeholder="play.partnerserver.net"
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Category
              </label>
              <input
                value={srvCategory}
                onChange={(e) => setSrvCategory(e.target.value)}
                placeholder="SMP / PvP / SkyBlock"
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Status
              </label>
              <select
                value={srvStatus}
                onChange={(e) => setSrvStatus(e.target.value as PartnerServerStatus)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              >
                <option value="published">Published</option>
                <option value="draft">Draft</option>
                <option value="archived">Archived</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Standing Partner Badge
              </label>
              <select
                value={srvBadgeId}
                onChange={(e) => setSrvBadgeId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              >
                <option value="">None (Use Campaigns or No Standing Badge)</option>
                {publishableBadges.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.category})
                  </option>
                ))}
              </select>
              {publishableBadges.length === 0 && (
                <p className="mt-1 text-[10px] text-slate-500 dark:text-[#A5A09B]">
                  No published badges yet. Create and publish a badge in Staff → Badges first.
                </p>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Standing Badge Policy
              </label>
              <select
                value={srvBadgePolicy}
                onChange={(e) => setSrvBadgePolicy(e.target.value as PartnerBadgePolicy)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              >
                <option value="none">None</option>
                <option value="first_join">First Join</option>
                <option value="min_visits">Minimum Visits</option>
                <option value="only_while_active">Only While Active on Server</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Min Visits (If min_visits policy)
              </label>
              <input
                type="number"
                min={1}
                value={srvMinVisits}
                onChange={(e) => setSrvMinVisits(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Logo URL (Optional)
              </label>
              <input
                value={srvLogoUrl}
                onChange={(e) => setSrvLogoUrl(e.target.value)}
                placeholder="https://..."
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Website / Discord Invite
              </label>
              <input
                value={srvWebsiteUrl}
                onChange={(e) => setSrvWebsiteUrl(e.target.value)}
                placeholder="https://..."
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
              Description
            </label>
            <textarea
              rows={2}
              value={srvDescription}
              onChange={(e) => setSrvDescription(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-4 text-xs text-slate-700 dark:text-[#D2CCC6]">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={srvFeatured}
                  onChange={(e) => setSrvFeatured(e.target.checked)}
                />
                <span>Featured Partner</span>
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={srvRevokeInactive}
                  onChange={(e) => setSrvRevokeInactive(e.target.checked)}
                />
                <span>Revoke standing badge when leaving</span>
              </label>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
            >
              {busy ? 'Saving…' : editingServerId ? 'Save Changes' : 'Create Partner Server'}
            </button>
          </div>
        </form>
      )}

      {/* Servers + Detail Split View */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-2.5 lg:col-span-4">
          {loading ? (
            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-6 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#19191D]/90 dark:text-[#A5A09B]">
              Loading partner servers…
            </div>
          ) : servers.length === 0 ? (
            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-6 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#19191D]/90 dark:text-[#A5A09B]">
              No partner servers registered yet.
            </div>
          ) : (
            servers.map((s) => {
              const active = selectedServer?.id === s.id;
              return (
                <div
                  key={s.id}
                  onClick={() => void selectServer(s)}
                  className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                    active
                      ? 'border-[#E25303] bg-[#FFF3EC] dark:border-[#F09A5A] dark:bg-[#2A1404]'
                      : 'border-slate-900/10 bg-white/95 hover:border-[#E25303]/45 dark:border-white/12 dark:bg-[#19191D]/90'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-display text-sm font-bold text-slate-950 dark:text-white">
                        {s.name}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                        {s.minecraftAddress}
                      </p>
                    </div>
                    <span className="rounded bg-slate-900/8 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-slate-700 dark:bg-white/10 dark:text-[#D2CCC6]">
                      {s.status}
                    </span>
                  </div>

                  {canEdit && (
                    <div
                      className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-900/10 pt-2.5 dark:border-white/10"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => startEditServer(s)}
                        className="inline-flex items-center gap-1 rounded border border-slate-900/12 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                      >
                        <Edit3 className="h-3 w-3" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleArchiveServer(s)}
                        className="inline-flex items-center gap-1 rounded border border-slate-900/12 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                      >
                        {s.status === 'archived' ? (
                          <>
                            <ArchiveRestore className="h-3 w-3" />
                            <span>Restore</span>
                          </>
                        ) : (
                          <>
                            <Archive className="h-3 w-3" />
                            <span>Archive</span>
                          </>
                        )}
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteServer(s)}
                          aria-label={`Delete ${s.name}`}
                          className="inline-flex items-center gap-1 rounded border border-red-500/30 bg-red-50 px-2 py-1 text-[10px] font-semibold text-red-700 dark:bg-red-950/40 dark:text-red-300"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Selected Partner Server Management */}
        <div className="lg:col-span-8">
          {!selectedServer ? (
            <div className="flex min-h-[300px] flex-col items-center justify-center rounded-xl border border-slate-900/10 bg-white/95 p-8 text-center dark:border-white/12 dark:bg-[#19191D]/90">
              <Server className="mb-2 h-8 w-8 text-slate-400" aria-hidden="true" />
              <p className="text-sm font-bold text-slate-950 dark:text-white">
                Select a Partner Server
              </p>
              <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-[#A5A09B]">
                Manage HMAC plugin integration keys, inspect signed plugin heartbeat events, and configure
                time-limited playtime badge campaigns.
              </p>
            </div>
          ) : (
            <div className="space-y-4 rounded-xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/12 dark:bg-[#19191D]/90">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-900/10 pb-3 dark:border-white/10">
                <div>
                  <h3 className="font-display text-base font-extrabold text-slate-950 dark:text-white">
                    {selectedServer.name}
                  </h3>
                  <p className="font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                    {selectedServer.minecraftAddress} · Policy: {selectedServer.badgePolicy}
                  </p>
                </div>

                <div className="flex gap-1 rounded-lg border border-slate-900/10 bg-slate-50 p-1 text-xs dark:border-white/12 dark:bg-[#141416]">
                  {(
                    [
                      {id: 'integrations', label: 'Plugin Keys'},
                      {id: 'campaigns', label: 'Badge Campaigns'},
                      {id: 'events', label: 'Recent Events'},
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDetailTab(t.id)}
                      className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                        detailTab === t.id
                          ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                          : 'text-slate-600 hover:text-slate-950 dark:text-[#A5A09B] dark:hover:text-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Integrations Tab */}
              {detailTab === 'integrations' && (
                <div className="space-y-4">
                  {canEdit && (
                    <form onSubmit={(e) => void handleCreateIntegration(e)} className="flex flex-wrap gap-2">
                      <input
                        value={keyLabelInput}
                        onChange={(e) => setKeyLabelInput(e.target.value)}
                        placeholder="Integration label (e.g. EU Survival)"
                        className="min-w-[200px] flex-1 rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        <span>Generate Plugin Key</span>
                      </button>
                    </form>
                  )}

                  {integrations.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                      No plugin integration keys created for this partner server yet.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {integrations.map((intg) => (
                        <div
                          key={intg.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-900/10 bg-slate-50 p-3.5 text-xs dark:border-white/10 dark:bg-[#141416]"
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-slate-950 dark:text-white">
                                {intg.label}
                              </span>
                              <span className="rounded bg-white px-2 py-0.5 font-mono text-[10px] text-slate-700 dark:bg-[#202024] dark:text-[#D2CCC6]">
                                {intg.keyId} · ••••{intg.secretLast4}
                              </span>
                              <span
                                className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                                  intg.revokedAtIso
                                    ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                                    : intg.isEnabled
                                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                }`}
                              >
                                {intg.revokedAtIso
                                  ? 'Revoked'
                                  : intg.isEnabled
                                    ? 'Enabled'
                                    : 'Disabled'}
                              </span>
                            </div>
                            <p className="mt-1 font-mono text-[10px] text-slate-500 dark:text-[#A5A09B]">
                              Last event:{' '}
                              {intg.lastEventAtIso
                                ? `${new Date(intg.lastEventAtIso).toLocaleString()} (${intg.lastEventStatus ?? 'ok'})`
                                : 'Never'}
                            </p>
                          </div>

                          {canEdit && !intg.revokedAtIso && (
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleRotateSecret(intg)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#E25303] dark:border-white/15 dark:bg-[#202024] dark:text-white"
                              >
                                <RefreshCw className="h-3 w-3" />
                                <span>Rotate Secret</span>
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleToggleIntegration(intg)}
                                className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:border-white/15 dark:bg-[#202024] dark:text-white"
                              >
                                {intg.isEnabled ? 'Disable' : 'Enable'}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleRevokeIntegration(intg)}
                                className="rounded-lg border border-red-500/30 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:bg-red-950/40 dark:text-red-300"
                              >
                                Revoke
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Campaigns Tab */}
              {detailTab === 'campaigns' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-slate-600 dark:text-[#A5A09B]">
                      Time-limited playtime badge campaigns evaluated from official plugin session events.
                    </p>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => setShowCampaignForm((p) => !p)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-bold text-white dark:bg-white dark:text-black"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>{showCampaignForm ? 'Cancel' : 'New Campaign'}</span>
                      </button>
                    )}
                  </div>

                  {showCampaignForm && canEdit && (
                    <form
                      onSubmit={(e) => void handleCreateCampaign(e)}
                      className="space-y-3 rounded-xl border border-[#E25303]/25 bg-slate-50 p-4 dark:border-white/12 dark:bg-[#141416]"
                    >
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-[#A5A09B]">
                            Campaign Title
                          </label>
                          <input
                            required
                            value={campName}
                            onChange={(e) => setCampName(e.target.value)}
                            placeholder="Weekend Launch Playtime Badge"
                            className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-[#A5A09B]">
                            Reward Badge (Published Only)
                          </label>
                          <select
                            required
                            value={campBadgeId}
                            onChange={(e) => setCampBadgeId(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                          >
                            {publishableBadges.length === 0 ? (
                              <option value="">No published badges available</option>
                            ) : (
                              publishableBadges.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.name} ({b.category})
                                </option>
                              ))
                            )}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-[#A5A09B]">
                            Starts At
                          </label>
                          <input
                            type="datetime-local"
                            value={campStartsAt}
                            onChange={(e) => setCampStartsAt(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-[#A5A09B]">
                            Ends At
                          </label>
                          <input
                            type="datetime-local"
                            value={campEndsAt}
                            onChange={(e) => setCampEndsAt(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-[#A5A09B]">
                            Required Playtime (Minutes)
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={campMinutes}
                            onChange={(e) => setCampMinutes(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-[#A5A09B]">
                            Playtime Mode
                          </label>
                          <select
                            value={campMode}
                            onChange={(e) => setCampMode(e.target.value as PartnerCampaignMode)}
                            className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                          >
                            <option value="cumulative">Cumulative Across Sessions</option>
                            <option value="continuous">Continuous Single Session</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-[#A5A09B]">
                            Minimum Separate Visits
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={campVisits}
                            onChange={(e) => setCampVisits(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                          />
                        </div>
                        <div className="flex items-end">
                          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                            <input
                              type="checkbox"
                              checked={campRetain}
                              onChange={(e) => setCampRetain(e.target.checked)}
                            />
                            <span>Retain badge after campaign ends</span>
                          </label>
                        </div>
                      </div>
                      <textarea
                        rows={2}
                        value={campDescription}
                        onChange={(e) => setCampDescription(e.target.value)}
                        placeholder="Campaign rules or announcement copy..."
                        className="w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="rounded-lg bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602] dark:bg-white dark:text-black"
                      >
                        Create Badge Campaign
                      </button>
                    </form>
                  )}

                  {campaigns.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                      No badge campaigns configured yet.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {campaigns.map((c) => (
                        <div
                          key={c.id}
                          className="rounded-xl border border-slate-900/10 bg-slate-50 p-4 text-xs dark:border-white/10 dark:bg-[#141416]"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <EquippedBadgeEmblem
                                  badge={badges.find((b) => b.id === c.badgeId) ?? null}
                                  sizeClassName="h-5 w-5"
                                />
                                <span className="font-bold text-slate-950 dark:text-white">
                                  {c.name}
                                </span>
                                <span className="rounded bg-white px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-slate-700 dark:bg-[#202024] dark:text-[#D2CCC6]">
                                  {c.status}
                                </span>
                              </div>
                              <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                                Badge: {c.badgeId} · {c.requiredPlaytimeMinutes}m ({c.playtimeMode}) ·{' '}
                                {c.minSeparateVisits} visit(s) ·{' '}
                                {c.retainAfterEnd ? 'Permanent reward' : 'Campaign-only'}
                              </p>
                              <p className="mt-0.5 font-mono text-[10px] text-slate-500 dark:text-[#A5A09B]">
                                {new Date(c.startsAtIso).toLocaleString()} -&gt;{' '}
                                {new Date(c.endsAtIso).toLocaleString()}
                              </p>
                            </div>

                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => void loadCampaignProgress(c.id)}
                                className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:border-white/15 dark:bg-[#202024] dark:text-white"
                              >
                                Progress
                              </button>
                              {canEdit && c.status !== 'ended' && (
                                <>
                                  {c.status === 'paused' ? (
                                    <button
                                      type="button"
                                      onClick={() => void handleCampaignAction(c, 'resume')}
                                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                                    >
                                      <Play className="h-3 w-3" />
                                      <span>Resume</span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => void handleCampaignAction(c, 'pause')}
                                      className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                                    >
                                      <Pause className="h-3 w-3" />
                                      <span>Pause</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => void handleCampaignAction(c, 'extend')}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:border-white/15 dark:bg-[#202024] dark:text-white"
                                  >
                                    <Clock className="h-3 w-3" />
                                    <span>+24h</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleCampaignAction(c, 'end')}
                                    className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:bg-red-950/40 dark:text-red-300"
                                  >
                                    <Square className="h-3 w-3" />
                                    <span>End</span>
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          {selectedCampaignId === c.id && (
                            <div className="mt-3 border-t border-slate-900/10 pt-3 dark:border-white/10">
                              <p className="text-[11px] font-bold uppercase text-slate-500 dark:text-[#A5A09B]">
                                Player Progress ({campaignProgress.length})
                              </p>
                              {campaignProgress.length === 0 ? (
                                <p className="mt-1 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                                  No player progress recorded yet.
                                </p>
                              ) : (
                                <div className="mt-2 space-y-1">
                                  {campaignProgress.map((prog) => (
                                    <div
                                      key={prog.minecraftUuid}
                                      className="flex items-center justify-between font-mono text-[11px] text-slate-700 dark:text-[#D2CCC6]"
                                    >
                                      <span>
                                        {prog.lastUsername ?? prog.minecraftUuid} ·{' '}
                                        {Math.floor(prog.eligibleSecondsTotal / 60)}m cumulative /{' '}
                                        {Math.floor(prog.maxContinuousSeconds / 60)}m continuous ·{' '}
                                        {prog.separateVisitCount} visit(s)
                                      </span>
                                      <span
                                        className={
                                          prog.eligibleUnlocked
                                            ? 'font-bold text-emerald-600 dark:text-emerald-300'
                                            : 'text-slate-500'
                                        }
                                      >
                                        {prog.eligibleUnlocked ? 'UNLOCKED' : 'IN PROGRESS'}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Events Tab */}
              {detailTab === 'events' && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-900/10 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/10 dark:text-[#A5A09B]">
                      <tr>
                        <th className="px-3 py-2">Received</th>
                        <th className="px-3 py-2">Type</th>
                        <th className="px-3 py-2">Player</th>
                        <th className="px-3 py-2">Result</th>
                        <th className="px-3 py-2">Badge</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-900/10 dark:divide-white/10">
                      {events.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-6 text-center text-slate-500 dark:text-[#A5A09B]">
                            <Activity className="mx-auto mb-1 h-4 w-4 opacity-50" />
                            No plugin events received yet.
                          </td>
                        </tr>
                      ) : (
                        events.map((ev) => (
                          <tr key={ev.id}>
                            <td className="px-3 py-2 font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                              {new Date(ev.receivedAtIso).toLocaleString()}
                            </td>
                            <td className="px-3 py-2 font-mono text-[11px] text-slate-950 dark:text-white">
                              {ev.eventType}
                            </td>
                            <td className="px-3 py-2 text-slate-700 dark:text-[#D2CCC6]">
                              {ev.minecraftUsername ?? ev.minecraftUuid ?? '—'}
                            </td>
                            <td className="px-3 py-2 font-mono text-[11px] text-[#E25303] dark:text-[#F09A5A]">
                              {ev.processingResult}
                            </td>
                            <td className="px-3 py-2 font-mono text-[11px] text-slate-600 dark:text-[#A5A09B]">
                              {ev.badgeGrantedId ?? '—'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <StaffServerBannersPanel actorRole={actorRole} partners={servers} onFeedback={onFeedback} />

      {/* One-Time Plaintext Secret Reveal Modal */}
      {revealedSecret && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Partner Plugin Secret Created"
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[#E25303]/40 bg-white p-6 shadow-2xl dark:border-white/20 dark:bg-[#19191D]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-[#E25303] dark:text-[#F09A5A]">
                  Save This Secret Now
                </p>
                <h3 className="mt-1 font-display text-lg font-extrabold text-slate-950 dark:text-white">
                  {revealedSecret.serverName} · {revealedSecret.keyId}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRevealedSecret(null)}
                aria-label="Close secret dialog"
                className="rounded p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-400/25 dark:bg-amber-950/35 dark:text-amber-200">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                This plaintext HMAC signing secret is shown <strong>only once</strong>. After you close
                this dialog, you must rotate the key to issue a new secret.
              </span>
            </div>

            <div className="mt-4 rounded-xl border border-slate-900/12 bg-slate-50 p-3 dark:border-white/15 dark:bg-[#141416]">
              <p className="font-mono text-[10px] uppercase text-slate-500 dark:text-[#A5A09B]">
                X-Maple-Partner-Key
              </p>
              <p className="mt-0.5 font-mono text-xs font-bold text-slate-950 dark:text-white">
                {revealedSecret.keyId}
              </p>
              <p className="mt-2 font-mono text-[10px] uppercase text-slate-500 dark:text-[#A5A09B]">
                HMAC-SHA256 Shared Secret
              </p>
              <div className="mt-1 flex items-center justify-between gap-2">
                <code className="break-all font-mono text-xs font-bold text-[#E25303] dark:text-[#F09A5A]">
                  {revealedSecret.plaintextSecret}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(revealedSecret.plaintextSecret);
                    setCopiedSecret(true);
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:border-white/15 dark:bg-[#202024] dark:text-white"
                >
                  {copiedSecret ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedSecret ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>

            <p className="mt-3 font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
              Sign requests to <span className="font-bold">POST /api/v1/partner/events</span> with{' '}
              <code>X-Maple-Signature: sha256=HMAC_SHA256(secret, &quot;$&#123;timestamp&#125;.$&#123;rawBody&#125;&quot;)</code>
            </p>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setRevealedSecret(null)}
                className="rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602] dark:bg-white dark:text-black"
              >
                I Have Saved the Secret
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
