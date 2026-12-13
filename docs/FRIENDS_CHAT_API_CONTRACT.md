# Maple Friends, Presence & 1-to-1 Private DMs — API Contract

**Source of Truth (Backend Implementation):**
- Routes & Auth/Rate-Limit Middleware: `server/routes/socialRoutes.ts`
- Business Logic & SQL Persistence: `server/services/socialRepo.ts`
- Pure Validation & Normalization Helpers: `server/services/socialUtils.ts`
- Launcher / Mod Token Validation: `server/services/launcherRepo.ts`
- Database Schema (Migration `0026_friends_presence_chat`): `server/db/migrations.ts`
- Machine-readable OpenAPI 3.1.0 Spec: `docs/openapi.json` (`GET /api/v1/openapi.json`, `GET /api/v1/client/openapi.json`)

> **Implemented Scope & Intentional Non-Goals**
> - Strictly **1-to-1 private Direct Messages** between two verified Minecraft identities (`minecraftUuid`).
> - **Not Implemented (Do Not Assume Exists):** Group chats, multi-user channels, message editing or deletion endpoints, typing indicators, voice chat, WebSocket/SSE push connections, or Maple Shards transfers.
> - **Identity & PII Separation:** Every social record is keyed by canonical 32-character lowercase hex `minecraftUuid` (hyphens stripped). Client responses (`SocialPlayerCardDto`) never expose `maple_users.id` (Maple Account ID), email addresses, support tickets, Tebex/payment records, IP addresses, or launcher device labels.

---

## 1. Authentication, Token Scopes & CSRF

### 1.1 Client Social Endpoints (`/api/v1/client/social/*`)

Every `/api/v1/client/social/*` endpoint accepts **any** of these three verified authentication mechanisms (checked in this order by `requireSocialAuth`):

| Credential Type | Header / Cookie | Token Prefix & Scope | TTL & Revocation Rules | CSRF Header Required |
|---|---|---|---|---|
| **Maple Launcher Token** | `Authorization: Bearer mpl_la_<token>` | `tokenScope: 'launcher'`<br/>Scopes: `['launcher:read', 'launcher:write', 'mod:read']` | 15 minutes (`LAUNCHER_ACCESS_TOKEN_TTL_MS`). Fails if `revoked_at` is set or linked Maple user is inactive/unverified. | **No** |
| **Maple Fabric Mod Token** | `Authorization: Bearer mpl_md_<token>` | `tokenScope: 'mod'`<br/>Scopes: `['mod:read']` | 15 minutes (`MOD_ACCESS_TOKEN_TTL_MS`). Also invalidated immediately if its `parent_session_id` launcher session is revoked. | **No** |
| **Website Session Cookie** | `Cookie: maple_session=<token>` | Website session (`maple_sessions`) | Requires `account.linkedMinecraft` present with `ownershipVerifiedViaMicrosoft === true` and a valid `minecraftUuid`. | **Yes** (`X-Requested-With: maple-web`) on `POST`, `PATCH`, `DELETE` |

> **Important Scope Note:** Unlike profile/badge mutation endpoints, **both `'launcher'` (`mpl_la_*`) and `'mod'` (`mpl_md_*`) Bearer tokens have full access to all `/api/v1/client/social/*` endpoints** (reads, friend requests, blocks, presence heartbeats, DMs, privacy updates, and abuse reports).

#### Authentication & CSRF Error Responses
- Missing/invalid/expired Bearer token (header begins with `Bearer `):
  - `401` `{ "error": "Invalid or expired Launcher or Mod access token.", "code": "UNAUTHORIZED", "status": 401 }`
- Missing/invalid `maple_session` cookie (and no `Bearer ` header):
  - `401` `{ "error": "Valid Maple Launcher, Mod, or verified Website session is required.", "code": "UNAUTHORIZED", "status": 401 }`
- Valid Website session without Microsoft-verified linked Minecraft Java account:
  - `403` `{ "error": "Link and verify your Minecraft Java account to use Maple social features.", "code": "MINECRAFT_VERIFICATION_REQUIRED", "status": 403 }`
- Website cookie mutation (`POST`, `PATCH`, `DELETE`) without valid Origin/Referer or missing `X-Requested-With: maple-web`:
  - `403` `{ "error": "Missing required CSRF verification header." }` (note: CSRF middleware returns `{ "error": "..." }` without `code`/`status`)

Caller identity is **always** derived from `req.socialAuth.minecraftUuid`; any `senderUuid` or `callerUuid` field in a request body or query is ignored.

### 1.2 Staff Moderation Endpoints (`/api/v1/staff/social/*`)
- **Only** accepts Website `maple_session` cookie (`requireWebSession` + `requireStaff`). Launcher (`mpl_la_*`) and Mod (`mpl_md_*`) Bearer tokens are **not** accepted.
- Requires staff role (`account.role` is `'moderator'`, `'staff'`, or `'admin'`; non-staff receives `403 FORBIDDEN`).
- `PATCH /api/v1/staff/social/reports/:id` enforces `csrfMiddleware` (`X-Requested-With: maple-web` + trusted Origin/Referer).

---

## 2. Canonical Shared Schemas

