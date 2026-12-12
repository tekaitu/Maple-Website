import type {Express, NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {isStaffRole} from '../services/accountRepo.ts';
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
  },
): void {
  const {config, db, csrfMiddleware} = deps;
  const requireSession = createRequireSessionMiddleware(db);

  const requireStaff = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const account = req.mapleSession?.account;
    if (!account || !isStaffRole(account.role)) {
      res.status(403).json({error: 'Staff authorization is required.'});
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
        const player = await getRoleManagementPlayer(db, uuid);
        res.json({ok: true, presentation: result.presentation, player});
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
        const player = await getRoleManagementPlayer(db, uuid);
        res.status(201).json({ok: true, presentation: result.presentation, player});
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
        const player = await getRoleManagementPlayer(db, uuid);
        res.json({ok: true, presentation: result.presentation, player});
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
}
