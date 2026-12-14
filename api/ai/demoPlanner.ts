import { ERGONOMICS } from "../../config/standards";
import { isTall, type BaseModuleType, type KitchenDesign, type Opening, type UpperType, type WallId } from "../../schema/design";
import type { DesignRequest } from "../../schema/request";
import { WALL_LABELS, nextWall, oppositeWall, overlap, prevWall, upperBottom, wallLength } from "../../validation/geometry";
import { assembleDesign, type AiLayout, type AiModule } from "./layout";
import { normalizeDesign, validateDesign, type ValidationReport } from "../../validation";

/**
 * Planificador determinista basado en reglas. Se usa:
 * - en modo demostración (sin clave de IA), para poder probar la app completa;
 * - en los tests, para generar cocinas de ejemplo.
 * Sus propuestas pasan por el mismo normalizador y validador que las de la IA.
 */

type Seg = { start: number; end: number };

const LAYOUT_LABEL: Record<DesignRequest["brief"]["layout"], string> = {
  lineal: "lineal",
  l: "en L",
  u: "en U",
  paralela: "en paralelo",
  isla: "con isla",
  peninsula: "con península",
};

/** Combinaciones de anchos estándar que cubren un hueco. Devuelve la lista y lo que cubre. */
export function fillWidths(gap: number, widths: number[], accept?: (leftover: number) => boolean): { widths: number[]; covered: number } {
  const g = Math.max(0, Math.floor(gap));
  if (g <= 0) return { widths: [], covered: 0 };
  // DP de mochila (anchos enteros) — preferimos menos módulos y módulos de 60-90.
  const best: (number[] | null)[] = Array(g + 1).fill(null);
  best[0] = [];
  const sorted = [...widths].sort((a, b) => scoreWidth(a) - scoreWidth(b));
  for (let i = 1; i <= g; i++) {
    for (const w of sorted) {
      const prev = i - w >= 0 ? best[i - w] : null;
      if (prev && (!best[i] || prev.length + 1 < best[i]!.length)) best[i] = [...prev, w];
    }
  }
  for (let c = g; c >= 0; c--) {
    if (best[c] && (!accept || accept(gap - c))) return { widths: best[c]!, covered: c };
  }
  for (let c = g; c >= 0; c--) if (best[c]) return { widths: best[c]!, covered: c };
  return { widths: [], covered: 0 };
}

function scoreWidth(w: number) {
  return { 60: 0, 80: 1, 90: 2, 45: 3, 40: 4, 120: 5, 30: 6 }[w] ?? 7;
}

function freeSegments(req: DesignRequest, wall: WallId): Seg[] {
  const L = wallLength(req.room, wall);
  const doors = req.room.openings.filter((o) => o.wall === wall && o.kind === "door").sort((a, b) => a.offset - b.offset);
  const segs: Seg[] = [];
  let cursor = 0;
  for (const d of doors) {
    if (d.offset - cursor > 0) segs.push({ start: cursor, end: d.offset });
    cursor = Math.max(cursor, d.offset + d.width);
  }
  if (L - cursor > 0) segs.push({ start: cursor, end: L });
  return segs;
}

function longest(segs: Seg[]): Seg | null {
  return segs.reduce<Seg | null>((a, s) => (!a || s.end - s.start > a.end - a.start ? s : a), null);
}

function windowsOn(req: DesignRequest, wall: WallId): Opening[] {
  return req.room.openings.filter((o) => o.wall === wall && o.kind === "window");
}

interface RunPlan {
  wall: WallId;
  seg: Seg;
  /** Este tramo llega a la esquina y otro tramo arranca delante (lleva módulo de esquina). */
  cornerStart: boolean;
  cornerEnd: boolean;
  /** El extremo está junto a una esquina ocupada (propia o ajena): no admite columnas. */
  blockedStart: boolean;
  blockedEnd: boolean;
  tallsStart: BaseModuleType[];
  tallsEnd: BaseModuleType[];
  sink: boolean;
  hob: boolean;
}

let counter = 0;
const mid = (prefix: string) => `${prefix}${++counter}`;

function mod(type: BaseModuleType, width: number, prefix: string): AiModule {
  return { id: mid(prefix), type, width, doors: 0, drawers: 0 };
}