### `SocialPlayerCardDto`
```json
{
  "minecraftUuid": "11111111111111111111111111111111",
  "username": "MapleAlice",
  "skinUrl": "https://textures.minecraft.net/skin/11111111111111111111111111111111",
  "skinVariant": "classic",
  "mapleVerified": true,
  "rank": "player",
  "primaryRole": {
    "id": "player",
    "slug": "player",
    "name": "Player",
    "iconColorHex": "#E25303",
    "iconColorName": "Maple",
    "iconAssetPath": "/assets/maple-icons/player.png",
    "iconAssetUrl": "https://mapleclient.net/assets/maple-icons/player.png",
    "displayOrder": 100,
    "isStaffRole": false,
    "staffPanelRole": null,
    "description": "..."
  },
  "mapleIcon": {
    "permanent": true,
    "unequippable": true,
    "colorHex": "#E25303",
    "colorName": "Maple",
    "iconAssetPath": "/assets/maple-icons/player.png",
    "iconAssetUrl": "https://mapleclient.net/assets/maple-icons/player.png",
    "source": "primary_role",
    "roleId": "player",
    "roleName": "Player"
  },
  "maplePlusActive": false,
  "equippedBadgeId": null,
  "equippedBadge": null
}
```
- `skinVariant`: `"classic" | "slim"`
- `mapleIcon.source`: `"primary_role" | "maple_plus" | "default"`
- `equippedBadge`: `PlayerBadgeDto | null` (when present: `id`, `name`, `category`, `colorHex`, `colorToken`, `iconKey`, `iconAssetUrl`, `iconUrl`, `previewImageUrl`, `previewUrl`, `associationType`, `eventName`, `associatedPartnerId`, `partnerId`, `priority`, `source`, `equipped`, `expiresAtIso`).

### `SocialPresenceDto`
```json
{
  "minecraftUuid": "11111111111111111111111111111111",
  "status": "online",
  "clientSurface": "mod",
  "serverAddress": "play.mapleclient.net:25565",
  "lastSeenAtIso": "2026-12-13T12:00:00.000Z",
  "expiresAtIso": "2026-12-13T12:02:00.000Z",
  "hidden": false
}
```
- `status`: `"online" | "away" | "offline"`
- `clientSurface`: `"launcher" | "mod" | "web" | null`
- When `hidden: true` or stale/offline, `status` is `"offline"`, `clientSurface` is `null`, `serverAddress` is `null`, and `expiresAtIso` is `null` (when `hidden: true`, `lastSeenAtIso` is also masked to `null`).

### `SocialPrivacySettingsDto`
```json
{
  "minecraftUuid": "11111111111111111111111111111111",
  "friendRequestsPolicy": "everyone",
  "presencePolicy": "friends",
  "dmPolicy": "friends",
  "updatedAtIso": null
}
```
- Defaults when no row exists yet in `maple_social_privacy_settings`:
  - `friendRequestsPolicy`: `"everyone"` (allowed: `"everyone" | "friends_of_friends" | "nobody"`)
  - `presencePolicy`: `"friends"` (allowed: `"everyone" | "friends" | "nobody"`)
  - `dmPolicy`: `"friends"` (allowed: `"everyone" | "friends" | "nobody"`)
  - `updatedAtIso`: `string | null`

---

## 3. Player Search & Relationship Endpoints

### `GET /api/v1/client/social/players/search`
Search verified Maple players by username substring/prefix (case-insensitive) or exact 32-char UUID.
- **Query Params:**
  - `q` (required, string, trimmed length `>= 2`)
  - `limit` (optional, number, default `20`, clamped `1..25`)
- **Behavior:**
  - Excludes the caller and any player blocked in either direction (`blocker_uuid` or `blocked_uuid`).
  - Matches `linked_minecraft_identities` (`ownership_verified = true`) and `minecraft_entitlements`, escaping SQL LIKE wildcards (`!`, `%`, `_`).
  - Sorts prefix matches before substring matches, then alphabetically by `username`.
- **Response `200`:**
  ```json
  {
    "players": [ /* SocialPlayerCardDto[] */ ]
  }
  ```
- **Errors:** `400 VALIDATION_ERROR` if `q.trim().length < 2`.

### `GET /api/v1/client/social/relationship/:minecraftUuid`
Inspect the caller's exact relationship and available actions with a target player.
- **Path Param:** `minecraftUuid` (32-char hex or hyphenated UUID; normalized server-side).
- **Response `200`:**
  ```json
  {
    "relationship": {
      "targetUuid": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      "status": "none",
      "requestId": null,
      "canSendFriendRequest": true,
      "canSendDirectMessage": false
    }
  }
  ```
  - `status`: `"self" | "blocked_by_you" | "blocked_by_them" | "friends" | "outgoing_request" | "incoming_request" | "none"`
  - `requestId`: populated when `status` is `"outgoing_request"` or `"incoming_request"`, otherwise `null`.
  - Precedence order checked server-side: `self` → `blocked_by_you` → `blocked_by_them` → `friends` → `outgoing_request` → `incoming_request` → `none`.
