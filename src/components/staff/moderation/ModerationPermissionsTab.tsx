import {useCallback, useEffect, useState} from 'react';
import {Save} from 'lucide-react';
import {
  ALL_MODERATION_PERMISSIONS,
  MODERATION_ROLE_LABELS,
  MODERATION_ROLE_ORDER,
  type ModerationPermission,
  type ModerationRoleKey,
} from '../../../../shared/moderation';
import {mapleApiRequest} from '../../../context/PlatformContext';
import {
  CsvListInput,
  hasModPerm,
  type ConfigAuditLogItem,
  type ModerationActorSummary,
  type ModerationGuildConfig,
} from './types';

interface Props {
  config: ModerationGuildConfig;
  actor: ModerationActorSummary;
  onRefresh: () => Promise<void>;
  onFeedback: (fb: {ok: boolean; text: string} | null) => void;
}

export function ModerationPermissionsTab({config, actor, onRefresh, onFeedback}: Props) {
  const canEditMatrix = hasModPerm(actor, 'mod.manage_permissions');
  const canEditExemptions = hasModPerm(actor, 'mod.manage_workflows');
  const canViewAudit = hasModPerm(actor, 'mod.view_audit_logs');

  const [matrix, setMatrix] = useState<Record<ModerationRoleKey, ModerationPermission[]> | null>(null);
  const [auditLogs, setAuditLogs] = useState<ConfigAuditLogItem[]>([]);
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);
  const [exemptRoles, setExemptRoles] = useState(config.workflows.exemptRoleIds);
  const [exemptChannels, setExemptChannels] = useState(config.workflows.exemptChannelIds);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [mRes, aRes] = await Promise.all([
      mapleApiRequest<{matrix?: Record<ModerationRoleKey, ModerationPermission[]>}>(
        '/api/v1/staff/moderation/permissions',
      ),
      canViewAudit
        ? mapleApiRequest<{logs?: ConfigAuditLogItem[]}>('/api/v1/staff/moderation/audit-logs')
        : Promise.resolve({ok: true, data: {logs: [] as ConfigAuditLogItem[]}}),
    ]);
    if (mRes.ok && mRes.data.matrix) setMatrix(mRes.data.matrix);
    if (aRes.ok && Array.isArray(aRes.data.logs)) setAuditLogs(aRes.data.logs);
  }, [canViewAudit]);

  useEffect(() => {
    void load();
  }, [load]);

  const togglePerm = (role: ModerationRoleKey, perm: ModerationPermission) => {
    if (!matrix || role === 'owner' || !canEditMatrix) return;
    const current = matrix[role] ?? [];
    const next = current.includes(perm)
      ? current.filter((p) => p !== perm)
      : [...current, perm];
    setMatrix({...matrix, [role]: next});
  };

  const saveMatrix = async () => {
    if (!matrix) return;
    setSaving(true);
    try {
      const res = await mapleApiRequest('/api/v1/staff/moderation/permissions', {
        method: 'PUT',
        body: JSON.stringify({matrix}),
      });
      if (!res.ok) onFeedback({ok: false, text: res.data.error || 'Could not save permissions.'});
      else {
        onFeedback({ok: true, text: 'Role permissions matrix updated and audited.'});
        await load();
      }
    } finally {
      setSaving(false);
    }
  };

  const saveExemptions = async () => {
    setSaving(true);
    try {
      const res = await mapleApiRequest('/api/v1/staff/moderation/config', {
        method: 'PUT',
        body: JSON.stringify({
          workflows: {...config.workflows, exemptRoleIds: exemptRoles, exemptChannelIds: exemptChannels},
          changeSummary: 'Updated global exempt roles/channels',
        }),
      });
      if (!res.ok) onFeedback({ok: false, text: res.data.error || 'Could not save exemptions.'});
      else {
        onFeedback({ok: true, text: 'Global exemptions saved.'});
        await Promise.all([onRefresh(), load()]);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Global Exemptions */}
      <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
            Global Automod Exemptions
          </h3>
          {canEditExemptions && (
            <button
              type="button"
              disabled={saving}
              onClick={saveExemptions}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-semibold text-white"
            >
              <Save className="h-3.5 w-3.5" />
              Save Exemptions
            </button>
          )}
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          <CsvListInput
            label="Exempt Role IDs"
            value={exemptRoles}
            onChange={setExemptRoles}
            placeholder="Discord role snowflake IDs"
          />
          <CsvListInput
            label="Exempt Channel IDs"
            value={exemptChannels}
            onChange={setExemptChannels}
            placeholder="Discord channel snowflake IDs"
          />
        </div>
      </div>

      {/* Role Permission Matrix */}
      <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
              Staff Role Permission Matrix
            </h3>
            <p className="text-[11px] text-slate-500">
              Owner always retains full access. Only Owners can modify this matrix.
            </p>
          </div>
          {canEditMatrix && (
            <button
              type="button"
              disabled={saving}
              onClick={saveMatrix}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-black"
            >
              <Save className="h-3.5 w-3.5" />
              Save Permissions
            </button>
          )}
        </div>

        <div className="max-h-[420px] overflow-auto rounded-lg border border-slate-900/8 dark:border-white/8">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 text-[10.5px] font-bold uppercase tracking-wide text-slate-500 dark:bg-[#141416] dark:text-[#8E8780]">
              <tr>
                <th className="px-3 py-2">Permission</th>
                {MODERATION_ROLE_ORDER.map((role) => (
                  <th key={role} className="px-2 py-2 text-center">
                    {MODERATION_ROLE_LABELS[role]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900/6 dark:divide-white/6">
              {ALL_MODERATION_PERMISSIONS.map((perm) => (
                <tr key={perm} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                  <td className="px-3 py-1.5 font-mono text-[11px] text-slate-800 dark:text-[#EAE5E0]">
                    {perm}
                  </td>
                  {MODERATION_ROLE_ORDER.map((role) => {
                    const checked = matrix ? (matrix[role] ?? []).includes(perm) : false;
                    return (
                      <td key={role} className="px-2 py-1.5 text-center">
                        <input
                          type="checkbox"
                          checked={role === 'owner' ? true : checked}
                          disabled={role === 'owner' || !canEditMatrix}
                          onChange={() => togglePerm(role, perm)}
                          className="h-3.5 w-3.5 accent-[#E25303] disabled:opacity-50"
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Config Audit History */}
      {canViewAudit && (
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
            Configuration Audit History ({auditLogs.length})
          </h3>
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {auditLogs.length === 0 ? (
              <p className="text-xs text-slate-500">No configuration changes recorded yet.</p>
            ) : (
              auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-lg border border-slate-900/8 bg-slate-50 p-3 text-xs dark:border-white/8 dark:bg-[#141416]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {log.actorHandle}
                      </span>{' '}
                      <span className="font-mono text-[10.5px] text-slate-500">
                        [{log.entityType}]
                      </span>{' '}
                      <span className="text-slate-700 dark:text-[#D2CCC6]">
                        {log.changeSummary}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10.5px] text-slate-500">
                        {new Date(log.createdAtIso).toLocaleString()}
                      </span>
                      {(log.previousValue || log.newValue) ? (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedAuditId(expandedAuditId === log.id ? null : log.id)
                          }
                          className="text-[11px] font-semibold text-[#E25303] dark:text-[#F09A5A]"
                        >
                          {expandedAuditId === log.id ? 'Hide diff' : 'View diff'}
                        </button>
                      ) : null}
                    </div>
                  </div>
                  {expandedAuditId === log.id && (
                    <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
                      <pre className="max-h-40 overflow-auto rounded bg-white p-2 font-mono text-[10px] text-slate-700 dark:bg-[#19191D] dark:text-[#A5A09B]">
                        Prev: {JSON.stringify(log.previousValue, null, 2)}
                      </pre>
                      <pre className="max-h-40 overflow-auto rounded bg-white p-2 font-mono text-[10px] text-slate-700 dark:bg-[#19191D] dark:text-[#EAE5E0]">
                        New: {JSON.stringify(log.newValue, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
