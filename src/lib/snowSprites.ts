import type {SnowLedge, SnowPhysicsState} from './snowPhysics';

export interface SnowSpriteBank {
  powder: HTMLCanvasElement;
  mid: HTMLCanvasElement;
  orb: HTMLCanvasElement;
  crystals: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement];
  glint: HTMLCanvasElement;
  snowball: HTMLCanvasElement;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawArmLine(
  g: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
) {
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.stroke();
}

export function createBokehSprite(
  size: number,
  darkMode: boolean,
  softness: 'powder' | 'mid' | 'orb',
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const mid = size / 2;

  if (softness === 'orb') {
    const grad = g.createRadialGradient(mid, mid, size * 0.06, mid, mid, mid);
    if (darkMode) {
      grad.addColorStop(0, 'rgba(240, 248, 255, 0.28)');
      grad.addColorStop(0.55, 'rgba(210, 232, 255, 0.16)');
      grad.addColorStop(0.84, 'rgba(232, 244, 255, 0.2)');
      grad.addColorStop(1, 'rgba(186, 220, 255, 0)');
    } else {
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.56)');
      grad.addColorStop(0.58, 'rgba(236, 245, 255, 0.28)');
      grad.addColorStop(1, 'rgba(218, 234, 250, 0)');
    }
    g.fillStyle = grad;
    g.beginPath();
    g.arc(mid, mid, mid, 0, Math.PI * 2);
    g.fill();
    return c;
  }

  const isPowder = softness === 'powder';
  const grad = g.createRadialGradient(
    mid - size * 0.06,
    mid - size * 0.06,
    size * 0.02,
    mid,
    mid,
    mid,
  );
  if (darkMode) {
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(
      isPowder ? 0.38 : 0.42,
      isPowder ? 'rgba(226, 241, 255, 0.72)' : 'rgba(220, 237, 255, 0.78)',
    );
    grad.addColorStop(0.74, isPowder ? 'rgba(192, 220, 255, 0.2)' : 'rgba(190, 218, 255, 0.24)');
    grad.addColorStop(1, 'rgba(180, 212, 255, 0)');
  } else {
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
    grad.addColorStop(
      isPowder ? 0.42 : 0.46,
      isPowder ? 'rgba(234, 243, 254, 0.78)' : 'rgba(224, 236, 252, 0.74)',
    );
    grad.addColorStop(0.78, 'rgba(176, 200, 228, 0.22)');
    grad.addColorStop(1, 'rgba(168, 194, 224, 0)');
  }
  g.fillStyle = grad;
  g.beginPath();
  g.arc(mid, mid, mid, 0, Math.PI * 2);
  g.fill();
  return c;
}

export function createDendriteSprite(size: number, darkMode: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const mid = size / 2;
  const arm = mid * 0.8;

  g.translate(mid, mid);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = darkMode ? 'rgba(242, 249, 255, 0.96)' : 'rgba(255, 255, 255, 0.98)';
  g.shadowColor = darkMode ? 'rgba(175, 218, 255, 0.65)' : 'rgba(104, 138, 182, 0.34)';
  g.shadowBlur = size * (darkMode ? 0.09 : 0.075);

  g.lineWidth = size * 0.022;
  g.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = (i * Math.PI) / 3;
    const r = arm * 0.24;
    if (i === 0) g.moveTo(Math.sin(a) * r, -Math.cos(a) * r);
    else g.lineTo(Math.sin(a) * r, -Math.cos(a) * r);
  }
  g.closePath();
  g.stroke();

  for (let i = 0; i < 6; i += 1) {
    g.save();
    g.rotate((i * Math.PI) / 3);
    drawArmLine(g, 0, -arm * 0.14, 0, -arm, size * 0.028);

    const b1 = arm * 0.44;
    const l1 = arm * 0.3;
    drawArmLine(g, 0, -b1, -l1 * 0.84, -b1 - l1 * 0.56, size * 0.022);
    drawArmLine(g, 0, -b1, l1 * 0.84, -b1 - l1 * 0.56, size * 0.022);

    const s1 = l1 * 0.45;
    drawArmLine(
      g,
      -l1 * 0.42,
      -b1 - l1 * 0.28,
      -l1 * 0.42 - s1 * 0.32,
      -b1 - l1 * 0.28 - s1 * 0.72,
      size * 0.015,
    );
    drawArmLine(
      g,
      l1 * 0.42,
      -b1 - l1 * 0.28,
      l1 * 0.42 + s1 * 0.32,
      -b1 - l1 * 0.28 - s1 * 0.72,
      size * 0.015,
    );

    const b2 = arm * 0.7;
    const l2 = arm * 0.2;
    drawArmLine(g, 0, -b2, -l2 * 0.82, -b2 - l2 * 0.62, size * 0.019);
    drawArmLine(g, 0, -b2, l2 * 0.82, -b2 - l2 * 0.62, size * 0.019);

    g.restore();
  }

  g.shadowBlur = 0;
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.arc(0, 0, size * 0.036, 0, Math.PI * 2);
  g.fill();
  return c;
}

