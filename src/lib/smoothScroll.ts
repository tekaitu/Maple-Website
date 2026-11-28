let activeAnchorRaf = 0;
let activeWheelRaf = 0;
let wheelTargetY = 0;
let currentWheelY = 0;
let isWheelAnimating = false;

function getMaxScrollY(): number {
  return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
}

function prefersReducedMotion(): boolean {
  return (
    document.documentElement.getAttribute('data-a11y-reduced-motion') === 'true' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function cancelSmoothAnimations(): void {
  if (activeAnchorRaf !== 0) {
    window.cancelAnimationFrame(activeAnchorRaf);
    activeAnchorRaf = 0;
  }
  if (activeWheelRaf !== 0) {
    window.cancelAnimationFrame(activeWheelRaf);
    activeWheelRaf = 0;
  }
  isWheelAnimating = false;
}

export function smoothScrollToY(targetY: number, durationMs = 700): void {
  const clampedTarget = Math.max(0, Math.min(targetY, getMaxScrollY()));
  cancelSmoothAnimations();

  if (prefersReducedMotion() || durationMs <= 0) {
    window.scrollTo({top: clampedTarget, behavior: 'auto'});
    return;
  }

  const startY = window.scrollY;
  const distance = clampedTarget - startY;
  if (Math.abs(distance) < 1) {
    window.scrollTo({top: clampedTarget, behavior: 'auto'});
    return;
  }

  let startTime: number | null = null;

  const step = (timestamp: number) => {
    if (startTime === null) {
      startTime = timestamp;
    }
    const elapsed = timestamp - startTime;
    const progress = Math.min(1, elapsed / durationMs);
    // Ease-out quartic for responsive start and silky landing
    const eased = 1 - Math.pow(1 - progress, 4);
    const nextY = startY + distance * eased;

    window.scrollTo({
      top: nextY,
      behavior: 'instant' as ScrollBehavior,
    });

    if (progress < 1) {
      activeAnchorRaf = window.requestAnimationFrame(step);
    } else {
      activeAnchorRaf = 0;
      window.scrollTo({
        top: clampedTarget,
        behavior: 'instant' as ScrollBehavior,
      });
    }
  };

  activeAnchorRaf = window.requestAnimationFrame(step);
}

export function smoothScrollToHash(hash: string, headerOffset = 72): boolean {
  if (!hash.startsWith('#')) return false;
  const targetId = hash.slice(1);
  const targetElement = document.getElementById(targetId);
  if (!targetElement) return false;

  const targetTop =
    hash === '#home'
      ? 0
      : Math.max(
          0,
          targetElement.getBoundingClientRect().top + window.scrollY - headerOffset
        );

  smoothScrollToY(targetTop);

  try {
    window.history.pushState(null, '', hash);
  } catch {
    // Ignore history errors in restricted embedded contexts
  }

  return true;
}

function hasScrollableParent(target: EventTarget | null, deltaY: number): boolean {
  if (!(target instanceof Element)) return false;

  let current: Element | null = target;
  while (current && current !== document.documentElement && current !== document.body) {
    const style = window.getComputedStyle(current);
    const overflowY = style.overflowY;
    const isScrollable = overflowY === 'auto' || overflowY === 'scroll';

    if (isScrollable && current.scrollHeight > current.clientHeight) {
      const canScrollDown =
        deltaY > 0 && current.scrollTop + current.clientHeight < current.scrollHeight - 1;
      const canScrollUp = deltaY < 0 && current.scrollTop > 1;
      if (canScrollDown || canScrollUp) {
        return true;
      }
    }

    current = current.parentElement;
  }

  return false;
}

function normalizeWheelDelta(event: WheelEvent): number {
  if (event.deltaMode === 1) {
    return event.deltaY * 36;
  }
  if (event.deltaMode === 2) {
    return event.deltaY * window.innerHeight * 0.85;
  }
  return event.deltaY;
}

export function initSmoothWheelScrolling(): () => void {
  let lastFrameTime = 0;

  const tick = (timestamp: number) => {
    if (!isWheelAnimating) {
      activeWheelRaf = 0;
      return;
    }

    if (lastFrameTime === 0) {
      lastFrameTime = timestamp;
    }
    const dt = Math.min(48, Math.max(4, timestamp - lastFrameTime));
    lastFrameTime = timestamp;

    const maxScroll = getMaxScrollY();
    wheelTargetY = Math.max(0, Math.min(wheelTargetY, maxScroll));

    const diff = wheelTargetY - currentWheelY;
    if (Math.abs(diff) <= 0.45) {
      currentWheelY = wheelTargetY;
      window.scrollTo({
        top: currentWheelY,
        behavior: 'instant' as ScrollBehavior,
      });
      isWheelAnimating = false;
      activeWheelRaf = 0;
      lastFrameTime = 0;
      return;
    }

    const lerpFactor = 1 - Math.exp(-0.14 * (dt / 16.667));
    currentWheelY += diff * lerpFactor;

    window.scrollTo({
      top: currentWheelY,
      behavior: 'instant' as ScrollBehavior,
    });

    activeWheelRaf = window.requestAnimationFrame(tick);
  };

  const handleWheel = (event: WheelEvent) => {
    if (
      prefersReducedMotion() ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.deltaY === 0 ||
      Math.abs(event.deltaX) > Math.abs(event.deltaY)
    ) {
      return;
    }

    if (hasScrollableParent(event.target, event.deltaY)) {
      return;
    }

    // Cancel any running anchor scroll so manual wheel scrolling takes over immediately
    if (activeAnchorRaf !== 0) {
      window.cancelAnimationFrame(activeAnchorRaf);
      activeAnchorRaf = 0;
    }

    event.preventDefault();

    if (!isWheelAnimating) {
      currentWheelY = window.scrollY;
      wheelTargetY = window.scrollY;
      isWheelAnimating = true;
      lastFrameTime = 0;
    }

    const delta = normalizeWheelDelta(event);
    wheelTargetY = Math.max(0, Math.min(wheelTargetY + delta, getMaxScrollY()));

    if (activeWheelRaf === 0) {
      activeWheelRaf = window.requestAnimationFrame(tick);
    }
  };

  const handleManualInterruption = () => {
    cancelSmoothAnimations();
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (
      event.key === 'ArrowDown' ||
      event.key === 'ArrowUp' ||
      event.key === 'PageDown' ||
      event.key === 'PageUp' ||
      event.key === 'Home' ||
      event.key === 'End' ||
      event.key === ' '
    ) {
      cancelSmoothAnimations();
    }
  };

  window.addEventListener('wheel', handleWheel, {passive: false});
  window.addEventListener('touchstart', handleManualInterruption, {passive: true});
  window.addEventListener('mousedown', handleManualInterruption, {passive: true});
  window.addEventListener('keydown', handleKeyDown, {passive: true});

  return () => {
    cancelSmoothAnimations();
    window.removeEventListener('wheel', handleWheel);
    window.removeEventListener('touchstart', handleManualInterruption);
    window.removeEventListener('mousedown', handleManualInterruption);
    window.removeEventListener('keydown', handleKeyDown);
  };
}
