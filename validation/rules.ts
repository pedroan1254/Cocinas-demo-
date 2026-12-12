import { APPLIANCE_WIDTHS, ERGONOMICS } from "../config/standards";
import type { BaseModule, DesignIssue, Island, KitchenDesign, Run, WallId } from "../schema/design";
import { isTall } from "../schema/design";
import {
  WALL_NAMES,
  distance,
  islandLongAxis,
  islandModuleFront,
  islandModuleOrigin,
  islandRect,
  nextWall,
  overlap,
  pipeDistance,
  placeModules,
  prevWall,
  rectsOverlap,
  roundCm,
  runDepth,
  runModuleFront,
  runModules,
  runRect,
  sumWidths,
  tallHeight,
  upperBottom,
  wallLength,
  type PlacedModule,
  type Rect,
  type Vec2,
} from "./geometry";

const TOL = ERGONOMICS.tolerance;

const MODULE_NAMES: Record<BaseModule["type"], string> = {
  "base-doors": "bajo de puertas",
  "base-drawers": "cajonera",
  sink: "fregadero",
  dishwasher: "lavavajillas",
  oven: "horno bajo encimera",
  hob: "placa",
  "hob-oven": "placa con horno debajo",
  corner: "módulo de esquina",
  filler: "relleno",
  "tall-fridge": "nevera",
  "tall-oven": "columna de horno",
  "tall-pantry": "columna despensa",
};

export function moduleLabel(m: BaseModule): string {
  return `${MODULE_NAMES[m.type]} (${m.id}, ${roundCm(m.width)} cm)`;
}

type Ctx = {
  d: KitchenDesign;
  issues: DesignIssue[];
  err: (code: string, message: string) => void;
  warn: (code: string, message: string) => void;
};

function fridgeKind(d: KitchenDesign) {
  return d.brief.appliances.fridge;
}

function depthOf(d: KitchenDesign, run: Run) {
  return runDepth(run, d.standards, fridgeKind(d));
}

/** Profundidad del tramo que ocupa la esquina compartida al inicio o al final de un tramo (0 si no hay). */
export function cornerEdge(d: KitchenDesign, run: Run, side: "start" | "end"): number {
  const own = depthOf(d, run);
  if (side === "start") {
    const other = prevWall(run.wall);
    const len = wallLength(d.room, other);
    const occupying = d.runs.find((r) => r.wall === other && r.end > len - own + TOL);
    return occupying ? depthOf(d, occupying) : 0;
  }
  const other = nextWall(run.wall);
  const occupying = d.runs.find((r) => r.wall === other && r.start < own - TOL);
  return occupying ? depthOf(d, occupying) : 0;
}

/** Esquinas en las que este tramo llega a la pared y otro tramo perpendicular arranca delante de él. */
export function ownedCorners(d: KitchenDesign, run: Run): { start: boolean; end: boolean } {
  const depth = depthOf(d, run);
  const L = wallLength(d.room, run.wall);
  const prev = prevWall(run.wall);
  const next = nextWall(run.wall);
  const prevLen = wallLength(d.room, prev);
  const start =
    run.start <= TOL && d.runs.some((r) => r.wall === prev && r.end > prevLen - depth - 5 && r.end <= prevLen - depth + TOL + 5);
  const end = run.end >= L - TOL && d.runs.some((r) => r.wall === next && r.start < depth + 5 && r.start >= depth - TOL - 5);
  return { start, end };
}

function nonFiller(pms: PlacedModule[]) {
  return pms.filter((p) => p.module.type !== "filler");
}

/* ------------------------------------------------------------------ */