export function createPlateCrystalSprite(size: number, darkMode: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const mid = size / 2;
  const rOuter = mid * 0.66;
  const rInner = mid * 0.36;

  g.translate(mid, mid);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.shadowColor = darkMode ? 'rgba(182, 224, 255, 0.58)' : 'rgba(104, 138, 182, 0.32)';
  g.shadowBlur = size * (darkMode ? 0.09 : 0.075);

  g.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = (i * Math.PI) / 3;
    if (i === 0) g.moveTo(Math.sin(a) * rOuter, -Math.cos(a) * rOuter);
    else g.lineTo(Math.sin(a) * rOuter, -Math.cos(a) * rOuter);
  }
  g.closePath();
  g.fillStyle = darkMode ? 'rgba(220, 240, 255, 0.24)' : 'rgba(255, 255, 255, 0.55)';
  g.fill();
  g.strokeStyle = darkMode ? 'rgba(244, 250, 255, 0.92)' : 'rgba(255, 255, 255, 0.98)';
  g.lineWidth = size * 0.024;
  g.stroke();

  g.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = (i * Math.PI) / 3;
    if (i === 0) g.moveTo(Math.sin(a) * rInner, -Math.cos(a) * rInner);
    else g.lineTo(Math.sin(a) * rInner, -Math.cos(a) * rInner);
  }
  g.closePath();
  g.strokeStyle = darkMode ? 'rgba(216, 238, 255, 0.72)' : 'rgba(222, 236, 252, 0.88)';
  g.lineWidth = size * 0.018;
  g.stroke();

  g.strokeStyle = darkMode ? 'rgba(248, 252, 255, 0.95)' : 'rgba(255, 255, 255, 0.98)';
  for (let i = 0; i < 6; i += 1) {
    g.save();
    g.rotate((i * Math.PI) / 3);
    drawArmLine(g, 0, 0, 0, -mid * 0.82, size * 0.022);
    g.restore();
  }
  return c;
}

export function createStarburstSprite(size: number, darkMode: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const mid = size / 2;
  const arm = mid * 0.8;

  g.translate(mid, mid);
  g.lineCap = 'round';
  g.strokeStyle = darkMode ? 'rgba(245, 250, 255, 0.94)' : 'rgba(255, 255, 255, 0.98)';
  g.fillStyle = '#ffffff';
  g.shadowColor = darkMode ? 'rgba(182, 224, 255, 0.6)' : 'rgba(104, 138, 182, 0.34)';
  g.shadowBlur = size * (darkMode ? 0.09 : 0.075);

  for (let i = 0; i < 6; i += 1) {
    g.save();
    g.rotate((i * Math.PI) / 3);
    drawArmLine(g, 0, 0, 0, -arm * 0.92, size * 0.024);
    drawArmLine(g, 0, -arm * 0.62, -arm * 0.22, -arm * 0.82, size * 0.018);
    drawArmLine(g, 0, -arm * 0.62, arm * 0.22, -arm * 0.82, size * 0.018);

    const tipY = -arm * 0.92;
    const d = size * 0.032;
    g.beginPath();
    g.moveTo(0, tipY - d);
    g.lineTo(d * 0.65, tipY);
    g.lineTo(0, tipY + d);
    g.lineTo(-d * 0.65, tipY);
    g.closePath();
    g.fill();
    g.restore();
  }

  g.strokeStyle = darkMode ? 'rgba(220, 240, 255, 0.72)' : 'rgba(232, 242, 254, 0.88)';
  for (let i = 0; i < 6; i += 1) {
    g.save();
    g.rotate((i * Math.PI) / 3 + Math.PI / 6);
    drawArmLine(g, 0, 0, 0, -arm * 0.36, size * 0.016);
    g.restore();
  }
  return c;
}

