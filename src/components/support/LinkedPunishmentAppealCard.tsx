import {Scale} from 'lucide-react';
import {
  formatPunishmentPlatformLabel,
  formatPunishmentTypeLabel,
  type PunishmentAppealSnapshot,
} from '../../../shared/punishmentAppeals';

interface LinkedPunishmentAppealCardProps {
  punishment: PunishmentAppealSnapshot;
  heading?: string;
  compact?: boolean;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case 'active':
      return 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300';
    case 'expired':
      return 'bg-slate-200/80 text-slate-700 dark:bg-[#2A2A31] dark:text-[#D2CCC6]';
    case 'revoked':
      return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300';
    case 'appealed':
      return 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300';
    default:
      return 'bg-slate-200/80 text-slate-700 dark:bg-[#2A2A31] dark:text-[#D2CCC6]';
  }
}

export function LinkedPunishmentAppealCard({
  punishment,
  heading = 'Linked Punishment Record',
  compact = false,
}: LinkedPunishmentAppealCardProps) {
  const reasonLine = [
    punishment.reasons.length > 0 ? punishment.reasons.join(', ') : '',
    punishment.reasonText || '',
  ]
    .filter(Boolean)
    .join(' — ');

  return (
    <div
      className={`rounded-2xl border border-[#E25303]/30 bg-[#FFF8F4] dark:border-[#C65A24]/35 dark:bg-[#1E1714] ${
        compact ? 'p-4' : 'p-5'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Scale className="h-4 w-4 shrink-0 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
          <h3 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
            {heading}
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-xs font-bold text-[#E25303] dark:text-[#F09A5A]">
            {punishment.punishmentCode}
          </span>
          <span
            className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${statusBadgeClass(
              punishment.status,
            )}`}
          >
            {punishment.status}
          </span>
        </div>
      </div>

      <dl
        className={`mt-3 grid gap-x-4 gap-y-2.5 text-xs ${
          compact ? 'grid-cols-1' : 'sm:grid-cols-2 lg:grid-cols-3'
        }`}
      >
        <div>
          <dt className="font-mono text-[10px] font-semibold tracking-wide text-slate-500 uppercase dark:text-[#A5A09B]">
            Platform
          </dt>
          <dd className="mt-0.5 font-semibold text-slate-900 dark:text-[#F5F3F1]">
            {formatPunishmentPlatformLabel(punishment.platform)}
          </dd>
        </div>

        <div>
          <dt className="font-mono text-[10px] font-semibold tracking-wide text-slate-500 uppercase dark:text-[#A5A09B]">
            Punishment Type
          </dt>
          <dd className="mt-0.5 font-semibold text-slate-900 dark:text-[#F5F3F1]">
            {punishment.punishmentTypeLabel || formatPunishmentTypeLabel(punishment.punishmentType)}
            {punishment.offenseNumber > 1 ? ` (Offense #${punishment.offenseNumber})` : ''}
          </dd>
        </div>

        <div>
          <dt className="font-mono text-[10px] font-semibold tracking-wide text-slate-500 uppercase dark:text-[#A5A09B]">
            Expiration
          </dt>
          <dd className="mt-0.5 font-medium text-slate-900 dark:text-[#F5F3F1]">
            {punishment.expiresAtIso ? formatDate(punishment.expiresAtIso) : 'Permanent'}
          </dd>
        </div>

        <div>
          <dt className="font-mono text-[10px] font-semibold tracking-wide text-slate-500 uppercase dark:text-[#A5A09B]">
            Issued Date
          </dt>
          <dd className="mt-0.5 text-slate-800 dark:text-[#D2CCC6]">
            {formatDate(punishment.issuedAtIso)}
          </dd>
        </div>

        {punishment.issuedByHandle && (
          <div>
            <dt className="font-mono text-[10px] font-semibold tracking-wide text-slate-500 uppercase dark:text-[#A5A09B]">
              Issued By
            </dt>
            <dd className="mt-0.5 font-medium text-slate-800 dark:text-[#D2CCC6]">
              {punishment.issuedByHandle.replace(/^@+/, '')}
            </dd>
          </div>
        )}

        {punishment.targetMinecraftUsername && (
          <div>
            <dt className="font-mono text-[10px] font-semibold tracking-wide text-slate-500 uppercase dark:text-[#A5A09B]">
              Minecraft Account
            </dt>
            <dd className="mt-0.5 font-mono text-slate-900 dark:text-[#F5F3F1]">
              {punishment.targetMinecraftUsername}
            </dd>
          </div>
        )}

        <div className={compact ? '' : 'sm:col-span-2 lg:col-span-3'}>
          <dt className="font-mono text-[10px] font-semibold tracking-wide text-slate-500 uppercase dark:text-[#A5A09B]">
            Reason
          </dt>
          <dd className="mt-0.5 break-words text-slate-800 dark:text-[#F5F3F1]">
            {reasonLine || 'No reason specified.'}
          </dd>
        </div>
      </dl>
    </div>
  );
}
