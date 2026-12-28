import {
  ArrowLeftRight,
  BellOff,
  Check,
  MessageSquare,
  Search,
  Send,
  SmilePlus,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {FormEvent, useCallback, useEffect, useRef, useState} from 'react';
import {usePlatform} from '../../context/PlatformContext';
import {
  dashboardApiFetch,
  type DashboardDmMessage,
  type DashboardFriendEntry,
  type DashboardFriendRequestEntry,
  type DashboardPlayerCard,
  type DashboardPresence,
  getPlayerAvatarUrl,
} from '../../lib/dashboardApi';
import type {CustomStatusDto} from '../../types/platform';
import {CUSTOM_STATUS_UPDATED_EVENT} from '../CustomStatusModal';
import {ServerLogoBadge} from '../ServerLogoBadge';

interface FriendsTabProps {
  myMinecraftUuid: string;
  onQuickTrade: (player: {minecraftUuid: string; username: string}) => void;
}

function normalizeMcUuid(raw: string | null | undefined): string {
  return (raw ?? '').trim().toLowerCase().replace(/-/g, '');
}

function presenceDotClass(status: string | undefined): string {
  const s = (status ?? '').toLowerCase();
  if (s === 'online' || s === 'in_game') return 'bg-emerald-500';
  if (s === 'idle' || s === 'away') return 'bg-amber-400';
  if (s === 'dnd') return 'bg-red-500';
  return 'bg-slate-400 dark:bg-slate-600';
}

function presenceLabel(status: string | undefined, serverAddress?: string | null): string {
  const s = (status ?? '').toLowerCase();
  if (s === 'in_game') return serverAddress ? `Playing on ${serverAddress}` : 'In-game';
  if (s === 'online') return 'Online';
  if (s === 'idle' || s === 'away') return 'Away';
  if (s === 'dnd') return 'Do not disturb';
  return 'Offline';
}

function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
}

const VALID_HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function resolveSafeStatusColor(hex: string | null | undefined): string {
  return hex && VALID_HEX_COLOR_RE.test(hex.trim()) ? hex.trim().toUpperCase() : '#22C55E';
}

function resolvePlayerCustomStatus(
  player?: DashboardPlayerCard | null,
  presence?: DashboardPresence | null,
): CustomStatusDto | null {
  return player?.customStatus ?? presence?.customStatus ?? null;
}

function renderCustomStatusBadge(customStatus: CustomStatusDto | null | undefined) {
  if (!customStatus?.label) return null;
  const color = resolveSafeStatusColor(customStatus.colorHex);
  return (
    <span
      title={`${customStatus.label}${customStatus.muteNotifications ? ' · Do not disturb' : ''}`}
      className="inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold leading-tight"
      style={{
        borderColor: `${color}55`,
        backgroundColor: `${color}18`,
        color,
      }}
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 shrink-0 rounded-full"
        style={{backgroundColor: color}}
      />
      <span className="truncate">{customStatus.label}</span>
      {customStatus.muteNotifications && (
        <BellOff
          className="h-2.5 w-2.5 shrink-0"
          aria-label="Do not disturb"
        />
      )}
    </span>
  );
}

