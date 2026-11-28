import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import {mapleApiRequest, usePlatform} from './PlatformContext';

export interface AccessibilitySettings {
  textScale: number; // 80 - 200
  highContrast: boolean;
  reducedMotion: boolean;
}

export const ACCESSIBILITY_STORAGE_KEY = 'maple_accessibility_settings_v1';

export const DEFAULT_ACCESSIBILITY_SETTINGS: AccessibilitySettings = {
  textScale: 100,
  highContrast: false,
  reducedMotion: false,
};

function sanitizeSettings(raw: unknown): AccessibilitySettings {
  if (!raw || typeof raw !== 'object') {
    return {...DEFAULT_ACCESSIBILITY_SETTINGS};
  }
  const obj = raw as Record<string, unknown>;
  const rawScale =
    typeof obj.textScale === 'number' && Number.isFinite(obj.textScale) ? obj.textScale : 100;
  const clampedScale = Math.min(200, Math.max(80, Math.round(rawScale / 10) * 10));

  return {
    textScale: clampedScale,
    highContrast: Boolean(obj.highContrast),
    reducedMotion: Boolean(obj.reducedMotion),
  };
}

export function loadAccessibilitySettings(): AccessibilitySettings {
  if (typeof window === 'undefined') {
    return {...DEFAULT_ACCESSIBILITY_SETTINGS};
  }
  try {
    const raw = window.localStorage.getItem(ACCESSIBILITY_STORAGE_KEY);
    if (!raw) return {...DEFAULT_ACCESSIBILITY_SETTINGS};
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return {...DEFAULT_ACCESSIBILITY_SETTINGS};
  }
}

export function applyAccessibilityToDocument(settings: AccessibilitySettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  if (settings.textScale !== 100) {
    root.setAttribute('data-a11y-scaled', 'true');
    root.style.setProperty('--maple-a11y-scale', String(settings.textScale / 100));
  } else {
    root.removeAttribute('data-a11y-scaled');
    root.style.removeProperty('--maple-a11y-scale');
  }

  if (settings.highContrast) {
    root.setAttribute('data-a11y-high-contrast', 'true');
  } else {
    root.removeAttribute('data-a11y-high-contrast');
  }

  if (settings.reducedMotion) {
    root.setAttribute('data-a11y-reduced-motion', 'true');
  } else {
    root.removeAttribute('data-a11y-reduced-motion');
  }
}

interface AccessibilityContextValue {
  canUseAccessibility: boolean;
  settings: AccessibilitySettings;
  activeCount: number;
  isPanelOpen: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
  openPanel: () => void;
  closePanel: (restoreFocus?: boolean) => void;
  togglePanel: () => void;
  updateSetting: <K extends keyof AccessibilitySettings>(
    key: K,
    value: AccessibilitySettings[K],
  ) => void;
  resetAll: () => void;
}

const AccessibilityContext = createContext<AccessibilityContextValue | null>(null);

export function AccessibilityProvider({children}: {children: ReactNode}) {
  const {account} = usePlatform();
  const canUseAccessibility =
    account !== null &&
    (account.role === 'admin' || account.role === 'staff' || account.role === 'moderator');

  const [settings, setSettings] = useState<AccessibilitySettings>(() => loadAccessibilitySettings());
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const effectiveSettings = canUseAccessibility ? settings : DEFAULT_ACCESSIBILITY_SETTINGS;

  useLayoutEffect(() => {
    applyAccessibilityToDocument(effectiveSettings);
  }, [effectiveSettings]);

  useEffect(() => {
    if (!canUseAccessibility) {
      setIsPanelOpen(false);
    }
  }, [canUseAccessibility]);

  // Hydrate server-persisted preferences for authorized staff sessions
  useEffect(() => {
    if (!canUseAccessibility || !account?.id) return;
    let cancelled = false;
    void mapleApiRequest<{
      preferences?: {
        textScale?: number;
        highContrast?: boolean;
        reducedMotion?: boolean;
        updatedAtIso?: string | null;
      };
    }>('/api/v1/staff/accessibility').then((res) => {
      if (cancelled || !res.ok || !res.data.preferences) return;
      const prefs = res.data.preferences;
      if (prefs.updatedAtIso) {
        const sanitized = sanitizeSettings(prefs);
        setSettings(sanitized);
        try {
          window.localStorage.setItem(ACCESSIBILITY_STORAGE_KEY, JSON.stringify(sanitized));
        } catch {
          // Ignore storage restrictions
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [canUseAccessibility, account?.id]);

  const persistStaffSettings = useCallback(
    (next: AccessibilitySettings) => {
      if (!canUseAccessibility) return;
      try {
        window.localStorage.setItem(ACCESSIBILITY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage restrictions
      }
      void mapleApiRequest('/api/v1/staff/accessibility', {
        method: 'PUT',
        body: JSON.stringify(next),
      }).catch(() => null);
    },
    [canUseAccessibility],
  );

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === ACCESSIBILITY_STORAGE_KEY && canUseAccessibility) {
        setSettings(loadAccessibilitySettings());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [canUseAccessibility]);

  const openPanel = useCallback(() => {
    if (!canUseAccessibility) return;
    setIsPanelOpen(true);
  }, [canUseAccessibility]);

  const closePanel = useCallback((restoreFocus = true) => {
    setIsPanelOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => {
        triggerRef.current?.focus();
      });
    }
  }, []);

  const togglePanel = useCallback(() => {
    if (!canUseAccessibility) return;
    setIsPanelOpen((prev) => {
      const next = !prev;
      if (!next) {
        window.requestAnimationFrame(() => {
          triggerRef.current?.focus();
        });
      }
      return next;
    });
  }, [canUseAccessibility]);

  const updateSetting = useCallback(
    <K extends keyof AccessibilitySettings>(key: K, value: AccessibilitySettings[K]) => {
      if (!canUseAccessibility) return;
      setSettings((prev) => {
        const next = sanitizeSettings({...prev, [key]: value});
        persistStaffSettings(next);
        return next;
      });
    },
    [canUseAccessibility, persistStaffSettings],
  );

  const resetAll = useCallback(() => {
    if (!canUseAccessibility) return;
    const defaults = {...DEFAULT_ACCESSIBILITY_SETTINGS};
    setSettings(defaults);
    persistStaffSettings(defaults);
  }, [canUseAccessibility, persistStaffSettings]);

  const activeCount = useMemo(() => {
    if (!canUseAccessibility) return 0;
    let count = 0;
    if (settings.textScale !== 100) count += 1;
    if (settings.highContrast) count += 1;
    if (settings.reducedMotion) count += 1;
    return count;
  }, [canUseAccessibility, settings]);

  const value = useMemo<AccessibilityContextValue>(
    () => ({
      canUseAccessibility,
      settings: effectiveSettings,
      activeCount,
      isPanelOpen,
      triggerRef,
      openPanel,
      closePanel,
      togglePanel,
      updateSetting,
      resetAll,
    }),
    [
      canUseAccessibility,
      effectiveSettings,
      activeCount,
      isPanelOpen,
      openPanel,
      closePanel,
      togglePanel,
      updateSetting,
      resetAll,
    ],
  );

  return <AccessibilityContext.Provider value={value}>{children}</AccessibilityContext.Provider>;
}

export function useAccessibility(): AccessibilityContextValue {
  const ctx = useContext(AccessibilityContext);
  if (!ctx) {
    throw new Error('useAccessibility must be used within an AccessibilityProvider');
  }
  return ctx;
}
