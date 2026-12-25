export type TeamReactionMood = 'money' | 'excited';

const activeSources = new Map<string, TeamReactionMood>();
const listeners = new Set<(mood: TeamReactionMood | null) => void>();
let currentMood: TeamReactionMood | null = null;
let globalResetBound = false;

function resolveMood(): TeamReactionMood | null {
  let latest: TeamReactionMood | null = null;
  for (const mood of activeSources.values()) {
    latest = mood;
  }
  return latest;
}

function emitIfChanged() {
  const next = resolveMood();
  if (next === currentMood) return;
  currentMood = next;
  for (const listener of listeners) {
    listener(currentMood);
  }
}

function clearAllMoods() {
  if (activeSources.size === 0) return;
  activeSources.clear();
  emitIfChanged();
}

function bindGlobalReset() {
  if (globalResetBound || typeof window === 'undefined') return;
  globalResetBound = true;
  window.addEventListener('blur', clearAllMoods);
  window.addEventListener('pagehide', clearAllMoods);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearAllMoods();
  });
}

export function setTeamReactionSource(sourceId: string, mood: TeamReactionMood | null): void {
  bindGlobalReset();
  if (mood === null) {
    if (!activeSources.delete(sourceId)) return;
  } else {
    activeSources.delete(sourceId);
    activeSources.set(sourceId, mood);
  }
  emitIfChanged();
}

export function getActiveTeamReactionMood(): TeamReactionMood | null {
  return currentMood;
}

export function subscribeTeamReactionMood(
  listener: (mood: TeamReactionMood | null) => void,
): () => void {
  bindGlobalReset();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function teamMoodHoverProps(sourceId: string, mood: TeamReactionMood) {
  return {
    onPointerEnter: () => setTeamReactionSource(sourceId, mood),
    onPointerLeave: () => setTeamReactionSource(sourceId, null),
    onFocus: () => setTeamReactionSource(sourceId, mood),
    onBlur: () => setTeamReactionSource(sourceId, null),
  };
}
