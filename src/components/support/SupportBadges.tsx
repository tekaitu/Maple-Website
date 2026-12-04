import {mapleApiRequest} from '../../context/PlatformContext';
import type {
  SupportAttachmentDto,
  TicketPriority,
  TicketWorkflowStatus,
} from '../../types/support';

export function WorkflowStatusBadge({status}: {status: TicketWorkflowStatus}) {
  const styles: Record<TicketWorkflowStatus, string> = {
    new: 'border-[#C65A24]/35 bg-[#FFF0E6] text-[#B44100] dark:border-[#E47735]/40 dark:bg-[#C65A24]/18 dark:text-[#F09A5A]',
    open: 'border-emerald-600/30 bg-emerald-50 text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-950/50 dark:text-emerald-300',
    pending:
      'border-amber-600/30 bg-amber-50 text-amber-800 dark:border-amber-500/35 dark:bg-amber-950/50 dark:text-amber-300',
    on_hold:
      'border-slate-500/30 bg-slate-100 text-slate-700 dark:border-[#302A27] dark:bg-[#202024] dark:text-[#D2CCC6]',
    solved:
      'border-sky-600/30 bg-sky-50 text-sky-800 dark:border-sky-500/35 dark:bg-sky-950/50 dark:text-sky-300',
    closed:
      'border-slate-400/35 bg-slate-100 text-slate-600 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#A5A09B]',
  };
  const labels: Record<TicketWorkflowStatus, string> = {
    new: 'New',
    open: 'Open',
    pending: 'Pending',
    on_hold: 'On Hold',
    solved: 'Solved',
    closed: 'Closed',
  };
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold tracking-tight ${styles[status] ?? styles.open}`}
    >
      {labels[status] ?? status}
    </span>
  );
}

export function PriorityBadge({priority}: {priority: TicketPriority}) {
  const styles: Record<TicketPriority, string> = {
    low: 'border-slate-300/60 bg-slate-50 text-slate-600 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#A5A09B]',
    normal:
      'border-slate-300/80 bg-white text-slate-700 dark:border-[#302A27] dark:bg-[#202024] dark:text-[#D2CCC6]',
    high: 'border-amber-500/35 bg-amber-50 text-amber-800 dark:border-[#E47735]/40 dark:bg-[#C65A24]/15 dark:text-[#F09A5A]',
    urgent:
      'border-red-600/40 bg-red-50 text-red-800 dark:border-red-500/40 dark:bg-red-950/50 dark:text-red-300',
  };
  const labels: Record<TicketPriority, string> = {
    low: 'Low',
    normal: 'Normal',
    high: 'High',
    urgent: 'Urgent',
  };
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold uppercase ${styles[priority] ?? styles.normal}`}
    >
      {labels[priority] ?? priority}
    </span>
  );
}

export const MAPLE_SUPPORT_LOGO_URL = '/assets/aistudio/image_2026-11-23_185242642-removebg-preview_0f413fb0.webp';

export function AgentIconAvatar({
  iconUrl,
  name,
  size = 'sm',
}: {
  iconUrl?: string | null;
  name: string;
  size?: 'sm' | 'md';
}) {
  const cleanName = name.replace(/^@+/, '').trim() || 'M';
  const initial = cleanName.charAt(0).toUpperCase();
  const dimClass = size === 'md' ? 'h-9 w-9 text-xs' : 'h-6 w-6 text-[10px]';
  const isBrandLogoMark = iconUrl === MAPLE_SUPPORT_LOGO_URL;
  if (iconUrl) {
    return (
      <img
        src={iconUrl}
        alt={cleanName}
        className={`${dimClass} shrink-0 rounded-lg border border-slate-900/10 ${
          isBrandLogoMark ? 'bg-[#1D0902] object-contain p-1' : 'object-cover'
        } dark:border-[#302A27]`}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`${dimClass} inline-flex shrink-0 items-center justify-center rounded-lg bg-[#C65A24] font-bold text-white`}
    >
      {initial}
    </span>
  );
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatShortDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function uploadSupportAttachment(
  file: File,
  articleId?: string,
): Promise<{ok: true; attachment: SupportAttachmentDto} | {ok: false; error: string}> {
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read selected file.'));
    reader.readAsDataURL(file);
  }).catch(() => null);

  if (!base64) {
    return {ok: false, error: `Unable to read ${file.name}.`};
  }

  const res = await mapleApiRequest<{attachment?: SupportAttachmentDto}>(
    '/api/v1/support/attachments',
    {
      method: 'POST',
      body: JSON.stringify({
        originalName: file.name,
        mimeType: file.type || 'application/octet-stream',
        contentBase64: base64,
        articleId,
      }),
    },
  );
  if (!res.ok || !res.data.attachment) {
    return {ok: false, error: res.data.error ?? `Upload failed for ${file.name}.`};
  }
  return {ok: true, attachment: res.data.attachment};
}
