import {X} from 'lucide-react';
import {useEffect, useState} from 'react';

const COOKIE_CONSENT_STORAGE_KEY = 'maple_cookie_consent_v1';
const COOKIE_CONSENT_COOKIE_NAME = 'maple_cookie_consent_v1';
const COOKIE_CONSENT_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;
const COOKIE_CONSENT_EVENT = 'maple:cookie-consent-changed';

export type CookieConsentChoice = 'accepted' | 'essential';

let inMemoryConsent: CookieConsentChoice | null = null;

function parseConsentValue(raw: string | null | undefined): CookieConsentChoice | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed === 'accepted' || trimmed === 'essential') return trimmed;
  try {
    const parsed = JSON.parse(trimmed) as {choice?: unknown};
    if (parsed?.choice === 'accepted' || parsed?.choice === 'essential') {
      return parsed.choice;
    }
    return null;
  } catch {
    return null;
  }
}

function readConsentCookie(): CookieConsentChoice | null {
  if (typeof document === 'undefined') return null;
  try {
    const prefix = `${COOKIE_CONSENT_COOKIE_NAME}=`;
    const parts = document.cookie.split(';');
    for (const part of parts) {
      const trimmed = part.trim();
      if (!trimmed.startsWith(prefix)) continue;
      const value = decodeURIComponent(trimmed.slice(prefix.length));
      const parsed = parseConsentValue(value);
      if (parsed) return parsed;
    }
  } catch {
    // Ignore cookie read errors in restricted contexts
  }
  return null;
}

function writeConsentCookie(choice: CookieConsentChoice): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  try {
    const hostname = window.location.hostname.toLowerCase();
    const isMapleDomain = hostname === 'mapleclient.net' || hostname.endsWith('.mapleclient.net');
    const isHttps = window.location.protocol === 'https:';
    const attributes = [
      `${COOKIE_CONSENT_COOKIE_NAME}=${encodeURIComponent(choice)}`,
      'Path=/',
      `Max-Age=${COOKIE_CONSENT_MAX_AGE_SECONDS}`,
      'SameSite=Lax',
    ];
    if (isMapleDomain) {
      attributes.push('Domain=.mapleclient.net');
    }
    if (isHttps) {
      attributes.push('Secure');
    }
    document.cookie = attributes.join('; ');
  } catch {
    // Ignore cookie write errors in restricted browsing modes
  }
}

function readFromStorage(storage: Storage | null): CookieConsentChoice | null {
  if (!storage) return null;
  try {
    return parseConsentValue(storage.getItem(COOKIE_CONSENT_STORAGE_KEY));
  } catch {
    return null;
  }
}

function writeToStorage(storage: Storage | null, choice: CookieConsentChoice): void {
  if (!storage) return;
  try {
    storage.setItem(
      COOKIE_CONSENT_STORAGE_KEY,
      JSON.stringify({
        choice,
        decidedAt: new Date().toISOString(),
      }),
    );
  } catch {
    // Ignore storage errors in restricted browsing modes
  }
}

function getSafeStorage(kind: 'localStorage' | 'sessionStorage'): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window[kind];
  } catch {
    return null;
  }
}

function readSavedConsent(): CookieConsentChoice | null {
  if (inMemoryConsent) return inMemoryConsent;
  if (typeof window === 'undefined') return null;

  const localStore = getSafeStorage('localStorage');
  const sessionStore = getSafeStorage('sessionStorage');
  const fromLocal = readFromStorage(localStore);
  const fromCookie = readConsentCookie();
  const fromSession = readFromStorage(sessionStore);
  const resolved = fromLocal ?? fromCookie ?? fromSession;

  if (resolved) {
    inMemoryConsent = resolved;
    if (!fromLocal) writeToStorage(localStore, resolved);
    if (!fromCookie) writeConsentCookie(resolved);
    if (!fromSession) writeToStorage(sessionStore, resolved);
  }

  return resolved;
}

function saveConsent(choice: CookieConsentChoice): void {
  inMemoryConsent = choice;
  if (typeof window === 'undefined') return;
  writeToStorage(getSafeStorage('localStorage'), choice);
  writeToStorage(getSafeStorage('sessionStorage'), choice);
  writeConsentCookie(choice);
  window.dispatchEvent(new CustomEvent(COOKIE_CONSENT_EVENT, {detail: choice}));
}

