import { APPLIANCE_WIDTHS, ERGONOMICS } from "../../config/standards";
import {
  BASE_MODULE_TYPES,
  KitchenDesignSchema,
  isTall,
  type BaseModule,
  type BaseModuleType,
  type KitchenDesign,
  type Opening,
  type Upper,
  type UpperType,
  type WallId,
} from "../../schema/design";
import {
  cornerEdge,
  detailModule,
  fitModules,
  normalizeDesign,
  overlap,
  roundCm,
  runModules,
  sumWidths,
  upperBottom,
  validateDesign,
  wallLength,
  type PlacedModule,
} from "../../validation";
import { MODULE_NAMES, UPPER_NAMES } from "./names";

/**
 * Operaciones puras del editor manual. Cada una recibe un diseño y devuelve un
 * diseño nuevo (sin mutar el original) o un mensaje de error en español.
 * Todo se calcula en el navegador con el motor de reglas compartido.
 */
export type EditResult = { design: KitchenDesign; notice?: string; select?: string | null } | { error: string };

const TOL = ERGONOMICS.tolerance;
const UPPER_MIN = 20;
const UPPER_MAX = 150;

export const isError = (r: EditResult): r is { error: string } => "error" in r;

/* ------------------------------------------------------------------ */
/* Localización de elementos                                          */
/* ------------------------------------------------------------------ */

export type Located =
  | { kind: "module"; container: "run"; runIndex: number; index: number; module: BaseModule }
  | { kind: "module"; container: "island"; runIndex: -1; index: number; module: BaseModule }
  | { kind: "upper"; index: number; upper: Upper };

export function locate(d: KitchenDesign, id: string): Located | null {
  for (let runIndex = 0; runIndex < d.runs.length; runIndex++) {
    const index = d.runs[runIndex]!.modules.findIndex((m) => m.id === id);
    if (index >= 0) return { kind: "module", container: "run", runIndex, index, module: d.runs[runIndex]!.modules[index]! };
  }
  const idx = d.island?.modules.findIndex((m) => m.id === id) ?? -1;
  if (d.island && idx >= 0) return { kind: "module", container: "island", runIndex: -1, index: idx, module: d.island.modules[idx]! };
  const ui = d.uppers.findIndex((u) => u.id === id);
  if (ui >= 0) return { kind: "upper", index: ui, upper: d.uppers[ui]! };
  return null;
}

/** Anchos admitidos para un tipo (los de fabricación del cliente o los propios del electrodoméstico). */
export function allowedWidths(d: KitchenDesign, type: BaseModuleType): number[] {
  if (type === "filler") return [];
  return [...(APPLIANCE_WIDTHS[type] ?? d.standards.moduleWidths)];
}

/** Tipos que se pueden elegir para un módulo (los rellenos son automáticos; la isla no admite columnas). */
export function allowedTypes(d: KitchenDesign, id: string): BaseModuleType[] {
  const loc = locate(d, id);
  const inIsland = loc?.kind === "module" && loc.container === "island";
  return BASE_MODULE_TYPES.filter((t) => t !== "filler" && !(inIsland && isTall(t)));
}

/** Módulos en orden, sin rellenos (los rellenos los calcula el editor). */
export const coreOf = (modules: BaseModule[]) => modules.filter((m) => m.type !== "filler");

/** Altos que quedan sobre el tramo de pared de un módulo de un tramo. */
export function uppersOver(d: KitchenDesign, id: string): Upper[] {
  const loc = locate(d, id);
  if (!loc || loc.kind !== "module" || loc.container !== "run") return [];
  const run = d.runs[loc.runIndex]!;
  const pm = runModules(run)[loc.index]!;
  return d.uppers
    .filter((u) => u.wall === run.wall && overlap(u.offset, u.offset + u.width, pm.start, pm.end) > TOL)
    .sort((a, b) => overlap(b.offset, b.offset + b.width, pm.start, pm.end) - overlap(a.offset, a.offset + a.width, pm.start, pm.end));
}

