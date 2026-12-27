import type {Express, Request, Response} from 'express';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {
  getStoreCosmeticById,
  getStoreCosmeticPreviewImage,
  getStoreCosmeticSummaryByIdOrSlug,
} from '../services/cosmeticsRepo.ts';
import {renderCosmeticOgCardPng, renderPlayerOgCardPng} from '../utils/ogCardRenderer.ts';

const COSMETIC_CATEGORY_LABELS: Record<string, string> = {
  cloaks: 'Cape',
  wings: 'Wings',
  hats: 'Hat',
  back_items: 'Back Item',
  nametags: 'Nametag',
  pets: 'Pet',
  other: 'Cosmetic',
};

function decodeDataUriToBuffer(dataUri: string | null | undefined): Buffer | null {
  if (!dataUri || !dataUri.startsWith('data:image/')) return null;
  const comma = dataUri.indexOf(',');
  if (comma < 0) return null;
  const meta = dataUri.slice(5, comma);
  const data = dataUri.slice(comma + 1);
  try {
    if (meta.includes(';base64')) {
      return Buffer.from(data, 'base64');
    }
    return Buffer.from(decodeURIComponent(data), 'utf8');
  } catch {
    return null;
  }
}

async function fetchPngWithTimeout(url: string, timeoutMs = 3500): Promise<Buffer | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {'User-Agent': 'MapleClientOG/1.0'},
    });
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('png')) return null;
    const arr = await res.arrayBuffer();
    if (arr.byteLength < 64 || arr.byteLength > 8 * 1024 * 1024) return null;
    return Buffer.from(arr);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export interface PublicOgPlayerInfo {
  displayName: string;
  mcUsername: string | null;
  mcUuid: string | null;
  rankLabel: string;
  rankColorHex: string;
}

export async function lookupPublicOgPlayer(
  db: MapleDatabase,
  identifier: string,
): Promise<PublicOgPlayerInfo | null> {
  const clean = identifier.trim().replace(/^@/, '');
  if (!clean || clean.length > 64) return null;
  const lower = clean.toLowerCase();
  const uuidNoDash = lower.replace(/-/g, '');

  const userRow = await db
    .queryOne<{
      id: string;
      handle: string;
      role: string;
      maple_plus: number | boolean;
      current_username: string | null;
      minecraft_uuid: string | null;
    }>(
      `SELECT u.id, u.handle, u.role, u.maple_plus,
              m.current_username, m.minecraft_uuid
       FROM maple_users u
       LEFT JOIN linked_minecraft_identities m ON m.user_id = u.id
       WHERE u.handle_lower = $1
          OR LOWER(COALESCE(m.current_username, '')) = $1
          OR REPLACE(LOWER(COALESCE(m.minecraft_uuid, '')), '-', '') = $2
       LIMIT 1`,
      [lower, uuidNoDash],
    )
    .catch(() => null);

  if (userRow) {
    let rankLabel = 'Member';
    let rankColorHex = '#E25303';
    if (userRow.role === 'admin') {
      rankLabel = 'Admin';
      rankColorHex = '#EF4444';
    } else if (userRow.role === 'staff') {
      rankLabel = 'Staff';
      rankColorHex = '#E25303';
    } else if (userRow.role === 'moderator') {
      rankLabel = 'Moderator';
      rankColorHex = '#06B6D4';
    } else if (userRow.maple_plus === 1 || userRow.maple_plus === true) {
      rankLabel = 'Maple+';
      rankColorHex = '#D97706';
    }

    return {
      displayName: userRow.current_username || userRow.handle,
      mcUsername: userRow.current_username || null,
      mcUuid: userRow.minecraft_uuid || null,
      rankLabel,
      rankColorHex,
    };
  }

  // Fallback for valid raw Minecraft usernames shared directly
  if (/^[a-zA-Z0-9_]{2,16}$/.test(clean)) {
    return {
      displayName: clean,
      mcUsername: clean,
      mcUuid: null,
      rankLabel: 'Player',
      rankColorHex: '#E25303',
    };
  }

  return null;
}

export function registerOgRoutes(
  app: Express,
  deps: {config: ServerConfig; db: MapleDatabase},
): void {
  const {db} = deps;

  app.get('/api/v1/og/player/:identifier', async (req: Request, res: Response) => {
    try {
      const rawId = typeof req.params.identifier === 'string' ? req.params.identifier : '';
      const cleanId = rawId.replace(/\.png$/i, '').trim();
      const player = await lookupPublicOgPlayer(db, cleanId);
      if (!player) {
        res.redirect(302, '/assets/og-maple-official.jpg');
        return;
      }

      const avatarTarget = player.mcUuid || player.mcUsername || player.displayName;
      const avatarPng = avatarTarget
        ? await fetchPngWithTimeout(
            `https://mc-heads.net/avatar/${encodeURIComponent(avatarTarget)}/256`,
          )
        : null;

      const card = renderPlayerOgCardPng({
        displayName: player.displayName,
        mcUsername: player.mcUsername,
        rankLabel: player.rankLabel,
        rankColorHex: player.rankColorHex,
        avatarPngBuffer: avatarPng,
      });

      res
        .status(200)
        .set({
          'Content-Type': 'image/png',
          'Cache-Control': 'public, max-age=1800, stale-while-revalidate=86400',
        })
        .send(card);
    } catch {
      res.redirect(302, '/assets/og-maple-official.jpg');
    }
  });

  app.get('/api/v1/og/cosmetic/:idOrSlug', async (req: Request, res: Response) => {
    try {
      const rawSlug = typeof req.params.idOrSlug === 'string' ? req.params.idOrSlug : '';
      const idOrSlug = rawSlug.replace(/\.png$/i, '').trim();
      if (!idOrSlug) {
        res.redirect(302, '/assets/og-maple-official.jpg');
        return;
      }

      const summary = await getStoreCosmeticSummaryByIdOrSlug(db, idOrSlug);
      if (!summary) {
        res.redirect(302, '/assets/og-maple-official.jpg');
        return;
      }

      let imageBuf: Buffer | null = null;
      const customPreview = await getStoreCosmeticPreviewImage(db, summary.id).catch(() => null);
      if (customPreview?.dataUri) {
        imageBuf = decodeDataUriToBuffer(customPreview.dataUri);
      }
      if (!imageBuf) {
        const full = await getStoreCosmeticById(db, summary.id, {
          includeUnpublished: false,
          includeArchived: false,
        }).catch(() => null);
        const rawSource = full?.bbmodel?.textures?.[0]?.source ?? null;
        imageBuf = decodeDataUriToBuffer(rawSource);
      }

      const isCape = summary.category === 'cloaks';
      const categoryLabel = COSMETIC_CATEGORY_LABELS[summary.category] ?? 'Cosmetic';
      const priceText =
        summary.priceShards > 0
          ? `${summary.priceShards.toLocaleString()} SHARDS`
          : summary.priceUsdCents && summary.priceUsdCents > 0
            ? `$${(summary.priceUsdCents / 100).toFixed(2)}`
            : 'FREE';

      const card = renderCosmeticOgCardPng({
        name: summary.name,
        categoryLabel,
        priceText,
        isCape,
        isAnimated: Boolean(summary.isAnimated),
        imagePngBuffer: imageBuf,
      });

      res
        .status(200)
        .set({
          'Content-Type': 'image/png',
          'Cache-Control': 'public, max-age=1800, stale-while-revalidate=86400',
        })
        .send(card);
    } catch {
      res.redirect(302, '/assets/og-maple-official.jpg');
    }
  });
}