function CoolCookieIcon() {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="h-7 w-7 drop-shadow-[0_4px_8px_rgba(198,90,36,0.28)]"
    >
      <defs>
        <radialGradient id="maple-cookie-dough" cx="34%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#FFD89E" />
          <stop offset="52%" stopColor="#E68B3C" />
          <stop offset="100%" stopColor="#A64B14" />
        </radialGradient>
        <radialGradient id="maple-cookie-rim" cx="50%" cy="50%" r="50%">
          <stop offset="72%" stopColor="#000000" stopOpacity="0" />
          <stop offset="100%" stopColor="#5C280B" stopOpacity="0.42" />
        </radialGradient>
        <linearGradient id="maple-cookie-gloss" x1="16" y1="10" x2="42" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.6" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Main bitten cookie body */}
      <path
        d="M32 7C18.193 7 7 18.193 7 32C7 45.807 18.193 57 32 57C45.807 57 57 45.807 57 32C57 30.82 56.918 29.66 56.76 28.524C53.68 29.18 50.32 27.6 49.1 24.5C46.02 25.44 42.6 23.7 41.8 20.5C39.2 21.15 36.4 19.6 35.85 16.95C33.4 16.85 31.35 14.9 31.1 12.45C31.01 10.64 31.42 8.78 32 7Z"
        fill="url(#maple-cookie-dough)"
      />
      <path
        d="M32 7C18.193 7 7 18.193 7 32C7 45.807 18.193 57 32 57C45.807 57 57 45.807 57 32C57 30.82 56.918 29.66 56.76 28.524C53.68 29.18 50.32 27.6 49.1 24.5C46.02 25.44 42.6 23.7 41.8 20.5C39.2 21.15 36.4 19.6 35.85 16.95C33.4 16.85 31.35 14.9 31.1 12.45C31.01 10.64 31.42 8.78 32 7Z"
        fill="url(#maple-cookie-rim)"
      />
      <path
        d="M32 7C18.193 7 7 18.193 7 32C7 45.807 18.193 57 32 57C45.807 57 57 45.807 57 32C57 30.82 56.918 29.66 56.76 28.524C53.68 29.18 50.32 27.6 49.1 24.5C46.02 25.44 42.6 23.7 41.8 20.5C39.2 21.15 36.4 19.6 35.85 16.95C33.4 16.85 31.35 14.9 31.1 12.45C31.01 10.64 31.42 8.78 32 7Z"
        stroke="#7A360E"
        strokeOpacity="0.4"
        strokeWidth="1.5"
      />

      {/* Glossy top-left sheen */}
      <ellipse cx="22.5" cy="20.5" rx="11" ry="6.5" transform="rotate(-32 22.5 20.5)" fill="url(#maple-cookie-gloss)" />

      {/* Rich chocolate chips */}
      <circle cx="21" cy="24" r="4.2" fill="#4A2311" />
      <circle cx="19.6" cy="22.6" r="1.1" fill="#8C5338" />

      <circle cx="34" cy="31" r="4.8" fill="#3D1C0D" />
      <circle cx="32.4" cy="29.4" r="1.3" fill="#7D4930" />

      <circle cx="19" cy="40" r="3.6" fill="#4A2311" />
      <circle cx="17.8" cy="38.8" r="0.95" fill="#8C5338" />

      <circle cx="32" cy="47.5" r="3.9" fill="#3D1C0D" />
      <circle cx="30.7" cy="46.2" r="1.05" fill="#7D4930" />

      <circle cx="46.5" cy="39.5" r="4.1" fill="#4A2311" />
      <circle cx="45.1" cy="38.2" r="1.1" fill="#8C5338" />

      <circle cx="28" cy="18.5" r="2.2" fill="#542914" />
      <circle cx="41.5" cy="32.5" r="2.1" fill="#542914" />
      <circle cx="25.5" cy="36" r="2.0" fill="#542914" />

      {/* Floating baked crumbs near the bite */}
      <circle cx="47.5" cy="11.5" r="2.3" fill="#E68B3C" />
      <circle cx="55.5" cy="16.5" r="1.7" fill="#C9742A" />
      <circle cx="52" cy="7.5" r="1.2" fill="#FFD89E" />
    </svg>
  );
}

