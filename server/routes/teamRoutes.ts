import type {Express, NextFunction, Request, Response} from 'express';
import {normalizeIsoCountryCode} from '../../shared/countries.ts';
import {
  normalizeTeamUuid,
  TEAM_DEPARTMENTS,
  TEAM_ROLES,
  validateTeamMemberInput,
} from '../../shared/teamRoster.ts';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {isStaffRole} from '../services/accountRepo.ts';
import {
  createTeamMember,
  deleteTeamMember,
  findLinkedTeamMemberRowForUser,
  getStaffCountryFlagPreference,
  getTeamMemberById,
  isTeamMemberOwnedByUser,
  listPublicTeamMembers,
  listTeamMembers,
  updateStaffCountryFlagPreference,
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

  // Public read-only team directory (never exposes private user/email fields or hidden flags)
  app.get('/api/v1/team', async (_req: Request, res: Response) => {
    try {
      const members = await listPublicTeamMembers(db);
      res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
      res.json({members, roles: TEAM_ROLES, departments: TEAM_DEPARTMENTS});
    } catch (error) {
      console.error('[Maple Team] Public list error:', error);
      res.status(500).json({error: 'Unable to load the team list.'});
    }
  });

  const handleGetOwnCountryFlag = async (req: AuthedRequest, res: Response) => {
    try {
      const actor = req.mapleSession!.account;
      const preference = await getStaffCountryFlagPreference(db, actor.id);
      if (!preference) {
        res.status(404).json({error: 'Account not found.'});
        return;
      }
      res.setHeader('Cache-Control', 'private, no-store');
      res.json(preference);
    } catch (error) {
      console.error('[Maple Account] Load country flag preference error:', error);
      res.status(500).json({error: 'Unable to load country flag preference.'});
    }
  };

  const handleUpdateOwnCountryFlag = async (req: AuthedRequest, res: Response) => {
    try {
      const actor = req.mapleSession!.account;
      const raw = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;

      // Reject attempts to target another account or another team roster record.
      if (typeof raw.userId === 'string' && raw.userId.trim() && raw.userId.trim() !== actor.id) {
        res.status(403).json({error: 'You can only modify your own country flag preference.'});
        return;
      }
      if (typeof raw.teamMemberId === 'string' && raw.teamMemberId.trim()) {
        const linked = await findLinkedTeamMemberRowForUser(db, actor.id);
        if (!linked || linked.id !== raw.teamMemberId.trim()) {
          res.status(403).json({error: 'You can only modify your own country flag preference.'});
          return;
        }
      }

      const parsedCountry = normalizeIsoCountryCode(raw.countryCode);
      if (!parsedCountry.ok) {
        res.status(400).json({error: parsedCountry.error});
        return;
      }
      if (typeof raw.showCountryFlag !== 'boolean') {
        res.status(400).json({error: 'Visibility setting must be a boolean.'});
        return;
      }

      const result = await updateStaffCountryFlagPreference(db, {
        userId: actor.id,
        actorHandle: actor.handle,
        countryCode: parsedCountry.code,
        showCountryFlag: raw.showCountryFlag,
      });
      res.json({
        ...result.preference,
        auditLogId: result.auditLogId,
      });
    } catch (error) {
      console.error('[Maple Account] Save country flag preference error:', error);
      res.status(500).json({error: 'Unable to save country flag preference.'});
    }
  };

  // Universal authenticated user country flag preference (visible to everyone in Dashboard Overview)
  app.get('/api/v1/account/country-flag', requireSession, handleGetOwnCountryFlag);
  app.put(
    '/api/v1/account/country-flag',
    csrfMiddleware,
    requireSession,
    handleUpdateOwnCountryFlag,
  );

  // Legacy staff-scoped aliases kept for compatibility
  app.get(
    '/api/v1/staff/profile/country-flag',
    requireSession,
    requireStaff,
    handleGetOwnCountryFlag,
  );
  app.put(
    '/api/v1/staff/profile/country-flag',
    csrfMiddleware,
    requireSession,
    requireStaff,
    handleUpdateOwnCountryFlag,
  );

  // Staff list endpoint
  app.get(
    '/api/v1/staff/team',
    requireSession,
    requireStaff,
    async (_req: AuthedRequest, res: Response) => {
      try {
        const members = await listTeamMembers(db);
        res.setHeader('Cache-Control', 'private, no-store');
        res.json({members, roles: TEAM_ROLES, departments: TEAM_DEPARTMENTS});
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
        const actor = req.mapleSession!.account;
        const isAdmin = actor.role === 'admin';
        const raw = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        if (
          !isAdmin &&
          typeof raw.userId === 'string' &&
          raw.userId.trim() &&
          raw.userId.trim() !== actor.id
        ) {
          res.status(403).json({error: 'Only Admins can link another user account.'});
          return;
        }

        const parsed = validateTeamMemberInput(raw);
        if (!parsed.ok) {
          res.status(400).json({error: parsed.error});
          return;
        }

        const value = {...parsed.value};
        // Non-admin staff cannot set another member's country flag or visibility on creation.
        if (!isAdmin && value.userId !== actor.id) {
          value.countryCode = null;
          value.showCountryFlag = false;
        }
        if (!value.minecraftUuid) {
          value.minecraftUuid = await tryResolveUuid(value.minecraftUsername);
        }
        const member = await createTeamMember(db, value, actor.id, {
          userId: actor.id,
          handle: actor.handle,
        });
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
        const actor = req.mapleSession!.account;
        const isAdmin = actor.role === 'admin';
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
        const ownsEntry = await isTeamMemberOwnedByUser(db, existing, actor.id);

        // Enforce that non-admin staff cannot alter another member's linked account.
        if (
          !isAdmin &&
          raw.userId !== undefined &&
          (raw.userId ?? null) !== (existing.userId ?? null)
        ) {
          res.status(403).json({error: 'Only Admins can change linked user accounts.'});
          return;
        }

        // Enforce that non-admin staff can only change their OWN country flag & visibility.
        if (!isAdmin && !ownsEntry) {
          if (raw.countryCode !== undefined) {
            const candidate = normalizeIsoCountryCode(raw.countryCode);
            if (!candidate.ok) {
              res.status(400).json({error: candidate.error});
              return;
            }
            if ((candidate.code ?? null) !== (existing.countryCode ?? null)) {
              res.status(403).json({
                error: 'You can only modify your own country flag preference.',
              });
              return;
            }
          }
          if (raw.showCountryFlag !== undefined) {
            const requestedShow =
              raw.showCountryFlag === true ||
              raw.showCountryFlag === 1 ||
              raw.showCountryFlag === '1' ||
              raw.showCountryFlag === 'true';
            if (requestedShow !== Boolean(existing.showCountryFlag)) {
              res.status(403).json({
                error: 'You can only modify your own country flag visibility setting.',
              });
              return;
            }
          }
        }

        const merged: Record<string, unknown> = {
          userId: raw.userId !== undefined ? raw.userId : existing.userId,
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
          showCountryFlag:
            raw.showCountryFlag !== undefined ? raw.showCountryFlag : existing.showCountryFlag,
          socialUrl: raw.socialUrl !== undefined ? raw.socialUrl : existing.socialUrl,
          sortOrder: raw.sortOrder !== undefined ? raw.sortOrder : existing.sortOrder,
          emoteKey: raw.emoteKey !== undefined ? raw.emoteKey : existing.emoteKey,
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
        const updated = await updateTeamMember(db, id, value, {
          userId: actor.id,
          handle: actor.handle,
        });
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