export function createGlintSprite(size: number, darkMode: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const mid = size / 2;
  const ray = mid * 0.9;

  const halo = g.createRadialGradient(mid, mid, 0, mid, mid, mid * 0.6);
  halo.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  halo.addColorStop(0.35, darkMode ? 'rgba(214, 238, 255, 0.45)' : 'rgba(232, 242, 255, 0.42)');
  halo.addColorStop(1, 'rgba(214, 238, 255, 0)');
  g.fillStyle = halo;
  g.beginPath();
  g.arc(mid, mid, mid * 0.6, 0, Math.PI * 2);
  g.fill();

  g.translate(mid, mid);
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 2; i += 1) {
    g.save();
    g.rotate((i * Math.PI) / 2);
    g.beginPath();
    g.moveTo(0, -ray);
    g.quadraticCurveTo(size * 0.04, 0, 0, ray);
    g.quadraticCurveTo(-size * 0.04, 0, 0, -ray);
    g.fill();
    g.restore();
  }
  return c;
}

export function createSnowballSprite(size: number, darkMode: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;

  const mid = size / 2;
  const r = size * 0.41;
  const rng = mulberry32(darkMode ? 48271 : 16807);

  const lobes = 28;
  const traceOutline = (ctx: CanvasRenderingContext2D, scale = 1) => {
    ctx.beginPath();
    for (let i = 0; i <= lobes; i += 1) {
      const a = (i / lobes) * Math.PI * 2;
      const bump =
        1 +
        Math.sin(a * 3 + 0.6) * 0.024 +
        Math.cos(a * 5 - 1.1) * 0.018 +
        Math.sin(a * 9 + 0.3) * 0.012;
      const rr = r * bump * scale;
      const px = mid + Math.cos(a) * rr;
      const py = mid + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  g.save();
  traceOutline(g, 1.02);
  g.shadowColor = darkMode ? 'rgba(182, 222, 255, 0.32)' : 'rgba(72, 108, 156, 0.22)';
  g.shadowBlur = size * 0.055;
  g.fillStyle = darkMode ? 'rgba(225, 240, 255, 0.14)' : 'rgba(225, 236, 250, 0.24)';
  g.fill();
  g.restore();

  g.save();
  traceOutline(g, 1);
  g.clip();

  const baseGrad = g.createRadialGradient(
    mid - r * 0.34,
    mid - r * 0.36,
    r * 0.08,
    mid + r * 0.08,
    mid + r * 0.1,
    r * 1.12,
  );
  if (darkMode) {
    baseGrad.addColorStop(0, '#ffffff');
    baseGrad.addColorStop(0.32, '#f1f7ff');
    baseGrad.addColorStop(0.68, '#cde0f5');
    baseGrad.addColorStop(0.92, '#95b4d6');
    baseGrad.addColorStop(1, '#7999bd');
  } else {
    baseGrad.addColorStop(0, '#ffffff');
    baseGrad.addColorStop(0.4, '#f7faff');
    baseGrad.addColorStop(0.72, '#e2eefb');
    baseGrad.addColorStop(0.92, '#c0d3eb');
    baseGrad.addColorStop(1, '#a6bfde');
  }
  g.fillStyle = baseGrad;
  g.fillRect(0, 0, size, size);

  for (let i = 0; i < 24; i += 1) {
    const a = rng() * Math.PI * 2;
    const dist = Math.pow(rng(), 0.62) * r * 0.8;
    const dx = mid + Math.cos(a) * dist;
    const dy = mid + Math.sin(a) * dist;
    const dr = r * (0.09 + rng() * 0.16);
    const dimple = g.createRadialGradient(dx - dr * 0.22, dy - dr * 0.22, 0, dx, dy, dr);
    const isShadow = i % 2 === 0;
    if (isShadow) {
      dimple.addColorStop(0, darkMode ? 'rgba(126, 162, 204, 0.34)' : 'rgba(128, 158, 198, 0.24)');
      dimple.addColorStop(0.6, darkMode ? 'rgba(148, 180, 218, 0.14)' : 'rgba(148, 176, 214, 0.1)');
      dimple.addColorStop(1, 'rgba(130, 166, 206, 0)');
    } else {
      dimple.addColorStop(0, 'rgba(255, 255, 255, 0.82)');
      dimple.addColorStop(0.55, 'rgba(250, 253, 255, 0.32)');
      dimple.addColorStop(1, 'rgba(255, 255, 255, 0)');
    }
    g.fillStyle = dimple;
    g.beginPath();
    g.arc(dx, dy, dr, 0, Math.PI * 2);
    g.fill();
  }

  const crest = g.createRadialGradient(
    mid - r * 0.3,
    mid - r * 0.32,
    r * 0.04,
    mid - r * 0.26,
    mid - r * 0.28,
    r * 0.48,
  );
  crest.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
  crest.addColorStop(0.5, 'rgba(255, 255, 255, 0.36)');
  crest.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = crest;
  g.beginPath();
  g.arc(mid - r * 0.26, mid - r * 0.28, r * 0.48, 0, Math.PI * 2);
  g.fill();

  for (let i = 0; i < 48; i += 1) {
    const a = rng() * Math.PI * 2;
    const dist = Math.sqrt(rng()) * r * 0.9;
    const gx = mid + Math.cos(a) * dist;
    const gy = mid + Math.sin(a) * dist;
    const gr = size * (0.007 + rng() * 0.015);
    g.fillStyle =
      rng() < 0.62
        ? `rgba(255, 255, 255, ${(0.58 + rng() * 0.4).toFixed(2)})`
        : `rgba(128, 160, 204, ${(0.14 + rng() * 0.16).toFixed(2)})`;
    g.beginPath();
    g.arc(gx, gy, gr, 0, Math.PI * 2);
    g.fill();
  }

  const bounce = g.createRadialGradient(
    mid + r * 0.46,
    mid + r * 0.46,
    r * 0.05,
    mid + r * 0.38,
    mid + r * 0.38,
    r * 0.55,
  );
  bounce.addColorStop(0, darkMode ? 'rgba(218, 238, 255, 0.32)' : 'rgba(232, 244, 255, 0.36)');
  bounce.addColorStop(1, 'rgba(218, 238, 255, 0)');
  g.fillStyle = bounce;
  g.fillRect(0, 0, size, size);

  traceOutline(g, 1);
  g.strokeStyle = darkMode ? 'rgba(244, 250, 255, 0.46)' : 'rgba(148, 178, 214, 0.36)';
  g.lineWidth = size * 0.016;
  g.stroke();

  g.restore();

  if (!darkMode) {
    traceOutline(g, 1);
    g.strokeStyle = 'rgba(128, 158, 198, 0.24)';
    g.lineWidth = size * 0.01;
    g.stroke();
  }

  return c;
}

export function createSnowSpriteBank(darkMode: boolean): SnowSpriteBank {
  return {
    powder: createBokehSprite(48, darkMode, 'powder'),
    mid: createBokehSprite(64, darkMode, 'mid'),
    orb: createBokehSprite(96, darkMode, 'orb'),
    crystals: [
      createDendriteSprite(96, darkMode),
      createPlateCrystalSprite(96, darkMode),
      createStarburstSprite(96, darkMode),
    ],
    glint: createGlintSprite(48, darkMode),
    snowball: createSnowballSprite(128, darkMode),
  };
}

export function renderSnowDrift(
  ctx: CanvasRenderingContext2D,
  ledge: SnowLedge,
  isDark: boolean,
  elapsed: number,
): void {
  const {heights} = ledge.drift;
  const len = heights.length;
  if (len < 3) return;

  let maxH = 0;
  for (let i = 0; i < len; i += 1) {
    if (heights[i] > maxH) maxH = heights[i];
  }
  if (maxH < 0.25) return;

  const startX = ledge.x + ledge.insetLeft;
  const usableW = Math.max(24, ledge.width - ledge.insetLeft - ledge.insetRight);
  const endX = startX + usableW;

  const strainRatio = Math.max(0, Math.min(1, (ledge.strain - 0.78) / 0.22));
  const jitterX =
    strainRatio > 0 ? Math.sin(elapsed * 42 + ledge.x * 0.1) * strainRatio * 0.85 : 0;
  const jitterY =
    strainRatio > 0 ? Math.cos(elapsed * 37 + ledge.y * 0.1) * strainRatio * 0.4 : 0;

  const drapeCapPx = Math.min(7.5, Math.max(4.5, ledge.maxDepth * 0.54));
  const seedPhase = (ledge.id.length * 1.7 + (ledge.width % 13) * 0.41) % 6.28;
  const getDrapeAt = (i: number): number => {
    const h = heights[i];
    if (h < 0.35) return 0;
    const t = i / Math.max(1, len - 1);
    const edgeFade = Math.sin(Math.min(1, Math.min(t, 1 - t) * 14) * (Math.PI / 2));
    const scallop =
      0.56 +
      0.26 * Math.sin(i * 0.42 + seedPhase) +
      0.18 * Math.cos(i * 0.91 - seedPhase * 0.7);
    const depthFactor = Math.min(1, h / Math.max(3.5, ledge.maxDepth * 0.55));
    return drapeCapPx * depthFactor * scallop * edgeFade;
  };

  ctx.save();
  ctx.translate(jitterX, jitterY);

  ctx.beginPath();
  ctx.moveTo(startX, ledge.y + 0.5);
  for (let i = 0; i < len - 1; i += 1) {
    const x0 = startX + (i / (len - 1)) * usableW;
    const y0 = ledge.y - heights[i] + 0.5;
    const x1 = startX + ((i + 1) / (len - 1)) * usableW;
    const y1 = ledge.y - heights[i + 1] + 0.5;
    ctx.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5);
  }
  ctx.lineTo(endX, ledge.y + 0.5);

  for (let i = len - 1; i > 0; i -= 1) {
    const x0 = startX + (i / (len - 1)) * usableW;
    const y0 = ledge.y + getDrapeAt(i);
    const x1 = startX + ((i - 1) / (len - 1)) * usableW;
    const y1 = ledge.y + getDrapeAt(i - 1);
    ctx.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5);
  }
  ctx.lineTo(startX, ledge.y + 0.5);
  ctx.closePath();

  ctx.shadowColor = isDark ? 'rgba(4, 10, 24, 0.52)' : 'rgba(62, 96, 146, 0.22)';
  ctx.shadowBlur = isDark ? 6 : 5;
  ctx.shadowOffsetY = isDark ? 2.5 : 2;

  const rimGrad = ctx.createLinearGradient(0, ledge.y - ledge.maxDepth, 0, ledge.y + drapeCapPx);
  if (isDark) {
    rimGrad.addColorStop(0, '#FFFFFF');
    rimGrad.addColorStop(0.48, '#EEF5FF');
    rimGrad.addColorStop(0.78, '#C8DCF2');
    rimGrad.addColorStop(1, '#9CBAD9');
  } else {
    rimGrad.addColorStop(0, '#FFFFFF');
    rimGrad.addColorStop(0.5, '#F5F9FF');
    rimGrad.addColorStop(0.82, '#E0ECF9');
    rimGrad.addColorStop(1, '#C9DDF2');
  }
  ctx.fillStyle = rimGrad;
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  ctx.beginPath();
  let penDown = false;
  for (let i = 1; i < len - 2; i += 1) {
    if (heights[i] < 0.75) {
      penDown = false;
      continue;
    }
    const x0 = startX + (i / (len - 1)) * usableW;
    const y0 = ledge.y - heights[i] + 1.15;
    const x1 = startX + ((i + 1) / (len - 1)) * usableW;
    const y1 = ledge.y - heights[i + 1] + 1.15;
    if (!penDown) {
      ctx.moveTo(x0, y0);
      penDown = true;
    } else {
      ctx.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5);
    }
  }
  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.94)' : 'rgba(255, 255, 255, 0.98)';
  ctx.lineWidth = 1.25;
  ctx.lineCap = 'round';
  ctx.stroke();

  if (isDark) {
    ctx.beginPath();
    penDown = false;
    for (let i = 2; i < len - 2; i += 1) {
      const d = getDrapeAt(i);
      if (d < 1.1) {
        penDown = false;
        continue;
      }
      const x0 = startX + (i / (len - 1)) * usableW;
      const y0 = ledge.y + d - 0.5;
      const x1 = startX + ((i + 1) / (len - 1)) * usableW;
      const y1 = ledge.y + getDrapeAt(i + 1) - 0.5;
      if (!penDown) {
        ctx.moveTo(x0, y0);
        penDown = true;
      } else {
        ctx.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5);
      }
    }
    ctx.strokeStyle = 'rgba(130, 166, 210, 0.34)';
    ctx.lineWidth = 0.85;
    ctx.stroke();
  }

  if (strainRatio > 0.45 || ledge.crackFlash > 0.08) {
    const crackAlpha = Math.max((strainRatio - 0.3) * 0.72, ledge.crackFlash * 0.88);
    let peakIdx = Math.floor(len * 0.5);
    let peakVal = 0;
    for (let i = 2; i < len - 2; i += 1) {
      if (heights[i] > peakVal) {
        peakVal = heights[i];
        peakIdx = i;
      }
    }
    const cx = startX + (peakIdx / (len - 1)) * usableW;
    const topY = ledge.y - peakVal + 1;
    ctx.strokeStyle = isDark
      ? `rgba(115, 165, 224, ${crackAlpha.toFixed(3)})`
      : `rgba(98, 134, 182, ${crackAlpha.toFixed(3)})`;
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(cx, topY);
    ctx.lineTo(cx - 2.4, topY + peakVal * 0.42);
    ctx.lineTo(cx + 1.6, topY + peakVal * 0.82);
    ctx.stroke();
  }

  ctx.restore();
}