/** Paredes y segmentos según la distribución (la pared de la toma de agua es la principal). */
function basePlans(req: DesignRequest): RunPlan[] {
  const { room, standards: s, brief } = req;
  const P = room.utilities.water.wall;
  const depth = s.baseDepth;
  const segLen = (w: WallId) => {
    const l = longest(freeSegments(req, w));
    return l ? l.end - l.start : 0;
  };
  const walls: WallId[] = [P];
  if (brief.layout === "l") walls.push(segLen(nextWall(P)) >= segLen(prevWall(P)) ? nextWall(P) : prevWall(P));
  else if (brief.layout === "u") walls.push(nextWall(P), prevWall(P));
  else if (brief.layout === "paralela") walls.push(oppositeWall(P));

  const primarySeg = longest(freeSegments(req, P));
  if (!primarySeg) throw new Error("planner: no free wall");
  const LP = wallLength(room, P);
  const empty = { cornerStart: false, cornerEnd: false, blockedStart: false, blockedEnd: false, tallsStart: [], tallsEnd: [], hob: false };
  const plans: RunPlan[] = [{ wall: P, seg: { ...primarySeg }, ...empty, tallsStart: [], tallsEnd: [], sink: true }];

  for (const w of walls.slice(1)) {
    const segs = freeSegments(req, w);
    const L = wallLength(room, w);
    let seg: Seg | null = longest(segs);
    const plan: RunPlan = { wall: w, seg: { start: 0, end: 0 }, ...empty, tallsStart: [], tallsEnd: [], sink: false };
    if (w === nextWall(P)) {
      seg = segs.find((x) => x.start <= 1) ?? seg;
      if (seg && seg.start <= 1 && primarySeg.end >= LP - 1) {
        seg = { start: depth, end: seg.end };
        plans[0]!.cornerEnd = plans[0]!.blockedEnd = true;
        plan.blockedStart = true;
      }
    } else if (w === prevWall(P)) {
      seg = segs.find((x) => x.end >= L - 1) ?? seg;
      if (seg && seg.end >= L - 1 && primarySeg.start <= 1) {
        seg = { start: seg.start, end: L - depth };
        plans[0]!.cornerStart = plans[0]!.blockedStart = true;
        plan.blockedEnd = true;
      }
    }
    if (seg && seg.end - seg.start >= 60) {
      plan.seg = seg;
      plans.push(plan);
    }
  }
  return plans;
}

interface Choice {
  /** Índice del tramo que lleva la placa; -1 = en la isla. */
  hob: number;
  hobSide: "left" | "right";
  fridge: [number, "start" | "end"];
  column: [number, "start" | "end"] | null;
  /** Columna despensa extra (solo en la variante de almacenaje). */
  pantry?: [number, "start" | "end"] | null;
  dwLeft: boolean;
  /** Altos también en huecos de 20-29 cm (variante de almacenaje). */
  dense?: boolean;
  /** Desplazamiento (cm) del fregadero respecto a su sitio ideal (búsqueda ampliada del triángulo). */
  sinkShift?: number;
  /** Centro deseado de la placa (cm desde el inicio de su pared), en lugar de ±150 cm del fregadero. */
  hobAt?: number;
}

export type PlanVariant = "equilibrada" | "almacenaje" | "encimera";
export interface PlanOptions {
  variant?: PlanVariant;
}

interface Candidate {
  layout: AiLayout;
  design: KitchenDesign;
  report: ValidationReport;
}

/** Genera todas las combinaciones (placa, nevera, columna, despensa y lados) ya normalizadas y validadas. */
function* candidates(req: DesignRequest, plans: RunPlan[], withPantry: boolean, dense = false): Generator<Candidate> {
  const a = req.brief.appliances;
  const hobWidth = a.hob === "gas" ? 90 : 80;
  const hobHosts = plans.map((_, i) => i).filter((i) => plans[i]!.seg.end - plans[i]!.seg.start >= hobWidth + 2 * ERGONOMICS.hobCornerMin + 20);
  if (!hobHosts.length) hobHosts.push(0);
  if (req.brief.layout === "isla") hobHosts.push(-1);
  const ends: [number, "start" | "end"][] = [];
  plans.forEach((p, i) => {
    if (!p.blockedStart) ends.push([i, "start"]);
    if (!p.blockedEnd) ends.push([i, "end"]);
  });
  if (!ends.length) ends.push([0, "end"]);
  const needsColumn = a.oven === "column" || a.microwave === "column";
  const pantries: ([number, "start" | "end"] | null)[] = withPantry ? [null, ...ends] : [null];

  for (const hob of hobHosts) {
    for (const fridge of ends) {
      for (const column of needsColumn ? ends : [null]) {
        for (const pantry of pantries) {
          for (const dwLeft of [true, false]) {
            for (const hobSide of ["left", "right"] as const) {
              const layout = buildLayout(req, plans, { hob, hobSide, fridge, column, pantry, dwLeft, dense });
              const design = normalizeDesign(assembleDesign(req, layout, "plan", "-"));
              yield { layout, design, report: validateDesign(design) };
            }
          }
        }
      }
    }
  }
}

/**
 * Comprobación rápida (aproximada) del triángulo de trabajo sobre la propuesta sin normalizar, para descartar
 * combinaciones antes de la validación completa. Si falta algún punto (p. ej. la placa va en la isla) no descarta.
 * El margen cubre las diferencias de fondo de mueble y los ajustes del normalizador.
 */
