import crypto from 'node:crypto';
import {
  SERVER_BANNER_MAX_BYTES,
  inspectServerBanner,
  normalizeServerAddress,
  type ServerBannerDto,
  type ServerBannerImage,
} from '../../shared/serverBanner.ts';
import type {MapleDatabase, SqlExecutor} from '../db/client.ts';
import {insertPartnerAdminAuditLog} from './partnersRepo.ts';

/** Without the picture itself, which is only read when it is served. */
const META_COLUMNS = `id, address, label, mime_type, content_hash, width, height, size_bytes, updated_by_handle, updated_at`;

interface BannerMetaRow extends Record<string, unknown> {
  id: string;
  address: string;
  label: string;
  mime_type: string;
  content_hash: string;
  width: number;
  height: number;
  size_bytes: number;
  updated_by_handle: string | null;
  updated_at: string;
}

type Actor = {userId: string; handle: string};
type Failure = {ok: false; status: number; error: string};
type Picture = ServerBannerImage & {base64: string; hash: string; sizeBytes: number};

function imagePath(row: Pick<BannerMetaRow, 'id' | 'content_hash' | 'mime_type'>): string {
  const extension = row.mime_type === 'image/png' ? 'png' : 'jpg';
  return `/api/v1/public/server-banners/${row.id}/${row.content_hash}.${extension}`;
}

function decodePicture(raw: string): ({ok: true} & Picture) | Failure {
  const base64 = raw.trim().replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
  if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    return {ok: false, status: 400, error: 'Choose a banner image.'};
  }
  const buffer = Buffer.from(base64, 'base64');
  const checked = inspectServerBanner(buffer);
  if (!checked.ok) {
    return {ok: false, status: buffer.length > SERVER_BANNER_MAX_BYTES ? 413 : 400, error: checked.error};
  }
  return {
    ok: true,
    ...checked.image,
    base64: buffer.toString('base64'),
    hash: crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 24),
    sizeBytes: buffer.length,
  };
}

async function publishedPartnerAddresses(db: SqlExecutor): Promise<Set<string>> {
  const rows = await db.queryAll<{minecraft_address: string}>(
    `SELECT minecraft_address FROM partner_servers WHERE status = 'published'`,
  );
  return new Set(rows.map((row) => normalizeServerAddress(row.minecraft_address) ?? row.minecraft_address));
}

async function findBanner(db: SqlExecutor, id: string): Promise<BannerMetaRow | null> {
  return db.queryOne<BannerMetaRow>(`SELECT ${META_COLUMNS} FROM server_banners WHERE id = $1 LIMIT 1`, [id]);
}

async function addressTaken(db: SqlExecutor, address: string, exceptId = ''): Promise<boolean> {
  const row = await db.queryOne<{id: string}>(
    `SELECT id FROM server_banners WHERE address = $1 AND id <> $2 LIMIT 1`,
    [address, exceptId],
  );
  return row !== null && row !== undefined;
}

const INVALID_ADDRESS: Failure = {
  ok: false,
  status: 400,
  error: 'Enter the address as players type it, such as play.example.com or play.example.com:25566.',
};
const TAKEN_ADDRESS: Failure = {
  ok: false,
  status: 409,
  error: 'This address already has a banner. Replace the picture of that banner instead.',
};

function audit(db: MapleDatabase, actor: Actor, row: {id: string; address: string}, action: string, reason: string) {
  return insertPartnerAdminAuditLog(db, {
    actorUserId: actor.userId,
    actorHandle: actor.handle,
    targetId: row.id,
    targetLabel: row.address,
    actionType: action,
    reason,
  }).catch(() => null);
}

export async function listServerBanners(db: SqlExecutor): Promise<ServerBannerDto[]> {
  const [rows, partners] = await Promise.all([
    db.queryAll<BannerMetaRow>(`SELECT ${META_COLUMNS} FROM server_banners ORDER BY address ASC`),
    publishedPartnerAddresses(db),
  ]);
  return rows.map((row) => ({
    id: row.id,
    address: row.address,
    label: row.label,
    imagePath: imagePath(row),
    width: Number(row.width),
    height: Number(row.height),
    sizeBytes: Number(row.size_bytes),
    isPartner: partners.has(row.address),
    updatedByHandle: row.updated_by_handle ?? null,
    updatedAtIso: row.updated_at,
  }));
}

/** Address to full https address of the picture, for the game and the launcher. */
export async function loadServerBannerUrls(db: SqlExecutor, siteUrl: string): Promise<Map<string, string>> {
  const rows = await db.queryAll<BannerMetaRow>(`SELECT ${META_COLUMNS} FROM server_banners ORDER BY address ASC`);
  const base = siteUrl.replace(/\/+$/, '');
  return new Map(rows.map((row) => [row.address, `${base}${imagePath(row)}`]));
}

