/**
 * Parte pura del renderizador: convierte el JSON del diseño en una lista de
 * piezas (cajas, encimeras, huecos…) con posiciones en cm. No depende de
 * Three.js, así que se puede testear en Node y es 100 % determinista.
 */
import type { BaseModule, Island, KitchenDesign, Materials, Run, Upper, WallId } from "../schema/design";
import { isTall } from "../schema/design";
import {
  islandCabinetRect,
  islandLongAxis,
  islandModuleOrigin,
  islandRect,
  moduleDepth,
  placeModules,
  runDepth,
  runModules,
  tallHeight,
  upperBottom,
  wallFrame,
  wallLength,
  type Rect,
} from "../validation/geometry";

export type MatSlot =
  | "front"
  | "carcass"
  | "counter"
  | "plinth"
  | "steel"
  | "chrome"
  | "blackGlass"
  | "handle"
  | "gola"
  | "frame"
  | "glass"
  | "sill"
  | "led"
  | "seat"
  | "pendant"
  | "hob"
  | "dark";

export type Vec3 = [number, number, number];

export interface Box {
  kind: "box";
  size: Vec3;
  /** Centro en coordenadas locales del marco (cm). */
  pos: Vec3;
  slot: MatSlot;
  radius?: number;
  castShadow?: boolean;
  /** Pieza estática repetida (se dibuja con instancias). */
  instanced?: boolean;
}

export interface Cylinder {
  kind: "cylinder";
  radiusTop: number;
  radiusBottom: number;
  height: number;
  pos: Vec3;
  slot: MatSlot;
  /** Eje del cilindro: "y" (vertical), "x" o "z". */
  axis?: "x" | "y" | "z";
}

export interface Slab {
  kind: "slab";
  /** Contorno rectangular en planta local: x ∈ [0, length], z ∈ [0, depth]. */
  length: number;
  depth: number;
  thickness: number;
  /** Altura de la cara inferior. */
  y: number;
  /** Posición z local del borde trasero (0 en tramos; negativa en islas con vuelo). */
  z0: number;
  /** Huecos en coordenadas locales del marco. */
  holes: { x: number; z: number; w: number; d: number }[];
  slot: MatSlot;
}

/** Fregadero: cubeta abierta por arriba. */
export interface Basin {
  kind: "basin";
  pos: Vec3;
  size: Vec3;
  slot: MatSlot;
}

export type Part = Box | Cylinder | Slab | Basin;

export type Motion =
  | { type: "hinge-left"; angle: number }
  | { type: "hinge-right"; angle: number }
  | { type: "hinge-bottom"; angle: number }
  | { type: "hinge-top"; angle: number }
  | { type: "slide"; distance: number };

export interface Openable {
  id: string;
  label: string;
  /** Punto de giro / origen del movimiento en coordenadas locales del marco. */
  pivot: Vec3;
  motion: Motion;
  /** Piezas en coordenadas relativas al pivote. */
  parts: Part[];
}

/** Marco local: origen en planta (cm) y rotación Y. Eje x local a lo largo de la pared, z hacia la cocina. */
export interface Frame {
  origin: { x: number; z: number };
  rotY: number;
}

export interface ModuleSpec {
  id: string;
  frame: Frame;
  parts: Part[];
  openables: Openable[];
}

export interface WallSpec {
  wall: WallId;
  frame: Frame;
  length: number;
  height: number;
  holes: { u0: number; u1: number; y0: number; y1: number; kind: "door" | "window"; id: string }[];
  /** Zonas de azulejo (frente de trabajo) en coordenadas de pared. */
  tiles: { u0: number; u1: number; y0: number; y1: number }[];
}

export interface LightSpec {
  kind: "led" | "pendant" | "spot";
  pos: Vec3;
  /** Ancho de la tira LED (cm). */
  length?: number;
  rotY?: number;
}

export interface SceneSpec {
  room: { length: number; width: number; height: number };
  walls: WallSpec[];
  modules: ModuleSpec[];
  /** Huellas en planta para la sombra de contacto. */
  footprints: Rect[];
  lights: LightSpec[];
  /** Puntos de interés para la cámara (centro de la zona amueblada). */
  focus: Vec3;
  stats: { modules: number; openables: number; parts: number };
}

const GAP = 0.3; // holgura entre frentes (cm)
const FRONT_T = 1.9; // grosor de frentes (cm)
const DOOR_ANGLE = (100 * Math.PI) / 180;

interface Ctx {
  d: KitchenDesign;
  m: Materials;
  carcassTop: number;
  plinth: number;
}

/* ------------------------------------------------------------------ */

