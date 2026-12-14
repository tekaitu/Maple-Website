export const MAPLE_OVERLAY_CLOSE_EVENT = 'maple:close-overlays';

export function announceOverlayOpen(source: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent<{source: string}>(MAPLE_OVERLAY_CLOSE_EVENT, {
        detail: {source},
      }),
    );
  } catch {
    // Ignore CustomEvent issues in constrained environments
  }
}

export function subscribeOverlayClose(
  ownSource: string,
  onClose: () => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    const custom = event as CustomEvent<{source?: string}>;
    if (custom.detail?.source && custom.detail.source === ownSource) {
      return;
    }
    onClose();
  };
  window.addEventListener(MAPLE_OVERLAY_CLOSE_EVENT, handler);
  return () => {
    window.removeEventListener(MAPLE_OVERLAY_CLOSE_EVENT, handler);
  };
}
