import type { BaseModule, KitchenDesign, Opening, WallId } from "../../schema/design";
import { isTall } from "../../schema/design";
import { counterSpans } from "../../renderer/layout";
import {
  islandCabinetRect,
  islandLongAxis,
  islandModuleOrigin,
  islandRect,
  moduleDepth,
  placeModules,
  rectsOverlap,
  roundCm,
  runDepth,
  runModules,
  toWorld,
  wallFrame,
  wallLength,
  type Rect,
  type Vec2,
  type WallFrame,
} from "../../validation/geometry";
import { svgIcon, h } from "../dom";
import { layoutPhrase } from "./labels";

/**
 * Planta acotada en 2D de un diseño (SVG como string o como elemento).
 * Módulo puro: no toca el DOM salvo `floorPlanElement` y `floorPlanLegend`.
 * Los estilos están en `ui/styles/floorplan.css`.
 */
export interface FloorPlanOptions {
  /** Miniatura: sin cotas por módulo, sin leyenda, trazo simplificado. */
  compact?: boolean;
  /** Por defecto true (en compacto false). */
  showUppers?: boolean;
  /** Por defecto true (en compacto false). */
  showDimensions?: boolean;
  /** <title> accesible del SVG. */
  title?: string;
  /**
   * Ancho (px) en el que se va a mostrar. Si con él los textos saldrían ilegibles
   * (< 8,5 px), se simplifican las cotas (solo la cadena de módulos) y se sube el
   * tamaño de letra en unidades de viewBox.
   */
  fitWidth?: number;
}

const SVG_NS = "http://www.w3.org/2000/svg";
let instanceCounter = 0;

