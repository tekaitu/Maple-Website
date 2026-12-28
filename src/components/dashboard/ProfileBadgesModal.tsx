import {Shield, X} from 'lucide-react';
import {useEffect, useState} from 'react';
import {usePlatform} from '../../context/PlatformContext';
import {announceOverlayOpen} from '../../lib/overlayCoordination';
import {EquippedBadgeEmblem} from '../MaplePlusBadge';

interface ProfileBadgesModalProps {
  open: boolean;
  onClose: () => void;
  onError?: (message: string) => void;
}

export function ProfileBadgesModal({open, onClose, onError}: ProfileBadgesModalProps) {
  const {account, equipBadge, unequipBadge} = usePlatform();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    announceOverlayOpen('modal');
    setLocalError(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busyId) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busyId, onClose]);

  if (!open || !account) return null;

  const badges = account.badges ?? [];
  const mcVerified = Boolean(account.linkedMinecraft?.ownershipVerifiedViaMicrosoft);

  const handleEquip = async (badgeId: string) => {
    setBusyId(badgeId);
    setLocalError(null);
    const res = await equipBadge(badgeId);
    setBusyId(null);
    if (!res.ok) {
      const msg = res.error ?? 'Could not equip badge.';
      setLocalError(msg);
      onError?.(msg);
    }
  };

  const handleUnequip = async () => {
    setBusyId('__unequip__');
    setLocalError(null);
    const res = await unequipBadge();
    setBusyId(null);
    if (!res.ok) {
      const msg = res.error ?? 'Could not unequip badge.';
      setLocalError(msg);
      onError?.(msg);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-xs dark:bg-black/45"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busyId) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-badges-modal-title"
        className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-white/75 bg-white/58 ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_22px_54px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.92)] dark:border-white/[0.16] dark:bg-[#19191D]/62 dark:ring-white/[0.06] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-900/[0.08] px-6 py-4 dark:border-white/[0.1]">
          <div>
            <h2
              id="profile-badges-modal-title"
              className="font-display text-lg font-bold text-slate-950 dark:text-white"
            >
              Player Badges
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
              Display one Partner Server or Event emblem after your username.
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(busyId)}
            onClick={onClose}
            aria-label="Close badges dialog"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-[#A5A09B] dark:hover:bg-[#202024]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-y-auto p-6">
          {localError && (
            <p className="mb-4 rounded-xl border border-red-500/25 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300">
              {localError}
            </p>
          )}

          {badges.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <Shield className="h-9 w-9 text-slate-400 dark:text-[#A5A09B]" aria-hidden="true" />
              <p className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
                No badges unlocked yet
              </p>
              <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-[#A5A09B]">
                Partner Server and Event badges you unlock will appear here to equip on your profile.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {account.equippedBadge && (
                <div className="flex justify-end pb-1">
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void handleUnequip()}
                    className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:hover:bg-[#2A2A31] disabled:opacity-50 dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6]"
                  >
                    {busyId === '__unequip__' ? 'Removing...' : 'Unequip Active Badge'}
                  </button>
                </div>
              )}

              {badges.map((badge) => {
                const isBusy = busyId === badge.id;
                return (
                  <div
                    key={badge.id}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3 text-xs ${
                      badge.equipped
                        ? 'border-[#E25303]/45 bg-[#E25303]/[0.11] dark:border-[#C65A24]/55 dark:bg-[#E25303]/[0.16]'
                        : 'border-slate-900/[0.08] bg-white/45 dark:border-white/[0.1] dark:bg-white/[0.05]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-900/[0.08] bg-white/60 dark:border-white/[0.12] dark:bg-white/[0.08]">
                        <EquippedBadgeEmblem badge={badge} sizeClassName="h-7 w-7" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-bold text-slate-950 dark:text-white">
                          {badge.name}
                        </p>
                        <p className="truncate text-[11px] text-slate-500 dark:text-[#A5A09B]">
                          {badge.associatedPartnerName ?? badge.eventName ?? badge.category}
                          {badge.expiresAtIso
                            ? ` · Exp ${new Date(badge.expiresAtIso).toLocaleDateString()}`
                            : ''}
                        </p>
                      </div>
                    </div>

                    {badge.equipped ? (
                      <span className="shrink-0 font-mono text-[11px] font-bold text-[#C74602] dark:text-[#F09A5A]">
                        Equipped
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId !== null || !mcVerified}
                        onClick={() => void handleEquip(badge.id)}
                        className="shrink-0 rounded-lg border border-slate-900/15 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:border-[#E25303] disabled:opacity-50 dark:border-white/15 dark:bg-[#202024] dark:text-white"
                      >
                        {isBusy ? 'Saving...' : 'Equip'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
