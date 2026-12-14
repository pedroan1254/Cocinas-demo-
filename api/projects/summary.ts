import { COUNTERTOPS, DOOR_STYLES, FLOORS, FRONT_FINISHES, HANDLES, TILES } from "../../config/catalog";
import type { KitchenDesign, LayoutType } from "../../schema/design";

const LAYOUTS: Record<LayoutType, string> = {
  lineal: "Lineal",
  l: "En L",
  u: "En U",
  paralela: "Paralela",
  isla: "Con isla",
  peninsula: "Con península",
};

const labelOf = (list: readonly { id: string; label: string }[], id: string) => list.find((x) => x.id === id)?.label ?? id;
const meters = (cm: number) => (cm / 100).toLocaleString("es-ES", { maximumFractionDigits: 2 });

/** Resumen legible del diseño para el correo y el panel: distribución, medidas de la estancia y acabados. */
export function summarizeDesign(d: KitchenDesign): string {
  const m = d.materials;
  return [
    `Distribución ${LAYOUTS[d.brief.layout].toLowerCase()}`,
    `Estancia ${meters(d.room.length)} × ${meters(d.room.width)} m, altura ${meters(d.room.height)} m`,
    `Frentes ${labelOf(FRONT_FINISHES, m.front)} (${labelOf(DOOR_STYLES, m.doorStyle).toLowerCase()}, ${labelOf(HANDLES, m.handle).toLowerCase()})`,
    `Encimera ${labelOf(COUNTERTOPS, m.countertop)}`,
    `Suelo ${labelOf(FLOORS, m.floor)}`,
    `Azulejo ${labelOf(TILES, m.tile)}`,
  ].join(" · ");
}
