import {useCallback, useEffect, useState} from 'react';

export type PresencePreference = 'auto' | 'online' | 'away' | 'dnd' | 'offline';
export type ResolvedPresenceStatus = 'online' | 'away' | 'dnd' | 'offline';

export const PRESENCE_STORAGE_KEY = 'maple_player_presence_v1';
export const PRESENCE_CHANGE_EVENT = 'maple:presence-change';
export const AUTO_IDLE_TIMEOUT_MS = 3 * 60 * 1000;

export const PRESENCE_OPTIONS: ReadonlyArray<{
  value: PresencePreference;
  label: string;
  shortLabel: string;
  description: string;
  dotClass: string;
}> = [
  {
    value: 'auto',
    label: 'Auto',
    shortLabel: 'Auto',
    description: 'Online when active, Away when idle',
    dotClass: 'bg-gradient-to-br from-emerald-400 to-amber-400',
  },
  {
    value: 'online',
    label: 'Online',
    shortLabel: 'Online',
    description: 'Show green dot',
    dotClass: 'bg-emerald-500',
  },
  {
    value: 'away',
    label: 'Away',
    shortLabel: 'Away',
    description: 'Show amber dot',
    dotClass: 'bg-amber-400',
  },
  {
    value: 'dnd',
    label: 'Do not disturb',
    shortLabel: 'DND',
    description: 'Mute notifications and show red DND badge',
    dotClass: 'bg-red-500',
  },
  {
    value: 'offline',
    label: 'Offline',
    shortLabel: 'Offline',
    description: 'Appear offline',
    dotClass: 'bg-slate-400 dark:bg-slate-500',
  },
];

export const RESOLVED_PRESENCE_META: Record<
  ResolvedPresenceStatus,
  {label: string; dotClass: string}
> = {
  online: {label: 'Online', dotClass: 'bg-emerald-500'},
  away: {label: 'Away', dotClass: 'bg-amber-400'},
  dnd: {label: 'Do not disturb', dotClass: 'bg-red-500'},
  offline: {label: 'Offline', dotClass: 'bg-slate-400 dark:bg-slate-500'},
};

const VALID_PREFS = new Set<PresencePreference>(['auto', 'online', 'away', 'dnd', 'offline']);

export function isDndPresence(status: string | null | undefined): boolean {
  return (status ?? '').trim().toLowerCase() === 'dnd';
}

export function normalizePresencePreference(raw: unknown): PresencePreference {
  if (typeof raw !== 'string') return 'auto';
  const cleaned = raw.trim().toLowerCase() as PresencePreference;
  return VALID_PREFS.has(cleaned) ? cleaned : 'auto';
}

export function resolveEffectivePresence(
  preference: PresencePreference,
  state: {
    isSignedIn: boolean;
    isPageVisible: boolean;
    isIdle: boolean;
  },
): ResolvedPresenceStatus {
  if (!state.isSignedIn) return 'offline';
  if (preference !== 'auto') return preference;
  if (!state.isPageVisible || state.isIdle) return 'away';
  return 'online';
}

export function readStoredPresencePreference(): PresencePreference {
  if (typeof window === 'undefined') return 'auto';
  try {
    return normalizePresencePreference(window.localStorage.getItem(PRESENCE_STORAGE_KEY));
  } catch {
    return 'auto';
  }
}

export function writeStoredPresencePreference(pref: PresencePreference): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PRESENCE_STORAGE_KEY, pref);
  } catch {
    // Ignore storage failures in private browsing or restricted iframes.
  }
  window.dispatchEvent(new CustomEvent<PresencePreference>(PRESENCE_CHANGE_EVENT, {detail: pref}));
}

export function usePlayerPresence(isSignedIn: boolean): {
  preference: PresencePreference;
  status: ResolvedPresenceStatus;
  setPreference: (next: PresencePreference) => void;
} {
  const [preference, setPreferenceState] = useState<PresencePreference>(() =>
    readStoredPresencePreference(),
  );
  const [isPageVisible, setIsPageVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : document.visibilityState === 'visible',
  );
  const [isIdle, setIsIdle] = useState(false);

  const setPreference = useCallback((next: PresencePreference) => {
    const clean = normalizePresencePreference(next);
    setPreferenceState(clean);
    writeStoredPresencePreference(clean);
  }, []);

  // Keep preference synced across tabs and header/popover instances
  useEffect(() => {
    const onCustomChange = (event: Event) => {
      const detail = (event as CustomEvent<PresencePreference>).detail;
      setPreferenceState(normalizePresencePreference(detail));
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === PRESENCE_STORAGE_KEY) {
        setPreferenceState(normalizePresencePreference(event.newValue));
      }
    };
    window.addEventListener(PRESENCE_CHANGE_EVENT, onCustomChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(PRESENCE_CHANGE_EVENT, onCustomChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  // Track tab visibility + user activity for Auto mode
  useEffect(() => {
    if (!isSignedIn || preference !== 'auto') {
      setIsIdle(false);
      return;
    }

    let idleTimer: number | null = null;
    const resetIdle = () => {
      setIsIdle(false);
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        setIsIdle(true);
      }, AUTO_IDLE_TIMEOUT_MS);
    };

    const onVisibility = () => {
      const visible = document.visibilityState === 'visible';
      setIsPageVisible(visible);
      if (visible) resetIdle();
    };

    resetIdle();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pointerdown', resetIdle, {passive: true});
    window.addEventListener('keydown', resetIdle, {passive: true});
    window.addEventListener('scroll', resetIdle, {passive: true});

    return () => {
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointerdown', resetIdle);
      window.removeEventListener('keydown', resetIdle);
      window.removeEventListener('scroll', resetIdle);
    };
  }, [isSignedIn, preference]);

  const status = resolveEffectivePresence(preference, {
    isSignedIn,
    isPageVisible,
    isIdle,
  });

  return {preference, status, setPreference};
}
