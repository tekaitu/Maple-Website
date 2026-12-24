import type {Express, NextFunction, Request, Response} from 'express';
import {
  normalizeTeamUuid,
  TEAM_ROLES,
  validateTeamMemberInput,
} from '../../shared/teamRoster.ts';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {isStaffRole} from '../services/accountRepo.ts';
import {
  createTeamMember,
  deleteTeamMember,
  getTeamMemberById,
  listTeamMembers,
  updateTeamMember,
} from '../services/teamRepo.ts';
import {createRequireSessionMiddleware, type AuthedRequest} from './authRoutes.ts';

function paramStr(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export function registerTeamRoutes(
  app: Express,
  deps: {
    config: ServerConfig;
    db: MapleDatabase;
    csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void;
    minecraftFetch?: typeof fetch;
  },
): void {
  const {db, csrfMiddleware, minecraftFetch} = deps;
  const requireSession = createRequireSessionMiddleware(db);

  const requireStaff = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const account = req.mapleSession?.account;
    if (!account || !isStaffRole(account.role)) {
      res.status(403).json({error: 'Staff authorization is required.'});
      return;
    }
    next();
  };

  const requireTeamEditor = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const account = req.mapleSession?.account;
    if (!account || (account.role !== 'admin' && account.role !== 'staff')) {
      res.status(403).json({error: 'Admin or Staff authorization is required to edit the team list.'});
      return;
    }
    next();
  };

  const tryResolveUuid = async (username: string): Promise<string | null> => {
    try {
      const fetchFn = minecraftFetch ?? fetch;
      const res = await fetchFn(
        `https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(username.trim())}`,
        {signal: AbortSignal.timeout(5000)},
      );
      if (!res.ok || res.status === 204) return null;
      const profile = (await res.json()) as {id?: unknown};
      return normalizeTeamUuid(profile?.id);
    } catch {
      return null;
    }
  };

  // Public read-only team directory (never exposes private user/email fields)
  app.get('/api/v1/team', async (_req: Request, res: Response) => {
    try {
      const members = await listTeamMembers(db);
      res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
      res.json({members, roles: TEAM_ROLES});
    } catch (error) {
      console.error('[Maple Team] Public list error:', error);
      res.status(500).json({error: 'Unable to load the team list.'});
    }
  });

  // Staff list endpoint
  app.get(
    '/api/v1/staff/team',
    requireSession,
    requireStaff,
    async (_req: AuthedRequest, res: Response) => {
      try {
        const members = await listTeamMembers(db);
        res.json({members, roles: TEAM_ROLES});
      } catch (error) {
        console.error('[Maple Team] Staff list error:', error);
        res.status(500).json({error: 'Unable to load team members.'});
      }
    },
  );

  // Add a team member
  app.post(
    '/api/v1/staff/team',
    csrfMiddleware,
    requireSession,
    requireTeamEditor,
    async (req: AuthedRequest, res: Response) => {
      try {
        const raw = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const parsed = validateTeamMemberInput(raw);
        if (!parsed.ok) {
          res.status(400).json({error: parsed.error});
          return;
        }
        const value = {...parsed.value};
        if (!value.minecraftUuid) {
          value.minecraftUuid = await tryResolveUuid(value.minecraftUsername);
        }
        const actor = req.mapleSession!.account;
        const member = await createTeamMember(db, value, actor.id);
        res.status(201).json({member});
      } catch (error) {
        console.error('[Maple Team] Create member error:', error);
        res.status(500).json({error: 'Unable to add team member.'});
      }
    },
  );

  // Update a team member
  app.patch(
    '/api/v1/staff/team/:id',
    csrfMiddleware,
    requireSession,
    requireTeamEditor,
    async (req: AuthedRequest, res: Response) => {
      try {
        const id = paramStr(req.params.id).trim();
        if (!id || id.length > 100) {
          res.status(400).json({error: 'Invalid team member ID.'});
          return;
        }
        const existing = await getTeamMemberById(db, id);
        if (!existing) {
          res.status(404).json({error: 'Team member not found.'});
          return;
        }
        const raw = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const merged: Record<string, unknown> = {
          displayName: raw.displayName !== undefined ? raw.displayName : existing.displayName,
          minecraftUsername:
            raw.minecraftUsername !== undefined
              ? raw.minecraftUsername
              : existing.minecraftUsername,
          minecraftUuid:
            raw.minecraftUuid !== undefined ? raw.minecraftUuid : existing.minecraftUuid,
          roleKey: raw.roleKey !== undefined ? raw.roleKey : existing.roleKey,
          title: raw.title !== undefined ? raw.title : existing.title,
          countryCode: raw.countryCode !== undefined ? raw.countryCode : existing.countryCode,
          socialUrl: raw.socialUrl !== undefined ? raw.socialUrl : existing.socialUrl,
          sortOrder: raw.sortOrder !== undefined ? raw.sortOrder : existing.sortOrder,
        };
        const parsed = validateTeamMemberInput(merged);
        if (!parsed.ok) {
          res.status(400).json({error: parsed.error});
          return;
        }
        const value = {...parsed.value};
        const usernameChanged =
          value.minecraftUsername.toLowerCase() !== existing.minecraftUsername.toLowerCase();
        if (usernameChanged && raw.minecraftUuid === undefined) {
          value.minecraftUuid = await tryResolveUuid(value.minecraftUsername);
        } else if (!value.minecraftUuid) {
          value.minecraftUuid = await tryResolveUuid(value.minecraftUsername);
        }
        const updated = await updateTeamMember(db, id, value);
        if (!updated) {
          res.status(404).json({error: 'Team member not found.'});
          return;
        }
        res.json({member: updated});
      } catch (error) {
        console.error('[Maple Team] Update member error:', error);
        res.status(500).json({error: 'Unable to update team member.'});
      }
    },
  );

  // Remove a team member
  app.delete(
    '/api/v1/staff/team/:id',
    csrfMiddleware,
    requireSession,
    requireTeamEditor,
    async (req: AuthedRequest, res: Response) => {
      try {
        const id = paramStr(req.params.id).trim();
        if (!id || id.length > 100) {
          res.status(400).json({error: 'Invalid team member ID.'});
          return;
        }
        const removed = await deleteTeamMember(db, id);
        if (!removed) {
          res.status(404).json({error: 'Team member not found.'});
          return;
        }
        res.json({ok: true, id});
      } catch (error) {
        console.error('[Maple Team] Delete member error:', error);
        res.status(500).json({error: 'Unable to remove team member.'});
      }
    },
  );
}