export function FriendsTab({myMinecraftUuid, onQuickTrade}: FriendsTabProps) {
  const {account, openCustomStatusModal} = usePlatform();
  const isMaplePlusSubscriber = Boolean(account?.maplePlus || account?.maplePlusActive);
  const myCustomStatus = isMaplePlusSubscriber ? account?.customStatus ?? null : null;

  const [friends, setFriends] = useState<DashboardFriendEntry[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<DashboardFriendRequestEntry[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<DashboardFriendRequestEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<
    {player: DashboardPlayerCard; relationship?: string}[]
  >([]);
  const [searching, setSearching] = useState(false);
  const [searchNote, setSearchNote] = useState<string | null>(null);

  const [selectedFriend, setSelectedFriend] = useState<DashboardFriendEntry | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<DashboardDmMessage[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [canSendDm, setCanSendDm] = useState(true);
  const [dmDisabledReason, setDmDisabledReason] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const eventCursorRef = useRef<string | null>(null);
  const activeChatReqRef = useRef(0);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const chatPanelRef = useRef<HTMLDivElement | null>(null);
  const myNormalizedUuid = normalizeMcUuid(myMinecraftUuid);

  const loadFriendsAndRequests = useCallback(async () => {
    setError(null);
    const [friendsRes, reqRes] = await Promise.all([
      dashboardApiFetch<{friends?: DashboardFriendEntry[]}>('/api/v1/client/social/friends'),
      dashboardApiFetch<{
        incoming?: DashboardFriendRequestEntry[];
        outgoing?: DashboardFriendRequestEntry[];
      }>('/api/v1/client/social/friends/requests'),
    ]);
    if (!friendsRes.ok) {
      setError(friendsRes.data.error ?? 'Unable to load friends right now.');
      setLoading(false);
      return;
    }
    const nextFriends = friendsRes.data.friends ?? [];
    setFriends(nextFriends);
    setIncomingRequests(reqRes.data.incoming ?? []);
    setOutgoingRequests(reqRes.data.outgoing ?? []);
    setSelectedFriend((prev) => {
      if (!prev) return nextFriends[0] ?? null;
      return nextFriends.find((f) => f.player.minecraftUuid === prev.player.minecraftUuid) ?? nextFriends[0] ?? null;
    });
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadFriendsAndRequests();
  }, [loadFriendsAndRequests]);

  useEffect(() => {
    const onCustomStatusUpdated = () => {
      void loadFriendsAndRequests();
    };
    window.addEventListener(CUSTOM_STATUS_UPDATED_EVENT, onCustomStatusUpdated);
    return () => {
      window.removeEventListener(CUSTOM_STATUS_UPDATED_EVENT, onCustomStatusUpdated);
    };
  }, [loadFriendsAndRequests]);

  const openChatWithFriend = useCallback(async (friend: DashboardFriendEntry) => {
    const reqId = ++activeChatReqRef.current;
    setSelectedFriend(friend);
    setChatLoading(true);
    setChatError(null);
    setCanSendDm(true);
    setDmDisabledReason(null);
    const convRes = await dashboardApiFetch<{
      conversation?: {id: string; canSendDirectMessage?: boolean; dmDisabledReason?: string | null};
    }>('/api/v1/client/social/conversations', {
      method: 'POST',
      body: JSON.stringify({peerUuid: friend.player.minecraftUuid}),
    });
    if (reqId !== activeChatReqRef.current) return;
    if (!convRes.ok || !convRes.data.conversation?.id) {
      setConversationId(null);
      setMessages([]);
      setChatError(convRes.data.error ?? 'Unable to open chat.');
      setChatLoading(false);
      return;
    }
    const conv = convRes.data.conversation;
    setConversationId(conv.id);
    setCanSendDm(conv.canSendDirectMessage !== false);
    setDmDisabledReason(conv.dmDisabledReason ?? null);
    const msgRes = await dashboardApiFetch<{messages?: DashboardDmMessage[]}>(
      `/api/v1/client/social/conversations/${encodeURIComponent(conv.id)}/messages?limit=50`,
    );
    if (reqId !== activeChatReqRef.current) return;
    if (!msgRes.ok) {
      setChatError(msgRes.data.error ?? 'Unable to load messages.');
      setChatLoading(false);
      return;
    }
    const loaded = msgRes.data.messages ?? [];
    setMessages(loaded);
    setChatLoading(false);
    if (loaded.length > 0) {
      const last = loaded[loaded.length - 1];
      void dashboardApiFetch(
        `/api/v1/client/social/conversations/${encodeURIComponent(conv.id)}/read`,
        {
          method: 'POST',
          body: JSON.stringify({lastReadMessageId: last.id}),
        },
      );
    }
  }, []);

  useEffect(() => {
    if (!selectedFriend) {
      activeChatReqRef.current += 1;
      setConversationId(null);
      setMessages([]);
      setChatError(null);
      setCanSendDm(true);
      setDmDisabledReason(null);
      return;
    }
    void openChatWithFriend(selectedFriend);
  }, [selectedFriend?.player.minecraftUuid, openChatWithFriend]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({behavior: 'smooth', block: 'nearest'});
  }, [messages.length, conversationId]);

  // Real-time delta event polling using existing /api/v1/client/social/events
  useEffect(() => {
    const interval = window.setInterval(async () => {
      if (document.hidden) return;
      const qs = eventCursorRef.current
        ? `?after=${encodeURIComponent(eventCursorRef.current)}`
        : '';
      const res = await dashboardApiFetch<{
        cursorIso?: string;
        events?: {
          type: string;
          conversationId?: string;
          message?: DashboardDmMessage;
        }[];
      }>(`/api/v1/client/social/events${qs}`);
      if (!res.ok) return;
      if (res.data.cursorIso) {
        eventCursorRef.current = res.data.cursorIso;
      }
      const events = res.data.events ?? [];
      if (events.length === 0) return;

      let shouldRefreshFriends = false;
      for (const evt of events) {
        if (
          evt.type === 'dm_message' &&
          evt.message &&
          conversationId &&
          evt.message.conversationId === conversationId
        ) {
          setMessages((prev) =>
            prev.some((m) => m.id === evt.message!.id) ? prev : [...prev, evt.message!],
          );
        } else if (
          evt.type === 'friend_request' ||
          evt.type === 'friendship_created' ||
          evt.type === 'presence_update'
        ) {
          shouldRefreshFriends = true;
        }
      }
      if (shouldRefreshFriends) {
        void loadFriendsAndRequests();
      }
    }, 5000);
    return () => window.clearInterval(interval);
  }, [conversationId, loadFriendsAndRequests]);

  const handleSearch = async (event: FormEvent) => {
    event.preventDefault();
    const cleaned = searchQuery.trim();
    if (cleaned.length < 2) {
      setSearchNote('Enter at least 2 characters to search players.');
      setSearchResults([]);
      return;
    }
    setSearching(true);
    setSearchNote(null);
    const res = await dashboardApiFetch<{
      players?: {
        player?: DashboardPlayerCard;
        minecraftUuid?: string;
        username?: string;
        skinUrl?: string;
        skinVariant?: 'classic' | 'slim';
        mapleVerified?: boolean;
        customStatus?: CustomStatusDto | null;
        relationshipStatus?: string;
        relationship?: {status?: string};
      }[];
    }>(`/api/v1/client/social/players/search?q=${encodeURIComponent(cleaned)}&limit=8`);
    setSearching(false);
    if (!res.ok) {
      setSearchNote(res.data.error ?? 'Search failed.');
      return;
    }
    const normalized: {player: DashboardPlayerCard; relationship?: string}[] = [];
    for (const entry of res.data.players ?? []) {
      const player =
        entry.player ??
        (entry.minecraftUuid && entry.username
          ? {
              minecraftUuid: entry.minecraftUuid,
              username: entry.username,
              skinUrl: entry.skinUrl ?? '',
              skinVariant: entry.skinVariant ?? 'classic',
              mapleVerified: Boolean(entry.mapleVerified),
              customStatus: entry.customStatus ?? null,
            }
          : null);
      if (!player) continue;
      normalized.push({
        player,
        relationship: entry.relationshipStatus ?? entry.relationship?.status,
      });
    }
    setSearchResults(normalized);
    if (normalized.length === 0) {
      setSearchNote('No verified Maple players matched your search.');
    }
  };

  const handleSendFriendRequest = async (targetUuid: string, username: string) => {
    setBusyId(targetUuid);
    setActionMessage(null);
    const res = await dashboardApiFetch('/api/v1/client/social/friends/requests', {
      method: 'POST',
      body: JSON.stringify({targetUuid}),
    });
    setBusyId(null);
    if (!res.ok) {
      setActionMessage(res.data.error ?? 'Could not send friend request.');
      return;
    }
    setActionMessage(`Friend request sent to ${username}.`);
    setSearchResults((prev) =>
      prev.map((item) =>
        item.player.minecraftUuid === targetUuid ? {...item, relationship: 'outgoing_request'} : item,
      ),
    );
    void loadFriendsAndRequests();
  };

  const handleRespondRequest = async (requestId: string, action: 'accept' | 'reject' | 'cancel') => {
    setBusyId(requestId);
    setActionMessage(null);
    const res =
      action === 'cancel'
        ? await dashboardApiFetch(`/api/v1/client/social/friends/requests/${encodeURIComponent(requestId)}`, {
            method: 'DELETE',
          })
        : await dashboardApiFetch(
            `/api/v1/client/social/friends/requests/${encodeURIComponent(requestId)}/${action}`,
            {method: 'POST'},
          );
    setBusyId(null);
    if (!res.ok) {
      setActionMessage(res.data.error ?? 'Could not update friend request.');
      return;
    }
    void loadFriendsAndRequests();
  };

  const [confirmRemoveFriend, setConfirmRemoveFriend] = useState<DashboardFriendEntry | null>(null);

  useEffect(() => {
    if (!confirmRemoveFriend) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && busyId !== confirmRemoveFriend.player.minecraftUuid) {
        setConfirmRemoveFriend(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmRemoveFriend, busyId]);

  const handleConfirmRemoveFriend = async () => {
    const friend = confirmRemoveFriend;
    if (!friend) return;
    setBusyId(friend.player.minecraftUuid);
    const res = await dashboardApiFetch(
      `/api/v1/client/social/friends/${encodeURIComponent(friend.player.minecraftUuid)}`,
      {method: 'DELETE'},
    );
    setBusyId(null);
    setConfirmRemoveFriend(null);
    if (!res.ok) {
      setActionMessage(res.data.error ?? 'Could not remove friend.');
      return;
    }
    setActionMessage(`Removed ${friend.player.username} from friends.`);
    void loadFriendsAndRequests();
  };

  const handleSendMessage = async (event: FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (!conversationId || !text || sending) return;
    setSending(true);
    setChatError(null);
    const clientNonce = `web_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const res = await dashboardApiFetch<{message?: DashboardDmMessage}>(
      `/api/v1/client/social/conversations/${encodeURIComponent(conversationId)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({body: text, clientNonce}),
      },
    );
    setSending(false);
    if (!res.ok) {
      setChatError(res.data.error ?? 'Message could not be sent.');
      return;
    }
    setDraft('');
    if (res.data.message) {
      const msg = res.data.message;
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[290px_1fr] xl:grid-cols-[310px_1fr]">
      {/* Left column: Search, Requests, and Friends List */}
      <div className="flex flex-col gap-4">
        <div className="maple-dash-surface maple-widget-snow-cap rounded-2xl border border-white/80 bg-white/[0.97] p-4 ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]">
          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-[#8E8882]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Add friend by username..."
                className="h-10 w-full rounded-xl border border-[#E25303]/16 bg-[#FFF8F4] pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1] dark:placeholder:text-[#88827C] dark:focus:border-[#F09A5A]"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="inline-flex h-10 shrink-0 items-center justify-center rounded-xl bg-[#E25303] px-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60 dark:bg-[#C65A24] dark:hover:bg-[#E47735]"
            >
              {searching ? '...' : 'Find'}
            </button>
          </form>

          {searchNote && (
            <p className="mt-2.5 text-xs text-slate-500 dark:text-[#A5A09B]">{searchNote}</p>
          )}
          {actionMessage && (
            <p className="mt-2.5 rounded-lg bg-[#FFF3EC] px-2.5 py-1.5 text-xs font-medium text-[#B44100] dark:bg-[#E25303]/18 dark:text-[#F09A5A]">
              {actionMessage}
            </p>
          )}

          {searchResults.length > 0 && (
            <div className="mt-3 flex flex-col gap-1.5 border-t border-[#E25303]/12 pt-3 dark:border-[#302A27]">
              {searchResults.map(({player, relationship}) => {
                const isSelf = normalizeMcUuid(player.minecraftUuid) === myNormalizedUuid;
                const isFriend = relationship === 'friends';
                const isPending = relationship === 'outgoing_request' || relationship === 'incoming_request';
                return (
                  <div
                    key={player.minecraftUuid}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[#FFF8F4] px-2.5 py-2 dark:bg-[#202024]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <img
                        src={getPlayerAvatarUrl(player)}
                        alt={player.username}
                        className="h-7 w-7 shrink-0 rounded-md object-cover"
                      />
                      <div className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {player.username}
                        </span>
                        {player.customStatus && (
                          <div className="mt-0.5 max-w-[140px]">
                            {renderCustomStatusBadge(player.customStatus)}
                          </div>
                        )}
                      </div>
                    </div>
                    {isSelf ? (
                      <span className="text-[11px] font-medium text-slate-400">You</span>
                    ) : isFriend ? (
                      <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                        Friend
                      </span>
                    ) : isPending ? (
                      <span className="text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                        Pending
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === player.minecraftUuid}
                        onClick={() => handleSendFriendRequest(player.minecraftUuid, player.username)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#FFF3EC] px-2.5 py-1 text-xs font-semibold text-[#E25303] transition-colors hover:bg-[#FFE3D1] dark:bg-[#E25303]/20 dark:text-[#F09A5A] dark:hover:bg-[#E25303]/30"
                      >
                        <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Add</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {(incomingRequests.length > 0 || outgoingRequests.length > 0) && (
          <div className="rounded-2xl border border-[#E25303]/20 bg-[#FFF8F4] p-4 dark:border-[#302A27] dark:bg-[#202024]">
            <h3 className="text-xs font-bold tracking-wide text-[#E25303] uppercase dark:text-[#F09A5A]">
              Friend Requests
            </h3>
            <div className="mt-2.5 flex flex-col gap-2">
              {incomingRequests.map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-white p-2.5 shadow-2xs dark:bg-[#19191D]"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <img
                      src={getPlayerAvatarUrl(req.player)}
                      alt={req.player.username}
                      className="h-7 w-7 shrink-0 rounded-md"
                    />
                    <div className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {req.player.username}
                      </span>
                      {req.player.customStatus && (
                        <div className="mt-0.5 max-w-[140px]">
                          {renderCustomStatusBadge(req.player.customStatus)}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => handleRespondRequest(req.id, 'accept')}
                      aria-label={`Accept request from ${req.player.username}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => handleRespondRequest(req.id, 'reject')}
                      aria-label={`Decline request from ${req.player.username}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-200 text-slate-700 hover:bg-slate-300 dark:bg-white/10 dark:text-[#D2CCC6]"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
              {outgoingRequests.map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-white/80 p-2.5 dark:bg-[#19191D]/80"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <img
                      src={getPlayerAvatarUrl(req.player)}
                      alt={req.player.username}
                      className="h-7 w-7 rounded-md opacity-85"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-800 dark:text-[#E8E4DF]">
                        {req.player.username}
                      </p>
                      {req.player.customStatus ? (
                        <div className="mt-0.5 max-w-[150px]">
                          {renderCustomStatusBadge(req.player.customStatus)}
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-500 dark:text-[#9F9A94]">Sent request</p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === req.id}
                    onClick={() => handleRespondRequest(req.id, 'cancel')}
                    className="rounded-lg px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 dark:text-[#A5A09B] dark:hover:bg-white/10 dark:hover:text-white"
                  >
                    Cancel
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="maple-dash-surface maple-widget-snow-cap rounded-2xl border border-white/80 bg-white/[0.97] p-4 ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-[#F5F3F1]">
              <Users className="h-4 w-4 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
              <span>Friends ({friends.length})</span>
            </h3>
            {isMaplePlusSubscriber && (
              <button
                type="button"
                onClick={openCustomStatusModal}
                title={
                  myCustomStatus
                    ? `Edit custom status: ${myCustomStatus.label}`
                    : 'Set custom status'
                }
                className="inline-flex max-w-[140px] items-center gap-1.5 rounded-full border border-[#E25303]/20 bg-[#FFF8F4] px-2.5 py-1 text-[11px] font-semibold text-slate-800 transition-colors hover:border-[#E25303]/50 hover:bg-[#FFF3EC] dark:hover:bg-[#E47735]/15 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#EAE4DE] dark:hover:border-[#F09A5A]/50"
              >
                {myCustomStatus ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{backgroundColor: resolveSafeStatusColor(myCustomStatus.colorHex)}}
                    />
                    <span className="truncate">{myCustomStatus.label}</span>
                    {myCustomStatus.muteNotifications && (
                      <BellOff className="h-2.5 w-2.5 shrink-0 text-red-500 dark:text-red-400" aria-hidden="true" />
                    )}
                  </>
                ) : (
                  <>
                    <SmilePlus className="h-3.5 w-3.5 shrink-0 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
                    <span className="truncate">Custom status</span>
                  </>
                )}
              </button>
            )}
          </div>

          {error && <p className="mt-3 text-xs text-red-600 dark:text-red-400">{error}</p>}

          {loading ? (
            <div className="mt-3 flex flex-col gap-2">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-white/[0.06]" />
              ))}
            </div>
          ) : friends.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-[#E25303]/20 p-4 text-center text-xs text-slate-500 dark:border-[#302A27] dark:text-[#A5A09B]">
              No friends yet. Search a Maple player above to send a friend request.
            </p>
          ) : (
            <div className="mt-3 flex flex-col gap-1.5">
              {friends.map((friend) => {
                const isSelected =
                  selectedFriend?.player.minecraftUuid === friend.player.minecraftUuid;
                const friendCustomStatus = resolvePlayerCustomStatus(
                  friend.player,
                  friend.presence,
                );
                return (
                  <div
                    key={friend.friendshipId}
                    className={`group flex items-center gap-2.5 rounded-xl p-2 transition-colors ${
                      isSelected
                        ? 'bg-[#FFF3EC] dark:bg-[#E25303]/18'
                        : 'hover:bg-[#FFF8F4] dark:hover:bg-white/[0.06]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFriend(friend);
                        if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                          chatPanelRef.current?.scrollIntoView({behavior: 'smooth', block: 'start'});
                        }
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      <div className="relative shrink-0">
                        <img
                          src={getPlayerAvatarUrl(friend.player)}
                          alt={friend.player.username}
                          className="h-9 w-9 rounded-lg object-cover"
                        />
                        <span
                          aria-hidden="true"
                          style={
                            friendCustomStatus && friend.presence?.status?.toLowerCase() !== 'dnd'
                              ? {
                                  backgroundColor: resolveSafeStatusColor(
                                    friendCustomStatus.colorHex,
                                  ),
                                }
                              : undefined
                          }
                          className={`absolute -right-0.5 -bottom-0.5 flex h-3 w-3 items-center justify-center rounded-full ring-2 ring-white dark:ring-[#141418] ${
                            friend.presence?.status?.toLowerCase() === 'dnd'
                              ? 'bg-red-500'
                              : friendCustomStatus
                                ? ''
                                : presenceDotClass(friend.presence?.status)
                          }`}
                        >
                          {(friend.presence?.status?.toLowerCase() === 'dnd' ||
                            Boolean(friendCustomStatus?.muteNotifications)) && (
                            <span className="h-[1.5px] w-[6px] rounded-full bg-white" />
                          )}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {friend.player.username}
                        </p>
                        {friendCustomStatus ? (
                          <div className="mt-0.5 max-w-full">
                            {renderCustomStatusBadge(friendCustomStatus)}
                          </div>
                        ) : (
                          <p className="flex items-center gap-1.5 truncate text-xs text-slate-500 dark:text-[#A5A09B]">
                            {friend.presence?.status?.toLowerCase() === 'in_game' &&
                              friend.presence?.serverAddress && (
                                <ServerLogoBadge
                                  serverAddress={friend.presence.serverAddress}
                                  sizeClassName="h-4 w-4"
                                  roundedClassName="rounded-sm"
                                  iconClassName="h-2.5 w-2.5"
                                />
                              )}
                            <span className="truncate">
                              {presenceLabel(friend.presence?.status, friend.presence?.serverAddress)}
                            </span>
                          </p>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onQuickTrade({
                          minecraftUuid: friend.player.minecraftUuid,
                          username: friend.player.username,
                        })
                      }
                      title={`Trade with ${friend.player.username}`}
                      aria-label={`Quick trade with ${friend.player.username}`}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E25303]/18 bg-white text-[#E25303] transition-colors hover:border-[#E25303]/50 hover:bg-[#FFF3EC] dark:hover:bg-[#E47735]/15 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F09A5A] dark:hover:border-[#F09A5A]/50"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right column: Wide, scrollable 1-to-1 Chat & Quick Trade */}
      <div
        ref={chatPanelRef}
        className="maple-dash-surface maple-widget-snow-cap flex h-[460px] min-h-0 scroll-mt-24 flex-col rounded-2xl border border-white/80 bg-white/[0.97] ring-1 ring-slate-900/[0.08] sm:h-[500px] lg:h-[560px] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]"
      >
        {selectedFriend ? (
          <>
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E25303]/12 px-5 py-3.5 dark:border-[#302A27]">
              {(() => {
                const selectedCustomStatus = resolvePlayerCustomStatus(
                  selectedFriend.player,
                  selectedFriend.presence,
                );
                return (
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="relative shrink-0">
                      <img
                        src={getPlayerAvatarUrl(selectedFriend.player)}
                        alt={selectedFriend.player.username}
                        className="h-10 w-10 rounded-xl object-cover"
                      />
                      <span
                        aria-hidden="true"
                        style={
                          selectedCustomStatus &&
                          selectedFriend.presence?.status?.toLowerCase() !== 'dnd'
                            ? {
                                backgroundColor: resolveSafeStatusColor(
                                  selectedCustomStatus.colorHex,
                                ),
                              }
                            : undefined
                        }
                        className={`absolute -right-0.5 -bottom-0.5 flex h-3 w-3 items-center justify-center rounded-full ring-2 ring-white dark:ring-[#141418] ${
                          selectedFriend.presence?.status?.toLowerCase() === 'dnd'
                            ? 'bg-red-500'
                            : selectedCustomStatus
                              ? ''
                              : presenceDotClass(selectedFriend.presence?.status)
                        }`}
                      >
                        {(selectedFriend.presence?.status?.toLowerCase() === 'dnd' ||
                          Boolean(selectedCustomStatus?.muteNotifications)) && (
                          <span className="h-[1.5px] w-[6px] rounded-full bg-white" />
                        )}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate font-display text-base font-bold text-slate-900 dark:text-white">
                          {selectedFriend.player.username}
                        </p>
                        {selectedCustomStatus && renderCustomStatusBadge(selectedCustomStatus)}
                      </div>
                      <p className="flex items-center gap-1.5 truncate text-xs text-slate-500 dark:text-[#A5A09B]">
                        {selectedFriend.presence?.status?.toLowerCase() === 'in_game' &&
                          selectedFriend.presence?.serverAddress && (
                            <ServerLogoBadge
                              serverAddress={selectedFriend.presence.serverAddress}
                              sizeClassName="h-4 w-4"
                              roundedClassName="rounded-sm"
                              iconClassName="h-2.5 w-2.5"
                            />
                          )}
                        <span className="truncate">
                          {presenceLabel(
                            selectedFriend.presence?.status,
                            selectedFriend.presence?.serverAddress,
                          )}
                        </span>
                      </p>
                    </div>
                  </div>
                );
              })()}

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onQuickTrade({
                      minecraftUuid: selectedFriend.player.minecraftUuid,
                      username: selectedFriend.player.username,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#C74602]"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Quick Trade</span>
                </button>
                <button
                  type="button"
                  disabled={busyId === selectedFriend.player.minecraftUuid}
                  onClick={() => setConfirmRemoveFriend(selectedFriend)}
                  title="Remove friend"
                  aria-label={`Remove ${selectedFriend.player.username}`}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-900/10 text-slate-500 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-600 dark:border-[#302A27] dark:text-[#A5A09B] dark:hover:border-red-500/40 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                >
                  <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              {chatError && (
                <div className="mb-3 flex items-center justify-between gap-2 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
                  <span>{chatError}</span>
                  <button
                    type="button"
                    onClick={() => void openChatWithFriend(selectedFriend)}
                    className="shrink-0 font-semibold underline hover:opacity-80"
                  >
                    Retry
                  </button>
                </div>
              )}
              {!canSendDm && dmDisabledReason && (
                <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  {dmDisabledReason}
                </p>
              )}
              {chatLoading ? (
                <div className="flex h-full items-center justify-center text-sm text-slate-400">
                  Loading conversation...
                </div>
              ) : messages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-slate-500 dark:text-[#A5A09B]">
                  <MessageSquare className="h-8 w-8 opacity-40" aria-hidden="true" />
                  <p className="text-sm font-medium">
                    Start chatting with {selectedFriend.player.username}
                  </p>
                  <p className="text-xs">Messages sync with your Maple Client friends chat.</p>
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {messages.map((msg) => {
                    const isMine = normalizeMcUuid(msg.senderUuid) === myNormalizedUuid;
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[78%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed break-words ${
                            isMine
                              ? 'rounded-br-md bg-[#E25303] text-white'
                              : 'rounded-bl-md bg-slate-100 text-slate-900 dark:bg-white/[0.08] dark:text-[#F5F3F1]'
                          }`}
                        >
                          {msg.body}
                        </div>
                        <span className="mt-1 px-1 text-[10px] text-slate-400 dark:text-[#8E8882]">
                          {formatMessageTime(msg.createdAtIso)}
                        </span>
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>

            <form
              onSubmit={handleSendMessage}
              className="flex shrink-0 items-center gap-2 border-t border-[#E25303]/12 px-4 py-3 dark:border-[#302A27]"
            >
              <input
                type="text"
                value={draft}
                disabled={!canSendDm}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={
                  canSendDm
                    ? `Message ${selectedFriend.player.username}...`
                    : 'Direct messages are disabled for this player'
                }
                maxLength={500}
                className="h-10 flex-1 rounded-xl border border-[#E25303]/16 bg-[#FFF8F4] px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none disabled:opacity-60 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1] dark:placeholder:text-[#88827C] dark:focus:border-[#F09A5A]"
              />
              <button
                type="submit"
                disabled={!draft.trim() || sending || !conversationId || !canSendDm}
                aria-label="Send message"
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#E25303] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#C74602] disabled:opacity-50 dark:bg-[#C65A24] dark:hover:bg-[#E47735]"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </form>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-slate-500 dark:text-[#A5A09B]">
            <Users className="h-9 w-9 opacity-35" aria-hidden="true" />
            <p className="text-sm font-semibold text-slate-800 dark:text-white">
              Select a friend to chat or trade
            </p>
            <p className="max-w-xs text-xs">
              Add friends from the search box on the left to message them directly or start a quick cosmetic trade.
            </p>
          </div>
        )}
      </div>

      {/* Confirm Remove Friend Dialog */}
      {confirmRemoveFriend && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Confirm removing ${confirmRemoveFriend.player.username}`}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (
              e.target === e.currentTarget &&
              busyId !== confirmRemoveFriend.player.minecraftUuid
            ) {
              setConfirmRemoveFriend(null);
            }
          }}
        >
          <div className="w-full max-w-sm rounded-2xl border border-red-500/20 bg-white p-5 shadow-2xl dark:border-[#302A27] dark:bg-[#19191D]">
            <div className="flex items-center gap-3">
              <img
                src={getPlayerAvatarUrl(confirmRemoveFriend.player)}
                alt={confirmRemoveFriend.player.username}
                className="h-10 w-10 rounded-xl object-cover"
              />
              <div className="min-w-0">
                <h3 className="truncate font-display text-base font-bold text-slate-950 dark:text-white">
                  Remove {confirmRemoveFriend.player.username}?
                </h3>
                <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                  You will need to send a new request to add them again.
                </p>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={busyId === confirmRemoveFriend.player.minecraftUuid}
                onClick={() => setConfirmRemoveFriend(null)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:text-[#B8B2AC] dark:hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === confirmRemoveFriend.player.minecraftUuid}
                onClick={() => void handleConfirmRemoveFriend()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-60"
              >
                <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {busyId === confirmRemoveFriend.player.minecraftUuid
                    ? 'Removing...'
                    : 'Remove Friend'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