function checkRuns(c: Ctx) {
  const { d } = c;
  for (const run of d.runs) {
    const where = `Tramo ${run.id} (${WALL_NAMES[run.wall]})`;
    const L = wallLength(d.room, run.wall);
    if (run.start < -TOL || run.end > L + TOL || run.end - run.start < 30) {
      c.err("run-bounds", `${where}: va de ${roundCm(run.start)} a ${roundCm(run.end)} cm, pero la pared mide ${L} cm.`);
      continue;
    }
    const sum = sumWidths(run.modules);
    const len = run.end - run.start;
    if (Math.abs(sum - len) > TOL) {
      c.err(
        "run-sum",
        `${where}: los módulos suman ${roundCm(sum)} cm y el tramo mide ${roundCm(len)} cm (diferencia ${roundCm(len - sum)} cm). Ajusta anchos o rellenos para que coincidan.`,
      );
    }
    for (const m of run.modules) checkModuleWidth(c, m, where);

    // Columnas (nevera, horno en columna, despensa) agrupadas en un extremo.
    const nf = nonFiller(runModules(run));
    const tallIdx = nf.map((p, i) => (isTall(p.module.type) ? i : -1)).filter((i) => i >= 0);
    if (tallIdx.length) {
      const atStart = tallIdx.every((i, k) => i === k);
      const atEnd = tallIdx.every((i, k) => i === nf.length - tallIdx.length + k);
      if (!atStart && !atEnd) {
        const names = tallIdx.map((i) => moduleLabel(nf[i]!.module)).join(", ");
        c.err(
          "tall-position",
          `${where}: ${names} corta la encimera de trabajo. La nevera y las columnas deben ir agrupadas en un extremo del tramo.`,
        );
      }
    }

    // Esquina propia: si otro tramo arranca delante de este, el último módulo debe ser de esquina.
    const owned = ownedCorners(d, run);
    if (nf.length) {
      if (owned.start && nf[0]!.module.type !== "corner") {
        c.err("corner-module", `${where}: el tramo de la ${WALL_NAMES[prevWall(run.wall)]} arranca delante de su primer módulo (${moduleLabel(nf[0]!.module)}); ese hueco debe ser un módulo de esquina ("corner", 90 o 120 cm).`);
      }
      if (owned.end && nf[nf.length - 1]!.module.type !== "corner") {
        c.err("corner-module", `${where}: el tramo de la ${WALL_NAMES[nextWall(run.wall)]} arranca delante de su último módulo (${moduleLabel(nf[nf.length - 1]!.module)}); ese hueco debe ser un módulo de esquina ("corner", 90 o 120 cm).`);
      }
      nf.forEach((p, i) => {
        const isEnd = (i === 0 && owned.start) || (i === nf.length - 1 && owned.end);
        if (p.module.type === "corner" && !isEnd) c.warn("corner-misplaced", `${where}: el ${moduleLabel(p.module)} no está en una esquina.`);
      });
    }

    // Electrodomésticos con puerta abatible pegados a la esquina interior.
    const pms = runModules(run);
    const startEdge = cornerEdge(d, run, "start");
    const endEdge = cornerEdge(d, run, "end");
    for (const pm of pms) {
      const t = pm.module.type;
      if (t === "dishwasher" || t === "oven" || t === "hob-oven") {
        if (startEdge > 0 && pm.start - startEdge < 5) {
          c.err("appliance-corner", `${where}: el ${moduleLabel(pm.module)} está pegado a la esquina; su puerta chocaría con el tramo de la ${WALL_NAMES[prevWall(run.wall)]}. Sepáralo al menos 5 cm o muévelo.`);
        }
        if (endEdge > 0 && L - endEdge - pm.end < 5) {
          c.err("appliance-corner", `${where}: el ${moduleLabel(pm.module)} está pegado a la esquina; su puerta chocaría con el tramo de la ${WALL_NAMES[nextWall(run.wall)]}. Sepáralo al menos 5 cm o muévelo.`);
        }
      }
      if (t === "tall-fridge") {
        const touchesWallStart = pm.start <= TOL && startEdge === 0;
        const touchesWallEnd = pm.end >= L - TOL && endEdge === 0;
        if (touchesWallStart || touchesWallEnd) {
          c.warn("fridge-wall", `${where}: la nevera queda pegada a la pared; deja un relleno de 5 cm para que la puerta abra por completo.`);
        }
      }
    }
  }

  // Solapes entre tramos (esquinas compartidas).
  for (let i = 0; i < d.runs.length; i++) {
    for (let j = i + 1; j < d.runs.length; j++) {
      const a = d.runs[i]!;
      const b = d.runs[j]!;
      if (rectsOverlap(runRect(d.room, a, depthOf(d, a)), runRect(d.room, b, depthOf(d, b)))) {
        c.err(
          "run-overlap",
          `Los tramos ${a.id} (${WALL_NAMES[a.wall]}) y ${b.id} (${WALL_NAMES[b.wall]}) se solapan. En una esquina, solo uno de los dos puede llegar hasta la pared; el otro debe empezar a ${d.standards.baseDepth} cm.`,
        );
      }
    }
  }
}

