import {useEffect, useState} from 'react';

const COOKIE_CONSENT_STORAGE_KEY = 'maple_cookie_consent_v1';

export type CookieConsentChoice = 'accepted' | 'essential';

function readSavedConsent(): CookieConsentChoice | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {choice?: unknown};
    if (parsed?.choice === 'accepted' || parsed?.choice === 'essential') {
      return parsed.choice;
    }
    return null;
  } catch {
    return null;
  }
}

function saveConsent(choice: CookieConsentChoice): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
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

function CoolCookieIcon() {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="h-9 w-9 drop-shadow-[0_6px_12px_rgba(154,71,18,0.38)]"
    >
      <defs>
        <radialGradient id="maple-cookie-dough" cx="34%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#FFD28E" />
          <stop offset="52%" stopColor="#E49243" />
          <stop offset="100%" stopColor="#9E4B15" />
        </radialGradient>
        <radialGradient id="maple-cookie-rim" cx="50%" cy="50%" r="50%">
          <stop offset="72%" stopColor="#000000" stopOpacity="0" />
          <stop offset="100%" stopColor="#5C280B" stopOpacity="0.45" />
        </radialGradient>
        <linearGradient id="maple-cookie-gloss" x1="16" y1="10" x2="42" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.65" />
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
        strokeOpacity="0.45"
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
      <circle cx="47.5" cy="11.5" r="2.3" fill="#E49243" />
      <circle cx="55.5" cy="16.5" r="1.7" fill="#C9742A" />
      <circle cx="52" cy="7.5" r="1.2" fill="#FFD28E" />
    </svg>
  );
}

export function CookieConsentBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!readSavedConsent()) {
      setVisible(true);
    }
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
      className="fixed bottom-6 left-1/2 z-[85] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2"
    >
      <div className="relative overflow-hidden rounded-3xl border border-white/60 bg-white/25 p-4 shadow-[0_22px_60px_rgba(20,10,4,0.18),inset_0_1px_0_rgba(255,255,255,0.82),inset_0_-1px_0_rgba(255,255,255,0.2)] backdrop-blur-2xl backdrop-saturate-[1.85] sm:px-5 sm:py-4 dark:border-white/20 dark:bg-[#141418]/30 dark:shadow-[0_24px_64px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(255,255,255,0.24),inset_0_-1px_0_rgba(255,255,255,0.06)]">
        {/* Specular liquid-glass sheen overlay */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(125deg,rgba(255,255,255,0.48)_0%,rgba(255,255,255,0.08)_38%,transparent_62%,rgba(226,83,3,0.10)_100%)] dark:bg-[linear-gradient(125deg,rgba(255,255,255,0.16)_0%,rgba(255,255,255,0.03)_38%,transparent_62%,rgba(240,154,90,0.10)_100%)]"
        />

        {/* Soft warm glow behind the cookie */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-8 -left-4 h-28 w-28 rounded-full bg-[#E25303]/22 blur-2xl dark:bg-[#F09A5A]/18"
        />

        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3.5">
            <div className="relative flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl border border-white/65 bg-white/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_8px_20px_rgba(154,71,18,0.16)] backdrop-blur-xl dark:border-white/18 dark:bg-white/[0.08] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_10px_24px_rgba(0,0,0,0.4)]">
              <CoolCookieIcon />
            </div>

            <div className="min-w-0">
              <h2 className="font-display text-sm font-extrabold tracking-tight text-slate-950 dark:text-white">
                We use cookies
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-700/95 dark:text-[#DDD8D3]/90">
                Essential cookies keep you signed in and secure, while optional cookies remember your preferences.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => handleChoice('essential')}
              className="rounded-xl border border-white/60 bg-white/35 px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] backdrop-blur-md transition-all hover:bg-white/55 hover:text-slate-950 dark:border-white/20 dark:bg-white/[0.09] dark:text-[#F0ECE8] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] dark:hover:bg-white/[0.16] dark:hover:text-white"
            >
              Essential Only
            </button>
            <button
              type="button"
              onClick={() => handleChoice('accepted')}
              className="rounded-xl border border-white/35 bg-gradient-to-b from-[#F26A1B]/95 to-[#D94A00]/95 px-4 py-2 text-xs font-bold text-white shadow-[0_10px_24px_rgba(226,83,3,0.4),inset_0_1px_0_rgba(255,255,255,0.42)] backdrop-blur-md transition-all hover:from-[#F6762B] hover:to-[#E25303]"
            >
              Accept Cookies
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