- **Errors:** `400 INVALID_UUID`, `404 PLAYER_NOT_FOUND` (if target is not in Maple's verified registry).

---

## 4. Friends, Friend Request Lifecycle & Blocking

### Canonical Pair Ordering & Uniqueness
- Friendships store `user_a_uuid < user_b_uuid` (lexicographical lowercase 32-char UUIDs), guaranteeing one row per pair.
- Active pending friend requests are protected by partial unique index `idx_friend_req_active_pair` on `(sender_uuid, recipient_uuid) WHERE status = 'pending'`.

### `GET /api/v1/client/social/friends`
List all current friends ordered newest-first (`created_at DESC`) with hydrated cards and privacy-evaluated presence.
- **Response `200`:**
  ```json
  {
    "friends": [
      {
        "friendshipId": "fr_a1b2c3d4e5f607080910",
        "sinceIso": "2026-12-13T12:00:00.000Z",
        "player": { /* SocialPlayerCardDto */ },
        "presence": { /* SocialPresenceDto */ }
      }
    ],
    "count": 1
  }
  ```

### `GET /api/v1/client/social/friends/requests`
List pending incoming and outgoing friend requests (`status = 'pending'`, ordered `created_at DESC`).
- **Response `200`:**
  ```json
  {
    "incoming": [
      {
        "id": "freq_1234567890abcdef1234",
        "direction": "incoming",
        "status": "pending",
        "senderUuid": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        "recipientUuid": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "createdAtIso": "2026-12-13T12:00:00.000Z",
        "updatedAtIso": "2026-12-13T12:00:00.000Z",
        "respondedAtIso": null,
        "player": { /* SocialPlayerCardDto */ }
      }
    ],
    "outgoing": []
  }
  ```

### `POST /api/v1/client/social/friends/requests`
Send a friend request or auto-accept if an opposing pending request already exists.
- **Request JSON:** (provide UUID or username; aliases accepted)
  ```json
  {
    "targetUuid": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
  }
  ```
  Accepted keys: `targetUuid` or `minecraftUuid` (32-char UUID), or `targetUsername` or `username` (`[a-z0-9_]{1,32}` case-insensitive).
- **Friend Request Lifecycle Rules (inside DB transaction):**
  1. Target must exist in verified registry (`404 PLAYER_NOT_FOUND`).
  2. Rejects self (`400 SELF_ACTION_NOT_ALLOWED`).
  3. Rejects if blocked by either party (`403 USER_BLOCKED`).
  4. Rejects if already friends (`409 ALREADY_FRIENDS`).
  5. Rejects if caller already has a pending request to target (`409 REQUEST_ALREADY_SENT`).
  6. **Mutual auto-accept:** If target already sent a pending request to caller, atomically marks that reverse request `status = 'accepted'`, inserts the canonical `maple_friendships` row, and returns **HTTP `200`**:
     ```json
     {
       "ok": true,
       "action": "accepted_mutual",
       "request": { "...status": "accepted", "direction": "incoming" },
       "friendship": { "friendshipId": "fr_...", "sinceIso": "...", "player": {}, "presence": {} }
     }
     ```
  7. Otherwise checks recipient's `friendRequestsPolicy`:
     - `'nobody'` → `403 FRIEND_REQUESTS_DISABLED`
     - `'friends_of_friends'` → requires at least one shared mutual friend (`403 FRIEND_REQUESTS_RESTRICTED`)
     - Note: privacy check happens **after** mutual auto-accept, so answering an incoming request by sending a request back always succeeds even if the recipient later restricted requests.
  8. Creates pending request and returns **HTTP `201`**:
     ```json
     {
       "ok": true,
       "action": "request_sent",
       "request": { "id": "freq_...", "direction": "outgoing", "status": "pending", "...": "..." },
       "friendship": null
     }
     ```
- **Errors:** `400 VALIDATION_ERROR`, `400 INVALID_UUID`, `400 INVALID_USERNAME`, `400 SELF_ACTION_NOT_ALLOWED`, `403 USER_BLOCKED`, `403 FRIEND_REQUESTS_DISABLED`, `403 FRIEND_REQUESTS_RESTRICTED`, `404 PLAYER_NOT_FOUND`, `409 ALREADY_FRIENDS`, `409 REQUEST_ALREADY_SENT`.

### `POST /api/v1/client/social/friends/requests/:requestId/accept`
Accept an incoming pending friend request (recipient only).
- **Request Body:** None required.
- **Response `200`:**
  ```json
  {
    "ok": true,
    "action": "accept",
    "requestId": "freq_...",
    "friendship": {
      "friendshipId": "fr_...",
      "sinceIso": "2026-12-13T12:00:00.000Z",
      "player": { /* SocialPlayerCardDto */ },
      "presence": { /* SocialPresenceDto */ }
    }
  }
  ```
- **Errors:** `400 VALIDATION_ERROR`, `403 FORBIDDEN` (not recipient), `403 USER_BLOCKED`, `404 REQUEST_NOT_FOUND`, `409 REQUEST_NOT_PENDING`.

### `POST /api/v1/client/social/friends/requests/:requestId/reject`
Reject an incoming pending friend request (recipient only).
- **Request Body:** None required.
- **Response `200`:**
  ```json
  {
    "ok": true,
    "action": "reject",
    "requestId": "freq_...",
    "friendship": null
  }
  ```
- **Errors:** `400 VALIDATION_ERROR`, `403 FORBIDDEN`, `404 REQUEST_NOT_FOUND`, `409 REQUEST_NOT_PENDING`.

### `DELETE /api/v1/client/social/friends/requests/:requestId`
Cancel an outgoing pending friend request (sender only).
- **Response `200`:**
  ```json
  {
    "ok": true,
    "cancelled": true,
    "requestId": "freq_..."
  }
  ```
- **Errors:** `400 VALIDATION_ERROR`, `403 FORBIDDEN`, `404 REQUEST_NOT_FOUND`, `409 REQUEST_NOT_PENDING`.

### `DELETE /api/v1/client/social/friends/:minecraftUuid`
Unfriend a player (deletes canonical friendship row for both players). Idempotent if not currently friends.
- **Response `200`:**
  ```json
  {
    "ok": true,
    "removed": true,
    "targetUuid": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
  }
  ```
- **Errors:** `400 INVALID_UUID`, `400 SELF_ACTION_NOT_ALLOWED`.

### `GET /api/v1/client/social/blocks`
List all players blocked by the caller (`ordered created_at DESC`).
- **Response `200`:**
  ```json
  {
    "blocks": [
      {
        "blockedUuid": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        "reason": "Muted",
        "createdAtIso": "2026-12-13T12:00:00.000Z",
        "player": { /* SocialPlayerCardDto | null */ }
      }
    ],
    "count": 1
  }
  ```

### `POST /api/v1/client/social/blocks`
Block a player. **Atomically:**
1. Upserts `maple_player_blocks` (`blocker_uuid`, `blocked_uuid`, `reason`, `created_at`).
2. Deletes any existing `maple_friendships` row between caller and target.
3. Marks any `pending` friend requests between caller and target in either direction as `status = 'cancelled'`.
- **Request JSON:**
  ```json
  {
    "targetUuid": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "reason": "Optional note up to 240 chars"
  }
  ```
  Accepted target keys: `targetUuid`, `minecraftUuid`, `targetUsername`, `username`. `reason` is optional and sanitized (control chars stripped, max 240 chars).
- **Response `201`:**
  ```json
  {
    "ok": true,
    "blockedUuid": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "createdAtIso": "2026-12-13T12:00:00.000Z"
  }
  ```
- **Errors:** `400 VALIDATION_ERROR`, `400 INVALID_UUID`, `400 INVALID_USERNAME`, `400 SELF_ACTION_NOT_ALLOWED`, `404 PLAYER_NOT_FOUND`.

### `DELETE /api/v1/client/social/blocks/:minecraftUuid`
Unblock a player. Does **not** automatically restore prior friendships or cancelled requests.
- **Response `200`:**
  ```json
  {
    "ok": true,
    "unblocked": true,
    "targetUuid": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
  }
  ```
- **Errors:** `400 INVALID_UUID`.

---

## 5. Online Presence, Heartbeat & TTL Expiry

### Presence States & Rules
- Valid `status` values: `"online"`, `"away"`, `"offline"`.
- Valid `clientSurface` values: `"launcher"`, `"mod"`, `"web"` (defaults to the caller's `authSource` if omitted on heartbeat).
- `serverAddress` validation:
  - Optional string or `null`, lowercased and trimmed, max `120` chars.
  - Must match `^([a-z0-9-]+(?:\.[a-z0-9-]+)*)(?::(\d{1,5}))?$` with optional port `1..65535` (URLs with schemes/paths like `https://...` are rejected with `400 VALIDATION_ERROR`).
- **Server TTL & Expiry:**
  - `PRESENCE_HEARTBEAT_TTL_MS = 120000` (**120 seconds**).
  - Recommended client heartbeat interval: **45–60 seconds** (and on state/server change + graceful `"offline"` on exit).
  - When `status` is `"online"` or `"away"`: `expiresAtIso = now + 120s`.
  - When `status` is `"offline"`: `expiresAtIso` is set to `now` (immediately expired), `serverAddress` is forced to `null`, `clientSurface` in response is `null`, and `expiresAtIso` in response is `null`.
  - On any read (`GET /presence`, `GET /friends`, `GET /conversations`, `GET /events`), if `expires_at <= now` or `expires_at` is missing, `computeEffectivePresence()` automatically resolves `status` to `"offline"`, `serverAddress` to `null`, `clientSurface` to `null`, and `expiresAtIso` to `null`.
- **Visibility Gating (`canViewPresence`):**
  1. `isSelf === true`: always visible (overrides `'nobody'`).
  2. `isBlocked === true` (either direction): always hidden.
  3. Target `presencePolicy === 'everyone'`: visible.
  4. Target `presencePolicy === 'friends'`: visible only if `isFriend === true`.
  5. Target `presencePolicy === 'nobody'`: hidden.
  - Hidden targets return `{ minecraftUuid, status: 'offline', clientSurface: null, serverAddress: null, lastSeenAtIso: null, expiresAtIso: null, hidden: true }`.

### `POST /api/v1/client/social/presence/heartbeat`
- **Request JSON:**
  ```json
  {
    "status": "online",
    "clientSurface": "mod",
    "serverAddress": "play.mapleclient.net:25565"
  }
  ```
  All fields are optional (`status` defaults to `"online"`, `clientSurface` defaults to caller's credential type `'launcher' | 'mod' | 'web'`, `serverAddress` defaults to `null`).
- **Response `200`:**
  ```json
  {
    "ok": true,
    "presence": { /* SocialPresenceDto */ }
  }
  ```
- **Errors:** `400 VALIDATION_ERROR`.

### `GET /api/v1/client/social/presence`
Batch lookup presence for up to **50** unique UUIDs.
- **Query Params:** `uuids` (required; comma-separated or repeated `?uuids=a&uuids=b`; normalized, deduplicated, capped at 50).
- **Response `200`:**
  ```json
  {
    "presences": {
      "11111111111111111111111111111111": { /* SocialPresenceDto */ }
    },
    "items": [ /* SocialPresenceDto[] */ ]
  }
  ```
- **Errors:** `400 VALIDATION_ERROR` if no valid/non-empty `uuids` query parameter is provided.

---

## 6. 1-to-1 Conversations, Messaging, Pagination & Read Receipts

### Canonical Conversations
- `maple_dm_conversations` enforces `participant_a_uuid < participant_b_uuid` with a `UNIQUE (participant_a_uuid, participant_b_uuid)` constraint, so only **one** 1-to-1 conversation can ever exist between any two players.
- Conversation ID format: `dm_<20 hex chars>`.
- Message ID format: `msg_<15-digit ms>_<4-hex seq>_<8-hex rand>` (monotonically sortable within the same millisecond).

### `GET /api/v1/client/social/conversations`
List caller's conversations ordered by `COALESCE(last_message_at, updated_at) DESC, id DESC`.
- **Query Params:** `limit` (optional, default `50`, clamped `1..100`).
- **Response `200`:**
  ```json
  {
    "conversations": [
      {
        "id": "dm_0123456789abcdef0123",
        "peerUuid": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        "peer": { /* SocialPlayerCardDto */ },
        "peerPresence": { /* SocialPresenceDto */ },
        "lastMessageId": "msg_001765627200000_0000_a1b2c3d4",
        "lastMessagePreview": "Hey Alice, wanna queue duos?",
        "lastMessageAtIso": "2026-12-13T12:00:00.000Z",
        "unreadCount": 2,
        "lastReadMessageId": null,
        "lastReadAtIso": null,
        "canSendDirectMessage": true,
        "dmDisabledReason": null,
        "createdAtIso": "2026-12-13T11:59:00.000Z",
        "updatedAtIso": "2026-12-13T12:00:00.000Z"
      }
    ]
  }
  ```
  - Note: If a block exists or recipient's `dmPolicy` now disallows DMs, existing conversations remain readable in the list with `canSendDirectMessage: false` and `dmDisabledReason` populated.

### `POST /api/v1/client/social/conversations`
Open or retrieve the canonical 1-to-1 conversation with a verified player.
- **Request JSON:**
  ```json
  {
    "peerUuid": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
  }
  ```
  Accepted keys: `peerUuid` or `targetUuid`, or `peerUsername` or `targetUsername`.
- **Rules:**
  - Rejects self (`400 SELF_ACTION_NOT_ALLOWED`), unknown player (`404 PLAYER_NOT_FOUND`), and any active block in either direction (`403 USER_BLOCKED`).
  - If the conversation does **not** exist yet, checks peer's `dmPolicy`:
    - `'nobody'` → `403 DM_DISABLED`
    - `'friends'` (and not friends) → `403 FRIENDS_ONLY_DM`
  - If the conversation already exists (and no block exists), returns it with **HTTP `200` (`created: false`)**; if newly inserted, returns **HTTP `201` (`created: true`)**.
- **Response `200` / `201`:**
  ```json
  {
    "ok": true,
    "created": true,
    "conversation": { /* DmConversationDto */ }
  }
  ```

### `GET /api/v1/client/social/conversations/:conversationId/messages`
Fetch messages for a conversation using opaque base64url cursor pagination (`created_at`, `id` composite tie-breaker). Only participants may read (`403 FORBIDDEN`). Deleted messages (`deleted_at IS NOT NULL`) are filtered out.
- **Query Params:**
  - `before` (optional cursor string; fetch older messages strictly before cursor, returned oldest → newest)
  - `after` (optional cursor string; fetch newer messages strictly after cursor, returned oldest → newest)
  - Note: Specifying **both** `before` and `after` returns `400 INVALID_CURSOR`.
  - `limit` (optional, default `50`, clamped `1..100`)
- **Default Behavior (no cursor):** Fetches the latest `limit` messages and reverses them so `messages` is always ordered **chronologically (oldest → newest)**.
- **Response `200`:**
  ```json
  {
    "ok": true,
    "conversationId": "dm_0123456789abcdef0123",
    "messages": [
      {
        "id": "msg_001765627200000_0000_a1b2c3d4",
        "conversationId": "dm_0123456789abcdef0123",
        "senderUuid": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        "recipientUuid": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "body": "Hey Alice, wanna queue duos?",
        "clientNonce": "msg-nonce-1",
        "createdAtIso": "2026-12-13T12:00:00.000Z",
        "editedAtIso": null,
        "deletedAtIso": null
      }
    ],
    "hasMore": false,
    "prevCursor": "eyJjIjoiMjAyNi0xMi0xM1QxMjowMDowMC4wMDBaIiwiaSI6Im1zZ18uLi4ifQ",
    "nextCursor": "eyJjIjoiMjAyNi0xMi0xM1QxMjowMDowMC4wMDBaIiwiaSI6Im1zZ18uLi4ifQ"
  }
  ```
  - `prevCursor` encodes the **first** (oldest) message in `messages` (pass as `?before=<prevCursor>` to scroll up).
  - `nextCursor` encodes the **last** (newest) message in `messages` (pass as `?after=<nextCursor>` to fetch newer messages).
  - Both cursors are `null` when `messages` is empty.
- **Errors:** `400 INVALID_CURSOR`, `403 FORBIDDEN`, `404 CONVERSATION_NOT_FOUND`.

### `POST /api/v1/client/social/conversations/:conversationId/messages`
Send a plain-text 1-to-1 direct message.
- **Request JSON:**
  ```json
  {
    "body": "Hey Alice, wanna queue duos?",
    "clientNonce": "optional-idempotency-key-1"
  }
  ```
- **Validation & Business Rules:**
  - `body`: required string; NUL (`\0`) rejected; `\r\n`/`\r` normalized to `\n`, tabs to spaces, other ASCII control chars `< 32` / `127` stripped, trimmed; length must be `1..1000` chars (`MAX_DM_BODY_LENGTH = 1000`). Conversation preview collapses whitespace and truncates at 120 chars (`...`).
  - `clientNonce`: optional string (empty/null/omitted treated as `null`), must match `/^[A-Za-z0-9._:-]{1,80}$/` (`400 VALIDATION_ERROR`).
  - Participant check (`404 CONVERSATION_NOT_FOUND`, `403 FORBIDDEN`).
  - Block & recipient `dmPolicy` check: `403 USER_BLOCKED`, `403 DM_DISABLED`, or `403 FRIENDS_ONLY_DM`.
  - **Idempotency:** Checked on `(conversation_id, sender_uuid, client_nonce)` (backed by unique index `idx_dm_msg_client_nonce`). If a retry matches an existing `(conversationId, callerUuid, clientNonce)`, returns **HTTP `200`** with `deduplicated: true` and the original `message` without inserting a duplicate or re-triggering side effects.
  - On new insert: inserts message, updates conversation `last_message_*` metadata, automatically advances the **sender's** read marker in `maple_dm_read_states` to this `messageId`, and returns **HTTP `201`** with `deduplicated: false`.
- **Response `201` (new) or `200` (deduplicated retry):**
  ```json
  {
    "ok": true,
    "deduplicated": false,
    "message": { /* DmMessageDto */ }
  }
  ```

### `POST /api/v1/client/social/conversations/:conversationId/read`
Advance the caller's read marker and recompute `unreadCount`.
- **Request JSON:**
  ```json
  {
    "lastReadMessageId": "msg_001765627200000_0000_a1b2c3d4"
  }
  ```
  `lastReadMessageId` is optional; when omitted or empty, defaults to the conversation's `last_message_id` / `last_message_at` (or current timestamp if the conversation has no messages yet).
- **Unread Calculation Rule:** `unreadCount` counts non-deleted messages in the conversation where `sender_uuid <> callerUuid` and `(created_at > last_read_at OR (created_at = last_read_at AND id > last_read_message_id))` (or all non-deleted messages from the peer if the caller has no read-state row yet).
- **Response `200`:**
  ```json
  {
    "ok": true,
    "conversationId": "dm_0123456789abcdef0123",
    "lastReadMessageId": "msg_001765627200000_0000_a1b2c3d4",
    "lastReadAtIso": "2026-12-13T12:00:00.000Z",
    "unreadCount": 0
  }
  ```
- **Errors:** `403 FORBIDDEN`, `404 CONVERSATION_NOT_FOUND`, `404 MESSAGE_NOT_FOUND` (if `lastReadMessageId` does not belong to this conversation).

---

## 7. Incremental Delta Event Polling Protocol (No WebSockets)

### Why Polling Instead of WebSockets
`Maple-Website` runs on Vercel serverless functions (`api/index.js`). Stateful in-memory WebSocket rooms/connections are **not** implemented or persisted across serverless invocations. All real-time social updates use **`GET /api/v1/client/social/events`**.

### `GET /api/v1/client/social/events`
Poll incremental social events strictly after an ISO-8601 timestamp (`Cache-Control: no-store`).
- **Query Params:**
  - `after` (optional ISO-8601 timestamp; defaults to `serverNow - 60s`. Invalid date returns `400 VALIDATION_ERROR`).
  - `limit` (optional, default `60`, clamped `1..100`).
- **Recommended Polling Cadence:**
  - **3–5s** while a DM thread or social drawer is actively open.
  - **15–30s** in background/launcher idle state.
  - Always pass the returned `cursorIso` as `?after=<cursorIso>` on the subsequent poll. If `hasMore === true`, poll again immediately with `cursorIso` to drain the backlog.
- **Event Types Included:**
  1. `dm_message`: DMs sent or received by caller (`created_at > afterIso`, `deleted_at IS NULL`, blocked peers excluded).
  2. `friend_request`: Friend requests involving caller (`updated_at > afterIso`, any status `'pending' | 'accepted' | 'rejected' | 'cancelled'`, blocked peers excluded).
  3. `friendship_created`: New friendships involving caller (`created_at > afterIso`, blocked peers excluded).
  4. `presence_update`: Friends' presence rows with `updated_at > afterIso`, evaluated through `getBatchPresence()` (respecting privacy policy & blocks; `hidden === true` updates are omitted).
- **Cursor Semantics:** Events are merged and sorted ascending by `occurredAtIso`. If `events.length > limit`, `hasMore` is `true` and `cursorIso` is the `occurredAtIso` of the last returned event; otherwise `cursorIso` advances to `max(serverTimeIso, lastEventIso)`.
- **Response `200`:**
  ```json
  {
    "ok": true,
    "afterIso": "2026-12-13T11:59:00.000Z",
    "cursorIso": "2026-12-13T12:00:05.000Z",
    "serverTimeIso": "2026-12-13T12:00:05.000Z",
    "hasMore": false,
    "events": [
      {
        "type": "dm_message",
        "occurredAtIso": "2026-12-13T12:00:01.000Z",
        "conversationId": "dm_0123456789abcdef0123",
        "message": { /* DmMessageDto */ }
      },
      {
        "type": "friend_request",
        "occurredAtIso": "2026-12-13T12:00:02.000Z",
        "requestId": "freq_...",
        "status": "pending",
        "senderUuid": "...",
        "recipientUuid": "..."
      },
      {
        "type": "friendship_created",
        "occurredAtIso": "2026-12-13T12:00:03.000Z",
        "friendshipId": "fr_...",
        "friendUuid": "..."
      },
      {
        "type": "presence_update",
        "occurredAtIso": "2026-12-13T12:00:04.000Z",
        "presence": { /* SocialPresenceDto */ }
      }
    ]
  }
  ```

---

## 8. Privacy Settings & Safety / Abuse Moderation

### `GET /api/v1/client/social/privacy`
- **Response `200`:** `{ "settings": { /* SocialPrivacySettingsDto */ } }`

### `PATCH /api/v1/client/social/privacy`
Update one or more privacy policies (`friendRequestsPolicy`, `presencePolicy`, `dmPolicy`).
- **Request JSON:** (at least one field must be provided)
  ```json
  {
    "friendRequestsPolicy": "friends_of_friends",
    "presencePolicy": "friends",
    "dmPolicy": "friends"
  }
  ```
- **Response `200`:** `{ "ok": true, "settings": { /* SocialPrivacySettingsDto */ } }`
- **Errors:** `400 VALIDATION_ERROR` if no recognized field is provided or any enum value is invalid.

### `POST /api/v1/client/social/reports`
Submit a player or DM abuse report (`status: "open"`).
- **Request JSON:**
  ```json
  {
    "reportedUuid": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "category": "spam",
    "reason": "Clear description between 4 and 1000 characters",
    "conversationId": "dm_0123456789abcdef0123",
    "messageId": "msg_001765627200000_0000_a1b2c3d4"
  }
  ```
  - Target: `reportedUuid` or `reportedUsername`. Rejects self-reports (`400 SELF_ACTION_NOT_ALLOWED`).
  - `category`: `"spam" | "harassment" | "impersonation" | "scam" | "inappropriate_content" | "other"`.
  - `reason`: sanitized string, `4..1000` chars.
  - `conversationId` & `messageId` (optional): caller must be a participant of the referenced conversation/message (`403 FORBIDDEN`). When `messageId` is supplied, the server snapshots up to 400 chars into immutable `messageExcerpt` and aligns `conversationId` to the message's conversation.
- **Response `201`:**
  ```json
  {
    "ok": true,
    "report": {
      "id": "srep_...",
      "reporterUuid": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "reporterUsername": "Alice_MC",
      "reportedUuid": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      "reportedUsername": "Bob_Builder",
      "category": "spam",
      "reason": "...",
      "conversationId": "dm_...",
      "messageId": "msg_...",
      "messageExcerpt": "Hey Alice, wanna queue duos?",
      "status": "open",
      "reviewedByUserId": null,
      "reviewNote": null,
      "createdAtIso": "2026-12-13T12:00:00.000Z",
      "updatedAtIso": "2026-12-13T12:00:00.000Z",
      "resolvedAtIso": null
    }
  }
  ```
- **Errors:** `400 VALIDATION_ERROR`, `400 INVALID_UUID`, `400 INVALID_USERNAME`, `400 SELF_ACTION_NOT_ALLOWED`, `403 FORBIDDEN`, `404 PLAYER_NOT_FOUND`, `404 CONVERSATION_NOT_FOUND`, `404 MESSAGE_NOT_FOUND`.

### `GET /api/v1/staff/social/reports` *(Staff Website Session Only)*
- **Query Params:** `status` (`"open" | "reviewing" | "resolved" | "dismissed" | "all"`, defaults to `"all"` if invalid/omitted), `limit` (default `50`, clamped `1..200`).
- **Response `200`:** `{ "reports": [ /* SocialReportDto[] */ ] }`

### `PATCH /api/v1/staff/social/reports/:id` *(Staff Website Session + CSRF Only)*
- **Request JSON:**
  ```json
  {
    "status": "resolved",
    "reviewNote": "Optional note up to 1000 chars"
  }
  ```
  - `status` (required): `"open" | "reviewing" | "resolved" | "dismissed"`. Setting `"resolved"` or `"dismissed"` stamps `resolvedAtIso`.
- **Response `200`:** `{ "ok": true, "report": { /* SocialReportDto */ } }`
- **Errors:** `400 VALIDATION_ERROR`, `403 FORBIDDEN`, `404 REPORT_NOT_FOUND`.

---

## 9. Rate Limits & Error Reference

### Per-UUID Sliding-Window Rate Limits (`60s` window)
Keyed by `req.socialAuth.minecraftUuid` (falling back to IP only if unauthenticated). Every response includes `X-RateLimit-Limit` and `X-RateLimit-Remaining`. Exceeded limits return `Retry-After` (seconds) and HTTP **`429`**:

| Limiter Bucket | Limit / 60s | Endpoints |
|---|---|---|
| `maple-social-read` | `120` | `GET /players/search`, `GET /relationship/:uuid`, `GET /friends`, `GET /friends/requests`, `GET /blocks`, `GET /presence`, `GET /conversations`, `GET /conversations/:id/messages`, `GET /events`, `GET /privacy` |
| `maple-social-heartbeat` | `60` | `POST /presence/heartbeat` |
| `maple-social-write` | `60` | `POST /friends/requests`, `POST /friends/requests/:id/accept`, `POST /friends/requests/:id/reject`, `DELETE /friends/requests/:id`, `DELETE /friends/:uuid`, `POST /blocks`, `DELETE /blocks/:uuid`, `POST /conversations`, `POST /conversations/:id/read`, `PATCH /privacy` |
| `maple-social-dm-send` | `45` | `POST /conversations/:id/messages` |
| `maple-social-report` | `15` | `POST /reports` |

Rate-limit error response (`429`):
```json
{
  "error": "Too many requests. Please wait before trying again.",
  "code": "RATE_LIMITED",
  "status": 429,
  "retryAfterSeconds": 12
}
```

### Standard Error Envelope & All Implemented Codes
All social endpoints return:
```json
{
  "error": "Human-readable description",
  "code": "ERROR_CODE",
  "status": 400
}
```
Complete list of implemented `code` values in `socialRoutes.ts` & `socialRepo.ts`:
- `UNAUTHORIZED` (`401`) — Invalid/expired token or missing auth session.
- `MINECRAFT_VERIFICATION_REQUIRED` (`403`) — Website cookie lacks a Microsoft-verified Minecraft link.
- `FORBIDDEN` (`403`) — Caller is not the recipient/sender/participant of the resource, or lacks staff permissions.
- `USER_BLOCKED` (`403`) — Active block exists in either direction between caller and target.
- `FRIEND_REQUESTS_DISABLED` (`403`) — Recipient `friendRequestsPolicy === 'nobody'`.
- `FRIEND_REQUESTS_RESTRICTED` (`403`) — Recipient `friendRequestsPolicy === 'friends_of_friends'` and players share no mutual friend.
- `DM_DISABLED` (`403`) — Recipient `dmPolicy === 'nobody'`.
- `FRIENDS_ONLY_DM` (`403`) — Recipient `dmPolicy === 'friends'` and players are not friends.
- `VALIDATION_ERROR` (`400`) — Invalid or missing parameters/body fields, invalid enum, message length `0` or `> 1000`, invalid `clientNonce`, invalid `serverAddress`, or invalid `after` timestamp.
- `INVALID_UUID` (`400`) — Path/target UUID is not a valid 32-char hex UUID.
- `INVALID_USERNAME` (`400`) — Target username does not match `[a-z0-9_]{1,32}`.
- `INVALID_CURSOR` (`400`) — Malformed `before`/`after` cursor or both supplied together.
- `SELF_ACTION_NOT_ALLOWED` (`400`) — Attempting to friend, unfriend, block, DM, or report yourself.
- `PLAYER_NOT_FOUND` (`404`) — Target UUID/username not present in Maple's verified player registry.
- `REQUEST_NOT_FOUND` (`404`) — Friend request ID not found.
- `CONVERSATION_NOT_FOUND` (`404`) — DM conversation ID not found.
- `MESSAGE_NOT_FOUND` (`404`) — Message ID not found or does not belong to the specified conversation.
- `REPORT_NOT_FOUND` (`404`) — Social report ID not found.
- `ALREADY_FRIENDS` (`409`) — Players are already friends.
- `REQUEST_ALREADY_SENT` (`409`) — Caller already has a pending request to target.
- `REQUEST_NOT_PENDING` (`409`) — Request has already been `accepted`, `rejected`, or `cancelled`.
- `RATE_LIMITED` (`429`) — Sliding-window rate limit exceeded (`retryAfterSeconds` included).
- `INTERNAL_ERROR` (`500`) — Unexpected server or database failure.