function checkModuleWidth(c: Ctx, m: BaseModule, where: string) {
  const s = c.d.standards;
  if (m.type === "filler") {
    if (m.width < s.fillerMin - TOL || m.width > s.fillerMax + TOL) {
      c.err("filler-width", `${where}: el relleno ${m.id} mide ${roundCm(m.width)} cm; debe medir entre ${s.fillerMin} y ${s.fillerMax} cm.`);
    }
    return;
  }
  const allowed = APPLIANCE_WIDTHS[m.type] ?? s.moduleWidths;
  if (!allowed.some((w) => Math.abs(w - m.width) <= TOL)) {
    c.err("module-width", `${where}: el ${moduleLabel(m)} no tiene un ancho estándar. Anchos válidos: ${allowed.join(", ")} cm.`);
  }
}

function checkOpenings(c: Ctx) {
  const { d } = c;
  const s = d.standards;
  const counterTop = s.worktopHeight;
  for (const o of d.room.openings) {
    const name = o.kind === "door" ? `la puerta ${o.id}` : `la ventana ${o.id}`;
    const o0 = o.offset;
    const o1 = o.offset + o.width;
    for (const run of d.runs.filter((r) => r.wall === o.wall)) {
      for (const pm of runModules(run)) {
        if (overlap(pm.start, pm.end, o0, o1) <= TOL) continue;
        if (o.kind === "door") {
          c.err("blocks-door", `El ${moduleLabel(pm.module)} de la ${WALL_NAMES[run.wall]} tapa ${name} (de ${o0} a ${o1} cm). El tramo debe terminar antes del hueco.`);
          break;
        }
        if (isTall(pm.module.type) && o.sill < tallHeight(s)) {
          c.err("tall-window", `El ${moduleLabel(pm.module)} tapa ${name} de la ${WALL_NAMES[o.wall]}. Las columnas no pueden ir delante de ventanas.`);
        }
      }
      if (o.kind === "window" && overlap(run.start, run.end, o0, o1) > TOL && o.sill < counterTop + s.worktopThickness) {
        c.warn("window-sill", `El antepecho de ${name} (${o.sill} cm) queda por debajo de la encimera (${counterTop} cm). Revisa si la ventana podrá abrirse.`);
      }
    }
    for (const u of d.uppers.filter((x) => x.wall === o.wall)) {
      if (overlap(u.offset, u.offset + u.width, o0, o1) <= TOL) continue;
      const u0 = upperBottom(s);
      const u1 = u.type === "hood" ? d.room.height : u0 + s.upperHeight;
      const v0 = o.kind === "door" ? 0 : o.sill;
      const v1 = v0 + o.height;
      if (overlap(u0, u1, v0, v1) > TOL) {
        c.err(o.kind === "door" ? "upper-door" : "upper-window", `El mueble alto ${u.id} (${WALL_NAMES[u.wall]}, de ${roundCm(u.offset)} a ${roundCm(u.offset + u.width)} cm) tapa ${name}.`);
      }
    }
  }
}

