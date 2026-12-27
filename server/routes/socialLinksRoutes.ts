import type {Express, NextFunction, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {
  isValidSocialPlatformId,
  validateAndNormalizeSocialLink,
} from '../../shared/socialLinks.ts';
import {
  deleteUserSocialLink,
  listUserSocialLinks,
  upsertUserSocialLink,
} from '../services/socialLinksRepo.ts';
import {createRequireSessionMiddleware, type AuthedRequest} from './authRoutes.ts';

function paramStr(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export function registerSocialLinksRoutes(
  app: Express,
  deps: {
    config: ServerConfig;
    db: MapleDatabase;
    csrfMiddleware: (req: AuthedRequest, res: Response, next: NextFunction) => void;
  },
): void {
  const {db, csrfMiddleware} = deps;
  const requireSession = createRequireSessionMiddleware(db);

  app.get('/api/v1/account/socials', requireSession, async (req: AuthedRequest, res: Response) => {
    try {
      const account = req.mapleSession!.account;
      const links = await listUserSocialLinks(db, account.id);
      const linkedDiscord = account.linkedDiscord
        ? {
            id: account.linkedDiscord.discordUserId,
            username: account.linkedDiscord.username,
            displayName: account.linkedDiscord.globalName ?? account.linkedDiscord.username,
            avatarUrl: account.linkedDiscord.avatarUrl ?? null,
          }
        : null;
      res.status(200).json({links, linkedDiscord});
    } catch (err) {
      console.error('List user social links error:', err);
      res.status(500).json({error: 'Could not load linked social profiles.'});
    }
  });

  app.put(
    '/api/v1/account/socials/:platform',
    csrfMiddleware,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const platform = paramStr(req.params.platform).trim().toLowerCase();
        if (!isValidSocialPlatformId(platform)) {
          res.status(400).json({error: 'Unsupported social service.', code: 'INVALID_PLATFORM'});
          return;
        }
        const rawInput =
          typeof req.body?.value === 'string'
            ? req.body.value
            : typeof req.body?.handle === 'string'
              ? req.body.handle
              : typeof req.body?.profileUrl === 'string'
                ? req.body.profileUrl
                : '';

        const validation = validateAndNormalizeSocialLink(platform, rawInput);
        if (!validation.ok) {
          res.status(400).json({error: validation.error, code: 'VALIDATION_ERROR'});
          return;
        }

        const link = await upsertUserSocialLink(db, {
          userId: req.mapleSession!.account.id,
          platform: validation.platform,
          handle: validation.handle,
          profileUrl: validation.profileUrl,
        });
        res.status(200).json({ok: true, link});
      } catch (err) {
        console.error('Save user social link error:', err);
        res.status(500).json({error: 'Could not save social profile link.'});
      }
    },
  );

  app.delete(
    '/api/v1/account/socials/:platform',
    csrfMiddleware,
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      try {
        const platform = paramStr(req.params.platform).trim().toLowerCase();
        if (!isValidSocialPlatformId(platform)) {
          res.status(400).json({error: 'Unsupported social service.', code: 'INVALID_PLATFORM'});
          return;
        }
        const deleted = await deleteUserSocialLink(db, req.mapleSession!.account.id, platform);
        res.status(200).json({ok: true, deleted});
      } catch (err) {
        console.error('Delete user social link error:', err);
        res.status(500).json({error: 'Could not remove social profile link.'});
      }
    },
  );
}