export function buildSceneSpec(d: KitchenDesign, materials: Materials = d.materials): SceneSpec {
  const s = d.standards;
  const ctx: Ctx = { d, m: materials, carcassTop: s.worktopHeight - s.worktopThickness, plinth: s.plinthHeight };
  const modules: ModuleSpec[] = [];
  const footprints: Rect[] = [];
  const lights: LightSpec[] = [];
  const fridgeKind = d.brief.appliances.fridge;

  for (const run of d.runs) {
    const frame = wallFrame(d.room, run.wall);
    const depth = runDepth(run, s, fridgeKind);
    for (const pm of runModules(run)) {
      const md = moduleDepth(pm.module, s, fridgeKind);
      const origin = { x: frame.start.x + frame.dir.x * pm.start, z: frame.start.z + frame.dir.z * pm.start };
      const cornerAt = pm.start - run.start < run.end - pm.end ? "start" : "end";
      modules.push(buildBaseModule(ctx, pm.module, { origin, rotY: frame.rotY }, md, cornerAt));
    }
    modules.push(...buildRunCounter(ctx, run, depth));
    const r = footprint(frame, run.start, run.end, depth);
    footprints.push(r);
  }

  for (const u of d.uppers) {
    const frame = wallFrame(d.room, u.wall);
    const origin = { x: frame.start.x + frame.dir.x * u.offset, z: frame.start.z + frame.dir.z * u.offset };
    modules.push(buildUpper(ctx, u, { origin, rotY: frame.rotY }));
    if (u.type === "wall-doors" && d.lighting.underCabinetLed) {
      const c = (u.offset + u.width / 2);
      lights.push({
        kind: "led",
        pos: [frame.start.x + frame.dir.x * c + frame.normal.x * (s.upperDepth - 4), upperBottom(s) - 0.6, frame.start.z + frame.dir.z * c + frame.normal.z * (s.upperDepth - 4)],
        length: u.width - 4,
        rotY: frame.rotY,
      });
    }
  }

  if (d.island) {
    const isl = d.island;
    modules.push(...buildIsland(ctx, isl));
    footprints.push(islandRect(isl));
    const r = islandRect(isl);
    const cx = (r.x0 + r.x1) / 2;
    const cz = (r.z0 + r.z1) / 2;
    const n = d.lighting.pendants;
    const alongX = islandLongAxis(isl) === "x";
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n - 0.5;
      const len = isl.length * 0.8;
      lights.push({ kind: "pendant", pos: [alongX ? cx + t * len : cx, Math.min(d.room.height - 10, s.worktopHeight + 85), alongX ? cz : cz + t * len] });
    }
  }

  const walls = (["A", "B", "C", "D"] as WallId[]).map((w) => buildWall(ctx, w));

  const all = footprints.length ? footprints : [{ x0: 0, x1: d.room.length, z0: 0, z1: d.room.width }];
  const fx = (Math.min(...all.map((r) => r.x0)) + Math.max(...all.map((r) => r.x1))) / 2;
  const fz = (Math.min(...all.map((r) => r.z0)) + Math.max(...all.map((r) => r.z1))) / 2;

  const openables = modules.reduce((acc, m) => acc + m.openables.length, 0);
  const parts = modules.reduce((acc, m) => acc + m.parts.length + m.openables.reduce((a, o) => a + o.parts.length, 0), 0);
  return {
    room: { length: d.room.length, width: d.room.width, height: d.room.height },
    walls,
    modules,
    footprints,
    lights,
    focus: [fx, s.worktopHeight * 0.8, fz],
    stats: { modules: modules.length, openables, parts },
  };
}

function footprint(frame: ReturnType<typeof wallFrame>, u0: number, u1: number, depth: number): Rect {
  const a = { x: frame.start.x + frame.dir.x * u0, z: frame.start.z + frame.dir.z * u0 };
  const b = { x: frame.start.x + frame.dir.x * u1 + frame.normal.x * depth, z: frame.start.z + frame.dir.z * u1 + frame.normal.z * depth };
  return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z) };
}

/* ---------- Paredes ---------- */

function buildWall(ctx: Ctx, wall: WallId): WallSpec {
  const { d } = ctx;
  const s = d.standards;
  const frame = wallFrame(d.room, wall);
  const holes = d.room.openings
    .filter((o) => o.wall === wall)
    .map((o) => ({
      u0: o.offset,
      u1: o.offset + o.width,
      y0: o.kind === "door" ? 0 : o.sill,
      y1: (o.kind === "door" ? 0 : o.sill) + o.height,
      kind: o.kind,
      id: o.id,
    }));
  const tiles: WallSpec["tiles"] = [];
  if (ctx.m.tile !== "pintura") {
    for (const run of d.runs.filter((r) => r.wall === wall)) {
      // Frente de trabajo: tramos sin columnas, de la encimera a los altos (o hasta la campana).
      for (const span of counterSpans(run)) {
        tiles.push({ u0: span.u0, u1: span.u1, y0: s.worktopHeight, y1: upperBottom(s) });
      }
    }
  }
  return { wall, frame: { origin: frame.start, rotY: frame.rotY }, length: wallLength(d.room, wall), height: d.room.height, holes, tiles };
}