function checkUppers(c: Ctx) {
  const { d } = c;
  for (const u of d.uppers) {
    const L = wallLength(d.room, u.wall);
    if (u.offset < -TOL || u.offset + u.width > L + TOL) {
      c.err("upper-bounds", `El mueble alto ${u.id} se sale de la ${WALL_NAMES[u.wall]} (mide ${L} cm).`);
    }
    const below = d.runs.filter((r) => r.wall === u.wall && overlap(r.start, r.end, u.offset, u.offset + u.width) > TOL);
    if (!below.length) {
      c.warn("upper-floating", `El mueble alto ${u.id} (${WALL_NAMES[u.wall]}) no tiene muebles bajos debajo.`);
    }
    for (const run of below) {
      for (const pm of runModules(run)) {
        if (isTall(pm.module.type) && overlap(pm.start, pm.end, u.offset, u.offset + u.width) > TOL) {
          c.err("upper-over-tall", `El mueble alto ${u.id} se solapa con la columna ${moduleLabel(pm.module)}.`);
        }
      }
    }
  }
  for (let i = 0; i < d.uppers.length; i++) {
    for (let j = i + 1; j < d.uppers.length; j++) {
      const a = d.uppers[i]!;
      const b = d.uppers[j]!;
      if (a.wall === b.wall && overlap(a.offset, a.offset + a.width, b.offset, b.offset + b.width) > TOL) {
        c.err("upper-overlap", `Los muebles altos ${a.id} y ${b.id} se solapan en la ${WALL_NAMES[a.wall]}.`);
      }
    }
  }
  // Altos en esquinas contiguas.
  const depth = d.standards.upperDepth;
  for (const a of d.uppers) {
    const L = wallLength(d.room, a.wall);
    for (const b of d.uppers) {
      if (b.wall === nextWall(a.wall) && a.offset + a.width > L - depth + TOL && b.offset < depth - TOL) {
        c.err("upper-corner", `Los muebles altos ${a.id} y ${b.id} chocan en la esquina entre la ${WALL_NAMES[a.wall]} y la ${WALL_NAMES[b.wall]}.`);
      }
    }
  }
}

interface KeyPoints {
  sink?: { p: Vec2; wall?: WallId; offset?: number; label: string };
  hob?: { p: Vec2; wall?: WallId; offset?: number; label: string };
  fridge?: { p: Vec2; label: string };
}

function keyPoints(d: KitchenDesign): KeyPoints {
  const kp: KeyPoints = {};
  for (const run of d.runs) {
    const depth = depthOf(d, run);
    for (const pm of runModules(run)) {
      const t = pm.module.type;
      const p = runModuleFront(d.room, run, pm, depth);
      const offset = (pm.start + pm.end) / 2;
      if (t === "sink" && !kp.sink) kp.sink = { p, wall: run.wall, offset, label: "fregadero" };
      if ((t === "hob" || t === "hob-oven") && !kp.hob) kp.hob = { p, wall: run.wall, offset, label: "placa" };
      if (t === "tall-fridge" && !kp.fridge) kp.fridge = { p, label: "nevera" };
    }
  }
  if (d.island) {
    const isl = d.island;
    for (const pm of placeModules(isl.modules, islandModuleOrigin(isl))) {
      const p = islandModuleFront(isl, pm);
      if (pm.module.type === "sink" && !kp.sink) kp.sink = { p, label: "fregadero" };
      if ((pm.module.type === "hob" || pm.module.type === "hob-oven") && !kp.hob) kp.hob = { p, label: "placa" };
    }
  }
  return kp;
}

