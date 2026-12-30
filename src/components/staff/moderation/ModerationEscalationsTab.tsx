import {useCallback, useEffect, useState} from 'react';
import {Plus, Save, Trash2} from 'lucide-react';
import {
  MODERATION_AUTO_ACTION_LABELS,
  type EscalationStepPolicy,
  type ModerationAutoAction,
} from '../../../../shared/moderation';
import {mapleApiRequest} from '../../../context/PlatformContext';
import {MapleSelect} from '../../MapleSelect';
import {
  ModToggle,
  hasModPerm,
  type EscalationPolicyDto,
  type ModerationActorSummary,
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

export function ModerationEscalationsTab({actor, onFeedback}: Props) {
  const canManage = hasModPerm(actor, 'mod.manage_escalations');
  const [policies, setPolicies] = useState<EscalationPolicyDto[]>([]);
  const [selectedCat, setSelectedCat] = useState('');
  const [draft, setDraft] = useState<EscalationPolicyDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadPolicies = useCallback(async () => {
    setLoading(true);
    try {
      const res = await mapleApiRequest<{policies?: EscalationPolicyDto[]}>(
        '/api/v1/staff/moderation/escalations',
      );
      if (res.ok && Array.isArray(res.data.policies) && res.data.policies.length > 0) {
        setPolicies(res.data.policies);
        const cat = selectedCat || res.data.policies[0].category;
        setSelectedCat(cat);
        const found = res.data.policies.find((p) => p.category === cat) ?? res.data.policies[0];
        setDraft(structuredClone(found));
      }
    } finally {
      setLoading(false);
    }
  }, [selectedCat]);

  useEffect(() => {
    void loadPolicies();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectCategory = (cat: string) => {
    setSelectedCat(cat);
    const found = policies.find((p) => p.category === cat);
    setDraft(found ? structuredClone(found) : null);
  };

  const updateStep = (idx: number, patch: Partial<EscalationStepPolicy>) => {
    if (!draft) return;
    const nextSteps = draft.steps.map((s, i) => (i === idx ? {...s, ...patch} : s));
    setDraft({...draft, steps: nextSteps});
  };

  const addStep = () => {
    if (!draft || draft.steps.length >= 10) return;
    const nextNum = (draft.steps[draft.steps.length - 1]?.violationNumber ?? 0) + 1;
    setDraft({
      ...draft,
      steps: [
        ...draft.steps,
        {
          violationNumber: nextNum,
          actions: ['delete_message', 'timeout'],
          timeoutMinutes: 60,
          randomTimeoutEnabled: false,
          randomTimeoutMinMinutes: 30,
          randomTimeoutMaxMinutes: 90,
          requireStaffReview: false,
          label: `Violation #${nextNum}`,
        },
      ],
    });
  };

  const savePolicy = async () => {
    if (!draft) return;
    setSaving(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{policy?: EscalationPolicyDto; error?: string}>(
        `/api/v1/staff/moderation/escalations/${encodeURIComponent(draft.category)}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            violationWindowHours: draft.violationWindowHours,
            warningExpiryDays: draft.warningExpiryDays,
            resetAfterCleanDays: draft.resetAfterCleanDays,
            enabled: draft.enabled,
            steps: draft.steps,
          }),
        },
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error || 'Could not save escalation policy.'});
        return;
      }
      onFeedback({ok: true, text: `Escalation policy for "${draft.label}" saved.`});
      if (res.data.policy) {
        setPolicies((prev) => prev.map((p) => (p.category === draft.category ? res.data.policy! : p)));
        setDraft(structuredClone(res.data.policy));
      }
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-900/10 bg-white/95 p-8 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#19191D]/90">
        Loading escalation policies...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
        <div className="min-w-[240px]">
          <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#D2CCC6]">
            Violation Category
          </label>
          <MapleSelect
            value={selectedCat}
            onChange={selectCategory}
            options={policies.map((p) => ({value: p.category, label: p.label}))}
          />
        </div>
        {draft && (
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-[#D2CCC6]">
              <span>Policy Enabled</span>
              <ModToggle
                label="Toggle escalation policy"
                checked={draft.enabled}
                disabled={!canManage}
                onChange={(v) => setDraft({...draft, enabled: v})}
              />
            </div>
            {canManage && (
              <button
                type="button"
                disabled={saving}
                onClick={savePolicy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#c84902] disabled:opacity-50 dark:bg-white dark:text-black"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? 'Saving...' : 'Save Policy'}
              </button>
            )}
          </div>
        )}
      </div>

      {draft && (
        <>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {[
              {
                label: 'Violation Counting Window (hours)',
                value: draft.violationWindowHours,
                onChange: (v: number) => setDraft({...draft, violationWindowHours: v}),
              },
              {
                label: 'Warning Expiry (days)',
                value: draft.warningExpiryDays,
                onChange: (v: number) => setDraft({...draft, warningExpiryDays: v}),
              },
              {
                label: 'Escalation Reset After Clean Period (days)',
                value: draft.resetAfterCleanDays,
                onChange: (v: number) => setDraft({...draft, resetAfterCleanDays: v}),
              },
            ].map((field) => (
              <div
                key={field.label}
                className="rounded-xl border border-slate-900/10 bg-white/95 p-3.5 dark:border-white/12 dark:bg-[#19191D]/90"
              >
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-[#D2CCC6]">
                  {field.label}
                </label>
                <input
                  type="number"
                  min={1}
                  max={720}
                  disabled={!canManage}
                  value={field.value}
                  onChange={(e) => field.onChange(Number(e.target.value) || 1)}
                  className="mt-1.5 w-full rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-white/12 dark:bg-[#141416] dark:text-white"
                />
              </div>
            ))}
          </div>

          <div className="space-y-3">
            {draft.steps.map((step, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-[#E25303]/12 px-2 py-0.5 font-mono text-[11px] font-bold text-[#B84100] dark:text-[#F09A5A]">
                      Violation #{step.violationNumber}
                    </span>
                    <input
                      type="text"
                      disabled={!canManage}
                      value={step.label}
                      onChange={(e) => updateStep(idx, {label: e.target.value})}
                      className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1 text-xs font-medium text-slate-900 dark:border-white/12 dark:bg-[#141416] dark:text-white"
                    />
                  </div>
                  {canManage && draft.steps.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({...draft, steps: draft.steps.filter((_, i) => i !== idx)})
                      }
                      className="rounded p-1 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {ALL_ACTIONS.map((act) => {
                    const active = step.actions.includes(act);
                    return (
                      <button
                        key={act}
                        type="button"
                        disabled={!canManage}
                        onClick={() => {
                          const next = active
                            ? step.actions.filter((a) => a !== act)
                            : [...step.actions, act];
                          updateStep(idx, {actions: next});
                        }}
                        className={`rounded border px-2 py-1 text-[11px] font-semibold ${
                          active
                            ? 'border-[#E25303] bg-[#E25303]/12 text-[#B84100] dark:border-[#F09A5A] dark:text-[#F09A5A]'
                            : 'border-slate-900/12 text-slate-600 dark:border-white/12 dark:text-[#A5A09B]'
                        }`}
                      >
                        {MODERATION_AUTO_ACTION_LABELS[act]}
                      </button>
                    );
                  })}
                </div>

                {step.actions.includes('timeout') && (
                  <div className="mt-3 grid grid-cols-1 gap-3 rounded-lg border border-slate-900/8 bg-slate-50 p-3 md:grid-cols-4 dark:border-white/8 dark:bg-[#141416]">
                    <div>
                      <label className="block text-[10.5px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                        Fixed Timeout (mins)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={40320}
                        disabled={!canManage || step.randomTimeoutEnabled}
                        value={step.timeoutMinutes ?? 5}
                        onChange={(e) => updateStep(idx, {timeoutMinutes: Number(e.target.value) || 5})}
                        className="mt-1 w-full rounded border border-slate-900/12 bg-white px-2.5 py-1 font-mono text-xs text-slate-900 disabled:opacity-45 dark:border-white/12 dark:bg-[#19191D] dark:text-white"
                      />
                    </div>
                    <div className="flex flex-col justify-center">
                      <span className="mb-1 text-[10.5px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                        Bounded Random Range
                      </span>
                      <ModToggle
                        label="Enable bounded random timeout"
                        checked={step.randomTimeoutEnabled}
                        disabled={!canManage}
                        onChange={(v) =>
                          updateStep(idx, {
                            randomTimeoutEnabled: v,
                            randomTimeoutMinMinutes: step.randomTimeoutMinMinutes ?? 5,
                            randomTimeoutMaxMinutes: step.randomTimeoutMaxMinutes ?? 15,
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                        Min Minutes
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={40320}
                        disabled={!canManage || !step.randomTimeoutEnabled}
                        value={step.randomTimeoutMinMinutes ?? 5}
                        onChange={(e) =>
                          updateStep(idx, {randomTimeoutMinMinutes: Number(e.target.value) || 1})
                        }
                        className="mt-1 w-full rounded border border-slate-900/12 bg-white px-2.5 py-1 font-mono text-xs text-slate-900 disabled:opacity-45 dark:border-white/12 dark:bg-[#19191D] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                        Max Minutes
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={40320}
                        disabled={!canManage || !step.randomTimeoutEnabled}
                        value={step.randomTimeoutMaxMinutes ?? 15}
                        onChange={(e) =>
                          updateStep(idx, {randomTimeoutMaxMinutes: Number(e.target.value) || 1})
                        }
                        className="mt-1 w-full rounded border border-slate-900/12 bg-white px-2.5 py-1 font-mono text-xs text-slate-900 disabled:opacity-45 dark:border-white/12 dark:bg-[#19191D] dark:text-white"
                      />
                    </div>
                  </div>
                )}
              </div>
            ))}

            {canManage && (
              <button
                type="button"
                onClick={addStep}
                className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-[#E25303] hover:text-[#E25303] dark:border-white/20 dark:text-[#D2CCC6]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Escalation Step
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
