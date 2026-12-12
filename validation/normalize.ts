import { APPLIANCE_WIDTHS, ERGONOMICS } from "../config/standards";
import type { BaseModule, Brief, KitchenDesign, Run, StandardsValues } from "../schema/design";
import { isTall } from "../schema/design";
import { cornerEdge } from "./rules";
import { roundCm, sumWidths, tallHeight, wallLength } from "./geometry";

const TOL = ERGONOMICS.tolerance;

/**
 * Normalizador determinista. Se aplica a cualquier propuesta (de la IA o
 * cargada por el cliente) antes de validar:
 * - Ajusta rellenos y, si hace falta, el ancho de un módulo para que cada tramo cuadre.
 * - Completa alturas, puertas/cajones y el electrodoméstico concreto según el brief.
 * - Garantiza identificadores únicos.
 */
export function normalizeDesign(input: KitchenDesign): KitchenDesign {
  const d: KitchenDesign = structuredClone(input);
  const s = d.standards;

  d.runs = d.runs
    .map((run) => {
      const L = wallLength(d.room, run.wall);
      const start = clamp(roundCm(Math.min(run.start, run.end)), 0, L);
      const end = clamp(roundCm(Math.max(run.start, run.end)), 0, L);
      return { ...run, start, end, modules: run.modules.map((m) => detailModule(m, s, d.brief)) };
    })
    .filter((r) => r.end - r.start >= 30 && r.modules.length > 0);

  for (const run of d.runs) {
    const atStartWall = run.start <= cornerEdge(d, run, "start") + TOL;
    const atEndWall = run.end >= wallLength(d.room, run.wall) - cornerEdge(d, run, "end") - TOL;
    run.modules = fitModules(run.modules, run.end - run.start, s, { start: atStartWall, end: atEndWall });
  }

  if (d.island) {
    const isl = d.island;
    isl.length = roundCm(isl.length);
    isl.depth = roundCm(isl.depth);
    isl.overhang = clamp(roundCm(isl.overhang), 0, Math.max(0, isl.depth - 40));
    isl.stools = isl.overhang < ERGONOMICS.islandOverhangMin ? 0 : isl.stools;
    isl.modules = fitModules(
      isl.modules.filter((m) => !isTall(m.type)).map((m) => detailModule(m, s, d.brief)),
      isl.length,
      s,
      { start: true, end: true },
    );
  }

  d.uppers = d.uppers.map((u) => {
    const L = wallLength(d.room, u.wall);
    const width = roundCm(Math.min(u.width, L));
    const offset = clamp(roundCm(u.offset), 0, L - width);
    const doors = u.type === "wall-doors" ? (u.doors > 0 ? u.doors : width >= 60 ? 2 : 1) : u.type === "wall-microwave" ? 0 : u.doors;
    return { ...u, width, offset, doors: u.type === "hood" || u.type === "wall-open" ? 0 : doors };
  });

  uniqueIds(d);
  return d;
}

function clamp(v: number, a: number, b: number) {
  return Math.min(b, Math.max(a, v));
}

const ADJUSTABLE: BaseModule["type"][] = ["base-drawers", "base-doors", "tall-pantry", "dishwasher"];

/** Hace que la suma de anchos coincida con `length` usando rellenos (y, si no basta, cambiando un ancho). */
export function fitModules(
  modules: BaseModule[],
  length: number,
  s: StandardsValues,
  walls: { start: boolean; end: boolean },
): BaseModule[] {
  const rounded = modules.map((m) => ({ ...m, width: roundCm(m.width) }));
  // Si ya cuadra y los rellenos son válidos, se respeta la propuesta tal cual.
  const fillersOk = rounded.every((m) => m.type !== "filler" || (m.width >= s.fillerMin - TOL && m.width <= s.fillerMax + TOL));
  if (fillersOk && Math.abs(sumWidths(rounded) - length) <= TOL) return rounded;

  const core = rounded.filter((m) => m.type !== "filler");
  if (!core.length) return modules;

  const okDiff = (diff: number) =>
    Math.abs(diff) <= TOL ||
    (diff >= s.fillerMin - TOL && diff <= s.fillerMax + TOL) ||
    (diff >= 2 * s.fillerMin - TOL && diff <= 2 * s.fillerMax + TOL);

  let diff = roundCm(length - sumWidths(core));
  if (!okDiff(diff)) {
    // Prueba a cambiar el ancho de un módulo ajustable (el cambio más pequeño posible).
    let best: { idx: number; width: number; change: number } | null = null;
    core.forEach((m, idx) => {
      if (!ADJUSTABLE.includes(m.type)) return;
      const options = APPLIANCE_WIDTHS[m.type] ?? s.moduleWidths;
      for (const w of options) {
        const nd = diff + (m.width - w);
        if (!okDiff(nd)) continue;
        // Preferimos que no queden rellenos dobles.
        const change = Math.abs(m.width - w) + (Math.abs(nd) > s.fillerMax + TOL ? 3 : 0);
        if (!best || change < best.change) best = { idx, width: w, change };
      }
    });
    if (best) {
      const b = best as { idx: number; width: number };
      diff = roundCm(diff + core[b.idx]!.width - b.width);
      core[b.idx] = { ...core[b.idx]!, width: b.width };
    }
  }
  if (!okDiff(diff) || Math.abs(diff) <= TOL) return core;

  const height = core[0]!.height;
  const filler = (w: number, n: number): BaseModule => ({
    id: `relleno-${n}`,
    type: "filler",
    width: roundCm(w),
    height,
    doors: 0,
    drawers: 0,
    appliance: null,
  });

  if (diff <= s.fillerMax + TOL) {
    const f = filler(diff, 1);
    const first = core[0]!;
    const last = core[core.length - 1]!;
    // El relleno va junto a la nevera si está contra la pared (para que la puerta abra), si no junto a la pared.
    const atStart =
      first.type === "tall-fridge" && walls.start ? true : last.type === "tall-fridge" && walls.end ? false : walls.start || !walls.end;
    return atStart ? [withHeight(f, core[0]!, s), ...core] : [...core, withHeight(f, core[core.length - 1]!, s)];
  }
  const half = roundCm(diff / 2);
  return [withHeight(filler(half, 1), core[0]!, s), ...core, withHeight(filler(roundCm(diff - half), 2), core[core.length - 1]!, s)];
}

