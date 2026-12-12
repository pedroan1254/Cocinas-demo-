import type { KitchenDesign } from "../schema/design";
import {
  islandCabinetRect,
  islandLongAxis,
  islandModuleOrigin,
  moduleDepth,
  placeModules,
  runModules,
  toWorld,
  upperBottom,
  wallFrame,
  type Rect,
} from "../validation/geometry";

/** Caja (cm) de un módulo o alto para resaltarlo en la vista 3D. Función pura. */
export interface SelectionBox extends Rect {
  y0: number;
  y1: number;
}

export function selectionBox(d: KitchenDesign, id: string): SelectionBox | null {
  const s = d.standards;
  const fridge = d.brief.appliances.fridge;
  for (const run of d.runs) {
    const pm = runModules(run).find((p) => p.module.id === id);
    if (!pm) continue;
    const f = wallFrame(d.room, run.wall);
    const a = toWorld(f, pm.start, 0);
    const b = toWorld(f, pm.end, moduleDepth(pm.module, s, fridge));
    return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z), y0: 0, y1: pm.module.height + s.worktopThickness };
  }
  if (d.island) {
    const pm = placeModules(d.island.modules, islandModuleOrigin(d.island)).find((p) => p.module.id === id);
    if (pm) {
      const cab = islandCabinetRect(d.island);
      const along = islandLongAxis(d.island) === "x";
      const r: Rect = along ? { x0: pm.start, x1: pm.end, z0: cab.z0, z1: cab.z1 } : { x0: cab.x0, x1: cab.x1, z0: pm.start, z1: pm.end };
      return { ...r, y0: 0, y1: pm.module.height + s.worktopThickness };
    }
  }
  const u = d.uppers.find((x) => x.id === id);
  if (u) {
    const f = wallFrame(d.room, u.wall);
    const depth = u.type === "hood" ? Math.max(50, s.upperDepth) : s.upperDepth;
    const a = toWorld(f, u.offset, 0);
    const b = toWorld(f, u.offset + u.width, depth);
    const y0 = upperBottom(s);
    return {
      x0: Math.min(a.x, b.x),
      x1: Math.max(a.x, b.x),
      z0: Math.min(a.z, b.z),
      z1: Math.max(a.z, b.z),
      y0,
      y1: u.type === "hood" ? d.room.height : y0 + s.upperHeight,
    };
  }
  return null;
}
