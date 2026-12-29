import type {MapleDatabase} from '../db/client.ts';
import {listActiveAnnouncements} from './announcementsRepo.ts';
import {listPartnerServers} from './partnersRepo.ts';

/** The game reads no more than this. */
const MAX_NEWS = 8;
const MAX_PARTNERS = 12;

/** What the dashboard in the game shows: "Maple dashboard configuration" (schema 1) in Maple-Client's docs/fabric-ui/DASHBOARD.md. */
export interface GameDashboardDto {
  schema: 1;
  store: {label: string; url: string; enabled: boolean};
  partners: Array<{id: string; name: string; address: string; tagline: string; iconUrl: string; featured: boolean; order: number}>;
  news: Array<{id: string; title: string; body: string; url: string; date: string; order: number}>;
}

/** On one line, as the game drops line breaks, and shortened between words. */
function gameText(raw: string, max: number): string {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** The game opens https addresses only, so paths on this website are completed. Empty when there is no usable address. */
function gameUrl(raw: string | null, siteUrl: string): string {
  if (!raw) return '';
  try {
    const url = new URL(raw, siteUrl);
    return url.protocol === 'https:' && !url.username && !url.password && url.href.length <= 300 ? url.href : '';
  } catch {
    return '';
  }
}

export async function getGameDashboard(
  db: MapleDatabase,
  site: {appUrl: string; storeUrl?: string},
): Promise<GameDashboardDto> {
  const [partners, announcements] = await Promise.all([
    listPartnerServers(db, {status: 'published'}),
    listActiveAnnouncements(db, undefined, MAX_NEWS),
  ]);
  const storeUrl = gameUrl(site.storeUrl ?? '/store', site.appUrl);
  return {
    schema: 1,
    store: {label: 'STORE', url: storeUrl, enabled: storeUrl !== ''},
    partners: partners.slice(0, MAX_PARTNERS).map((partner, order) => ({
      id: partner.slug.slice(0, 40),
      name: gameText(partner.name, 32),
      address: partner.minecraftAddress,
      tagline: gameText(partner.description, 80),
      iconUrl: gameUrl(partner.logoUrl, site.appUrl),
      featured: partner.isFeatured,
      order,
    })),
    news: announcements.map((item, order) => ({
      id: item.id,
      title: gameText(item.title, 80),
      body: gameText(item.body, 300),
      url: gameUrl(item.linkUrl, site.appUrl),
      date: item.createdAt,
      order,
    })),
  };
}
