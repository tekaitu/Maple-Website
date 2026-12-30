import {FormEvent, useCallback, useEffect, useState} from 'react';
import {CheckCircle2, Plus, ShieldAlert, Trash2, TestTube2} from 'lucide-react';
import {
  FILTER_CATEGORIES,
  MODERATION_AUTO_ACTION_LABELS,
  type FilterCategory,
  type FilterMatchMode,
  type ModerationAutoAction,
  type ModerationFilterTestResult,
  type ModerationSeverity,
} from '../../../../shared/moderation';
import {mapleApiRequest} from '../../../context/PlatformContext';
import {MapleSelect} from '../../MapleSelect';
import {
  CsvListInput,
  ModToggle,
  hasModPerm,
  type ModerationActorSummary,
  type ModerationFilterRuleDto,
} from './types';

interface Props {
  actor: ModerationActorSummary;
  onFeedback: (fb: {ok: boolean; text: string} | null) => void;
}

const ALL_ACTIONS: ModerationAutoAction[] = [
  'delete_message',
  'dm_warning',
  'record_warning',
  'timeout',
  'kick',
  'ban',
  'staff_review',
];

export function ModerationFiltersTab({actor, onFeedback}: Props) {
  const canManage = hasModPerm(actor, 'mod.manage_filters');
  const canTest = hasModPerm(actor, 'mod.test_filters');
  const [category, setCategory] = useState<FilterCategory>('inappropriate_language');
  const [rules, setRules] = useState<ModerationFilterRuleDto[]>([]);
  const [loading, setLoading] = useState(true);

  // Create form
  const [term, setTerm] = useState('');
  const [matchMode, setMatchMode] = useState<FilterMatchMode>('word');
  const [severity, setSeverity] = useState<ModerationSeverity>('medium');
  const [actions, setActions] = useState<ModerationAutoAction[]>(['delete_message', 'record_warning']);
  const [exceptions, setExceptions] = useState<string[]>([]);
  const [excludedChannels, setExcludedChannels] = useState<string[]>([]);
  const [excludedRoles, setExcludedRoles] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // Live tester
  const [testText, setTestText] = useState('');
  const [testChannel, setTestChannel] = useState('');
  const [testRoles, setTestRoles] = useState('');
  const [testResult, setTestResult] = useState<ModerationFilterTestResult | null>(null);
  const [testing, setTesting] = useState(false);

  const loadRules = useCallback(async () => {
    setLoading(true);
    try {
      const res = await mapleApiRequest<{rules?: ModerationFilterRuleDto[]}>(
        `/api/v1/staff/moderation/filters?category=${encodeURIComponent(category)}`,
      );
      if (res.ok && Array.isArray(res.data.rules)) setRules(res.data.rules);
    } finally {
      setLoading(false);
    }
  }, [category]);

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!term.trim()) return;
    setSaving(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{rule?: ModerationFilterRuleDto; error?: string}>(
        '/api/v1/staff/moderation/filters',
        {
          method: 'POST',
          body: JSON.stringify({
            category,
            term: term.trim(),
            matchMode,
            severity,
            actions,
            exceptions,
            excludedChannelIds: excludedChannels,
            excludedRoleIds: excludedRoles,
            notes,
            enabled: true,
          }),
        },
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error || 'Failed to add rule.'});
        return;
      }
      setTerm('');
      setNotes('');
      setExceptions([]);
      onFeedback({ok: true, text: 'Filter rule added and synced.'});
      await loadRules();
    } finally {
      setSaving(false);
    }
  };

  const toggleRule = async (rule: ModerationFilterRuleDto, enabled: boolean) => {
    const res = await mapleApiRequest(`/api/v1/staff/moderation/filters/${rule.id}`, {
      method: 'PUT',
      body: JSON.stringify({enabled}),
    });
    if (res.ok) {
      await loadRules();
    } else {
      onFeedback({ok: false, text: res.data.error || 'Failed to toggle rule.'});
    }
  };

  const removeRule = async (ruleId: string) => {
    const res = await mapleApiRequest(`/api/v1/staff/moderation/filters/${ruleId}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      onFeedback({ok: true, text: 'Filter rule removed.'});
      await loadRules();
    } else {
      onFeedback({ok: false, text: res.data.error || 'Failed to delete rule.'});
    }
  };

  const runTest = async (e: FormEvent) => {
    e.preventDefault();
    setTesting(true);
    try {
      const res = await mapleApiRequest<{result?: ModerationFilterTestResult; error?: string}>(
        '/api/v1/staff/moderation/filters/test',
        {
          method: 'POST',
          body: JSON.stringify({
            content: testText,
            channelId: testChannel.trim() || undefined,
            memberRoleIds: testRoles
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
          }),
        },
      );
      if (res.ok && res.data.result) setTestResult(res.data.result);
      else onFeedback({ok: false, text: res.data.error || 'Filter test failed.'});
    } finally {
      setTesting(false);
    }
  };

  const toggleActionChoice = (act: ModerationAutoAction) => {
    setActions((prev) => (prev.includes(act) ? prev.filter((a) => a !== act) : [...prev, act]));
  };

  const catInfo = FILTER_CATEGORIES.find((c) => c.key === category)!;

  return (
    <div className="space-y-5">
      {/* Live Rule Tester */}
      <form
        onSubmit={runTest}
        className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
            <TestTube2 className="h-3.5 w-3.5 text-[#E25303] dark:text-[#F09A5A]" />
            Live Filter Tester
          </h3>
          <span className="text-[11px] text-slate-500 dark:text-[#8E8780]">
            Private staff sandbox · tests all enabled rules
          </span>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-12">
          <input
            type="text"
            value={testText}
            onChange={(e) => setTestText(e.target.value)}
            placeholder="Try: 'classic pass', 'fr33 n1tr0', 'f u c k', 's.p.a.m'..."
            className="md:col-span-5 rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-[#E25303] focus:outline-none dark:border-white/12 dark:bg-[#141416] dark:text-white"
          />
          <input
            type="text"
            value={testChannel}
            onChange={(e) => setTestChannel(e.target.value)}
            placeholder="Channel ID"
            className="md:col-span-2 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 dark:border-white/12 dark:bg-[#141416] dark:text-white"
          />
          <input
            type="text"
            value={testRoles}
            onChange={(e) => setTestRoles(e.target.value)}
            placeholder="Role IDs (CSV)"
            className="md:col-span-3 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 dark:border-white/12 dark:bg-[#141416] dark:text-white"
          />
          <button
            type="submit"
            disabled={!canTest || testing || !testText.trim()}
            className="md:col-span-2 rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#c84902] disabled:opacity-50 dark:bg-white dark:text-black"
          >
            {testing ? 'Testing...' : 'Test Message'}
          </button>
        </div>
        {testResult && (
          <div className="mt-3 rounded-lg border border-slate-900/10 bg-slate-50 p-3 text-xs dark:border-white/10 dark:bg-[#141416]">
            {testResult.excluded ? (
              <p className="font-semibold text-sky-700 dark:text-sky-300">
                Exempt: {testResult.excludedReason}
              </p>
            ) : testResult.matched ? (
              <div className="space-y-1.5">
                <p className="flex items-center gap-1.5 font-bold text-red-700 dark:text-red-300">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Matched {testResult.matches.length} rule(s) · Highest severity:{' '}
                  {testResult.highestSeverity?.toUpperCase()}
                </p>
                {testResult.matches.map((m) => (
                  <div key={m.ruleId} className="rounded border border-red-500/20 bg-white p-2 dark:bg-[#19191D]">
                    <span className="font-mono text-[11px] font-semibold text-slate-900 dark:text-white">
                      {m.term}
                    </span>{' '}
                    <span className="text-[11px] text-slate-500">({m.category} · {m.matchMode})</span>
                    <p className="mt-0.5 text-[11px] text-slate-600 dark:text-[#A5A09B]">{m.reason}</p>
                    {m.normalizationApplied.length > 0 && (
                      <p className="mt-0.5 text-[10.5px] text-amber-700 dark:text-amber-300">
                        Normalizations: {m.normalizationApplied.join(', ')}
                      </p>
                    )}
                  </div>
                ))}
                <p className="text-[11px] text-slate-600 dark:text-[#A5A09B]">
                  Recommended actions: <strong>{testResult.recommendedActions.join(', ')}</strong>
                </p>
              </div>
            ) : (
              <p className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                No active filter matched. Normalized preview:{' '}
                <code className="font-mono text-[11px]">{testResult.normalizedPreview}</code>
              </p>
            )}
            {testResult.suppressedByExceptions.length > 0 && (
              <p className="mt-1.5 text-[11px] text-slate-500">
                Suppressed by exception:{' '}
                {testResult.suppressedByExceptions.map((s) => `${s.term} (via "${s.exception}")`).join(', ')}
              </p>
            )}
          </div>
        )}
      </form>

      {/* Category Switcher */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-900/10 bg-white/95 p-1.5 dark:border-white/12 dark:bg-[#19191D]/90">
        {FILTER_CATEGORIES.map((c) => (
          <button
            key={c.key}
            type="button"
            onClick={() => setCategory(c.key)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              category === c.key
                ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                : 'text-slate-700 hover:bg-slate-100 dark:text-[#D2CCC6] dark:hover:bg-[#232328]'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Add Rule Form */}
      {canManage && (
        <form
          onSubmit={handleCreate}
          className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90"
        >
          <div className="mb-3">
            <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
              <Plus className="h-3.5 w-3.5 text-[#E25303]" />
              Add Rule to {catInfo.label}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">{catInfo.description}</p>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="md:col-span-4">
              <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#D2CCC6]">
                Word or Phrase
              </label>
              <input
                type="text"
                required
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder="e.g. free nitro"
                className="w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#E25303] focus:outline-none dark:border-white/12 dark:bg-[#141416] dark:text-white"
              />
            </div>
            <div className="md:col-span-3">
              <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#D2CCC6]">
                Match Mode
              </label>
              <MapleSelect
                value={matchMode}
                onChange={(v) => setMatchMode(v as FilterMatchMode)}
                options={[
                  {value: 'word', label: 'Whole Word (Safe)'},
                  {value: 'exact_phrase', label: 'Exact Phrase'},
                  {value: 'obfuscated', label: 'Obfuscation-Aware'},
                ]}
              />
            </div>
            <div className="md:col-span-2">
              <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#D2CCC6]">
                Severity
              </label>
              <MapleSelect
                value={severity}
                onChange={(v) => setSeverity(v as ModerationSeverity)}
                options={[
                  {value: 'low', label: 'Low'},
                  {value: 'medium', label: 'Medium'},
                  {value: 'high', label: 'High'},
                  {value: 'critical', label: 'Critical'},
                ]}
              />
            </div>
            <div className="md:col-span-3">
              <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#D2CCC6]">
                Note
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional staff note"
                className="w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-900 dark:border-white/12 dark:bg-[#141416] dark:text-white"
              />
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
            <CsvListInput
              label="Exceptions (false-positive allowlist)"
              value={exceptions}
              onChange={setExceptions}
              placeholder="comma-separated phrases"
            />
            <CsvListInput
              label="Excluded Channel IDs"
              value={excludedChannels}
              onChange={setExcludedChannels}
              placeholder="Discord channel IDs"
            />
            <CsvListInput
              label="Excluded Role IDs"
              value={excludedRoles}
              onChange={setExcludedRoles}
              placeholder="Discord role IDs"
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {ALL_ACTIONS.map((act) => {
                const selected = actions.includes(act);
                return (
                  <button
                    key={act}
                    type="button"
                    onClick={() => toggleActionChoice(act)}
                    className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors ${
                      selected
                        ? 'border-[#E25303] bg-[#E25303]/12 text-[#B84100] dark:border-[#F09A5A] dark:text-[#F09A5A]'
                        : 'border-slate-900/12 text-slate-600 dark:border-white/12 dark:text-[#A5A09B]'
                    }`}
                  >
                    {MODERATION_AUTO_ACTION_LABELS[act]}
                  </button>
                );
              })}
            </div>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#c84902] disabled:opacity-50 dark:bg-white dark:text-black"
            >
              {saving ? 'Adding...' : 'Add Rule'}
            </button>
          </div>
        </form>
      )}

      {/* Rules Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-900/10 bg-white/95 dark:border-white/12 dark:bg-[#19191D]/90">
        <table className="w-full min-w-[680px] text-left text-xs">
          <thead className="border-b border-slate-900/8 bg-slate-50 text-[10.5px] font-bold uppercase tracking-wide text-slate-500 dark:border-white/8 dark:bg-[#141416] dark:text-[#8E8780]">
            <tr>
              <th className="px-4 py-2.5">Rule Term</th>
              <th className="px-3 py-2.5">Mode</th>
              <th className="px-3 py-2.5">Severity</th>
              <th className="px-3 py-2.5">Actions</th>
              <th className="px-3 py-2.5">Exceptions</th>
              <th className="px-3 py-2.5">Enabled</th>
              <th className="px-3 py-2.5 text-right">Manage</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-900/6 dark:divide-white/6">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  Loading rules...
                </td>
              </tr>
            ) : rules.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  No filter rules configured in this category yet.
                </td>
              </tr>
            ) : (
              rules.map((rule) => (
                <tr key={rule.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                  <td className="px-4 py-2.5">
                    <p className="font-mono font-semibold text-slate-900 dark:text-white">
                      {rule.term}
                    </p>
                    {rule.notes && (
                      <p className="text-[10.5px] text-slate-500 dark:text-[#8E8780]">{rule.notes}</p>
                    )}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600 dark:text-[#D2CCC6]">
                    {rule.matchMode}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`inline-block rounded border px-2 py-0.5 text-[10.5px] font-bold uppercase ${
                        rule.severity === 'critical'
                          ? 'border-red-500/30 bg-red-500/12 text-red-700 dark:text-red-300'
                          : rule.severity === 'high'
                            ? 'border-orange-500/30 bg-orange-500/12 text-[#B84100] dark:text-[#F09A5A]'
                            : 'border-slate-500/20 bg-slate-500/10 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {rule.severity}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-[11px] text-slate-600 dark:text-[#A5A09B]">
                    {rule.actions.join(', ')}
                  </td>
                  <td className="px-3 py-2.5 text-[11px] text-slate-500">
                    {rule.exceptions.length > 0 ? rule.exceptions.join(', ') : '—'}
                  </td>
                  <td className="px-3 py-2.5">
                    <ModToggle
                      label={`Toggle ${rule.term}`}
                      checked={rule.enabled}
                      disabled={!canManage}
                      onChange={(next) => void toggleRule(rule, next)}
                    />
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => void removeRule(rule.id)}
                        className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                        title="Delete rule"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