function withHeight(f: BaseModule, neighbour: BaseModule, s: StandardsValues): BaseModule {
  return { ...f, height: isTall(neighbour.type) ? tallHeight(s) : s.worktopHeight };
}

/** Completa alturas, frentes y electrodoméstico según el tipo de módulo y el brief. */
export function detailModule(m: BaseModule, s: StandardsValues, brief: Brief): BaseModule {
  const a = brief.appliances;
  const w = roundCm(m.width);
  const base = { ...m, width: w, height: s.worktopHeight, appliance: null as string | null };
  const doorsFor = (width: number) => (width >= 60 ? 2 : 1);
  switch (m.type) {
    case "base-doors":
      return { ...base, doors: m.doors > 0 ? Math.min(m.doors, doorsFor(w)) : doorsFor(w), drawers: Math.min(m.drawers, 1) };
    case "base-drawers":
      return { ...base, doors: 0, drawers: m.drawers >= 2 ? Math.min(m.drawers, 4) : 3 };
    case "sink":
      return { ...base, doors: doorsFor(w), drawers: 0, appliance: a.sink === "double" ? "fregadero-2-senos" : "fregadero-1-seno" };
    case "dishwasher":
      return { ...base, doors: 1, drawers: 0, appliance: "lavavajillas-integrado" };
    case "oven":
      return { ...base, doors: 0, drawers: 1, appliance: "horno" };
    case "hob":
      return { ...base, doors: 0, drawers: m.drawers >= 2 ? Math.min(m.drawers, 3) : 3, appliance: a.hob === "gas" ? "placa-gas" : "placa-induccion" };
    case "hob-oven":
      return { ...base, doors: 0, drawers: 1, appliance: a.hob === "gas" ? "placa-gas+horno" : "placa-induccion+horno" };
    case "corner":
      return { ...base, doors: 1, drawers: 0 };
    case "filler":
      return { ...base, doors: 0, drawers: 0 };
    case "tall-fridge":
      return { ...base, height: tallHeight(s), doors: 2, drawers: 0, appliance: a.fridge === "freestanding" ? "frigorifico-libre" : "frigorifico-integrado" };
    case "tall-oven":
      return {
        ...base,
        height: tallHeight(s),
        doors: 2,
        drawers: 0,
        appliance: [a.oven === "column" ? "horno" : null, a.microwave === "column" ? "microondas" : null].filter(Boolean).join("+") || "horno",
      };
    case "tall-pantry":
      return { ...base, height: tallHeight(s), doors: 2, drawers: 0 };
  }
}

function uniqueIds(d: KitchenDesign) {
  const seen = new Set<string>();
  const fix = (id: string, fallback: string) => {
    const base = (id || fallback).replace(/[^\w-]/g, "-").slice(0, 32) || fallback;
    let candidate = base;
    let n = 2;
    while (seen.has(candidate)) candidate = `${base}-${n++}`;
    seen.add(candidate);
    return candidate;
  };
  d.runs.forEach((run: Run, ri) => {
    run.id = fix(run.id, `tramo-${ri + 1}`);
  });
  d.runs.forEach((run) => run.modules.forEach((m, i) => (m.id = fix(m.id, `${run.wall}${i + 1}`))));
  d.island?.modules.forEach((m, i) => (m.id = fix(m.id, `I${i + 1}`)));
  d.uppers.forEach((u, i) => (u.id = fix(u.id, `${u.wall}-alto-${i + 1}`)));
}
