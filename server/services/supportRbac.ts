import crypto from 'node:crypto';
import type {MapleDatabase} from '../db/client.ts';
import type {AccountView} from './accountRepo.ts';

export type SupportPermission =
  | 'tickets.view_all'
  | 'tickets.view_team'
  | 'tickets.reply_public'
  | 'tickets.internal_note'
  | 'tickets.assign'
  | 'tickets.escalate'
  | 'tickets.merge'
  | 'tickets.delete'
  | 'customers.view'
  | 'customers.notes'
  | 'kb.manage'
  | 'analytics.view'
  | 'reports.view'
  | 'admin.categories'
  | 'admin.fields'
  | 'admin.teams'
  | 'admin.roles'
  | 'admin.canned'
  | 'admin.automations'
  | 'admin.templates'
  | 'admin.settings'
  | 'admin.audit_logs'
  | 'csat.view';

export const ALL_SUPPORT_PERMISSIONS: SupportPermission[] = [
  'tickets.view_all',
  'tickets.view_team',
  'tickets.reply_public',
  'tickets.internal_note',
  'tickets.assign',
  'tickets.escalate',
  'tickets.merge',
  'tickets.delete',
  'customers.view',
  'customers.notes',
  'kb.manage',
  'analytics.view',
  'reports.view',
  'admin.categories',
  'admin.fields',
  'admin.teams',
  'admin.roles',
  'admin.canned',
  'admin.automations',
  'admin.templates',
  'admin.settings',
  'admin.audit_logs',
  'csat.view',
];

export interface SupportRoleSpec {
  slug: string;
  name: string;
  description: string;
  permissions: SupportPermission[];
  priorityOrder: number;
  isSystem: boolean;
}

export const DEFAULT_SUPPORT_ROLES: SupportRoleSpec[] = [
  {
    slug: 'support_agent',
    name: 'Support Agent',
    description: 'Handles customer tickets, replies, internal notes, and basic customer lookup.',
    permissions: [
      'tickets.view_all',
      'tickets.view_team',
      'tickets.reply_public',
      'tickets.internal_note',
      'tickets.assign',
      'customers.view',
      'customers.notes',
      'csat.view',
    ],
    priorityOrder: 10,
    isSystem: true,
  },
  {
    slug: 'senior_support',
    name: 'Senior Support',
    description: 'Handles escalations, ticket merging, KB articles, and canned macros.',
    permissions: [
      'tickets.view_all',
      'tickets.view_team',
      'tickets.reply_public',
      'tickets.internal_note',
      'tickets.assign',
      'tickets.escalate',
      'tickets.merge',
      'customers.view',
      'customers.notes',
      'kb.manage',
      'analytics.view',
      'admin.canned',
      'csat.view',
    ],
    priorityOrder: 20,
    isSystem: true,
  },
  {
    slug: 'team_leader',
    name: 'Team Leader',
    description: 'Supervises team queues, agents, analytics, reporting, and escalations.',
    permissions: [
      'tickets.view_all',
      'tickets.view_team',
      'tickets.reply_public',
      'tickets.internal_note',
      'tickets.assign',
      'tickets.escalate',
      'tickets.merge',
      'customers.view',
      'customers.notes',
      'kb.manage',
      'analytics.view',
      'reports.view',
      'admin.canned',
      'admin.teams',
      'csat.view',
    ],
    priorityOrder: 30,
    isSystem: true,
  },
  {
    slug: 'administrator',
    name: 'Administrator',
    description: 'Full operational and configuration access across Help Center, Workspace, and Rules.',
    permissions: ALL_SUPPORT_PERMISSIONS.filter((p) => p !== 'tickets.delete'),
    priorityOrder: 40,
    isSystem: true,
  },
  {
    slug: 'owner',
    name: 'Owner / Super Admin',
    description: 'Unrestricted access including role governance, destructive ticket actions, and audit logs.',
    permissions: [...ALL_SUPPORT_PERMISSIONS],
    priorityOrder: 50,
    isSystem: true,
  },
];

export interface ResolvedSupportStaffContext {
  userId: string;
  handle: string;
  isSupportStaff: boolean;
  isAdminPanelEligible: boolean;
  roleSlug: string | null;
  roleName: string | null;
  teamId: string | null;
  availability: 'online' | 'offline' | 'away';
  displayName: string | null;
  signatureText: string | null;
  avatarIconId: string | null;
  avatarIconUrl: string | null;
  permissions: Set<SupportPermission>;
}

