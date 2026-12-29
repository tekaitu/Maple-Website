import {ArrowRight, CalendarDays} from 'lucide-react';
import {useMemo, useState} from 'react';
import {formatPlaytime, type PlaytimeSummaryDto} from '../../../shared/playtime';
import {usePlatform} from '../../context/PlatformContext';
import {dashboardApiFetch} from '../../lib/dashboardApi';

const WEEKS = 16;
const DAY_MS = 24 * 60 * 60 * 1000;
const MUTED = 'text-slate-600 dark:text-[#A5A09B]';

/** One square for each of the last 16 weeks' days, darker the longer the player was in the game. */
function dayColour(seconds: number): string {
  if (seconds === 0) return 'bg-slate-200 dark:bg-white/[0.06]';
  if (seconds < 60 * 60) return 'bg-[#E25303]/45';
  if (seconds < 3 * 60 * 60) return 'bg-[#E25303]/70';
  return 'bg-[#E25303]';
}

function sessionDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
}

export function PlaytimeActivityCard({
  className,
  playtime,
  onDeleted,
}: {
  className: string;
  playtime: PlaytimeSummaryDto | null;
  onDeleted: () => void;
}) {
  const {navigate} = usePlatform();
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const weeks = useMemo(() => {
    const seconds = new Map(playtime?.days.map((day) => [day.date, day.seconds]));
    const now = Date.now();
    return Array.from({length: WEEKS}, (_, week) =>
      Array.from({length: 7}, (_, day) => {
        const date = new Date(now - ((WEEKS - 1 - week) * 7 + (6 - day)) * DAY_MS).toISOString().slice(0, 10);
        return {date, seconds: seconds.get(date) ?? 0};
      }),
    );
  }, [playtime]);

  const remove = async () => {
    setDeleting(true);
    setError(null);
    const res = await dashboardApiFetch('/api/v1/account/playtime', {method: 'DELETE'});
    setDeleting(false);
    if (!res.ok) {
      setError(res.data.error ?? 'Your playtime could not be deleted.');
      return;
    }
    setAsking(false);
    onDeleted();
  };

  const hasSessions = Boolean(playtime && playtime.sessionCount > 0);
  return (
    <div className={className}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={`text-xs font-semibold ${MUTED}`}>In-Game Activity</p>
        <p className={`text-xs ${MUTED}`}>
          {playtime?.playingNow ? 'Playing now' : 'Only you can see this'}
        </p>
      </div>
      <div className="relative mt-4 flex flex-1 items-center justify-center overflow-hidden rounded-xl border border-slate-900/[0.06] bg-slate-50/70 p-4 dark:border-white/[0.06] dark:bg-[#0F1117]/80">
        <div
          className="grid grid-flow-col gap-1.5"
          role="img"
          aria-label={`Played on ${playtime?.days.length ?? 0} days of the last ${WEEKS} weeks`}
        >
          {weeks.map((week) => (
            <div key={week[0].date} className="grid grid-rows-7 gap-1.5">
              {week.map((day) => (
                <span
                  key={day.date}
                  title={`${day.date}: ${formatPlaytime(day.seconds)}`}
                  className={`h-3 w-3 rounded-[3px] ${dayColour(day.seconds)}`}
                />
              ))}
            </div>
          ))}
        </div>
        {!hasSessions && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/80 p-4 text-center dark:bg-[#0F1117]/85">
            <CalendarDays className="h-6 w-6 text-slate-700 dark:text-zinc-200" aria-hidden="true" />
            <p className="mt-1.5 text-sm font-bold text-slate-900 dark:text-white">No sessions yet</p>
            <p className={`mt-0.5 text-xs ${MUTED}`}>Start Minecraft from Maple Client to see your activity here</p>
            <button
              type="button"
              onClick={() => navigate('home')}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-900 shadow-xs hover:bg-slate-50 dark:border-white/15 dark:bg-[#1E212B] dark:text-white dark:hover:bg-[#262A36]"
            >
              <span>Discover Maple Client</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      {playtime && hasSessions && (
        <>
          <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <p className={`text-xs font-semibold ${MUTED}`}>By version</p>
              <ul className="mt-2 flex flex-col gap-1.5 text-xs text-slate-900 dark:text-[#F5F3F1]">
                {playtime.versions.slice(0, 4).map((version) => (
                  <li key={version.minecraftVersion} className="flex justify-between gap-2">
                    <span>Minecraft {version.minecraftVersion}</span>
                    <span className="tabular-nums">{formatPlaytime(version.seconds)}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className={`text-xs font-semibold ${MUTED}`}>Recent sessions</p>
              <ul className="mt-2 flex flex-col gap-1.5 text-xs text-slate-900 dark:text-[#F5F3F1]">
                {playtime.recentSessions.slice(0, 4).map((session) => (
                  <li key={session.sessionId} className="flex justify-between gap-2">
                    <span className="truncate" title={session.serverAddress ?? undefined}>
                      {sessionDate(session.startedAtIso)}
                      {session.serverAddress && <span className={MUTED}> · {session.serverAddress}</span>}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {session.playing ? 'now' : formatPlaytime(session.seconds)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className={`mt-4 flex flex-wrap items-center justify-end gap-3 text-xs ${MUTED}`}>
            {error && <span role="alert" className="text-red-700 dark:text-red-300">{error}</span>}
            {asking ? (
              <>
                <span>Delete your whole playtime history?</span>
                <button type="button" disabled={deleting} onClick={() => void remove()} className="font-semibold text-red-700 hover:underline disabled:opacity-60 dark:text-red-300">
                  {deleting ? 'Deleting…' : 'Delete'}
                </button>
                <button type="button" onClick={() => setAsking(false)} className="font-semibold hover:underline">
                  Keep it
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setAsking(true)} className="hover:underline">
                Delete history
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
