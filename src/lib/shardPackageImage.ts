const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/x-png',
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/webp',
]);

const ALLOWED_EXTENSIONS = /\.(png|jpe?g|webp)$/i;
const PUBLIC_PACKAGE_IMAGE_PATH_RE = /^\/api\/v1\/public\/shard-packages\/[^/]+\/image\/?(\?.*)?$/i;

// Keep uploads well below serverless/proxy request limits (~4.5 MB including base64 + JSON overhead).
const MAX_SOURCE_FILE_BYTES = 12 * 1024 * 1024;
const DIRECT_UPLOAD_THRESHOLD_BYTES = 900 * 1024;
const TARGET_MAX_DATA_URL_LENGTH = 3.5 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 1600;

export function isSupportedShardPackageImageFile(file: {type: string; name: string}): boolean {
  const mime = (file.type ?? '').trim().toLowerCase();
  if (ALLOWED_MIME_TYPES.has(mime)) return true;
  if (!mime || mime === 'application/octet-stream') {
    return ALLOWED_EXTENSIONS.test(file.name ?? '');
  }
  return false;
}

export function isInternalPackageImageUrl(url: string): boolean {
  return PUBLIC_PACKAGE_IMAGE_PATH_RE.test((url ?? '').trim());
}

export function formatBytesShort(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });
}

function normalizeLegacyDataUrlMime(dataUrl: string, fileName: string): string {
  const match = /^data:([^;,]*)(;base64,[\s\S]+)$/i.exec(dataUrl);
  if (!match) return dataUrl;
  const mime = match[1].trim().toLowerCase();
  if (mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/webp') {
    return dataUrl;
  }
  if (mime === 'image/jpg' || mime === 'image/pjpeg' || /\.jpe?g$/i.test(fileName)) {
    return `data:image/jpeg${match[2]}`;
  }
  if (mime === 'image/x-png' || /\.png$/i.test(fileName)) {
    return `data:image/png${match[2]}`;
  }
  if (/\.webp$/i.test(fileName)) {
    return `data:image/webp${match[2]}`;
  }
  return dataUrl;
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('This image could not be decoded. Try exporting it as PNG, JPEG, or WEBP.'));
    img.src = src;
  });
}

function renderScaledDataUrl(
  img: HTMLImageElement,
  maxDimension: number,
  mimeType: 'image/webp' | 'image/jpeg',
  quality: number,
): string {
  const naturalW = img.naturalWidth || img.width;
  const naturalH = img.naturalHeight || img.height;
  const scale = Math.min(1, maxDimension / Math.max(naturalW, naturalH, 1));
  const width = Math.max(1, Math.round(naturalW * scale));
  const height = Math.max(1, Math.round(naturalH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not process this image in your browser.');
  }
  if (mimeType === 'image/jpeg') {
    ctx.fillStyle = '#141416';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL(mimeType, quality);
}

export interface PreparedShardPackageImage {
  dataUrl: string;
  label: string;
  byteSize: number;
  optimized: boolean;
}

/**
 * Reads an uploaded PNG/JPEG/WEBP file and automatically optimizes oversized
 * images so saves stay fast and below serverless request body limits.
 */
export async function readAndOptimizePackageImage(file: File): Promise<PreparedShardPackageImage> {
  if (!isSupportedShardPackageImageFile(file)) {
    throw new Error('Upload a PNG, JPEG, or WEBP image file.');
  }
  if (file.size === 0) {
    throw new Error('The selected image file is empty.');
  }
  if (file.size > MAX_SOURCE_FILE_BYTES) {
    throw new Error('Image must be 12 MB or smaller.');
  }

  const rawDataUrl = normalizeLegacyDataUrlMime(await readFileAsDataUrl(file), file.name);
  if (file.size <= DIRECT_UPLOAD_THRESHOLD_BYTES && rawDataUrl.length <= TARGET_MAX_DATA_URL_LENGTH) {
    return {
      dataUrl: rawDataUrl,
      label: `${file.name} (${formatBytesShort(file.size)})`,
      byteSize: file.size,
      optimized: false,
    };
  }

  const img = await loadHtmlImage(rawDataUrl);
  const attempts: Array<{maxDim: number; quality: number; mime: 'image/webp' | 'image/jpeg'}> = [
    {maxDim: MAX_IMAGE_DIMENSION, quality: 0.88, mime: 'image/webp'},
    {maxDim: MAX_IMAGE_DIMENSION, quality: 0.78, mime: 'image/webp'},
    {maxDim: 1280, quality: 0.76, mime: 'image/webp'},
    {maxDim: 1280, quality: 0.82, mime: 'image/jpeg'},
    {maxDim: 1024, quality: 0.72, mime: 'image/jpeg'},
  ];

  let best = rawDataUrl;
  for (const attempt of attempts) {
    const candidate = renderScaledDataUrl(img, attempt.maxDim, attempt.mime, attempt.quality);
    if (candidate.startsWith(`data:${attempt.mime};base64,`) && candidate.length < best.length) {
      best = candidate;
    }
    if (best.length <= TARGET_MAX_DATA_URL_LENGTH && best !== rawDataUrl) {
      break;
    }
  }

  if (best.length > TARGET_MAX_DATA_URL_LENGTH) {
    throw new Error('Image is still too large after optimization. Try a smaller PNG, JPEG, or WEBP file.');
  }

  const finalBytes = estimateDataUrlBytes(best);
  return {
    dataUrl: best,
    label: `${file.name} (${formatBytesShort(finalBytes)} optimized)`,
    byteSize: finalBytes,
    optimized: best !== rawDataUrl,
  };
}