export async function resolveSupportStaffContext(
  db: MapleDatabase,
  account: AccountView | null | undefined,
): Promise<ResolvedSupportStaffContext> {
  if (!account) {
    return {
      userId: '',
      handle: '',
      isSupportStaff: false,
      isAdminPanelEligible: false,
      roleSlug: null,
      roleName: null,
      teamId: null,
      availability: 'offline',
      displayName: null,
      signatureText: null,
      avatarIconId: null,
      avatarIconUrl: null,
      permissions: new Set(),
    };
  }

  const memberRow = await db
    .queryOne<{
      user_id: string;
      role_slug: string;
      team_id: string | null;
      availability: string;
      display_name?: string | null;
      signature_text: string | null;
      avatar_icon_id?: string | null;
      avatar_icon_url?: string | null;
      is_active: number | boolean;
    }>(
      `SELECT user_id, role_slug, team_id, availability, display_name, signature_text, avatar_icon_id, avatar_icon_url, is_active
       FROM support_staff_members
       WHERE user_id = $1`,
      [account.id],
    )
    .catch(async () =>
      db
        .queryOne<{
          user_id: string;
          role_slug: string;
          team_id: string | null;
          availability: string;
          display_name?: string | null;
          signature_text: string | null;
          avatar_icon_id?: string | null;
          avatar_icon_url?: string | null;
          is_active: number | boolean;
        }>(
          `SELECT user_id, role_slug, team_id, availability, signature_text, is_active
           FROM support_staff_members
           WHERE user_id = $1`,
          [account.id],
        )
        .catch(() => null),
    );

  let effectiveRoleSlug: string | null = null;
  const memberActive = memberRow
    ? memberRow.is_active === 1 || memberRow.is_active === true
    : false;

  if (memberRow && memberActive) {
    effectiveRoleSlug = memberRow.role_slug;
  } else if (account.role === 'admin') {
    effectiveRoleSlug = 'owner';
  } else if (account.role === 'staff') {
    effectiveRoleSlug = 'administrator';
  } else if (account.role === 'moderator') {
    effectiveRoleSlug = 'support_agent';
  }

  if (!effectiveRoleSlug) {
    return {
      userId: account.id,
      handle: account.handle,
      isSupportStaff: false,
      isAdminPanelEligible: false,
      roleSlug: null,
      roleName: null,
      teamId: null,
      availability: 'offline',
      displayName: null,
      signatureText: null,
      avatarIconId: null,
      avatarIconUrl: null,
      permissions: new Set(),
    };
  }

  const roleRow = await db
    .queryOne<{slug: string; name: string; permissions_json: string}>(
      `SELECT slug, name, permissions_json FROM support_roles WHERE slug = $1`,
      [effectiveRoleSlug],
    )
    .catch(() => null);

  let perms: SupportPermission[] = [];
  let roleName = effectiveRoleSlug;
  if (roleRow) {
    roleName = roleRow.name;
    try {
      const parsed = JSON.parse(roleRow.permissions_json);
      if (Array.isArray(parsed)) {
        perms = parsed.filter((p): p is SupportPermission =>
          ALL_SUPPORT_PERMISSIONS.includes(p as SupportPermission),
        );
      }
    } catch {
      perms = [];
    }
  } else {
    const fallback = DEFAULT_SUPPORT_ROLES.find((r) => r.slug === effectiveRoleSlug);
    if (fallback) {
      roleName = fallback.name;
      perms = [...fallback.permissions];
    }
  }

  // Maple platform admin always retains owner permissions so admins never get locked out
  if (account.role === 'admin') {
    perms = [...ALL_SUPPORT_PERMISSIONS];
  }

  const permSet = new Set<SupportPermission>(perms);
  const isAdminPanelEligible =
    effectiveRoleSlug === 'owner' ||
    effectiveRoleSlug === 'administrator' ||
    effectiveRoleSlug === 'team_leader' ||
    Array.from(permSet).some((p) => p.startsWith('admin.') || p === 'kb.manage');

  const availability =
    memberRow?.availability === 'away' || memberRow?.availability === 'offline'
      ? memberRow.availability
      : 'online';

  return {
    userId: account.id,
    handle: account.handle,
    isSupportStaff: true,
    isAdminPanelEligible,
    roleSlug: effectiveRoleSlug,
    roleName,
    teamId: memberRow?.team_id ?? null,
    availability,
    displayName: memberRow?.display_name ?? null,
    signatureText: memberRow?.signature_text ?? null,
    avatarIconId: memberRow?.avatar_icon_id ?? null,
    avatarIconUrl: memberRow?.avatar_icon_url ?? null,
    permissions: permSet,
  };
}

export function hasSupportPermission(
  ctx: ResolvedSupportStaffContext,
  permission: SupportPermission,
): boolean {
  if (!ctx.isSupportStaff) return false;
  return ctx.permissions.has(permission);
}

export async function recordSupportAuditLog(
  db: MapleDatabase,
  params: {
    actorUserId: string | null;
    actorHandle: string;
    action: string;
    targetType: string;
    targetId: string;
    details?: Record<string, unknown>;
    ipAddress?: string | null;
  },
): Promise<void> {
  try {
    await db.execute(
      `INSERT INTO support_audit_logs (
        id, actor_user_id, actor_handle, action, target_type, target_id, details_json, ip_address, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        `saud_${crypto.randomUUID().replace(/-/g, '')}`,
        params.actorUserId,
        params.actorHandle,
        params.action,
        params.targetType,
        params.targetId,
        JSON.stringify(params.details ?? {}),
        params.ipAddress ?? null,
        new Date().toISOString(),
      ],
    );
  } catch (err) {
    console.warn('[Maple Support] Failed to write support audit log:', err);
  }
}