/** Tramos continuos de encimera (excluye columnas). */
export function counterSpans(run: Run): { u0: number; u1: number }[] {
  const spans: { u0: number; u1: number }[] = [];
  let cur: { u0: number; u1: number } | null = null;
  for (const pm of runModules(run)) {
    if (isTall(pm.module.type)) {
      if (cur) spans.push(cur);
      cur = null;
      continue;
    }
    if (!cur) cur = { u0: pm.start, u1: pm.end };
    else cur.u1 = pm.end;
  }
  if (cur) spans.push(cur);
  return spans;
}

/* ---------- Encimera de tramo ---------- */

function buildRunCounter(ctx: Ctx, run: Run, depth: number): ModuleSpec[] {
  const { d } = ctx;
  const s = d.standards;
  const frame = wallFrame(d.room, run.wall);
  const out: ModuleSpec[] = [];
  const pms = runModules(run);
  counterSpans(run).forEach((span, i) => {
    const holes: Slab["holes"] = [];
    const extras: Part[] = [];
    for (const pm of pms) {
      if (pm.start < span.u0 - 0.01 || pm.end > span.u1 + 0.01) continue;
      const lx = pm.start - span.u0;
      decorateCounterTop(ctx, pm.module, lx, s.baseDepth, holes, extras);
    }
    const origin = { x: frame.start.x + frame.dir.x * span.u0, z: frame.start.z + frame.dir.z * span.u0 };
    out.push({
      id: `${run.id}-encimera-${i + 1}`,
      frame: { origin, rotY: frame.rotY },
      parts: [
        { kind: "slab", length: span.u1 - span.u0, depth: Math.min(depth, s.baseDepth) + 2, thickness: s.worktopThickness, y: s.worktopHeight - s.worktopThickness, z0: 0, holes, slot: "counter" },
        ...extras,
      ],
      openables: [],
    });
  });
  return out;
}

/** Fregadero, grifo y placa sobre la encimera. `lx` = inicio del módulo en el eje local de la encimera. */
function decorateCounterTop(ctx: Ctx, m: BaseModule, lx: number, depth: number, holes: Slab["holes"], extras: Part[]) {
  const s = ctx.d.standards;
  const top = s.worktopHeight;
  const cz = depth / 2 + 2;
  if (m.type === "sink") {
    const double = m.appliance === "fregadero-2-senos" && m.width >= 80;
    const bowlD = 40;
    const inner = m.width - 16;
    const bowls = double ? [inner * 0.55, inner * 0.45 - 3] : [inner];
    let x = lx + 8;
    bowls.forEach((bw) => {
      holes.push({ x, z: cz - bowlD / 2, w: bw, d: bowlD });
      extras.push({ kind: "basin", pos: [x + bw / 2, top - 10, cz], size: [bw, 20, bowlD], slot: "steel" });
      x += bw + 3;
    });
    // Grifo.
    const fx = lx + m.width / 2;
    const fz = 7;
    extras.push({ kind: "cylinder", radiusTop: 2.4, radiusBottom: 2.8, height: 4, pos: [fx, top + 2, fz], slot: "chrome" });
    extras.push({ kind: "cylinder", radiusTop: 1.3, radiusBottom: 1.3, height: 30, pos: [fx, top + 19, fz], slot: "chrome" });
    extras.push({ kind: "cylinder", radiusTop: 1.2, radiusBottom: 1.2, height: 20, pos: [fx, top + 34, fz + 10], slot: "chrome", axis: "z" });
    extras.push({ kind: "cylinder", radiusTop: 1.2, radiusBottom: 1.4, height: 7, pos: [fx, top + 30.5, fz + 19.5], slot: "chrome" });
    extras.push({ kind: "box", size: [1.2, 1.2, 9], pos: [fx + 3.5, top + 16, fz], slot: "chrome" });
  }
  if (m.type === "hob" || m.type === "hob-oven") {
    const w = Math.min(m.width - 4, m.width >= 80 ? 76 : 58);
    const hd = 51;
    const hx = lx + m.width / 2;
    extras.push({ kind: "box", size: [w, 0.6, hd], pos: [hx, top + 0.3, cz], slot: "hob", radius: 0.3 });
    if (m.appliance?.startsWith("placa-gas")) {
      const burners: [number, number, number][] = [
        [-w / 4, -hd / 4, 4.2],
        [w / 4, -hd / 4, 3.4],
        [-w / 4, hd / 4, 3.4],
        [w / 4, hd / 4, 5],
      ];
      for (const [bx, bz, r] of burners) {
        extras.push({ kind: "cylinder", radiusTop: r, radiusBottom: r + 0.4, height: 1.6, pos: [hx + bx, top + 1.4, cz + bz], slot: "dark" });
        extras.push({ kind: "cylinder", radiusTop: r * 0.55, radiusBottom: r * 0.55, height: 0.6, pos: [hx + bx, top + 2.4, cz + bz], slot: "steel" });
      }
      // Parrillas.
      for (const gz of [-hd / 4, hd / 4]) extras.push({ kind: "box", size: [w - 4, 1, 1.2], pos: [hx, top + 3, cz + gz], slot: "dark" });
      for (const gx of [-w / 2 + 3, 0, w / 2 - 3]) extras.push({ kind: "box", size: [1.2, 1, hd - 4], pos: [hx + gx, top + 3, cz], slot: "dark" });
    }
  }
}

