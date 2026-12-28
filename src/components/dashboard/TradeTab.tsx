import {ArrowLeftRight, Check, Plus, X} from 'lucide-react';
import {FormEvent, useCallback, useEffect, useState} from 'react';
import {
  dashboardApiFetch,
  type DashboardFriendEntry,
  formatCosmeticKindLabel,
  getPlayerAvatarUrl,
  type InventoryCosmeticItem,
  type TradeCosmeticSummary,
  type TradeOfferItem,
} from '../../lib/dashboardApi';
import {MapleShardIcon} from '../MapleShardIcon';

interface TradeTabProps {
  myShardsBalance: number;
  initialTarget: {minecraftUuid: string; username: string} | null;
  onClearInitialTarget: () => void;
  onTradesUpdated: () => void;
}

export function TradeTab({
  myShardsBalance,
  initialTarget,
  onClearInitialTarget,
  onTradesUpdated,
}: TradeTabProps) {
  const [incoming, setIncoming] = useState<TradeOfferItem[]>([]);
  const [outgoing, setOutgoing] = useState<TradeOfferItem[]>([]);
  const [history, setHistory] = useState<TradeOfferItem[]>([]);
  const [myInventory, setMyInventory] = useState<InventoryCosmeticItem[]>([]);
  const [friends, setFriends] = useState<DashboardFriendEntry[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const [composerOpen, setComposerOpen] = useState(Boolean(initialTarget));
  const [targetUuid, setTargetUuid] = useState(initialTarget?.minecraftUuid ?? '');
  const [targetUsername, setTargetUsername] = useState(initialTarget?.username ?? '');
  const [theirInventory, setTheirInventory] = useState<TradeCosmeticSummary[]>([]);
  const [loadingTheirInv, setLoadingTheirInv] = useState(false);

  const [offeredIds, setOfferedIds] = useState<string[]>([]);
  const [requestedIds, setRequestedIds] = useState<string[]>([]);
  const [offeredShards, setOfferedShards] = useState('');
  const [requestedShards, setRequestedShards] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    const [tradesRes, invRes, friendsRes] = await Promise.all([
      dashboardApiFetch<{
        incoming?: TradeOfferItem[];
        outgoing?: TradeOfferItem[];
        history?: TradeOfferItem[];
      }>('/api/v1/market/trades'),
      dashboardApiFetch<{items?: InventoryCosmeticItem[]}>('/api/v1/account/inventory'),
      dashboardApiFetch<{friends?: DashboardFriendEntry[]}>('/api/v1/client/social/friends'),
    ]);
    if (!tradesRes.ok) {
      setError(tradesRes.data.error ?? 'Unable to load trades.');
      setLoading(false);
      return;
    }
    setIncoming(tradesRes.data.incoming ?? []);
    setOutgoing(tradesRes.data.outgoing ?? []);
    setHistory(tradesRes.data.history ?? []);
    setMyInventory((invRes.data.items ?? []).filter((i) => !i.activeListing));
    setFriends(friendsRes.data.friends ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!initialTarget) return;
    setComposerOpen(true);
    setTargetUuid(initialTarget.minecraftUuid);
    setTargetUsername(initialTarget.username);
    setOfferedIds([]);
    setRequestedIds([]);
    onClearInitialTarget();
  }, [initialTarget, onClearInitialTarget]);

  useEffect(() => {
    if (!targetUuid) {
      setTheirInventory([]);
      return;
    }
    let cancelled = false;
    setLoadingTheirInv(true);
    void dashboardApiFetch<{items?: TradeCosmeticSummary[]}>(
      `/api/v1/market/players/${encodeURIComponent(targetUuid)}/inventory`,
    ).then((res) => {
      if (cancelled) return;
      setLoadingTheirInv(false);
      if (res.ok) {
        setTheirInventory(res.data.items ?? []);
      } else {
        setTheirInventory([]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [targetUuid]);

  const toggleId = (list: string[], id: string, setter: (next: string[]) => void) => {
    if (list.includes(id)) {
      setter(list.filter((x) => x !== id));
    } else if (list.length < 6) {
      setter([...list, id]);
    }
  };

  const handleSubmitTrade = async (event: FormEvent) => {
    event.preventDefault();
    if (!targetUuid) {
      setComposerError('Select a friend to trade with.');
      return;
    }
    const offShards = offeredShards.trim() ? Number(offeredShards.trim()) : 0;
    const reqShards = requestedShards.trim() ? Number(requestedShards.trim()) : 0;
    if (!Number.isInteger(offShards) || offShards < 0 || !Number.isInteger(reqShards) || reqShards < 0) {
      setComposerError('Shards amounts must be whole numbers (0 or greater).');
      return;
    }
    setSubmitting(true);
    setComposerError(null);
    const res = await dashboardApiFetch('/api/v1/market/trades', {
      method: 'POST',
      body: JSON.stringify({
        recipientUuid: targetUuid,
        offeredCosmeticIds: offeredIds,
        requestedCosmeticIds: requestedIds,
        offeredShards: offShards,
        requestedShards: reqShards,
        note: note.trim() || undefined,
      }),
    });
    setSubmitting(false);
    if (!res.ok) {
      setComposerError(res.data.error ?? 'Could not send trade offer.');
      return;
    }
    setNotice(`Trade offer sent to ${targetUsername || 'player'}.`);
    setComposerOpen(false);
    setOfferedIds([]);
    setRequestedIds([]);
    setOfferedShards('');
    setRequestedShards('');
    setNote('');
    await loadAll();
    onTradesUpdated();
  };

  const handleTradeAction = async (tradeId: string, action: 'accept' | 'reject' | 'cancel') => {
    setBusyId(tradeId);
    setError(null);
    setNotice(null);
    const res =
      action === 'cancel'
        ? await dashboardApiFetch(`/api/v1/market/trades/${encodeURIComponent(tradeId)}`, {
            method: 'DELETE',
          })
        : await dashboardApiFetch(
            `/api/v1/market/trades/${encodeURIComponent(tradeId)}/${action}`,
            {method: 'POST'},
          );
    setBusyId(null);
    if (!res.ok) {
      setError(res.data.error ?? 'Unable to update trade offer.');
      return;
    }
    setNotice(
      action === 'accept'
        ? 'Trade accepted! Items have been swapped.'
        : action === 'reject'
          ? 'Trade offer declined.'
          : 'Trade offer cancelled.',
    );
    await loadAll();
    onTradesUpdated();
  };

  const renderTradeCard = (trade: TradeOfferItem) => {
    const other = trade.direction === 'incoming' ? trade.sender : trade.recipient;
    const youGiveCosmetics =
      trade.direction === 'incoming' ? trade.requestedCosmetics : trade.offeredCosmetics;
    const youGetCosmetics =
      trade.direction === 'incoming' ? trade.offeredCosmetics : trade.requestedCosmetics;
    const youGiveShards =
      trade.direction === 'incoming' ? trade.requestedShards : trade.offeredShards;
    const youGetShards =
      trade.direction === 'incoming' ? trade.offeredShards : trade.requestedShards;

    return (
      <div
        key={trade.id}
        className={`maple-dash-surface maple-widget-snow-cap rounded-2xl border bg-white/[0.97] p-4 ring-1 dark:bg-[#141418]/[0.98] ${
          trade.status === 'pending' && trade.direction === 'incoming'
            ? 'border-[#E25303]/45 ring-[#E25303]/15 dark:border-[#E47735]/50 dark:ring-[#E47735]/15'
            : 'border-white/80 ring-slate-900/[0.08] dark:border-white/[0.16] dark:ring-white/[0.06]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <img
              src={getPlayerAvatarUrl(other)}
              alt={other?.username ?? 'Player'}
              className="h-9 w-9 rounded-lg object-cover"
            />
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                {other?.username ?? 'Player'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                {trade.direction === 'incoming' ? 'Incoming offer' : 'Sent offer'} ·{' '}
                <span className="capitalize">{trade.status}</span>
              </p>
            </div>
          </div>

          {trade.status === 'pending' && trade.direction === 'incoming' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busyId === trade.id}
                onClick={() => handleTradeAction(trade.id, 'accept')}
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Accept</span>
              </button>
              <button
                type="button"
                disabled={busyId === trade.id}
                onClick={() => handleTradeAction(trade.id, 'reject')}
                className="inline-flex items-center gap-1 rounded-xl border border-[#E25303]/16 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-[#FFF8F4] disabled:opacity-60 dark:border-[#302A27] dark:text-[#D2CCC6] dark:hover:bg-white/10"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Decline</span>
              </button>
            </div>
          )}

          {trade.status === 'pending' && trade.direction === 'outgoing' && (
            <button
              type="button"
              disabled={busyId === trade.id}
              onClick={() => handleTradeAction(trade.id, 'cancel')}
              className="rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300"
            >
              Cancel
            </button>
          )}
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl bg-[#FFF8F4]/70 p-3 dark:bg-[#141416]">
            <p className="text-[11px] font-bold tracking-wide text-slate-500 uppercase dark:text-[#A5A09B]">
              You give
            </p>
            {youGiveCosmetics.length === 0 && youGiveShards === 0 ? (
              <p className="mt-1.5 text-xs text-slate-400">Nothing</p>
            ) : (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {youGiveCosmetics.map((c) => (
                  <span
                    key={c.cosmeticId}
                    className="rounded-lg border border-[#E25303]/14 bg-white px-2 py-1 text-xs font-medium text-slate-800 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
                  >
                    {c.cosmeticName}
                  </span>
                ))}
                {youGiveShards > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-[#FFF3EC] px-2 py-1 text-xs font-semibold text-[#E25303] dark:bg-[#E25303]/18 dark:text-[#F09A5A]">
                    <MapleShardIcon className="h-3.5 w-3.5" />
                    <span>{youGiveShards.toLocaleString()} Shards</span>
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl bg-[#FFF3EC] p-3 dark:bg-[#202024]">
            <p className="text-[11px] font-bold tracking-wide text-[#E25303] uppercase dark:text-[#F09A5A]">
              You receive
            </p>
            {youGetCosmetics.length === 0 && youGetShards === 0 ? (
              <p className="mt-1.5 text-xs text-slate-400">Nothing</p>
            ) : (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {youGetCosmetics.map((c) => (
                  <span
                    key={c.cosmeticId}
                    className="rounded-lg border border-[#E25303]/20 bg-white px-2 py-1 text-xs font-medium text-slate-900 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#F5F3F1]"
                  >
                    {c.cosmeticName}
                  </span>
                ))}
                {youGetShards > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-xs font-semibold text-[#E25303] dark:bg-[#19191D] dark:text-[#F09A5A]">
                    <MapleShardIcon className="h-3.5 w-3.5" />
                    <span>{youGetShards.toLocaleString()} Shards</span>
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {trade.note && (
          <p className="mt-2.5 text-xs text-slate-600 italic dark:text-[#B8B2AC]">
            “{trade.note}”
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-[#B8B2AC]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
            <MapleShardIcon className="h-4 w-4" />
            <span className="tabular-nums">{myShardsBalance.toLocaleString()} Shards</span>
          </span>
          <span>available for trades</span>
        </div>

        <button
          type="button"
          onClick={() => setComposerOpen((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#C74602]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>{composerOpen ? 'Hide New Trade' : 'New Trade'}</span>
        </button>
      </div>

      {error && (
        <p className="rounded-xl bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      )}
      {notice && (
        <p className="rounded-xl bg-[#FFF3EC] px-3.5 py-2.5 text-xs font-medium text-[#B44100] dark:bg-[#E25303]/18 dark:text-[#F09A5A]">
          {notice}
        </p>
      )}

      {/* Simple New Trade Composer */}
      {composerOpen && (
        <form
          onSubmit={handleSubmitTrade}
          className="maple-dash-surface maple-widget-snow-cap rounded-2xl border border-white/80 bg-white/[0.97] p-5 ring-1 ring-[#E25303]/16 dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]"
        >
          <h3 className="flex items-center gap-2 font-display text-base font-bold text-slate-900 dark:text-white">
            <ArrowLeftRight className="h-4 w-4 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
            <span>Send a Simple Trade</span>
          </h3>

          <div className="mt-4">
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
              Trade with Friend
            </label>
            {friends.length === 0 && !targetUuid ? (
              <p className="rounded-xl bg-[#FFF8F4] px-3 py-2 text-xs text-slate-500 dark:bg-[#202024] dark:text-[#A5A09B]">
                Add a friend in the Friends tab first to send a quick trade.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {friends.map((f) => {
                  const active = targetUuid === f.player.minecraftUuid;
                  return (
                    <button
                      key={f.friendshipId}
                      type="button"
                      onClick={() => {
                        setTargetUuid(f.player.minecraftUuid);
                        setTargetUsername(f.player.username);
                        setRequestedIds([]);
                      }}
                      className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-[#E25303] bg-[#FFF3EC] text-[#E25303] dark:border-[#F09A5A] dark:bg-[#E25303]/20 dark:text-[#F09A5A]'
                          : 'border-[#E25303]/16 bg-[#FFF8F4] text-slate-700 hover:border-[#E25303]/40 dark:border-[#302A27] dark:bg-[#202024] dark:text-[#D2CCC6]'
                      }`}
                    >
                      <img
                        src={getPlayerAvatarUrl(f.player)}
                        alt={f.player.username}
                        className="h-5 w-5 rounded"
                      />
                      <span>{f.player.username}</span>
                    </button>
                  );
                })}
                {targetUuid && !friends.some((f) => f.player.minecraftUuid === targetUuid) && (
                  <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#E25303] bg-[#FFF3EC] px-3 py-1.5 text-xs font-semibold text-[#E25303] dark:bg-[#E25303]/20 dark:text-[#F09A5A]">
                    <span>{targetUsername || 'Selected player'}</span>
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* You Offer */}
            <div className="rounded-xl border border-[#E25303]/14 p-3.5 dark:border-[#302A27]">
              <p className="text-xs font-bold text-slate-900 dark:text-[#F5F3F1]">You offer</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {myInventory.length === 0 ? (
                  <p className="text-xs text-slate-400">No unlisted cosmetics available.</p>
                ) : (
                  myInventory.map((item) => {
                    const selected = offeredIds.includes(item.cosmeticId);
                    return (
                      <button
                        key={item.cosmeticId}
                        type="button"
                        onClick={() => toggleId(offeredIds, item.cosmeticId, setOfferedIds)}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-[#E25303] bg-[#E25303] text-white dark:border-[#C65A24] dark:bg-[#C65A24]'
                            : 'border-[#E25303]/16 bg-[#FFF8F4] text-slate-700 hover:border-[#E25303]/45 dark:border-[#302A27] dark:bg-[#202024] dark:text-[#D2CCC6]'
                        }`}
                      >
                        {item.cosmeticName}{' '}
                        <span className="opacity-70">({formatCosmeticKindLabel(item.kind)})</span>
                      </button>
                    );
                  })
                )}
              </div>
              <div className="mt-3">
                <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                  + Shards (optional)
                </label>
                <input
                  type="number"
                  min={0}
                  max={myShardsBalance}
                  value={offeredShards}
                  onChange={(e) => setOfferedShards(e.target.value)}
                  placeholder="0"
                  className="h-9 w-full rounded-lg border border-[#E25303]/16 bg-[#FFF8F4] px-3 text-xs font-semibold text-slate-900 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
              </div>
            </div>

            {/* You Request */}
            <div className="rounded-xl border border-[#E25303]/14 p-3.5 dark:border-[#302A27]">
              <p className="text-xs font-bold text-slate-900 dark:text-[#F5F3F1]">
                You request {targetUsername ? `from ${targetUsername}` : ''}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {!targetUuid ? (
                  <p className="text-xs text-slate-400">Pick a friend above to see their items.</p>
                ) : loadingTheirInv ? (
                  <p className="text-xs text-slate-400">Loading items...</p>
                ) : theirInventory.length === 0 ? (
                  <p className="text-xs text-slate-400">No tradable cosmetics found.</p>
                ) : (
                  theirInventory.map((item) => {
                    const selected = requestedIds.includes(item.cosmeticId);
                    return (
                      <button
                        key={item.cosmeticId}
                        type="button"
                        onClick={() => toggleId(requestedIds, item.cosmeticId, setRequestedIds)}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-[#E25303] bg-[#E25303] text-white dark:border-[#C65A24] dark:bg-[#C65A24]'
                            : 'border-[#E25303]/16 bg-[#FFF8F4] text-slate-700 hover:border-[#E25303]/45 dark:border-[#302A27] dark:bg-[#202024] dark:text-[#D2CCC6]'
                        }`}
                      >
                        {item.cosmeticName}{' '}
                        <span className="opacity-70">({formatCosmeticKindLabel(item.kind)})</span>
                      </button>
                    );
                  })
                )}
              </div>
              <div className="mt-3">
                <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                  + Shards (optional)
                </label>
                <input
                  type="number"
                  min={0}
                  max={1000000}
                  value={requestedShards}
                  onChange={(e) => setRequestedShards(e.target.value)}
                  placeholder="0"
                  className="h-9 w-full rounded-lg border border-[#E25303]/16 bg-[#FFF8F4] px-3 text-xs font-semibold text-slate-900 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                />
              </div>
            </div>
          </div>

          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center">
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={200}
              placeholder="Optional note (e.g. Want to swap capes?)"
              className="h-10 flex-1 rounded-xl border border-[#E25303]/16 bg-[#FFF8F4] px-3 text-xs text-slate-900 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
            />
            <button
              type="submit"
              disabled={submitting || !targetUuid}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#E25303] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] disabled:opacity-50 dark:bg-[#C65A24] dark:hover:bg-[#E47735]"
            >
              <span>{submitting ? 'Sending...' : 'Send Trade Offer'}</span>
            </button>
          </div>

          {composerError && (
            <p className="mt-2.5 text-xs font-medium text-red-600 dark:text-red-400">
              {composerError}
            </p>
          )}
        </form>
      )}

      {loading ? (
        <div className="h-40 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/[0.06]" />
      ) : (
        <div className="flex flex-col gap-5">
          <div>
            <h3 className="mb-2.5 flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-[#F5F3F1]">
              <span>Incoming Offers ({incoming.length})</span>
              {incoming.length > 0 && (
                <span className="h-2.5 w-2.5 rounded-full bg-[#E25303] dark:bg-[#E47735]" aria-hidden="true" />
              )}
            </h3>
            {incoming.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-[#E25303]/20 p-5 text-center text-xs text-slate-500 dark:border-[#302A27] dark:text-[#A5A09B]">
                No incoming trade offers right now.
              </p>
            ) : (
              <div className="flex flex-col gap-3">{incoming.map(renderTradeCard)}</div>
            )}
          </div>

          <div>
            <h3 className="mb-2.5 text-sm font-bold text-slate-900 dark:text-[#F5F3F1]">
              Sent Offers ({outgoing.length})
            </h3>
            {outgoing.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-[#E25303]/20 p-5 text-center text-xs text-slate-500 dark:border-[#302A27] dark:text-[#A5A09B]">
                No pending outgoing trades.
              </p>
            ) : (
              <div className="flex flex-col gap-3">{outgoing.map(renderTradeCard)}</div>
            )}
          </div>

          {history.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setShowHistory((prev) => !prev)}
                className="text-xs font-semibold text-slate-600 hover:text-[#E25303] dark:text-[#B8B2AC] dark:hover:text-[#F09A5A]"
              >
                {showHistory ? 'Hide' : 'Show'} Trade History ({history.length})
              </button>
              {showHistory && (
                <div className="mt-2.5 flex flex-col gap-3">{history.map(renderTradeCard)}</div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