/* ------------------------------------------------------------------ */
/* Contenedor (tramo o isla)                                          */
/* ------------------------------------------------------------------ */

interface Box {
  get(): BaseModule[];
  set(m: BaseModule[]): void;
  length: number;
  walls: { start: boolean; end: boolean };
  prefix: string;
}

function boxOf(d: KitchenDesign, loc: Located & { kind: "module" }): Box {
  if (loc.container === "island" && d.island) {
    const isl = d.island;
    return { get: () => isl.modules, set: (m) => (isl.modules = m), length: isl.length, walls: { start: true, end: true }, prefix: "I" };
  }
  const run = d.runs[loc.runIndex]!;
  const L = wallLength(d.room, run.wall);
  return {
    get: () => run.modules,
    set: (m) => (run.modules = m),
    length: run.end - run.start,
    walls: { start: run.start <= cornerEdge(d, run, "start") + TOL, end: run.end >= L - cornerEdge(d, run, "end") - TOL },
    prefix: run.wall,
  };
}

function usedIds(d: KitchenDesign): Set<string> {
  return new Set([
    ...d.runs.flatMap((r) => [r.id, ...r.modules.map((m) => m.id)]),
    ...(d.island?.modules.map((m) => m.id) ?? []),
    ...d.uppers.map((u) => u.id),
  ]);
}

