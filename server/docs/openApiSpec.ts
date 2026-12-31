type PartnershipOpenApiOperation = {
  method: 'get' | 'post' | 'put' | 'patch';
  path: string;
  summary: string;
  auth?: 'invite-token' | 'partner-or-session' | 'session';
  body?: boolean;
  created?: boolean;
  binary?: boolean;
};

const PARTNERSHIP_OPENAPI_OPERATIONS: PartnershipOpenApiOperation[] = [
  {method: 'get', path: '/api/v1/partners', summary: 'Load public partner-server overview with optional authenticated player participation'},
  {method: 'get', path: '/api/v1/partnerships/invite/:token', summary: 'Load a private partnership invitation and its portal payload'},
  {method: 'post', path: '/api/v1/partnerships/invite/form', summary: 'Save or draft a partner application form response', auth: 'invite-token', body: true},
  {method: 'post', path: '/api/v1/partnerships/invite/respond', summary: 'Respond to a proposal with an accept, decline, change request, or question', auth: 'invite-token', body: true},
  {method: 'post', path: '/api/v1/partnerships/invite/upload', summary: 'Upload a shared document to a partnership invitation', auth: 'invite-token', body: true, created: true},
  {method: 'post', path: '/api/v1/partnerships/invite/agreement/accept', summary: 'Record a partner-side agreement acceptance', auth: 'invite-token', body: true},
  {method: 'get', path: '/api/v1/partnerships/workspace', summary: 'Load the active partner workspace', auth: 'partner-or-session'},
  {method: 'post', path: '/api/v1/partnerships/workspace/deliverables/:id/status', summary: 'Update a partner deliverable status', auth: 'partner-or-session', body: true},
  {method: 'post', path: '/api/v1/partnerships/workspace/messages', summary: 'Send a message from a partner workspace', auth: 'partner-or-session', body: true, created: true},
  {method: 'post', path: '/api/v1/partnerships/workspace/support', summary: 'Create a support request from a partner workspace', auth: 'partner-or-session', body: true, created: true},
  {method: 'post', path: '/api/v1/partnerships/workspace/documents', summary: 'Upload a shared or permitted workspace document', auth: 'partner-or-session', body: true, created: true},
  {method: 'get', path: '/api/v1/partnerships/documents/:docId/download', summary: 'Download a partnership document after organization and visibility checks', auth: 'partner-or-session', binary: true},
  {method: 'get', path: '/api/v1/partnerships/admin/me', summary: 'Load the current staff member partnership permissions', auth: 'session'},
  {method: 'get', path: '/api/v1/partnerships/admin/overview', summary: 'Load the partnership administration overview', auth: 'session'},
  {method: 'get', path: '/api/v1/partnerships/admin/org-types', summary: 'List partnership organization types', auth: 'session'},
  {method: 'post', path: '/api/v1/partnerships/admin/org-types', summary: 'Create or update a partnership organization type', auth: 'session', body: true},
  {method: 'get', path: '/api/v1/partnerships/admin/organizations', summary: 'List partner organizations', auth: 'session'},
  {method: 'patch', path: '/api/v1/partnerships/admin/organizations/:id', summary: 'Update a partner organization', auth: 'session', body: true},
  {method: 'get', path: '/api/v1/partnerships/admin/form-templates', summary: 'List partnership form templates', auth: 'session'},
  {method: 'post', path: '/api/v1/partnerships/admin/form-templates', summary: 'Create or update a partnership form template', auth: 'session', body: true},
  {method: 'get', path: '/api/v1/partnerships/admin/proposal-templates', summary: 'List partnership proposal templates', auth: 'session'},
  {method: 'post', path: '/api/v1/partnerships/admin/proposal-templates', summary: 'Create or update a partnership proposal template', auth: 'session', body: true},
  {method: 'get', path: '/api/v1/partnerships/admin/invitations', summary: 'List partnership invitations', auth: 'session'},
  {method: 'post', path: '/api/v1/partnerships/admin/invitations', summary: 'Create a partnership invitation', auth: 'session', body: true, created: true},
  {method: 'get', path: '/api/v1/partnerships/admin/invitations/:id', summary: 'Load a partnership invitation and its administrative detail', auth: 'session'},
  {method: 'post', path: '/api/v1/partnerships/admin/invitations/:id/revoke', summary: 'Revoke a partnership invitation', auth: 'session'},
  {method: 'post', path: '/api/v1/partnerships/admin/invitations/:id/extend', summary: 'Extend a partnership invitation', auth: 'session', body: true},
  {method: 'post', path: '/api/v1/partnerships/admin/invitations/:id/regenerate', summary: 'Regenerate a partnership invitation token', auth: 'session'},
  {method: 'post', path: '/api/v1/partnerships/admin/invitations/:id/approve', summary: 'Approve a partnership invitation', auth: 'session', body: true},
  {method: 'post', path: '/api/v1/partnerships/admin/invitations/:id/reject', summary: 'Reject a partnership invitation', auth: 'session', body: true},
  {method: 'get', path: '/api/v1/partnerships/admin/proposals', summary: 'List partnership proposals', auth: 'session'},
  {method: 'get', path: '/api/v1/partnerships/admin/proposals/:id/versions', summary: 'List immutable versions of a partnership proposal', auth: 'session'},
  {method: 'put', path: '/api/v1/partnerships/admin/proposals/:id', summary: 'Save a partnership proposal version', auth: 'session', body: true},
  {method: 'get', path: '/api/v1/partnerships/admin/negotiations', summary: 'List partnership negotiations', auth: 'session'},
  {method: 'post', path: '/api/v1/partnerships/admin/negotiations/respond', summary: 'Respond to a partnership negotiation', auth: 'session', body: true, created: true},
  {method: 'get', path: '/api/v1/partnerships/admin/agreements', summary: 'List partnership agreements', auth: 'session'},
  {method: 'post', path: '/api/v1/partnerships/admin/agreements/:id/accept', summary: 'Record a Maple-side agreement acceptance', auth: 'session', body: true},
  {method: 'get', path: '/api/v1/partnerships/admin/active', summary: 'List active partnerships', auth: 'session'},
  {method: 'get', path: '/api/v1/partnerships/admin/organizations/:id/workspace', summary: 'Load the staff view of a partner workspace', auth: 'session'},
  {method: 'get', path: '/api/v1/partnerships/admin/deliverables', summary: 'List partnership deliverables', auth: 'session'},
  {method: 'post', path: '/api/v1/partnerships/admin/deliverables', summary: 'Create a partnership deliverable', auth: 'session', body: true, created: true},
  {method: 'patch', path: '/api/v1/partnerships/admin/deliverables/:id', summary: 'Update a partnership deliverable', auth: 'session', body: true},
  {method: 'get', path: '/api/v1/partnerships/admin/documents', summary: 'List partnership documents', auth: 'session'},
  {method: 'post', path: '/api/v1/partnerships/admin/documents', summary: 'Upload a partnership document', auth: 'session', body: true, created: true},
  {method: 'post', path: '/api/v1/partnerships/admin/updates', summary: 'Publish a partnership workspace update', auth: 'session', body: true, created: true},
  {method: 'get', path: '/api/v1/partnerships/admin/messages', summary: 'List partnership workspace messages', auth: 'session'},
  {method: 'post', path: '/api/v1/partnerships/admin/messages', summary: 'Send a partnership workspace message', auth: 'session', body: true, created: true},
  {method: 'get', path: '/api/v1/partnerships/admin/audit-logs', summary: 'List partnership audit events', auth: 'session'},
  {method: 'get', path: '/api/v1/partnerships/admin/settings', summary: 'Load partnership hub settings and staff permissions', auth: 'session'},
  {method: 'put', path: '/api/v1/partnerships/admin/settings', summary: 'Update partnership hub settings', auth: 'session', body: true},
  {method: 'post', path: '/api/v1/partnerships/admin/permissions', summary: 'Update staff permissions for the partnership hub', auth: 'session', body: true},
];

function buildPartnershipOpenApiPaths(): Record<string, Record<string, unknown>> {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const operation of PARTNERSHIP_OPENAPI_OPERATIONS) {
    const path = operation.path.replace(/:([^/]+)/g, '{$1}');
    const pathItem = paths[path] ?? {};
    const parameters = Array.from(operation.path.matchAll(/:([^/]+)/g), (match) => ({
      name: match[1],
      in: 'path',
      required: true,
      schema: {type: 'string'},
    }));
    const security = operation.auth === 'session'
      ? [{CookieAuth: []}]
      : operation.auth === 'invite-token'
        ? [{PartnershipToken: []}]
        : operation.auth === 'partner-or-session'
          ? [{PartnershipToken: []}, {CookieAuth: []}]
          : undefined;
    pathItem[operation.method] = {
      tags: ['Partnerships'],
      summary: operation.summary,
      ...(security ? {security} : {}),
      ...(operation.body
        ? {
            requestBody: {
              required: true,
              content: {'application/json': {schema: {type: 'object', additionalProperties: true}}},
            },
          }
        : {}),
      responses: {
        [operation.created ? '201' : '200']: {
          description: operation.binary
            ? 'Authorized document bytes are returned with Content-Disposition.'
            : 'Successful route-specific JSON response.',
          ...(operation.binary
            ? {content: {'application/octet-stream': {schema: {type: 'string', format: 'binary'}}}}
            : {}),
        },
        default: {description: 'Route-specific validation, authorization, rate-limit, or server error response.'},
      },
    };
    if (parameters.length > 0) pathItem.parameters = parameters;
    paths[path] = pathItem;
  }
  return paths;
}