function checkAppliances(c: Ctx) {
  const { d } = c;
  const a = d.brief.appliances;
  const all = [...d.runs.flatMap((r) => r.modules), ...(d.island?.modules ?? [])];
  const count = (t: BaseModule["type"]) => all.filter((m) => m.type === t).length;

  if (count("sink") !== 1) c.err("sink-count", `Debe haber exactamente un fregadero (hay ${count("sink")}).`);
  const hobs = count("hob") + count("hob-oven");
  if (hobs !== 1) c.err("hob-count", `Debe haber exactamente una placa (hay ${hobs}).`);
  if (count("tall-fridge") !== 1) c.err("fridge-count", `Debe haber exactamente una nevera (hay ${count("tall-fridge")}).`);
  if (a.dishwasher && count("dishwasher") !== 1) c.err("dishwasher-count", "El cliente quiere lavavajillas: incluye uno (60 o 45 cm) junto al fregadero.");
  if (!a.dishwasher && count("dishwasher") > 0) c.err("dishwasher-unwanted", "El cliente no quiere lavavajillas: quítalo.");
  if (a.oven === "under-counter" && count("oven") + count("hob-oven") < 1) c.err("oven-missing", "Falta el horno bajo encimera (módulo \"oven\" o \"hob-oven\").");
  if (a.oven === "column" && count("tall-oven") < 1) c.err("oven-missing", "Falta la columna de horno (\"tall-oven\").");
  if (a.microwave === "column" && count("tall-oven") < 1) c.err("microwave-missing", "El microondas va en columna: incluye una columna \"tall-oven\".");
  if (a.microwave === "upper" && !d.uppers.some((u) => u.type === "wall-microwave")) c.err("microwave-missing", "Falta el mueble alto de microondas (\"wall-microwave\").");

  // Lavavajillas junto al fregadero.
  const lists: BaseModule[][] = [...d.runs.map((r) => r.modules), ...(d.island ? [d.island.modules] : [])];
  for (const list of lists) {
    list.forEach((m, i) => {
      if (m.type !== "dishwasher") return;
      const neighbours = [list[i - 1], list[i + 1]].filter(Boolean) as BaseModule[];
      if (!neighbours.some((n) => n.type === "sink")) {
        c.err("dishwasher-sink", `El ${moduleLabel(m)} debe ir justo al lado del fregadero.`);
      }
    });
  }

  // Placa: esquinas, ventanas y campana.
  for (const run of d.runs) {
    const L = wallLength(d.room, run.wall);
    const startEdge = cornerEdge(d, run, "start");
    const endEdge = cornerEdge(d, run, "end");
    const pms = runModules(run);
    pms.forEach((pm, idx) => {
      const t = pm.module.type;
      if (t !== "hob" && t !== "hob-oven") return;
      const dStart = pm.start - startEdge;
      const dEnd = L - endEdge - pm.end;
      if (dStart < ERGONOMICS.hobCornerMin - TOL || dEnd < ERGONOMICS.hobCornerMin - TOL) {
        c.err("hob-corner", `La placa (${WALL_NAMES[run.wall]}) está a ${roundCm(Math.min(dStart, dEnd))} cm de una esquina; debe estar a ${ERGONOMICS.hobCornerMin} cm o más.`);
      }
      const prevTall = pms.slice(0, idx).reverse().find((p) => p.module.type !== "filler");
      const nextTall = pms.slice(idx + 1).find((p) => p.module.type !== "filler");
      for (const nb of [prevTall, nextTall]) {
        if (nb && isTall(nb.module.type)) {
          c.err("hob-tall", `La placa está pegada a la ${moduleLabel(nb.module)}; deja al menos ${ERGONOMICS.hobSideClearance} cm de encimera entre ambas.`);
        }
      }
      for (const o of d.room.openings) {
        if (o.wall === run.wall && o.kind === "window" && overlap(pm.start, pm.end, o.offset, o.offset + o.width) > TOL) {
          c.err("hob-window", `La placa está debajo de la ventana ${o.id} (${WALL_NAMES[o.wall]}). Muévela a un tramo de pared sin ventana.`);
        }
      }
      if (a.hood) {
        const hood = d.uppers.find((u) => u.type === "hood" && u.wall === run.wall);
        if (!hood) {
          c.err("hood-missing", `Falta la campana sobre la placa (mueble alto "hood" en la ${WALL_NAMES[run.wall]}).`);
        } else {
          const hc = hood.offset + hood.width / 2;
          const pc = (pm.start + pm.end) / 2;
          if (Math.abs(hc - pc) > 5 || hood.width + TOL < pm.module.width) {
            c.err("hood-align", `La campana ${hood.id} debe estar centrada sobre la placa (centro de la placa a ${roundCm(pc)} cm) y ser al menos igual de ancha.`);
          }
        }
        const ext = d.room.utilities.extraction;
        const dist = pipeDistance(d.room, ext, { wall: run.wall, offset: (pm.start + pm.end) / 2 });
        if (dist > ERGONOMICS.hobToExtractionMax) {
          c.warn("hood-extraction", `La campana queda a unos ${Math.round(dist)} cm de la salida de humos; un conducto tan largo pierde eficacia.`);
        }
      }
    });
  }
  if (d.island && a.hood) {
    const hasHob = d.island.modules.some((m) => m.type === "hob" || m.type === "hob-oven");
    if (hasHob && !d.island.hood) c.err("hood-missing", "La placa está en la isla: activa la campana de techo de la isla (island.hood = true).");
  }

  // Fregadero: ventana y toma de agua.
  const kp = keyPoints(d);
  if (kp.sink?.wall !== undefined && kp.sink.offset !== undefined) {
    const sinkWall = kp.sink.wall;
    const sinkOffset = kp.sink.offset;
    const windowsOverRuns = d.room.openings.filter(
      (o) => o.kind === "window" && d.runs.some((r) => r.wall === o.wall && overlap(r.start, r.end, o.offset, o.offset + o.width) > 20),
    );
    const underWindow = windowsOverRuns.some((o) => o.wall === sinkWall && sinkOffset > o.offset && sinkOffset < o.offset + o.width);
    if (windowsOverRuns.length && !underWindow) {
      c.warn("sink-window", "Siempre que sea posible, el fregadero debería ir bajo la ventana.");
    }
    const dist = pipeDistance(d.room, d.room.utilities.water, { wall: sinkWall, offset: sinkOffset });
    if (dist > ERGONOMICS.sinkToWaterMax) {
      c.warn("sink-water", `El fregadero queda a unos ${Math.round(dist)} cm de la toma de agua; habrá que prolongar la instalación.`);
    }
  } else if (kp.sink) {
    c.warn("sink-water", "El fregadero está en la isla: necesitarás llevar agua y desagüe por el suelo.");
  }

  // Triángulo de trabajo.
  if (kp.sink && kp.hob && kp.fridge) {
    const sides: [string, number][] = [
      ["fregadero – placa", distance(kp.sink.p, kp.hob.p)],
      ["placa – nevera", distance(kp.hob.p, kp.fridge.p)],
      ["nevera – fregadero", distance(kp.fridge.p, kp.sink.p)],
    ];
    for (const [name, len] of sides) {
      if (len < ERGONOMICS.triangleSideMin - TOL || len > ERGONOMICS.triangleSideMax + TOL) {
        const msg = `Triángulo de trabajo: el lado ${name} mide ${Math.round(len)} cm; debe estar entre ${ERGONOMICS.triangleSideMin} y ${ERGONOMICS.triangleSideMax} cm.`;
        if (d.brief.layout === "lineal") c.warn("triangle", msg);
        else c.err("triangle", msg);
      }
    }
  }
}

