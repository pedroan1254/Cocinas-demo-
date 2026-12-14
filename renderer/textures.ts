/**
 * Texturas procedurales en canvas (madera, mármol, piedra, azulejo…).
 * Se generan una vez por acabado y se cachean. Cada textura indica cuántos cm
 * reales cubre para poder aplicarla a escala sobre geometrías con UV en cm.
 */
import * as THREE from "three";
import type { FinishOption } from "../config/catalog";

export interface GeneratedTexture {
  map: THREE.CanvasTexture;
  bump?: THREE.CanvasTexture;
  /** Tamaño real (cm) que representa la textura completa. */
  sizeCm: number;
}

const cache = new Map<string, GeneratedTexture>();

/* ---------- Ruido determinista y periódico (sin costuras al repetir) ---------- */

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash3(ix: number, iy: number, s: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(s, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Ruido de valor sobre el cuadrado unidad, periódico en u y v: `px`/`py` son las
 * celdas por lado en la primera octava. Pasar u, v en 0..1 (o cualquier real).
 */
function makeNoise(seed: number, px: number, py = px) {
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const mod = (a: number, n: number) => ((a % n) + n) % n;
  const octave = (u: number, v: number, f: number, salt: number) => {
    const NX = px * f;
    const NY = py * f;
    const x = u * NX;
    const y = v * NY;
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const tx = smooth(x - xi);
    const ty = smooth(y - yi);
    const x0 = mod(xi, NX);
    const x1 = mod(xi + 1, NX);
    const y0 = mod(yi, NY);
    const y1 = mod(yi + 1, NY);
    const a = hash3(x0, y0, salt);
    const b = hash3(x1, y0, salt);
    const c = hash3(x0, y1, salt);
    const d = hash3(x1, y1, salt);
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
  return (u: number, v: number, octaves = 4) => {
    let sum = 0;
    let amp = 0.5;
    let f = 1;
    for (let i = 0; i < octaves; i++) {
      sum += amp * octave(u, v, f, seed * 31 + i);
      f *= 2;
      amp *= 0.5;
    }
    return sum / (1 - Math.pow(0.5, octaves));
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Acerca el color a su gris (saturación contenida). `k` = 0 sin cambio, 1 gris. */
function desaturate(c: [number, number, number], k: number): [number, number, number] {
  const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return mix(c, [l, l, l], k);
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  return [c, ctx];
}

function pixels(size: number, fn: (x: number, y: number) => [number, number, number]): HTMLCanvasElement {
  const [c, ctx] = canvas(size);
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b] = fn(x, y);
      const i = (y * size + x) * 4;
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function toTexture(c: HTMLCanvasElement, color = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/* ---------- Generadores ---------- */

/** Veta de madera (u = ancho, v = largo de la fibra). Devuelve 0..1 entre el tono 1 y el 2. */
function woodGrain(n: { warp: ReturnType<typeof makeNoise>; fine: ReturnType<typeof makeNoise>; mid: ReturnType<typeof makeNoise> }, u: number, v: number, rings: number): number {
  const warp = n.warp(u, v, 2);
  const ring = Math.sin(2 * Math.PI * (u * rings + warp * 1.4)) * 0.5 + 0.5;
  const fine = n.fine(u, v, 2);
  const mid = n.mid(u, v, 3);
  return clamp01((ring * 0.3 + fine * 0.4 + mid * 0.3 - 0.22) / 0.55);
}

function woodNoises(seed: number) {
  return { warp: makeNoise(seed, 2, 2), fine: makeNoise(seed + 1, 40, 3), mid: makeNoise(seed + 2, 8, 2) };
}

function wood(f: FinishOption, size = 512): GeneratedTexture {
  const c1 = hexToRgb(f.color);
  const c2 = hexToRgb(f.color2 ?? f.color);
  const n = woodNoises(7);
  const c = pixels(size, (x, y) => mix(c1, c2, woodGrain(n, x / size, y / size, 6) * 0.8));
  return { map: toTexture(c), sizeCm: 60 };
}

function marble(f: FinishOption, size = 1024): GeneratedTexture {
  const base = hexToRgb(f.color);
  const vein = hexToRgb(f.color2 ?? "#999999");
  const nTurb = makeNoise(11, 3, 3);
  const nCloud = makeNoise(12, 6, 6);
  const c = pixels(size, (x, y) => {
    const u = x / size;
    const v = y / size;
    const turb = nTurb(u, v, 5);
    // Frecuencias enteras: |sin| tiene periodo 1, así que el patrón enlaza sin costura.
    const s = Math.abs(Math.sin((u * 2 + v + turb * 2.4) * Math.PI));
    const veinT = Math.pow(1 - s, 20) * 0.8 + Math.pow(1 - s, 5) * 0.1;
    const cloud = (nCloud(u, v, 3) - 0.5) * 0.08;
    return mix(base, vein, clamp01(veinT + cloud));
  });
  return { map: toTexture(c), sizeCm: 160 };
}

function stone(f: FinishOption, size = 512): GeneratedTexture {
  const base = hexToRgb(f.color);
  const fleck = hexToRgb(f.color2 ?? f.color);
  const n = makeNoise(23, 12, 12);
  const rnd = mulberry32(5);
  const c = pixels(size, (x, y) => {
    const t = n(x / size, y / size, 4) * 0.5 + (rnd() < 0.03 ? 0.45 : 0);
    return mix(base, fleck, Math.min(1, t * 0.7));
  });
  return { map: toTexture(c), sizeCm: 80 };
}

function concrete(f: FinishOption, size = 512): GeneratedTexture {
  const base = hexToRgb(f.color);
  const dark = hexToRgb(f.color2 ?? f.color);
  const n = makeNoise(31, 6, 6);
  const c = pixels(size, (x, y) => mix(base, dark, n(x / size, y / size, 5) * 0.9));
  return { map: toTexture(c), sizeCm: 150 };
}

function terrazzo(f: FinishOption, size = 512): GeneratedTexture {
  const [c, ctx] = canvas(size);
  ctx.fillStyle = f.color;
  ctx.fillRect(0, 0, size, size);
  const rnd = mulberry32(42);
  const chips = [f.color2 ?? "#888", "#C9B9A0", "#6F7A72", "#B58B6B", "#FFFFFF"];
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = chips[Math.floor(rnd() * chips.length)]!;
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 1.5 + rnd() * 5;
    const pts: [number, number][] = [];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + rnd() * 0.6;
      const rr = r * (0.6 + rnd() * 0.6);
      pts.push([Math.cos(a) * rr, Math.sin(a) * rr]);
    }
    // Las piezas junto al borde se repiten al otro lado para que la textura enlace.
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (Math.abs(x + ox - size / 2) > size / 2 + 8 || Math.abs(y + oy - size / 2) > size / 2 + 8) continue;
        ctx.beginPath();
        for (const [px, py] of pts) ctx.lineTo(x + ox + px, y + oy + py);
        ctx.fill();
      }
    }
  }
  return { map: toTexture(c), sizeCm: 60 };
}

/** Rejilla de piezas con junta. Devuelve color + relieve. */
function tiles(
  f: FinishOption,
  opts: { cols: number; rows: number; offsetRows: boolean; sizeCm: number; joint: number; variation: number; seed: number },
  size = 512,
): GeneratedTexture {
  const [c, ctx] = canvas(size);
  const [b, bctx] = canvas(size);
  const grout = f.color2 ?? "#cccccc";
  ctx.fillStyle = grout;
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = "#000";
  bctx.fillRect(0, 0, size, size);
  const tw = size / opts.cols;
  const th = size / opts.rows;
  const j = opts.joint;
  const base = hexToRgb(f.color);
  const rnd = mulberry32(opts.seed);
  for (let r = 0; r < opts.rows; r++) {
    const off = opts.offsetRows && r % 2 ? tw / 2 : 0;
    for (let k = -1; k < opts.cols + 1; k++) {
      const x = k * tw + off;
      const v = (rnd() - 0.5) * opts.variation;
      const col = base.map((ch) => Math.max(0, Math.min(255, ch * (1 + v)))) as [number, number, number];
      const grad = ctx.createLinearGradient(x, r * th, x + tw, r * th + th);
      grad.addColorStop(0, `rgb(${col.map((ch) => Math.min(255, ch + 5)).join(",")})`);
      grad.addColorStop(1, `rgb(${col.map((ch) => Math.max(0, ch - 5)).join(",")})`);
      ctx.fillStyle = grad;
      ctx.fillRect(x + j / 2, r * th + j / 2, tw - j, th - j);
      bctx.fillStyle = "#fff";
      bctx.fillRect(x + j / 2, r * th + j / 2, tw - j, th - j);
    }
  }
  return { map: toTexture(c), bump: toTexture(b, false), sizeCm: opts.sizeCm };
}

/**
 * Tarima a escala real: lamas de 20 cm de ancho y 100–210 cm de largo, en un
 * mosaico de 360 × 360 cm (18 lamas). Cada pieza tiene su propio tono, su propia
 * veta y su junta, y los cortes están escalonados, así que no hay repetición evidente.
 */
function planks(f: FinishOption, size = 1536): GeneratedTexture {
  const SIZE_CM = 360;
  const BOARDS = 18;
  const bw = size / BOARDS;
  const pxPerCm = size / SIZE_CM;
  const c1 = desaturate(hexToRgb(f.color), 0.22);
  const c2 = desaturate(hexToRgb(f.color2 ?? f.color), 0.22);
  const rnd = mulberry32(3);
  const n = woodNoises(17);
  const nTone = makeNoise(5, 3, 3);

  // Piezas de cada lama: 2 o 3 tramos cíclicos que suman exactamente 360 cm.
  type Seg = { y0: number; y1: number; tone: number; warm: number; ox: number; oy: number };
  const segmap: Seg[][] = [];
  for (let i = 0; i < BOARDS; i++) {
    const cnt = rnd() < 0.7 ? 3 : 2;
    const raw = Array.from({ length: cnt }, () => 0.85 + rnd() * 0.3);
    const total = raw.reduce((a, b) => a + b, 0);
    let y = Math.floor(rnd() * size);
    const segs: Seg[] = [];
    for (const r of raw) {
      const len = (r / total) * size;
      segs.push({ y0: y, y1: y + len, tone: 0.955 + rnd() * 0.09, warm: (rnd() - 0.5) * 0.07, ox: rnd(), oy: rnd() });
      y += len;
    }
    segmap.push(segs);
  }
  // Tramo de cada pixel de cada lama (índice por fila de pixeles).
  const segAt = segmap.map((segs) => {
    const arr = new Int8Array(size);
    for (let y = 0; y < size; y++) {
      for (let s = 0; s < segs.length; s++) {
        const seg = segs[s]!;
        const yy = ((y - seg.y0) % size + size) % size;
        if (yy < seg.y1 - seg.y0) {
          arr[y] = s;
          break;
        }
      }
    }
    return arr;
  });
  const jointPx = Math.max(1, 0.35 * pxPerCm);

  const c = pixels(size, (x, y) => {
    const bi = Math.min(BOARDS - 1, Math.floor(x / bw));
    const segs = segmap[bi]!;
    const si = segAt[bi]![y]!;
    const seg = segs[si]!;
    const xin = x - bi * bw;
    const yin = (((y - seg.y0) % size) + size) % size;
    const segLen = seg.y1 - seg.y0;
    // Veta propia de cada pieza (desplazada en el ruido).
    const u = xin / bw;
    const v = (yin / size + seg.oy) % 1;
    const g = woodGrain(n, (seg.ox + u * 0.25) % 1, v, 8);
    const grain = clamp01(g * 0.9 + (nTone(x / size, y / size, 2) - 0.5) * 0.25);
    let col = mix(c1, c2, grain * 0.75);
    col = [col[0] * seg.tone * (1 + seg.warm), col[1] * seg.tone, col[2] * seg.tone * (1 - seg.warm)];
    // Juntas: lado de la lama y testa de cada pieza.
    const dEdge = Math.min(xin, bw - xin);
    const dEnd = Math.min(yin, segLen - yin);
    const d = Math.min(dEdge, dEnd);
    if (d < jointPx) col = [col[0] * 0.55, col[1] * 0.55, col[2] * 0.55];
    else if (d < jointPx + 1.2) col = [col[0] * 0.9, col[1] * 0.9, col[2] * 0.9];
    return col;
  });
  return { map: toTexture(c), sizeCm: SIZE_CM };
}

export function finishTexture(f: FinishOption): GeneratedTexture | null {
  const key = `${f.texture}|${f.color}|${f.color2 ?? ""}`;
  const hit = cache.get(key);
  if (hit) return hit;
  let tex: GeneratedTexture | null = null;
  switch (f.texture) {
    case "wood":
      tex = wood(f);
      break;
    case "marble":
      tex = marble(f);
      break;
    case "stone":
      tex = stone(f);
      break;
    case "concrete":
      tex = concrete(f);
      break;
    case "terrazzo":
      tex = terrazzo(f);
      break;
    case "planks":
      tex = planks(f);
      break;
    case "tile-subway":
      // 7,5 × 15 cm en un mosaico de 120 cm.
      tex = tiles(f, { cols: 8, rows: 16, offsetRows: true, sizeCm: 120, joint: 3, variation: 0.05, seed: 1 }, 1024);
      break;
    case "tile-zellige":
      tex = tiles(f, { cols: 6, rows: 6, offsetRows: false, sizeCm: 60, joint: 3, variation: 0.14, seed: 2 });
      break;
    case "tile-square":
      // Piezas de 60 cm en un mosaico de 240 cm (16 piezas distintas).
      tex = tiles(f, { cols: 4, rows: 4, offsetRows: false, sizeCm: 240, joint: 3, variation: 0.05, seed: 3 }, 1024);
      break;
    case "none":
      tex = null;
  }
  if (tex) cache.set(key, tex);
  return tex;
}

/** Textura de la placa de inducción (zonas de cocción). */
export function inductionTexture(): THREE.CanvasTexture {
  const key = "induction";
  const hit = cache.get(key);
  if (hit) return hit.map;
  const [c, ctx] = canvas(256);
  ctx.fillStyle = "#0d0e10";
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = "rgba(200,200,200,0.35)";
  ctx.lineWidth = 2;
  for (const [x, y, r] of [
    [70, 75, 44],
    [186, 75, 36],
    [70, 185, 36],
    [186, 185, 48],
  ] as const) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(220,220,220,0.5)";
  ctx.fillRect(108, 236, 40, 4);
  const t = toTexture(c);
  cache.set(key, { map: t, sizeCm: 0 });
  return t;
}

/** Sombra de contacto horneada: huellas desenfocadas sobre el suelo. */
export function contactShadowTexture(lengthCm: number, widthCm: number, rects: { x0: number; x1: number; z0: number; z1: number }[]): THREE.CanvasTexture {
  const scale = 512 / Math.max(lengthCm, widthCm);
  const w = Math.ceil(lengthCm * scale);
  const h = Math.ceil(widthCm * scale);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  const blur = 14 * scale * 1.6;
  // Truco de sombra desplazada: se dibuja fuera del lienzo y solo su sombra cae dentro.
  const off = w + 100;
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = blur;
  ctx.shadowOffsetX = off;
  ctx.fillStyle = "#000";
  for (const r of rects) {
    const pad = 1.5 * scale;
    ctx.fillRect(r.x0 * scale - off - pad, r.z0 * scale - pad, (r.x1 - r.x0) * scale + pad * 2, (r.z1 - r.z0) * scale + pad * 2);
  }
  // Oscurecimiento suave junto a las paredes (oclusión ambiental).
  ctx.shadowColor = "rgba(0,0,0,0.25)";
  ctx.shadowBlur = 24 * scale;
  ctx.fillRect(-off - 20, -20, w + 40, 20);
  ctx.fillRect(-off - 20, h, w + 40, 20);
  ctx.fillRect(-off - 20, -20, 20, h + 40);
  ctx.fillRect(w - off, -20, 20, h + 40);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
