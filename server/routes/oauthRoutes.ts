import type {Express, NextFunction, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {
  consumeOAuthStateRecord,
  createOAuthStateRecord,
  createSession,
  linkOrSignInWithDiscord,
  linkOrSignInWithMicrosoftAndMinecraft,
  resolveSession,
  revokeMinecraftVerification,
  SESSION_TTL_SECONDS,
  signInWithMicrosoftIdentityOnly,
  updateDiscordGuildJoinOutcome,
} from '../services/accountRepo.ts';
import {
  buildDiscordAuthorizeUrl,
  checkDiscordGuildMember,
  exchangeDiscordCodeForIdentity,
  joinMapleDiscordGuild,
  syncMapleDiscordRoles,
} from '../services/discordOAuth.ts';
import type {DiscordGuildJoinOutcome, DiscordUserProfile} from '../services/discordOAuth.ts';
import {
  authenticateMicrosoftAndCheckMinecraft,
  buildMicrosoftAuthorizeUrl,
} from '../services/minecraftOAuth.ts';
import type {
  MicrosoftAuthOutcome,
  VerifiedMinecraftIdentity,
} from '../services/minecraftOAuth.ts';
import {
  clearAuthCookie,
  OAUTH_BIND_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  setAuthCookie,
} from '../utils/cookies.ts';
import {generatePkcePair} from '../utils/crypto.ts';

export interface OAuthProviderOverrides {
  exchangeDiscord?: (
    config: ServerConfig,
    params: {code: string; codeVerifier: string; redirectUri: string},
  ) => Promise<DiscordUserProfile>;
  joinDiscordGuild?: (
    config: ServerConfig,
    params: {discordUserId: string; accessToken?: string; grantedScopes?: string[]},
  ) => Promise<DiscordGuildJoinOutcome>;
  exchangeMicrosoft?: (
    config: ServerConfig,
    params: {code: string; codeVerifier: string; redirectUri: string},
  ) => Promise<VerifiedMinecraftIdentity>;
  authenticateMicrosoft?: (
    config: ServerConfig,
    params: {code: string; codeVerifier: string; redirectUri: string},
  ) => Promise<MicrosoftAuthOutcome>;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderPopupResultHtml(payload: {
  ok: boolean;
  provider: 'discord' | 'microsoft';
  mode?: 'login' | 'link';
  notice?: string | null;
  error?: string;
}): string {
  const safeJson = JSON.stringify({
    type: 'MAPLE_OAUTH_RESULT',
    ok: payload.ok,
    provider: payload.provider,
    mode: payload.mode ?? 'login',
    notice: payload.notice ?? null,
    error: payload.error ?? null,
  }).replace(/</g, '\\u003c');

  const headline = payload.ok
    ? `${payload.provider === 'discord' ? 'Discord' : 'Microsoft'} authorization complete`
    : 'Authorization could not be completed';
  const detail = payload.ok
    ? payload.notice || 'You can close this window and return to Maple Client.'
    : payload.error || 'Please return to Maple Client and try again.';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>Maple Client OAuth</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; background: #220b02; color: #fff7f2; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; }
      .card { max-width: 420px; width: 100%; border-radius: 16px; border: 1px solid rgba(255,255,255,0.14); background: #2e1001; padding: 24px; box-shadow: 0 20px 50px rgba(0,0,0,0.45); text-align: center; }
      h1 { font-size: 18px; margin: 0 0 8px; }
      p { font-size: 13px; line-height: 1.5; color: #f4d9ca; margin: 0 0 18px; }
      a { display: inline-block; padding: 9px 16px; border-radius: 10px; background: #e25303; color: #fff; text-decoration: none; font-size: 13px; font-weight: 600; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>${escapeHtml(headline)}</h1>
      <p>${escapeHtml(detail)}</p>
      <a href="/account">Return to Maple Account</a>
    </div>
    <script>
      (function () {
        var payload = ${safeJson};
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(payload, '*');
            window.close();
          }
        } catch (e) {}
      })();
    </script>
  </body>
</html>`;
}

function resolveCallbackUrl(req: Request, config: ServerConfig, configuredUri: string, pathSuffix: string): string {
  const envExplicit =
    pathSuffix.includes('discord')
      ? process.env.DISCORD_REDIRECT_URI?.trim()
      : process.env.MICROSOFT_REDIRECT_URI?.trim();
  if (envExplicit) return envExplicit;

  const host = req.headers.host;
  if (!host) return configuredUri;

  const proto =
    req.secure ||
    (typeof req.headers['x-forwarded-proto'] === 'string' &&
      req.headers['x-forwarded-proto'].split(',')[0].trim() === 'https')
      ? 'https'
      : 'http';
  const hostname = host.split(':')[0].toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname.endsWith('.run.app') ||
    hostname.endsWith('.vercel.app') ||
    hostname === 'mapleclient.net' ||
    hostname === 'www.mapleclient.net'
  ) {
    return `${proto}://${host}${pathSuffix}`;
  }
  return configuredUri || `${config.appUrl}${pathSuffix}`;
}

export function registerOAuthRoutes(
  app: Express,
  deps: {
    config: ServerConfig;
    db: MapleDatabase;
    csrfMiddleware: (req: Request, res: Response, next: NextFunction) => void;
    overrides?: OAuthProviderOverrides;
    discordFetch?: typeof fetch;
  },
): void {
  const {config, db, csrfMiddleware, discordFetch} = deps;
  const exchangeDiscord = deps.overrides?.exchangeDiscord ?? exchangeDiscordCodeForIdentity;
  const joinGuild = deps.overrides?.joinDiscordGuild ?? joinMapleDiscordGuild;

  const resolveMicrosoftOutcome = async (
    cfg: ServerConfig,
    params: {code: string; codeVerifier: string; redirectUri: string},
  ): Promise<MicrosoftAuthOutcome> => {
    if (deps.overrides?.authenticateMicrosoft) {
      return deps.overrides.authenticateMicrosoft(cfg, params);
    }
    if (deps.overrides?.exchangeMicrosoft) {
      const verified = await deps.overrides.exchangeMicrosoft(cfg, params);
      return {
        microsoftSubject: verified.microsoftSubject,
        microsoftLabel: verified.username,
        minecraft: {
          ok: true,
          profile: {
            minecraftUuid: verified.minecraftUuid,
            username: verified.username,
            skinUrl: verified.skinUrl,
            skinVariant: verified.skinVariant,
          },
        },
      };
    }
    return authenticateMicrosoftAndCheckMinecraft(cfg, params);
  };

  app.post('/api/v1/oauth/discord/start', csrfMiddleware, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {mode?: unknown};
      if (body.mode !== 'link') {
        res.status(403).json({
          error:
            'Direct Discord sign-in is disabled. Sign in to your Maple Account first, then link your Discord account.',
        });
        return;
      }

      const mode = 'link' as const;

      const session = await resolveSession(
        db,
        req.cookies?.[SESSION_COOKIE_NAME] as string | undefined,
      );
      if (!session) {
        res.status(401).json({error: 'Sign in to your Maple Account before connecting Discord.'});
        return;
      }

      if (!config.discord.configured) {
        res.status(503).json({
          configured: false,
          provider: 'discord',
          error:
            'Discord OAuth is not configured on this server yet. Set DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET.',
          requiredEnv: ['DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET', 'DISCORD_REDIRECT_URI'],
          redirectUri: resolveCallbackUrl(
            req,
            config,
            config.discord.redirectUri,
            '/api/auth/discord/callback',
          ),
        });
        return;
      }

      const redirectUri = resolveCallbackUrl(
        req,
        config,
        config.discord.redirectUri,
        '/api/auth/discord/callback',
      );
      const {codeVerifier, codeChallenge} = generatePkcePair();
      const {state, bindingCookie} = await createOAuthStateRecord(db, config.sessionSecret, {
        provider: 'discord',
        mode,
        userId: mode === 'link' ? session!.userId : null,
        redirectUri,
        codeVerifier,
      });

      setAuthCookie(req, res, config, OAUTH_BIND_COOKIE_NAME, bindingCookie, 600);
      const authorizationUrl = buildDiscordAuthorizeUrl(config, {
        state,
        codeChallenge,
        redirectUri,
      });

      res.json({configured: true, authorizationUrl});
    } catch (error) {
      console.error('Discord OAuth start failed:', error);
      res.status(500).json({error: 'Unable to initialize Discord OAuth.'});
    }
  });

  app.get(
    ['/api/auth/discord/callback', '/api/auth/discord/callback/'],
    async (req: Request, res: Response) => {
      try {
        const oauthError = typeof req.query.error === 'string' ? req.query.error : null;
        if (oauthError) {
          const desc =
            typeof req.query.error_description === 'string'
              ? req.query.error_description
              : 'Discord authorization was cancelled or denied.';
          res
            .status(400)
            .type('html')
            .send(renderPopupResultHtml({ok: false, provider: 'discord', error: desc}));
          return;
        }

        const code = typeof req.query.code === 'string' ? req.query.code : '';
        const state = typeof req.query.state === 'string' ? req.query.state : '';
        if (!code || !state) {
          res
            .status(400)
            .type('html')
            .send(
              renderPopupResultHtml({
                ok: false,
                provider: 'discord',
                error: 'Missing authorization code or state parameter.',
              }),
            );
          return;
        }

        const currentSession = await resolveSession(
          db,
          req.cookies?.[SESSION_COOKIE_NAME] as string | undefined,
        );
        const stateCheck = await consumeOAuthStateRecord(db, config.sessionSecret, {
          provider: 'discord',
          state,
          bindingCookie: req.cookies?.[OAUTH_BIND_COOKIE_NAME] as string | undefined,
          currentSessionUserId: currentSession?.userId ?? null,
        });
        clearAuthCookie(req, res, config, OAUTH_BIND_COOKIE_NAME);

        if (!stateCheck.ok) {
          res
            .status(400)
            .type('html')
            .send(renderPopupResultHtml({ok: false, provider: 'discord', error: stateCheck.error}));
          return;
        }

        if (stateCheck.mode !== 'link') {
          res
            .status(403)
            .type('html')
            .send(
              renderPopupResultHtml({
                ok: false,
                provider: 'discord',
                error: 'Sign in with Microsoft first, then link Discord from your Maple profile.',
              }),
            );
          return;
        }

        const discordUser = await exchangeDiscord(config, {
          code,
          codeVerifier: stateCheck.codeVerifier,
          redirectUri: stateCheck.redirectUri,
        });

        const linked = await linkOrSignInWithDiscord(db, {
          mode: stateCheck.mode,
          sessionUserId: stateCheck.userId,
          discordUserId: discordUser.discordUserId,
          username: discordUser.username,
          globalName: discordUser.globalName,
          avatarUrl: discordUser.avatarUrl,
        });

        if (!linked.ok) {
          res
            .status(linked.status)
            .type('html')
            .send(
              renderPopupResultHtml({
                ok: false,
                provider: 'discord',
                mode: stateCheck.mode,
                error: linked.error,
              }),
            );
          return;
        }

        let joinOutcome: DiscordGuildJoinOutcome;
        if (!deps.overrides?.joinDiscordGuild) {
          const membership = await checkDiscordGuildMember(
            config,
            discordUser.discordUserId,
            discordFetch,
          );
          if (membership === 'member') {
            const hasGuildsJoinScope = Array.isArray(discordUser.grantedScopes)
              ? discordUser.grantedScopes.includes('guilds.join')
              : Boolean(discordUser.accessToken);
            joinOutcome = {
              status: 'already_member',
              guildsJoinAuthorized: hasGuildsJoinScope,
              guildMemberVerified: true,
              notice:
                'Discord account linked. You are already a member of the official Maple Discord server.',
              error: null,
            };
          } else {
            joinOutcome = await joinMapleDiscordGuild(
              config,
              {
                discordUserId: discordUser.discordUserId,
                accessToken: discordUser.accessToken,
                grantedScopes: discordUser.grantedScopes,
              },
              discordFetch,
            );
          }
        } else {
          joinOutcome = await joinGuild(config, {
            discordUserId: discordUser.discordUserId,
            accessToken: discordUser.accessToken,
            grantedScopes: discordUser.grantedScopes,
          });
        }

        await updateDiscordGuildJoinOutcome(db, {
          userId: linked.userId,
          guildsJoinAuthorized: joinOutcome.guildsJoinAuthorized,
          guildMemberVerified: joinOutcome.guildMemberVerified,
          guildJoinStatus: joinOutcome.status,
          guildJoinError: joinOutcome.error,
        });

        await syncMapleDiscordRoles(db, config, linked.userId, {
          fetchImpl: discordFetch,
        }).catch(() => null);

        res
          .status(200)
          .type('html')
          .send(
            renderPopupResultHtml({
              ok: true,
              provider: 'discord',
              mode: 'link',
              notice: joinOutcome.notice,
            }),
          );
      } catch (error) {
        console.error('Discord OAuth callback error:', error);
        const message =
          error instanceof Error ? error.message : 'Discord authentication failed.';
        res
          .status(400)
          .type('html')
          .send(renderPopupResultHtml({ok: false, provider: 'discord', error: message}));
      }
    },
  );

  app.post('/api/v1/oauth/microsoft/start', csrfMiddleware, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {mode?: unknown};
      const mode = body.mode === 'link' ? 'link' : 'login';

      const session = await resolveSession(
        db,
        req.cookies?.[SESSION_COOKIE_NAME] as string | undefined,
      );
      if (mode === 'link' && !session) {
        res
          .status(401)
          .json({error: 'Sign in to your Maple Account before connecting Microsoft / Minecraft.'});
        return;
      }

      if (!config.microsoft.configured) {
        res.status(503).json({
          configured: false,
          provider: 'microsoft',
          error:
            'Microsoft OAuth is not configured on this server yet. Set MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET, and obtain Mojang Minecraft Services approval.',
          requiredEnv: [
            'MICROSOFT_CLIENT_ID',
            'MICROSOFT_CLIENT_SECRET',
            'MICROSOFT_REDIRECT_URI',
          ],
          redirectUri: resolveCallbackUrl(
            req,
            config,
            config.microsoft.redirectUri,
            '/api/auth/microsoft/callback',
          ),
        });
        return;
      }

      const redirectUri = resolveCallbackUrl(
        req,
        config,
        config.microsoft.redirectUri,
        '/api/auth/microsoft/callback',
      );
      const {codeVerifier, codeChallenge} = generatePkcePair();
      const {state, bindingCookie} = await createOAuthStateRecord(db, config.sessionSecret, {
        provider: 'microsoft',
        mode,
        userId: mode === 'link' ? session!.userId : null,
        redirectUri,
        codeVerifier,
      });

      setAuthCookie(req, res, config, OAUTH_BIND_COOKIE_NAME, bindingCookie, 600);
      const authorizationUrl = buildMicrosoftAuthorizeUrl(config, {
        state,
        codeChallenge,
        redirectUri,
      });

      res.json({configured: true, authorizationUrl});
    } catch (error) {
      console.error('Microsoft OAuth start failed:', error);
      res.status(500).json({error: 'Unable to initialize Microsoft OAuth.'});
    }
  });

  const msCallbackPaths = Array.from(
    new Set([
      '/api/auth/microsoft/callback',
      '/api/auth/microsoft/callback/',
      '/auth-response',
      '/auth-response/',
      (() => {
        try {
          return new URL(config.microsoft.redirectUri).pathname;
        } catch {
          return '/api/auth/microsoft/callback';
        }
      })(),
    ]),
  );

  app.get(
    msCallbackPaths,
    async (req: Request, res: Response) => {
      try {
        const oauthError = typeof req.query.error === 'string' ? req.query.error : null;
        if (oauthError) {
          const desc =
            typeof req.query.error_description === 'string'
              ? req.query.error_description
              : 'Microsoft authorization was cancelled or denied.';
          res
            .status(400)
            .type('html')
            .send(renderPopupResultHtml({ok: false, provider: 'microsoft', error: desc}));
          return;
        }

        const code = typeof req.query.code === 'string' ? req.query.code : '';
        const state = typeof req.query.state === 'string' ? req.query.state : '';
        if (!code || !state) {
          res
            .status(400)
            .type('html')
            .send(
              renderPopupResultHtml({
                ok: false,
                provider: 'microsoft',
                error: 'Missing authorization code or state parameter.',
              }),
            );
          return;
        }

        const currentSession = await resolveSession(
          db,
          req.cookies?.[SESSION_COOKIE_NAME] as string | undefined,
        );
        const stateCheck = await consumeOAuthStateRecord(db, config.sessionSecret, {
          provider: 'microsoft',
          state,
          bindingCookie: req.cookies?.[OAUTH_BIND_COOKIE_NAME] as string | undefined,
          currentSessionUserId: currentSession?.userId ?? null,
        });
        clearAuthCookie(req, res, config, OAUTH_BIND_COOKIE_NAME);

        if (!stateCheck.ok) {
          res
            .status(400)
            .type('html')
            .send(renderPopupResultHtml({ok: false, provider: 'microsoft', error: stateCheck.error}));
          return;
        }

        const outcome = await resolveMicrosoftOutcome(config, {
          code,
          codeVerifier: stateCheck.codeVerifier,
          redirectUri: stateCheck.redirectUri,
        });

        // Linking Minecraft strictly requires verified Minecraft Java ownership
        if (stateCheck.mode === 'link' && !outcome.minecraft.ok) {
          if (/does not own Minecraft: Java Edition/i.test(outcome.minecraft.reason) && stateCheck.userId) {
            const revoked = await revokeMinecraftVerification(db, {
              userId: stateCheck.userId,
              microsoftSubject: outcome.microsoftSubject,
            });
            if (revoked) {
              await syncMapleDiscordRoles(db, config, stateCheck.userId, {
                fetchImpl: discordFetch,
              }).catch(() => null);
            }
          }
          res
            .status(400)
            .type('html')
            .send(
              renderPopupResultHtml({
                ok: false,
                provider: 'microsoft',
                mode: 'link',
                error: outcome.minecraft.reason,
              }),
            );
          return;
        }

        // Microsoft login without Java ownership signs into Microsoft identity ONLY, never claiming Minecraft ownership
        if (!outcome.minecraft.ok) {
          const msLogin = await signInWithMicrosoftIdentityOnly(db, {
            microsoftSubject: outcome.microsoftSubject,
            microsoftLabel: outcome.microsoftLabel,
          });
          if (!msLogin.ok) {
            res
              .status(msLogin.status)
              .type('html')
              .send(
                renderPopupResultHtml({
                  ok: false,
                  provider: 'microsoft',
                  mode: 'login',
                  error: msLogin.error,
                }),
              );
            return;
          }

          if (/does not own Minecraft: Java Edition/i.test(outcome.minecraft.reason)) {
            const revoked = await revokeMinecraftVerification(db, {
              userId: msLogin.userId,
              microsoftSubject: outcome.microsoftSubject,
            });
            if (revoked) {
              await syncMapleDiscordRoles(db, config, msLogin.userId, {
                fetchImpl: discordFetch,
              }).catch(() => null);
            }
          }

          const session = await createSession(db, msLogin.userId, {
            userAgent: req.headers['user-agent'],
            ipAddress: req.ip,
          });
          setAuthCookie(req, res, config, SESSION_COOKIE_NAME, session.token, SESSION_TTL_SECONDS);

          res
            .status(200)
            .type('html')
            .send(
              renderPopupResultHtml({
                ok: true,
                provider: 'microsoft',
                mode: 'login',
                notice: `Signed in with Microsoft. Minecraft Java ownership was not verified: ${outcome.minecraft.reason}`,
              }),
            );
          return;
        }

        const linked = await linkOrSignInWithMicrosoftAndMinecraft(db, {
          mode: stateCheck.mode,
          sessionUserId: stateCheck.userId,
          microsoftSubject: outcome.microsoftSubject,
          minecraftUuid: outcome.minecraft.profile.minecraftUuid,
          username: outcome.minecraft.profile.username,
          skinUrl: outcome.minecraft.profile.skinUrl,
          skinVariant: outcome.minecraft.profile.skinVariant,
        });

        if (!linked.ok) {
          res
            .status(linked.status)
            .type('html')
            .send(
              renderPopupResultHtml({
                ok: false,
                provider: 'microsoft',
                mode: stateCheck.mode,
                error: linked.error,
              }),
            );
          return;
        }

        await syncMapleDiscordRoles(db, config, linked.userId, {
          fetchImpl: discordFetch,
        }).catch(() => null);

        if (stateCheck.mode === 'login') {
          const session = await createSession(db, linked.userId, {
            userAgent: req.headers['user-agent'],
            ipAddress: req.ip,
          });
          setAuthCookie(req, res, config, SESSION_COOKIE_NAME, session.token, SESSION_TTL_SECONDS);
        }

        const successNotice =
          stateCheck.mode === 'link'
            ? 'Microsoft account and Minecraft Java profile verified.'
            : linked.createdAccount
              ? `Microsoft account and Minecraft Java profile verified — Maple Account created with ${outcome.minecraft.profile.username} already linked.`
              : `Microsoft account and Minecraft Java profile verified — signed in to your Maple Account (@${linked.account.handle}).`;

        res
          .status(200)
          .type('html')
          .send(
            renderPopupResultHtml({
              ok: true,
              provider: 'microsoft',
              mode: stateCheck.mode,
              notice: successNotice,
            }),
          );
      } catch (error) {
        console.error('Microsoft/Minecraft OAuth callback error:', error);
        const message =
          error instanceof Error
            ? error.message
            : 'Microsoft or Minecraft Java verification failed.';
        res
          .status(400)
          .type('html')
          .send(renderPopupResultHtml({ok: false, provider: 'microsoft', error: message}));
      }
    },
  );
}