/* ---------- Pasillos ---------- */

function obstacleRects(d: KitchenDesign): { rect: Rect; label: string }[] {
  return d.runs.map((r) => ({ rect: runRect(d.room, r, depthOf(d, r)), label: `tramo ${r.id} (${WALL_NAMES[r.wall]})` }));
}

/** Espacio libre desde un lado del rectángulo hasta el obstáculo más cercano (muebles o pared). */
function clearance(d: KitchenDesign, rect: Rect, side: "x0" | "x1" | "z0" | "z1", obstacles: { rect: Rect; label: string }[]) {
  const alongX = side === "z0" || side === "z1";
  let best = { gap: 0, label: "" };
  switch (side) {
    case "z0":
      best = { gap: rect.z0, label: WALL_NAMES.A };
      break;
    case "z1":
      best = { gap: d.room.width - rect.z1, label: WALL_NAMES.C };
      break;
    case "x0":
      best = { gap: rect.x0, label: WALL_NAMES.D };
      break;
    case "x1":
      best = { gap: d.room.length - rect.x1, label: WALL_NAMES.B };
      break;
  }
  for (const o of obstacles) {
    const r = o.rect;
    const ov = alongX ? overlap(rect.x0, rect.x1, r.x0, r.x1) : overlap(rect.z0, rect.z1, r.z0, r.z1);
    if (ov <= TOL) continue;
    let gap = Infinity;
    if (side === "z0" && r.z1 <= rect.z0 + TOL) gap = rect.z0 - r.z1;
    if (side === "z1" && r.z0 >= rect.z1 - TOL) gap = r.z0 - rect.z1;
    if (side === "x0" && r.x1 <= rect.x0 + TOL) gap = rect.x0 - r.x1;
    if (side === "x1" && r.x0 >= rect.x1 - TOL) gap = r.x0 - rect.x1;
    if (gap < best.gap) best = { gap, label: o.label };
  }
  return best;
}

