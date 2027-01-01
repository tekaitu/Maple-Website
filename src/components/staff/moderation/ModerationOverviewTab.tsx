import {useState} from 'react';
import {
  AlertTriangle,
  FlaskConical,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import {
  MODERATION_MODULES,
  type ModerationModuleKey,
} from '../../../../shared/moderation';
import {mapleApiRequest} from '../../../context/PlatformContext';
import {
  ModToggle,
  hasModPerm,
  type ModerationOverviewResponse,
} from './types';

interface Props {
  overview: ModerationOverviewResponse;
  onRefresh: () => Promise<void>;
  onOpenCases: (caseId?: string) => void;
  onOpenReports?: () => void;
  onFeedback: (fb: {ok: boolean; text: string} | null) => void;
}

const GROUP_LABELS: Record<'protection' | 'automation' | 'community' | 'logging', string> = {
  protection: 'Protection Modules',
  automation: 'Automation & Verification',
  community: 'Community & Workflows',
  logging: 'Logging & Notifications',
};

export function ModerationOverviewTab({
  overview,
  onRefresh,
  onOpenCases,
  onOpenReports,
  onFeedback,
}: Props) {
  const {config, actor, botStatus, queueCounts, analytics7d} = overview;
  const canManage = hasModPerm(actor, 'mod.manage_modules');
  const canRaid = hasModPerm(actor, 'mod.toggle_raid_mode');
  const canTest = hasModPerm(actor, 'mod.test_filters');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [simMessage, setSimMessage] = useState('Claim fr33 n1tr0 at http://bit.ly/maple-demo');

  const toggleModule = async (key: ModerationModuleKey, enabled: boolean) => {
    setBusyKey(key);
    onFeedback(null);
    try {
      const res = await mapleApiRequest(`/api/v1/staff/moderation/config`, {
        method: 'PUT',
        body: JSON.stringify({
          modules: {[key]: enabled},
          changeSummary: `${enabled ? 'Enabled' : 'Disabled'} module ${key}`,
        }),
      });
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error || 'Could not update module.'});
        return;
      }
      onFeedback({ok: true, text: `Module "${key.replace(/_/g, ' ')}" ${enabled ? 'enabled' : 'disabled'}.`});
      await onRefresh();
    } finally {
      setBusyKey(null);
    }
  };

  const toggleRaidMode = async () => {
    setBusyKey('raid');
    onFeedback(null);
    try {
      const next = !config.raidState.active;
      const res = await mapleApiRequest('/api/v1/staff/moderation/raid-mode', {
        method: 'POST',
        body: JSON.stringify({
          active: next,
          durationMinutes: config.antiRaid.protectionDurationMinutes,
          reason: next ? 'Manual activation from Maple Moderation panel.' : 'Cleared by staff.',
        }),
      });
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error || 'Could not toggle raid mode.'});
        return;
      }
      onFeedback({
        ok: true,
        text: next ? 'Raid protection mode activated.' : 'Raid protection mode deactivated.',
      });
      await onRefresh();
    } finally {
      setBusyKey(null);
    }
  };

  const registerCommands = async () => {
    setBusyKey('register');
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{result?: {commandsCount: number; scope: string}}>(
        '/api/v1/staff/moderation/bot/register-commands',
        {method: 'POST', body: JSON.stringify({scope: 'guild', includeCoreCommands: true})},
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error || 'Discord command sync failed.'});
        return;
      }
      onFeedback({
        ok: true,
        text: `Synced ${res.data.result?.commandsCount ?? 0} slash commands (${res.data.result?.scope ?? 'guild'}).`,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const runSimulation = async () => {
    setBusyKey('sim');
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{
        result?: {triggered: boolean; caseRecord?: {id: string; caseCode: string}; reason?: string};
      }>('/api/v1/staff/moderation/simulate-incident', {
        method: 'POST',
        body: JSON.stringify({
          content: simMessage,
          channelName: 'general',
          memberUsername: 'sandbox_member',
        }),
      });
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error || 'Simulation failed.'});
        return;
      }
      if (!res.data.result?.triggered) {
        onFeedback({
          ok: true,
          text: 'Simulation ran cleanly — message did not trigger any active rule.',
        });
        return;
      }
      onFeedback({
        ok: true,
        text: `Created simulated incident case ${res.data.result.caseRecord?.caseCode} (no live Discord action sent).`,
      });
      await onRefresh();
      onOpenCases(res.data.result.caseRecord?.id);
    } finally {
      setBusyKey(null);
    }
  };

  const groups: Array<'protection' | 'automation' | 'community' | 'logging'> = [
    'protection',
    'automation',
    'community',
    'logging',
  ];

  return (
    <div className="space-y-5">
      {/* Raid Mode Banner */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3.5 ${
          config.raidState.active
            ? 'border-red-500/40 bg-red-50 dark:bg-red-950/35'
            : 'border-slate-900/10 bg-white/95 dark:border-white/12 dark:bg-[#19191D]/90'
        }`}
      >
        <div className="flex items-center gap-3">
          {config.raidState.active ? (
            <ShieldAlert className="h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
          ) : (
            <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          )}
          <div>
            <p className="text-xs font-bold text-slate-900 dark:text-white">
              {config.raidState.active
                ? 'Raid Protection Mode ACTIVE'
                : 'Normal Server Protection Mode'}
            </p>
            <p className="text-[11px] text-slate-600 dark:text-[#A5A09B]">
              {config.raidState.active
                ? `${config.raidState.reason || 'Elevated join protection active.'}${
                    config.raidState.expiresAtIso
                      ? ` Auto-recovery: ${new Date(config.raidState.expiresAtIso).toLocaleString()}.`
                      : ''
                  }`
                : `Config v${config.version} · Guild ${config.guildId} · Updated by ${config.updatedByHandle || 'system'}`}
            </p>
          </div>
        </div>
        {canRaid && (
          <button
            type="button"
            disabled={busyKey === 'raid'}
            onClick={toggleRaidMode}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
              config.raidState.active
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : 'bg-red-600 text-white hover:bg-red-700'
            }`}
          >
            {config.raidState.active ? 'Deactivate Raid Mode' : 'Activate Raid Mode'}
          </button>
        )}
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          {label: '7d Incidents', value: analytics7d.totals.totalCases, onClick: undefined},
          {label: 'Open Cases', value: queueCounts.openCases, onClick: () => onOpenCases()},
          {label: 'Escalated', value: queueCounts.escalatedCases, onClick: () => onOpenCases()},
          {label: 'Open Reports', value: queueCounts.openReports, onClick: onOpenReports},
          {label: 'Pending Appeals', value: queueCounts.pendingAppeals, onClick: undefined},
          {label: 'Role Failures', value: queueCounts.autoRoleFailures, onClick: undefined},
        ].map((stat) =>
          stat.onClick ? (
            <button
              key={stat.label}
              type="button"
              onClick={stat.onClick}
              className="rounded-xl border border-slate-900/10 bg-white/95 p-3.5 text-left transition-colors hover:border-[#E25303]/45 dark:border-white/12 dark:bg-[#19191D]/90 dark:hover:border-[#F09A5A]/45"
            >
              <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#8E8780]">
                {stat.label}
              </p>
              <p className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                {stat.value}
              </p>
            </button>
          ) : (
            <div
              key={stat.label}
              className="rounded-xl border border-slate-900/10 bg-white/95 p-3.5 dark:border-white/12 dark:bg-[#19191D]/90"
            >
              <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#8E8780]">
                {stat.label}
              </p>
              <p className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                {stat.value}
              </p>
            </div>
          ),
        )}
      </div>

      {/* Bot Connection Readiness + Sandbox */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
              <Terminal className="h-3.5 w-3.5 text-[#E25303] dark:text-[#F09A5A]" />
              Discord Bot Sync Status
            </h3>
            <button
              type="button"
              disabled={!canManage || !botStatus.botTokenConfigured || busyKey === 'register'}
              onClick={registerCommands}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-white/15 dark:bg-[#141416] dark:text-white"
            >
              <RefreshCw className="h-3 w-3" />
              Sync Slash Commands
            </button>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-[11.5px]">
            {[
              ['Bot Token', botStatus.botTokenConfigured],
              ['Interactions Public Key', botStatus.publicKeyConfigured],
              ['Bot Sync Secret', botStatus.botSecretConfigured],
              ['Guild ID', botStatus.guildIdConfigured],
              ['Test Guild Override', Boolean(botStatus.testGuildIdConfigured)],
              ['Dry-Run Mode', Boolean(botStatus.moderationDryRun)],
            ].map(([label, ok]) => {
              const isDryRunRow = label === 'Dry-Run Mode';
              const isTestGuildRow = label === 'Test Guild Override';
              const badgeText = isDryRunRow
                ? ok
                  ? 'Active'
                  : 'Off'
                : isTestGuildRow
                  ? ok
                    ? 'Active'
                    : 'Not Set'
                  : ok
                    ? 'Set'
                    : 'Missing';
              const badgeTone = isDryRunRow
                ? ok
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-500 dark:text-[#8E8780]'
                : isTestGuildRow
                  ? ok
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-[#8E8780]'
                  : ok
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400';
              return (
                <div
                  key={label as string}
                  className="flex items-center justify-between rounded-lg border border-slate-900/8 bg-slate-50 px-2.5 py-1.5 dark:border-white/8 dark:bg-[#141416]"
                >
                  <span className="text-slate-600 dark:text-[#A5A09B]">{label}</span>
                  <span className={`font-semibold ${badgeTone}`}>{badgeText}</span>
                </div>
              );
            })}
          </div>
          {botStatus.moderationDryRun && (
            <p className="mt-2.5 flex items-start gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Dry-Run Mode is active: read-only role checks still run, while mutating Discord actions (delete, timeout, kick, ban, role assign, embeds) are skipped safely.
            </p>
          )}
          {!botStatus.botTokenConfigured && (
            <p className="mt-2.5 flex items-start gap-1.5 text-[11px] text-amber-700 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Configure server env vars (`DISCORD_BOT_TOKEN`, `DISCORD_PUBLIC_KEY`, `DISCORD_BOT_SECRET`, `DISCORD_GUILD_ID`) to enable live Discord API enforcement. Rules and simulated cases persist locally.
            </p>
          )}
        </div>

        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
          <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
            <FlaskConical className="h-3.5 w-3.5 text-[#E25303] dark:text-[#F09A5A]" />
            Incident Embed Simulator (Dry Run)
          </h3>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-[#A5A09B]">
            Run a sample message through active filters, link rules, and escalation policies to generate a preview case without touching Discord.
          </p>
          <div className="mt-3 flex gap-2">
            <input
              type="text"
              value={simMessage}
              onChange={(e) => setSimMessage(e.target.value)}
              className="flex-1 rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-[#E25303] focus:outline-none dark:border-white/12 dark:bg-[#141416] dark:text-white"
              placeholder="Sample message to simulate..."
            />
            <button
              type="button"
              disabled={!canTest || busyKey === 'sim'}
              onClick={runSimulation}
              className="shrink-0 rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#c84902] disabled:opacity-50 dark:bg-white dark:text-black"
            >
              Simulate
            </button>
          </div>
        </div>
      </div>

      {/* Module Toggle Matrix */}
      <div className="space-y-4">
        {groups.map((group) => {
          const items = MODERATION_MODULES.filter((m) => m.group === group);
          return (
            <div key={group}>
              <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#8E8780]">
                {GROUP_LABELS[group]}
              </h3>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {items.map((mod) => {
                  const enabled = Boolean(config.modules[mod.key]);
                  return (
                    <div
                      key={mod.key}
                      className="flex items-start justify-between gap-3 rounded-xl border border-slate-900/10 bg-white/95 p-3.5 dark:border-white/12 dark:bg-[#19191D]/90"
                    >
                      <div>
                        <p className="text-xs font-bold text-slate-900 dark:text-white">
                          {mod.label}
                        </p>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-[#A5A09B]">
                          {mod.description}
                        </p>
                      </div>
                      <ModToggle
                        label={`Toggle ${mod.label}`}
                        checked={enabled}
                        disabled={!canManage || busyKey === mod.key}
                        onChange={(next) => void toggleModule(mod.key, next)}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
