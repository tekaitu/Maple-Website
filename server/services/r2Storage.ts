import crypto from 'node:crypto';
import type {ServerConfig} from '../config/env.ts';

export type R2Config = NonNullable<ServerConfig['r2']>;

export interface R2StorageClient {
  readonly configured: boolean;
  readonly publicDeliveryConfigured: boolean;
  readonly bucketName: string | null;
  readonly publicBaseUrl: string | null;
  getPublicUrl(key: string): string | null;
  putObject(params: {
    key: string;
    body: Buffer | string;
    contentType: string;
    cacheControl?: string;
    sha256Hex?: string;
    metadata?: Record<string, string>;
  }): Promise<{ok: true; key: string; url: string | null; etag: string | null; sha256: string} | {ok: false; error: string; status?: number}>;
  headObject(key: string): Promise<{ok: true; exists: boolean; contentLength: number | null; contentType: string | null; cacheControl: string | null; etag: string | null} | {ok: false; error: string}>;
  getObject(key: string): Promise<{ok: true; body: Buffer; contentType: string; etag: string | null} | {ok: false; notFound?: boolean; error: string}>;
  deleteObject(key: string): Promise<{ok: true} | {ok: false; error: string}>;
  createPresignedPutUrl(params: {
    key: string;
    contentType: string;
    expiresInSeconds?: number;
  }): {url: string; key: string; expiresAtIso: string; method: 'PUT'; headers: Record<string, string>} | null;
}

export const R2_IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
export const R2_PRIVATE_CACHE_CONTROL = 'private, max-age=0, no-store';

const SAFE_KEY_SEGMENT_RE = /^[a-zA-Z0-9._-]+$/;
const SAFE_PATH_SEGMENT_ENCODE_RE = /[!'()*]/g;
const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'application/json': 'json',
};

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    SAFE_PATH_SEGMENT_ENCODE_RE,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function encodeObjectKeyPath(key: string): string {
  return key
    .split('/')
    .map((seg) => encodeRfc3986(seg))
    .join('/');
}

export function assertSafeR2Key(rawKey: string): string {
  const key = rawKey.trim();
  if (!key || key.length > 512) {
    throw new Error('Invalid storage key length.');
  }
  if (key.startsWith('/')) {
    throw new Error('Storage key must not start with a leading slash.');
  }
  if (key.includes('\\') || key.includes('//') || key.includes('\0') || key.includes('..')) {
    throw new Error('Unsafe storage key path.');
  }
  const segments = key.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..' || !SAFE_KEY_SEGMENT_RE.test(seg)) {
      throw new Error('Invalid character in storage key.');
    }
  }
  return key;
}

export function mimeTypeToExtension(contentType: string): string {
  const clean = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  return MIME_TO_EXT[clean] ?? 'bin';
}

