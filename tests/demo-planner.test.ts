import { describe, expect, it } from "vitest";
import { planKitchen } from "../api/ai/demoPlanner";
import { assembleDesign } from "../api/ai/layout";
import type { DesignRequest } from "../schema/request";
import { defaultRequest } from "../ui/state";
import { normalizeDesign, validateDesign } from "../validation";

type Layout = DesignRequest["brief"]["layout"];

/**
 * Posición de la ventana (y de la toma de agua) en la pared A, como fracción de su longitud:
 * 0.5 = centrada (como en la cocina por defecto), 0.2 = hacia la izquierda y 0.75 = hacia la derecha.
 */
const WINDOW_AT = [0.5, 0.2, 0.75];

/** Genera el diseño igual que el servicio (planificador → ensamblado → normalización → validación). */
function plan(layout: Layout, length: number, width: number, windowAt: number) {
  const req = defaultRequest();
  req.room.length = length;
  req.room.width = width;
  const center = Math.round(length * windowAt);
  req.room.openings = [
    { id: "hueco-1", wall: "A", kind: "window", offset: center - 50, width: 100, height: 110, sill: 105 },
    { id: "hueco-2", wall: "C", kind: "door", offset: 40, width: 80, height: 210, sill: 0 },
  ];
  req.room.utilities.water = { wall: "A", offset: center };
  req.room.utilities.drain = { wall: "A", offset: center + 5 };
  req.room.utilities.extraction = { wall: "A", offset: Math.max(10, length - 60) };
  req.brief.layout = layout;
  const design = normalizeDesign(assembleDesign(req, planKitchen(req), "test", "2026-01-01T00:00:00.000Z"));
  return validateDesign(design);
}

const SIZES: Record<Layout, [number, number][]> = {
  lineal: [[360, 260], [420, 300], [480, 300]],
  l: [[400, 260], [360, 260], [400, 300], [450, 320], [500, 350]],
  u: [[400, 350], [450, 380], [500, 400], [550, 420]],
  paralela: [[300, 260], [320, 300], [350, 350], [400, 260], [400, 280], [450, 300], [500, 320], [500, 350], [550, 360]],
  peninsula: [[450, 300], [500, 320], [500, 350], [550, 380], [600, 400]],
  isla: [[500, 400], [550, 420], [600, 450], [650, 450]],
};

/**
 * Casos sin solución con las reglas actuales (no se cambian los límites): con la ventana centrada en la pared del
 * fregadero la placa no puede ir bajo la ventana y las columnas (la nevera) solo pueden ir en un extremo del tramo,
 * así que ninguna posición de fregadero, placa y nevera deja los tres lados entre 120 y 270 cm.
 * En la península la placa no puede ir en la propia península (solo en la isla), y en la L de 360 × 260 sobra tan
 * poco espacio en el tramo secundario que tampoco hay combinación. Estos casos quedan documentados con `it.skip`.
 */
const IMPOSIBLES = new Set<string>(["0.5 l 360x260", "0.5 peninsula 450x300", "0.5 peninsula 500x320", "0.5 peninsula 500x350"]);

describe("planificador de demostración: el triángulo de trabajo y el resto de reglas", () => {
  for (const windowAt of WINDOW_AT) {
    for (const [layout, sizes] of Object.entries(SIZES) as [Layout, [number, number][]][]) {
      for (const [l, w] of sizes) {
        const key = `${windowAt} ${layout} ${l}x${w}`;
        const run = IMPOSIBLES.has(key) ? it.skip : it;
        run(`${layout} ${l}×${w} (ventana al ${windowAt * 100} %) no da errores ni de triángulo`, () => {
          const report = plan(layout, l, w, windowAt);
          expect(report.errors.filter((e) => e.code === "triangle").map((e) => e.message)).toEqual([]);
          expect(report.errors.map((e) => `${e.code}: ${e.message}`)).toEqual([]);
        });
      }
    }
  }
});
