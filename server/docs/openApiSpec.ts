export function getOpenApiSpec(serverUrl = 'https://mapleclient.net'): Record<string, unknown> {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Maple Client Platform & Backend Authority API',
      version: '1.0.0',
      summary:
        'Single authoritative API contract connecting Maple Website, Maple Launcher (Tauri/Rust), and Maple Fabric Mod (Java 21).',
      description:
        'Authoritative Maple platform API for Minecraft Java ownership verification, client/mod token lifecycle, PKCE browser handoff, Tebex Headless purchases, unified entitlements, 3D cosmetics, roles/badges, and public player profiles.',
      contact: {
        name: 'Maple Client Platform Team',
        url: serverUrl,
      },
    },
    servers: [
      {
        url: serverUrl,
        description: 'Configured Maple Backend Authority',
      },
    ],
    tags: [
      {name: 'Client Auth', description: 'Mojang token exchange, PKCE browser handoff, rotating refresh tokens, scoped Mod tokens, and session management.'},
      {name: 'Client Player & Entitlements', description: 'Verified Minecraft identity, private owner player summary, unified entitlements, Maple+ status, and synced settings.'},
      {name: 'Client Cosmetics & Badges', description: '3D cosmetic catalog, bundles, ownership inventory, equipping, and role/partner/subscription badges.'},
      {name: 'Client Launcher & Mod', description: 'Launcher bootstrap configuration, announcements, Mod bootstrap payload, and batch verified-player lookup.'},
      {name: 'Public Player Profiles', description: 'PII-free public player profile lookup with ETag caching for website, launcher, and mod.'},
      {name: 'Website & Store Authority', description: 'Maple Account session auth, Tebex Headless checkout, Tebex webhooks, and admin entitlement management.'},
    ],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'Maple Token (mpl_la_* or mpl_md_*)',
          description:
            'Launcher access token (mpl_la_*, 15m TTL, scopes launcher:read/launcher:write/mod:read) or Mod read-only token (mpl_md_*, 15m TTL, scope mod:read).',
        },
        CookieAuth: {
          type: 'apiKey',
          in: 'cookie',
          name: 'maple_session',
          description: 'Website HttpOnly session cookie (requires X-Requested-With: maple-web on mutations).',
        },
        TebexSignature: {
          type: 'apiKey',
          in: 'header',
          name: 'X-Signature',
          description: 'Tebex webhook HMAC-SHA256(SHA256(rawBody), TEBEX_WEBHOOK_SECRET) signature.',
        },
      },
      headers: {
        RateLimitLimit: {schema: {type: 'integer'}, description: 'Maximum requests allowed in the current window.'},
        RateLimitRemaining: {schema: {type: 'integer'}, description: 'Remaining requests in the current window.'},
        RetryAfter: {schema: {type: 'integer'}, description: 'Seconds until client may retry after 429.'},
      },
      schemas: {
        ErrorEnvelope: {
          type: 'object',
          required: ['error', 'code', 'status'],
          properties: {
            error: {type: 'string', example: 'Launcher authentication required or access token expired.'},
            code: {type: 'string', example: 'UNAUTHORIZED'},
            status: {type: 'integer', example: 401},
            retryAfterSeconds: {type: 'integer'},
          },
        },
        PlayerBadge: {
          type: 'object',
          required: ['id', 'name', 'category', 'colorHex', 'colorToken', 'iconKey', 'priority', 'source', 'equipped'],
          properties: {
            id: {type: 'string', example: 'maple_plus'},
            name: {type: 'string', example: 'Maple+'},
            category: {type: 'string', enum: ['staff', 'partner', 'subscription', 'purchasable', 'earned']},
            colorHex: {type: 'string', example: '#E25303'},
            colorToken: {type: 'string', example: 'orange'},
            iconKey: {type: 'string', example: 'sparkles'},
            priority: {type: 'integer', example: 80},
            source: {type: 'string', enum: ['tebex', 'admin_grant', 'shards_purchase', 'system_role', 'migration']},
            equipped: {type: 'boolean'},
            expiresAtIso: {type: ['string', 'null'], format: 'date-time'},
          },
        },
        BadgeCatalogItem: {
          type: 'object',
          required: ['id', 'name', 'category', 'colorHex', 'colorToken', 'iconKey', 'isPurchasable', 'priority', 'isActive'],
          properties: {
            id: {type: 'string'},
            name: {type: 'string'},
            category: {type: 'string', enum: ['staff', 'partner', 'subscription', 'purchasable', 'earned']},
            colorHex: {type: 'string'},
            colorToken: {type: 'string'},
            iconKey: {type: 'string'},
            description: {type: 'string'},
            tebexPackageId: {type: ['string', 'null']},
            priceShards: {type: 'integer'},
            priceUsdCents: {type: 'integer'},
            isPurchasable: {type: 'boolean'},
            isPublic: {type: 'boolean'},
            priority: {type: 'integer'},
            isActive: {type: 'boolean'},
          },
        },
        EquippedCosmeticSummary: {
          type: 'object',
          required: ['id', 'kind', 'name'],
          properties: {
            id: {type: 'string'},
            kind: {type: 'string'},
            name: {type: 'string'},
            textureUrl: {type: ['string', 'null']},
          },
        },
        PublicPlayerProfile: {
          type: 'object',
          required: ['minecraftUuid', 'username', 'skinUrl', 'skinVariant', 'mapleVerified', 'maplePlus', 'badges', 'equippedCosmetics', 'updatedAtIso'],
          properties: {
            minecraftUuid: {type: 'string', pattern: '^[0-9a-f]{32}$'},
            username: {type: 'string'},
            skinUrl: {type: 'string', format: 'uri'},
            skinVariant: {type: 'string', enum: ['classic', 'slim']},
            mapleVerified: {type: 'boolean', const: true},
            maplePlus: {
              type: 'object',
              required: ['active'],
              properties: {active: {type: 'boolean'}},
            },
            badges: {type: 'array', items: {$ref: '#/components/schemas/PlayerBadge'}},
            equippedCosmetics: {type: 'array', items: {$ref: '#/components/schemas/EquippedCosmeticSummary'}},
            updatedAtIso: {type: 'string', format: 'date-time'},
          },
        },
        UnifiedEntitlement: {
          type: 'object',
          required: ['id', 'minecraftUuid', 'entitlementType', 'itemKey', 'source', 'status', 'grantedAtIso'],
          properties: {
            id: {type: 'string'},
            minecraftUuid: {type: 'string'},
            entitlementType: {type: 'string', enum: ['maple_plus', 'cosmetic', 'cosmetic_bundle', 'badge', 'beta_access', 'creator_perk', 'partner_perk']},
            itemKey: {type: 'string'},
            source: {type: 'string', enum: ['tebex', 'admin_grant', 'shards_purchase', 'system_role', 'migration']},
            status: {type: 'string', enum: ['active', 'expired', 'revoked']},
            tebexTransactionId: {type: ['string', 'null']},
            tebexPackageId: {type: ['string', 'null']},
            paymentRecordId: {type: ['string', 'null']},
            grantedByUserId: {type: ['string', 'null']},
            grantedAtIso: {type: 'string', format: 'date-time'},
            expiresAtIso: {type: ['string', 'null'], format: 'date-time'},
            revokedAtIso: {type: ['string', 'null'], format: 'date-time'},
            revokedReason: {type: ['string', 'null']},
            metadata: {type: 'object', additionalProperties: true},
          },
        },
        MaplePlusComputed: {
          type: 'object',
          required: ['active', 'tier', 'planId', 'expiresAtIso', 'sources', 'benefits'],
          properties: {
            active: {type: 'boolean'},
            tier: {type: 'string', enum: ['maple_plus', 'free']},
            planId: {type: ['string', 'null'], enum: ['3m', '6m', '12m', null]},
            expiresAtIso: {type: ['string', 'null'], format: 'date-time'},
            sources: {type: 'array', items: {type: 'string'}},
            benefits: {type: 'array', items: {type: 'string'}},
          },
        },
        LauncherSnapshot: {
          type: 'object',
          required: ['signedIn', 'minecraftUuid', 'username', 'minecraftVerified', 'maplePlus', 'badges', 'cosmetics'],
          properties: {
            signedIn: {type: 'boolean', const: true},
            websiteUrl: {type: 'string'},
            minecraftUuid: {type: 'string'},
            minecraftUsername: {type: 'string'},
            username: {type: 'string'},
            skinUrl: {type: 'string'},
            skinVariant: {type: 'string', enum: ['classic', 'slim']},
            minecraftVerified: {type: 'boolean'},
            accountId: {type: ['string', 'null']},
            role: {type: ['string', 'null']},
            maplePlus: {type: 'boolean'},
            maplePlusPlanId: {type: ['string', 'null']},
            maplePlusExpiresAtIso: {type: ['string', 'null']},
            betaAccess: {type: 'boolean'},
            shardsBalance: {type: 'integer'},
            pendingShardsBalance: {type: 'integer'},
            badges: {type: 'array', items: {$ref: '#/components/schemas/PlayerBadge'}},
            cosmetics: {type: 'array', items: {type: 'object', additionalProperties: true}},
            syncedSettings: {type: ['object', 'null']},
            optionalMapleAccount: {type: 'object', additionalProperties: true},
            syncedAt: {type: 'string', format: 'date-time'},
          },
        },
        AuthExchangeResponse: {
          type: 'object',
          required: ['accessToken', 'refreshToken', 'accessExpiresAtIso', 'refreshExpiresAtIso', 'tokenType', 'snapshot'],
          properties: {
            accessToken: {type: 'string', example: 'mpl_la_...'},
            refreshToken: {type: 'string', example: 'mpl_lr_...'},
            accessExpiresAtIso: {type: 'string', format: 'date-time'},
            refreshExpiresAtIso: {type: 'string', format: 'date-time'},
            tokenType: {type: 'string', const: 'Bearer'},
            account: {$ref: '#/components/schemas/LauncherSnapshot'},
            snapshot: {$ref: '#/components/schemas/LauncherSnapshot'},
          },
        },
      },
    },
    paths: {
      '/api/v1/openapi.json': {
        get: {
          tags: ['Client Launcher & Mod'],
          summary: 'OpenAPI 3.1 Specification',
          responses: {'200': {description: 'OpenAPI 3.1 JSON document'}},
        },
      },
      '/api/v1/client/auth/exchange': {
        post: {
          tags: ['Client Auth'],
          summary: 'Exchange Minecraft Services access token for Launcher session',
          description: 'Verifies Mojang profile and Java Edition ownership server-side. Never trusts client-submitted UUIDs and does not require a completed Maple Account.',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['minecraftAccessToken'],
                  properties: {
                    minecraftAccessToken: {type: 'string'},
                    deviceLabel: {type: 'string', maxLength: 80},
                  },
                },
              },
            },
          },
          responses: {
            '200': {description: 'Launcher session created', content: {'application/json': {schema: {$ref: '#/components/schemas/AuthExchangeResponse'}}}},
            '401': {description: 'Invalid Minecraft access token', content: {'application/json': {schema: {$ref: '#/components/schemas/ErrorEnvelope'}}}},
            '403': {description: 'Account does not own Minecraft Java Edition or linked Maple Account restricted', content: {'application/json': {schema: {$ref: '#/components/schemas/ErrorEnvelope'}}}},
            '429': {description: 'Rate limit exceeded', content: {'application/json': {schema: {$ref: '#/components/schemas/ErrorEnvelope'}}}},
          },
        },
      },
      '/api/v1/client/auth/pkce/authorize': {
        post: {
          tags: ['Client Auth'],
          summary: 'Issue single-use PKCE authorization code from authenticated browser Maple session',
          security: [{CookieAuth: []}],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['codeChallenge', 'redirectUri'],
                  properties: {
                    codeChallenge: {type: 'string'},
                    codeChallengeMethod: {type: 'string', enum: ['S256'], default: 'S256'},
                    redirectUri: {type: 'string', example: 'http://127.0.0.1:42915/callback'},
                    deviceLabel: {type: 'string'},
                  },
                },
              },
            },
          },
          responses: {
            '201': {description: 'Single-use authorization code issued (5 minute TTL)'},
            '403': {description: 'Minecraft verification required or unsafe redirectUri', content: {'application/json': {schema: {$ref: '#/components/schemas/ErrorEnvelope'}}}},
          },
        },
      },
      '/api/v1/client/auth/pkce/exchange': {
        post: {
          tags: ['Client Auth'],
          summary: 'Exchange PKCE authorization code + verifier for Launcher tokens',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['code', 'codeVerifier', 'redirectUri'],
                  properties: {
                    code: {type: 'string'},
                    codeVerifier: {type: 'string'},
                    redirectUri: {type: 'string'},
                    deviceLabel: {type: 'string'},
                  },
                },
              },
            },
          },
          responses: {
            '200': {description: 'PKCE exchanged for Launcher tokens', content: {'application/json': {schema: {$ref: '#/components/schemas/AuthExchangeResponse'}}}},
            '401': {description: 'Invalid, expired, or already-used PKCE code', content: {'application/json': {schema: {$ref: '#/components/schemas/ErrorEnvelope'}}}},
          },
        },
      },
      '/api/v1/client/auth/refresh': {
        post: {
          tags: ['Client Auth'],
          summary: 'Rotate Launcher refresh token',
          description: 'Rotates refresh token on every call; reusing an already-rotated refresh token revokes the entire session family and returns 401 REFRESH_TOKEN_REUSE_DETECTED.',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {type: 'object', required: ['refreshToken'], properties: {refreshToken: {type: 'string'}}},
              },
            },
          },
          responses: {
            '200': {description: 'Rotated tokens', content: {'application/json': {schema: {$ref: '#/components/schemas/AuthExchangeResponse'}}}},
            '401': {description: 'Invalid, expired, or reused refresh token', content: {'application/json': {schema: {$ref: '#/components/schemas/ErrorEnvelope'}}}},
          },
        },
      },
      '/api/v1/client/auth/mod-token': {
        post: {
          tags: ['Client Auth'],
          summary: 'Mint a scoped read-only Fabric Mod token from an active Launcher session',
          security: [{BearerAuth: []}],
          responses: {
            '200': {description: 'Short-lived Mod token (mpl_md_*, scope: mod:read)'},
            '403': {description: 'Requires full Launcher token scope', content: {'application/json': {schema: {$ref: '#/components/schemas/ErrorEnvelope'}}}},
          },
        },
      },
      '/api/v1/client/auth/revoke': {
        post: {
          tags: ['Client Auth'],
          summary: 'Revoke Launcher or Mod session(s)',
          security: [{BearerAuth: []}],
          requestBody: {
            content: {
              'application/json': {
                schema: {type: 'object', properties: {refreshToken: {type: 'string'}, revokeAll: {type: 'boolean'}}},
              },
            },
          },
          responses: {'200': {description: 'Revoked session count returned'}},
        },
      },
      '/api/v1/client/auth/sessions': {
        get: {
          tags: ['Client Auth'],
          summary: 'List active Launcher and Mod sessions for the authenticated Minecraft UUID',
          security: [{BearerAuth: []}],
          responses: {'200': {description: 'List of active sessions'}},
        },
      },
      '/api/v1/client/auth/sessions/{sessionId}': {
        delete: {
          tags: ['Client Auth'],
          summary: 'Revoke a specific Launcher or Mod session by ID',
          security: [{BearerAuth: []}],
          parameters: [{name: 'sessionId', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Session revoked'}},
        },
      },
      '/api/v1/client/identity': {
        get: {
          tags: ['Client Player & Entitlements'],
          summary: 'Return verified identity and token scopes for Launcher or Mod',
          security: [{BearerAuth: []}],
          responses: {'200': {description: 'Verified Minecraft UUID, username, tokenScope, scopes, and optional Maple Account metadata'}},
        },
      },
      '/api/v1/client/player': {
        get: {
          tags: ['Client Player & Entitlements'],
          summary: 'Authoritative owner player summary (entitlements, Maple+, cosmetics, badges, settings)',
          security: [{BearerAuth: []}],
          responses: {'200': {description: 'Full authoritative owner snapshot and entitlement summary'}},
        },
      },
      '/api/v1/client/entitlements': {
        get: {
          tags: ['Client Player & Entitlements'],
          summary: 'Unified entitlement ledger and computed player entitlement state',
          security: [{BearerAuth: []}],
          responses: {'200': {description: 'Entitlement ledger rows + computed summary'}},
        },
      },
      '/api/v1/client/maple-plus': {
        get: {
          tags: ['Client Player & Entitlements'],
          summary: 'Computed Maple+ subscription status, expiration, sources, and benefits',
          security: [{BearerAuth: []}],
          responses: {'200': {description: 'Maple+ status', content: {'application/json': {schema: {$ref: '#/components/schemas/MaplePlusComputed'}}}}},
        },
      },
      '/api/v1/client/cosmetics': {
        get: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Store cosmetic catalog, bundles, and (when authenticated) owned/equipped cosmetics',
          security: [{BearerAuth: []}, {}],
          responses: {'200': {description: 'Cosmetic catalog, bundles, and optional player ownership inventory'}},
        },
      },
      '/api/v1/client/cosmetics/refresh': {
        post: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Recompute and return authoritative cosmetic inventory',
          security: [{BearerAuth: []}],
          responses: {'200': {description: 'Refreshed cosmetic inventory'}},
        },
      },
      '/api/v1/client/cosmetics/equipped': {
        patch: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Equip or unequip owned cosmetics (Launcher scope required)',
          security: [{BearerAuth: []}],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    cosmeticId: {type: 'string'},
                    equipped: {type: 'boolean'},
                    cosmeticIds: {type: 'array', items: {type: 'string'}},
                  },
                },
              },
            },
          },
          responses: {
            '200': {description: 'Equipped cosmetics updated'},
            '403': {description: 'Cosmetic not owned or insufficient token scope', content: {'application/json': {schema: {$ref: '#/components/schemas/ErrorEnvelope'}}}},
          },
        },
        put: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Replace equipped cosmetic set by category slots (Launcher scope required)',
          security: [{BearerAuth: []}],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {type: 'object', required: ['cosmeticIds'], properties: {cosmeticIds: {type: 'array', items: {type: 'string'}}}},
              },
            },
          },
          responses: {'200': {description: 'Equipped cosmetics replaced'}},
        },
      },
      '/api/v1/client/badges': {
        get: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Public Maple badge catalog and (when authenticated) resolved player badges',
          security: [{BearerAuth: []}, {}],
          responses: {'200': {description: 'Badge catalog and optional player badges'}},
        },
      },
      '/api/v1/client/launcher/config': {
        get: {
          tags: ['Client Launcher & Mod'],
          summary: 'Public Launcher bootstrap config, supported MC versions, announcements, and feature flags',
          responses: {'200': {description: 'Launcher configuration with ETag caching'}},
        },
      },
      '/api/v1/client/mod/bootstrap': {
        get: {
          tags: ['Client Launcher & Mod'],
          summary: 'Compact Mod startup payload (identity, active badges, Maple+, equipped cosmetics, feature flags)',
          security: [{BearerAuth: []}],
          responses: {'200': {description: 'Mod bootstrap payload'}},
        },
      },
      '/api/v1/client/mod/players/lookup': {
        post: {
          tags: ['Client Launcher & Mod'],
          summary: 'Batch lookup of verified Maple players for in-game Mod badges/cosmetics rendering (max 50 UUIDs)',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {type: 'object', required: ['uuids'], properties: {uuids: {type: 'array', maxItems: 50, items: {type: 'string'}}}},
              },
            },
          },
          responses: {'200': {description: 'Verified UUIDs and public mod rendering metadata'}},
        },
      },
      '/api/v1/players/{uuidOrUsername}/profile': {
        get: {
          tags: ['Public Player Profiles'],
          summary: 'PII-free public Maple player profile (UUID or username) with ETag support',
          parameters: [{name: 'uuidOrUsername', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Public profile', content: {'application/json': {schema: {$ref: '#/components/schemas/PublicPlayerProfile'}}}},
            '304': {description: 'Not Modified'},
            '404': {description: 'Player not found in Maple registry', content: {'application/json': {schema: {$ref: '#/components/schemas/ErrorEnvelope'}}}},
          },
        },
      },
      '/api/v1/launcher/auth/exchange': {
        post: {
          tags: ['Client Auth'],
          summary: 'Legacy/compatible alias for /api/v1/client/auth/exchange',
          responses: {'200': {description: 'Launcher session created'}},
        },
      },
      '/api/v1/launcher/auth/refresh': {
        post: {
          tags: ['Client Auth'],
          summary: 'Legacy/compatible alias for /api/v1/client/auth/refresh',
          responses: {'200': {description: 'Launcher session refreshed'}},
        },
      },
      '/api/v1/launcher/auth/mod-token': {
        post: {
          tags: ['Client Auth'],
          summary: 'Mint read-only Mod token from Launcher session',
          security: [{BearerAuth: []}],
          responses: {'200': {description: 'Mod token minted'}},
        },
      },
      '/api/v1/launcher/me': {
        get: {
          tags: ['Client Player & Entitlements'],
          summary: 'Current Launcher/Mod owner snapshot',
          security: [{BearerAuth: []}],
          responses: {'200': {description: 'Snapshot'}},
        },
      },
      '/api/v1/mod/verified-players': {
        post: {
          tags: ['Client Launcher & Mod'],
          summary: 'Legacy/compatible alias for batch verified player lookup',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          responses: {'200': {description: 'Verified players map'}},
        },
      },
      '/api/v1/store/catalog': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Store catalog capabilities and Tebex package availability',
          responses: {'200': {description: 'Catalog payload'}},
        },
      },
      '/api/v1/store/checkout': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Create server-verified Tebex Headless checkout basket bound to verified Minecraft UUID',
          security: [{CookieAuth: []}],
          responses: {'201': {description: 'Tebex checkout URL and sessionId'}},
        },
      },
      '/api/webhooks/tebex': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Verified Tebex webhook receiver (payment completed, recurring lifecycle, refunds, chargebacks)',
          security: [{TebexSignature: []}],
          responses: {'200': {description: 'Webhook processed idempotently'}},
        },
      },
      '/api/v1/staff/entitlements/grant': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Admin grant of unified entitlement (never collides with Tebex source)',
          security: [{CookieAuth: []}],
          responses: {'201': {description: 'Entitlement grant created'}},
        },
      },
      '/api/v1/staff/entitlements/{grantId}/revoke': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Admin revoke of non-paid grant (blocks paid Tebex/Shards with 409 PAID_ENTITLEMENT_PROTECTED)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'grantId', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Admin grant revoked'}, '409': {description: 'Paid entitlement protected'}},
        },
      },
    },
  };
}
