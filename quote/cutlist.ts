/**
 * Despiece de módulos a partir del diseño. Código puro (sin DOM ni Three.js):
 * se usa en el navegador y en el servidor.
 *
 * Qué cuenta como mueble: los módulos de los tramos (bajos y columnas), los de la
 * isla/península y los muebles altos. Las regletas/rellenos (`filler`) NO son muebles:
 * no aparecen en `items`, se resumen en `fillers` y se valoran aparte.
 * El frigorífico libre sí aparece (como hueco con su electrodoméstico) pero no lleva
 * cuerpo de mueble en el presupuesto.
 */
import { COUNTERTOPS, DOOR_STYLES, FRONT_FINISHES, HANDLES, findFinish } from "../config/catalog";
import type { ApplianceKey, CutoutKey } from "../config/pricing";
import { counterSpans } from "../renderer/layout";
import { isTall, type BaseModule, type KitchenDesign, type Upper, type WallId } from "../schema/design";
import { moduleDepth, tallHeight, upperBottom, WALL_ORDER } from "../validation/geometry";
import type { CountertopPiece, CutList, CutListCategory, CutListItem } from "./types";

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const round1 = (n: number) => Math.round(n * 10) / 10;

const MODULE_LABELS: Record<BaseModule["type"], string> = {
  "base-doors": "Bajo con puertas",
  "base-drawers": "Bajo con cajones",
  sink: "Bajo fregadero",
  dishwasher: "Lavavajillas integrado",
  oven: "Bajo horno",
  hob: "Bajo placa con cajones",
  "hob-oven": "Bajo placa y horno",
  corner: "Bajo rincón",
  filler: "Regleta/relleno",
  "tall-fridge": "Columna frigorífico",
  "tall-oven": "Columna horno",
  "tall-pantry": "Columna despensa",
};

const UPPER_LABELS: Record<Upper["type"], string> = {
  "wall-doors": "Alto con puertas",
  "wall-open": "Alto abierto",
  hood: "Campana",
  "wall-microwave": "Alto microondas",
};

export const APPLIANCE_LABELS: Record<ApplianceKey, string> = {
  "fridge-integrated": "Frigorífico integrado",
  "fridge-freestanding": "Frigorífico libre",
  "oven-under": "Horno bajo encimera",
  "oven-column": "Horno en columna",
  "hob-induction": "Placa de inducción",
  "hob-gas": "Placa de gas",
  hood: "Campana",
  "hood-island": "Campana de isla",
  dishwasher: "Lavavajillas integrado",
  "microwave-column": "Microondas en columna",
  "microwave-upper": "Microondas en mueble alto",
  "sink-single": "Fregadero de 1 seno",
  "sink-double": "Fregadero de 2 senos",
};

const CUTOUT_LABELS: Record<CutoutKey, string> = {
  "sink-single": "Fregadero de 1 seno",
  "sink-double": "Fregadero de 2 senos",
  "hob-induction": "Placa de inducción",
  "hob-gas": "Placa de gas",
};

/** Electrodomésticos que lleva un módulo, según su tipo y el campo `appliance`. */
export function moduleApplianceKeys(m: BaseModule, d: KitchenDesign): ApplianceKey[] {
  const a = m.appliance ?? "";
  const hob = (): ApplianceKey => (a ? (a.startsWith("placa-gas") ? "hob-gas" : "hob-induction") : d.brief.appliances.hob === "gas" ? "hob-gas" : "hob-induction");
  switch (m.type) {
    case "sink":
      return [a === "fregadero-2-senos" || (!a && d.brief.appliances.sink === "double") ? "sink-double" : "sink-single"];
    case "dishwasher":
      return ["dishwasher"];
    case "oven":
      return ["oven-under"];
    case "hob":
      return [hob()];
    case "hob-oven":
      return [hob(), "oven-under"];
    case "tall-fridge":
      return [a === "frigorifico-libre" || (!a && d.brief.appliances.fridge === "freestanding") ? "fridge-freestanding" : "fridge-integrated"];
    case "tall-oven": {
      const keys: ApplianceKey[] = [];
      if (!a || a.includes("horno")) keys.push("oven-column");
      if (a.includes("microondas")) keys.push("microwave-column");
      return keys;
    }
    default:
      return [];
  }
}

/** Puertas y cajones reales (misma lógica que el renderizador). */
function frontsOf(m: BaseModule, freestandingFridge: boolean): { doors: number; drawers: number } {
  const w = m.width;
  switch (m.type) {
    case "base-doors":
    case "sink":
      return { doors: clamp(m.doors || (w >= 60 ? 2 : 1), 1, 2), drawers: 0 };
    case "corner":
    case "dishwasher":
      return { doors: 1, drawers: 0 };
    case "base-drawers":
    case "hob":
      return { doors: 0, drawers: clamp(m.drawers || 3, 2, 4) };
    case "oven":
    case "hob-oven":
      return { doors: 0, drawers: 1 };
    case "tall-fridge":
      return { doors: freestandingFridge ? 0 : 2, drawers: 0 };
    case "tall-oven":
      return { doors: 1, drawers: 1 };
    case "tall-pantry":
      return { doors: 2, drawers: 0 };
    default:
      return { doors: 0, drawers: 0 };
  }
}

