import type {Express, NextFunction, Request, Response} from 'express';
import {
  computeDiscordRoleStats,
  isValidDiscordSnowflake,
  validateDiscordMemberRoleAssignmentInput,
  validateDiscordRoleMappingInput,
} from '../../shared/discordRoles.ts';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {isStaffRole} from '../services/accountRepo.ts';
import {
  assignMapleRoleForDiscordMember,
  deleteImportedDiscordRole,
  importDiscordGuildRoles,
  listImportedDiscordRoles,
  lookupDiscordMemberById,
  removeMaplePanelRoleForDiscordMember,
  searchDiscordMembers,
  syncAllLinkedDiscordMembersToMaple,
  syncDiscordMemberRolesToMaple,
  syncMapleRoleChangeToDiscord,
  updateImportedDiscordRoleMapping,
} from '../services/discordRolesRepo.ts';
import {
  assignPrimaryRole,
  assignSecondaryRole,
  getRoleManagementPlayer,
  listIdentityRolesCatalog,
  listRoleAssignmentAuditLogs,
  revokeSecondaryRole,
  searchPlayersForRoleManagement,
} from '../services/rolesRepo.ts';
import {createRequireSessionMiddleware, type AuthedRequest} from './authRoutes.ts';

function paramStr(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export function registerRolesRoutes(
  app: Express,
  deps: {
    config: ServerConfig;
    db: MapleDatabase;
    csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void;
    discordFetch?: typeof fetch;
  },
): void {
  const {config, db, csrfMiddleware, discordFetch} = deps;
  const requireSession = createRequireSessionMiddleware(db);

  const requireStaff = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const account = req.mapleSession?.account;
    if (!account || !isStaffRole(account.role)) {
      res.status(403).json({error: 'Staff authorization is required.'});
      return;
    }
    next();
  };

  const requireAdmin = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const account = req.mapleSession?.account;
    if (!account || account.role !== 'admin') {
      res.status(403).json({error: 'Admin authorization is required to manage Discord role imports and mappings.'});
      return;
    }
    next();
  };

  const isRootEmail = (email: string | null | undefined): boolean => {
    if (!email) return false;
    const normalized = email.trim().toLowerCase();
    return config.staff.emails.map((e) => e.trim().toLowerCase()).includes(normalized);
  };

  app.get('/api/v1/roles/catalog', async (_req: Request, res: Response) => {
    try {
      const roles = await listIdentityRolesCatalog(db);
      res.json({roles});
    } catch (error) {
      console.error('[Maple Roles] Catalog error:', error);
      res.status(500).json({error: 'Unable to load identity role catalog.'});
    }
  });

  app.get(
    '/api/v1/staff/roles/search',
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const search = typeof req.query.q === 'string' ? req.query.q : typeof req.query.search === 'string' ? req.query.search : '';
        const roleId = typeof req.query.roleId === 'string' ? req.query.roleId : undefined;
        const limitRaw = Number(req.query.limit);
        const players = await searchPlayersForRoleManagement(db, {
          search,
          roleId,
          limit: Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 40,
        });
        res.json({players});
      } catch (error) {
        console.error('[Maple Roles] Player search error:', error);
        res.status(500).json({error: 'Unable to search players for role management.'});
      }
    },
  );

  app.get(
    '/api/v1/staff/roles/players/:uuid',
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const player = await getRoleManagementPlayer(db, paramStr(req.params.uuid));
        if (!player) {
          res.status(404).json({error: 'Player record not found.'});
          return;
        }
        res.json({player});
      } catch (error) {
        console.error('[Maple Roles] Player lookup error:', error);
        res.status(500).json({error: 'Unable to load player role profile.'});
      }
    },
  );

  app.put(
    '/api/v1/staff/roles/players/:uuid/primary',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const actor = req.mapleSession!.account;
        const body = (req.body ?? {}) as {roleId?: unknown; reason?: unknown};
        const uuid = paramStr(req.params.uuid);
        const previousPlayer = await getRoleManagementPlayer(db, uuid);
        const result = await assignPrimaryRole(
          db,
          {
            userId: actor.id,
            handle: actor.handle,
            panelRole: actor.role,
            isRootEmail: isRootEmail(actor.email),
          },
          {
            minecraftUuid: uuid,
            roleId: typeof body.roleId === 'string' ? body.roleId : '',
            reason: typeof body.reason === 'string' ? body.reason : null,
          },
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code});
          return;
        }
        const discordSync = await syncMapleRoleChangeToDiscord(db, config, {
          minecraftUuid: uuid,
          roleId: typeof body.roleId === 'string' ? body.roleId : '',
          previousRoleId: previousPlayer?.primaryRole.id ?? null,
          action: 'assign_primary',
          fetchImpl: discordFetch,
        });
        const player = await getRoleManagementPlayer(db, uuid);
        res.json({ok: true, presentation: result.presentation, player, discordSync});
      } catch (error) {
        console.error('[Maple Roles] Primary role assignment error:', error);
        res.status(500).json({error: 'Unable to update primary role.'});
      }
    },
  );

  app.post(
    '/api/v1/staff/roles/players/:uuid/secondary',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const actor = req.mapleSession!.account;
        const body = (req.body ?? {}) as {
          roleId?: unknown;
          reason?: unknown;
          expiresAtIso?: unknown;
        };
        const uuid = paramStr(req.params.uuid);
        const result = await assignSecondaryRole(
          db,
          {
            userId: actor.id,
            handle: actor.handle,
            panelRole: actor.role,
            isRootEmail: isRootEmail(actor.email),
          },
          {
            minecraftUuid: uuid,
            roleId: typeof body.roleId === 'string' ? body.roleId : '',
            reason: typeof body.reason === 'string' ? body.reason : null,
            expiresAtIso: typeof body.expiresAtIso === 'string' ? body.expiresAtIso : null,
          },
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code});
          return;
        }
        const discordSync = await syncMapleRoleChangeToDiscord(db, config, {
          minecraftUuid: uuid,
          roleId: typeof body.roleId === 'string' ? body.roleId : '',
          action: 'assign_secondary',
          fetchImpl: discordFetch,
        });
        const player = await getRoleManagementPlayer(db, uuid);
        res.status(201).json({ok: true, presentation: result.presentation, player, discordSync});
      } catch (error) {
        console.error('[Maple Roles] Secondary role assignment error:', error);
        res.status(500).json({error: 'Unable to assign secondary role.'});
      }
    },
  );

  app.delete(
    '/api/v1/staff/roles/players/:uuid/secondary/:roleId',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const actor = req.mapleSession!.account;
        const body = (req.body ?? {}) as {reason?: unknown};
        const uuid = paramStr(req.params.uuid);
        const roleId = paramStr(req.params.roleId);
        const reason =
          typeof body.reason === 'string'
            ? body.reason
            : typeof req.query.reason === 'string'
              ? req.query.reason
              : null;
        const result = await revokeSecondaryRole(
          db,
          {
            userId: actor.id,
            handle: actor.handle,
            panelRole: actor.role,
            isRootEmail: isRootEmail(actor.email),
          },
          {
            minecraftUuid: uuid,
            roleId,
            reason,
          },
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error, code: result.code});
          return;
        }
        const discordSync = await syncMapleRoleChangeToDiscord(db, config, {
          minecraftUuid: uuid,
          roleId,
          action: 'revoke_secondary',
          fetchImpl: discordFetch,
        });
        const player = await getRoleManagementPlayer(db, uuid);
        res.json({ok: true, presentation: result.presentation, player, discordSync});
      } catch (error) {
        console.error('[Maple Roles] Revoke secondary role error:', error);
        res.status(500).json({error: 'Unable to revoke secondary role.'});
      }
    },
  );

  app.get(
    '/api/v1/staff/roles/audit-logs',
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const limitRaw = Number(req.query.limit);
        const logs = await listRoleAssignmentAuditLogs(db, {
          minecraftUuid: typeof req.query.uuid === 'string' ? req.query.uuid : undefined,
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
          limit: Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 80,
        });
        res.json({logs});
      } catch (error) {
        console.error('[Maple Roles] Audit log lookup error:', error);
        res.status(500).json({error: 'Unable to load role assignment audit logs.'});
      }
    },
  );

  // List imported Discord roles hierarchy (staff read-only)
  app.get(
    '/api/v1/staff/roles/discord',
    requireSession,
    requireStaff,
    async (_req: AuthedRequest, res: Response) => {
      try {
        const guildId = config.discord.guildId ?? null;
        const roles = await listImportedDiscordRoles(db, guildId);
        const lastSyncedAt =
          roles.length > 0
            ? roles.reduce(
                (latest, r) => (r.lastSyncedAt > latest ? r.lastSyncedAt : latest),
                roles[0].lastSyncedAt,
              )
            : null;
        res.json({
          configured: Boolean(config.discord.botToken && config.discord.guildId),
          guildId,
          roles,
          stats: computeDiscordRoleStats(roles),
          lastSyncedAt,
        });
      } catch (error) {
        console.error('[Maple Roles] Discord role list error:', error);
        res.status(500).json({error: 'Unable to load imported Discord roles.'});
      }
    },
  );

  // Import/sync complete Discord guild role hierarchy (admin only; never auto-grants permissions)
  app.post(
    '/api/v1/staff/roles/discord/import',
    csrfMiddleware,
    requireSession,
    requireAdmin,
    async (_req: AuthedRequest, res: Response) => {
      try {
        const result = await importDiscordGuildRoles(db, config, {fetchImpl: discordFetch});
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({
          ok: true,
          guildId: result.guildId,
          importedCount: result.importedCount,
          updatedCount: result.updatedCount,
          missingCount: result.missingCount,
          iconsFound: result.iconsFound,
          unicodeEmojiCount: result.unicodeEmojiCount,
          memberCountSource: result.memberCountSource,
          notice: result.notice,
          lastSyncedAt: result.lastSyncedAt,
          roles: result.roles,
          stats: computeDiscordRoleStats(result.roles),
        });
      } catch (error) {
        console.error('[Maple Roles] Discord role import error:', error);
        res.status(500).json({error: 'Unable to import Discord roles.'});
      }
    },
  );

  // Manually map an imported Discord role to a Maple identity role / Staff Panel role (admin only)
  app.patch(
    '/api/v1/staff/roles/discord/:roleId',
    csrfMiddleware,
    requireSession,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const roleId = paramStr(req.params.roleId).trim();
        if (!isValidDiscordSnowflake(roleId)) {
          res.status(400).json({error: 'Invalid Discord role ID.'});
          return;
        }
        const catalog = await listIdentityRolesCatalog(db);
        const allowedIdentityIds = new Set(catalog.map((r) => r.id.toLowerCase()));
        const raw = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const parsed = validateDiscordRoleMappingInput(raw, allowedIdentityIds);
        if (!parsed.ok) {
          res.status(400).json({error: parsed.error});
          return;
        }
        const actor = req.mapleSession!.account;
        const updated = await updateImportedDiscordRoleMapping(db, roleId, parsed.value, {
          userId: actor.id,
          handle: actor.handle,
          panelRole: actor.role,
          isRootEmail: isRootEmail(actor.email),
        });
        if (!updated) {
          res.status(404).json({error: 'Imported Discord role not found.'});
          return;
        }
        res.json({ok: true, role: updated});
      } catch (error) {
        console.error('[Maple Roles] Discord role mapping update error:', error);
        res.status(500).json({error: 'Unable to update Discord role mapping.'});
      }
    },
  );

  // Remove a stale/imported Discord role record (admin only)
  app.delete(
    '/api/v1/staff/roles/discord/:roleId',
    csrfMiddleware,
    requireSession,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const roleId = paramStr(req.params.roleId).trim();
        if (!isValidDiscordSnowflake(roleId)) {
          res.status(400).json({error: 'Invalid Discord role ID.'});
          return;
        }
        const actor = req.mapleSession!.account;
        const deleted = await deleteImportedDiscordRole(db, roleId, {
          userId: actor.id,
          handle: actor.handle,
          panelRole: actor.role,
          isRootEmail: isRootEmail(actor.email),
        });
        if (!deleted) {
          res.status(404).json({error: 'Imported Discord role not found.'});
          return;
        }
        res.json({ok: true, discordRoleId: roleId});
      } catch (error) {
        console.error('[Maple Roles] Discord role delete error:', error);
        res.status(500).json({error: 'Unable to remove imported Discord role.'});
      }
    },
  );

  // Search Discord members by username or exact User ID, optionally filtered by Discord role (staff read-only)
  app.get(
    '/api/v1/staff/roles/discord/members/search',
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const q = typeof req.query.q === 'string' ? req.query.q : '';
        const roleId = typeof req.query.roleId === 'string' ? req.query.roleId : null;
        const limitRaw = Number(req.query.limit);
        const result = await searchDiscordMembers(db, config, {
          query: q,
          roleId,
          limit: Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 20,
          fetchImpl: discordFetch,
        });
        if (!result.ok) {
          if (result.retryAfterSeconds) {
            res.setHeader('Retry-After', String(result.retryAfterSeconds));
          }
          res.status(result.status).json({
            error: result.error,
            ...(result.retryAfterSeconds ? {retryAfterSeconds: result.retryAfterSeconds} : {}),
          });
          return;
        }
        res.json({
          ok: true,
          query: result.query,
          mode: result.mode,
          roleIdFilter: result.roleIdFilter,
          source: result.source,
          notice: result.notice,
          members: result.members,
        });
      } catch (error) {
        console.error('[Maple Roles] Discord member search error:', error);
        res.status(500).json({error: 'Unable to search Discord members right now.'});
      }
    },
  );

  // Inspect a single Discord member and their complete role hierarchy by Discord User ID (staff read-only)
  app.get(
    '/api/v1/staff/roles/discord/members/:discordUserId',
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const discordUserId = paramStr(req.params.discordUserId).trim();
        const result = await lookupDiscordMemberById(db, config, discordUserId, {
          fetchImpl: discordFetch,
        });
        if (!result.ok) {
          if (result.retryAfterSeconds) {
            res.setHeader('Retry-After', String(result.retryAfterSeconds));
          }
          res.status(result.status).json({
            error: result.error,
            ...(result.retryAfterSeconds ? {retryAfterSeconds: result.retryAfterSeconds} : {}),
          });
          return;
        }
        res.json({ok: true, member: result.member});
      } catch (error) {
        console.error('[Maple Roles] Discord member lookup error:', error);
        res.status(500).json({error: 'Unable to inspect Discord member right now.'});
      }
    },
  );

  // Explicitly assign a Maple website role (and optional verified identity role) for a linked Discord member (admin only)
  app.post(
    '/api/v1/staff/roles/discord/members/:discordUserId/assign-role',
    csrfMiddleware,
    requireSession,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const discordUserId = paramStr(req.params.discordUserId).trim();
        if (!isValidDiscordSnowflake(discordUserId)) {
          res.status(400).json({error: 'Invalid Discord User ID.'});
          return;
        }
        const catalog = await listIdentityRolesCatalog(db);
        const allowedIdentityIds = new Set(catalog.map((r) => r.id.toLowerCase()));
        const raw = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const parsed = validateDiscordMemberRoleAssignmentInput(raw, allowedIdentityIds);
        if (!parsed.ok) {
          res.status(400).json({error: parsed.error});
          return;
        }
        const actor = req.mapleSession!.account;
        const result = await assignMapleRoleForDiscordMember(
          db,
          config,
          {
            userId: actor.id,
            handle: actor.handle,
            panelRole: actor.role,
            isRootEmail: isRootEmail(actor.email),
          },
          {discordUserId, input: parsed.value},
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        let discordSync = null;
        if (parsed.value.primaryIdentityRoleId && result.linkedAccount.minecraftUuid) {
          discordSync = await syncMapleRoleChangeToDiscord(db, config, {
            minecraftUuid: result.linkedAccount.minecraftUuid,
            roleId: parsed.value.primaryIdentityRoleId,
            action: 'assign_primary',
            fetchImpl: discordFetch,
          });
        }
        res.json({
          ok: true,
          linkedAccount: result.linkedAccount,
          previousPanelRole: result.previousPanelRole,
          newPanelRole: result.newPanelRole,
          identityRoleUpdated: result.identityRoleUpdated,
          auditLogId: result.auditLogId,
          discordSync,
        });
      } catch (error) {
        console.error('[Maple Roles] Discord member role assignment error:', error);
        res.status(500).json({error: 'Unable to assign Maple role for this Discord member.'});
      }
    },
  );

  // Remove elevated Maple website panel role (reset to player) for a linked Discord member (admin only)
  app.delete(
    '/api/v1/staff/roles/discord/members/:discordUserId/panel-role',
    csrfMiddleware,
    requireSession,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const discordUserId = paramStr(req.params.discordUserId).trim();
        if (!isValidDiscordSnowflake(discordUserId)) {
          res.status(400).json({error: 'Invalid Discord User ID.'});
          return;
        }
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
          reason?: unknown;
        };
        const reason =
          typeof body.reason === 'string' && body.reason.trim()
            ? body.reason.trim().slice(0, 240)
            : typeof req.query.reason === 'string' && req.query.reason.trim()
              ? req.query.reason.trim().slice(0, 240)
              : null;
        const actor = req.mapleSession!.account;
        const result = await removeMaplePanelRoleForDiscordMember(
          db,
          config,
          {
            userId: actor.id,
            handle: actor.handle,
            panelRole: actor.role,
            isRootEmail: isRootEmail(actor.email),
          },
          {discordUserId, reason},
        );
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json({
          ok: true,
          linkedAccount: result.linkedAccount,
          previousPanelRole: result.previousPanelRole,
          newPanelRole: result.newPanelRole,
          auditLogId: result.auditLogId,
        });
      } catch (error) {
        console.error('[Maple Roles] Discord member panel role removal error:', error);
        res.status(500).json({error: 'Unable to remove Maple staff panel role.'});
      }
    },
  );

  // Sync a single linked Discord member's live roles from Discord -> Web
  app.post(
    '/api/v1/staff/roles/discord/members/:discordUserId/sync',
    csrfMiddleware,
    requireSession,
    requireStaff,
    async (req: AuthedRequest, res: Response) => {
      try {
        const actor = req.mapleSession!.account;
        const discordUserId = paramStr(req.params.discordUserId).trim();
        const result = await syncDiscordMemberRolesToMaple(db, config, discordUserId, {
          fetchImpl: discordFetch,
          actor: {
            userId: actor.id,
            handle: actor.handle,
            panelRole: actor.role,
            isRootEmail: isRootEmail(actor.email),
          },
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json(result);
      } catch (error) {
        console.error('[Maple Roles] Discord member sync error:', error);
        res.status(500).json({error: 'Unable to sync Discord member roles right now.'});
      }
    },
  );

  // Sync all linked Discord members' live roles from Discord -> Web (admin only)
  app.post(
    '/api/v1/staff/roles/discord/sync-linked',
    csrfMiddleware,
    requireSession,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const actor = req.mapleSession!.account;
        const result = await syncAllLinkedDiscordMembersToMaple(db, config, {
          limit: 30,
          fetchImpl: discordFetch,
          actor: {
            userId: actor.id,
            handle: actor.handle,
            panelRole: actor.role,
            isRootEmail: isRootEmail(actor.email),
          },
        });
        if (!result.ok) {
          res.status(result.status).json({error: result.error});
          return;
        }
        res.json(result);
      } catch (error) {
        console.error('[Maple Roles] Sync all linked Discord members error:', error);
        res.status(500).json({error: 'Unable to sync linked Discord members right now.'});
      }
    },
  );
}