function checkAisles(c: Ctx) {
  const { d } = c;
  const pairs: [WallId, WallId][] = [
    ["A", "C"],
    ["B", "D"],
  ];
  for (const [w1, w2] of pairs) {
    for (const r1 of d.runs.filter((r) => r.wall === w1)) {
      for (const r2 of d.runs.filter((r) => r.wall === w2)) {
        const a = runRect(d.room, r1, depthOf(d, r1));
        const b = runRect(d.room, r2, depthOf(d, r2));
        const along = w1 === "A" ? overlap(a.x0, a.x1, b.x0, b.x1) : overlap(a.z0, a.z1, b.z0, b.z1);
        if (along <= TOL) continue;
        const gap = w1 === "A" ? b.z0 - a.z1 : a.x0 - b.x1;
        reportAisle(c, gap, `entre el tramo ${r1.id} (${WALL_NAMES[w1]}) y el tramo ${r2.id} (${WALL_NAMES[w2]})`, ERGONOMICS.aisleMin);
      }
    }
  }

  const isl = d.island;
  if (!isl) return;
  const rect = islandRect(isl);
  const name = isl.kind === "island" ? "la isla" : "la península";
  if (rect.x0 < -TOL || rect.z0 < -TOL || rect.x1 > d.room.length + TOL || rect.z1 > d.room.width + TOL) {
    c.err("island-bounds", `${cap(name)} se sale de la estancia.`);
    return;
  }
  for (const o of obstacleRects(d)) {
    if (rectsOverlap(rect, o.rect)) c.err("island-overlap", `${cap(name)} se solapa con el ${o.label}.`);
  }
  const seatingSide = oppositeSide(isl);
  const longAxis = islandLongAxis(isl);
  const sides: ("x0" | "x1" | "z0" | "z1")[] = ["x0", "x1", "z0", "z1"];
  let attached = 0;
  const obstacles = obstacleRects(d);
  for (const side of sides) {
    const { gap, label } = clearance(d, rect, side, obstacles);
    const isEnd = longAxis === "x" ? side === "x0" || side === "x1" : side === "z0" || side === "z1";
    if (isl.kind === "peninsula" && isEnd && gap <= 2) {
      attached++;
      continue;
    }
    const needsStools = side === seatingSide && isl.stools > 0;
    const min = needsStools ? ERGONOMICS.aisleWithStools : ERGONOMICS.aisleMin;
    reportAisle(c, gap, `entre ${name} y ${label}${needsStools ? " (lado de los taburetes)" : ""}`, min);
  }
  if (isl.kind === "peninsula" && attached === 0) {
    c.err("peninsula-detached", "La península debe apoyarse por un extremo en un tramo de muebles o en una pared.");
  }

  // Isla: módulos y taburetes.
  const where = cap(name);
  const sum = sumWidths(isl.modules);
  if (Math.abs(sum - isl.length) > TOL) {
    c.err("island-sum", `${where}: los módulos suman ${roundCm(sum)} cm y la encimera mide ${roundCm(isl.length)} cm. Deben coincidir (usa rellenos de ${d.standards.fillerMin}-${d.standards.fillerMax} cm).`);
  }
  for (const m of isl.modules) {
    if (isTall(m.type)) c.err("island-tall", `${where}: no puede llevar columnas (${moduleLabel(m)}).`);
    checkModuleWidth(c, m, where);
  }
  const cabDepth = isl.depth - isl.overhang;
  if (cabDepth < d.standards.baseDepth - TOL) {
    c.err("island-depth", `${where}: el fondo de los muebles (${roundCm(cabDepth)} cm) es menor que el estándar (${d.standards.baseDepth} cm).`);
  }
  if (isl.stools > 0) {
    if (isl.overhang < ERGONOMICS.islandOverhangMin) {
      c.err("island-overhang", `${where}: con taburetes, el vuelo de la encimera debe ser de ${ERGONOMICS.islandOverhangMin} cm o más (ahora ${roundCm(isl.overhang)} cm).`);
    }
    const maxStools = Math.floor(isl.length / ERGONOMICS.stoolWidth);
    if (isl.stools > maxStools) {
      c.err("island-stools", `${where}: caben ${maxStools} taburetes como máximo en ${roundCm(isl.length)} cm.`);
    }
  }
}