export function renderSnowballOverlay(
  ctx: CanvasRenderingContext2D,
  physics: SnowPhysicsState,
  sprites: Pick<SnowSpriteBank, 'snowball' | 'powder' | 'glint'>,
  isDark: boolean,
  elapsed: number,
  width: number,
  height: number,
  drawLedges = true,
  offsetY = 0,
): void {
  ctx.clearRect(0, 0, width, height);
  if (
    (!drawLedges || physics.ledges.size === 0) &&
    physics.balls.length === 0 &&
    physics.chunks.length === 0 &&
    physics.puffs.length === 0
  ) {
    return;
  }

  const {snowball, powder, glint} = sprites;
  const minVisY = offsetY - 80;
  const maxVisY = offsetY + height + 80;

  ctx.save();
  if (offsetY !== 0) {
    ctx.translate(0, -offsetY);
  }

  if (drawLedges && physics.ledges.size > 0) {
    for (const ledge of physics.ledges.values()) {
      if (ledge.y < minVisY || ledge.y > maxVisY) continue;
      renderSnowDrift(ctx, ledge, isDark, elapsed);
    }
  }

  for (let i = 0; i < physics.chunks.length; i += 1) {
    const c = physics.chunks[i];
    if (c.opacity <= 0.03 || c.y < minVisY || c.y > maxVisY) continue;
    ctx.save();
    ctx.globalAlpha = c.opacity;
    ctx.translate(c.x, c.y);
    ctx.rotate(c.angle);

    ctx.beginPath();
    const pts = 6;
    for (let k = 0; k <= pts; k += 1) {
      const a = (k / pts) * Math.PI * 2;
      const wobble = 0.78 + 0.28 * Math.sin(a * 2 + c.seed * 6.28) + 0.14 * Math.cos(a * 3 - c.seed * 4);
      const px = Math.cos(a) * c.radius * wobble;
      const py = Math.sin(a) * c.radius * wobble * 0.85;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();

    const grad = ctx.createRadialGradient(
      -c.radius * 0.28,
      -c.radius * 0.28,
      0.5,
      0,
      0,
      c.radius * 1.15,
    );
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.68, isDark ? '#dfeeff' : '#f2f7fd');
    grad.addColorStop(1, isDark ? '#8fb2d8' : '#bcd1e8');
    ctx.fillStyle = grad;
    ctx.fill();
    if (!isDark) {
      ctx.strokeStyle = 'rgba(128, 158, 198, 0.24)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }
    ctx.restore();
  }

  for (let i = 0; i < physics.balls.length; i += 1) {
    const b = physics.balls[i];
    if (b.y < minVisY || b.y > maxVisY) continue;
    const drawDiameter = b.radius / 0.41;
    const half = drawDiameter * 0.5;

    ctx.save();
    ctx.globalAlpha = b.opacity;

    if (b.mode !== 'airborne') {
      const shadowOffsetY = b.radius * 0.34;
      const shadowR = b.radius * 1.06;
      const shadow = ctx.createRadialGradient(
        b.x + b.radius * 0.04,
        b.y + shadowOffsetY,
        b.radius * 0.08,
        b.x + b.radius * 0.04,
        b.y + shadowOffsetY,
        shadowR,
      );
      shadow.addColorStop(0, isDark ? 'rgba(2, 6, 18, 0.52)' : 'rgba(42, 74, 118, 0.24)');
      shadow.addColorStop(0.65, isDark ? 'rgba(2, 6, 18, 0.16)' : 'rgba(42, 74, 118, 0.07)');
      shadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = shadow;
      ctx.beginPath();
      ctx.ellipse(
        b.x + b.radius * 0.04,
        b.y + shadowOffsetY,
        shadowR * 1.02,
        shadowR * 0.46,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }

    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.squashAngle);
    ctx.scale(b.squashX, b.squashY);
    ctx.rotate(b.angle - b.squashAngle);
    ctx.drawImage(snowball, -half, -half, drawDiameter, drawDiameter);
    ctx.restore();

    if (b.edgeHoverStrength > 0.08) {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.strokeStyle = isDark
        ? `rgba(196, 232, 255, ${(0.56 * b.edgeHoverStrength).toFixed(3)})`
        : `rgba(96, 144, 206, ${(0.52 * b.edgeHoverStrength).toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, b.radius + 3, b.edgeHoverAngle - 0.52, b.edgeHoverAngle + 0.52);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  for (let i = 0; i < physics.puffs.length; i += 1) {
    const p = physics.puffs[i];
    if (p.y < minVisY || p.y > maxVisY) continue;
    const t = p.life / p.maxLife;
    const alpha = (1 - t) * (1 - t) * p.alpha;
    if (alpha <= 0.02) continue;
    if (p.sparkle) {
      const s = p.radius * (1.8 - t * 0.5) * 2;
      ctx.globalAlpha = alpha;
      ctx.drawImage(glint, p.x - s * 0.5, p.y - s * 0.5, s, s);
    } else {
      const pr = p.radius * (1 + t * 0.9);
      ctx.globalAlpha = alpha;
      ctx.drawImage(powder, p.x - pr * 1.4, p.y - pr * 1.4, pr * 2.8, pr * 2.8);
    }
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}