function roughTriangleOk(req: DesignRequest, layout: AiLayout): boolean {
  const pts: Partial<Record<"sink" | "hob" | "fridge", { x: number; z: number }>> = {};
  for (const run of layout.runs) {
    let cursor = run.start;
    for (const m of run.modules) {
      const key = m.type === "sink" ? "sink" : m.type === "hob" || m.type === "hob-oven" ? "hob" : m.type === "tall-fridge" ? "fridge" : null;
      if (key && !pts[key]) pts[key] = wallPoint(req.room, run.wall, cursor + m.width / 2, req.standards.baseDepth);
      cursor += m.width;
    }
  }
  if (!pts.sink || !pts.hob || !pts.fridge) return true;
  const margin = 10;
  const sides = [dist2(pts.sink, pts.hob), dist2(pts.hob, pts.fridge), dist2(pts.fridge, pts.sink)];
  return sides.every((d) => d >= ERGONOMICS.triangleSideMin - margin && d <= ERGONOMICS.triangleSideMax + margin);
}

const dist2 = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * Posiciones que prueba la búsqueda ampliada para un elemento (placa o nevera) en un tramo.
 * En el tramo del fregadero son distancias relativas a él (con la separación mínima del triángulo);
 * en el resto, centros absolutos a lo largo de la pared.
 */
function positionsFor(p: RunPlan, step: number): number[] {
  const xs: number[] = [];
  if (p.sink) {
    for (let d = ERGONOMICS.triangleSideMin - 10; d <= ERGONOMICS.triangleSideMax + 10; d += step) xs.push(-d, d);
  } else {
    for (let x = p.seg.start + 30; x <= p.seg.end - 30; x += step) xs.push(x);
  }
  return xs;
}

/**
 * Búsqueda ampliada para cumplir el triángulo de trabajo cuando las combinaciones normales no bastan:
 * desplaza el fregadero respecto a su sitio ideal (solo genera un aviso de distancia a la toma de agua)
 * y recorre posiciones de la placa. Ordenada de menor a mayor desplazamiento para quedarse con la más cercana a lo ideal.
 */
function* wideCandidates(req: DesignRequest, plans: RunPlan[], blockedEnds: boolean): Generator<Candidate> {
  const a = req.brief.appliances;
  const hobWidth = a.hob === "gas" ? 90 : 80;
  const hobHosts = plans.map((_, i) => i).filter((i) => plans[i]!.seg.end - plans[i]!.seg.start >= hobWidth + 2 * ERGONOMICS.hobCornerMin + 20);
  if (!hobHosts.length) hobHosts.push(0);
  if (req.brief.layout === "isla") hobHosts.push(-1);
  const ends: [number, "start" | "end"][] = [];
  plans.forEach((p, i) => {
    // Primero los extremos libres; si no basta, los que dan a una esquina ocupada (la nevera queda junto al módulo de esquina).
    if (p.blockedStart === blockedEnds) ends.push([i, "start"]);
    if (p.blockedEnd === blockedEnds) ends.push([i, "end"]);
  });
  if (!ends.length) return;
  const needsColumn = a.oven === "column" || a.microwave === "column";
  const shifts = [0];
  for (let k = 10; k <= 260; k += 10) shifts.push(-k, k);

  for (const sinkShift of shifts) {
    for (const hob of hobHosts) {
      const hobAts: (number | undefined)[] = hob >= 0 ? positionsFor(plans[hob]!, 10) : [undefined];
      for (const fridge of ends) {
        for (const column of needsColumn ? ends : [null]) {
          for (const dwLeft of [true, false]) {
            for (const hobAt of hobAts) {
              const layout = buildLayout(req, plans, { hob, hobSide: "right", fridge, column, pantry: null, dwLeft, sinkShift, hobAt });
              if (!roughTriangleOk(req, layout)) continue;
              const design = normalizeDesign(assembleDesign(req, layout, "plan", "-"));
              yield { layout, design, report: validateDesign(design) };
            }
          }
        }
      }
    }
  }
}

/**
 * Genera varias combinaciones (placa, nevera, columna y lado del lavavajillas),
 * las pasa por el normalizador y el validador, y se queda con la mejor.
 * Con `variant` elige entre las combinaciones válidas según el criterio.
 */
export function planKitchen(req: DesignRequest, opts: PlanOptions = {}): AiLayout {
  const plans = basePlans(req);
  const variant = opts.variant;
  if (variant === "almacenaje" || variant === "encimera") return planVariant(req, plans, variant);

  let best: { layout: AiLayout; score: number } | null = null;
  for (const c of candidates(req, plans, false)) {
    if (!best || c.report.score < best.score) best = { layout: c.layout, score: c.report.score };
    if (best.score === 0) return best.layout;
  }
  // Si queda algún error (p. ej. el triángulo de trabajo), búsqueda ampliada; solo se acepta si mejora la puntuación.
  if (best!.score >= 10) {
    for (const blocked of [false, true]) {
      for (const c of wideCandidates(req, plans, blocked)) {
        if (c.report.score < best!.score) best = { layout: c.layout, score: c.report.score };
        if (c.report.errors.length === 0) break;
      }
      if (best!.score < 10) break;
    }
  }
  return best!.layout;
}