function upperFronts(u: Upper): { doors: number; drawers: number } {
  switch (u.type) {
    case "wall-doors":
      return { doors: clamp(u.doors || (u.width >= 60 ? 2 : 1), 1, 2), drawers: 0 };
    case "wall-microwave":
      return { doors: 1, drawers: 0 };
    default:
      return { doors: 0, drawers: 0 };
  }
}

function zoneOfWall(w: WallId) {
  return `Pared ${w}`;
}

const wallIndex = (w: WallId) => WALL_ORDER.indexOf(w);

export function buildCutList(design: KitchenDesign): CutList {
  const s = design.standards;
  const fridgeKind = design.brief.appliances.fridge;
  const carcassTop = s.worktopHeight - s.worktopThickness;
  const plinth = s.plinthHeight;
  const gola = design.materials.doorStyle === "gola";
  const physicalHandle = !gola && ["barra-negra", "barra-laton", "pomo-laton"].includes(design.materials.handle);

  const items: CutListItem[] = [];
  const counters = { bajo: 0, alto: 0, columna: 0, isla: 0 } satisfies Record<CutListCategory, number>;
  const prefix: Record<CutListCategory, string> = { bajo: "B", alto: "A", columna: "C", isla: "I" };
  const applianceCount = new Map<ApplianceKey, number>();
  const addAppliance = (k: ApplianceKey) => applianceCount.set(k, (applianceCount.get(k) ?? 0) + 1);

  let frontsM2 = 0; // m² de frente
  let frontPieces = 0;
  let plinthLength = 0;
  let golaLength = 0;
  const fillers = { count: 0, width: 0 };

  /** Área de frente (m²) que aporta un módulo bajo o columna. */
  const baseFrontArea = (m: BaseModule, freestandingFridge: boolean): number => {
    const fh = carcassTop - plinth;
    const w = m.width;
    switch (m.type) {
      case "base-doors":
      case "sink":
      case "base-drawers":
      case "hob":
      case "dishwasher":
        return (w * fh) / 1e4;
      case "corner":
        return (Math.max(0, w - s.baseDepth) * fh) / 1e4;
      case "oven":
      case "hob-oven":
        return (w * Math.max(0, fh - 60)) / 1e4; // la puerta del horno es de cristal
      case "tall-fridge":
        return freestandingFridge ? 0 : (w * (tallHeight(s) - plinth)) / 1e4;
      case "tall-pantry":
        return (w * (tallHeight(s) - plinth)) / 1e4;
      case "tall-oven": {
        const a = m.appliance ?? "horno";
        const hasOven = a.includes("horno");
        const hasMw = a.includes("microondas");
        return (w * Math.max(0, tallHeight(s) - plinth - (hasOven ? 60 : 0) - (hasMw ? 38.5 : 0))) / 1e4;
      }
      default:
        return 0;
    }
  };

  const pushModule = (m: BaseModule, zone: string, category: CutListCategory, depth: number) => {
    const freestandingFridge = m.type === "tall-fridge" && (m.appliance === "frigorifico-libre" || (!m.appliance && fridgeKind === "freestanding"));
    if (m.type === "filler") {
      fillers.count += 1;
      fillers.width += m.width;
      plinthLength += m.width;
      const h = m.height > s.worktopHeight + 1 ? tallHeight(s) : carcassTop;
      frontsM2 += (m.width * (h - plinth)) / 1e4;
      return;
    }
    counters[category] += 1;
    const keys = moduleApplianceKeys(m, design);
    keys.forEach(addAppliance);
    const f = frontsOf(m, freestandingFridge);
    const tall = isTall(m.type);
    const height = tall ? (freestandingFridge ? Math.min(tallHeight(s) - 15, 203) : tallHeight(s)) : carcassTop;
    items.push({
      id: m.id,
      ref: `${prefix[category]}${counters[category]}`,
      zone,
      category,
      typeLabel: MODULE_LABELS[m.type],
      width: round1(m.width),
      height: round1(height),
      depth: round1(depth),
      doors: f.doors,
      drawers: f.drawers,
      appliance: keys.length ? keys.map((k) => APPLIANCE_LABELS[k]).join(" + ") : null,
      type: m.type,
      applianceKeys: keys,
    });
    frontsM2 += baseFrontArea(m, freestandingFridge);
    if (!freestandingFridge) plinthLength += m.width;
    frontPieces += f.doors + f.drawers;
    if (gola && !tall && m.type !== "tall-fridge") golaLength += m.width;
  };

  /* ---- Tramos (bajos y columnas) ---- */
  const runs = [...design.runs].sort((a, b) => wallIndex(a.wall) - wallIndex(b.wall) || a.start - b.start);
  for (const run of runs) {
    const zone = zoneOfWall(run.wall);
    for (const m of run.modules) {
      pushModule(m, zone, isTall(m.type) ? "columna" : "bajo", moduleDepth(m, s, fridgeKind));
    }
  }

  /* ---- Isla / península ---- */
  const isl = design.island;
  const islandZone = isl ? (isl.kind === "island" ? "Isla" : "Península") : "";
  if (isl) {
    const cabDepth = isl.depth - isl.overhang;
    for (const m of isl.modules) pushModule(m, islandZone, "isla", cabDepth);
    // Costados y trasera de la isla, forrados con el frente.
    frontsM2 += ((isl.length + 2 * cabDepth) * (carcassTop - 2)) / 1e4;
  }

  /* ---- Muebles altos ---- */
  const uppers = [...design.uppers].sort((a, b) => wallIndex(a.wall) - wallIndex(b.wall) || a.offset - b.offset);
  let ledLength = 0;
  for (const u of uppers) {
    counters.alto += 1;
    const f = upperFronts(u);
    const keys: ApplianceKey[] = u.type === "hood" ? ["hood"] : u.type === "wall-microwave" ? ["microwave-upper"] : [];
    keys.forEach(addAppliance);
    const hood = u.type === "hood";
    items.push({
      id: u.id,
      ref: `A${counters.alto}`,
      zone: zoneOfWall(u.wall),
      category: "alto",
      typeLabel: UPPER_LABELS[u.type],
      width: round1(u.width),
      height: round1(hood ? Math.max(0, design.room.height - upperBottom(s)) : s.upperHeight),
      depth: round1(hood ? 50 : s.upperDepth),
      doors: f.doors,
      drawers: 0,
      appliance: keys.length ? keys.map((k) => APPLIANCE_LABELS[k]).join(" + ") : null,
      type: u.type,
      applianceKeys: keys,
    });
    if (u.type === "wall-doors") {
      frontsM2 += (u.width * s.upperHeight) / 1e4;
      frontPieces += f.doors;
      if (gola) golaLength += u.width;
      if (design.lighting.underCabinetLed) ledLength += u.width;
    } else if (u.type === "wall-microwave") {
      frontsM2 += (u.width * Math.max(0, s.upperHeight - 40)) / 1e4;
      frontPieces += f.doors;
      if (gola) golaLength += u.width;
    }
  }
  if (isl?.hood) addAppliance("hood-island");

  /* ---- Encimera ---- */
  const countertops: CountertopPiece[] = [];
  const cutoutsOf = (modules: BaseModule[]): CutoutKey[] => {
    const out: CutoutKey[] = [];
    for (const m of modules) {
      for (const k of moduleApplianceKeys(m, design)) {
        if (k === "sink-single" || k === "sink-double" || k === "hob-induction" || k === "hob-gas") out.push(k);
      }
    }
    return out;
  };
  for (const run of runs) {
    // Mismos tramos de encimera que dibuja el renderizador (sin columnas).
    let cursor = run.start;
    const placed = run.modules.map((m) => {
      const start = cursor;
      cursor += m.width;
      return { m, start, end: cursor };
    });
    for (const span of counterSpans(run)) {
      const inSpan = placed.filter((p) => p.start >= span.u0 - 0.01 && p.end <= span.u1 + 0.01).map((p) => p.m);
      const keys = cutoutsOf(inSpan);
      countertops.push({
        zone: zoneOfWall(run.wall),
        length: round1(span.u1 - span.u0),
        depth: round1(s.baseDepth + 2),
        cutouts: keys.map((k) => CUTOUT_LABELS[k]),
        cutoutKeys: keys,
      });
    }
  }
  if (isl) {
    const keys = cutoutsOf(isl.modules);
    countertops.push({ zone: islandZone, length: round1(isl.length), depth: round1(isl.depth), cutouts: keys.map((k) => CUTOUT_LABELS[k]), cutoutKeys: keys });
  }

  const handleId = gola ? "sin-tirador" : design.materials.handle;
  return {
    items,
    countertops,
    countertopMaterial: findFinish(COUNTERTOPS, design.materials.countertop).label,
    frontFinish: findFinish(FRONT_FINISHES, design.materials.front).label,
    doorStyle: DOOR_STYLES.find((d) => d.id === design.materials.doorStyle)?.label ?? design.materials.doorStyle,
    handle: gola ? "Perfil gola (sin tirador)" : (HANDLES.find((x) => x.id === handleId)?.label ?? handleId),
    plinthLength: round1(plinthLength),
    frontsArea: Math.round(frontsM2 * 100) / 100,
    handles: physicalHandle ? frontPieces : 0,
    appliances: [...applianceCount.entries()].map(([key, count]) => ({ label: APPLIANCE_LABELS[key], count, key })),
    lighting: {
      ledLength: round1(ledLength),
      spots: design.lighting.spots,
      pendants: isl ? design.lighting.pendants : 0,
    },
    fillers,
    frontPieces,
    golaLength: round1(golaLength),
  };
}