export function isApprovedAssetUrl(
  rawUrl: string | null | undefined,
  options: {approvedHosts?: readonly string[]; requireHttps?: boolean} = {},
): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const requireHttps = options.requireHttps !== false;
    if (requireHttps) {
      if (parsed.protocol !== 'https:') return false;
    } else if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (!host) return false;
    const allowed = options.approvedHosts;
    if (allowed && allowed.length > 0) {
      const normalized = new Set(allowed.map((h) => h.trim().toLowerCase()).filter(Boolean));
      if (!normalized.has(host)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function sanitizeIdSegment(raw: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return clean || 'item';
}

function sanitizeVersionTag(hashOrVersion: string): string {
  const clean = hashOrVersion
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 32);
  return clean || 'v1';
}

export function buildCosmeticModelKey(cosmeticId: string, versionTag: string): string {
  return assertSafeR2Key(
    `cosmetics/${sanitizeIdSegment(cosmeticId)}/models/${sanitizeVersionTag(versionTag)}.bbmodel`,
  );
}

export function buildCosmeticTextureKey(
  cosmeticId: string,
  index: number,
  versionTag: string,
  contentType: string,
  animated = false,
): string {
  const safeIdx = Math.max(0, Math.floor(Number(index) || 0));
  const ext = mimeTypeToExtension(contentType);
  const folder = animated ? 'sprites' : 'textures';
  return assertSafeR2Key(
    `cosmetics/${sanitizeIdSegment(cosmeticId)}/${folder}/${safeIdx}-${sanitizeVersionTag(versionTag)}.${ext}`,
  );
}

export function buildCosmeticPreviewKey(
  cosmeticId: string,
  versionTag: string,
  contentType: string,
): string {
  const ext = mimeTypeToExtension(contentType);
  return assertSafeR2Key(
    `cosmetics/${sanitizeIdSegment(cosmeticId)}/previews/${sanitizeVersionTag(versionTag)}.${ext}`,
  );
}

export function buildCosmeticThumbnailKey(
  cosmeticId: string,
  versionTag: string,
  contentType: string,
): string {
  const ext = mimeTypeToExtension(contentType);
  return assertSafeR2Key(
    `cosmetics/${sanitizeIdSegment(cosmeticId)}/thumbnails/${sanitizeVersionTag(versionTag)}.${ext}`,
  );
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function formatAmzDate(date: Date): {amzDate: string; dateStamp: string} {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

function deriveSigningKey(secretAccessKey: string, dateStamp: string, region = 'auto', service = 's3'): Buffer {
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  return hmacSha256(kService, 'aws4_request');
}

function normalizeHeaderValue(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export interface SignedR2Request {
  url: string;
  headers: Record<string, string>;
}

export function signR2Request(params: {
  method: 'GET' | 'HEAD' | 'PUT' | 'DELETE';
  endpoint: string;
  bucketName: string;
  key: string;
  accessKeyId: string;
  secretAccessKey: string;
  payloadHash: string;
  headers?: Record<string, string>;
  now?: Date;
}): SignedR2Request {
  const safeKey = assertSafeR2Key(params.key);
  const endpointUrl = new URL(params.endpoint);
  const host = endpointUrl.host;
  const canonicalUri = `/${encodeRfc3986(params.bucketName)}/${encodeObjectKeyPath(safeKey)}`;
  const {amzDate, dateStamp} = formatAmzDate(params.now ?? new Date());
  const region = 'auto';
  const service = 's3';

  const headerMap = new Map<string, string>();
  headerMap.set('host', host);
  headerMap.set('x-amz-content-sha256', params.payloadHash);
  headerMap.set('x-amz-date', amzDate);

  for (const [k, v] of Object.entries(params.headers ?? {})) {
    const lower = k.trim().toLowerCase();
    if (!lower || !v) continue;
    headerMap.set(lower, normalizeHeaderValue(v));
  }

  const sortedKeys = Array.from(headerMap.keys()).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headerMap.get(k)}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const canonicalRequest = [
    params.method,
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    params.payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = deriveSigningKey(params.secretAccessKey, dateStamp, region, service);
  const signature = crypto
    .createHmac('sha256', signingKey)
    .update(stringToSign, 'utf8')
    .digest('hex');

  const authHeader =
    `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const outHeaders: Record<string, string> = {};
  for (const [k, v] of headerMap.entries()) {
    if (k === 'host') continue;
    outHeaders[k] = v;
  }
  outHeaders.authorization = authHeader;

  return {
    url: `${endpointUrl.origin}${canonicalUri}`,
    headers: outHeaders,
  };
}

function buildUnconfiguredClient(publicBaseUrl: string | null): R2StorageClient {
  return {
    configured: false,
    publicDeliveryConfigured: false,
    bucketName: null,
    publicBaseUrl,
    getPublicUrl(key: string): string | null {
      if (!publicBaseUrl) return null;
      try {
        const safeKey = assertSafeR2Key(key);
        return `${publicBaseUrl}/${encodeObjectKeyPath(safeKey)}`;
      } catch {
        return null;
      }
    },
    async putObject() {
      return {ok: false, error: 'Cloudflare R2 storage is not configured.'};
    },
    async headObject() {
      return {ok: false, error: 'Cloudflare R2 storage is not configured.'};
    },
    async getObject() {
      return {ok: false, error: 'Cloudflare R2 storage is not configured.'};
    },
    async deleteObject() {
      return {ok: false, error: 'Cloudflare R2 storage is not configured.'};
    },
    createPresignedPutUrl() {
      return null;
    },
  };
}

function sanitizeHttpErrorMessage(status: number, action: string): string {
  return `Cloudflare R2 ${action} failed with HTTP ${status}.`;
}

export function createR2StorageClient(
  r2Config?: Partial<R2Config> | null,
  options: {fetchImpl?: typeof fetch; timeoutMs?: number} = {},
): R2StorageClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = Math.max(1000, Math.min(30000, options.timeoutMs ?? 10000));
  const publicBaseUrl = r2Config?.publicBaseUrl ? r2Config.publicBaseUrl.replace(/\/+$/, '') : null;

  if (
    !r2Config?.configured ||
    !r2Config.endpoint ||
    !r2Config.bucketName ||
    !r2Config.accessKeyId ||
    !r2Config.secretAccessKey
  ) {
    return buildUnconfiguredClient(publicBaseUrl);
  }

  const endpoint = r2Config.endpoint;
  const bucketName = r2Config.bucketName;
  const accessKeyId = r2Config.accessKeyId;
  const secretAccessKey = r2Config.secretAccessKey;
  const publicDeliveryConfigured = Boolean(publicBaseUrl);

  const getPublicUrl = (key: string): string | null => {
    if (!publicBaseUrl) return null;
    try {
      const safeKey = assertSafeR2Key(key);
      return `${publicBaseUrl}/${encodeObjectKeyPath(safeKey)}`;
    } catch {
      return null;
    }
  };

  async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetchImpl(url, {...init, signal: controller.signal});
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    configured: true,
    publicDeliveryConfigured,
    bucketName,
    publicBaseUrl,
    getPublicUrl,

    async putObject(params) {
      try {
        const safeKey = assertSafeR2Key(params.key);
        const bodyBuffer = Buffer.isBuffer(params.body)
          ? params.body
          : Buffer.from(params.body, 'utf8');
        const digest = params.sha256Hex && /^[0-9a-f]{64}$/i.test(params.sha256Hex)
          ? params.sha256Hex.toLowerCase()
          : sha256Hex(bodyBuffer);

        const reqHeaders: Record<string, string> = {
          'content-type': params.contentType,
          'cache-control': params.cacheControl ?? R2_IMMUTABLE_CACHE_CONTROL,
        };
        if (params.metadata) {
          for (const [mk, mv] of Object.entries(params.metadata)) {
            const cleanMk = mk.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-');
            if (!cleanMk) continue;
            const cleanMv = mv.replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
            if (cleanMv) reqHeaders[`x-amz-meta-${cleanMk}`] = cleanMv;
          }
        }

        const signed = signR2Request({
          method: 'PUT',
          endpoint,
          bucketName,
          key: safeKey,
          accessKeyId,
          secretAccessKey,
          payloadHash: digest,
          headers: reqHeaders,
        });

        const res = await fetchWithTimeout(signed.url, {
          method: 'PUT',
          headers: signed.headers,
          body: new Uint8Array(bodyBuffer),
        });
        if (!res.ok) {
          return {
            ok: false,
            status: res.status,
            error: sanitizeHttpErrorMessage(res.status, 'PUT'),
          };
        }
        return {
          ok: true,
          key: safeKey,
          url: getPublicUrl(safeKey),
          etag: res.headers.get('etag'),
          sha256: digest,
        };
      } catch (err) {
        const msg = err instanceof Error && err.name === 'AbortError'
          ? 'Cloudflare R2 upload timed out.'
          : 'Cloudflare R2 upload unavailable.';
        return {ok: false, error: msg};
      }
    },

    async headObject(key) {
      try {
        const safeKey = assertSafeR2Key(key);
        const signed = signR2Request({
          method: 'HEAD',
          endpoint,
          bucketName,
          key: safeKey,
          accessKeyId,
          secretAccessKey,
          payloadHash: sha256Hex(''),
        });
        const res = await fetchWithTimeout(signed.url, {
          method: 'HEAD',
          headers: signed.headers,
        });
        if (res.status === 404) {
          return {ok: true, exists: false, contentLength: null, contentType: null, cacheControl: null, etag: null};
        }
        if (!res.ok) {
          return {ok: false, error: sanitizeHttpErrorMessage(res.status, 'HEAD')};
        }
        const rawLen = res.headers.get('content-length');
        const contentLength = rawLen ? Number.parseInt(rawLen, 10) : null;
        return {
          ok: true,
          exists: true,
          contentLength: Number.isFinite(contentLength) ? contentLength : null,
          contentType: res.headers.get('content-type'),
          cacheControl: res.headers.get('cache-control'),
          etag: res.headers.get('etag'),
        };
      } catch {
        return {ok: false, error: 'Cloudflare R2 HEAD request unavailable.'};
      }
    },

    async getObject(key) {
      try {
        const safeKey = assertSafeR2Key(key);
        const signed = signR2Request({
          method: 'GET',
          endpoint,
          bucketName,
          key: safeKey,
          accessKeyId,
          secretAccessKey,
          payloadHash: sha256Hex(''),
        });
        const res = await fetchWithTimeout(signed.url, {
          method: 'GET',
          headers: signed.headers,
        });
        if (res.status === 404) {
          return {ok: false, notFound: true, error: 'Object not found in R2.'};
        }
        if (!res.ok) {
          return {ok: false, error: sanitizeHttpErrorMessage(res.status, 'GET')};
        }
        const arrayBuf = await res.arrayBuffer();
        return {
          ok: true,
          body: Buffer.from(arrayBuf),
          contentType: res.headers.get('content-type') || 'application/octet-stream',
          etag: res.headers.get('etag'),
        };
      } catch {
        return {ok: false, error: 'Cloudflare R2 GET request unavailable.'};
      }
    },

    async deleteObject(key) {
      try {
        const safeKey = assertSafeR2Key(key);
        const signed = signR2Request({
          method: 'DELETE',
          endpoint,
          bucketName,
          key: safeKey,
          accessKeyId,
          secretAccessKey,
          payloadHash: sha256Hex(''),
        });
        const res = await fetchWithTimeout(signed.url, {
          method: 'DELETE',
          headers: signed.headers,
        });
        if (!res.ok && res.status !== 404) {
          return {ok: false, error: sanitizeHttpErrorMessage(res.status, 'DELETE')};
        }
        return {ok: true};
      } catch {
        return {ok: false, error: 'Cloudflare R2 DELETE request unavailable.'};
      }
    },

    createPresignedPutUrl(params) {
      const safeKey = assertSafeR2Key(params.key);
      const expiresIn = Math.max(60, Math.min(3600, Math.round(params.expiresInSeconds ?? 600)));
      const now = new Date();
      const {amzDate, dateStamp} = formatAmzDate(now);
      const endpointUrl = new URL(endpoint);
      const host = endpointUrl.host;
      const canonicalUri = `/${encodeRfc3986(bucketName)}/${encodeObjectKeyPath(safeKey)}`;
      const credentialScope = `${dateStamp}/auto/s3/aws4_request`;
      const queryParams: [string, string][] = [
        ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
        ['X-Amz-Credential', `${accessKeyId}/${credentialScope}`],
        ['X-Amz-Date', amzDate],
        ['X-Amz-Expires', String(expiresIn)],
        ['X-Amz-SignedHeaders', 'content-type;host'],
      ];
      queryParams.sort(([a], [b]) => a.localeCompare(b));
      const canonicalQuery = queryParams
        .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
        .join('&');

      const normalizedContentType = normalizeHeaderValue(params.contentType);
      const canonicalHeaders = `content-type:${normalizedContentType}\nhost:${host}\n`;
      const canonicalRequest = [
        'PUT',
        canonicalUri,
        canonicalQuery,
        canonicalHeaders,
        'content-type;host',
        'UNSIGNED-PAYLOAD',
      ].join('\n');

      const stringToSign = [
        'AWS4-HMAC-SHA256',
        amzDate,
        credentialScope,
        sha256Hex(canonicalRequest),
      ].join('\n');
      const signingKey = deriveSigningKey(secretAccessKey, dateStamp, 'auto', 's3');
      const signature = crypto
        .createHmac('sha256', signingKey)
        .update(stringToSign, 'utf8')
        .digest('hex');

      return {
        url: `${endpointUrl.origin}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`,
        key: safeKey,
        expiresAtIso: new Date(now.getTime() + expiresIn * 1000).toISOString(),
        method: 'PUT',
        headers: {
          'Content-Type': normalizedContentType,
        },
      };
    },
  };
}

let sharedR2Client: R2StorageClient | null = null;
let sharedR2Fingerprint: string | null = null;

export function getSharedR2Client(config: Pick<ServerConfig, 'r2'>): R2StorageClient {
  const r2 = config.r2;
  const fingerprint = JSON.stringify({
    c: Boolean(r2?.configured),
    e: r2?.endpoint ?? null,
    b: r2?.bucketName ?? null,
    p: r2?.publicBaseUrl ?? null,
    k: r2?.accessKeyId ? sha256Hex(r2.accessKeyId).slice(0, 8) : null,
  });
  if (!sharedR2Client || sharedR2Fingerprint !== fingerprint) {
    sharedR2Client = createR2StorageClient(r2);
    sharedR2Fingerprint = fingerprint;
  }
  return sharedR2Client;
}
