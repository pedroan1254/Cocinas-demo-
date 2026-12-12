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

/* ---------- Ruido determinista ---------- */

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

function makeNoise(seed: number, period = 64) {
  const rnd = mulberry32(seed);
  const grid = new Float32Array(period * period).map(() => rnd());
  const at = (x: number, y: number) => grid[(((y % period) + period) % period) * period + (((x % period) + period) % period)]!;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const value = (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const tx = smooth(x - xi);
    const ty = smooth(y - yi);
    const a = at(xi, yi);
    const b = at(xi + 1, yi);
    const c = at(xi, yi + 1);
    const d = at(xi + 1, yi + 1);
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
  return (x: number, y: number, octaves = 4) => {
    let sum = 0;
    let amp = 0.5;
    let f = 1;
    for (let i = 0; i < octaves; i++) {
      sum += amp * value(x * f, y * f);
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

function wood(f: FinishOption, size = 512): GeneratedTexture {
  const c1 = hexToRgb(f.color);
  const c2 = hexToRgb(f.color2 ?? f.color);
  const n = makeNoise(7);
  const c = pixels(size, (x, y) => {
    const u = x / size;
    const v = y / size;
    const warp = n(u * 4, v * 1.2, 3) * 6;
    const grain = Math.sin((u * 26 + warp) * Math.PI) * 0.5 + 0.5;
    const fine = n(u * 90, v * 6, 2);
    const t = Math.min(1, Math.max(0, grain * 0.55 + fine * 0.45 - 0.1));
    return mix(c1, c2, t * 0.85);
  });
  return { map: toTexture(c), sizeCm: 60 };
}

function marble(f: FinishOption, size = 1024): GeneratedTexture {
  const base = hexToRgb(f.color);
  const vein = hexToRgb(f.color2 ?? "#999999");
  const n = makeNoise(11);
  const c = pixels(size, (x, y) => {
    const u = x / size;
    const v = y / size;
    const turb = n(u * 3, v * 3, 5);
    const s = Math.abs(Math.sin((u * 2.2 + v * 1.1 + turb * 2.4) * Math.PI));
    const veinT = Math.pow(1 - s, 18) * 0.9 + Math.pow(1 - s, 4) * 0.12;
    const cloud = (n(u * 6 + 3, v * 6, 3) - 0.5) * 0.08;
    return mix(base, vein, Math.min(1, Math.max(0, veinT + cloud)));
  });
  return { map: toTexture(c), sizeCm: 160 };
}

function stone(f: FinishOption, size = 512): GeneratedTexture {
  const base = hexToRgb(f.color);
  const fleck = hexToRgb(f.color2 ?? f.color);
  const n = makeNoise(23);
  const rnd = mulberry32(5);
  const c = pixels(size, (x, y) => {
    const t = n(x / 40, y / 40, 4) * 0.5 + (rnd() < 0.04 ? 0.6 : 0);
    return mix(base, fleck, Math.min(1, t * 0.7));
  });
  return { map: toTexture(c), sizeCm: 80 };
}

function concrete(f: FinishOption, size = 512): GeneratedTexture {
  const base = hexToRgb(f.color);
  const dark = hexToRgb(f.color2 ?? f.color);
  const n = makeNoise(31);
  const c = pixels(size, (x, y) => mix(base, dark, n(x / 60, y / 60, 5) * 0.9));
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
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + rnd() * 0.6;
      const rr = r * (0.6 + rnd() * 0.6);
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.fill();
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
      grad.addColorStop(0, `rgb(${col.map((ch) => Math.min(255, ch + 8)).join(",")})`);
      grad.addColorStop(1, `rgb(${col.map((ch) => Math.max(0, ch - 8)).join(",")})`);
      ctx.fillStyle = grad;
      ctx.fillRect(x + j / 2, r * th + j / 2, tw - j, th - j);
      bctx.fillStyle = "#fff";
      bctx.fillRect(x + j / 2, r * th + j / 2, tw - j, th - j);
    }
  }
  return { map: toTexture(c), bump: toTexture(b, false), sizeCm: opts.sizeCm };
}

function planks(f: FinishOption, size = 1024): GeneratedTexture {
  const base = wood(f, 256);
  const [c, ctx] = canvas(size);
  const img = base.map.image as HTMLCanvasElement;
  const boards = 8; // 8 tablas de 20 cm en 160 cm
  const bw = size / boards;
  const rnd = mulberry32(3);
  // Fondo con el color base: ninguna zona queda transparente (se vería negra).
  ctx.fillStyle = f.color;
  ctx.fillRect(0, 0, size, size);
  const srcW = img.width / 4;
  for (let i = 0; i < boards; i++) {
    let y = -rnd() * size;
    while (y < size) {
      const len = size * (0.35 + rnd() * 0.45);
      ctx.save();
      ctx.beginPath();
      ctx.rect(i * bw, y, bw, len);
      ctx.clip();
      ctx.filter = `brightness(${0.9 + rnd() * 0.2})`;
      // Rectángulo de origen siempre dentro de la imagen.
      ctx.drawImage(img, rnd() * (img.width - srcW), 0, srcW, img.height, i * bw, y, bw, len);
      ctx.restore();
      ctx.fillStyle = "rgba(40,25,15,0.35)";
      ctx.fillRect(i * bw, y, bw, 1.5);
      y += len;
    }
    ctx.fillStyle = "rgba(40,25,15,0.4)";
    ctx.fillRect(i * bw, 0, 1.5, size);
  }
  return { map: toTexture(c), sizeCm: 160 };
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
      tex = tiles(f, { cols: 4, rows: 8, offsetRows: true, sizeCm: 60, joint: 3, variation: 0.04, seed: 1 });
      break;
    case "tile-zellige":
      tex = tiles(f, { cols: 6, rows: 6, offsetRows: false, sizeCm: 60, joint: 3, variation: 0.18, seed: 2 });
      break;
    case "tile-square":
      tex = tiles(f, { cols: 2, rows: 2, offsetRows: false, sizeCm: 120, joint: 2, variation: 0.03, seed: 3 });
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