/**
 * Puts banners on partner servers and lists the rest on their own, so that a banner never makes a server look like a partner.
 */
export function assignServerBanners<T extends {minecraftAddress: string}>(
  partners: T[],
  bannerUrls: ReadonlyMap<string, string>,
): {servers: Array<T & {bannerUrl: string | null}>; banners: Array<{address: string; bannerUrl: string}>} {
  const partnerAddresses = new Set<string>();
  const servers = partners.map((partner) => {
    const address = normalizeServerAddress(partner.minecraftAddress);
    if (address) partnerAddresses.add(address);
    return {...partner, bannerUrl: (address && bannerUrls.get(address)) || null};
  });
  const banners = [...bannerUrls]
    .filter(([address]) => !partnerAddresses.has(address))
    .map(([address, bannerUrl]) => ({address, bannerUrl}));
  return {servers, banners};
}

export async function createServerBanner(
  db: MapleDatabase,
  actor: Actor,
  input: {address: string; label: string; dataUrl: string},
): Promise<{ok: true; id: string} | Failure> {
  const address = normalizeServerAddress(input.address);
  if (!address) return INVALID_ADDRESS;
  const picture = decodePicture(input.dataUrl);
  if (!picture.ok) return picture;
  if (await addressTaken(db, address)) return TAKEN_ADDRESS;

  const id = `sban_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const nowIso = new Date().toISOString();
  await db.execute(
    `INSERT INTO server_banners (
       id, address, label, mime_type, data_base64, content_hash, width, height, size_bytes,
       updated_by_handle, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)`,
    [
      id,
      address,
      input.label.trim().slice(0, 80),
      picture.mimeType,
      picture.base64,
      picture.hash,
      picture.width,
      picture.height,
      picture.sizeBytes,
      actor.handle,
      nowIso,
    ],
  );
  await audit(db, actor, {id, address}, 'server_banner_created', `Added a server list banner for ${address}`);
  return {ok: true, id};
}

export async function updateServerBanner(
  db: MapleDatabase,
  actor: Actor,
  id: string,
  patch: {address?: string; label?: string; dataUrl?: string},
): Promise<{ok: true} | Failure> {
  const existing = await findBanner(db, id);
  if (!existing) return {ok: false, status: 404, error: 'Banner not found.'};
  const address = patch.address === undefined ? existing.address : normalizeServerAddress(patch.address);
  if (!address) return INVALID_ADDRESS;
  if (address !== existing.address && (await addressTaken(db, address, id))) return TAKEN_ADDRESS;
  const label = patch.label === undefined ? existing.label : patch.label.trim().slice(0, 80);
  const nowIso = new Date().toISOString();

  if (patch.dataUrl === undefined) {
    await db.execute(
      `UPDATE server_banners SET address = $1, label = $2, updated_by_handle = $3, updated_at = $4 WHERE id = $5`,
      [address, label, actor.handle, nowIso, id],
    );
  } else {
    const picture = decodePicture(patch.dataUrl);
    if (!picture.ok) return picture;
    await db.execute(
      `UPDATE server_banners
       SET address = $1, label = $2, mime_type = $3, data_base64 = $4, content_hash = $5,
           width = $6, height = $7, size_bytes = $8, updated_by_handle = $9, updated_at = $10
       WHERE id = $11`,
      [
        address,
        label,
        picture.mimeType,
        picture.base64,
        picture.hash,
        picture.width,
        picture.height,
        picture.sizeBytes,
        actor.handle,
        nowIso,
        id,
      ],
    );
  }
  const change = patch.dataUrl === undefined ? 'Changed the details of' : 'Replaced the picture of';
  await audit(db, actor, {id, address}, 'server_banner_updated', `${change} the server list banner for ${address}`);
  return {ok: true};
}

export async function deleteServerBanner(db: MapleDatabase, actor: Actor, id: string): Promise<{ok: true} | Failure> {
  const existing = await findBanner(db, id);
  if (!existing) return {ok: false, status: 404, error: 'Banner not found.'};
  await db.execute(`DELETE FROM server_banners WHERE id = $1`, [id]);
  await audit(db, actor, existing, 'server_banner_deleted', `Removed the server list banner for ${existing.address}`);
  return {ok: true};
}

/** Null when the banner is gone or the address belongs to an earlier picture. */
export async function getServerBannerImage(
  db: SqlExecutor,
  id: string,
  fileName: string,
): Promise<{mimeType: string; buffer: Buffer} | null> {
  const row = await db.queryOne<BannerMetaRow & {data_base64: string}>(
    `SELECT ${META_COLUMNS}, data_base64 FROM server_banners WHERE id = $1 LIMIT 1`,
    [id],
  );
  if (!row || !imagePath(row).endsWith(`/${fileName}`)) return null;
  return {mimeType: row.mime_type, buffer: Buffer.from(row.data_base64, 'base64')};
}