const BASE_STORAGE = new Set<BaseModuleType>(["base-doors", "base-drawers", "corner"]);

/** Superficie aproximada de almacenaje (m²-equivalentes ×100): bajos, columnas despensa y altos. */
function storageScore(d: KitchenDesign): number {
  let total = 0;
  const modules = [...d.runs.flatMap((r) => r.modules), ...(d.island?.modules ?? [])];
  for (const m of modules) {
    if (m.type === "tall-pantry") total += m.width * 2.2;
    else if (BASE_STORAGE.has(m.type)) total += m.width * 0.9;
  }
  for (const u of d.uppers) if (u.type === "wall-doors") total += u.width * 0.7;
  return total;
}

/** Tramo continuo más largo de encimera de trabajo (las columnas la interrumpen). */
function freeWorktop(d: KitchenDesign): number {
  let best = 0;
  for (const run of d.runs) {
    let cur = 0;
    for (const m of run.modules) {
      if (isTall(m.type)) cur = 0;
      else best = Math.max(best, (cur += m.width));
    }
  }
  return best;
}

const shapeOf = (l: AiLayout) => JSON.stringify([l.runs, l.uppers, l.island]);

function evaluate(req: DesignRequest, layout: AiLayout): Candidate {
  const design = normalizeDesign(assembleDesign(req, layout, "plan", "-"));
  return { layout, design, report: validateDesign(design) };
}

const withLed = (l: AiLayout): AiLayout => ({ ...l, lighting: { ...l.lighting, underCabinetLed: l.uppers.some((u) => u.type === "wall-doors") } });

/** Almacenaje: cajoneros en lugar de puertas (cajones al máximo) en los bajos de uso libre. */
export function moreDrawers(l: AiLayout): AiLayout {
  const conv = (m: AiModule): AiModule => {
    if (m.type === "base-drawers") return { ...m, drawers: 4, doors: 0 };
    if (m.type === "base-doors" && m.width >= 40 && m.width <= 90) return { ...m, type: "base-drawers", drawers: 4, doors: 0 };
    return m;
  };
  return { ...l, runs: l.runs.map((r) => ({ ...r, modules: r.modules.map(conv) })), island: l.island ? { ...l.island, modules: l.island.modules.map(conv) } : null };
}

/** Encimera: menos altos. "remove" quita todos los de puertas; "open" los sustituye por estantes abiertos; "secondary" solo quita los de los tramos secundarios. */
export function fewerUppers(l: AiLayout, mode: "remove" | "open" | "secondary"): AiLayout {
  const primary = l.runs[0]?.wall;
  const uppers = l.uppers.flatMap((u): AiLayout["uppers"] => {
    if (u.type !== "wall-doors") return [u];
    if (mode === "secondary") return u.wall === primary ? [u] : [];
    if (mode === "remove") return [];
    return [{ ...u, type: "wall-open", doors: 0 }];
  });
  return withLed({ ...l, uppers });
}

/**
 * Variantes del demo: parte de las mejores combinaciones válidas según el criterio y les aplica cambios visibles
 * (cajones y altos extra / menos altos y encimera continua). Siempre intenta que difiera de la equilibrada.
 */
function planVariant(req: DesignRequest, plans: RunPlan[], variant: "almacenaje" | "encimera"): AiLayout {
  const balanced = planKitchen(req);
  const storage = variant === "almacenaje";
  const ok = (c: Candidate) => c.report.errors.length === 0;
  // Almacenaje: primero con altos también en huecos pequeños; si no valida, sin ellos.
  const valid = [...(storage ? [...candidates(req, plans, true, true)].filter(ok) : []), ...[...candidates(req, plans, storage)].filter(ok)];
  if (!valid.length) {
    // Con los criterios normales no hay combinación válida: se prueba la búsqueda ampliada (limitada, para no alargar la respuesta).
    for (const blocked of [false, true]) {
      for (const c of wideCandidates(req, plans, blocked)) {
        if (ok(c)) valid.push(c);
        if (valid.length >= 40) break;
      }
      if (valid.length) break;
    }
  }
  if (!valid.length) return balanced;
  const metric = storage ? storageScore : (d: KitchenDesign) => freeWorktop(d) - d.uppers.filter((u) => u.type === "wall-doors").length;
  const ranked = valid.sort((x, y) => metric(y.design) - metric(x.design) || x.report.score - y.report.score);

  const mutations: ((l: AiLayout) => AiLayout)[] = storage
    ? [moreDrawers, (l) => l]
    : [(l) => fewerUppers(l, "remove"), (l) => fewerUppers(l, "open"), (l) => fewerUppers(l, "secondary"), (l) => l];
  const target = shapeOf(balanced);

  // Primero la mejor combinación con el cambio más fuerte; si no difiere o no valida, el siguiente intento.
  for (const mutate of mutations) {
    for (const c of ranked.slice(0, 40)) {
      const next = mutate === mutations[mutations.length - 1] ? c : evaluate(req, mutate(c.layout));
      if (next.report.errors.length > 0 || shapeOf(next.layout) === target) continue;
      const note = storage
        ? " Esta variante prioriza el almacenaje: más columnas, muebles altos y cajones."
        : " Esta variante deja la mayor zona de trabajo continua de encimera, con menos muebles altos.";
      return { ...next.layout, notes: { ...next.layout.notes, summary: next.layout.notes.summary + note } };
    }
  }
  const best = ranked[0]!;
  return {
    ...best.layout,
    notes: { ...best.layout.notes, summary: best.layout.notes.summary + " Con tus medidas no hay otra opción válida distinta para este criterio, así que esta variante coincide con la equilibrada." },
  };
}