/** Escapa texto para usarlo en contenido o atributos de SVG. */
function esc(v: string | number): string {
  return String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
const n = (v: number) => String(roundCm(v));
const WALLS: WallId[] = ["A", "B", "C", "D"];

interface Ctx {
  fs: number; // tamaño de texto base (unidades de viewBox)
  wallT: number;
  compact: boolean;
  dims: boolean;
  out: string[];
  hatchId: string;
}

/** Rectángulo en coordenadas de planta a partir de un tramo [a,b] sobre la pared y [n0,n1] hacia el interior. */
function wallRect(frame: WallFrame, a: number, b: number, n0: number, n1: number): Rect {
  const p = toWorld(frame, a, n0);
  const q = toWorld(frame, b, n1);
  return { x0: Math.min(p.x, q.x), x1: Math.max(p.x, q.x), z0: Math.min(p.z, q.z), z1: Math.max(p.z, q.z) };
}

function rectEl(r: Rect, cls: string, extra = ""): string {
  return `<rect x="${n(r.x0)}" y="${n(r.z0)}" width="${n(r.x1 - r.x0)}" height="${n(r.z1 - r.z0)}" class="${cls}"${extra ? " " + extra : ""}/>`;
}
const line = (x1: number, y1: number, x2: number, y2: number, cls: string) =>
  `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" class="${cls}"/>`;
const text = (x: number, y: number, s: string | number, cls: string, size: number, anchor = "middle", extra = "") =>
  `<text x="${n(x)}" y="${n(y)}" class="${cls}" font-size="${n(size)}" text-anchor="${anchor}"${extra ? " " + extra : ""}>${esc(s)}</text>`;
const textW = (s: string, size: number) => s.length * size * 0.6;

/* ------------------------------------------------------------------ */
/* Cotas                                                              */
/* ------------------------------------------------------------------ */

/**
 * Cadena de cotas sobre una línea horizontal ("h") o vertical ("v").
 * `pts` son las posiciones (ya en planta) de las divisiones; `labels[i]` va entre pts[i] y pts[i+1].
 * `ext` (opcional) son los puntos de origen de las líneas de referencia.
 */
function dimChain(c: Ctx, axis: "h" | "v", pts: Vec2[], labels: (string | null)[], ext: Vec2[] | null, cls = "fp-dim"): void {
  if (pts.length < 2) return;
  const fsd = c.fs * 0.85;
  const tick = c.fs * 0.5;
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  const parts: string[] = [];
  parts.push(`<path d="M${n(first.x)} ${n(first.z)}L${n(last.x)} ${n(last.z)}" class="${cls}"/>`);
  pts.forEach((p, i) => {
    parts.push(line(p.x - tick, p.z + tick, p.x + tick, p.z - tick, `${cls} fp-dim-tick`));
    const e = ext?.[i];
    if (e) parts.push(line(e.x, e.z, p.x + (axis === "v" ? 0 : 0), p.z, "fp-dim-ext"));
  });
  labels.forEach((lab, i) => {
    if (!lab) return;
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const len = axis === "h" ? Math.abs(b.x - a.x) : Math.abs(b.z - a.z);
    if (textW(lab, fsd) + c.fs * 0.5 > len) return;
    const mx = (a.x + b.x) / 2;
    const mz = (a.z + b.z) / 2;
    if (axis === "h") parts.push(text(mx, mz - fsd * 0.35, lab, "fp-dim-text", fsd));
    else {
      const x = mx - fsd * 0.35;
      parts.push(text(x, mz, lab, "fp-dim-text", fsd, "middle", `transform="rotate(-90 ${n(x)} ${n(mz)})"`));
    }
  });
  c.out.push(`<g class="fp-dimgroup">${parts.join("")}</g>`);
}

/** Cota suelta con texto siempre visible (aunque no quepa, se coloca desplazada). */
function dimSingle(c: Ctx, axis: "h" | "v", a: Vec2, b: Vec2, label: string, cls = "fp-dim"): void {
  const fsd = c.fs * 0.85;
  const tick = c.fs * 0.5;
  const parts: string[] = [];
  parts.push(`<path d="M${n(a.x)} ${n(a.z)}L${n(b.x)} ${n(b.z)}" class="${cls}"/>`);
  for (const p of [a, b]) parts.push(line(p.x - tick, p.z + tick, p.x + tick, p.z - tick, `${cls} fp-dim-tick`));
  const mx = (a.x + b.x) / 2;
  const mz = (a.z + b.z) / 2;
  if (axis === "h") parts.push(text(mx, mz - fsd * 0.35, label, "fp-dim-text", fsd));
  else {
    const x = mx - fsd * 0.35;
    parts.push(text(x, mz, label, "fp-dim-text", fsd, "middle", `transform="rotate(-90 ${n(x)} ${n(mz)})"`));
  }
  c.out.push(`<g class="fp-dimgroup">${parts.join("")}</g>`);
}

/* ------------------------------------------------------------------ */
/* Módulos                                                            */
/* ------------------------------------------------------------------ */

function applianceSymbol(m: BaseModule, r: Rect, ctx: Ctx, wallSide: "z0" | "z1" | "x0" | "x1"): { symbol: string; cls: boolean } {
  // Posición "hacia la pared" y "hacia el frente" dentro del rectángulo, según el lado de la pared.
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  // `t` = fracción 0..1 desde la pared hacia el frente
  const at = (t: number): Vec2 => {
    switch (wallSide) {
      case "z0":
        return { x: cx, z: r.z0 + d * t };
      case "z1":
        return { x: cx, z: r.z1 - d * t };
      case "x0":
        return { x: r.x0 + w * t, z: cz };
      case "x1":
        return { x: r.x1 - w * t, z: cz };
    }
  };
  const app = m.appliance ?? "";
  const fs = ctx.fs;
  const mid = at(0.4);
  const minDim = Math.min(w, d);
  const sym: string[] = [];
  const letter = (p: Vec2, s: string) => text(p.x, p.z + fs * 0.3, s, "fp-sym-text", fs * 0.95);
  switch (m.type) {
    case "sink": {
      const double = app === "fregadero-2-senos" && m.width >= 80;
      const bw = Math.min(70, (w >= d ? w : d) - 14);
      const bd = Math.min(36, minDim - 14);
      const horizontal = wallSide === "z0" || wallSide === "z1";
      const sw = horizontal ? bw : bd;
      const sh = horizontal ? bd : bw;
      if (bw > 14 && bd > 10) {
        sym.push(`<rect x="${n(mid.x - sw / 2)}" y="${n(mid.z - sh / 2)}" width="${n(sw)}" height="${n(sh)}" rx="${n(Math.min(sw, sh) * 0.28)}" class="fp-sym"/>`);
        if (double) {
          if (horizontal) sym.push(line(mid.x, mid.z - sh / 2, mid.x, mid.z + sh / 2, "fp-sym"));
          else sym.push(line(mid.x - sw / 2, mid.z, mid.x + sw / 2, mid.z, "fp-sym"));
        }
      }
      return { symbol: sym.join(""), cls: true };
    }
    case "hob":
    case "hob-oven": {
      const p = at(m.type === "hob" ? 0.38 : 0.26);
      const four = w >= 55 && d >= 55 && m.width >= 55;
      const rr = Math.max(2.2, Math.min(w, d) * (four ? 0.105 : 0.15));
      const offs = four
        ? ([
            [-1, -1],
            [1, -1],
            [-1, 1],
            [1, 1],
          ] as const)
        : ([
            [-1, 0],
            [1, 0],
          ] as const);
      const k = rr * 1.25;
      for (const [dx, dz] of offs) {
        const horizontal = wallSide === "z0" || wallSide === "z1";
        const ox = horizontal ? dx * k : dz * k;
        const oz = horizontal ? dz * k : dx * k;
        sym.push(`<circle cx="${n(p.x + ox)}" cy="${n(p.z + oz)}" r="${n(rr)}" class="fp-sym"/>`);
      }
      if (m.type === "hob-oven") sym.push(letter(at(0.6), "H"));
      return { symbol: sym.join(""), cls: true };
    }
    case "dishwasher":
      return { symbol: letter(at(0.45), "LV"), cls: true };
    case "oven":
      return { symbol: letter(at(0.45), "H"), cls: true };
    case "tall-fridge":
      return { symbol: letter(at(0.5), "N"), cls: true };
    case "tall-oven": {
      const onlyMicro = app.includes("microondas") && !app.includes("horno");
      return { symbol: letter(at(0.5), onlyMicro ? "M" : "H"), cls: true };
    }
    case "corner": {
      // Diagonal: rincón ciego.
      return { symbol: line(r.x0, r.z0, r.x1, r.z1, "fp-sym fp-sym--thin"), cls: false };
    }
    default:
      return { symbol: "", cls: false };
  }
}

function moduleSvg(c: Ctx, m: BaseModule, r: Rect, wallSide: "z0" | "z1" | "x0" | "x1"): string {
  const classes = ["fp-mod"];
  if (isTall(m.type)) classes.push("fp-mod--tall");
  else if (m.type === "filler") classes.push("fp-mod--filler");
  const sym = c.compact ? { symbol: "", cls: false } : applianceSymbol(m, r, c, wallSide);
  if (sym.cls || m.type === "tall-fridge" || m.type === "tall-oven") classes.push("fp-mod--app");
  const parts: string[] = [];
  parts.push(rectEl(r, classes.join(" "), `data-module-id="${esc(m.id)}" data-module-type="${esc(m.type)}"`));
  if (isTall(m.type)) parts.push(rectEl(r, "fp-hatch", `fill="url(#${c.hatchId})"`));
  if (c.compact) return parts.join("");
  parts.push(sym.symbol);
  // Etiqueta del ancho (si cabe).
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  const size = c.fs * 0.8;
  const label = n(m.width);
  const tw = textW(label, size) + 1.5;
  if (m.type !== "filler" || m.width >= 8) {
    const pos = (() => {
      const cx = (r.x0 + r.x1) / 2;
      const cz = (r.z0 + r.z1) / 2;
            const t = 0.84;
      switch (wallSide) {
        case "z0":
          return { x: cx, z: r.z0 + d * t };
        case "z1":
          return { x: cx, z: r.z1 - d * t };
        case "x0":
          return { x: r.x0 + w * t, z: cz };
        case "x1":
          return { x: r.x1 - w * t, z: cz };
      }
    })();
    const fits = tw <= w - 1 && size * 1.25 <= d - 1;
    if (fits) parts.push(text(pos.x, pos.z + size * 0.35, label, "fp-mod-label", size));
  }
  return parts.join("");
}

/** Lado (en el rectángulo del módulo) donde está la pared o la espalda del mueble. */
function sideForWall(w: WallId): "z0" | "z1" | "x0" | "x1" {
  return w === "A" ? "z0" : w === "C" ? "z1" : w === "D" ? "x0" : "x1";
}

/* ------------------------------------------------------------------ */
/* Resumen accesible                                                  */
/* ------------------------------------------------------------------ */

function summary(d: KitchenDesign): string {
  const all = d.runs.flatMap((r) => r.modules);
  const tall = all.filter((m) => isTall(m.type)).length;
  const base = all.length - tall;
  const parts = [`Planta de cocina ${layoutPhrase(d.brief.layout)}`, `estancia de ${n(d.room.length)} × ${n(d.room.width)} cm`, `${base} módulos bajos`];
  if (tall) parts.push(`${tall} ${tall === 1 ? "columna" : "columnas"}`);
  if (d.island) {
    parts.push(`${d.island.kind === "peninsula" ? "península" : "isla"} de ${n(d.island.length)} × ${n(d.island.depth)} cm`);
  }
  return parts.join(", ");
}

/* ------------------------------------------------------------------ */
/* SVG                                                                */
/* ------------------------------------------------------------------ */

export function floorPlanSvg(design: KitchenDesign, opts: FloorPlanOptions = {}): string {
  const compact = opts.compact === true;
  const showDims = opts.showDimensions ?? !compact;
  const showUppers = opts.showUppers ?? !compact;
  const id = `fp${++instanceCounter}`;
  const { room, standards: s } = design;
  const L = room.length;
  const W = room.width;
  const span = Math.max(L, W);
  let fs = Math.max(span / 45, 7);
  let reduced = false;
  const fitW = opts.fitWidth;
  if (fitW && !compact && showDims) {
    const fullW = L + 2 * Math.max(10, fs * 1.2) + 15.3 * fs;
    if ((fitW * fs) / fullW < 8.5) {
      reduced = true;
      for (let i = 0; i < 8; i++) {
        const redW = L + 2 * Math.max(10, fs * 1.2) + 9.6 * fs;
        fs = Math.min(span / 6, Math.max(span / 45, 7, (9 * redW) / fitW));
      }
    }
  }
  const t = Math.max(10, fs * 1.2);
  const c: Ctx = { fs, wallT: t, compact, dims: showDims, out: [], hatchId: `${id}-hatch` };
  const fridge = design.brief.appliances.fridge;
  const frames = Object.fromEntries(WALLS.map((w) => [w, wallFrame(room, w)])) as Record<WallId, WallFrame>;

  // Niveles de cota fuera de las paredes (distancia desde la cara interior de la pared).
  const lvl1 = t + fs * 3.4;
  const lvl2 = reduced ? lvl1 : lvl1 + fs * 1.9;
  const lvl3 = reduced ? lvl1 : lvl2 + fs * 1.9;
  const mTL = compact ? t + fs * 0.8 : showDims ? lvl3 + fs * 1.4 : t + fs * 3;
  const mBR = compact ? t + fs * 0.8 : showDims ? lvl2 + fs * 1.4 : t + fs * 3;
  const footer = compact ? 0 : fs * 4.2;
  const vbX = -mTL;
  const vbY = -mTL;
  const vbW = L + mTL + mBR;
  const vbH = W + mTL + mBR + footer;

  const titleText = opts.title ?? `Planta acotada de la cocina: ${n(L)} × ${n(W)} cm`;
  const descText = summary(design);

  const o = c.out;
  o.push(`<defs><pattern id="${c.hatchId}" width="${n(fs * 0.9)}" height="${n(fs * 0.9)}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="${n(fs * 0.9)}" class="fp-hatch-line"/></pattern></defs>`);

  // Suelo y paredes.
  o.push(`<rect x="0" y="0" width="${n(L)}" height="${n(W)}" class="fp-floor"/>`);
  o.push(`<path d="M${n(-t)} ${n(-t)}H${n(L + t)}V${n(W + t)}H${n(-t)}ZM0 0V${n(W)}H${n(L)}V0Z" fill-rule="evenodd" class="fp-wall"/>`);

  // Huecos (ventanas y puertas): la ventana en la banda de pared; la puerta, además, con hoja y barrido.
  const swings: string[] = [];
  const openingLabels: string[] = [];
  for (const op of room.openings as Opening[]) {
    const frame = frames[op.wall];
    const len = wallLength(room, op.wall);
    const a = Math.max(0, Math.min(len, op.offset));
    const b = Math.max(0, Math.min(len, op.offset + op.width));
    if (b - a < 1) continue;
    o.push(rectEl(wallRect(frame, a, b, -t - 0.4, 0.4), "fp-gap"));
    if (op.kind === "window") {
      for (const k of [0.3, 0.7]) {
        const p = toWorld(frame, a, -t * k);
        const q = toWorld(frame, b, -t * k);
        o.push(line(p.x, p.z, q.x, q.z, "fp-window"));
      }
      // Cierres de la ventana.
      for (const off of [a, b]) {
        const p = toWorld(frame, off, -t * 0.3);
        const q = toWorld(frame, off, -t * 0.7);
        o.push(line(p.x, p.z, q.x, q.z, "fp-window"));
      }
    } else {
      const r = b - a;
      const hinge = toWorld(frame, a, 0);
      const tip = toWorld(frame, a, r);
      const end = toWorld(frame, b, 0);
      swings.push(line(hinge.x, hinge.z, tip.x, tip.z, "fp-door-leaf"));
      swings.push(`<path d="M${n(tip.x)} ${n(tip.z)}A${n(r)} ${n(r)} 0 0 0 ${n(end.x)} ${n(end.z)}" class="fp-door-swing"/>`);
    }
    if (showDims) {
      const p = toWorld(frame, (a + b) / 2, -t - fs * 0.9);
      const lab = n(op.width);
      const size = fs * 0.7;
      const horizontal = op.wall === "A" || op.wall === "C";
      if (horizontal) openingLabels.push(text(p.x, p.z + size * 0.35, lab, "fp-open-label", size));
      else openingLabels.push(text(p.x, p.z, lab, "fp-open-label", size, "middle", `transform="rotate(-90 ${n(p.x)} ${n(p.z)})"`));
    }
  }

  // Muebles bajos y encimeras por tramo.
  for (const run of design.runs) {
    const frame = frames[run.wall];
    const side = sideForWall(run.wall);
    const depth = runDepth(run, s, fridge);
    for (const pm of runModules(run)) {
      const md = moduleDepth(pm.module, s, fridge);
      o.push(`<g class="fp-run">${moduleSvg(c, pm.module, wallRect(frame, pm.start, pm.end, 0, md), side)}</g>`);
    }
    for (const sp of counterSpans(run)) {
      o.push(rectEl(wallRect(frame, sp.u0, sp.u1, 0, Math.min(depth, s.baseDepth) + 2), "fp-counter"));
    }
  }

  // Muebles altos.
  if (showUppers) {
    for (const u of design.uppers) {
      const frame = frames[u.wall];
      const len = wallLength(room, u.wall);
      const a = Math.max(0, u.offset);
      const b = Math.min(len, u.offset + u.width);
      if (b <= a) continue;
      const dep = u.type === "hood" ? Math.max(50, s.upperDepth) : s.upperDepth;
      const r = wallRect(frame, a, b, 0, dep);
      o.push(rectEl(r, `fp-upper${u.type === "hood" ? " fp-upper--hood" : ""}`, `data-upper-id="${esc(u.id)}"`));
      if (u.type === "hood") {
        o.push(line(r.x0, r.z0, r.x1, r.z1, "fp-upper-x"));
        o.push(line(r.x0, r.z1, r.x1, r.z0, "fp-upper-x"));
      }
    }
  }

  // Isla o península.
  const isl = design.island;
  let islRect: Rect | null = null;
  if (isl) {
    const full = islandRect(isl);
    const cab = islandCabinetRect(isl);
    islRect = full;
    const alongX = islandLongAxis(isl) === "x";
    const wallSide = isl.facing === "A" ? "z1" : isl.facing === "C" ? "z0" : isl.facing === "B" ? "x0" : "x1";
    // El frente mira a `facing`; la "espalda" (donde empieza el vuelo) queda en el lado contrario.
    const sideForIsland = wallSide;
    for (const pm of placeModules(isl.modules, islandModuleOrigin(isl))) {
      const r: Rect = alongX ? { x0: pm.start, x1: pm.end, z0: cab.z0, z1: cab.z1 } : { x0: cab.x0, x1: cab.x1, z0: pm.start, z1: pm.end };
      o.push(`<g class="fp-island-mod">${moduleSvg(c, pm.module, r, sideForIsland)}</g>`);
    }
    o.push(rectEl(full, "fp-island"));
    if (isl.overhang > 0) {
      // Vuelo: zona de la encimera que sobresale de los muebles.
      const ov: Rect = { ...full };
      if (isl.facing === "A") ov.z0 = cab.z1;
      else if (isl.facing === "C") ov.z1 = cab.z0;
      else if (isl.facing === "B") ov.x1 = cab.x0;
      else ov.x0 = cab.x1;
      o.push(rectEl(ov, "fp-overhang"));
    }
    if (isl.hood) {
      const cx = (full.x0 + full.x1) / 2;
      const cz = (full.z0 + full.z1) / 2;
      const hl = (alongX ? isl.length : 50) * 0.7;
      const hd = (alongX ? 50 : isl.length) * 0.7;
      const hr: Rect = alongX ? { x0: cx - hl / 2, x1: cx + hl / 2, z0: cz - 25, z1: cz + 25 } : { x0: cx - 25, x1: cx + 25, z0: cz - hd / 2, z1: cz + hd / 2 };
      if (showUppers) {
        o.push(rectEl(hr, "fp-upper fp-upper--hood"));
        o.push(line(hr.x0, hr.z0, hr.x1, hr.z1, "fp-upper-x"));
        o.push(line(hr.x0, hr.z1, hr.x1, hr.z0, "fp-upper-x"));
      }
    }
    // Taburetes en el lado del vuelo.
    if (isl.stools > 0) {
      const spacing = isl.length / isl.stools;
      const rad = Math.min(16, spacing * 0.42);
      const start = alongX ? full.x0 : full.z0;
      for (let i = 0; i < isl.stools; i++) {
        const along = start + spacing * (i + 0.5);
        const off = 8 + 0; // el asiento sobresale 8 cm del borde de la encimera, como en el 3D
        let cx: number, cz: number;
        if (isl.facing === "A") ((cx = along), (cz = full.z1 + off));
        else if (isl.facing === "C") ((cx = along), (cz = full.z0 - off));
        else if (isl.facing === "B") ((cx = full.x0 - off), (cz = along));
        else ((cx = full.x1 + off), (cz = along));
        o.push(`<circle cx="${n(cx)}" cy="${n(cz)}" r="${n(rad)}" class="fp-stool"/>`);
      }
    }
  }

  // Puertas (hoja y barrido) por encima de los muebles.
  o.push(`<g class="fp-doors">${swings.join("")}</g>`);

  // Tomas.
  const kinds: [keyof typeof room.utilities, string, number][] = [
    ["water", "fp-ut fp-ut--water", 1],
    ["drain", "fp-ut fp-ut--drain", 2.1],
    ["extraction", "fp-ut fp-ut--extraction", 1],
  ];
  const rr = Math.max(3.2, fs * 0.42);
  for (const [key, cls, k] of kinds) {
    const u = room.utilities[key];
    const frame = frames[u.wall];
    const off = Math.max(0, Math.min(wallLength(room, u.wall), u.offset));
    const p = toWorld(frame, off, fs * 0.75 * k);
    let sym: string;
    if (key === "water") sym = `<circle cx="${n(p.x)}" cy="${n(p.z)}" r="${n(rr)}" class="${cls}"/>`;
    else if (key === "drain") {
      sym =
        `<circle cx="${n(p.x)}" cy="${n(p.z)}" r="${n(rr)}" class="${cls}"/>` +
        line(p.x - rr * 0.6, p.z - rr * 0.6, p.x + rr * 0.6, p.z + rr * 0.6, "fp-ut-mark") +
        line(p.x - rr * 0.6, p.z + rr * 0.6, p.x + rr * 0.6, p.z - rr * 0.6, "fp-ut-mark");
    } else {
      sym = `<path d="M${n(p.x)} ${n(p.z - rr * 1.2)}L${n(p.x + rr * 1.2)} ${n(p.z)}L${n(p.x)} ${n(p.z + rr * 1.2)}L${n(p.x - rr * 1.2)} ${n(p.z)}Z" class="${cls}"/>`;
    }
    o.push(`<g data-utility="${key}">${sym}</g>`);
  }

  // Letras de pared.
  if (!compact) {
    const labelsOut: string[] = [];
    for (const w of WALLS) {
      const frame = frames[w];
      const p = toWorld(frame, Math.min(wallLength(room, w) / 2, fs * 2.4), -t - fs * 1.3);
      labelsOut.push(`<circle cx="${n(p.x)}" cy="${n(p.z)}" r="${n(fs * 0.85)}" class="fp-badge"/>${text(p.x, p.z + fs * 0.33, w, "fp-badge-text", fs * 1.05)}`);
    }
    o.push(`<g class="fp-walls-labels">${labelsOut.join("")}</g>`);
    o.push(...openingLabels);
  }

  // Cotas.
  if (showDims) {
    // Generales: largo arriba y ancho a la izquierda.
    if (!reduced) {
      dimChain(c, "h", [{ x: 0, z: -lvl3 }, { x: L, z: -lvl3 }], [n(L)], [{ x: 0, z: -t }, { x: L, z: -t }], "fp-dim fp-dim--room");
      dimChain(c, "v", [{ x: -lvl3, z: 0 }, { x: -lvl3, z: W }], [n(W)], [{ x: -t, z: 0 }, { x: -t, z: W }], "fp-dim fp-dim--room");
    }

    // Cadena por tramo, fuera de la pared.
    for (const run of design.runs) {
      const frame = frames[run.wall];
      const pms = runModules(run);
      if (!pms.length) continue;
      const horizontal = frame.dir.x !== 0;
      const axis = horizontal ? "h" : "v";
      const offs = [run.start, ...pms.map((p) => p.end)];
      const widths = pms.map((p) => n(p.module.width));
      dimChain(
        c,
        axis,
        offs.map((u) => toWorld(frame, u, -lvl1)),
        widths,
        offs.map((u) => toWorld(frame, u, -t)),
      );
      const total = pms.reduce((acc, p) => acc + p.module.width, 0);
      if (reduced || (Math.abs(total - wallLength(room, run.wall)) < 0.5 && run.start < 0.5)) continue; // coincide con la cota general
      dimChain(
        c,
        axis,
        [toWorld(frame, run.start, -lvl2), toWorld(frame, run.start + total, -lvl2)],
        [n(total)],
        [toWorld(frame, run.start, -lvl1), toWorld(frame, run.start + total, -lvl1)],
        "fp-dim fp-dim--run",
      );
    }

    // Pasos y distancias interiores.
    const obstacles: { rect: Rect; kind: "run" | "island" }[] = design.runs.map((run) => ({
      rect: wallRect(frames[run.wall], run.start, run.end, 0, runDepth(run, s, fridge)),
      kind: "run" as const,
    }));
    if (islRect) obstacles.push({ rect: islRect, kind: "island" });
    const blocked = (seg: Rect, skip: number[]) => obstacles.some((ob, i) => !skip.includes(i) && rectsOverlap(ob.rect, seg, 0.2));
    const drawn = new Set<string>();
    const pasoLabel = (g: number) => (g >= 70 ? `paso ${n(g)}` : n(g));
    for (let i = 0; i < obstacles.length; i++) {
      for (let j = i + 1; j < obstacles.length; j++) {
        const a = obstacles[i]!.rect;
        const b = obstacles[j]!.rect;
        if (rectsOverlap(a, b, 0.5)) continue;
        // Entre i y j en Z (superposición en X).
        const ox0 = Math.max(a.x0, b.x0);
        const ox1 = Math.min(a.x1, b.x1);
        if (ox1 - ox0 > 20) {
          const [top, bot] = a.z1 <= b.z0 + 0.01 ? [a, b] : b.z1 <= a.z0 + 0.01 ? [b, a] : [null, null];
          if (top && bot) {
            const gap = bot.z0 - top.z1;
            const x = (ox0 + ox1) / 2;
            const seg: Rect = { x0: x - 0.1, x1: x + 0.1, z0: top.z1, z1: bot.z0 };
            if (gap > 1 && !blocked(seg, [i, j])) {
              dimSingle(c, "v", { x, z: top.z1 }, { x, z: bot.z0 }, pasoLabel(gap), "fp-dim fp-dim--gap");
              drawn.add(`${i}-${j}`);
            }
          }
        }
        const oz0 = Math.max(a.z0, b.z0);
        const oz1 = Math.min(a.z1, b.z1);
        if (oz1 - oz0 > 20) {
          const [lft, rgt] = a.x1 <= b.x0 + 0.01 ? [a, b] : b.x1 <= a.x0 + 0.01 ? [b, a] : [null, null];
          if (lft && rgt) {
            const gap = rgt.x0 - lft.x1;
            const z = (oz0 + oz1) / 2;
            const seg: Rect = { x0: lft.x1, x1: rgt.x0, z0: z - 0.1, z1: z + 0.1 };
            if (gap > 1 && !blocked(seg, [i, j])) dimSingle(c, "h", { x: lft.x1, z }, { x: rgt.x0, z }, pasoLabel(gap), "fp-dim fp-dim--gap");
          }
        }
      }
    }
    // Isla: distancia a las paredes (una por eje, la más cercana sin muebles de por medio).
    if (islRect) {
      const ir = islRect;
      const idx = obstacles.length - 1;
      const cx = (ir.x0 + ir.x1) / 2;
      const cz = (ir.z0 + ir.z1) / 2;
      const cands: { axis: "h" | "v"; gap: number; a: Vec2; b: Vec2; seg: Rect }[] = [
        { axis: "v", gap: ir.z0, a: { x: cx, z: 0 }, b: { x: cx, z: ir.z0 }, seg: { x0: cx - 0.1, x1: cx + 0.1, z0: 0, z1: ir.z0 } },
        { axis: "v", gap: W - ir.z1, a: { x: cx, z: ir.z1 }, b: { x: cx, z: W }, seg: { x0: cx - 0.1, x1: cx + 0.1, z0: ir.z1, z1: W } },
        { axis: "h", gap: ir.x0, a: { x: 0, z: cz }, b: { x: ir.x0, z: cz }, seg: { x0: 0, x1: ir.x0, z0: cz - 0.1, z1: cz + 0.1 } },
        { axis: "h", gap: L - ir.x1, a: { x: ir.x1, z: cz }, b: { x: L, z: cz }, seg: { x0: ir.x1, x1: L, z0: cz - 0.1, z1: cz + 0.1 } },
      ];
      for (const axis of ["v", "h"] as const) {
        const free = cands.filter((k) => k.axis === axis && k.gap > 1 && !blocked(k.seg, [idx]));
        free.sort((p, q) => p.gap - q.gap);
        const best = free[0];
        if (best) dimSingle(c, axis, best.a, best.b, n(best.gap), "fp-dim fp-dim--gap");
      }
      // Longitud total de la isla, en el lado de los muebles.
      const alongX = islandLongAxis(isl!) === "x";
      const off = fs * 1.6;
      if (alongX) {
        const zc = isl!.facing === "A" ? ir.z0 - off : ir.z1 + off;
        dimSingle(c, "h", { x: ir.x0, z: zc }, { x: ir.x1, z: zc }, n(isl!.length), "fp-dim fp-dim--run");
      } else {
        const xc = isl!.facing === "D" ? ir.x0 - off : ir.x1 + off;
        dimSingle(c, "v", { x: xc, z: ir.z0 }, { x: xc, z: ir.z1 }, n(isl!.length), "fp-dim fp-dim--run");
      }
    }
  }

  // Pie: nota y escala gráfica.
  if (!compact) {
    const y = W + mBR + fs * 1.2;
    const bx = 0;
    o.push(
      `<g class="fp-scale"><rect x="${n(bx)}" y="${n(y)}" width="50" height="${n(fs * 0.45)}" class="fp-scale-a"/><rect x="${n(bx + 50)}" y="${n(y)}" width="50" height="${n(fs * 0.45)}" class="fp-scale-b"/>` +
        text(bx, y - fs * 0.35, "0", "fp-note", fs * 0.8, "middle") +
        text(bx + 100, y - fs * 0.35, "1 m", "fp-note", fs * 0.8, "middle") +
        `</g>`,
    );
    o.push(text(bx + 100 + fs * 2.5, y + fs * 0.4, "Vista en planta · cotas en cm", "fp-note", fs * 0.9, "start"));
  }

  const tId = `${id}-title`;
  const dId = `${id}-desc`;
  const cls = `fp${compact ? " fp--compact" : ""}`;
  return (
    `<svg xmlns="${SVG_NS}" class="${cls}"${reduced ? ' data-reduced="true"' : ""} viewBox="${n(vbX)} ${n(vbY)} ${n(vbW)} ${n(vbH)}" role="img" aria-labelledby="${tId} ${dId}" preserveAspectRatio="xMidYMid meet">` +
    `<title id="${tId}">${esc(titleText)}</title><desc id="${dId}">${esc(descText)}</desc>` +
    o.join("") +
    `</svg>`
  );
}

/** Planta como elemento SVG (requiere DOM). */
export function floorPlanElement(design: KitchenDesign, opts?: FloorPlanOptions): SVGSVGElement {
  const doc = new DOMParser().parseFromString(floorPlanSvg(design, opts), "image/svg+xml");
  return doc.documentElement as unknown as SVGSVGElement;
}

/** Leyenda HTML accesible (muestras + texto). */
export function floorPlanLegend(): HTMLElement {
  const sw = (inner: string) => svgIcon(`<svg viewBox="0 0 18 12" width="22" height="14" xmlns="${SVG_NS}">${inner}</svg>`, "fp-legend__sw");
  const items: [string, string][] = [
    ["Mueble bajo", `<rect x="1" y="1" width="16" height="10" class="fp-mod"/>`],
    [
      "Columna",
      `<rect x="1" y="1" width="16" height="10" class="fp-mod fp-mod--tall"/><path d="M1 7L7 1M1 11L11 1M7 11L17 1M13 11L17 7" class="fp-hatch-line"/>`,
    ],
    ["Relleno o remate", `<rect x="1" y="1" width="16" height="10" class="fp-mod fp-mod--filler"/>`],
    ["Electrodoméstico", `<rect x="1" y="1" width="16" height="10" class="fp-mod fp-mod--app"/><circle cx="9" cy="6" r="2.6" class="fp-sym"/>`],
    ["Encimera", `<rect x="1" y="1.5" width="16" height="9" class="fp-counter"/>`],
    ["Mueble alto", `<rect x="1" y="1.5" width="16" height="9" class="fp-upper"/>`],
    ["Campana", `<rect x="1" y="1.5" width="16" height="9" class="fp-upper fp-upper--hood"/><path d="M1 1.5L17 10.5M1 10.5L17 1.5" class="fp-upper-x"/>`],
    ["Vuelo y taburetes", `<rect x="1" y="1" width="9" height="10" class="fp-overhang"/><circle cx="14" cy="6" r="3.2" class="fp-stool"/>`],
    ["Ventana", `<rect x="1" y="3" width="16" height="6" class="fp-wall"/><path d="M3 5H15M3 7H15" class="fp-window"/>`],
    ["Puerta", `<path d="M2 11V1" class="fp-door-leaf"/><path d="M2 1A10 10 0 0 1 12 11" class="fp-door-swing"/>`],
    ["Toma de agua", `<circle cx="9" cy="6" r="4" class="fp-ut fp-ut--water"/>`],
    ["Desagüe", `<circle cx="9" cy="6" r="4" class="fp-ut fp-ut--drain"/><path d="M6.8 3.8L11.2 8.2M6.8 8.2L11.2 3.8" class="fp-ut-mark"/>`],
    ["Extracción de humos", `<path d="M9 1L15 6L9 11L3 6Z" class="fp-ut fp-ut--extraction"/>`],
    ["Cota (cm)", `<path d="M1 9H17M3 11L5 7M15 11L17 7" class="fp-dim"/>`],
  ];
  const list = h("ul", { class: "fp-legend__list" });
  for (const [label, shape] of items) {
    list.append(h("li", { class: "fp-legend__item" }, sw(shape), h("span", {}, label)));
  }
  return h("section", { class: "fp-legend", "aria-label": "Leyenda de la planta" }, h("h3", { class: "fp-legend__title" }, "Leyenda"), list);
}