function oppositeSide(isl: Island): "x0" | "x1" | "z0" | "z1" {
  switch (isl.facing) {
    case "A":
      return "z1";
    case "C":
      return "z0";
    case "B":
      return "x0";
    case "D":
      return "x1";
  }
}

function reportAisle(c: Ctx, gap: number, where: string, min: number) {
  if (gap < min - TOL) {
    c.err("aisle", `Pasillo ${where}: ${Math.round(gap)} cm. El mínimo es ${min} cm.`);
  } else if (gap < ERGONOMICS.aisleIdealMin - TOL) {
    c.warn("aisle-tight", `Pasillo ${where}: ${Math.round(gap)} cm. Cumple el mínimo, aunque lo ideal es ${ERGONOMICS.aisleIdealMin}-${ERGONOMICS.aisleIdealMax} cm.`);
  }
}

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function checkIds(c: Ctx) {
  const seen = new Set<string>();
  const ids = [...c.d.runs.flatMap((r) => r.modules.map((m) => m.id)), ...(c.d.island?.modules.map((m) => m.id) ?? []), ...c.d.uppers.map((u) => u.id)];
  for (const id of ids) {
    if (seen.has(id)) {
      c.err("duplicate-id", `El identificador ${id} está repetido.`);
      return;
    }
    seen.add(id);
  }
}

/* ------------------------------------------------------------------ */

export interface ValidationReport {
  issues: DesignIssue[];
  errors: DesignIssue[];
  warnings: DesignIssue[];
  /** Menor es mejor. Se usa para elegir el mejor intento. */
  score: number;
}

export function validateDesign(d: KitchenDesign): ValidationReport {
  const issues: DesignIssue[] = [];
  const seen = new Set<string>();
  const push = (severity: DesignIssue["severity"]) => (code: string, message: string) => {
    const key = `${severity}|${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    issues.push({ code, severity, message });
  };
  const c: Ctx = { d, issues, err: push("error"), warn: push("warning") };

  checkIds(c);
  checkRuns(c);
  checkOpenings(c);
  checkUppers(c);
  checkAppliances(c);
  checkAisles(c);

  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  return { issues, errors, warnings, score: errors.length * 10 + warnings.length };
}