/* ---------- Módulos bajos y columnas ---------- */

function plinthAndCarcass(ctx: Ctx, w: number, h: number, depth: number, instanced = true): Part[] {
  const p = ctx.plinth;
  return [
    { kind: "box", size: [w, p, depth - 6], pos: [w / 2, p / 2, (depth - 6) / 2], slot: "plinth", instanced },
    { kind: "box", size: [w - 0.2, h - p, depth - FRONT_T], pos: [w / 2, p + (h - p) / 2, (depth - FRONT_T) / 2], slot: "carcass", instanced },
  ];
}

function buildBaseModule(ctx: Ctx, m: BaseModule, frame: Frame, depth: number, cornerAt: "start" | "end" = "start"): ModuleSpec {
  const s = ctx.d.standards;
  const w = m.width;
  const parts: Part[] = [];
  const openables: Openable[] = [];
  const gola = ctx.m.doorStyle === "gola";
  const top = ctx.carcassTop;
  const p = ctx.plinth;
  const frontTop = gola ? top - 4 : top;
  const z = depth - FRONT_T / 2; // centro del frente

  const push = (o: Openable) => openables.push(o);

  if (m.type === "filler") {
    const h = m.height > s.worktopHeight + 1 ? tallHeight(s) : top;
    parts.push({ kind: "box", size: [w, h - p, FRONT_T], pos: [w / 2, p + (h - p) / 2, z], slot: "front", radius: 0.2 });
    parts.push({ kind: "box", size: [w, p, depth - 6], pos: [w / 2, p / 2, (depth - 6) / 2], slot: "plinth", instanced: true });
    return { id: m.id, frame, parts, openables };
  }

  if (m.type === "tall-fridge" && m.appliance === "frigorifico-libre") {
    const h = Math.min(tallHeight(s) - 15, 203);
    const bodyD = depth - 4;
    parts.push({ kind: "box", size: [w - 1, h - 1, bodyD], pos: [w / 2, h / 2, bodyD / 2], slot: "steel", radius: 2 });
    const split = h * 0.36;
    push(door(`${m.id}-congelador`, "Congelador", w - 1.4, split - 2, [0.7, 1, bodyD], "right", "steel", ctx, { handle: "bar-v" }));
    push(door(`${m.id}-frigo`, "Frigorífico", w - 1.4, h - split - 2.5, [0.7, split, bodyD], "right", "steel", ctx, { handle: "bar-v" }));
    return { id: m.id, frame, parts, openables };
  }

  if (isTall(m.type)) {
    const H = tallHeight(s);
    parts.push(...plinthAndCarcass(ctx, w, H, depth, false));
    if (gola) parts.push({ kind: "box", size: [w, 4, 2], pos: [w / 2, top - 2, depth - 2.5], slot: "gola" });
    const hinge: "left" | "right" = "right";
    if (m.type === "tall-fridge") {
      const split = p + 75;
      push(door(`${m.id}-congelador`, "Congelador", w - GAP * 2, split - p - GAP, [GAP, p, depth], hinge, "front", ctx));
      push(door(`${m.id}-frigo`, "Frigorífico", w - GAP * 2, H - split - GAP, [GAP, split, depth], hinge, "front", ctx));
    } else if (m.type === "tall-oven") {
      const hasOven = m.appliance?.includes("horno") ?? true;
      const hasMw = m.appliance?.includes("microondas") ?? false;
      let y = p;
      const lowerH = hasOven ? 70 : 90;
      push(drawer(`${m.id}-cajon`, "Cajón", w, lowerH - GAP, y, depth, ctx));
      y += lowerH;
      if (hasOven) {
        push(applianceDoor(`${m.id}-horno`, "Horno", w, 59.5, y, depth, ctx));
        y += 60;
      }
      if (hasMw) {
        parts.push({ kind: "box", size: [w - GAP * 2, 38, FRONT_T], pos: [w / 2, y + 19, z], slot: "blackGlass", radius: 0.3 });
        parts.push({ kind: "box", size: [w - 6, 1.2, 1.2], pos: [w / 2, y + 33, depth + 1], slot: "steel" });
        y += 38.5;
      }
      push(door(`${m.id}-superior`, "Puerta superior", w - GAP * 2, H - y - GAP, [GAP, y, depth], hinge, "front", ctx));
    } else {
      const split = p + 120;
      push(door(`${m.id}-inferior`, "Puerta", w - GAP * 2, split - p - GAP, [GAP, p, depth], hinge, "front", ctx));
      push(door(`${m.id}-superior`, "Puerta superior", w - GAP * 2, H - split - GAP, [GAP, split, depth], hinge, "front", ctx));
    }
    return { id: m.id, frame, parts, openables };
  }

  // Módulos bajos.
  parts.push(...plinthAndCarcass(ctx, w, top, depth));
  if (gola) parts.push({ kind: "box", size: [w, 4, 2.5], pos: [w / 2, top - 2, depth - 3], slot: "gola" });
  const fh = frontTop - p; // altura disponible para frentes

  switch (m.type) {
    case "base-doors":
    case "sink":
    case "corner": {
      if (m.type === "corner") {
        // Solo la parte accesible lleva puerta; el resto queda oculto por el tramo perpendicular.
        const visible = Math.min(w - s.baseDepth, w);
        const hidden = w - visible;
        const hx = cornerAt === "start" ? hidden / 2 : w - hidden / 2;
        const dx = cornerAt === "start" ? hidden : 0;
        parts.push({ kind: "box", size: [hidden, fh, FRONT_T], pos: [hx, p + fh / 2, z], slot: "carcass" });
        push(door(`${m.id}-puerta`, "Puerta de esquina", visible - GAP * 2, fh - GAP, [dx + GAP, p, depth], cornerAt === "start" ? "right" : "left", "front", ctx));
        break;
      }
      const n = Math.max(1, Math.min(2, m.doors || (w >= 60 ? 2 : 1)));
      const dw = w / n;
      for (let i = 0; i < n; i++) {
        const hinge = n === 2 ? (i === 0 ? "left" : "right") : "left";
        push(door(`${m.id}-p${i + 1}`, "Puerta", dw - GAP * 2, fh - GAP, [i * dw + GAP, p, depth], hinge, "front", ctx));
      }
      break;
    }
    case "base-drawers":
    case "hob": {
      const n = Math.max(2, Math.min(4, m.drawers || 3));
      const heights = drawerHeights(fh, n);
      let y = p;
      heights.forEach((h, i) => {
        push(drawer(`${m.id}-c${i + 1}`, "Cajón", w, h - GAP, y, depth, ctx));
        y += h;
      });
      break;
    }
    case "dishwasher":
      push(applianceDoor(`${m.id}-lavavajillas`, "Lavavajillas", w, fh - GAP, p, depth, ctx, "front"));
      break;
    case "oven":
    case "hob-oven": {
      const drawerH = fh - 60;
      push(drawer(`${m.id}-cajon`, "Cajón", w, drawerH - GAP, p, depth, ctx));
      push(applianceDoor(`${m.id}-horno`, "Horno", w, 59.5, p + drawerH, depth, ctx));
      break;
    }
  }
  return { id: m.id, frame, parts, openables };
}

