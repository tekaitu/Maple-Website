import {Check, Flag} from 'lucide-react';
import {FormEvent, useCallback, useEffect, useState} from 'react';
import {getIsoCountryName} from '../../shared/countries';
import {mapleApiRequest} from '../context/PlatformContext';
import {CountryFlag} from './CountryFlag';
import {CountrySelector} from './CountrySelector';

export interface AccountCountryFlagPreference {
  countryCode: string | null;
  showCountryFlag: boolean;
  linkedTeamMember: {
    id: string;
    displayName: string;
    roleKey: string;
  } | null;
}

interface StaffCountryFlagCardProps {
  onSaved?: (pref: AccountCountryFlagPreference) => void;
  compact?: boolean;
  variant?: 'default' | 'dashboard';
}

export function StaffCountryFlagCard({
  onSaved,
  compact = false,
  variant = 'default',
}: StaffCountryFlagCardProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [countryCode, setCountryCode] = useState<string | null>(null);
  const [showCountryFlag, setShowCountryFlag] = useState(false);
  const [feedback, setFeedback] = useState<{ok: boolean; text: string} | null>(null);

  const loadPreference = useCallback(async () => {
    setLoading(true);
    try {
      const res = await mapleApiRequest<AccountCountryFlagPreference>(
        '/api/v1/account/country-flag',
      );
      if (res.ok) {
        setCountryCode(res.data.countryCode ?? null);
        setShowCountryFlag(Boolean(res.data.showCountryFlag));
      } else {
        setFeedback({
          ok: false,
          text: res.data.error ?? 'Could not load your country flag setting.',
        });
      }
    } catch {
      setFeedback({ok: false, text: 'Could not reach the server to load your flag setting.'});
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPreference();
  }, [loadPreference]);

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || loading) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await mapleApiRequest<AccountCountryFlagPreference>(
        '/api/v1/account/country-flag',
        {
          method: 'PUT',
          body: JSON.stringify({
            countryCode: countryCode ?? null,
            showCountryFlag,
          }),
        },
      );
      if (!res.ok) {
        setFeedback({
          ok: false,
          text: res.data.error ?? 'Could not save your country flag preference.',
        });
        return;
      }
      setCountryCode(res.data.countryCode ?? null);
      setShowCountryFlag(Boolean(res.data.showCountryFlag));
      setFeedback({
        ok: true,
        text:
          res.data.showCountryFlag && res.data.countryCode
            ? `Saved. Your ${getIsoCountryName(res.data.countryCode) ?? res.data.countryCode} flag is now visible.`
            : 'Saved. Your country flag is hidden.',
      });
      onSaved?.(res.data);
    } catch {
      setFeedback({ok: false, text: 'Network error while saving your country flag preference.'});
    } finally {
      setSaving(false);
    }
  };

  const containerClass =
    variant === 'dashboard'
      ? 'maple-dash-surface maple-widget-snow-cap rounded-2xl border border-slate-900/[0.08] bg-white/[0.97] p-5 ring-1 ring-slate-900/[0.04] dark:border-white/[0.1] dark:bg-[#19191D]/[0.96] dark:ring-white/[0.03]'
      : compact
        ? 'rounded-xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/12 dark:bg-[#19191D]/90'
        : 'space-y-4 border-t border-slate-900/10 pt-5 dark:border-white/10';

  const inputId =
    variant === 'dashboard'
      ? 'dashboard-country-selector'
      : compact
        ? 'panel-country-selector'
        : 'account-country-selector';

  return (
    <form onSubmit={(e) => void handleSave(e)} className={containerClass}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-950 dark:text-white">
            <Flag className="h-3.5 w-3.5 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
            <span>Country Flag</span>
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
            Choose a country flag to display next to your name on your profile.
          </p>
        </div>

        {!loading && countryCode && showCountryFlag && (
          <span
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/10 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 dark:border-white/10 dark:bg-[#141416] dark:text-[#D2CCC6]"
            aria-label="Flag preview"
          >
            <CountryFlag code={countryCode} className="h-3 w-[18px]" />
            <span>{getIsoCountryName(countryCode) ?? countryCode}</span>
          </span>
        )}
      </div>

      <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,320px)_1fr] sm:items-center">
        <div className="space-y-1.5">
          <label
            htmlFor={inputId}
            className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
          >
            Country
          </label>
          <CountrySelector
            id={inputId}
            value={countryCode}
            onChange={setCountryCode}
            disabled={loading || saving}
          />
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 pt-1 text-xs font-semibold text-slate-800 select-none sm:pt-5 dark:text-[#E7E2DD]">
          <input
            type="checkbox"
            checked={showCountryFlag}
            disabled={loading || saving}
            onChange={(e) => setShowCountryFlag(e.target.checked)}
            className="h-4 w-4 rounded border-slate-900/20 accent-[#E25303] dark:border-white/25"
          />
          <span>Show my country flag next to my name</span>
        </label>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={loading || saving}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black dark:hover:bg-[#E7E2DD]"
        >
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{saving ? 'Saving...' : 'Save Flag Preference'}</span>
        </button>

        {feedback && (
          <p
            role="status"
            className={`text-xs ${
              feedback.ok
                ? 'text-emerald-700 dark:text-emerald-300'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {feedback.text}
          </p>
        )}
      </div>
    </form>
  );
}