function buildLayout(req: DesignRequest, basePlansList: RunPlan[], choice: Choice): AiLayout {
  counter = 0;
  const { room, brief } = req;
  const a = brief.appliances;
  const plans: RunPlan[] = basePlansList.map((p) => ({ ...p, seg: { ...p.seg }, tallsStart: [], tallsEnd: [], hob: false }));
  if (choice.hob >= 0) plans[choice.hob]!.hob = true;
  const put = ([i, at]: [number, "start" | "end"], t: BaseModuleType) => {
    const p = plans[i]!;
    // La nevera siempre en el extremo exterior del bloque de columnas.
    if (at === "start") (t === "tall-fridge" ? p.tallsStart.unshift(t) : p.tallsStart.push(t));
    else t === "tall-fridge" ? p.tallsEnd.push(t) : p.tallsEnd.unshift(t);
  };
  put(choice.fridge, "tall-fridge");
  if (choice.column) put(choice.column, "tall-oven");
  if (choice.pantry) put(choice.pantry, "tall-pantry");

  const hobWidth = a.hob === "gas" ? 90 : 80;
  const widths: Widths = {
    sinkWidth: a.sink === "double" ? 80 : 60,
    dwWidth: 60,
    hobWidth,
    tallWidth: (t) => (t === "tall-fridge" ? (a.fridge === "freestanding" ? 70 : 60) : 60),
    dwLeft: choice.dwLeft,
    hobSide: choice.hobSide,
    sinkShift: choice.sinkShift ?? 0,
    hobAt: choice.hobAt,
  };
  const runs = plans.map((p) => buildRun(req, p, widths));

  let island: AiLayout["island"] = null;
  if (brief.layout === "isla" || brief.layout === "peninsula") island = planIsland(req, plans[0]!, runs[0]!, choice.hob === -1);
  const uppers = planUppers(req, runs, choice.dense);

  const area = (room.length * room.width) / 10000;
  const lighting = {
    pendants: island ? Math.min(3, Math.max(1, Math.round(island.length / 70))) : 0,
    underCabinetLed: uppers.some((u) => u.type === "wall-doors"),
    spots: Math.min(12, Math.max(2, Math.round(area / 1.6))),
  };
  const P = plans[0]!.wall;
  const hobWall = choice.hob >= 0 ? `la ${WALL_LABELS[plans[choice.hob]!.wall]}` : "la isla, con campana de techo";
  const notes = {
    summary:
      `Distribución ${LAYOUT_LABEL[brief.layout]}. El fregadero va en la ${WALL_LABELS[P]}, ${windowsOn(req, P).length ? "aprovechando la luz de la ventana" : "junto a la toma de agua"}` +
      `${a.dishwasher ? ", con el lavavajillas al lado" : ""}. La placa queda en ${hobWall}, separada de las esquinas, y la nevera en un extremo para no cortar la encimera de trabajo.` +
      (island ? ` La ${island.kind === "island" ? "isla" : "península"} suma superficie de trabajo y ${island.stools ? `${island.stools} taburetes` : "almacenaje"}.` : ""),
    warnings: [] as string[],
  };
  return { runs, uppers, island, lighting, notes };
}

interface Widths {
  sinkWidth: number;
  dwWidth: number;
  hobWidth: number;
  tallWidth: (t: BaseModuleType) => number;
  dwLeft: boolean;
  hobSide: "left" | "right";
  sinkShift: number;
  hobAt: number | undefined;
}

/** Elementos con posición deseada (centro, en cm desde el inicio de la pared). */
interface Group {
  modules: AiModule[];
  desired: number;
}

