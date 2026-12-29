/**
 * Rules for banners behind a server's text in the game's server list.
 * The game reads banners with Java, so WebP, GIF, SVG and CMYK JPEG files can't be used.
 */
export const SERVER_BANNER_MAX_BYTES = 2 * 1024 * 1024;
export const SERVER_BANNER_MIN_WIDTH = 64;
export const SERVER_BANNER_MIN_HEIGHT = 16;
export const SERVER_BANNER_MAX_WIDTH = 4096;
export const SERVER_BANNER_MAX_HEIGHT = 2048;
/** The shape of a row in the game at its sharpest size. */
export const SERVER_BANNER_BEST_WIDTH = 1220;
export const SERVER_BANNER_BEST_HEIGHT = 128;

const DEFAULT_MINECRAFT_PORT = 25565;
const HOST_LABEL_RE = /^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?$/;

/**
 * One spelling per server: lower case, international names in their ASCII form, no trailing dot, no default port.
 * Null when the text can't be a server address.
 */
export function normalizeServerAddress(raw: string): string | null {
  const match = /^([^\s/:@?#\\[\]]+?)\.?(?::(\d{1,5}))?$/.exec(raw.trim());
  if (!match) return null;
  let host = match[1].toLowerCase();
  if (/[^\x21-\x7e]/.test(host)) {
    try {
      host = new URL(`http://${host}`).hostname;
    } catch {
      return null;
    }
  }
  if (host.length > 253 || !host.split('.').every((label) => HOST_LABEL_RE.test(label))) return null;
  const port = match[2] === undefined ? DEFAULT_MINECRAFT_PORT : Number(match[2]);
  if (port < 1 || port > 65535) return null;
  return port === DEFAULT_MINECRAFT_PORT ? host : `${host}:${port}`;
}

export interface ServerBannerImage {
  mimeType: 'image/png' | 'image/jpeg';
  width: number;
  height: number;
}

function readPng(bytes: Uint8Array): ServerBannerImage | null {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 33 || !signature.every((byte, i) => bytes[i] === byte)) return null;
  if (String.fromCharCode(...bytes.subarray(12, 16)) !== 'IHDR') return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {mimeType: 'image/png', width: view.getUint32(16), height: view.getUint32(20)};
}

function readJpeg(bytes: Uint8Array): (ServerBannerImage & {channels: number}) | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let at = 2;
  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1];
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2;
      continue;
    }
    // The picture data starts before any size was given.
    if (marker === 0xda || marker === 0xd9) return null;
    const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrame) {
      return {
        mimeType: 'image/jpeg',
        height: (bytes[at + 5] << 8) | bytes[at + 6],
        width: (bytes[at + 7] << 8) | bytes[at + 8],
        channels: bytes[at + 9],
      };
    }
    const length = (bytes[at + 2] << 8) | bytes[at + 3];
    if (length < 2) return null;
    at += 2 + length;
  }
  return null;
}

/** Checks a banner by its content, not by its name or by what the browser says it is. */
export function inspectServerBanner(
  bytes: Uint8Array,
): {ok: true; image: ServerBannerImage} | {ok: false; error: string} {
  if (bytes.length > SERVER_BANNER_MAX_BYTES) {
    return {ok: false, error: 'The banner must be 2 MB or smaller.'};
  }
  const jpeg = readJpeg(bytes);
  if (jpeg && jpeg.channels !== 1 && jpeg.channels !== 3) {
    return {ok: false, error: 'This JPEG uses print colors (CMYK). Save it as RGB and try again.'};
  }
  const found = readPng(bytes) ?? jpeg;
  if (!found) {
    return {ok: false, error: 'The banner must be a PNG or JPEG image. The game cannot read other formats.'};
  }
  const {mimeType, width, height} = found;
  if (
    width < SERVER_BANNER_MIN_WIDTH ||
    height < SERVER_BANNER_MIN_HEIGHT ||
    width > SERVER_BANNER_MAX_WIDTH ||
    height > SERVER_BANNER_MAX_HEIGHT
  ) {
    return {
      ok: false,
      error: `The banner is ${width} x ${height} pixels. It must be between ${SERVER_BANNER_MIN_WIDTH} x ${SERVER_BANNER_MIN_HEIGHT} and ${SERVER_BANNER_MAX_WIDTH} x ${SERVER_BANNER_MAX_HEIGHT}.`,
    };
  }
  return {ok: true, image: {mimeType, width, height}};
}

/** What the staff panel gets. */
export interface ServerBannerDto {
  id: string;
  address: string;
  label: string;
  /** Path on this website. It changes with every new picture. */
  imagePath: string;
  width: number;
  height: number;
  sizeBytes: number;
  /** True when a published partner has this address. Partners also get a star in the game. */
  isPartner: boolean;
  updatedByHandle: string | null;
  updatedAtIso: string;
}
