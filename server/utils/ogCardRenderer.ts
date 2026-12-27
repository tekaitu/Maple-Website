import {decode as decodePng, encode as encodePng} from 'fast-png';

const CARD_W = 1200;
const CARD_H = 630;

// Clean 5x7 uppercase/ASCII bitmap glyphs for crisp dependency-free OG card typography
const FONT_5X7: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10011', '10101', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '_': ['00000', '00000', '00000', '00000', '00000', '00000', '11111'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ':': ['00000', '01100', '01100', '00000', '01100', '01100', '00000'],
  '/': ['00001', '00010', '00100', '00100', '01000', '10000', '00000'],
  '@': ['01110', '10001', '10111', '10101', '10110', '10000', '01110'],
  ',': ['00000', '00000', '00000', '00000', '00100', '00100', '01000'],
  '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseHexColor(hex: string, fallback: Rgba): Rgba {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return fallback;
  const n = Number.parseInt(m[1], 16);
  return {
    r: (n >> 16) & 255,
    g: (n >> 8) & 255,
    b: n & 255,
    a: 255,
  };
}

function blendPixel(
  buf: Uint8Array,
  w: number,
  h: number,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  alpha: number,
): void {
  if (x < 0 || y < 0 || x >= w || y >= h || alpha <= 0) return;
  const idx = (y * w + x) * 4;
  const inv = 1 - alpha;
  buf[idx] = Math.min(255, Math.round(buf[idx] * inv + r * alpha));
  buf[idx + 1] = Math.min(255, Math.round(buf[idx + 1] * inv + g * alpha));
  buf[idx + 2] = Math.min(255, Math.round(buf[idx + 2] * inv + b * alpha));
  buf[idx + 3] = 255;
}

function fillRoundedRect(
  buf: Uint8Array,
  x: number,
  y: number,
  rw: number,
  rh: number,
  radius: number,
  color: Rgba,
  alpha = 1,
): void {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(CARD_W, Math.ceil(x + rw));
  const y1 = Math.min(CARD_H, Math.ceil(y + rh));
  const r2 = radius * radius;
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      let inside = true;
      const dxL = x + radius - px;
      const dxR = px - (x + rw - radius);
      const dyT = y + radius - py;
      const dyB = py - (y + rh - radius);
      if (dxL > 0 && dyT > 0 && dxL * dxL + dyT * dyT > r2) inside = false;
      else if (dxR > 0 && dyT > 0 && dxR * dxR + dyT * dyT > r2) inside = false;
      else if (dxL > 0 && dyB > 0 && dxL * dxL + dyB * dyB > r2) inside = false;
      else if (dxR > 0 && dyB > 0 && dxR * dxR + dyB * dyB > r2) inside = false;
      if (inside) {
        blendPixel(buf, CARD_W, CARD_H, px, py, color.r, color.g, color.b, alpha * (color.a / 255));
      }
    }
  }
}

function strokeRoundedRect(
  buf: Uint8Array,
  x: number,
  y: number,
  rw: number,
  rh: number,
  radius: number,
  thickness: number,
  color: Rgba,
  alpha = 1,
): void {
  const x0 = Math.max(0, Math.floor(x - thickness));
  const y0 = Math.max(0, Math.floor(y - thickness));
  const x1 = Math.min(CARD_W, Math.ceil(x + rw + thickness));
  const y1 = Math.min(CARD_H, Math.ceil(y + rh + thickness));
  const outerR = radius;
  const innerR = Math.max(0, radius - thickness);

  const distToRoundedBox = (px: number, py: number, bx: number, by: number, bw: number, bh: number, r: number) => {
    const cx = Math.max(bx + r, Math.min(bx + bw - r, px));
    const cy = Math.max(by + r, Math.min(by + bh - r, py));
    return Math.hypot(px - cx, py - cy) - r;
  };

  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const dOuter = distToRoundedBox(px, py, x, y, rw, rh, outerR);
      const dInner = distToRoundedBox(
        px,
        py,
        x + thickness,
        y + thickness,
        rw - thickness * 2,
        rh - thickness * 2,
        innerR,
      );
      if (dOuter <= 0 && dInner > 0) {
        blendPixel(buf, CARD_W, CARD_H, px, py, color.r, color.g, color.b, alpha);
      }
    }
  }
}

function measureBitmapText(text: string, scale: number): number {
  const clean = text.toUpperCase();
  return clean.length > 0 ? clean.length * 6 * scale - scale : 0;
}