function buildRun(req: DesignRequest, p: RunPlan, w: Widths): AiLayout["runs"][number] {
  const { room, standards: s, brief } = req;
  const a = brief.appliances;
  const widths = s.moduleWidths;
  const prefix = p.wall;

  const head: AiModule[] = [];
  const tail: AiModule[] = [];

  // Esquina ocupada por este tramo → módulo de esquina.
  if (p.cornerStart) head.push(mod("corner", 90, prefix));
  if (p.cornerEnd) tail.unshift(mod("corner", 90, prefix));

  // Columnas.
  head.unshift(...p.tallsStart.map((t) => mod(t, w.tallWidth(t), prefix)));
  tail.push(...p.tallsEnd.map((t) => mod(t, w.tallWidth(t), prefix)));

  const innerStart = p.seg.start + sumW(head);
  const innerEnd = p.seg.end - sumW(tail);

  const groups: Group[] = [];
  const windows = windowsOn(req, p.wall).filter((o) => overlap(o.offset, o.offset + o.width, innerStart, innerEnd) > 30);

  let sinkCenter = 0;
  if (p.sink) {
    const win = windows[0];
    const water = room.utilities.water;
    sinkCenter = win ? win.offset + win.width / 2 : water.wall === p.wall ? water.offset : (innerStart + innerEnd) / 2;
    sinkCenter += w.sinkShift;
    const sinkMods = [mod("sink", w.sinkWidth, prefix)];
    // Lavavajillas hacia el lado con más espacio.
    const dwLeft = w.dwLeft;
    if (a.dishwasher) {
      const dw = mod("dishwasher", w.dwWidth, prefix);
      if (dwLeft) sinkMods.unshift(dw);
      else sinkMods.push(dw);
    }
    const groupWidth = sumW(sinkMods);
    // Centro deseado del grupo para que el fregadero quede en sinkCenter.
    const offsetInGroup = dwLeft && a.dishwasher ? w.dwWidth + w.sinkWidth / 2 : w.sinkWidth / 2;
    groups.push({ modules: sinkMods, desired: sinkCenter - offsetInGroup + groupWidth / 2 });
  }

  if (p.hob) {
    const type: BaseModuleType = a.oven === "under-counter" ? "hob-oven" : "hob";
    const hobW = type === "hob-oven" ? Math.min(w.hobWidth, 90) : w.hobWidth;
    const hobMods = [mod(type, hobW, prefix)];
    let desired: number;
    if (w.hobAt !== undefined) {
      // En el tramo del fregadero, la posición es relativa a él.
      desired = p.sink ? sinkCenter + w.hobAt : w.hobAt;
    } else if (p.sink) {
      // Misma pared que el fregadero: al otro lado, a unos 150 cm (triángulo de trabajo).
      desired = w.hobSide === "right" ? sinkCenter + 150 : sinkCenter - 150;
    } else if (p.blockedStart && !p.blockedEnd) {
      // Tramo secundario: la placa cerca de la esquina, para acortar el triángulo.
      desired = innerStart + ERGONOMICS.hobCornerMin + hobW / 2;
    } else if (p.blockedEnd && !p.blockedStart) {
      desired = innerEnd - ERGONOMICS.hobCornerMin - hobW / 2;
    } else {
      desired = (innerStart + innerEnd) / 2;
    }
    // Nunca bajo una ventana.
    for (const o of windows) {
      if (overlap(desired - hobW / 2 - 10, desired + hobW / 2 + 10, o.offset, o.offset + o.width) > 0) {
        const left = o.offset - hobW / 2 - 15;
        const right = o.offset + o.width + hobW / 2 + 15;
        desired = left - innerStart > innerEnd - right ? left : right;
      }
    }
    // Separación mínima de esquinas y columnas.
    let minC = innerStart + ERGONOMICS.hobCornerMin + hobW / 2;
    let maxC = innerEnd - ERGONOMICS.hobCornerMin - hobW / 2;
    // Respeta el lado mínimo del triángulo si la nevera está en este mismo tramo.
    const fw = w.tallWidth("tall-fridge");
    if (p.tallsStart.includes("tall-fridge")) minC = Math.max(minC, p.seg.start + 5 + fw / 2 + ERGONOMICS.triangleSideMin + 2);
    if (p.tallsEnd.includes("tall-fridge")) maxC = Math.min(maxC, p.seg.end - 5 - fw / 2 - ERGONOMICS.triangleSideMin - 2);
    desired = Math.min(maxC, Math.max(minC, desired));
    // Si la placa no lleva horno debajo pero el horno es bajo encimera, va al lado.
    if (type === "hob" && a.oven === "under-counter") hobMods.push(mod("oven", 60, prefix));
    groups.push({ modules: hobMods, desired });
  }

  // Coloca los grupos de izquierda a derecha rellenando los huecos con módulos estándar.
  groups.sort((g1, g2) => g1.desired - g2.desired);
  const middle: AiModule[] = [];
  let cursor = innerStart;
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i]!;
    const gw = sumW(g.modules);
    const restAfter = groups.slice(i + 1).reduce((acc, x) => acc + sumW(x.modules), 0);
    let start = g.desired - gw / 2;
    start = Math.min(start, innerEnd - restAfter - gw);
    start = Math.max(start, cursor);
    const gap = start - cursor;
    const fill = fillWidths(gap, widths, (left) => left < 5);
    // Si el hueco es pequeño (< 30), mejor no dejarlo: se cubre con el último relleno.
    middle.push(...fill.widths.map((x) => stdModule(x, prefix)));
    cursor += fill.covered;
    middle.push(...g.modules);
    cursor += gw;
  }
  const finalGap = innerEnd - cursor;
  // Si hay una columna contra la pared, deja sitio para un relleno (la puerta necesita abrir).
  const tallAgainstWall = (p.tallsStart.length > 0 && !p.blockedStart) || (p.tallsEnd.length > 0 && !p.blockedEnd);
  const minLeft = tallAgainstWall ? s.fillerMin : 0;
  const fill = fillWidths(finalGap, widths, (left) => left <= 2 * s.fillerMax && (left === 0 ? minLeft === 0 : left >= s.fillerMin));
  middle.push(...fill.widths.map((x) => stdModule(x, prefix)));

  // Rellenos explícitos: junto a la columna que toca la pared o, si no, junto a la pared.
  const leftover = Math.round((finalGap - fill.covered) * 10) / 10;
  const fillers: { start: AiModule[]; end: AiModule[] } = { start: [], end: [] };
  if (leftover >= s.fillerMin && leftover <= s.fillerMax) {
    const atStart = p.tallsStart.length > 0 && !p.blockedStart ? true : p.tallsEnd.length > 0 && !p.blockedEnd ? false : !p.blockedStart;
    fillers[atStart ? "start" : "end"].push(mod("filler", leftover, prefix));
  } else if (leftover > s.fillerMax) {
    const half = Math.round((leftover / 2) * 10) / 10;
    fillers.start.push(mod("filler", half, prefix));
    fillers.end.push(mod("filler", Math.round((leftover - half) * 10) / 10, prefix));
  }

  return {
    id: `tramo-${p.wall}`,
    wall: p.wall,
    start: p.seg.start,
    end: p.seg.end,
    modules: [...fillers.start, ...head, ...middle, ...tail, ...fillers.end],
  };
}