export function getOpenApiSpec(serverUrl = 'https://mapleclient.net'): Record<string, unknown> {
  const errorResponse = (description: string) => ({
    description,
    content: {'application/json': {schema: {$ref: '#/components/schemas/ErrorEnvelope'}}},
  });

  const presenceSessionBody = {
    required: true,
    content: {
      'application/json': {
        schema: {
          type: 'object',
          required: ['sessionId'],
          properties: {sessionId: {type: 'string', pattern: '^[0-9a-f]{32}$'}},
        },
      },
    },
  };

  const publicProfileOperation = {
    tags: ['Public Player Profiles'],
    summary: 'PII-free public Maple player profile (UUID or username) with ETag support',
    parameters: [{name: 'uuidOrUsername', in: 'path', required: true, schema: {type: 'string'}}],
    responses: {
      '200': {
        description: 'Public profile',
        content: {'application/json': {schema: {$ref: '#/components/schemas/PublicPlayerProfile'}}},
      },
      '304': {description: 'Not Modified'},
      '404': errorResponse('Player not found in Maple registry'),
    },
  };

  return {
    openapi: '3.1.0',
    info: {
      title: 'Maple Client Platform & Backend Authority API',
      version: '1.0.0',
      summary:
        'Single authoritative API contract connecting Maple Website, Maple Launcher (Tauri/Rust), and Maple Fabric Mod (Java 21).',
      description:
        'Authoritative Maple platform API for Minecraft Java ownership verification, client/mod token lifecycle, PKCE browser handoff (/auth/launcher-handoff), Tebex Headless purchases, unified entitlements, 3D bbmodel cosmetics asset delivery with SHA-256 verification, roles/badges, synced settings, and public player profiles.',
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
      {
        name: 'Client Auth',
        description:
          'Mojang token exchange, PKCE browser handoff (/auth/launcher-handoff), rotating refresh tokens, scoped Mod tokens, and session management.',
      },
      {
        name: 'Client Player & Entitlements',
        description:
          'Verified Minecraft identity, private owner player summary, unified entitlements, Maple+ status, synced settings, transactions, punishments, and Discord link helper.',
      },
      {
        name: 'Client Cosmetics & Badges',
        description:
          '3D bbmodel cosmetic catalog, CDN/asset delivery with SHA-256 checksums, bundles, ownership inventory, equipping, and optional custom-uploaded partner/event player badges (distinct from mandatory pre-username Official Maple Icons).',
      },
      {
        name: 'Client Launcher & Mod',
        description:
          'Launcher bootstrap configuration, announcements, feature flags, Mod bootstrap payload, partner servers, and batch verified-player lookup.',
      },
      {
        name: 'Client Social, Presence & DMs',
        description:
          'Authenticated Maple friends, requests, blocks, privacy-gated online presence, 1-to-1 private DMs with cursor pagination, incremental delta polling, and abuse reporting.',
      },
      {
        name: 'Public Player Profiles',
        description: 'PII-free public player profile lookup with ETag caching for website, launcher, and mod.',
      },
      {
        name: 'Website & Store Authority',
        description:
          'Maple Account session auth, storefront cosmetics, Tebex Headless checkout, Tebex webhooks, feature flags, and admin entitlement management.',
      },
      {
        name: 'Partnerships',
        description:
          'Private partner invitations and workspace operations plus permission-gated Maple staff administration. Partner portal writes use X-Partnership-Token; staff operations use the Maple session cookie and CSRF protection.',
      },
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
        PartnershipToken: {
          type: 'apiKey',
          in: 'header',
          name: 'X-Partnership-Token',
          description: 'Private partner invitation token used for partner portal and workspace operations.',
        },
        TebexSignature: {
          type: 'apiKey',
          in: 'header',
          name: 'X-Signature',
          description: 'Tebex webhook HMAC-SHA256(SHA256(rawBody), TEBEX_WEBHOOK_SECRET) signature.',
        },
        BotSecretAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'DISCORD_BOT_SECRET',
          description: 'Trusted service bearer secret for Maple Bot and Client punishment sync.',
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
        AssetDeliveryDescriptor: {
          type: 'object',
          required: [
            'supportedModelFormats',
            'approvedCdnHosts',
            'assetBaseUrl',
            'modelEndpointTemplate',
            'textureEndpointTemplate',
            'checksumHeader',
            'versionQueryParam',
          ],
          properties: {
            supportedModelFormats: {type: 'array', items: {type: 'string', enum: ['bbmodel']}},
            approvedCdnHosts: {type: 'array', items: {type: 'string'}},
            assetBaseUrl: {type: 'string', format: 'uri'},
            modelEndpointTemplate: {type: 'string', example: '/api/v1/client/cosmetics/{cosmeticId}/model'},
            textureEndpointTemplate: {
              type: 'string',
              example: '/api/v1/client/cosmetics/{cosmeticId}/textures/{textureIndex}',
            },
            checksumHeader: {type: 'string', example: 'X-Maple-Asset-Sha256'},
            versionQueryParam: {type: 'string', example: 'v'},
          },
        },
        CosmeticTextureAsset: {
          type: 'object',
          required: ['index', 'id', 'name', 'url', 'sha256', 'contentType', 'byteLength'],
          properties: {
            index: {type: 'integer'},
            id: {type: 'string'},
            name: {type: 'string'},
            url: {type: 'string', format: 'uri'},
            sha256: {type: 'string', pattern: '^[0-9a-f]{64}$'},
            contentType: {type: 'string', enum: ['image/png', 'image/webp', 'image/jpeg', 'image/gif']},
            byteLength: {type: 'integer'},
            width: {type: ['integer', 'null']},
            height: {type: ['integer', 'null']},
          },
        },
        StoreCosmetic: {
          type: 'object',
          required: [
            'id',
            'slug',
            'name',
            'category',
            'description',
            'priceShards',
            'isPublished',
            'cubeCount',
            'textureCount',
            'modelFormat',
            'assetVersion',
            'modelUrl',
            'modelSha256',
            'textureUrl',
            'textureSha256',
            'textures',
          ],
          properties: {
            id: {type: 'string'},
            slug: {type: 'string'},
            name: {type: 'string'},
            category: {
              type: 'string',
              enum: ['cloaks', 'wings', 'hats', 'back_items', 'nametags', 'pets', 'other'],
            },
            description: {type: 'string'},
            priceShards: {type: 'integer'},
            priceUsdCents: {type: ['integer', 'null']},
            tebexPackageId: {type: ['string', 'null']},
            cubeCount: {type: 'integer'},
            textureCount: {type: 'integer'},
            compatibility: {type: 'string'},
            isPublished: {type: 'boolean'},
            sortOrder: {type: 'integer'},
            modelFormat: {type: 'string', enum: ['bbmodel']},
            assetVersion: {type: 'string'},
            modelUrl: {type: 'string', format: 'uri'},
            modelSha256: {type: 'string', pattern: '^[0-9a-f]{64}$'},
            textureUrl: {type: ['string', 'null'], format: 'uri'},
            previewImageUrl: {type: ['string', 'null'], format: 'uri'},
            previewUrl: {type: ['string', 'null'], format: 'uri'},
            textureSha256: {type: ['string', 'null'], pattern: '^[0-9a-f]{64}$'},
            textures: {type: 'array', items: {$ref: '#/components/schemas/CosmeticTextureAsset'}},
            owned: {type: 'boolean'},
            equipped: {type: 'boolean'},
            bbmodel: {type: 'object', additionalProperties: true},
            bbmodelFilename: {type: 'string'},
            createdAtIso: {type: 'string', format: 'date-time'},
            updatedAtIso: {type: 'string', format: 'date-time'},
          },
        },
        CosmeticBundle: {
          type: 'object',
          required: ['id', 'name', 'description', 'cosmeticIds', 'isActive'],
          properties: {
            id: {type: 'string'},
            name: {type: 'string'},
            description: {type: 'string'},
            tebexPackageId: {type: ['string', 'null']},
            priceShards: {type: 'integer'},
            priceUsdCents: {type: ['integer', 'null']},
            cosmeticIds: {type: 'array', items: {type: 'string'}},
            isActive: {type: 'boolean'},
            items: {type: 'array', items: {type: 'object', additionalProperties: true}},
            createdAtIso: {type: 'string', format: 'date-time'},
            updatedAtIso: {type: 'string', format: 'date-time'},
          },
        },
        MapleIconPresentation: {
          type: 'object',
          required: ['roleId', 'label', 'colorHex', 'colorName', 'iconAssetPath', 'iconAssetUrl', 'source'],
          properties: {
            roleId: {type: 'string', example: 'admin'},
            label: {type: 'string', example: 'Admin'},
            colorHex: {type: 'string', example: '#EF4444'},
            colorName: {type: 'string', example: 'Red'},
            iconAssetPath: {type: 'string', example: '/assets/aistudio/Administration_2de08661.png'},
            iconAssetUrl: {type: 'string', format: 'uri'},
            source: {type: 'string', enum: ['primary_role', 'maple_plus', 'default']},
          },
        },
        PlayerBadge: {
          type: 'object',
          required: ['id', 'name', 'category', 'colorHex', 'colorToken', 'iconKey', 'priority', 'source', 'equipped'],
          properties: {
            id: {type: 'string', example: 'winter_launch_2026'},
            name: {type: 'string', example: 'Winter Launch'},
            category: {
              type: 'string',
              enum: [
                'partner',
                'event',
                'special',
                'creator',
                'community',
                'purchasable',
                'earned',
              ],
            },
            colorHex: {type: 'string', example: '#E25303'},
            colorToken: {type: 'string', example: 'orange'},
            iconKey: {type: 'string', example: 'custom-upload'},
            iconAssetUrl: {type: ['string', 'null']},
            iconUrl: {type: ['string', 'null'], format: 'uri'},
            previewImageUrl: {type: ['string', 'null']},
            previewUrl: {type: ['string', 'null'], format: 'uri'},
            associationType: {type: 'string', enum: ['partner_server', 'event']},
            associatedPartnerId: {type: ['string', 'null']},
            partnerId: {type: ['string', 'null']},
            associatedPartnerName: {type: ['string', 'null']},
            eventName: {type: ['string', 'null']},
            priority: {type: 'integer', example: 80},
            source: {
              type: 'string',
              enum: ['tebex', 'admin_grant', 'shards_purchase', 'system_role', 'migration', 'partner_plugin', 'partner_campaign'],
            },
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
            category: {
              type: 'string',
              enum: [
                'partner',
                'event',
                'special',
                'creator',
                'community',
                'purchasable',
                'earned',
              ],
            },
            colorHex: {type: 'string'},
            colorToken: {type: 'string'},
            iconKey: {type: 'string'},
            iconAssetUrl: {type: ['string', 'null']},
            iconUrl: {type: ['string', 'null'], format: 'uri'},
            previewImageUrl: {type: ['string', 'null']},
            previewUrl: {type: ['string', 'null'], format: 'uri'},
            hasUploadedImage: {type: 'boolean'},
            imageMimeType: {type: ['string', 'null']},
            imageSha256: {type: ['string', 'null']},
            description: {type: 'string'},
            availabilityCondition: {type: ['string', 'null']},
            associationType: {type: 'string', enum: ['partner_server', 'event']},
            associatedPartnerId: {type: ['string', 'null']},
            partnerId: {type: ['string', 'null']},
            associatedPartnerName: {type: ['string', 'null']},
            eventName: {type: ['string', 'null']},
            campaignDeadlineIso: {type: ['string', 'null'], format: 'date-time'},
            tebexPackageId: {type: ['string', 'null']},
            priceShards: {type: 'integer'},
            priceUsdCents: {type: 'integer'},
            isPurchasable: {type: 'boolean'},
            isPublic: {type: 'boolean'},
            isPublished: {type: 'boolean'},
            isArchived: {type: 'boolean'},
            publishedAtIso: {type: ['string', 'null'], format: 'date-time'},
            priority: {type: 'integer'},
            isActive: {type: 'boolean'},
          },
        },
        LauncherCosmeticItem: {
          type: 'object',
          required: ['id', 'cosmeticId', 'kind', 'name', 'cosmeticName', 'equipped', 'textureUrl', 'grantedAtIso'],
          properties: {
            id: {type: 'string'},
            cosmeticId: {type: 'string'},
            kind: {type: 'string'},
            name: {type: 'string'},
            cosmeticName: {type: 'string'},
            equipped: {type: 'boolean'},
            textureUrl: {type: ['string', 'null'], format: 'uri'},
            modelFormat: {type: 'string', enum: ['bbmodel']},
            assetVersion: {type: 'string'},
            modelUrl: {type: 'string', format: 'uri'},
            modelSha256: {type: 'string', pattern: '^[0-9a-f]{64}$'},
            textureSha256: {type: ['string', 'null'], pattern: '^[0-9a-f]{64}$'},
            grantedAtIso: {type: 'string', format: 'date-time'},
          },
        },
        EquippedCosmeticSummary: {
          type: 'object',
          required: ['id', 'kind', 'name'],
          properties: {
            id: {type: 'string'},
            kind: {type: 'string'},
            name: {type: 'string'},
            textureUrl: {type: ['string', 'null'], format: 'uri'},
            modelFormat: {type: 'string', enum: ['bbmodel']},
            assetVersion: {type: 'string'},
            modelUrl: {type: 'string', format: 'uri'},
            modelSha256: {type: 'string', pattern: '^[0-9a-f]{64}$'},
            textureSha256: {type: ['string', 'null'], pattern: '^[0-9a-f]{64}$'},
          },
        },
        LauncherSyncedSettings: {
          type: 'object',
          required: ['reduceMotion', 'performancePackChoice', 'updatedAt'],
          properties: {
            reduceMotion: {type: ['boolean', 'null']},
            performancePackChoice: {type: ['string', 'null'], maxLength: 64},
            updatedAt: {type: ['string', 'null'], format: 'date-time'},
          },
        },
        PublicPlayerProfile: {
          type: 'object',
          required: [
            'minecraftUuid',
            'username',
            'skinUrl',
            'skinVariant',
            'mapleVerified',
            'maplePlus',
            'badges',
            'equippedCosmetics',
            'updatedAtIso',
          ],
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
            mapleIcon: {$ref: '#/components/schemas/MapleIconPresentation'},
            equippedBadge: {oneOf: [{$ref: '#/components/schemas/PlayerBadge'}, {type: 'null'}]},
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
            entitlementType: {
              type: 'string',
              enum: ['maple_plus', 'cosmetic', 'cosmetic_bundle', 'badge', 'beta_access', 'creator_perk', 'partner_perk'],
            },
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
          required: [
            'signedIn',
            'minecraftUuid',
            'username',
            'minecraftVerified',
            'verifiedBadge',
            'discord',
            'entitlement',
            'maplePlus',
            'badges',
            'cosmetics',
          ],
          properties: {
            signedIn: {type: 'boolean', const: true},
            websiteUrl: {type: 'string'},
            minecraftUuid: {type: 'string'},
            minecraftUsername: {type: 'string'},
            username: {type: 'string'},
            skinUrl: {type: 'string'},
            skinVariant: {type: 'string', enum: ['classic', 'slim']},
            minecraftVerified: {type: 'boolean'},
            verifiedBadge: {type: 'boolean', const: true},
            accountId: {type: ['string', 'null']},
            rank: {type: 'string', example: 'player'},
            role: {type: 'string', example: 'player'},
            adminPanelRole: {type: ['string', 'null']},
            discord: {
              type: 'object',
              required: ['linked', 'discordId', 'username', 'linkedAt'],
              properties: {
                linked: {type: 'boolean'},
                discordId: {type: ['string', 'null']},
                username: {type: ['string', 'null']},
                linkedAt: {type: ['string', 'null'], format: 'date-time'},
              },
            },
            entitlement: {
              type: 'object',
              required: ['maplePlus', 'tier', 'planId', 'expiresAt', 'badge'],
              properties: {
                maplePlus: {type: 'boolean'},
                tier: {type: 'string', enum: ['maple_plus', 'free']},
                planId: {type: ['string', 'null'], enum: ['3m', '6m', '12m', null]},
                expiresAt: {type: ['string', 'null'], format: 'date-time'},
                badge: {type: 'string', enum: ['maple_plus', 'none']},
              },
            },
            maplePlus: {type: 'boolean'},
            maplePlusActive: {type: 'boolean'},
            maplePlusPlanId: {type: ['string', 'null']},
            maplePlusExpiresAtIso: {type: ['string', 'null']},
            betaAccess: {type: 'boolean'},
            shardsBalance: {type: 'integer'},
            pendingShardsBalance: {type: 'integer'},
            mapleIcon: {$ref: '#/components/schemas/MapleIconPresentation'},
            equippedBadgeId: {type: ['string', 'null']},
            equippedBadge: {oneOf: [{$ref: '#/components/schemas/PlayerBadge'}, {type: 'null'}]},
            badges: {type: 'array', items: {$ref: '#/components/schemas/PlayerBadge'}},
            cosmetics: {type: 'array', items: {$ref: '#/components/schemas/LauncherCosmeticItem'}},
            syncedSettings: {
              oneOf: [{$ref: '#/components/schemas/LauncherSyncedSettings'}, {type: 'null'}],
            },
            optionalMapleAccount: {type: 'object', additionalProperties: true},
            syncedAt: {type: 'string', format: 'date-time'},
            message: {type: ['string', 'null']},
          },
        },
        SocialPlayerCard: {
          type: 'object',
          required: ['minecraftUuid', 'username', 'skinUrl', 'skinVariant', 'mapleVerified', 'rank', 'primaryRole', 'mapleIcon', 'maplePlusActive', 'equippedBadgeId', 'equippedBadge'],
          properties: {
            minecraftUuid: {type: 'string', pattern: '^[0-9a-f]{32}$'},
            username: {type: 'string'},
            skinUrl: {type: 'string', format: 'uri'},
            skinVariant: {type: 'string', enum: ['classic', 'slim']},
            mapleVerified: {type: 'boolean', const: true},
            rank: {type: 'string'},
            primaryRole: {type: 'object', additionalProperties: true},
            mapleIcon: {$ref: '#/components/schemas/MapleIconPresentation'},
            maplePlusActive: {type: 'boolean'},
            equippedBadgeId: {type: ['string', 'null']},
            equippedBadge: {oneOf: [{$ref: '#/components/schemas/PlayerBadge'}, {type: 'null'}]},
          },
        },
        SocialPrivacySettings: {
          type: 'object',
          required: ['minecraftUuid', 'friendRequestsPolicy', 'presencePolicy', 'dmPolicy', 'updatedAtIso'],
          properties: {
            minecraftUuid: {type: 'string', pattern: '^[0-9a-f]{32}$'},
            friendRequestsPolicy: {type: 'string', enum: ['everyone', 'friends_of_friends', 'nobody']},
            presencePolicy: {type: 'string', enum: ['everyone', 'friends', 'nobody']},
            dmPolicy: {type: 'string', enum: ['everyone', 'friends', 'nobody']},
            updatedAtIso: {type: ['string', 'null'], format: 'date-time'},
          },
        },
        SocialPresence: {
          type: 'object',
          required: ['minecraftUuid', 'status', 'clientSurface', 'serverAddress', 'lastSeenAtIso', 'expiresAtIso', 'hidden'],
          properties: {
            minecraftUuid: {type: 'string', pattern: '^[0-9a-f]{32}$'},
            status: {type: 'string', enum: ['online', 'away', 'offline']},
            clientSurface: {type: ['string', 'null'], enum: ['launcher', 'mod', 'web', null]},
            serverAddress: {type: ['string', 'null']},
            lastSeenAtIso: {type: ['string', 'null'], format: 'date-time'},
            expiresAtIso: {type: ['string', 'null'], format: 'date-time'},
            hidden: {type: 'boolean'},
          },
        },
        SocialFriend: {
          type: 'object',
          required: ['friendshipId', 'sinceIso', 'player', 'presence'],
          properties: {
            friendshipId: {type: 'string'},
            sinceIso: {type: 'string', format: 'date-time'},
            player: {$ref: '#/components/schemas/SocialPlayerCard'},
            presence: {$ref: '#/components/schemas/SocialPresence'},
          },
        },
        SocialFriendRequest: {
          type: 'object',
          required: ['id', 'direction', 'status', 'senderUuid', 'recipientUuid', 'createdAtIso', 'updatedAtIso', 'respondedAtIso', 'player'],
          properties: {
            id: {type: 'string'},
            direction: {type: 'string', enum: ['incoming', 'outgoing']},
            status: {type: 'string', enum: ['pending', 'accepted', 'rejected', 'cancelled']},
            senderUuid: {type: 'string', pattern: '^[0-9a-f]{32}$'},
            recipientUuid: {type: 'string', pattern: '^[0-9a-f]{32}$'},
            createdAtIso: {type: 'string', format: 'date-time'},
            updatedAtIso: {type: 'string', format: 'date-time'},
            respondedAtIso: {type: ['string', 'null'], format: 'date-time'},
            player: {$ref: '#/components/schemas/SocialPlayerCard'},
          },
        },
        DmMessage: {
          type: 'object',
          required: ['id', 'conversationId', 'senderUuid', 'recipientUuid', 'body', 'clientNonce', 'createdAtIso', 'editedAtIso', 'deletedAtIso'],
          properties: {
            id: {type: 'string'},
            conversationId: {type: 'string'},
            senderUuid: {type: 'string', pattern: '^[0-9a-f]{32}$'},
            recipientUuid: {type: 'string', pattern: '^[0-9a-f]{32}$'},
            body: {type: 'string'},
            clientNonce: {type: ['string', 'null']},
            createdAtIso: {type: 'string', format: 'date-time'},
            editedAtIso: {type: ['string', 'null'], format: 'date-time'},
            deletedAtIso: {type: ['string', 'null'], format: 'date-time'},
          },
        },
        DmConversation: {
          type: 'object',
          required: ['id', 'peerUuid', 'peer', 'peerPresence', 'lastMessageId', 'lastMessagePreview', 'lastMessageAtIso', 'unreadCount', 'canSendDirectMessage', 'createdAtIso', 'updatedAtIso'],
          properties: {
            id: {type: 'string'},
            peerUuid: {type: 'string', pattern: '^[0-9a-f]{32}$'},
            peer: {$ref: '#/components/schemas/SocialPlayerCard'},
            peerPresence: {$ref: '#/components/schemas/SocialPresence'},
            lastMessageId: {type: ['string', 'null']},
            lastMessagePreview: {type: ['string', 'null']},
            lastMessageAtIso: {type: ['string', 'null'], format: 'date-time'},
            unreadCount: {type: 'integer'},
            lastReadMessageId: {type: ['string', 'null']},
            lastReadAtIso: {type: ['string', 'null'], format: 'date-time'},
            canSendDirectMessage: {type: 'boolean'},
            dmDisabledReason: {type: ['string', 'null']},
            createdAtIso: {type: 'string', format: 'date-time'},
            updatedAtIso: {type: 'string', format: 'date-time'},
          },
        },
        SocialReport: {
          type: 'object',
          required: ['id', 'reporterUuid', 'reportedUuid', 'category', 'reason', 'status', 'createdAtIso', 'updatedAtIso'],
          properties: {
            id: {type: 'string'},
            reporterUuid: {type: 'string'},
            reporterUsername: {type: ['string', 'null']},
            reportedUuid: {type: 'string'},
            reportedUsername: {type: ['string', 'null']},
            category: {type: 'string', enum: ['spam', 'harassment', 'impersonation', 'scam', 'inappropriate_content', 'other']},
            reason: {type: 'string'},
            conversationId: {type: ['string', 'null']},
            messageId: {type: ['string', 'null']},
            messageExcerpt: {type: ['string', 'null']},
            status: {type: 'string', enum: ['open', 'reviewing', 'resolved', 'dismissed']},
            reviewedByUserId: {type: ['string', 'null']},
            reviewNote: {type: ['string', 'null']},
            createdAtIso: {type: 'string', format: 'date-time'},
            updatedAtIso: {type: 'string', format: 'date-time'},
            resolvedAtIso: {type: ['string', 'null'], format: 'date-time'},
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
        UninstallFeedbackSubmission: {
          type: 'object',
          properties: {
            reasons: {
              type: 'array',
              items: {
                type: 'string',
                enum: [
                  'performance_issues',
                  'bugs_or_crashes',
                  'installation_or_update_problems',
                  'ui_design_problems',
                  'missing_features',
                  'social_features_not_working',
                  'compatibility_problems',
                  'found_another_client',
                  'other',
                ],
              },
            },
            details: {type: ['string', 'null'], maxLength: 1500},
            skipped: {type: 'boolean', default: false},
            clientVersion: {type: ['string', 'null'], maxLength: 40},
            launcherVersion: {type: ['string', 'null'], maxLength: 40},
            osPlatform: {type: ['string', 'null'], maxLength: 32},
            source: {type: 'string', enum: ['uninstaller', 'launcher', 'web'], default: 'web'},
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
      '/api/v1/client/openapi.json': {
        get: {
          tags: ['Client Launcher & Mod'],
          summary: 'OpenAPI 3.1 Specification (Client namespace alias)',
          responses: {'200': {description: 'OpenAPI 3.1 JSON document'}},
        },
      },
      '/api/v1/client/auth/exchange': {
        post: {
          tags: ['Client Auth'],
          summary: 'Exchange Minecraft Services access token for Launcher session',
          description:
            'Verifies Mojang profile and Java Edition ownership server-side. Never trusts client-submitted UUIDs and does not require a completed Maple Account.',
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
            '401': errorResponse('Invalid Minecraft access token'),
            '403': errorResponse('Account does not own Minecraft Java Edition or linked Maple Account restricted'),
            '429': errorResponse('Rate limit exceeded'),
          },
        },
      },
      '/api/v1/client/auth/pkce/authorize': {
        post: {
          tags: ['Client Auth'],
          summary: 'Issue single-use PKCE authorization code from authenticated browser Maple session',
          description: 'Invoked after explicit user consent on website route /auth/launcher-handoff.',
          security: [{CookieAuth: []}],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['codeChallenge', 'redirectUri'],
                  properties: {
                    codeChallenge: {type: 'string', pattern: '^[A-Za-z0-9_-]{43,128}$'},
                    codeChallengeMethod: {type: 'string', enum: ['S256'], default: 'S256'},
                    redirectUri: {type: 'string', example: 'http://127.0.0.1:42915/callback'},
                    deviceLabel: {type: 'string', maxLength: 80},
                  },
                },
              },
            },
          },
          responses: {
            '201': {
              description: 'Single-use authorization code issued (5 minute TTL)',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['code', 'expiresAtIso', 'redirectUri', 'minecraftUuid', 'username'],
                    properties: {
                      code: {type: 'string', example: 'mpl_pk_...'},
                      expiresAtIso: {type: 'string', format: 'date-time'},
                      redirectUri: {type: 'string'},
                      minecraftUuid: {type: 'string'},
                      username: {type: 'string'},
                    },
                  },
                },
              },
            },
            '400': errorResponse('Invalid PKCE method, challenge, or redirectUri'),
            '401': errorResponse('Website session required'),
            '403': errorResponse('Minecraft verification required or account restricted'),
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
                    deviceLabel: {type: 'string', maxLength: 80},
                  },
                },
              },
            },
          },
          responses: {
            '200': {description: 'PKCE exchanged for Launcher tokens', content: {'application/json': {schema: {$ref: '#/components/schemas/AuthExchangeResponse'}}}},
            '400': errorResponse('Malformed PKCE exchange request'),
            '401': errorResponse('Invalid, expired, mismatched, or already-used PKCE code'),
            '403': errorResponse('Linked Maple Account restricted'),
          },
        },
      },
      '/api/v1/client/auth/refresh': {
        post: {
          tags: ['Client Auth'],
          summary: 'Rotate Launcher refresh token',
          description:
            'Rotates refresh token on every call; reusing an already-rotated refresh token revokes the entire session family and returns 401 REFRESH_TOKEN_REUSE_DETECTED.',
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
            '401': errorResponse('Invalid, expired, or reused refresh token'),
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
            '401': errorResponse('Launcher session required'),
            '403': errorResponse('Requires full Launcher token scope'),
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
          responses: {
            '200': {description: 'Revoked session count returned'},
            '400': errorResponse('Bearer token or refreshToken required'),
          },
        },
      },
      '/api/v1/client/auth/sessions': {
        get: {
          tags: ['Client Auth'],
          summary: 'List active Launcher and Mod sessions for the authenticated Minecraft UUID',
          security: [{BearerAuth: []}],
          responses: {
            '200': {description: 'List of active sessions'},
            '401': errorResponse('Authentication required'),
          },
        },
      },
      '/api/v1/client/auth/sessions/{sessionId}': {
        delete: {
          tags: ['Client Auth'],
          summary: 'Revoke a specific Launcher or Mod session by ID',
          security: [{BearerAuth: []}],
          parameters: [{name: 'sessionId', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Session revoked'},
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Requires full Launcher token scope'),
            '404': errorResponse('Session not found'),
          },
        },
      },
      '/api/v1/client/identity': {
        get: {
          tags: ['Client Player & Entitlements'],
          summary: 'Return verified identity and token scopes for Launcher or Mod',
          security: [{BearerAuth: []}],
          responses: {
            '200': {description: 'Verified Minecraft UUID, username, tokenScope, scopes, and optional Maple Account metadata'},
            '401': errorResponse('Authentication required'),
          },
        },
      },
      '/api/v1/client/player': {
        get: {
          tags: ['Client Player & Entitlements'],
          summary: 'Authoritative owner player summary (entitlements, Maple+, cosmetics, badges, settings)',
          security: [{BearerAuth: []}],
          responses: {
            '200': {description: 'Full authoritative owner snapshot, entitlement summary, and hasActivePunishments flag'},
            '401': errorResponse('Authentication required'),
          },
        },
      },
      '/api/v1/client/entitlements': {
        get: {
          tags: ['Client Player & Entitlements'],
          summary: 'Unified entitlement ledger and computed player entitlement state',
          security: [{BearerAuth: []}],
          responses: {
            '200': {description: 'Entitlement ledger rows + computed summary'},
            '401': errorResponse('Authentication required'),
          },
        },
      },
      '/api/v1/client/maple-plus': {
        get: {
          tags: ['Client Player & Entitlements'],
          summary: 'Computed Maple+ subscription status, expiration, sources, and benefits',
          security: [{BearerAuth: []}],
          responses: {
            '200': {description: 'Maple+ status', content: {'application/json': {schema: {$ref: '#/components/schemas/MaplePlusComputed'}}}},
            '401': errorResponse('Authentication required'),
          },
        },
      },
      '/api/v1/client/cosmetics': {
        get: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Published 3D cosmetic catalog, bundles, asset delivery metadata, and (when authenticated) owned/equipped cosmetics',
          security: [{BearerAuth: []}, {}],
          responses: {
            '200': {
              description: 'Cosmetic catalog, active bundles, assetDelivery metadata, and optional player inventory',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['authenticated', 'assetDelivery', 'catalog', 'bundles'],
                    properties: {
                      authenticated: {type: 'boolean'},
                      minecraftUuid: {type: 'string'},
                      assetDelivery: {$ref: '#/components/schemas/AssetDeliveryDescriptor'},
                      catalog: {type: 'array', items: {$ref: '#/components/schemas/StoreCosmetic'}},
                      bundles: {type: 'array', items: {$ref: '#/components/schemas/CosmeticBundle'}},
                      ownedCosmetics: {type: 'array', items: {$ref: '#/components/schemas/LauncherCosmeticItem'}},
                      equippedCosmetics: {type: 'array', items: {$ref: '#/components/schemas/LauncherCosmeticItem'}},
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/api/v1/client/cosmetics/{id}/model': {
        get: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Download Blockbench .bbmodel 3D geometry JSON with SHA-256 verification and ETag caching',
          description:
            'Published cosmetics are readable publicly for in-game rendering and store previews. Unpublished cosmetics require staff privileges or verified ownership (`401` / `403 ASSET_OWNERSHIP_REQUIRED`) and emit `Cache-Control: private, no-store`.',
          security: [{}, {BearerAuth: []}, {CookieAuth: []}],
          parameters: [
            {name: 'id', in: 'path', required: true, schema: {type: 'string'}, description: 'Cosmetic id or slug'},
            {name: 'v', in: 'query', required: false, schema: {type: 'string'}, description: 'Asset version hash for immutable caching'},
          ],
          responses: {
            '200': {
              description: 'Canonical .bbmodel JSON payload with X-Maple-Asset-Sha256 and ETag headers',
              content: {'application/json': {schema: {type: 'object', additionalProperties: true}}},
            },
            '304': {description: 'Not Modified'},
            '401': errorResponse('Authentication required for unpublished cosmetic asset'),
            '403': errorResponse('Cosmetic ownership verification required'),
            '404': errorResponse('Cosmetic 3D model not found'),
          },
        },
      },
      '/api/v1/client/cosmetics/{id}/package': {
        get: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Read the validated, immutable runtime package for a published cosmetic',
          security: [{BearerAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Versioned runtime package and package SHA-256'},
            '404': errorResponse('Published runtime package not found'),
          },
        },
      },
      '/api/v1/client/cosmetics/{id}/package/{packageVersion}/assets/{assetId}': {
        get: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Read an immutable R2 asset referenced by a published runtime package version',
          security: [{BearerAuth: []}],
          parameters: [
            {name: 'id', in: 'path', required: true, schema: {type: 'string'}},
            {name: 'packageVersion', in: 'path', required: true, schema: {type: 'string', pattern: '^sha256:[a-f0-9]{64}$'}},
            {name: 'assetId', in: 'path', required: true, schema: {type: 'string', pattern: '^r2obj_[a-f0-9]{20}$'}},
          ],
          responses: {
            '200': {description: 'SHA-256 verified immutable runtime asset'},
            '304': {description: 'Not modified'},
            '404': errorResponse('Asset is not referenced by this published package version'),
            '502': errorResponse('Asset failed integrity verification'),
            '503': errorResponse('R2 storage is unavailable'),
          },
        },
      },
      '/api/v1/client/cosmetics/{id}/claim': {
        post: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Claim an available free cosmetic for the authenticated launcher Minecraft identity',
          security: [{BearerAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          requestBody: {
            required: false,
            content: {
              'application/json': {
                schema: {type: 'object', properties: {campaignId: {type: 'string'}}},
              },
            },
          },
          responses: {
            '200': {description: 'Cosmetic claimed; updated owned inventory is returned'},
            '401': errorResponse('A linked Maple account is required'),
            '403': errorResponse('Launcher authorization or scope is invalid'),
            '404': errorResponse('Cosmetic not found or not claimable'),
            '409': errorResponse('Claim limit or eligibility restriction'),
          },
        },
      },
      '/api/v1/client/cosmetics/{id}/textures/{textureIndex}': {
        get: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Download cosmetic 3D texture image by index with SHA-256 verification and ETag caching',
          security: [{}, {BearerAuth: []}, {CookieAuth: []}],
          parameters: [
            {name: 'id', in: 'path', required: true, schema: {type: 'string'}},
            {name: 'textureIndex', in: 'path', required: true, schema: {type: 'integer', minimum: 0}},
            {name: 'v', in: 'query', required: false, schema: {type: 'string'}},
          ],
          responses: {
            '200': {
              description: 'Binary texture image (PNG/WebP/JPEG/GIF) with X-Maple-Asset-Sha256 and ETag headers',
              content: {'image/png': {schema: {type: 'string', format: 'binary'}}},
            },
            '304': {description: 'Not Modified'},
            '400': errorResponse('Invalid textureIndex'),
            '401': errorResponse('Authentication required for unpublished cosmetic texture'),
            '403': errorResponse('Cosmetic ownership verification required'),
            '404': errorResponse('Cosmetic or texture index not found'),
          },
        },
      },
      '/api/v1/client/cosmetics/{id}/preview': {
        get: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Download custom cosmetic preview thumbnail image with ETag and SHA-256 verification headers',
          security: [{BearerAuth: []}, {CookieAuth: []}, {}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Binary image stream (PNG/WebP/JPEG)'},
            '304': {description: 'Not Modified'},
            '401': errorResponse('Authentication required for unpublished cosmetic preview'),
            '403': errorResponse('Cosmetic ownership verification required'),
            '404': errorResponse('Cosmetic preview not found'),
          },
        },
      },
      '/api/v1/client/cosmetics/{id}/thumbnail': {
        get: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Download lightweight static cosmetic thumbnail image (R2-backed with DB fallback)',
          security: [{BearerAuth: []}, {CookieAuth: []}, {}],
          parameters: [
            {name: 'id', in: 'path', required: true, schema: {type: 'string'}},
            {name: 'v', in: 'query', required: false, schema: {type: 'string'}},
            {name: 'redirect', in: 'query', required: false, schema: {type: 'string'}},
          ],
          responses: {
            '200': {description: 'Binary image stream (PNG/WebP/JPEG)'},
            '302': {description: 'Redirect to immutable R2 CDN asset URL when redirect=1'},
            '304': {description: 'Not Modified'},
            '401': errorResponse('Authentication required for unpublished cosmetic thumbnail'),
            '403': errorResponse('Cosmetic ownership verification required'),
            '404': errorResponse('Cosmetic thumbnail not found'),
          },
        },
      },
      '/api/v1/client/cosmetics/{id}/sprite': {
        get: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Download animated cosmetic sprite sheet lazily on demand (R2-backed with DB fallback)',
          security: [{BearerAuth: []}, {CookieAuth: []}, {}],
          parameters: [
            {name: 'id', in: 'path', required: true, schema: {type: 'string'}},
            {name: 'v', in: 'query', required: false, schema: {type: 'string'}},
            {name: 'redirect', in: 'query', required: false, schema: {type: 'string'}},
          ],
          responses: {
            '200': {description: 'Binary sprite sheet image stream (PNG/GIF/WebP)'},
            '302': {description: 'Redirect to immutable R2 CDN asset URL when redirect=1'},
            '304': {description: 'Not Modified'},
            '401': errorResponse('Authentication required for unpublished cosmetic sprite'),
            '403': errorResponse('Cosmetic ownership verification required'),
            '404': errorResponse('Cosmetic animation sprite not found'),
          },
        },
      },
      '/api/v1/client/cosmetics/refresh': {
        post: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Recompute and return authoritative cosmetic inventory',
          security: [{BearerAuth: []}],
          responses: {
            '200': {description: 'Refreshed cosmetic inventory'},
            '401': errorResponse('Authentication required'),
          },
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
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Cosmetic not owned or insufficient token scope'),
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
          responses: {
            '200': {description: 'Equipped cosmetics replaced'},
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Cosmetic not owned or insufficient token scope'),
          },
        },
      },
      '/api/v1/client/badges/{id}/image': {
        get: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Download custom-uploaded raster image for a published Player Badge with ETag caching',
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Binary badge image (PNG/WebP/JPEG/GIF) with X-Content-Type-Options: nosniff and ETag'},
            '304': {description: 'Not Modified'},
            '404': errorResponse('Published badge image not found'),
          },
        },
      },
      '/api/v1/badges/{id}/image': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Download custom-uploaded raster image for a Player Badge (drafts require signed-in Staff session)',
          security: [{}, {CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Binary badge image (PNG/WebP/JPEG/GIF) with X-Content-Type-Options: nosniff and ETag'},
            '304': {description: 'Not Modified'},
            '404': errorResponse('Badge image not found'),
          },
        },
      },
      '/api/v1/client/badges': {
        get: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Published Maple badge catalog, purchasable badge subset, and (when authenticated) resolved player badges',
          security: [{BearerAuth: []}, {}],
          responses: {
            '200': {
              description: 'Badge catalog, purchasableBadges, and optional playerBadges',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['authenticated', 'catalog', 'purchasableBadges'],
                    properties: {
                      authenticated: {type: 'boolean'},
                      minecraftUuid: {type: 'string'},
                      catalog: {type: 'array', items: {$ref: '#/components/schemas/BadgeCatalogItem'}},
                      purchasableBadges: {type: 'array', items: {$ref: '#/components/schemas/BadgeCatalogItem'}},
                      equippedBadge: {oneOf: [{$ref: '#/components/schemas/PlayerBadge'}, {type: 'null'}]},
                      playerBadges: {type: 'array', items: {$ref: '#/components/schemas/PlayerBadge'}},
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/api/v1/client/badges/equipped': {
        get: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Fetch the currently equipped Player Badge and owned badge list for the authenticated Minecraft UUID',
          security: [{BearerAuth: []}],
          responses: {
            '200': {description: 'Equipped badge state'},
            '401': errorResponse('Authentication required'),
          },
        },
        patch: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Equip a single owned badge ({ badgeId }) or clear active badge ({ badgeId: null })',
          security: [{BearerAuth: []}],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {badgeId: {type: ['string', 'null']}},
                },
              },
            },
          },
          responses: {
            '200': {description: 'Equipped badge updated (includes badgeId, equippedBadgeId, equippedBadge, badges, snapshot, account)'},
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Badge not owned or insufficient token scope'),
          },
        },
      },
      '/api/v1/client/badges/equip': {
        post: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Atomically equip a single owned badge (unequipping any previously equipped badge)',
          security: [{BearerAuth: []}],
          responses: {
            '200': {description: 'Equipped badge updated'},
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Badge not owned or insufficient token scope'),
          },
        },
        patch: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Atomically equip a single owned badge (PATCH alias)',
          security: [{BearerAuth: []}],
          responses: {
            '200': {description: 'Equipped badge updated'},
            '401': errorResponse('Authentication required'),
          },
        },
        put: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Atomically equip a single owned badge (PUT alias)',
          security: [{BearerAuth: []}],
          responses: {
            '200': {description: 'Equipped badge updated'},
            '401': errorResponse('Authentication required'),
          },
        },
      },
      '/api/v1/client/badges/unequip': {
        post: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Unequip active badge so no profile badge is currently equipped',
          security: [{BearerAuth: []}],
          responses: {
            '200': {description: 'Badge unequipped'},
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Requires full Launcher token scope'),
          },
        },
      },
      '/api/v1/client/partners': {
        get: {
          tags: ['Client Launcher & Mod'],
          summary: 'List published Maple partner servers and active time-limited badge campaigns',
          security: [{BearerAuth: []}],
          responses: {
            '200': {description: 'Partner servers list'},
            '401': errorResponse('Authentication required'),
          },
        },
      },
      '/api/v1/client/servers/partners': {
        get: {
          tags: ['Client Launcher & Mod'],
          summary: 'List published Maple partner servers, and the banners of other servers, with optional Launcher/Mod Bearer authentication and ETag support',
          security: [{}, {BearerAuth: []}],
          responses: {
            '200': {
              description:
                'servers: published partners, with bannerUrl when they have a banner. banners: {address, bannerUrl} of servers that have a banner but are not partners. playerProgress when authenticated.',
            },
            '304': {description: 'Not Modified'},
          },
        },
      },
      '/api/v1/client/dashboard': {
        get: {
          tags: ['Client Launcher & Mod'],
          summary: 'Partners, news (active announcements) and store button for the dashboard in the game',
          responses: {'200': {description: 'Dashboard document, schema 1'}},
        },
      },
      '/api/v1/client/partners/progress': {
        get: {
          tags: ['Client Launcher & Mod'],
          summary: 'Partner server statistics and badge campaign progress for the authenticated Minecraft UUID',
          security: [{BearerAuth: []}],
          responses: {
            '200': {description: 'Partner servers and player campaign progress'},
            '401': errorResponse('Authentication required'),
          },
        },
      },
      '/api/v1/client/launcher/config': {
        get: {
          tags: ['Client Launcher & Mod'],
          summary: 'Public Launcher bootstrap config, supported MC versions, asset delivery metadata, announcements, and feature flags',
          responses: {'200': {description: 'Launcher configuration with ETag caching'}},
        },
      },
      '/api/v1/client/mod/bootstrap': {
        get: {
          tags: ['Client Launcher & Mod'],
          summary: 'Compact Mod startup payload (identity, active badges, Maple+, equipped cosmetics with 3D asset metadata, feature flags)',
          security: [{BearerAuth: []}],
          responses: {
            '200': {description: 'Mod bootstrap payload'},
            '401': errorResponse('Authentication required'),
            '404': errorResponse('Player record not found'),
          },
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
          responses: {
            '200': {
              description:
                'Verified UUIDs and public mod rendering metadata. With a Bearer token also `activeUuids`: the players among them who are in game with Maple Client now. Only those may get the Maple leaf.',
            },
            '400': errorResponse('uuids array is required'),
            '401': errorResponse('Valid Launcher or Mod Bearer token required'),
          },
        },
      },
      '/api/v1/client/mod/presence': {
        post: {
          tags: ['Client Launcher & Mod'],
          summary: 'Report that the player of this Mod token is in game with Maple Client (repeat every 40 seconds, expires after 100)',
          security: [{BearerAuth: []}],
          requestBody: presenceSessionBody,
          responses: {
            '200': {description: '`{ok, expiresAtIso, heartbeatSeconds}`'},
            '400': errorResponse('sessionId must be 32 lowercase hexadecimal characters'),
            '401': errorResponse('Authentication required'),
            '403': errorResponse('A Mod token is required'),
          },
        },
      },
      '/api/v1/client/mod/presence/end': {
        post: {
          tags: ['Client Launcher & Mod'],
          summary: 'End the presence of one game session, when the game closes or the player hides it',
          security: [{BearerAuth: []}],
          requestBody: presenceSessionBody,
          responses: {
            '200': {description: '`{ok}`'},
            '400': errorResponse('sessionId must be 32 lowercase hexadecimal characters'),
            '401': errorResponse('Authentication required'),
            '403': errorResponse('A Mod token is required'),
          },
        },
      },
      '/api/v1/client/playtime/sessions': {
        post: {
          tags: ['Client Launcher & Mod'],
          summary: 'Report the state of up to 25 play sessions of the token\'s player (safe to repeat)',
          security: [{BearerAuth: []}],
          responses: {
            '200': {description: '`{ok, accepted, rejected, reportSeconds}`'},
            '400': errorResponse('sentAtMs and 1 to 25 sessions are required'),
            '401': errorResponse('Authentication required'),
            '403': errorResponse('A full Launcher token is required'),
          },
        },
      },
      '/api/v1/client/playtime': {
        get: {
          tags: ['Client Launcher & Mod'],
          summary: 'Playtime of the token\'s player: totals, versions, days and recent sessions',
          security: [{BearerAuth: []}],
          responses: {'200': {description: '`{playtime}`'}, '401': errorResponse('Authentication required')},
        },
        delete: {
          tags: ['Client Launcher & Mod'],
          summary: 'Delete the playtime of the token\'s player',
          security: [{BearerAuth: []}],
          responses: {'200': {description: '`{ok}`'}, '401': errorResponse('Authentication required')},
        },
      },
      '/api/v1/players/{uuidOrUsername}/profile': {get: publicProfileOperation},
      '/api/v1/client/players/{uuidOrUsername}/profile': {get: publicProfileOperation},
      '/api/v1/launcher/auth/exchange': {
        post: {
          tags: ['Client Auth'],
          summary: 'Compatible alias for /api/v1/client/auth/exchange',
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
            '400': errorResponse('Missing Minecraft Services access token'),
            '401': errorResponse('Invalid Minecraft access token'),
            '403': errorResponse('Minecraft Java ownership required or account restricted'),
          },
        },
      },
      '/api/v1/launcher/auth/refresh': {
        post: {
          tags: ['Client Auth'],
          summary: 'Compatible alias for /api/v1/client/auth/refresh',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {type: 'object', required: ['refreshToken'], properties: {refreshToken: {type: 'string'}}},
              },
            },
          },
          responses: {
            '200': {description: 'Launcher session refreshed', content: {'application/json': {schema: {$ref: '#/components/schemas/AuthExchangeResponse'}}}},
            '400': errorResponse('refreshToken is required'),
            '401': errorResponse('Invalid, expired, or reused refresh token'),
          },
        },
      },
      '/api/v1/launcher/auth/revoke': {
        post: {
          tags: ['Client Auth'],
          summary: 'Revoke Launcher session or entire UUID session family',
          security: [{BearerAuth: []}, {}],
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    refreshToken: {type: 'string'},
                    revokeAll: {type: 'boolean'},
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Revocation summary',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['ok', 'revokedCount'],
                    properties: {ok: {type: 'boolean'}, revokedCount: {type: 'integer'}},
                  },
                },
              },
            },
            '400': errorResponse('Bearer token or refreshToken is required'),
          },
        },
      },
      '/api/v1/launcher/auth/mod-token': {
        post: {
          tags: ['Client Auth'],
          summary: 'Mint read-only Mod token from Launcher session',
          security: [{BearerAuth: []}],
          requestBody: {
            content: {
              'application/json': {
                schema: {type: 'object', properties: {deviceLabel: {type: 'string', maxLength: 80}}},
              },
            },
          },
          responses: {
            '200': {description: 'Mod token minted (mpl_md_*, scope: mod:read)'},
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Requires full Launcher token scope'),
          },
        },
      },
      '/api/v1/launcher/auth/discord-link-url': {
        get: {
          tags: ['Client Player & Entitlements'],
          summary: 'Resolve Discord linking destination URL for the signed-in Launcher session',
          description:
            'Requires a full Launcher session (`mpl_la_*`) already linked to a Maple Account. Returns `409 MAPLE_ACCOUNT_LINK_REQUIRED` when no Maple Account is linked to the Minecraft UUID.',
          security: [{BearerAuth: []}],
          responses: {
            '200': {
              description: 'Website connection URL for Discord linking',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['linkedMapleAccount', 'mapleAccountCompleted', 'authorizeUrl', 'url'],
                    properties: {
                      linkedMapleAccount: {type: 'boolean', const: true},
                      mapleAccountCompleted: {type: 'boolean'},
                      authorizeUrl: {type: 'string', format: 'uri'},
                      url: {type: 'string', format: 'uri'},
                    },
                  },
                },
              },
            },
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Requires full Launcher token scope'),
            '409': {
              description: 'Minecraft UUID is not linked to a Maple Account yet',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['linkedMapleAccount', 'code', 'status', 'websiteUrl', 'error'],
                    properties: {
                      linkedMapleAccount: {type: 'boolean', const: false},
                      code: {type: 'string', example: 'MAPLE_ACCOUNT_LINK_REQUIRED'},
                      status: {type: 'integer', example: 409},
                      websiteUrl: {type: 'string', format: 'uri'},
                      error: {type: 'string'},
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/api/v1/launcher/me': {
        get: {
          tags: ['Client Player & Entitlements'],
          summary: 'Current Launcher/Mod owner snapshot',
          security: [{BearerAuth: []}],
          responses: {
            '200': {
              description: 'Snapshot envelope',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['account', 'snapshot'],
                    properties: {
                      account: {$ref: '#/components/schemas/LauncherSnapshot'},
                      snapshot: {$ref: '#/components/schemas/LauncherSnapshot'},
                    },
                  },
                },
              },
            },
            '401': errorResponse('Authentication required'),
            '404': errorResponse('Launcher entitlement profile not found'),
          },
        },
      },
      '/api/v1/launcher/transactions': {
        get: {
          tags: ['Client Player & Entitlements'],
          summary: 'Read Maple Shards ledger entries and PII-scrubbed payment history for the authenticated Minecraft UUID',
          security: [{BearerAuth: []}],
          responses: {
            '200': {
              description: 'Ledger transactions and PII-scrubbed payment records',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['transactions', 'payments'],
                    properties: {
                      transactions: {
                        type: 'array',
                        items: {
                          type: 'object',
                          required: ['id', 'amount', 'reason', 'createdAt', 'entryType', 'balanceAfter', 'referenceId'],
                          properties: {
                            id: {type: 'string'},
                            amount: {type: 'integer'},
                            reason: {type: 'string'},
                            createdAt: {type: 'string', format: 'date-time'},
                            entryType: {type: 'string'},
                            balanceAfter: {type: 'integer'},
                            referenceId: {type: 'string'},
                          },
                        },
                      },
                      payments: {type: 'array', items: {type: 'object', additionalProperties: true}},
                    },
                  },
                },
              },
            },
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Requires full Launcher token scope'),
          },
        },
      },
      '/api/v1/launcher/settings': {
        get: {
          tags: ['Client Player & Entitlements'],
          summary: 'Read synced launcher preferences for the authenticated Minecraft UUID',
          security: [{BearerAuth: []}],
          responses: {
            '200': {
              description: 'Synced launcher settings',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['settings'],
                    properties: {settings: {$ref: '#/components/schemas/LauncherSyncedSettings'}},
                  },
                },
              },
            },
            '401': errorResponse('Authentication required'),
            '404': errorResponse('Launcher entitlement profile not found'),
          },
        },
        put: {
          tags: ['Client Player & Entitlements'],
          summary: 'Update synced launcher preferences (Launcher scope required)',
          security: [{BearerAuth: []}],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    reduceMotion: {type: ['boolean', 'null']},
                    performancePackChoice: {type: ['string', 'null'], maxLength: 64},
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Updated settings and refreshed snapshot',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['ok', 'settings', 'account', 'snapshot'],
                    properties: {
                      ok: {type: 'boolean'},
                      settings: {$ref: '#/components/schemas/LauncherSyncedSettings'},
                      account: {$ref: '#/components/schemas/LauncherSnapshot'},
                      snapshot: {$ref: '#/components/schemas/LauncherSnapshot'},
                    },
                  },
                },
              },
            },
            '400': errorResponse('Invalid Minecraft UUID or payload'),
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Requires full Launcher token scope'),
          },
        },
      },
      '/api/v1/launcher/cosmetics/equip': {
        post: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Equip or unequip an owned cosmetic (Launcher scope required)',
          security: [{BearerAuth: []}],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['cosmeticId'],
                  properties: {cosmeticId: {type: 'string'}, equipped: {type: 'boolean', default: true}},
                },
              },
            },
          },
          responses: {
            '200': {description: 'Cosmetic equip state updated and snapshot returned'},
            '400': errorResponse('cosmeticId is required'),
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Requires full Launcher token scope or ownership'),
            '404': errorResponse('Cosmetic not owned'),
          },
        },
        patch: {
          tags: ['Client Cosmetics & Badges'],
          summary: 'Equip or unequip an owned cosmetic (PATCH alias, Launcher scope required)',
          security: [{BearerAuth: []}],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['cosmeticId'],
                  properties: {cosmeticId: {type: 'string'}, equipped: {type: 'boolean', default: true}},
                },
              },
            },
          },
          responses: {
            '200': {description: 'Cosmetic equip state updated and snapshot returned'},
            '400': errorResponse('cosmeticId is required'),
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Requires full Launcher token scope or ownership'),
            '404': errorResponse('Cosmetic not owned'),
          },
        },
      },
      '/api/v1/launcher/punishments': {
        get: {
          tags: ['Client Player & Entitlements'],
          summary: 'Read UUID-scoped client/account punishments without PII (Launcher scope required)',
          security: [{BearerAuth: []}],
          responses: {
            '200': {
              description: 'Punishments list for the authenticated Minecraft UUID',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['minecraftUuid', 'punishments'],
                    properties: {
                      minecraftUuid: {type: 'string'},
                      punishments: {type: 'array', items: {type: 'object', additionalProperties: true}},
                    },
                  },
                },
              },
            },
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Requires full Launcher token scope'),
          },
        },
      },
      '/api/v1/mod/verified-players': {
        post: {
          tags: ['Client Launcher & Mod'],
          summary: 'Compatible alias for batch verified player lookup',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {type: 'object', required: ['uuids'], properties: {uuids: {type: 'array', maxItems: 50, items: {type: 'string'}}}},
              },
            },
          },
          responses: {
            '200': {description: 'Verified players map'},
            '400': errorResponse('uuids array is required'),
            '401': errorResponse('Valid launcher token or authenticated Maple session required'),
          },
        },
      },
      '/api/v1/features': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Public website section visibility and beta feature flags',
          responses: {'200': {description: 'Public feature state'}},
        },
      },
      '/api/v1/staff/features': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'List all website sections and beta feature flags for Staff panel',
          security: [{CookieAuth: []}],
          responses: {
            '200': {description: 'Feature flags list'},
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Staff authorization required'),
          },
        },
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Create a new website section or beta feature flag (Admin only)',
          security: [{CookieAuth: []}],
          responses: {
            '201': {description: 'Feature flag created'},
            '400': errorResponse('Validation failed'),
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Admin authorization required'),
          },
        },
      },
      '/api/v1/staff/features/bulk': {
        patch: {
          tags: ['Website & Store Authority'],
          summary: 'Bulk update website section visibility or beta toggles (Admin only)',
          security: [{CookieAuth: []}],
          responses: {
            '200': {description: 'Updated feature flags'},
            '400': errorResponse('Validation failed'),
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Admin authorization required'),
          },
        },
      },
      '/api/v1/staff/features/{key}': {
        patch: {
          tags: ['Website & Store Authority'],
          summary: 'Update a single website section or beta feature flag (Admin only)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'key', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Updated feature flag'},
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Admin authorization required'),
            '404': errorResponse('Feature flag not found'),
          },
        },
        delete: {
          tags: ['Website & Store Authority'],
          summary: 'Delete a non-protected website section or beta feature flag (Admin only)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'key', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Feature flag deleted'},
            '400': errorResponse('Built-in feature flag cannot be deleted'),
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Admin authorization required'),
            '404': errorResponse('Feature flag not found'),
          },
        },
      },
      '/api/v1/store/catalog': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Store catalog capabilities, Tebex products, cosmetic bundles, and purchasable badges',
          responses: {'200': {description: 'Catalog payload'}},
        },
      },
      '/api/v1/store/cosmetics': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Storefront published 3D cosmetics and active bundles',
          responses: {'200': {description: 'Cosmetics showcase payload'}},
        },
      },
      '/api/v1/store/cosmetics/{idOrSlug}': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Read one published cosmetic and its versioned asset metadata',
          parameters: [{name: 'idOrSlug', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Published cosmetic detail'}, '404': errorResponse('Cosmetic not found')},
        },
      },
      '/api/v1/store/cosmetics/{idOrSlug}/assets/model': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Download the published cosmetic model with ETag and SHA-256 verification',
          parameters: [{name: 'idOrSlug', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Model JSON'}, '304': {description: 'Not modified'}, '404': errorResponse('Model not found')},
        },
      },
      '/api/v1/store/cosmetics/{idOrSlug}/assets/preview': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Download the published cosmetic preview image',
          parameters: [{name: 'idOrSlug', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Preview image'}, '404': errorResponse('Preview not found')},
        },
      },
      '/api/v1/store/cosmetics/{idOrSlug}/assets/thumbnail': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Download the published cosmetic thumbnail image',
          parameters: [{name: 'idOrSlug', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Thumbnail image'}, '404': errorResponse('Thumbnail not found')},
        },
      },
      '/api/v1/store/cosmetics/{idOrSlug}/assets/sprite': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Download the published cosmetic animation sprite sheet',
          parameters: [{name: 'idOrSlug', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Animation sprite sheet'}, '404': errorResponse('Sprite sheet not found')},
        },
      },
      '/api/v1/store/cosmetics/{idOrSlug}/assets/textures/{textureIndex}': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Download one published cosmetic texture by index',
          parameters: [
            {name: 'idOrSlug', in: 'path', required: true, schema: {type: 'string'}},
            {name: 'textureIndex', in: 'path', required: true, schema: {type: 'integer', minimum: 0}},
          ],
          responses: {'200': {description: 'Cosmetic texture'}, '404': errorResponse('Texture not found')},
        },
      },
      '/api/v1/store/gift/recipient': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Resolve a verified gift recipient and current cosmetic ownership state',
          security: [{CookieAuth: []}],
          responses: {'200': {description: 'Recipient identity and ownership status'}, '401': errorResponse('Website session required')},
        },
      },
      '/api/v1/store/cosmetics/{id}/gift': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Gift a cosmetic to another verified Minecraft UUID using Maple Shards',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'201': {description: 'Gift delivered'}, '200': {description: 'Idempotent replay'}, '400': errorResponse('Gift request invalid'), '401': errorResponse('Website session required'), '409': errorResponse('Recipient already owns the cosmetic')},
        },
      },
      '/api/v1/store/cosmetics/{id}/purchase': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Purchase a store cosmetic using Maple Shards balance (requires verified website session)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Cosmetic unlocked and debited from Maple Shards balance'},
            '401': errorResponse('Website session required'),
            '403': errorResponse('Store cosmetics disabled or Minecraft account verification required'),
            '404': errorResponse('Cosmetic not found'),
          },
        },
      },
      '/api/v1/store/cosmetics/bundles/{id}/purchase': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Purchase a cosmetic bundle using Maple Shards balance (requires verified website session)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Cosmetic bundle unlocked'},
            '401': errorResponse('Website session required'),
            '403': errorResponse('Store cosmetics disabled or Minecraft account verification required'),
            '404': errorResponse('Bundle not found'),
          },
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
      '/api/v1/store/checkout/{sessionId}': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Check server-side status of a Tebex Headless checkout session owned by the signed-in user',
          security: [{CookieAuth: []}],
          parameters: [{name: 'sessionId', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Checkout session status'},
            '401': errorResponse('Website session required'),
            '404': errorResponse('Checkout session not found'),
          },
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
      '/api/v1/client/punishments': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'List client/bot synced punishments (service secret required)',
          security: [{BotSecretAuth: []}],
          responses: {'200': {description: 'Punishment records'}, '401': errorResponse('Unauthorized')},
        },
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Create a client/bot synced punishment (service secret required)',
          security: [{BotSecretAuth: []}],
          responses: {'201': {description: 'Punishment created'}, '401': errorResponse('Unauthorized')},
        },
      },
      '/api/v1/staff/entitlements/{uuid}': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Staff lookup of unified entitlements for a Minecraft UUID',
          security: [{CookieAuth: []}],
          parameters: [{name: 'uuid', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Player unified entitlement summary'},
            '400': errorResponse('Invalid Minecraft UUID'),
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Staff authorization required'),
          },
        },
      },
      '/api/v1/staff/entitlements/lookup': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Search a player and their unified entitlements by UUID or username (Staff)',
          security: [{CookieAuth: []}],
          responses: {'200': {description: 'Matching player entitlement summary'}, '403': errorResponse('Staff authorization required')},
        },
      },
      '/api/v1/staff/entitlements/player/{uuid}': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Alias for staff lookup of unified entitlements for a Minecraft UUID',
          security: [{CookieAuth: []}],
          parameters: [{name: 'uuid', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Player unified entitlement summary'},
            '400': errorResponse('Invalid Minecraft UUID'),
          },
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
          responses: {'200': {description: 'Admin grant revoked'}, '409': errorResponse('Paid entitlement protected')},
        },
      },
      '/api/v1/staff/badges': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'List all badges (including inactive/archived) for Staff panel',
          security: [{CookieAuth: []}],
          responses: {'200': {description: 'Badge catalog'}},
        },
      },
      '/api/v1/staff/badges/catalog': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Create or update a 7-step custom Player Badge catalog entry (Admin only)',
          security: [{CookieAuth: []}],
          responses: {'201': {description: 'Badge saved'}},
        },
      },
      '/api/v1/staff/badges/{id}/publish': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Publish or unpublish an existing Player Badge catalog entry (Admin only)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          requestBody: {
            content: {
              'application/json': {
                schema: {type: 'object', properties: {publish: {type: 'boolean', default: true}}},
              },
            },
          },
          responses: {
            '200': {description: 'Badge publish status updated'},
            '400': errorResponse('Badge fails publish prerequisites (image/partner/event/criteria)'),
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Admin authorization required'),
            '404': errorResponse('Badge not found'),
          },
        },
      },
      '/api/v1/staff/badges/{id}/archive': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Archive or restore a badge catalog entry (Admin only)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Badge archive status updated'}},
        },
      },
      '/api/v1/staff/badges/history': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Inspect badge ownership, equip, grant, and revoke audit history',
          security: [{CookieAuth: []}],
          responses: {'200': {description: 'Badge ownership history'}},
        },
      },
      '/api/v1/staff/badges/grant': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Grant an admin/partner badge to a Minecraft UUID (Admin only)',
          security: [{CookieAuth: []}],
          responses: {'201': {description: 'Badge granted'}},
        },
      },
      '/api/v1/staff/badges/revoke': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Revoke an admin/partner badge from a Minecraft UUID (Admin only)',
          security: [{CookieAuth: []}],
          responses: {'200': {description: 'Badge revoked'}},
        },
      },
      '/api/v1/staff/cosmetics': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'List all store cosmetics (including unpublished and archived) for Staff panel',
          security: [{CookieAuth: []}],
          responses: {'200': {description: 'Staff cosmetic catalog'}},
        },
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Upload/create a .bbmodel store cosmetic (Staff/Admin)',
          security: [{CookieAuth: []}],
          responses: {'201': {description: 'Cosmetic created'}},
        },
      },
      '/api/v1/staff/cosmetics/{id}': {
        patch: {
          tags: ['Website & Store Authority'],
          summary: 'Update a .bbmodel store cosmetic (Staff/Admin)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Cosmetic updated'}, '404': errorResponse('Cosmetic not found')},
        },
        delete: {
          tags: ['Website & Store Authority'],
          summary: 'Delete a store cosmetic (Staff/Admin)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Cosmetic deleted'}, '404': errorResponse('Cosmetic not found')},
        },
      },
      '/api/v1/staff/cosmetics/{id}/archive': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Archive or restore a store cosmetic (Staff/Admin)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Cosmetic archive status updated'}},
        },
      },
      '/api/v1/staff/cosmetics/{id}/runtime-packages': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'List immutable runtime package versions for a cosmetic (Staff/Admin)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Runtime package history'}, '403': errorResponse('Staff authorization required')},
        },
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Validate and publish a versioned runtime package (Staff/Admin)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          requestBody: {required: true, content: {'application/json': {schema: {type: 'object', required: ['package'], properties: {package: {type: 'object'}}}}}},
          responses: {'201': {description: 'Immutable runtime package published'}, '400': errorResponse('Package failed validation'), '403': errorResponse('Staff authorization required')},
        },
      },
      '/api/v1/staff/cosmetics/runtime-package-status': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Check active cosmetic package validation and tracked R2 asset availability (Staff/Admin)',
          security: [{CookieAuth: []}],
          responses: {'200': {description: 'Active runtime package status for each cosmetic'}, '403': errorResponse('Staff authorization required')},
        },
      },
      '/api/v1/staff/cosmetics/{id}/runtime-packages/workspace': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Read a cosmetic package draft, source assets, versions, and publishing history (Staff/Admin)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Package workspace data'}, '403': errorResponse('Staff authorization required')},
        },
      },
      '/api/v1/staff/cosmetics/{id}/runtime-packages/draft': {
        put: {
          tags: ['Website & Store Authority'],
          summary: 'Save a type-checked runtime package draft (Staff/Admin)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          requestBody: {required: true, content: {'application/json': {schema: {type: 'object', required: ['draft'], properties: {draft: {type: 'object'}}}}}},
          responses: {'200': {description: 'Draft saved'}, '400': errorResponse('Draft failed validation'), '403': errorResponse('Staff authorization required')},
        },
      },
      '/api/v1/staff/cosmetics/{id}/runtime-packages/preview': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Compile and validate a draft with the pinned Maple-UI compiler without uploading or publishing assets (Staff/Admin)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          requestBody: {required: true, content: {'application/json': {schema: {type: 'object', required: ['draft'], properties: {draft: {type: 'object'}}}}}},
          responses: {'200': {description: 'Compiler and package validation result; visual preview remains approximate'}, '422': errorResponse('Source integrity or compiler validation failed'), '403': errorResponse('Staff authorization required')},
        },
      },
      '/api/v1/staff/cosmetics/{id}/runtime-packages/publish-draft': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Compile, upload immutable assets, and publish a new version from a type-checked draft (Staff/Admin)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          requestBody: {required: true, content: {'application/json': {schema: {type: 'object', required: ['draft'], properties: {draft: {type: 'object'}}}}}},
          responses: {'201': {description: 'New immutable package published'}, '400': errorResponse('Draft failed validation'), '409': errorResponse('A required runtime asset is unavailable'), '403': errorResponse('Staff authorization required')},
        },
      },
      '/api/v1/staff/cosmetics/{id}/runtime-packages/versions/{packageVersion}': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Inspect an immutable runtime package and its R2 dependencies (Staff/Admin)',
          security: [{CookieAuth: []}],
          parameters: [
            {name: 'id', in: 'path', required: true, schema: {type: 'string'}},
            {name: 'packageVersion', in: 'path', required: true, schema: {type: 'string'}},
          ],
          responses: {'200': {description: 'Package validation and dependency inspection'}, '404': errorResponse('Package version not found'), '403': errorResponse('Staff authorization required')},
        },
      },
      '/api/v1/staff/cosmetics/{id}/runtime-packages/compile': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Compile an authorized Blockbench R2 source through Maple-UI and publish immutable runtime assets (Staff/Admin)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          requestBody: {required: true, content: {'application/json': {schema: {type: 'object', required: ['sourceAssetId', 'package'], properties: {sourceAssetId: {type: 'string'}, package: {type: 'object'}}}}}},
          responses: {'201': {description: 'Compiled assets and immutable runtime package published'}, '400': errorResponse('Package or source reference failed validation'), '403': errorResponse('Staff authorization required'), '422': errorResponse('Blockbench compilation or source integrity failed'), '502': errorResponse('R2 source retrieval or runtime asset upload failed'), '503': errorResponse('Runtime storage unavailable')},
        },
      },
      '/api/v1/staff/cosmetics/{id}/runtime-packages/{packageVersion}/rollback': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Point a cosmetic at an earlier immutable runtime package version (Staff/Admin)',
          security: [{CookieAuth: []}],
          parameters: [
            {name: 'id', in: 'path', required: true, schema: {type: 'string'}},
            {name: 'packageVersion', in: 'path', required: true, schema: {type: 'string'}},
          ],
          responses: {'200': {description: 'Active package version changed'}, '404': errorResponse('Package version not found'), '403': errorResponse('Staff authorization required')},
        },
      },
      '/api/v1/staff/cosmetics/{id}/texture': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Replace or add an embedded texture PNG/WebP for an existing cosmetic (Staff/Admin)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Cosmetic texture updated'}},
        },
      },
      '/api/v1/staff/cosmetics/{id}/make-free-public': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Make an existing cosmetic free and publicly claimable (Staff/Admin)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Cosmetic changed to free public claim'}, '403': errorResponse('Staff authorization required'), '404': errorResponse('Cosmetic not found')},
        },
      },
      '/api/v1/staff/cosmetics/grants/groups': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'List eligible staff bulk-grant recipient groups',
          security: [{CookieAuth: []}],
          responses: {'200': {description: 'Verified and role-based player groups'}, '403': errorResponse('Staff authorization required')},
        },
      },
      '/api/v1/staff/cosmetics/grants/bulk': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Grant a cosmetic to selected verified players or groups (Staff/Admin)',
          security: [{CookieAuth: []}],
          responses: {'200': {description: 'Bulk grant result'}, '400': errorResponse('Grant request invalid'), '403': errorResponse('Staff authorization required')},
        },
      },
      '/api/v1/staff/cosmetics/grants/revoke-bulk': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Revoke eligible cosmetic grants from selected verified players (Staff/Admin)',
          security: [{CookieAuth: []}],
          responses: {'200': {description: 'Bulk revoke result'}, '400': errorResponse('Revoke request invalid'), '403': errorResponse('Staff authorization required')},
        },
      },
      '/api/v1/staff/cosmetics/storage-status': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Return non-secret Cloudflare R2 configuration status and cosmetic storage backend counts (Staff/Admin)',
          security: [{CookieAuth: []}],
          responses: {'200': {description: 'R2 storage status and counts'}},
        },
      },
      '/api/v1/staff/cosmetics/{id}/preview': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Upload or clear a custom preview thumbnail image for a cosmetic (Staff/Admin)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Cosmetic preview image updated'}},
        },
      },
      '/api/v1/staff/cosmetics/{id}/thumbnail': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Upload or clear a dedicated lightweight store card thumbnail for a cosmetic (Staff/Admin)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Cosmetic thumbnail updated'}},
        },
      },
      '/api/v1/store/cosmetics/campaigns': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'List active public free-claim campaigns with viewer-specific eligibility (no claimant PII)',
          responses: {'200': {description: 'Public campaign summaries'}},
        },
      },
      '/api/v1/store/cosmetics/{id}/claim': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Atomically claim a free cosmetic from an active claim campaign (CSRF protected)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Cosmetic claimed and granted'},
            '403': {description: 'Ineligible or unverified account'},
            '409': {description: 'Campaign closed, paused, already claimed, or capacity reached'},
          },
        },
      },
      '/api/v1/staff/cosmetics/analytics': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Return real database analytics for cosmetics, claim campaigns, rejections, and ownership (Staff/Admin)',
          security: [{CookieAuth: []}],
          responses: {'200': {description: 'Cosmetics analytics summary'}},
        },
      },
      '/api/v1/staff/cosmetics/history': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'List cosmetic and campaign change history with field diffs (Staff/Admin)',
          security: [{CookieAuth: []}],
          responses: {'200': {description: 'Change history feed'}},
        },
      },
      '/api/v1/staff/cosmetics/bulk': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Apply bulk publish, unpublish, archive, restore, or field updates to selected cosmetics (Staff/Admin)',
          security: [{CookieAuth: []}],
          responses: {'200': {description: 'Bulk update summary'}},
        },
      },
      '/api/v1/staff/cosmetics/campaigns': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'List all free-claim campaigns with eligibility rules (Staff/Admin)',
          security: [{CookieAuth: []}],
          responses: {'200': {description: 'Staff campaign list'}},
        },
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Create a free-claim campaign (Staff/Admin)',
          security: [{CookieAuth: []}],
          responses: {'201': {description: 'Campaign created'}},
        },
      },
      '/api/v1/staff/cosmetics/campaigns/{campaignId}': {
        patch: {
          tags: ['Website & Store Authority'],
          summary: 'Update an existing free-claim campaign (Staff/Admin)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'campaignId', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Campaign updated'}},
        },
      },
      '/api/v1/staff/cosmetics/campaigns/{campaignId}/pause': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Pause, resume, or emergency-pause a free-claim campaign (Staff/Admin)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'campaignId', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Campaign pause state updated'}},
        },
      },
      '/api/v1/staff/cosmetics/{id}/duplicate': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Duplicate a cosmetic as a draft without cloning its live Tebex package ID (Staff/Admin)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'201': {description: 'Draft cosmetic duplicate created'}},
        },
      },
      '/api/v1/staff/cosmetic-bundles': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'List all cosmetic bundles for Staff panel',
          security: [{CookieAuth: []}],
          responses: {'200': {description: 'Cosmetic bundles'}},
        },
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Create or update a cosmetic bundle (Admin only)',
          security: [{CookieAuth: []}],
          responses: {'201': {description: 'Cosmetic bundle saved'}},
        },
      },
      '/api/v1/staff/launcher-announcements': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'List all launcher announcements for Staff panel',
          security: [{CookieAuth: []}],
          responses: {'200': {description: 'Launcher announcements'}},
        },
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Create or update a launcher announcement (Admin only)',
          security: [{CookieAuth: []}],
          responses: {'201': {description: 'Announcement saved'}},
        },
      },
      '/api/v1/partner/events': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Ingest HMAC-SHA256 signed partner server plugin event (session_start, heartbeat, session_end, join, leave)',
          responses: {
            '200': {description: 'Duplicate event acknowledged idempotently'},
            '202': {description: 'Event processed'},
            '401': errorResponse('Invalid HMAC signature or timestamp'),
            '403': errorResponse('Integration disabled or revoked'),
          },
        },
      },
      '/api/v1/roles/catalog': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'List all Maple identity roles and permanent Maple Icon colors',
          responses: {'200': {description: 'Identity roles catalog'}},
        },
      },
      '/api/v1/client/social/players/search': {
        get: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'Search verified Maple players by username prefix/substring or Minecraft UUID (excludes blocked relationships)',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          parameters: [
            {name: 'q', in: 'query', required: true, schema: {type: 'string', minLength: 2}},
            {name: 'limit', in: 'query', required: false, schema: {type: 'integer', minimum: 1, maximum: 25}},
          ],
          responses: {
            '200': {description: 'Matching verified Maple players'},
            '400': errorResponse('Query must be at least 2 characters'),
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Verified Minecraft account required'),
          },
        },
      },
      '/api/v1/client/social/custom-status': {
        get: {
          tags: ['Client Social'],
          summary: 'Read the authenticated player custom social status',
          security: [{BearerAuth: []}],
          responses: {
            '200': {description: 'Current custom status or an empty status'},
            '401': errorResponse('Authentication required'),
          },
        },
        put: {
          tags: ['Client Social'],
          summary: 'Set or clear the authenticated player custom social status',
          security: [{BearerAuth: []}],
          requestBody: {
            required: true,
            content: {'application/json': {schema: {type: 'object', properties: {status: {type: ['string', 'null'], maxLength: 80}}}}},
          },
          responses: {
            '200': {description: 'Updated custom status'},
            '400': errorResponse('Status is invalid'),
            '401': errorResponse('Authentication required'),
          },
        },
        delete: {
          tags: ['Client Social'],
          summary: 'Clear the authenticated player custom social status',
          security: [{BearerAuth: []}],
          responses: {
            '200': {description: 'Custom status cleared'},
            '401': errorResponse('Authentication required'),
          },
        },
      },
      '/api/v1/client/social/relationship/{minecraftUuid}': {
        get: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'Inspect friendship, pending request, block, and messaging eligibility against a target UUID',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          parameters: [{name: 'minecraftUuid', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Relationship summary'},
            '400': errorResponse('Invalid Minecraft UUID'),
            '404': errorResponse('Player not found'),
          },
        },
      },
      '/api/v1/client/social/friends': {
        get: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'List friends of the authenticated player with privacy-gated online presence',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          responses: {
            '200': {description: 'Friends list'},
            '401': errorResponse('Authentication required'),
          },
        },
      },
      '/api/v1/client/social/friends/requests': {
        get: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'List incoming and outgoing pending friend requests',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          responses: {'200': {description: 'Incoming and outgoing friend requests'}},
        },
        post: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'Send a friend request (auto-accepts mutual simultaneous requests)',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    targetUuid: {type: 'string'},
                    targetUsername: {type: 'string'},
                  },
                },
              },
            },
          },
          responses: {
            '200': {description: 'Mutual simultaneous friend request auto-accepted'},
            '201': {description: 'Pending friend request created'},
            '400': errorResponse('Validation failed or self action'),
            '403': errorResponse('Blocked or recipient privacy policy disallows friend requests'),
            '404': errorResponse('Player not found'),
            '409': errorResponse('Already friends or duplicate request pending'),
          },
        },
      },
      '/api/v1/client/social/friends/requests/{requestId}/accept': {
        post: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'Accept an incoming friend request',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          parameters: [{name: 'requestId', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Friend request accepted'},
            '403': errorResponse('Not recipient or blocked'),
            '404': errorResponse('Friend request not found'),
            '409': errorResponse('Request already handled'),
          },
        },
      },
      '/api/v1/client/social/friends/requests/{requestId}/reject': {
        post: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'Reject an incoming friend request',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          parameters: [{name: 'requestId', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Friend request rejected'},
            '403': errorResponse('Not recipient'),
            '404': errorResponse('Friend request not found'),
          },
        },
      },
      '/api/v1/client/social/friends/requests/{requestId}': {
        delete: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'Cancel an outgoing pending friend request',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          parameters: [{name: 'requestId', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Outgoing friend request cancelled'},
            '403': errorResponse('Not sender'),
            '404': errorResponse('Friend request not found'),
          },
        },
      },
      '/api/v1/client/social/friends/{minecraftUuid}': {
        delete: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'Remove an existing friend',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          parameters: [{name: 'minecraftUuid', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Friend removed'}},
        },
      },
      '/api/v1/client/social/blocks': {
        get: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'List players blocked by the caller',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          responses: {'200': {description: 'Blocked players list'}},
        },
        post: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'Block a player (also removes any friendship and cancels pending friend requests)',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          responses: {'201': {description: 'Player blocked'}},
        },
      },
      '/api/v1/client/social/blocks/{minecraftUuid}': {
        delete: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'Unblock a previously blocked player',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          parameters: [{name: 'minecraftUuid', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Player unblocked'}},
        },
      },
      '/api/v1/client/social/presence/heartbeat': {
        post: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'Publish authenticated online/away/offline presence heartbeat with 120s server TTL',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    status: {type: 'string', enum: ['online', 'away', 'offline']},
                    clientSurface: {type: 'string', enum: ['launcher', 'mod', 'web']},
                    serverAddress: {type: ['string', 'null']},
                  },
                },
              },
            },
          },
          responses: {'200': {description: 'Updated presence record'}},
        },
      },
      '/api/v1/client/social/presence': {
        get: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'Batch privacy-gated presence lookup for up to 50 Minecraft UUIDs',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          parameters: [{name: 'uuids', in: 'query', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Batch presence map'}},
        },
      },
      '/api/v1/client/social/conversations': {
        get: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'List 1-to-1 private DM conversations ordered by recent activity',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          responses: {'200': {description: '1-to-1 DM conversations'}},
        },
        post: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'Open or return canonical 1-to-1 DM conversation with a verified player',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    peerUuid: {type: 'string'},
                    peerUsername: {type: 'string'},
                  },
                },
              },
            },
          },
          responses: {
            '200': {description: 'Existing DM conversation returned'},
            '201': {description: 'New DM conversation opened'},
            '403': errorResponse('Blocked or peer DM privacy policy restricts opening conversation'),
          },
        },
      },
      '/api/v1/client/social/conversations/{conversationId}/messages': {
        get: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'Fetch 1-to-1 DM messages with cursor pagination (before / after / limit)',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          parameters: [
            {name: 'conversationId', in: 'path', required: true, schema: {type: 'string'}},
            {name: 'before', in: 'query', required: false, schema: {type: 'string'}},
            {name: 'after', in: 'query', required: false, schema: {type: 'string'}},
            {name: 'limit', in: 'query', required: false, schema: {type: 'integer', minimum: 1, maximum: 100}},
          ],
          responses: {'200': {description: 'Cursor-paginated DM messages'}},
        },
        post: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'Send a plain-text 1-to-1 DM with clientNonce idempotency and privacy/block checks',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          parameters: [{name: 'conversationId', in: 'path', required: true, schema: {type: 'string'}}],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['body'],
                  properties: {
                    body: {type: 'string', minLength: 1, maxLength: 1000},
                    clientNonce: {type: 'string', maxLength: 80},
                  },
                },
              },
            },
          },
          responses: {
            '200': {description: 'Deduplicated idempotent DM returned'},
            '201': {description: 'DM message sent'},
            '400': errorResponse('Validation failed'),
            '403': errorResponse('Blocked or DM privacy policy disallows message'),
            '404': errorResponse('Conversation not found'),
          },
        },
      },
      '/api/v1/client/social/conversations/{conversationId}/read': {
        post: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'Advance caller read marker and recompute unreadCount for a DM conversation',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          parameters: [{name: 'conversationId', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Read state updated'}},
        },
      },
      '/api/v1/client/social/events': {
        get: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'Serverless-compatible authenticated incremental delta poll for DM messages, friend requests, friendships, and visible presence updates',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          parameters: [{name: 'after', in: 'query', required: false, schema: {type: 'string', format: 'date-time'}}],
          responses: {'200': {description: 'Incremental social events and next cursorIso'}},
        },
      },
      '/api/v1/client/social/privacy': {
        get: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'Get caller social privacy settings (friendRequestsPolicy, presencePolicy, dmPolicy)',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          responses: {'200': {description: 'Current privacy settings'}},
        },
        patch: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'Update caller social privacy settings',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    friendRequestsPolicy: {type: 'string', enum: ['everyone', 'friends_of_friends', 'nobody']},
                    presencePolicy: {type: 'string', enum: ['everyone', 'friends', 'nobody']},
                    dmPolicy: {type: 'string', enum: ['everyone', 'friends', 'nobody']},
                  },
                },
              },
            },
          },
          responses: {'200': {description: 'Updated privacy settings'}},
        },
      },
      '/api/v1/client/social/reports': {
        post: {
          tags: ['Client Social, Presence & DMs'],
          summary: 'Submit a player/DM abuse report (captures message excerpt when messageId is supplied)',
          security: [{BearerAuth: []}, {CookieAuth: []}],
          responses: {'201': {description: 'Abuse report recorded'}},
        },
      },
      '/api/v1/staff/social/reports': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'List player social/DM abuse reports for Staff moderation',
          security: [{CookieAuth: []}],
          responses: {
            '200': {description: 'Social moderation reports'},
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Staff authorization required'),
          },
        },
      },
      '/api/v1/staff/social/reports/{id}': {
        patch: {
          tags: ['Website & Store Authority'],
          summary: 'Update review status and moderation note on a social abuse report (Staff only)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Social report updated'},
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Staff authorization required'),
            '404': errorResponse('Report not found'),
          },
        },
      },
      '/api/v1/feedback/uninstall/reasons': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'List canonical multi-select uninstall feedback reason codes and display labels',
          responses: {'200': {description: 'Canonical uninstall feedback reasons'}},
        },
      },
      '/api/v1/feedback/uninstall': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Submit anonymous uninstall feedback or skip event (no auth, no PII, rate limited)',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {$ref: '#/components/schemas/UninstallFeedbackSubmission'},
              },
            },
          },
          responses: {
            '201': {description: 'Feedback or skip event recorded'},
            '400': errorResponse('Validation failed'),
            '429': errorResponse('Rate limit exceeded'),
          },
        },
      },
      '/api/v1/staff/feedback/uninstall': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Inspect aggregated anonymous uninstall feedback trends and recent entries (Staff only)',
          security: [{CookieAuth: []}],
          parameters: [
            {name: 'limit', in: 'query', required: false, schema: {type: 'integer', minimum: 1, maximum: 200}},
          ],
          responses: {
            '200': {description: 'Aggregated uninstall feedback counts and recent PII-free entries'},
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Staff authorization required'),
          },
        },
      },
      '/api/v1/staff/roles/discord/members/search': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Search Discord members by exact User ID or username with optional role filter (Staff read-only)',
          security: [{CookieAuth: []}],
          parameters: [
            {name: 'q', in: 'query', required: false, schema: {type: 'string'}},
            {name: 'roleId', in: 'query', required: false, schema: {type: 'string'}},
            {name: 'limit', in: 'query', required: false, schema: {type: 'integer', minimum: 1, maximum: 50}},
          ],
          responses: {
            '200': {description: 'Matching Discord members with resolved role hierarchy and linked Maple account info'},
            '400': errorResponse('Invalid filter parameter'),
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Staff authorization required'),
            '429': errorResponse('Discord API rate limit exceeded'),
          },
        },
      },
      '/api/v1/staff/roles/discord/members/{discordUserId}': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Inspect a single Discord member and their complete role list by User ID (Staff read-only)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'discordUserId', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Discord member inspection payload'},
            '400': errorResponse('Invalid Discord User ID'),
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Staff authorization required'),
            '404': errorResponse('Member not found'),
            '429': errorResponse('Discord API rate limit exceeded'),
          },
        },
      },
      '/api/v1/staff/roles/discord/members/{discordUserId}/assign-role': {
        post: {
          tags: ['Website & Store Authority'],
          summary: 'Explicitly assign a Maple website role (and optional verified identity role) for a linked Discord member (Admin only, audited)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'discordUserId', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Maple role updated and recorded in admin_audit_logs'},
            '400': errorResponse('Validation failed'),
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Admin authorization required'),
            '404': errorResponse('Linked Maple account not found'),
          },
        },
      },
      '/api/v1/staff/roles/discord/members/{discordUserId}/panel-role': {
        delete: {
          tags: ['Website & Store Authority'],
          summary: 'Remove elevated Maple website panel role (reset to player) for a linked Discord member (Admin only, audited)',
          security: [{CookieAuth: []}],
          parameters: [{name: 'discordUserId', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {
            '200': {description: 'Maple panel role removed and recorded in admin_audit_logs'},
            '400': errorResponse('Validation failed'),
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Admin authorization required'),
            '404': errorResponse('Linked Maple account not found'),
          },
        },
      },
      '/api/v1/staff/profile/country-flag': {
        get: {
          tags: ['Website & Store Authority'],
          summary: 'Load the authenticated staff member’s own optional country flag preference',
          security: [{CookieAuth: []}],
          responses: {
            '200': {description: 'Staff member country code, visibility flag, and linked roster member'},
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Staff authorization required'),
          },
        },
        put: {
          tags: ['Website & Store Authority'],
          summary: 'Update only the authenticated staff member’s own country flag and Staff List visibility (audited)',
          security: [{CookieAuth: []}],
          responses: {
            '200': {description: 'Preference updated and recorded in admin_audit_logs'},
            '400': errorResponse('Invalid ISO country code or visibility value'),
            '401': errorResponse('Authentication required'),
            '403': errorResponse('Staff authorization required or attempted to edit another member'),
          },
        },
      },
      ...buildPartnershipOpenApiPaths(),
    },
  };
}