function drawerHeights(total: number, n: number): number[] {
  if (n === 2) return [total / 2, total / 2];
  const topH = Math.min(18, total / n);
  const rest = (total - topH) / (n - 1);
  return [...Array(n - 1).fill(rest), topH];
}

interface FrontOpts {
  handle?: "bar-v" | "bar-h" | "none" | "auto";
}

/** Puerta abatible. `at` = esquina inferior izquierda del frente (z = cara delantera del mueble). */
function door(
  id: string,
  label: string,
  w: number,
  h: number,
  at: Vec3,
  hinge: "left" | "right",
  slot: MatSlot,
  ctx: Ctx,
  opts: FrontOpts = {},
): Openable {
  const [x, y, zFront] = at;
  const pivotX = hinge === "left" ? x : x + w;
  const pivot: Vec3 = [pivotX, y, zFront - FRONT_T];
  // Piezas relativas al pivote: el frente se extiende hacia +x (bisagra izquierda) o -x (derecha).
  const sign = hinge === "left" ? 1 : -1;
  const cx = (sign * w) / 2;
  const parts: Part[] = frontPanel(ctx, w, h, cx, h / 2, FRONT_T / 2, slot);
  const handleKind = opts.handle ?? "auto";
  const hx = sign * (w - 5);
  if (handleKind === "bar-v") {
    parts.push({ kind: "box", size: [1.6, Math.min(60, h * 0.5), 1.6], pos: [hx, h * 0.5, FRONT_T + 2.6], slot: "steel", radius: 0.6 });
  } else {
    parts.push(...handleParts(ctx, "door", hx, h, w));
  }
  return { id, label, pivot, motion: hinge === "left" ? { type: "hinge-left", angle: DOOR_ANGLE } : { type: "hinge-right", angle: DOOR_ANGLE }, parts };
}

