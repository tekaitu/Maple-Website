import {useCallback, useEffect, useState} from 'react';
import {CheckCircle2, Save, ShieldCheck, XCircle} from 'lucide-react';
import {mapleApiRequest} from '../../../context/PlatformContext';
import {MapleSelect} from '../../MapleSelect';
import {
  CsvListInput,
  ModToggle,
  hasModPerm,
  type AutoRoleLogItem,
  type ModerationActorSummary,
  type ModerationGuildConfig,
} from './types';

interface Props {
  config: ModerationGuildConfig;
  actor: ModerationActorSummary;
  onRefresh: () => Promise<void>;
  onFeedback: (fb: {ok: boolean; text: string} | null) => void;
}

interface ValidationResult {
  ok: boolean;
  error?: string;
  botHasManageRoles: boolean;
  botHighestPosition: number;
  roles: Array<{
    roleId: string;
    exists: boolean;
    name: string | null;
    position: number | null;
    botCanAssign: boolean;
    issue: string | null;
  }>;
}

export function ModerationProtectionsTab({config, actor, onRefresh, onFeedback}: Props) {
  const canManageModules = hasModPerm(actor, 'mod.manage_modules');
  const canManageAutoRole = hasModPerm(actor, 'mod.manage_autorole');

  const [autoRole, setAutoRole] = useState(config.autoRole);
  const [spam, setSpam] = useState(config.spam);
  const [links, setLinks] = useState(config.links);
  const [antiRaid, setAntiRaid] = useState(config.antiRaid);
  const [mentions, setMentions] = useState(config.mentions);
  const [acct, setAcct] = useState(config.accountProtection);
  const [logs, setLogs] = useState<AutoRoleLogItem[]>([]);
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [validating, setValidating] = useState(false);

  const loadLogs = useCallback(async () => {
    const res = await mapleApiRequest<{logs?: AutoRoleLogItem[]}>(
      '/api/v1/staff/moderation/autorole-logs',
    );
    if (res.ok && Array.isArray(res.data.logs)) setLogs(res.data.logs);
  }, []);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const saveAll = async (section?: 'autoRole' | 'protections') => {
    setSaving(true);
    onFeedback(null);
    try {
      const payload =
        section === 'autoRole'
          ? {autoRole, changeSummary: 'Updated Auto Role configuration'}
          : {spam, links, antiRaid, mentions, accountProtection: acct, changeSummary: 'Updated protection module thresholds'};
      const res = await mapleApiRequest('/api/v1/staff/moderation/config', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error || 'Failed to save configuration.'});
        return;
      }
      onFeedback({ok: true, text: 'Protection settings saved and synced.'});
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const validateRoles = async () => {
    setValidating(true);
    setValidation(null);
    try {
      const roleIds = [autoRole.defaultRoleId, ...autoRole.secondaryRoleIds].filter(Boolean);
      const res = await mapleApiRequest<{validation?: ValidationResult; error?: string}>(
        '/api/v1/staff/moderation/autorole/validate',
        {method: 'POST', body: JSON.stringify({roleIds})},
      );
      if (res.ok && res.data.validation) setValidation(res.data.validation);
      else onFeedback({ok: false, text: res.data.error || 'Role validation failed.'});
    } finally {
      setValidating(false);
    }
  };

  const inputCls =
    'mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-[#E25303] focus:outline-none dark:border-white/12 dark:bg-[#141416] dark:text-white';
  const labelCls = 'block text-[11px] font-semibold text-slate-700 dark:text-[#D2CCC6]';

  return (
    <div className="space-y-5">
      {/* Auto Role Card */}
      <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
              Automatic Role Assignment (Auto Role)
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
              Validates role existence, bot permissions, and role hierarchy against Discord API before assignment.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!canManageAutoRole || validating}
              onClick={validateRoles}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-white/15 dark:bg-[#141416] dark:text-white"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[#E25303]" />
              {validating ? 'Checking...' : 'Validate Roles'}
            </button>
            {canManageAutoRole && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveAll('autoRole')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#c84902] disabled:opacity-50 dark:bg-white dark:text-black"
              >
                <Save className="h-3.5 w-3.5" />
                Save Auto Role
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          <div>
            <label className={labelCls}>Default Join Role ID</label>
            <input
              type="text"
              value={autoRole.defaultRoleId}
              onChange={(e) => setAutoRole({...autoRole, defaultRoleId: e.target.value})}
              placeholder="Discord role snowflake"
              className={inputCls}
            />
          </div>
          <CsvListInput
            label="Secondary Role IDs"
            value={autoRole.secondaryRoleIds}
            onChange={(secondaryRoleIds) => setAutoRole({...autoRole, secondaryRoleIds})}
            placeholder="Comma-separated role IDs"
          />
          <div>
            <label className={labelCls}>Assignment Delay (seconds)</label>
            <input
              type="number"
              min={0}
              max={86400}
              value={autoRole.delaySeconds}
              onChange={(e) => setAutoRole({...autoRole, delaySeconds: Number(e.target.value) || 0})}
              className={inputCls}
            />
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="flex items-center justify-between rounded-lg border border-slate-900/8 bg-slate-50 px-3 py-2 text-xs dark:border-white/8 dark:bg-[#141416]">
            <span>Assign only after verification</span>
            <ModToggle
              label="Assign after verification"
              checked={autoRole.assignAfterVerification}
              disabled={!canManageAutoRole}
              onChange={(v) => setAutoRole({...autoRole, assignAfterVerification: v})}
            />
          </div>
          <div className="flex items-center justify-between rounded-lg border border-slate-900/8 bg-slate-50 px-3 py-2 text-xs dark:border-white/8 dark:bg-[#141416]">
            <span>Skip bot accounts</span>
            <ModToggle
              label="Skip bots"
              checked={autoRole.skipBots}
              disabled={!canManageAutoRole}
              onChange={(v) => setAutoRole({...autoRole, skipBots: v})}
            />
          </div>
          <div>
            <label className={labelCls}>Min Account Age (hours)</label>
            <input
              type="number"
              min={0}
              max={8760}
              value={autoRole.minAccountAgeHoursForAutoRole}
              onChange={(e) =>
                setAutoRole({...autoRole, minAccountAgeHoursForAutoRole: Number(e.target.value) || 0})
              }
              className={inputCls}
            />
          </div>
        </div>

        {validation && (
          <div className="mt-3 rounded-lg border border-slate-900/10 bg-slate-50 p-3 text-xs dark:border-white/10 dark:bg-[#141416]">
            {validation.error && (
              <p className="mb-1.5 font-semibold text-red-600 dark:text-red-400">
                Discord API check: {validation.error}
              </p>
            )}
            <p className="mb-1.5 text-[11px] text-slate-600 dark:text-[#A5A09B]">
              Bot MANAGE_ROLES: <strong>{validation.botHasManageRoles ? 'Yes' : 'No/Unknown'}</strong> · Highest Position: <strong>{validation.botHighestPosition}</strong>
            </p>
            {validation.roles.map((r) => (
              <div key={r.roleId} className="flex items-center gap-2 py-0.5 text-[11px]">
                {r.botCanAssign ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 text-red-500" />
                )}
                <span className="font-mono">{r.roleId}</span>
                {r.name && <span className="font-semibold">({r.name})</span>}
                {r.issue && <span className="text-red-600 dark:text-red-400">— {r.issue}</span>}
              </div>
            ))}
          </div>
        )}

        {/* Recent Auto-Role Assignment Logs */}
        <div className="mt-4">
          <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-[#8E8780]">
            Recent Auto-Role Assignments & Failures
          </h4>
          <div className="overflow-x-auto rounded-lg border border-slate-900/8 dark:border-white/8">
            <table className="w-full min-w-[540px] text-left text-[11px]">
              <thead className="bg-slate-50 text-slate-500 dark:bg-[#141416] dark:text-[#8E8780]">
                <tr>
                  <th className="px-3 py-1.5">Member</th>
                  <th className="px-3 py-1.5">Role ID</th>
                  <th className="px-3 py-1.5">Status</th>
                  <th className="px-3 py-1.5">Detail</th>
                  <th className="px-3 py-1.5">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/6 dark:divide-white/6">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                      No auto-role assignment events logged yet.
                    </td>
                  </tr>
                ) : (
                  logs.slice(0, 8).map((l) => (
                    <tr key={l.id}>
                      <td className="px-3 py-1.5 font-mono">{l.memberUsername || l.memberId}</td>
                      <td className="px-3 py-1.5 font-mono">{l.roleId}</td>
                      <td className="px-3 py-1.5 font-semibold uppercase">{l.status}</td>
                      <td className="px-3 py-1.5 text-slate-500">{l.errorMessage || 'OK'}</td>
                      <td className="px-3 py-1.5 font-mono text-slate-500">
                        {new Date(l.createdAtIso).toLocaleString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Save Protections Header */}
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-[#A5A09B]">
          Advanced Automated Protection Thresholds
        </h3>
        {canManageModules && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void saveAll('protections')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#c84902] disabled:opacity-50 dark:bg-white dark:text-black"
          >
            <Save className="h-3.5 w-3.5" />
            Save Protection Thresholds
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {/* Spam */}
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
          <h4 className="text-xs font-bold text-slate-900 dark:text-white">Spam Protection</h4>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Max Messages / Window</label>
              <input
                type="number"
                value={spam.maxMessagesPerWindow}
                onChange={(e) => setSpam({...spam, maxMessagesPerWindow: Number(e.target.value) || 2})}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Window (seconds)</label>
              <input
                type="number"
                value={spam.windowSeconds}
                onChange={(e) => setSpam({...spam, windowSeconds: Number(e.target.value) || 2})}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Max Identical Repeats</label>
              <input
                type="number"
                value={spam.maxRepeatedSameMessage}
                onChange={(e) => setSpam({...spam, maxRepeatedSameMessage: Number(e.target.value) || 2})}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Cross-Channel Duplicates</label>
              <input
                type="number"
                value={spam.maxDuplicateAcrossChannels}
                onChange={(e) =>
                  setSpam({...spam, maxDuplicateAcrossChannels: Number(e.target.value) || 2})
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Timeout Duration (mins)</label>
              <input
                type="number"
                value={spam.timeoutMinutes}
                onChange={(e) => setSpam({...spam, timeoutMinutes: Number(e.target.value) || 1})}
                className={inputCls}
              />
            </div>
          </div>
        </div>

        {/* Link Protection */}
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
          <h4 className="text-xs font-bold text-slate-900 dark:text-white">Link Protection</h4>
          <div className="mt-3 space-y-2 text-xs">
            {[
              ['Block unauthorized Discord invites', links.blockDiscordInvites, (v: boolean) => setLinks({...links, blockDiscordInvites: v})],
              ['Block suspicious / phishing links', links.blockSuspiciousLinks, (v: boolean) => setLinks({...links, blockSuspiciousLinks: v})],
              ['Block all external links (allowlist only)', links.blockAllExternalLinks, (v: boolean) => setLinks({...links, blockAllExternalLinks: v})],
            ].map(([label, checked, fn]) => (
              <div key={label as string} className="flex items-center justify-between">
                <span className="text-slate-700 dark:text-[#D2CCC6]">{label as string}</span>
                <ModToggle
                  label={label as string}
                  checked={checked as boolean}
                  disabled={!canManageModules}
                  onChange={fn as (v: boolean) => void}
                />
              </div>
            ))}
            <div className="pt-1">
              <CsvListInput
                label="Allowed Domains"
                value={links.allowedDomains}
                onChange={(allowedDomains) => setLinks({...links, allowedDomains})}
                placeholder="mapleclient.net, modrinth.com"
              />
            </div>
            <CsvListInput
              label="Trusted Role IDs (bypass link limits)"
              value={links.trustedRoleIds}
              onChange={(trustedRoleIds) => setLinks({...links, trustedRoleIds})}
            />
          </div>
        </div>

        {/* Anti-Raid */}
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
          <h4 className="text-xs font-bold text-slate-900 dark:text-white">Anti-Raid Protection</h4>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Join Spike Threshold</label>
              <input
                type="number"
                value={antiRaid.joinThreshold}
                onChange={(e) => setAntiRaid({...antiRaid, joinThreshold: Number(e.target.value) || 2})}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Window (seconds)</label>
              <input
                type="number"
                value={antiRaid.windowSeconds}
                onChange={(e) => setAntiRaid({...antiRaid, windowSeconds: Number(e.target.value) || 5})}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Protection Duration (mins)</label>
              <input
                type="number"
                value={antiRaid.protectionDurationMinutes}
                onChange={(e) =>
                  setAntiRaid({...antiRaid, protectionDurationMinutes: Number(e.target.value) || 1})
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Slowmode on Raid (secs)</label>
              <input
                type="number"
                value={antiRaid.enableSlowmodeSeconds}
                onChange={(e) =>
                  setAntiRaid({...antiRaid, enableSlowmodeSeconds: Number(e.target.value) || 0})
                }
                className={inputCls}
              />
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between text-xs">
            <span className="text-slate-700 dark:text-[#D2CCC6]">Auto-recover when window ends</span>
            <ModToggle
              label="Auto recover raid mode"
              checked={antiRaid.autoRecover}
              disabled={!canManageModules}
              onChange={(v) => setAntiRaid({...antiRaid, autoRecover: v})}
            />
          </div>
        </div>

        {/* Mention & Account Protection */}
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
            <h4 className="text-xs font-bold text-slate-900 dark:text-white">Mention Protection</h4>
            <div className="mt-3 grid grid-cols-3 gap-2.5">
              <div>
                <label className={labelCls}>Max Total</label>
                <input
                  type="number"
                  value={mentions.maxTotalMentions}
                  onChange={(e) =>
                    setMentions({...mentions, maxTotalMentions: Number(e.target.value) || 1})
                  }
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Max Same User</label>
                <input
                  type="number"
                  value={mentions.maxRepeatedMemberMentions}
                  onChange={(e) =>
                    setMentions({
                      ...mentions,
                      maxRepeatedMemberMentions: Number(e.target.value) || 1,
                    })
                  }
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Max Role Pings</label>
                <input
                  type="number"
                  value={mentions.maxRoleMentions}
                  onChange={(e) =>
                    setMentions({...mentions, maxRoleMentions: Number(e.target.value) || 0})
                  }
                  className={inputCls}
                />
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between text-xs">
              <span className="text-slate-700 dark:text-[#D2CCC6]">Block @everyone / @here</span>
              <ModToggle
                label="Block everyone/here"
                checked={mentions.blockEveryoneHere}
                disabled={!canManageModules}
                onChange={(v) => setMentions({...mentions, blockEveryoneHere: v})}
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
            <h4 className="text-xs font-bold text-slate-900 dark:text-white">
              Account & Join Protection
            </h4>
            <p className="text-[10.5px] text-slate-500">
              Uses safe soft actions (flag/quarantine/verify) rather than risky irreversible auto-bans.
            </p>
            <div className="mt-2.5 grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Min Account Age (hours)</label>
                <input
                  type="number"
                  value={acct.minAccountAgeHours}
                  onChange={(e) =>
                    setAcct({...acct, minAccountAgeHours: Number(e.target.value) || 1})
                  }
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Action</label>
                <MapleSelect
                  value={acct.action}
                  onChange={(v) =>
                    setAcct({
                      ...acct,
                      action: v as typeof acct.action,
                    })
                  }
                  options={[
                    {value: 'flag_staff_review', label: 'Flag for Staff Review'},
                    {value: 'apply_quarantine_role', label: 'Apply Quarantine Role'},
                    {value: 'require_verification', label: 'Require Verification'},
                  ]}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
