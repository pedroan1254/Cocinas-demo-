import type { BaseModule, KitchenDesign, UpperType, WallId } from "../../schema/design";

/** Nombres en español de cada tipo de módulo (inspector, etiquetas accesibles y avisos). */
export const MODULE_NAMES: Record<BaseModule["type"], string> = {
  "base-doors": "Puertas",
  "base-drawers": "Cajonero",
  sink: "Fregadero",
  dishwasher: "Lavavajillas",
  oven: "Horno",
  hob: "Placa",
  "hob-oven": "Placa + horno",
  corner: "Rincón",
  filler: "Relleno",
  "tall-fridge": "Columna nevera",
  "tall-oven": "Columna horno",
  "tall-pantry": "Columna despensa",
};

export const UPPER_NAMES: Record<UpperType, string> = {
  "wall-doors": "Alto de puertas",
  "wall-open": "Alto abierto",
  hood: "Campana",
  "wall-microwave": "Alto con microondas",
};

export const WALL_SHORT: Record<WallId, string> = { A: "pared A", B: "pared B", C: "pared C", D: "pared D" };

export interface ElementInfo {
  kind: "module" | "upper";
  name: string;
  width: number;
  /** «pared A», «isla» o «península». */
  where: string;
}

/** Datos descriptivos de un módulo o alto por su identificador. */
export function describeElement(d: KitchenDesign, id: string): ElementInfo | null {
  for (const run of d.runs) {
    const m = run.modules.find((x) => x.id === id);
    if (m) return { kind: "module", name: MODULE_NAMES[m.type], width: m.width, where: WALL_SHORT[run.wall] };
  }
  const m = d.island?.modules.find((x) => x.id === id);
  if (m && d.island) return { kind: "module", name: MODULE_NAMES[m.type], width: m.width, where: d.island.kind === "island" ? "isla" : "península" };
  const u = d.uppers.find((x) => x.id === id);
  if (u) return { kind: "upper", name: UPPER_NAMES[u.type], width: u.width, where: WALL_SHORT[u.wall] };
  return null;
}

export const ariaLabelFor = (info: ElementInfo) => `${info.name}, ${Math.round(info.width * 10) / 10} cm, ${info.where}`;