function drawer(id: string, label: string, w: number, h: number, y: number, depth: number, ctx: Ctx): Openable {
  const fw = w - GAP * 2;
  const pivot: Vec3 = [GAP, y, depth - FRONT_T];
  const boxD = Math.min(45, depth - 10);
  const parts: Part[] = [
    ...frontPanel(ctx, fw, h, fw / 2, h / 2, FRONT_T / 2, "front"),
    // Cajón interior (visible al abrir).
    { kind: "box", size: [fw - 6, Math.max(6, h - 8), boxD], pos: [fw / 2, Math.max(6, h - 8) / 2 + 2, -boxD / 2], slot: "carcass" },
    ...handleParts(ctx, "drawer", fw / 2, h, fw),
  ];
  return { id, label, pivot, motion: { type: "slide", distance: boxD * 0.85 }, parts };
}

/** Puerta de electrodoméstico con bisagra inferior (horno, lavavajillas). */
function applianceDoor(id: string, label: string, w: number, h: number, y: number, depth: number, ctx: Ctx, slot: MatSlot = "blackGlass"): Openable {
  const fw = w - GAP * 2;
  const pivot: Vec3 = [GAP, y, depth - FRONT_T];
  const parts: Part[] =
    slot === "front"
      ? [...frontPanel(ctx, fw, h, fw / 2, h / 2, FRONT_T / 2, "front"), ...handleParts(ctx, "drawer", fw / 2, h, fw)]
      : [
          { kind: "box", size: [fw, h, FRONT_T], pos: [fw / 2, h / 2, FRONT_T / 2], slot: "blackGlass", radius: 0.4 },
          { kind: "box", size: [fw, 7, FRONT_T + 0.2], pos: [fw / 2, h - 3.5, FRONT_T / 2 + 0.1], slot: "steel", radius: 0.3 },
          { kind: "box", size: [fw - 10, 1.6, 1.6], pos: [fw / 2, h - 11, FRONT_T + 2.8], slot: "steel", radius: 0.6 },
          { kind: "cylinder", radiusTop: 0.9, radiusBottom: 0.9, height: 2.6, pos: [8, h - 11, FRONT_T + 1.3], slot: "steel", axis: "z" },
          { kind: "cylinder", radiusTop: 0.9, radiusBottom: 0.9, height: 2.6, pos: [fw - 8, h - 11, FRONT_T + 1.3], slot: "steel", axis: "z" },
        ];
  return { id, label, pivot, motion: { type: "hinge-bottom", angle: (85 * Math.PI) / 180 }, parts };
}

/** Frente (liso, shaker o gola) centrado en (cx, cy, cz). */
function frontPanel(ctx: Ctx, w: number, h: number, cx: number, cy: number, cz: number, slot: MatSlot): Part[] {
  if (slot !== "front" || ctx.m.doorStyle !== "shaker" || w < 20 || h < 14) {
    return [{ kind: "box", size: [w, h, FRONT_T], pos: [cx, cy, cz], slot, radius: 0.25 }];
  }
  const rail = Math.min(7, w / 5, h / 4);
  const t = FRONT_T;
  return [
    { kind: "box", size: [w, h, t * 0.6], pos: [cx, cy, cz - t * 0.2], slot, radius: 0.2 },
    { kind: "box", size: [w, rail, t], pos: [cx, cy + h / 2 - rail / 2, cz], slot, radius: 0.25 },
    { kind: "box", size: [w, rail, t], pos: [cx, cy - h / 2 + rail / 2, cz], slot, radius: 0.25 },
    { kind: "box", size: [rail, h - rail * 2, t], pos: [cx - w / 2 + rail / 2, cy, cz], slot, radius: 0.25 },
    { kind: "box", size: [rail, h - rail * 2, t], pos: [cx + w / 2 - rail / 2, cy, cz], slot, radius: 0.25 },
  ];
}