function stdModule(width: number, prefix: string): AiModule {
  // Bajos de cajones en anchos de 40-90; puertas en 30 y 120.
  const type: BaseModuleType = width === 30 || width === 120 ? "base-doors" : "base-drawers";
  return mod(type, width, prefix);
}

function sumW(mods: AiModule[]) {
  return mods.reduce((acc, m) => acc + m.width, 0);
}

function planIsland(req: DesignRequest, primary: RunPlan, run: AiLayout["runs"][number], hobOnIsland: boolean): AiLayout["island"] {
  const { room, standards: s, brief } = req;
  const a = brief.appliances;
  const P = primary.wall;
  const alongX = P === "A" || P === "C";
  const roomAlong = alongX ? room.length : room.width;
  const roomAcross = alongX ? room.width : room.length;
  const depthRun = run.modules.some((m) => m.type === "tall-fridge") && a.fridge === "freestanding" ? Math.max(s.baseDepth, 68) : s.baseDepth;

  if (brief.layout === "isla") {
    const aisle = 110;
    let overhang = 30;
    let stools = true;
    let islandDepth = s.baseDepth + overhang;
    let needed = depthRun + aisle + islandDepth + ERGONOMICS.aisleWithStools;
    if (roomAcross < needed) {
      stools = false;
      overhang = 0;
      islandDepth = s.baseDepth;
      needed = depthRun + 95 + islandDepth + ERGONOMICS.aisleMin;
      if (roomAcross < needed) return null;
    }
    const maxLen = Math.min(240, roomAlong - 2 * ERGONOMICS.aisleMin);
    if (maxLen < 120) return null;
    let modules: AiModule[];
    let length: number;
    if (hobOnIsland) {
      const type: BaseModuleType = a.oven === "under-counter" ? "hob-oven" : "hob";
      const hw = a.hob === "gas" ? 90 : 80;
      const side = fillWidths((maxLen - hw) / 2, [40, 45, 60, 80, 90], (l) => l < 1);
      if (side.covered < 40) return null;
      length = side.covered * 2 + hw;
      modules = [...side.widths.map((wv) => mod("base-drawers", wv, "I")), mod(type, hw, "I"), ...[...side.widths].reverse().map((wv) => mod("base-drawers", wv, "I"))];
    } else {
      const fill = fillWidths(maxLen, [60, 80, 90, 120], (l) => l < 1);
      length = fill.covered;
      modules = fill.widths.map((wv) => mod("base-drawers", wv, "I"));
    }
    const runCenter = (run.start + run.end) / 2;
    const centerAlong = Math.min(roomAlong - ERGONOMICS.aisleMin - length / 2, Math.max(ERGONOMICS.aisleMin + length / 2, runCenter));
    const gapFromRun = stools ? aisle : 95;
    const centerAcross = depthRun + gapFromRun + islandDepth / 2;
    const pos = wallPoint(room, P, centerAlong, centerAcross);
    return {
      kind: "island",
      x: Math.round(pos.x),
      z: Math.round(pos.z),
      length,
      depth: islandDepth,
      facing: P,
      overhang,
      stools: stools ? Math.min(4, Math.floor(length / ERGONOMICS.stoolWidth)) : 0,
      hood: hobOnIsland && a.hood,
      modules,
    };
  }

  // Península: perpendicular al tramo principal, apoyada en su frente, en el extremo sin columnas.
  const tallsAtStart = primary.tallsStart.length > 0;
  const overhang = 30;
  const depth = s.baseDepth + overhang;
  const length = Math.min(180, Math.floor((roomAcross - depthRun - ERGONOMICS.aisleMin) / 10) * 10);
  if (length < 100) return null;
  const fill = fillWidths(length, [60, 80, 90, 120], (l) => l < 1);
  const sideClear = ERGONOMICS.aisleWithStools;
  // Posición a lo largo de la pared: cerca del extremo libre, dejando paso para los taburetes.
  const along = tallsAtStart ? roomAlong - sideClear - depth / 2 : sideClear + depth / 2;
  const across = depthRun + fill.covered / 2;
  const pos = wallPoint(room, P, along, across);
  // Los frentes miran hacia el centro de la cocina (hacia el fregadero).
  const facingWall: WallId = tallsAtStart ? prevWall(P) : nextWall(P);
  return {
    kind: "peninsula",
    x: Math.round(pos.x),
    z: Math.round(pos.z),
    length: fill.covered,
    depth,
    facing: facingWall,
    overhang,
    stools: Math.min(3, Math.floor(fill.covered / ERGONOMICS.stoolWidth)),
    hood: false,
    modules: fill.widths.map((wv) => mod("base-drawers", wv, "P")),
  };
}