export function CookieConsentBanner() {
  const forceDark =
    typeof window !== 'undefined' && window.location.pathname.startsWith('/partnerships');
  const [visible, setVisible] = useState<boolean>(() => !readSavedConsent());
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (readSavedConsent()) {
      setVisible(false);
      return;
    }

    const frame = window.requestAnimationFrame(() => setMounted(true));

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== COOKIE_CONSENT_STORAGE_KEY) return;
      if (parseConsentValue(event.newValue)) {
        inMemoryConsent = parseConsentValue(event.newValue);
        setVisible(false);
      }
    };

    const handleConsentChange = () => {
      setVisible(false);
    };

    window.addEventListener('storage', handleStorage);
    window.addEventListener(COOKIE_CONSENT_EVENT, handleConsentChange);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(COOKIE_CONSENT_EVENT, handleConsentChange);
    };
  }, []);

  if (!visible) return null;

  const handleChoice = (choice: CookieConsentChoice) => {
    saveConsent(choice);
    setVisible(false);
  };

  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label="Cookie preferences"
      className={`fixed bottom-4 left-1/2 z-[85] w-[calc(100%-1.5rem)] max-w-[740px] -translate-x-1/2 transition-all duration-300 sm:bottom-6 ${
        forceDark ? 'dark' : ''
      } ${mounted ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0'}`}
    >
      <div className="relative overflow-hidden rounded-[24px] border border-white/65 bg-white/55 px-4 py-3.5 shadow-[0_12px_36px_rgba(15,23,42,0.14),inset_0_1px_0_rgba(255,255,255,0.85)] ring-1 ring-slate-900/[0.08] backdrop-blur-2xl backdrop-saturate-150 md:rounded-full md:py-2.5 md:pr-3 md:pl-3 dark:border-white/[0.16] dark:bg-[#141416]/80 dark:shadow-[0_16px_44px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.16)] dark:ring-white/[0.06]">
        {/* Specular liquid-glass reflection aligned with the scrolled navbar dock */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(125deg,rgba(255,255,255,0.52)_0%,rgba(255,255,255,0.10)_38%,transparent_64%,rgba(226,83,3,0.06)_100%)] dark:bg-[linear-gradient(125deg,rgba(255,255,255,0.10)_0%,rgba(255,255,255,0.02)_40%,transparent_64%,rgba(228,119,53,0.08)_100%)]"
        />

        {/* Subtle warm maple glow behind the cookie icon */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-6 -left-4 h-24 w-24 rounded-full bg-[#E25303]/16 blur-2xl dark:bg-[#E47735]/16"
        />

        <div className="relative flex flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-4">
          <div className="flex items-center gap-3 pr-7 md:pr-0">
            <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/70 bg-white/65 shadow-xs dark:border-white/18 dark:bg-white/[0.1]">
              <CoolCookieIcon />
            </div>

            <div className="min-w-0">
              <h2 className="font-display text-sm leading-tight font-bold tracking-tight text-slate-950 dark:text-white">
                We use cookies
              </h2>
              <p className="mt-0.5 text-xs leading-snug text-slate-600 dark:text-[#A5A09B]">
                Essential cookies keep you signed in. Optional ones remember your preferences.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => handleChoice('essential')}
              className="whitespace-nowrap rounded-full border border-white/65 bg-white/50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-white/80 hover:text-[#E25303] dark:border-white/15 dark:bg-white/[0.08] dark:text-[#D2CCC6] dark:hover:bg-white/[0.16] dark:hover:text-white"
            >
              Essential Only
            </button>
            <button
              type="button"
              onClick={() => handleChoice('accepted')}
              className="whitespace-nowrap rounded-full bg-[#E25303] px-4 py-2 text-xs font-bold text-white shadow-[0_6px_16px_rgba(226,83,3,0.28),inset_0_1px_0_rgba(255,255,255,0.3)] transition-colors hover:bg-[#C74602] dark:shadow-[0_8px_20px_rgba(226,83,3,0.32),inset_0_1px_0_rgba(255,255,255,0.22)] dark:hover:bg-[#E47735]"
            >
              Accept Cookies
            </button>
            <button
              type="button"
              onClick={() => handleChoice('essential')}
              aria-label="Dismiss cookie notice"
              className="absolute top-0 right-0 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/65 bg-white/50 text-slate-500 transition-colors hover:bg-white/80 hover:text-slate-900 md:static md:ml-0.5 md:h-8 md:w-8 dark:border-white/15 dark:bg-white/[0.08] dark:text-[#A5A09B] dark:hover:bg-white/[0.16] dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