/** Tirador según el acabado elegido. Coordenadas relativas al pivote del frente. */
function handleParts(ctx: Ctx, where: "door" | "drawer", x: number, h: number, w: number): Part[] {
  const style = ctx.m.handle;
  const zf = FRONT_T;
  if (ctx.m.doorStyle === "gola" || style === "sin-tirador") return [];
  if (style === "unero") {
    // Ranura oscura en el canto superior.
    return [{ kind: "box", size: [Math.min(w * 0.6, 40), 1.2, 0.6], pos: [where === "drawer" ? x : x - Math.sign(x) * 8, h - 1.2, zf + 0.1], slot: "dark" }];
  }
  if (style === "pomo-laton") {
    const y = where === "drawer" ? h / 2 : Math.min(h - 10, 70);
    return [
      { kind: "cylinder", radiusTop: 1.5, radiusBottom: 0.7, height: 2.6, pos: [x, y, zf + 1.3], slot: "handle", axis: "z" },
    ];
  }
  // Barra.
  if (where === "drawer") {
    const len = Math.min(w * 0.5, 32);
    return [
      { kind: "box", size: [len, 1.3, 1.3], pos: [x, h - (h > 20 ? 6 : h / 2), zf + 2.8], slot: "handle", radius: 0.5 },
      { kind: "box", size: [1, 1, 2.2], pos: [x - len / 2 + 2, h - (h > 20 ? 6 : h / 2), zf + 1.1], slot: "handle" },
      { kind: "box", size: [1, 1, 2.2], pos: [x + len / 2 - 2, h - (h > 20 ? 6 : h / 2), zf + 1.1], slot: "handle" },
    ];
  }
  const len = Math.min(h * 0.4, 30);
  const y = Math.min(h - len / 2 - 6, 60);
  return [
    { kind: "box", size: [1.3, len, 1.3], pos: [x, y, zf + 2.8], slot: "handle", radius: 0.5 },
    { kind: "box", size: [1, 1, 2.2], pos: [x, y - len / 2 + 2, zf + 1.1], slot: "handle" },
    { kind: "box", size: [1, 1, 2.2], pos: [x, y + len / 2 - 2, zf + 1.1], slot: "handle" },
  ];
}

/* ---------- Muebles altos ---------- */

function buildUpper(ctx: Ctx, u: Upper, frame: Frame): ModuleSpec {
  const s = ctx.d.standards;
  const y0 = upperBottom(s);
  const h = s.upperHeight;
  const D = s.upperDepth;
  const w = u.width;
  const parts: Part[] = [];
  const openables: Openable[] = [];

  if (u.type === "hood") {
    const hoodD = 50;
    const canopyY = y0 + 6;
    parts.push({ kind: "box", size: [w, 6, hoodD], pos: [w / 2, canopyY, hoodD / 2], slot: "steel", radius: 0.8 });
    parts.push({ kind: "box", size: [w * 0.7, 10, hoodD * 0.65], pos: [w / 2, canopyY + 8, hoodD * 0.33], slot: "steel", radius: 0.5 });
    const chimneyH = ctx.d.room.height - (canopyY + 13);
    parts.push({ kind: "box", size: [28, chimneyH, 24], pos: [w / 2, canopyY + 13 + chimneyH / 2, 12], slot: "steel", radius: 0.4 });
    parts.push({ kind: "box", size: [w - 8, 0.4, hoodD - 8], pos: [w / 2, canopyY - 3.1, hoodD / 2], slot: "dark" });
    return { id: u.id, frame, parts, openables };
  }

  parts.push({ kind: "box", size: [w - 0.2, h, D - FRONT_T], pos: [w / 2, y0 + h / 2, (D - FRONT_T) / 2], slot: u.type === "wall-open" ? "front" : "carcass" });

  if (u.type === "wall-open") {
    // Estantería abierta: hueco interior oscuro y una balda.
    parts.push({ kind: "box", size: [w - 4, h - 4, 0.5], pos: [w / 2, y0 + h / 2, 1], slot: "carcass" });
    parts.push({ kind: "box", size: [w - 4, 2, D - 4], pos: [w / 2, y0 + h / 2, D / 2], slot: "front" });
    return { id: u.id, frame, parts, openables };
  }
  if (u.type === "wall-microwave") {
    parts.push({ kind: "box", size: [w - GAP * 2, 38, FRONT_T], pos: [w / 2, y0 + 19, D - FRONT_T / 2], slot: "blackGlass", radius: 0.3 });
    parts.push({ kind: "box", size: [w - 8, 1.2, 1.2], pos: [w / 2, y0 + 33, D + 1], slot: "steel" });
    openables.push(door(`${u.id}-superior`, "Puerta", w - GAP * 2, h - 39, [GAP, y0 + 39, D], "left", "front", ctx));
    return { id: u.id, frame, parts, openables };
  }
  const n = Math.max(1, Math.min(2, u.doors || (w >= 60 ? 2 : 1)));
  const dw = w / n;
  for (let i = 0; i < n; i++) {
    const hinge = n === 2 ? (i === 0 ? "left" : "right") : "left";
    const o = door(`${u.id}-p${i + 1}`, "Puerta de mueble alto", dw - GAP * 2, h - GAP, [i * dw + GAP, y0, D], hinge, "front", ctx);
    // En los altos, el tirador va abajo.
    o.parts = o.parts.map((p) => (p.slot === "handle" && p.kind === "box" ? { ...p, pos: [p.pos[0], Math.min(p.pos[1], 18), p.pos[2]] as Vec3 } : p));
    openables.push(o);
  }
  return { id: u.id, frame, parts, openables };
}