function truncateText(text: string, maxChars: number): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(1, maxChars - 3))}...`;
}

function drawBitmapText(
  buf: Uint8Array,
  text: string,
  x: number,
  y: number,
  scale: number,
  color: Rgba,
  alpha = 1,
): void {
  const clean = text.toUpperCase();
  let cursorX = Math.floor(x);
  const startY = Math.floor(y);
  for (let i = 0; i < clean.length; i++) {
    const glyph = FONT_5X7[clean[i]] ?? FONT_5X7[' '];
    for (let row = 0; row < 7; row++) {
      const line = glyph[row];
      for (let col = 0; col < 5; col++) {
        if (line[col] === '1') {
          for (let sy = 0; sy < scale; sy++) {
            for (let sx = 0; sx < scale; sx++) {
              blendPixel(
                buf,
                CARD_W,
                CARD_H,
                cursorX + col * scale + sx,
                startY + row * scale + sy,
                color.r,
                color.g,
                color.b,
                alpha,
              );
            }
          }
        }
      }
    }
    cursorX += 6 * scale;
  }
}

function createObsidianBackdrop(accent: Rgba, glowX: number, glowY: number): Uint8Array {
  const buf = new Uint8Array(CARD_W * CARD_H * 4);
  for (let y = 0; y < CARD_H; y++) {
    const rowOff = y * CARD_W * 4;
    const isGridY = y % 64 === 0;
    for (let x = 0; x < CARD_W; x++) {
      const idx = rowOff + x * 4;
      // Base dark obsidian gradient
      const baseR = 13;
      const baseG = 13;
      const baseB = 16;

      // Subtle radial glow from accent color
      const dist = Math.hypot((x - glowX) / 560, (y - glowY) / 420);
      const glow = Math.max(0, 1 - dist);
      const glowPow = glow * glow * 0.42;

      // Subtle top warm highlight
      const gridAlpha = isGridY || x % 64 === 0 ? 0.032 : 0;

      const r = Math.min(255, Math.round(baseR + accent.r * glowPow + 255 * gridAlpha));
      const g = Math.min(255, Math.round(baseG + accent.g * glowPow + 255 * gridAlpha));
      const b = Math.min(255, Math.round(baseB + accent.b * glowPow + 255 * gridAlpha));

      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = 255;
    }
  }

  // Outer sleek frame border
  strokeRoundedRect(buf, 28, 28, CARD_W - 56, CARD_H - 56, 28, 2, {r: 255, g: 255, b: 255, a: 255}, 0.09);
  return buf;
}

interface DecodedRgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}

function decodePngToRgba(pngBuffer: Buffer | Uint8Array): DecodedRgbaImage | null {
  try {
    const decoded = decodePng(pngBuffer);
    const {width, height, channels, data} = decoded;
    if (!width || !height || !data) return null;
    const rgba = new Uint8Array(width * height * 4);
    if (channels === 4) {
      if (data instanceof Uint8Array) {
        rgba.set(data);
      } else {
        for (let i = 0; i < width * height * 4; i++) {
          rgba[i] = Math.min(255, Math.round(Number(data[i]) / 256));
        }
      }
    } else if (channels === 3) {
      for (let i = 0; i < width * height; i++) {
        const s = i * 3;
        const d = i * 4;
        rgba[d] = Number(data[s]);
        rgba[d + 1] = Number(data[s + 1]);
        rgba[d + 2] = Number(data[s + 2]);
        rgba[d + 3] = 255;
      }
    } else if (channels === 2) {
      for (let i = 0; i < width * height; i++) {
        const s = i * 2;
        const d = i * 4;
        const g = Number(data[s]);
        rgba[d] = g;
        rgba[d + 1] = g;
        rgba[d + 2] = g;
        rgba[d + 3] = Number(data[s + 1]);
      }
    } else if (channels === 1) {
      for (let i = 0; i < width * height; i++) {
        const g = Number(data[i]);
        const d = i * 4;
        rgba[d] = g;
        rgba[d + 1] = g;
        rgba[d + 2] = g;
        rgba[d + 3] = 255;
      }
    } else {
      return null;
    }
    return {width, height, data: rgba};
  } catch {
    return null;
  }
}

function blitImageNearest(
  dest: Uint8Array,
  src: DecodedRgbaImage,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  clipRadius = 0,
): void {
  const xStart = Math.max(0, Math.floor(dx));
  const yStart = Math.max(0, Math.floor(dy));
  const xEnd = Math.min(CARD_W, Math.ceil(dx + dw));
  const yEnd = Math.min(CARD_H, Math.ceil(dy + dh));
  const r2 = clipRadius * clipRadius;

  for (let py = yStart; py < yEnd; py++) {
    for (let px = xStart; px < xEnd; px++) {
      if (clipRadius > 0) {
        const dxL = dx + clipRadius - px;
        const dxR = px - (dx + dw - clipRadius);
        const dyT = dy + clipRadius - py;
        const dyB = py - (dy + dh - clipRadius);
        if (dxL > 0 && dyT > 0 && dxL * dxL + dyT * dyT > r2) continue;
        if (dxR > 0 && dyT > 0 && dxR * dxR + dyT * dyT > r2) continue;
        if (dxL > 0 && dyB > 0 && dxL * dxL + dyB * dyB > r2) continue;
        if (dxR > 0 && dyB > 0 && dxR * dxR + dyB * dyB > r2) continue;
      }
      const u = (px - dx) / dw;
      const v = (py - dy) / dh;
      const srcX = Math.min(src.width - 1, Math.max(0, Math.floor(sx + u * sw)));
      const srcY = Math.min(src.height - 1, Math.max(0, Math.floor(sy + v * sh)));
      const sIdx = (srcY * src.width + srcX) * 4;
      const sa = src.data[sIdx + 3] / 255;
      if (sa <= 0.01) continue;
      blendPixel(dest, CARD_W, CARD_H, px, py, src.data[sIdx], src.data[sIdx + 1], src.data[sIdx + 2], sa);
    }
  }
}

export function renderPlayerOgCardPng(options: {
  displayName: string;
  mcUsername: string | null;
  rankLabel: string;
  rankColorHex: string;
  avatarPngBuffer: Buffer | null;
}): Buffer {
  const accent = parseHexColor(options.rankColorHex, {r: 226, g: 83, b: 3, a: 255});
  const buf = createObsidianBackdrop(accent, 300, 315);

  // Left avatar card container
  const avSize = 310;
  const avX = 104;
  const avY = Math.floor((CARD_H - avSize) / 2);

  fillRoundedRect(buf, avX - 10, avY - 10, avSize + 20, avSize + 20, 34, {r: 22, g: 22, b: 28, a: 255}, 0.92);
  strokeRoundedRect(buf, avX - 10, avY - 10, avSize + 20, avSize + 20, 34, 4, accent, 0.85);

  const decodedAvatar = options.avatarPngBuffer ? decodePngToRgba(options.avatarPngBuffer) : null;
  if (decodedAvatar) {
    blitImageNearest(
      buf,
      decodedAvatar,
      0,
      0,
      decodedAvatar.width,
      decodedAvatar.height,
      avX,
      avY,
      avSize,
      avSize,
      24,
    );
  } else {
    fillRoundedRect(buf, avX, avY, avSize, avSize, 24, {r: 36, g: 24, b: 18, a: 255}, 1);
    const initial = (options.displayName || 'M').slice(0, 1).toUpperCase();
    const iw = measureBitmapText(initial, 20);
    drawBitmapText(buf, initial, avX + (avSize - iw) / 2, avY + (avSize - 140) / 2, 20, {r: 255, g: 255, b: 255, a: 255});
  }

  // Right typography column
  const textX = 480;
  drawBitmapText(buf, 'MAPLE CLIENT PROFILE', textX, 162, 3, accent, 0.95);

  const titleText = truncateText(options.displayName, 14);
  const titleScale = titleText.length <= 10 ? 11 : 9;
  drawBitmapText(buf, titleText, textX, 214, titleScale, {r: 255, g: 255, b: 255, a: 255});

  // Rank badge pill
  const rankText = truncateText(options.rankLabel, 18);
  const pillW = Math.max(120, measureBitmapText(rankText, 3) + 44);
  const pillY = 330;
  fillRoundedRect(buf, textX, pillY, pillW, 50, 25, accent, 0.22);
  strokeRoundedRect(buf, textX, pillY, pillW, 50, 25, 2, accent, 0.85);
  drawBitmapText(buf, rankText, textX + 22, pillY + 15, 3, {r: 255, g: 255, b: 255, a: 255});

  if (options.mcUsername && options.mcUsername.toLowerCase() !== options.displayName.toLowerCase()) {
    drawBitmapText(
      buf,
      truncateText(`MC: ${options.mcUsername}`, 26),
      textX,
      412,
      3,
      {r: 185, g: 179, b: 173, a: 255},
    );
  }

  // Footer brand strip
  drawBitmapText(buf, 'MAPLECLIENT.NET', textX, 514, 3, {r: 130, g: 125, b: 120, a: 255});

  return Buffer.from(encodePng({width: CARD_W, height: CARD_H, data: buf, channels: 4}));
}

export function renderCosmeticOgCardPng(options: {
  name: string;
  categoryLabel: string;
  priceText: string;
  isCape: boolean;
  isAnimated: boolean;
  imagePngBuffer: Buffer | null;
}): Buffer {
  const accent: Rgba = {r: 226, g: 83, b: 3, a: 255};
  const buf = createObsidianBackdrop(accent, 310, 315);

  const frameX = 88;
  const frameY = 92;
  const frameW = 420;
  const frameH = 446;

  fillRoundedRect(buf, frameX, frameY, frameW, frameH, 32, {r: 20, g: 19, b: 25, a: 255}, 0.96);
  strokeRoundedRect(buf, frameX, frameY, frameW, frameH, 32, 3, accent, 0.65);

  const decoded = options.imagePngBuffer ? decodePngToRgba(options.imagePngBuffer) : null;
  if (decoded) {
    if (options.isCape && decoded.width >= 22 && decoded.height >= 17 && (decoded.width === 64 || decoded.width === 128 || decoded.width === 256 || decoded.height % (decoded.width / 2) === 0)) {
      // Crop the cape's front/back visible face cleanly from the first frame of a standard Minecraft cape sheet
      const frameHpx =
        options.isAnimated && decoded.height >= decoded.width
          ? Math.max(17, Math.floor(decoded.width / 2))
          : decoded.height;
      const scale = decoded.width / 64;
      const sx = Math.max(0, Math.floor(1 * scale));
      const sy = Math.max(0, Math.floor(1 * scale));
      const sw = Math.min(decoded.width - sx, Math.max(10, Math.round(10 * scale)));
      const sh = Math.min(frameHpx - sy, Math.max(16, Math.round(16 * scale)));
      const drawH = 368;
      const drawW = Math.round(drawH * (10 / 16));
      const dx = frameX + Math.round((frameW - drawW) / 2);
      const dy = frameY + Math.round((frameH - drawH) / 2);
      blitImageNearest(buf, decoded, sx, sy, sw, sh, dx, dy, drawW, drawH, 8);
    } else {
      // Aspect-fit uploaded cosmetic preview or thumbnail inside the card frame
      const maxW = frameW - 56;
      const maxH = frameH - 56;
      const ratio = Math.min(maxW / decoded.width, maxH / decoded.height);
      const drawW = Math.max(1, Math.round(decoded.width * ratio));
      const drawH = Math.max(1, Math.round(decoded.height * ratio));
      const dx = frameX + Math.round((frameW - drawW) / 2);
      const dy = frameY + Math.round((frameH - drawH) / 2);
      blitImageNearest(buf, decoded, 0, 0, decoded.width, decoded.height, dx, dy, drawW, drawH, 16);
    }
  } else {
    drawBitmapText(buf, 'MAPLE', frameX + 120, frameY + 205, 6, {r: 255, g: 255, b: 255, a: 255}, 0.28);
  }

  // Right product info column
  const textX = 564;
  const kicker = options.isCape && options.isAnimated
    ? `${options.categoryLabel} - ANIMATED`
    : options.categoryLabel;
  drawBitmapText(buf, truncateText(kicker, 26), textX, 152, 3, accent, 0.95);

  const nameText = truncateText(options.name, 16);
  const nameScale = nameText.length <= 10 ? 8 : nameText.length <= 13 ? 6 : 5;
  drawBitmapText(buf, nameText, textX, 206, nameScale, {r: 255, g: 255, b: 255, a: 255});

  // Price badge pill
  if (options.priceText) {
    const cleanPrice = truncateText(options.priceText, 18);
    const pillW = Math.max(140, measureBitmapText(cleanPrice, 4) + 52);
    const pillY = 308;
    fillRoundedRect(buf, textX, pillY, pillW, 60, 30, accent, 0.22);
    strokeRoundedRect(buf, textX, pillY, pillW, 60, 30, 2, accent, 0.9);
    drawBitmapText(buf, cleanPrice, textX + 26, pillY + 17, 4, {r: 255, g: 255, b: 255, a: 255});
  }

  drawBitmapText(buf, 'MAPLE STORE - INTERACTIVE 3D PREVIEW', textX, 420, 2, {r: 185, g: 179, b: 173, a: 255});
  drawBitmapText(buf, 'MAPLECLIENT.NET', textX, 514, 3, {r: 130, g: 125, b: 120, a: 255});

  return Buffer.from(encodePng({width: CARD_W, height: CARD_H, data: buf, channels: 4}));
}
