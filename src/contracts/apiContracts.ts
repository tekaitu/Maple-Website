export interface ApiEndpointContract {
  id: string;
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  authRequired: boolean;
  rateLimited: boolean;
  idempotencyRequired?: boolean;
  summary: string;
  requestNotes: string;
  responseNotes: string;
}

export interface BackendDependencyItem {
  domain: string;
  status: 'missing_backend' | 'partial_readonly_proxy' | 'frontend_ready';
  summary: string;
  requiredCapabilities: string[];
}

export const API_VERSION = 'v1';

export const MAPLE_PLATFORM_API_CONTRACTS: ApiEndpointContract[] = [
  {
    id: 'auth-email-register',
    method: 'POST',
    path: '/api/v1/auth/email/register',
    authRequired: false,
    rateLimited: true,
    summary: 'Register a Maple Account with email and dispatch verification token.',
    requestNotes: '{ email, password, handle } — password hashed server-side via Argon2id/scrypt.',
    responseNotes: '201 Created — returns pending verification state without minting privileged roles.',
  },
  {
    id: 'auth-email-verify',
    method: 'POST',
    path: '/api/v1/auth/email/verify',
    authRequired: false,
    rateLimited: true,
    summary: 'Verify email ownership from signed single-use token.',
    requestNotes: '{ token }',
    responseNotes: '200 OK — marks emailVerified=true.',
  },
  {
    id: 'auth-login',
    method: 'POST',
    path: '/api/v1/auth/login',
    authRequired: false,
    rateLimited: true,
    summary: 'Authenticate existing Maple Account via email credentials.',
    requestNotes: '{ email, password }',
    responseNotes: 'Sets HttpOnly, Secure, SameSite session cookie or short-lived token.',
  },
  {
    id: 'oauth-discord-start',
    method: 'GET',
    path: '/api/v1/oauth/discord/start?mode=login|link',
    authRequired: false,
    rateLimited: true,
    summary: 'Initiate Discord OAuth with CSRF state + minimum scope (identify; optional guilds if bot check enabled).',
    requestNotes: 'mode=link requires active Maple session.',
    responseNotes: '302 Redirect to discord.com/oauth2/authorize.',
  },
  {
    id: 'oauth-discord-callback',
    method: 'GET',
    path: '/api/v1/oauth/discord/callback',
    authRequired: false,
    rateLimited: true,
    summary: 'Validate OAuth state, exchange authorization code server-side, store Discord user ID on Maple Account.',
    requestNotes: 'Query: code, state',
    responseNotes: 'Links Discord ID securely; never stores Discord password or leaks OAuth secrets.',
  },
  {
    id: 'oauth-discord-unlink',
    method: 'DELETE',
    path: '/api/v1/account/links/discord',
    authRequired: true,
    rateLimited: true,
    summary: 'Independently unlink Discord identity if another login method remains active.',
    requestNotes: 'Checks remaining auth providers before unlinking.',
    responseNotes: '200 OK — clears linked Discord ID and revokes role-reward sync.',
  },
  {
    id: 'oauth-minecraft-start',
    method: 'GET',
    path: '/api/v1/oauth/microsoft/start?mode=login|link',
    authRequired: false,
    rateLimited: true,
    summary: 'Begin Microsoft OAuth -> Xbox Live -> XSTS -> Minecraft Services verification flow.',
    requestNotes: 'mode=link requires active Maple session.',
    responseNotes: '302 Redirect to login.microsoftonline.com.',
  },
  {
    id: 'oauth-minecraft-callback',
    method: 'GET',
    path: '/api/v1/oauth/microsoft/callback',
    authRequired: false,
    rateLimited: true,
    summary: 'Verify Minecraft Java ownership, fetch canonical Mojang UUID + profile, enforce 1-to-1 UUID uniqueness.',
    requestNotes: 'Query: code, state. Rejects unverified/offline accounts and duplicate UUID links.',
    responseNotes: 'Stores verified minecraftUuid only; Microsoft tokens remain server-encrypted or discarded.',
  },
  {
    id: 'oauth-minecraft-unlink',
    method: 'DELETE',
    path: '/api/v1/account/links/minecraft',
    authRequired: true,
    rateLimited: true,
    summary: 'Safely unlink verified Minecraft UUID under account recovery policy cooldown.',
    requestNotes: 'Requires re-authentication or cooldown window check.',
    responseNotes: '200 OK — detaches verified UUID and unequips verified-only cosmetics.',
  },
  {
    id: 'store-catalog',
    method: 'GET',
    path: '/api/v1/store/catalog',
    authRequired: false,
    rateLimited: false,
    summary: 'Return Cirrus Console managed Cosmetic Catalog + Store Products.',
    requestNotes: 'Optional query: ?category=capes|skins|effects|badges|bundles|exclusive',
    responseNotes: 'Public catalog definitions; if authenticated, server computes owned product IDs.',
  },
  {
    id: 'store-purchase',
    method: 'POST',
    path: '/api/v1/store/purchase',
    authRequired: true,
    rateLimited: true,
    idempotencyRequired: true,
    summary: 'Atomically debit Canopy wallet and grant verified cosmetic ownership in one DB transaction.',
    requestNotes: '{ productId }, Header: Idempotency-Key',
    responseNotes: '200 OK — returns updated Canopy balance, OwnedCosmetic record, and ledger entry.',
  },
  {
    id: 'canopy-checkout',
    method: 'POST',
    path: '/api/v1/canopy/checkout',
    authRequired: true,
    rateLimited: true,
    idempotencyRequired: true,
    summary: 'Create payment provider checkout session for a Canopy bundle (self or recipient gift).',
    requestNotes: '{ bundleId, recipientMapleHandle?, giftMessage? }, Header: Idempotency-Key',
    responseNotes: 'Returns hosted checkout URL; Canopy credited ONLY after verified payment webhook.',
  },
  {
    id: 'canopy-redeem',
    method: 'POST',
    path: '/api/v1/canopy/redeem',
    authRequired: true,
    rateLimited: true,
    idempotencyRequired: true,
    summary: 'Validate promotional/event code server-side and atomically grant Canopy or cosmetic.',
    requestNotes: '{ code }, Header: Idempotency-Key',
    responseNotes: 'Prevents replay/double-claims via unique (account_id, promo_code_id) constraint.',
  },
  {
    id: 'inventory-equip',
    method: 'PATCH',
    path: '/api/v1/inventory/equip',
    authRequired: true,
    rateLimited: true,
    summary: 'Equip or unequip an owned cosmetic; synchronized to Launcher & Fabric client.',
    requestNotes: '{ slot: "cape"|"skin"|"effect"|"badge", cosmeticId: string | null }',
    responseNotes: 'Server verifies ownership before persisting EquippedCosmeticsState.',
  },
  {
    id: 'dashboard-config',
    method: 'GET',
    path: '/api/v1/platform/dashboard-config',
    authRequired: false,
    rateLimited: false,
    summary: 'Read Cirrus Console DashboardConfig (announcements, banners, news, events, partners).',
    requestNotes: 'Cached CDN read with Cirrus Console webhook invalidation.',
    responseNotes: 'Canonical DashboardConfig JSON consumed across Website and Launcher.',
  },
];