/* ---------- Isla ---------- */

function islandFrame(isl: Island, along0: number, along1: number): Frame {
  const cab = islandCabinetRect(isl);
  switch (isl.facing) {
    case "A":
      return { origin: { x: along1, z: cab.z1 }, rotY: Math.PI };
    case "C":
      return { origin: { x: along0, z: cab.z0 }, rotY: 0 };
    case "B":
      return { origin: { x: cab.x0, z: along1 }, rotY: Math.PI / 2 };
    case "D":
      return { origin: { x: cab.x1, z: along0 }, rotY: -Math.PI / 2 };
  }
}

function buildIsland(ctx: Ctx, isl: Island): ModuleSpec[] {
  const s = ctx.d.standards;
  const out: ModuleSpec[] = [];
  const cabDepth = isl.depth - isl.overhang;
  const origin = islandModuleOrigin(isl);
  for (const pm of placeModules(isl.modules, origin)) {
    out.push(buildBaseModule(ctx, pm.module, islandFrame(isl, pm.start, pm.end), cabDepth));
  }
  // Encimera completa, panel trasero y laterales, en el marco de la isla entera.
  const r = islandRect(isl);
  const alongX = islandLongAxis(isl) === "x";
  const a0 = alongX ? r.x0 : r.z0;
  const a1 = alongX ? r.x1 : r.z1;
  const frame = islandFrame(isl, a0, a1);
  const holes: Slab["holes"] = [];
  const extras: Part[] = [];
  // Posiciones de los módulos en el marco de la isla (el eje local puede ir invertido).
  const flipped = frame.rotY === Math.PI || frame.rotY === Math.PI / 2;
  for (const pm of placeModules(isl.modules, origin)) {
    const lx = flipped ? a1 - pm.end : pm.start - a0;
    decorateCounterTop(ctx, pm.module, lx, cabDepth, holes, extras);
  }
  const top = s.worktopHeight - s.worktopThickness;
  out.push({
    id: "isla-encimera",
    frame,
    parts: [
      // La encimera cubre los muebles (z de 0 a cabDepth) y el vuelo (z negativa, lado de los taburetes).
      { kind: "slab", length: isl.length, depth: isl.depth + 2, thickness: s.worktopThickness, y: top, z0: -isl.overhang, holes, slot: "counter" },
      { kind: "box", size: [isl.length, top - 2, 1.8], pos: [isl.length / 2, top / 2 + 1, 0.9], slot: "front", radius: 0.3 },
      { kind: "box", size: [1.8, top, cabDepth], pos: [0.9, top / 2, cabDepth / 2], slot: "front" },
      { kind: "box", size: [1.8, top, cabDepth], pos: [isl.length - 0.9, top / 2, cabDepth / 2], slot: "front" },
      ...extras,
    ],
    openables: [],
  });

  // Taburetes en el lado del vuelo.
  if (isl.stools > 0) {
    const stoolParts: Part[] = [];
    const spacing = isl.length / isl.stools;
    const seatY = s.worktopHeight - 27;
    for (let i = 0; i < isl.stools; i++) {
      const x = spacing * (i + 0.5);
      const zc = -isl.overhang - 8;
      stoolParts.push({ kind: "cylinder", radiusTop: 18, radiusBottom: 17, height: 4, pos: [x, seatY, zc], slot: "seat" });
      for (const [dx, dz] of [
        [-12, -12],
        [12, -12],
        [-12, 12],
        [12, 12],
      ] as const) {
        stoolParts.push({ kind: "cylinder", radiusTop: 1, radiusBottom: 1.1, height: seatY - 2, pos: [x + dx * 0.9, (seatY - 2) / 2, zc + dz * 0.9], slot: "dark" });
      }
      stoolParts.push({ kind: "cylinder", radiusTop: 13, radiusBottom: 13, height: 1.2, pos: [x, 30, zc], slot: "dark" });
    }
    out.push({ id: "isla-taburetes", frame, parts: stoolParts, openables: [] });
  }
  if (isl.hood) {
    const hx = isl.length / 2;
    const ceiling = ctx.d.room.height;
    out.push({
      id: "isla-campana",
      frame,
      parts: [
        { kind: "box", size: [90, 30, 50], pos: [hx, s.worktopHeight + 75 + 15, cabDepth / 2], slot: "steel", radius: 1 },
        { kind: "box", size: [26, ceiling - (s.worktopHeight + 105), 22], pos: [hx, (ceiling + s.worktopHeight + 105) / 2, cabDepth / 2], slot: "steel" },
      ],
      openables: [],
    });
  }
  return out;
}

/** Profundidad de los frentes, útil para pruebas. */
export const FRONT_THICKNESS = FRONT_T;