function newId(d: KitchenDesign, prefix: string, reserved: Set<string> = new Set()): string {
  const used = usedIds(d);
  let n = 1;
  while (used.has(`${prefix}${n}`) || reserved.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

const rawModule = (id: string, type: BaseModuleType, width: number): BaseModule => ({ id, type, width, height: 0, doors: 0, drawers: 0, appliance: null });

/* ------------------------------------------------------------------ */
/* Cuadre del tramo                                                   */
/* ------------------------------------------------------------------ */

const fmt = (n: number) => String(roundCm(n)).replace(".", ",");

function okDiff(d: KitchenDesign, diff: number): boolean {
  const s = d.standards;
  return (
    Math.abs(diff) <= TOL ||
    (diff >= s.fillerMin - TOL && diff <= s.fillerMax + TOL) ||
    (diff >= 2 * s.fillerMin - TOL && diff <= 2 * s.fillerMax + TOL)
  );
}

/** Módulos de relleno «de verdad» (puertas) que cubren un hueco grande con anchos estándar. */
function gapPieces(d: KitchenDesign, gap: number, reserved: Set<string>, prefix: string): BaseModule[] {
  const widths = [...d.standards.moduleWidths].sort((a, b) => b - a);
  const out: BaseModule[] = [];
  let rest = gap;
  let guard = 0;
  while (!okDiff(d, rest) && guard++ < 12) {
    const w = widths.find((x) => x <= rest + TOL && !(rest - x > TOL && rest - x < d.standards.fillerMin - TOL));
    if (!w) break;
    const id = newId(d, prefix, reserved);
    reserved.add(id);
    out.push(detailModule(rawModule(id, "base-doors", w), d.standards, d.brief));
    rest = roundCm(rest - w);
  }
  return out;
}

/**
 * Recalcula los rellenos para que la suma de anchos coincida con la longitud.
 * La longitud del tramo no cambia. `gapAt` (posición en la lista original) indica
 * dónde colocar módulos de puertas si queda un hueco demasiado grande para un relleno.
 */
function refit(d: KitchenDesign, box: Box, modules: BaseModule[], gapAt?: number): { modules: BaseModule[] } | { error: string } {
  const s = d.standards;
  let core = coreOf(modules);
  if (!core.length) return { error: "Un tramo necesita al menos un módulo." };
  let diff = roundCm(box.length - sumWidths(core));
  if (diff > 2 * s.fillerMax + TOL && gapAt !== undefined) {
    const before = coreOf(modules.slice(0, gapAt)).length;
    const pieces = gapPieces(d, diff, new Set(), box.prefix);
    core = [...core.slice(0, before), ...pieces, ...core.slice(before)];
    diff = roundCm(box.length - sumWidths(core));
  }
  if (diff < -TOL) return { error: `No cabe: faltan ${fmt(-diff)} cm en este tramo. Reduce otro módulo.` };
  if (diff > 2 * s.fillerMax + TOL) return { error: `Sobran ${fmt(diff)} cm en este tramo. Usa un módulo más ancho o añade otro.` };
  if (!okDiff(d, diff)) return { error: `Quedarían ${fmt(diff)} cm sin cubrir en este tramo. Ajusta otro módulo para que cuadre.` };
  const fitted = fitModules(core, box.length, s, box.walls);
  const fittedCore = coreOf(fitted);
  const same = fittedCore.length === core.length && fittedCore.every((m, i) => m.id === core[i]!.id && Math.abs(m.width - core[i]!.width) <= TOL);
  if (!same || Math.abs(sumWidths(fitted) - box.length) > TOL) {
    return { error: `No cabe: el tramo no cuadra con ${fmt(box.length)} cm. Reduce otro módulo.` };
  }
  return { modules: fitted };
}

/* ------------------------------------------------------------------ */
/* Altos: seguimiento, conflictos y campana                           */
/* ------------------------------------------------------------------ */

interface UpperLink {
  id: string;
  kind: "aligned" | "hood";
  moduleId: string;
}

function linkUppers(d: KitchenDesign): UpperLink[] {
  const links: UpperLink[] = [];
  for (const u of d.uppers) {
    const c = u.offset + u.width / 2;
    for (const run of d.runs.filter((r) => r.wall === u.wall)) {
      const pm = runModules(run).find((p) => p.module.type !== "filler" && c >= p.start - TOL && c < p.end + TOL);
      if (!pm) continue;
      if (u.type === "hood") {
        if (Math.abs(c - (pm.start + pm.end) / 2) <= 5) links.push({ id: u.id, kind: "hood", moduleId: pm.module.id });
      } else if (Math.abs(u.offset - pm.start) <= 1 && Math.abs(u.width - pm.module.width) <= 1) {
        links.push({ id: u.id, kind: "aligned", moduleId: pm.module.id });
      }
      break;
    }
  }
  return links;
}

function placementOf(d: KitchenDesign, moduleId: string): (PlacedModule & { wall: WallId }) | null {
  for (const run of d.runs) {
    const pm = runModules(run).find((p) => p.module.id === moduleId);
    if (pm) return { ...pm, wall: run.wall };
  }
  return null;
}

function blockingOpening(d: KitchenDesign, wall: WallId, offset: number, width: number, hood = false): Opening | null {
  const s = d.standards;
  const u0 = upperBottom(s);
  const u1 = hood ? d.room.height : u0 + s.upperHeight;
  for (const o of d.room.openings) {
    if (o.wall !== wall || overlap(offset, offset + width, o.offset, o.offset + o.width) <= TOL) continue;
    const v0 = o.kind === "door" ? 0 : o.sill;
    if (overlap(u0, u1, v0, v0 + o.height) > TOL) return o;
  }
  return null;
}

/** Los altos alineados con un módulo lo siguen cuando cambia de sitio o de ancho. */
function followUppers(d: KitchenDesign, links: UpperLink[], notes: string[]) {
  const touched = new Set<string>();
  const drop = new Set<string>();
  for (const link of links) {
    const u = d.uppers.find((x) => x.id === link.id);
    const pm = placementOf(d, link.moduleId);
    if (!u || !pm) continue;
    const L = wallLength(d.room, pm.wall);
    if (link.kind === "aligned") {
      if (pm.module.width < UPPER_MIN) {
        drop.add(u.id);
        continue;
      }
      u.wall = pm.wall;
      u.offset = roundCm(pm.start);
      u.width = Math.min(UPPER_MAX, pm.module.width);
    } else {
      u.wall = pm.wall;
      u.width = Math.min(UPPER_MAX, Math.max(u.width, pm.module.width));
      u.offset = roundCm(Math.min(Math.max(0, (pm.start + pm.end) / 2 - u.width / 2), L - u.width));
    }
    touched.add(u.id);
  }
  resolveUppers(d, touched, drop, notes);
}

/** Quita los altos que quedan sobre una columna, sobre otro alto o tapando una ventana o puerta. */
function resolveUppers(d: KitchenDesign, touched: Set<string>, drop: Set<string>, notes: string[]) {
  const kept: Upper[] = [];
  const order = [...d.uppers].sort((a, b) => (a.type === "hood" ? 0 : 1) - (b.type === "hood" ? 0 : 1));
  for (const u of order) {
    let why = drop.has(u.id) ? "no cabe" : "";
    if (!why && u.type !== "hood") {
      const talls = d.runs.filter((r) => r.wall === u.wall).flatMap((r) => runModules(r)).filter((p) => isTall(p.module.type));
      if (talls.some((p) => overlap(p.start, p.end, u.offset, u.offset + u.width) > TOL)) why = "queda sobre una columna";
    }
    if (!why && touched.has(u.id)) {
      if (kept.some((k) => k.wall === u.wall && overlap(k.offset, k.offset + k.width, u.offset, u.offset + u.width) > TOL)) why = "se solapa con otro alto";
      else if (blockingOpening(d, u.wall, u.offset, u.width, u.type === "hood")) why = "taparía una ventana o puerta";
    }
    if (why) notes.push(`Se ha quitado ${u.type === "hood" ? "la campana" : "un alto"} porque ${why}.`);
    else kept.push(u);
  }
  d.uppers = d.uppers.filter((u) => kept.includes(u));
}

/** La campana sigue a la placa: se recentra, se crea si falta o se retira si ya no hay placa. */
function syncHood(d: KitchenDesign, before: KitchenDesign, notes: string[]) {
  const hobPos = (() => {
    for (const run of d.runs) {
      const pm = runModules(run).find((p) => p.module.type === "hob" || p.module.type === "hob-oven");
      if (pm) return { run, pm };
    }
    return null;
  })();
  const hoodsBefore = before.uppers.filter((u) => u.type === "hood").length;
  const hoods = d.uppers.filter((u) => u.type === "hood");
  if (!hobPos) {
    if (hoods.length && !d.island?.modules.some((m) => m.type === "hob" || m.type === "hob-oven")) {
      d.uppers = d.uppers.filter((u) => u.type !== "hood");
      notes.push("Se ha quitado la campana porque ya no hay placa en la pared.");
    }
    return;
  }
  const { run, pm } = hobPos;
  const L = wallLength(d.room, run.wall);
  const hood = hoods.find((h) => h.wall === run.wall);
  d.uppers = d.uppers.filter((u) => u.type !== "hood" || u === hood);
  const center = (pm.start + pm.end) / 2;
  if (hood) {
    const width = Math.min(UPPER_MAX, Math.max(hood.width, pm.module.width));
    hood.width = width;
    hood.offset = roundCm(Math.min(Math.max(0, center - width / 2), L - width));
  } else if (d.brief.appliances.hood && hoodsBefore > 0) {
    const width = Math.min(UPPER_MAX, Math.max(60, pm.module.width));
    d.uppers.push({ id: newId(d, `${run.wall}-campana-`), wall: run.wall, offset: roundCm(Math.min(Math.max(0, center - width / 2), L - width)), width, type: "hood", doors: 0 });
    notes.push("La campana se ha colocado sobre la placa.");
  }
}

/* ------------------------------------------------------------------ */
/* Sincronía con el formulario (brief)                                */
/* ------------------------------------------------------------------ */

function presence(d: KitchenDesign) {
  const all = [...d.runs.flatMap((r) => r.modules), ...(d.island?.modules ?? [])];
  const has = (...t: BaseModuleType[]) => all.some((m) => t.includes(m.type));
  return {
    dishwasher: has("dishwasher"),
    underOven: has("oven", "hob-oven"),
    columnOven: has("tall-oven"),
    microUpper: d.uppers.some((u) => u.type === "wall-microwave"),
    hood: d.uppers.some((u) => u.type === "hood") || Boolean(d.island?.hood),
  };
}

/** Refleja en `brief.appliances` solo lo que el cambio ha modificado y su correspondencia es clara. */
function syncBrief(before: KitchenDesign, d: KitchenDesign) {
  const a = presence(before);
  const b = presence(d);
  const ap = d.brief.appliances;
  if (a.dishwasher !== b.dishwasher) ap.dishwasher = b.dishwasher;
  if (a.underOven !== b.underOven || a.columnOven !== b.columnOven) {
    if (b.columnOven && !b.underOven) ap.oven = "column";
    else if (b.underOven && !b.columnOven) ap.oven = "under-counter";
  }
  if (a.microUpper !== b.microUpper) {
    if (b.microUpper) ap.microwave = "upper";
    else if (ap.microwave === "upper") ap.microwave = "none";
  }
  if (a.columnOven !== b.columnOven && !b.columnOven && ap.microwave === "column") ap.microwave = "none";
  if (a.hood !== b.hood) ap.hood = b.hood;
}

/* ------------------------------------------------------------------ */
/* Cierre común de cada edición                                       */
/* ------------------------------------------------------------------ */

function finish(before: KitchenDesign, d: KitchenDesign, notes: string[], extra: { select?: string | null } = {}): EditResult {
  syncBrief(before, d);
  const next = normalizeDesign(d);
  next.issues = validateDesign(next).issues.slice(0, 60);
  const parsed = KitchenDesignSchema.safeParse(next);
  if (!parsed.success) return { error: "No se ha podido aplicar el cambio. Prueba con otra medida." };
  return { design: parsed.data, ...(notes.length ? { notice: [...new Set(notes)].join(" ") } : {}), ...extra };
}

/** Re-evalúa un diseño ya modificado a mano (útil para tests y para el visor de estado). */
export const checkDesign = (d: KitchenDesign) => validateDesign(d);

/**
 * Aplica una edición sobre los módulos de un contenedor: sigue a los altos
 * alineados, recoloca la campana y cuadra el tramo con rellenos.
 */
function applyToBox(
  input: KitchenDesign,
  id: string,
  build: (modules: BaseModule[], loc: Located & { kind: "module" }, d: KitchenDesign) => { modules: BaseModule[]; gapAt?: number } | { error: string },
  extra: { select?: string | null } = {},
): EditResult {
  const d = structuredClone(input);
  const loc = locate(d, id);
  if (!loc || loc.kind !== "module") return { error: "Ese módulo ya no existe." };
  const box = boxOf(d, loc);
  const links = loc.container === "run" ? linkUppers(d) : [];
  const built = build(box.get(), loc, d);
  if ("error" in built) return built;
  const fitted = refit(d, box, built.modules, built.gapAt);
  if ("error" in fitted) return fitted;
  box.set(fitted.modules);
  const notes: string[] = [];
  followUppers(d, links, notes);
  resolveUppers(d, new Set(), new Set(), notes);
  syncHood(d, input, notes);
  return finish(input, d, notes, extra);
}

/* ------------------------------------------------------------------ */
/* Operaciones sobre módulos                                          */
/* ------------------------------------------------------------------ */

/** Mueve un módulo a la posición `toIndex` (0 = primero) de su tramo, contando sin rellenos. */
export function moveModule(input: KitchenDesign, id: string, toIndex: number): EditResult {
  return applyToBox(input, id, (modules) => {
    const core = coreOf(modules);
    const from = core.findIndex((m) => m.id === id);
    if (from < 0) return { error: "Los rellenos se ajustan solos y no se pueden mover." };
    const to = Math.max(0, Math.min(core.length - 1, Math.round(toIndex)));
    if (to === from) return { error: "El módulo ya está en esa posición." };
    const [m] = core.splice(from, 1);
    core.splice(to, 0, m!);
    return { modules: core };
  });
}

/** Mueve un módulo una posición a la izquierda (-1) o a la derecha (+1) en el orden del tramo. */
export function moveModuleBy(input: KitchenDesign, id: string, delta: -1 | 1): EditResult {
  const loc = locate(input, id);
  if (!loc || loc.kind !== "module") return { error: "Ese módulo ya no existe." };
  const modules = loc.container === "island" ? input.island!.modules : input.runs[loc.runIndex]!.modules;
  const core = coreOf(modules);
  const from = core.findIndex((m) => m.id === id);
  if (from + delta < 0 || from + delta >= core.length) return { error: delta < 0 ? "Ya es el primero del tramo." : "Ya es el último del tramo." };
  return moveModule(input, id, from + delta);
}

export function setModuleWidth(input: KitchenDesign, id: string, width: number): EditResult {
  return applyToBox(input, id, (modules, loc, d) => {
    if (!allowedWidths(d, loc.module.type).some((w) => Math.abs(w - width) <= TOL)) {
      return { error: `Un ${MODULE_NAMES[loc.module.type].toLowerCase()} no se fabrica de ${fmt(width)} cm.` };
    }
    if (Math.abs(loc.module.width - width) <= TOL) return { error: "Ya tiene ese ancho." };
    const idx = modules.findIndex((m) => m.id === id);
    const next = modules.map((m, i) => (i === idx ? detailModule({ ...m, width }, d.standards, d.brief) : m));
    return { modules: next, gapAt: idx + 1 };
  });
}

export function setModuleType(input: KitchenDesign, id: string, type: BaseModuleType): EditResult {
  const probe = locate(input, id);
  if (!probe || probe.kind !== "module") return { error: "Ese módulo ya no existe." };
  if (type === "filler") return { error: "Los rellenos se ajustan solos para que el tramo cuadre." };
  if (probe.container === "island" && isTall(type)) return { error: "La isla no admite columnas." };
  if (probe.module.type === type) return { error: "Ya es de ese tipo." };
  let lastError = "";
  const widths = allowedWidths(input, type).sort((a, b) => Math.abs(a - probe.module.width) - Math.abs(b - probe.module.width) || b - a);
  for (const width of widths) {
    const r = applyToBox(input, id, (modules, _loc, d) => {
      const idx = modules.findIndex((m) => m.id === id);
      const next = modules.map((m, i) => (i === idx ? detailModule({ ...m, type, width, doors: 0, drawers: 0 }, d.standards, d.brief) : m));
      return { modules: next, gapAt: idx + 1 };
    });
    if (!isError(r)) return r;
    lastError ||= r.error;
  }
  return { error: lastError || "No se puede cambiar el tipo de este módulo." };
}

/**
 * Añade un módulo de puertas a la izquierda o a la derecha del seleccionado.
 * Usa el ancho que quepa; si el tramo está lleno, parte en dos un mueble de
 * puertas o cajones cercano (el tramo no cambia de longitud).
 */
export function addModule(input: KitchenDesign, id: string, side: "left" | "right"): EditResult {
  const probe = locate(input, id);
  if (!probe || probe.kind !== "module") return { error: "Ese módulo ya no existe." };
  const widths = [...input.standards.moduleWidths].sort((a, b) => Math.abs(a - 60) - Math.abs(b - 60) || b - a);
  const siblings = () => (probe.container === "island" ? input.island!.modules : input.runs[probe.runIndex]!.modules);
  const known = new Set(coreOf(siblings()).map((m) => m.id));

  const attempt = (width: number, donor?: { id: string; width: number }) =>
    applyToBox(input, id, (modules, loc, d) => {
      const core = coreOf(modules);
      const at = core.findIndex((m) => m.id === id) + (side === "right" ? 1 : 0);
      const prefix = loc.container === "island" ? "I" : d.runs[loc.runIndex]!.wall;
      const made = detailModule(rawModule(newId(d, prefix), "base-doors", width), d.standards, d.brief);
      const list = donor ? core.map((m) => (m.id === donor.id ? detailModule({ ...m, width: donor.width }, d.standards, d.brief) : m)) : core;
      list.splice(at, 0, made);
      return { modules: list };
    });
  const done = (r: EditResult): EditResult => {
    if (isError(r)) return r;
    const after = probe.container === "island" ? r.design.island!.modules : r.design.runs[probe.runIndex]!.modules;
    return { ...r, select: coreOf(after).find((m) => !known.has(m.id))?.id ?? null };
  };

  for (const width of widths) {
    const r = attempt(width);
    if (!isError(r)) return done(r);
  }
  // Tramo lleno: se reparte el ancho de un mueble flexible vecino.
  const core = coreOf(siblings());
  const pos = core.findIndex((m) => m.id === id) + (side === "right" ? 0.5 : -0.5);
  const donors = core
    .map((m, i) => ({ m, dist: Math.abs(i - pos) }))
    .filter(({ m }) => m.type === "base-doors" || m.type === "base-drawers")
    .sort((a, b) => a.dist - b.dist);
  for (const { m: donor } of donors) {
    for (const dw of [...input.standards.moduleWidths].filter((w) => w < donor.width).sort((a, b) => b - a)) {
      for (const width of widths) {
        const r = attempt(width, { id: donor.id, width: dw });
        if (!isError(r)) return done(r);
      }
    }
  }
  const length = probe.container === "island" ? input.island!.length : input.runs[probe.runIndex]!.end - input.runs[probe.runIndex]!.start;
  const free = roundCm(length - sumWidths(coreOf(siblings())));
  const narrowest = Math.min(...widths);
  return { error: `No cabe: faltan ${fmt(Math.max(0, narrowest - free))} cm en este tramo. Reduce otro módulo.` };
}

/** Elimina un módulo; el hueco se cubre con puertas de ancho estándar (y un relleno si hace falta). */
export function removeModule(input: KitchenDesign, id: string): EditResult {
  const probe = locate(input, id);
  if (!probe || probe.kind !== "module") return { error: "Ese módulo ya no existe." };
  return applyToBox(
    input,
    id,
    (modules) => {
      const idx = modules.findIndex((m) => m.id === id);
      return { modules: modules.filter((m) => m.id !== id), gapAt: idx };
    },
    { select: null },
  );
}

/* ------------------------------------------------------------------ */
/* Altos                                                              */
/* ------------------------------------------------------------------ */

function upperTypeDoors(type: UpperType, width: number) {
  return type === "wall-doors" ? (width >= 60 ? 2 : 1) : 0;
}

function upperProblem(d: KitchenDesign, wall: WallId, offset: number, width: number, ignoreId: string | null, hood = false): string | null {
  if (width < UPPER_MIN - TOL || width > UPPER_MAX + TOL) return `Un alto no puede medir ${fmt(width)} cm (entre ${UPPER_MIN} y ${UPPER_MAX} cm).`;
  if (offset < -TOL || offset + width > wallLength(d.room, wall) + TOL) return "El alto se saldría de la pared.";
  if (d.uppers.some((u) => u.id !== ignoreId && u.wall === wall && overlap(u.offset, u.offset + u.width, offset, offset + width) > TOL)) {
    return "Hay otro alto en ese hueco. Quítalo o elige un ancho menor.";
  }
  const talls = d.runs.filter((r) => r.wall === wall).flatMap((r) => runModules(r)).filter((p) => isTall(p.module.type));
  if (talls.some((p) => overlap(p.start, p.end, offset, offset + width) > TOL)) return "Las columnas llegan hasta arriba: ahí no cabe un alto.";
  const o = blockingOpening(d, wall, offset, width, hood);
  if (o) return `No se puede poner un alto aquí: hay ${o.kind === "door" ? "una puerta" : "una ventana"} (${o.id}) en esa pared.`;
  return null;
}

/** Añade un alto sobre el módulo (misma anchura). Sobre la placa solo cabe la campana. */
export function addUpper(input: KitchenDesign, moduleId: string, type: UpperType): EditResult {
  const d = structuredClone(input);
  const loc = locate(d, moduleId);
  if (!loc || loc.kind !== "module") return { error: "Ese módulo ya no existe." };
  if (loc.container !== "run") return { error: "La isla no lleva muebles altos." };
  if (isTall(loc.module.type)) return { error: "Las columnas llegan hasta arriba: ahí no cabe un alto." };
  if (loc.module.type === "filler") return { error: "Elige un módulo, no un relleno." };
  const run = d.runs[loc.runIndex]!;
  const pm = runModules(run)[loc.index]!;
  if (uppersOver(d, moduleId).length) return { error: "Este módulo ya tiene un alto encima." };
  const isHob = loc.module.type === "hob" || loc.module.type === "hob-oven";
  if (isHob && type !== "hood") return { error: "Sobre la placa va la campana." };
  if (!isHob && type === "hood") return { error: "La campana solo va sobre la placa." };
  const width = Math.min(UPPER_MAX, Math.max(UPPER_MIN, pm.module.width));
  const offset = roundCm(pm.start);
  const problem = upperProblem(d, run.wall, offset, width, null, type === "hood");
  if (problem) return { error: problem };
  const id = newId(d, type === "hood" ? `${run.wall}-campana-` : `${run.wall}-alto-`);
  d.uppers.push({ id, wall: run.wall, offset, width, type, doors: upperTypeDoors(type, width) });
  return finish(input, d, []);
}

/** Quita el alto indicado por su identificador. */
export function removeUpper(input: KitchenDesign, upperId: string): EditResult {
  const d = structuredClone(input);
  if (!d.uppers.some((u) => u.id === upperId)) return { error: "Ese alto ya no existe." };
  d.uppers = d.uppers.filter((u) => u.id !== upperId);
  return finish(input, d, [], { select: null });
}

export function setUpperType(input: KitchenDesign, upperId: string, type: UpperType): EditResult {
  const d = structuredClone(input);
  const u = d.uppers.find((x) => x.id === upperId);
  if (!u) return { error: "Ese alto ya no existe." };
  if (type === "hood" || u.type === "hood") return { error: "La campana va sobre la placa y su tipo no se cambia." };
  if (u.type === type) return { error: "Ya es de ese tipo." };
  u.type = type;
  u.doors = upperTypeDoors(type, u.width);
  return finish(input, d, []);
}

/** Cambia el ancho de un alto: crece por la derecha (la campana, desde su centro). */
export function setUpperWidth(input: KitchenDesign, upperId: string, width: number): EditResult {
  const d = structuredClone(input);
  const u = d.uppers.find((x) => x.id === upperId);
  if (!u) return { error: "Ese alto ya no existe." };
  if (Math.abs(u.width - width) <= TOL) return { error: "Ya tiene ese ancho." };
  const L = wallLength(d.room, u.wall);
  let offset = u.offset;
  if (u.type === "hood") {
    const hob = d.runs.filter((r) => r.wall === u.wall).flatMap((r) => runModules(r)).find((p) => p.module.type === "hob" || p.module.type === "hob-oven");
    if (hob && width + TOL < hob.module.width) return { error: `La campana debe ser al menos tan ancha como la placa (${fmt(hob.module.width)} cm).` };
    offset = roundCm(Math.min(Math.max(0, u.offset + u.width / 2 - width / 2), L - width));
  }
  const problem = upperProblem(d, u.wall, offset, width, u.id, u.type === "hood");
  if (problem) return { error: problem };
  u.offset = offset;
  u.width = width;
  u.doors = upperTypeDoors(u.type, width);
  return finish(input, d, []);
}

/** Anchos que se ofrecen para un alto: los estándar entre 20 y 150 cm. */
export const upperWidths = (d: KitchenDesign) => d.standards.moduleWidths.filter((w) => w >= UPPER_MIN && w <= UPPER_MAX).sort((a, b) => a - b);

/** Texto del nombre de un alto (para botones y avisos). */
export const upperName = (t: UpperType) => UPPER_NAMES[t];