function wallPoint(room: DesignRequest["room"], wall: WallId, along: number, across: number) {
  const L = room.length;
  const W = room.width;
  switch (wall) {
    case "A":
      return { x: along, z: across };
    case "B":
      return { x: L - across, z: along };
    case "C":
      return { x: L - along, z: W - across };
    case "D":
      return { x: across, z: W - along };
  }
}

function planUppers(req: DesignRequest, runs: AiLayout["runs"], dense = false): AiLayout["uppers"] {
  const { room, standards: s, brief } = req;
  const uppers: AiLayout["uppers"] = [];
  const u0 = upperBottom(s);
  const u1 = u0 + s.upperHeight;
  let microwaveLeft = brief.appliances.microwave === "upper";

  runs.forEach((run) => {
    const blocked: Seg[] = [];
    // Ventanas y puertas.
    for (const o of room.openings.filter((x) => x.wall === run.wall)) {
      const v0 = o.kind === "door" ? 0 : o.sill;
      if (overlap(u0, u1, v0, v0 + o.height) > 0) blocked.push({ start: o.offset - 5, end: o.offset + o.width + 5 });
    }
    // Columnas y placa (la campana va aparte).
    let cursor = run.start;
    let hood: { start: number; end: number } | null = null;
    for (const m of run.modules) {
      const st = cursor;
      cursor += m.width;
      if (m.type === "tall-fridge" || m.type === "tall-oven" || m.type === "tall-pantry") blocked.push({ start: st, end: cursor });
      if (m.type === "hob" || m.type === "hob-oven") hood = { start: st, end: cursor };
    }
    if (hood && brief.appliances.hood) {
      const hw = hood.end - hood.start;
      uppers.push({ id: mid(`${run.wall}-campana-`), wall: run.wall, offset: hood.start, width: hw, type: "hood", doors: 0 });
      blocked.push({ start: hood.start, end: hood.end });
    }
    // Los tramos secundarios ya empiezan a 60 cm de la esquina: los altos no chocan.
    const from = run.start;
    const to = run.end;

    // Huecos libres.
    const free: Seg[] = [];
    let c = from;
    for (const b of [...blocked].sort((x, y) => x.start - y.start)) {
      if (b.start > c) free.push({ start: c, end: Math.min(b.start, to) });
      c = Math.max(c, b.end);
    }
    if (to > c) free.push({ start: c, end: to });

    for (const seg of free) {
      const len = seg.end - seg.start;
      if (len < (dense ? 20 : 30)) continue;
      const fill = fillWidths(len, dense ? [20, 25, 30, 40, 45, 60, 80, 90] : [30, 40, 45, 60, 80, 90], () => true);
      // Alineados con el lado de la columna/campana más cercano: arrancan pegados al inicio del hueco.
      let x = seg.start;
      for (const wv of fill.widths) {
        let type: UpperType = "wall-doors";
        if (microwaveLeft && wv === 60) {
          type = "wall-microwave";
          microwaveLeft = false;
        }
        uppers.push({ id: mid(`${run.wall}-alto-`), wall: run.wall, offset: Math.round(x * 10) / 10, width: wv, type, doors: type === "wall-doors" ? (wv >= 60 ? 2 : 1) : 0 });
        x += wv;
      }
    }
  });
  return uppers;
}
