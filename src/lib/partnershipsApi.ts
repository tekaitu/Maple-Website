import {mapleApiRequest} from '../context/PlatformContext';

export interface PartnershipApiResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
  code?: string;
  fieldErrors?: Record<string, string>;
}

export async function partnershipAdminRequest<T>(
  path: string,
  options: {method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown} = {},
): Promise<PartnershipApiResult<T>> {
  const res = await mapleApiRequest<T>(`/api/v1/partnerships/admin${path}`, {
    method: options.method ?? 'GET',
    headers: options.body !== undefined ? {'Content-Type': 'application/json'} : undefined,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  return {
    ok: res.ok,
    status: res.status,
    data: res.data,
    error: !res.ok && typeof res.data?.error === 'string' ? res.data.error : undefined,
  };
}

export async function partnershipTokenRequest<T>(
  path: string,
  token: string,
  options: {method?: 'GET' | 'POST'; body?: unknown} = {},
): Promise<PartnershipApiResult<T>> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Requested-With': 'maple-web',
  };
  if (token) {
    headers['X-Partnership-Token'] = token;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  try {
    const response = await fetch(`/api/v1/partnerships${path}`, {
      method: options.method ?? 'GET',
      credentials: 'include',
      referrerPolicy: 'no-referrer',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const text = await response.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: typeof parsed.error === 'string' ? parsed.error : `Request failed (${response.status}).`,
        code: typeof parsed.code === 'string' ? parsed.code : undefined,
        fieldErrors:
          parsed.fieldErrors && typeof parsed.fieldErrors === 'object'
            ? (parsed.fieldErrors as Record<string, string>)
            : undefined,
      };
    }
    return {
      ok: true,
      status: response.status,
      data: parsed as unknown as T,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : 'Network error.',
    };
  }
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Unable to read file.'));
    reader.readAsDataURL(file);
  });
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'});
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function statusColorClass(status: string): string {
  switch (status) {
    case 'active':
    case 'completed':
    case 'accepted':
    case 'maple_approved':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'pending_approval':
    case 'pending_signatures':
    case 'negotiating':
    case 'changes_requested':
    case 'in_progress':
    case 'under_review':
    case 'submitted':
      return 'text-amber-700 dark:text-amber-400';
    case 'rejected':
    case 'revoked':
    case 'expired':
    case 'blocked':
    case 'suspended':
      return 'text-red-700 dark:text-red-400';
    default:
      return 'text-slate-600 dark:text-[#A5A09B]';
  }
}