export const MISSING_BACKEND_CAPABILITIES: BackendDependencyItem[] = [
  {
    domain: 'Maple Account Auth & Session Store',
    status: 'missing_backend',
    summary: 'No PostgreSQL/Firestore user table, password hashing, email verification mailer, or session issuer exists yet.',
    requiredCapabilities: [
      'PostgreSQL / relational transactional database for accounts & auth providers',
      'Email delivery service (Resend/Postmark) for verification & recovery codes',
      'Server-side HttpOnly session or JWT signing service',
    ],
  },
  {
    domain: 'Discord OAuth & Platform Bot Sync',
    status: 'missing_backend',
    summary: 'Site currently links to static Discord widget/invite URLs; OAuth callback & Bot verification backend is not provisioned.',
    requiredCapabilities: [
      'Discord OAuth2 app client ID & server-side client secret',
      'Callback handler validating CSRF state & storing discord_user_id',
      'Internal signed webhook/API bridge for Maple Discord Platform Bot role checks',
    ],
  },
  {
    domain: 'Microsoft / Xbox / Minecraft Java Verification',
    status: 'missing_backend',
    summary: 'Public `/api/minecraft-skin` resolves Mojang skins by username (read-only), but does not prove account ownership.',
    requiredCapabilities: [
      'Azure / Microsoft Entra OAuth app approved for Xbox Live & Minecraft Services',
      'Server-side XBL -> XSTS -> Minecraft entitlement verification chain',
      'Unique index on verified minecraft_uuid preventing multi-account sharing',
    ],
  },
  {
    domain: 'Canopy Ledger, Checkout & Gifting',
    status: 'missing_backend',
    summary: 'No payment processor or ACID ledger exists; balances and purchases cannot be mutated client-side.',
    requiredCapabilities: [
      'ACID double-entry Canopy ledger & idempotency key store',
      'Payment provider integration (Stripe/Tebex/Paddle) with signed webhook verification',
      'Gift claim state machine preventing duplicate claims',
    ],
  },
  {
    domain: 'Cosmetics Catalog, Inventory & Cirrus Console Sync',
    status: 'missing_backend',
    summary: 'Cosmetics, store products, and announcements currently read from typed frontend preview config.',
    requiredCapabilities: [
      'Cirrus Console DashboardConfig publisher endpoint',
      'Server-authoritative inventory ownership & equip sync API for Launcher + Fabric client',
      'Cosmetic texture CDN / asset signing',
    ],
  },
];

export const PLATFORM_SECURITY_RULES: string[] = [
  'Minecraft ownership is verified exclusively via official Microsoft -> Xbox -> Minecraft OAuth and keyed by Mojang UUID—never by typed username.',
  'Discord role rewards and event eligibility are checked server-side via the Maple Discord Platform Bot using stored Discord User IDs—never trusted from client state.',
  'Canopy balances, bundle purchases, gifts, and cosmetic ownership grants execute strictly inside server-side ACID transactions with idempotency keys.',
  'Microsoft and Discord OAuth access/refresh tokens never leave the backend server or enter browser storage.',
  'Offline/cracked launcher sessions never unlock verified-identity cosmetics or ownership-gated features.',
];
