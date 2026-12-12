import { describe, expect, it } from "vitest";
import { KitchenDesignSchema, type KitchenDesign } from "../schema/design";
import {
  addModule,
  addUpper,
  allowedTypes,
  allowedWidths,
  coreOf,
  isError,
  locate,
  moveModule,
  moveModuleBy,
  removeModule,
  removeUpper,
  setModuleType,
  setModuleWidth,
  setUpperType,
  setUpperWidth,
  uppersOver,
  type EditResult,
} from "../ui/editor/operations";
import { selectionBox } from "../renderer/selection";
import { sumWidths } from "../validation/geometry";
import { validateDesign } from "../validation/rules";
import { islaRequest, lRequest, linealRequest } from "./fixtures/requests";
import { clone, designFor } from "./helpers";

const lineal = () => designFor(linealRequest);
const isla = () => designFor(islaRequest);
const ofType = (d: KitchenDesign, t: string) => d.runs.flatMap((r) => r.modules).find((m) => m.type === t)!;

function ok(r: EditResult): { design: KitchenDesign; notice?: string; select?: string | null } {
  if (isError(r)) throw new Error(`Se esperaba éxito y llegó: ${r.error}`);
  return r;
}

/** Cada tramo y la isla deben cuadrar con su longitud. */
function expectSums(d: KitchenDesign) {
  for (const run of d.runs) expect(sumWidths(run.modules)).toBeCloseTo(run.end - run.start, 1);
  if (d.island) expect(sumWidths(d.island.modules)).toBeCloseTo(d.island.length, 1);
}

describe("editor manual: operaciones puras", () => {
  it("mover conserva la suma de anchos del tramo", () => {
    const d = lineal();
    const sink = ofType(d, "sink");
    const r = ok(moveModule(d, sink.id, 0));
    expectSums(r.design);
    expect(r.design.runs[0]!.end - r.design.runs[0]!.start).toBe(d.runs[0]!.end - d.runs[0]!.start);
    expect(coreOf(r.design.runs[0]!.modules)[0]!.id).toBe(sink.id);
    // Mismos módulos, solo en otro orden.
    expect(coreOf(r.design.runs[0]!.modules).map((m) => m.id).sort()).toEqual(coreOf(d.runs[0]!.modules).map((m) => m.id).sort());
  });

  it("mover una posición con los botones respeta los extremos", () => {
    const d = lineal();
    const first = coreOf(d.runs[0]!.modules)[0]!;
    expect(isError(moveModuleBy(d, first.id, -1))).toBe(true);
    const second = coreOf(d.runs[0]!.modules)[1]!;
    const r = ok(moveModuleBy(d, second.id, -1));
    expect(coreOf(r.design.runs[0]!.modules)[0]!.id).toBe(second.id);
  });

  it("cambiar a lavavajillas fija el electrodoméstico y el brief", () => {
    const req = clone(linealRequest);
    req.brief.appliances.dishwasher = false;
    const d = designFor(req);
    expect(d.brief.appliances.dishwasher).toBe(false);
    const target = d.runs[0]!.modules.find((m) => m.type === "base-drawers")!;
    const r = ok(setModuleType(d, target.id, "dishwasher"));
    const m = locate(r.design, target.id);
    expect(m && m.kind === "module" && m.module.type).toBe("dishwasher");
    expect(m && m.kind === "module" && m.module.appliance).toBe("lavavajillas-integrado");
    expect(r.design.brief.appliances.dishwasher).toBe(true);
    expectSums(r.design);
    expect(validateDesign(r.design).issues.map((i) => i.code)).not.toContain("dishwasher-count");
  });

  it("quitar el lavavajillas lo refleja en el brief", () => {
    const d = lineal();
    const dw = ofType(d, "dishwasher");
    const r = ok(setModuleType(d, dw.id, "base-doors"));
    expect(r.design.brief.appliances.dishwasher).toBe(false);
  });

  it("un horno en columna cambia el brief de horno", () => {
    const d = lineal();
    const hobOven = ofType(d, "hob-oven");
    const pantry = d.runs[0]!.modules.find((m) => m.type === "base-drawers" && m.width === 60)!;
    const withColumn = ok(setModuleType(d, pantry.id, "tall-oven")).design;
    const noUnder = ok(setModuleType(withColumn, hobOven.id, "hob")).design;
    expect(noUnder.brief.appliances.oven).toBe("column");
  });

  it("ensanchar sin hueco devuelve un error claro y no cambia nada", () => {
    const d = lineal();
    const drawers = d.runs[0]!.modules.find((m) => m.type === "base-drawers" && m.width === 60)!;
    const before = JSON.stringify(d);
    const r = setModuleWidth(d, drawers.id, 90);
    expect(isError(r)).toBe(true);
    expect(isError(r) && r.error).toMatch(/^No cabe: faltan \d+ cm en este tramo\. Reduce otro módulo\.$/);
    expect(JSON.stringify(d)).toBe(before);
  });

  it("ensanchar con un relleno libre lo absorbe", () => {
    const d = lineal();
    const doors = d.runs[0]!.modules.find((m) => m.type === "base-doors")!; // 30 cm; el relleno de 10 cm lo cubre
    const r = ok(setModuleWidth(d, doors.id, 40));
    expectSums(r.design);
    expect(r.design.runs[0]!.modules.some((m) => m.type === "filler")).toBe(false);
  });

  it("solo admite anchos de fabricación del tipo", () => {
    const d = lineal();
    const hob = ofType(d, "hob-oven");
    expect(isError(setModuleWidth(d, hob.id, 45))).toBe(true);
    expect(allowedWidths(d, "hob-oven")).toEqual([60, 80, 90]);
  });

  it("eliminar cubre el hueco y el tramo sigue cuadrando", () => {
    const d = lineal();
    const drawers = d.runs[0]!.modules.find((m) => m.type === "base-drawers" && m.width === 60)!;
    const r = ok(removeModule(d, drawers.id));
    expectSums(r.design);
    expect(locate(r.design, drawers.id)).toBeNull();
    // El hueco queda cubierto por un módulo de puertas del mismo ancho.
    expect(r.design.runs[0]!.modules.length).toBe(d.runs[0]!.modules.length);
  });

  it("añadir reparte el ancho de un mueble vecino cuando el tramo está lleno", () => {
    const d = lineal();
    const sink = ofType(d, "sink");
    const r = ok(addModule(d, sink.id, "right"));
    expectSums(r.design);
    expect(coreOf(r.design.runs[0]!.modules).length).toBe(coreOf(d.runs[0]!.modules).length + 1);
    expect(r.select).toBeTruthy();
    const loc = locate(r.design, r.select!);
    expect(loc && loc.kind === "module" && loc.module.type).toBe("base-doors");
  });

  it("añadir en un tramo sin muebles flexibles devuelve «no cabe»", () => {
    const d = lineal();
    const run = d.runs[0]!;
    run.modules = run.modules.map((m) => (m.type === "base-doors" || m.type === "base-drawers" ? { ...m, type: "dishwasher" as const, width: 60 } : m));
    const r = addModule(d, run.modules[0]!.id, "right");
    expect(isError(r)).toBe(true);
    expect(isError(r) && r.error).toMatch(/^No cabe: faltan \d+ cm/);
  });

  it("las operaciones no mutan la entrada", () => {
    const d = isla();
    const frozen = JSON.stringify(d);
    const ids = d.runs[0]!.modules.map((m) => m.id);
    const sink = ofType(d, "sink");
    const attempts: EditResult[] = [
      moveModule(d, sink.id, 0),
      moveModuleBy(d, ids[1]!, 1),
      setModuleType(d, d.runs[0]!.modules.find((m) => m.type === "base-drawers")!.id, "base-doors"),
      setModuleWidth(d, d.runs[0]!.modules.find((m) => m.type === "base-drawers")!.id, 30),
      removeModule(d, d.runs[0]!.modules.find((m) => m.type === "base-drawers")!.id),
      addModule(d, sink.id, "left"),
      removeUpper(d, d.uppers[0]!.id),
      setUpperType(d, d.uppers.find((u) => u.type === "wall-doors")!.id, "wall-open"),
    ];
    expect(attempts.some((a) => !isError(a))).toBe(true);
    expect(JSON.stringify(d)).toBe(frozen);
  });

  it("todo resultado pasa KitchenDesignSchema.parse", () => {
    for (const make of [lineal, isla, () => designFor(lRequest)]) {
      const d = make();
      for (const run of d.runs) {
        for (const m of coreOf(run.modules)) {
          const rs = [setModuleType(d, m.id, "base-drawers"), removeModule(d, m.id), moveModuleBy(d, m.id, 1), addModule(d, m.id, "left")];
          for (const r of rs) if (!isError(r)) expect(() => KitchenDesignSchema.parse(r.design)).not.toThrow();
        }
      }
    }
  });

  it("la isla no admite columnas", () => {
    const d = isla();
    const m = d.island!.modules[0]!;
    expect(allowedTypes(d, m.id)).not.toContain("tall-fridge");
    expect(isError(setModuleType(d, m.id, "tall-pantry"))).toBe(true);
    const r = ok(setModuleType(d, m.id, "sink"));
    expectSums(r.design);
  });

  it("mover el fregadero lejos de la toma de agua genera el aviso correspondiente", () => {
    const d = isla();
    expect(validateDesign(d).issues.map((i) => i.code)).not.toContain("sink-water");
    const sink = ofType(d, "sink");
    const r = ok(moveModule(d, sink.id, 0));
    const codes = r.design.issues.map((i) => i.code);
    expect(codes).toContain("sink-water");
    expect(r.design.issues.find((i) => i.code === "sink-water")?.severity).toBe("warning");
    expect(validateDesign(r.design).issues.map((i) => i.code)).toContain("sink-water");
  });

  it("los altos alineados siguen al módulo y la campana a la placa", () => {
    const d = lineal();
    const hobOven = ofType(d, "hob-oven");
    const hood = d.uppers.find((u) => u.type === "hood")!;
    expect(hood.offset + hood.width / 2).toBeCloseTo(70, 0);
    const r = ok(moveModule(d, hobOven.id, 3));
    const run = r.design.runs[0]!;
    let cursor = run.start;
    let center = 0;
    for (const m of run.modules) {
      if (m.id === hobOven.id) center = cursor + m.width / 2;
      cursor += m.width;
    }
    const newHood = r.design.uppers.find((u) => u.type === "hood")!;
    expect(newHood.offset + newHood.width / 2).toBeCloseTo(center, 0);
  });
});

describe("editor manual: altos", () => {
  it("quita y vuelve a poner un alto sobre un módulo", () => {
    const d = lineal();
    const doors = d.runs[0]!.modules.find((m) => m.type === "base-doors")!;
    const up = uppersOver(d, doors.id);
    expect(up.length).toBe(1);
    const removed = ok(removeUpper(d, up[0]!.id)).design;
    expect(uppersOver(removed, doors.id).length).toBe(0);
    const added = ok(addUpper(removed, doors.id, "wall-open")).design;
    const back = uppersOver(added, doors.id)[0]!;
    expect(back.type).toBe("wall-open");
    expect(back.doors).toBe(0);
  });

  it("el microondas en alto actualiza el brief", () => {
    const req = clone(linealRequest);
    req.brief.appliances.microwave = "none";
    const d = designFor(req);
    const free = d.runs[0]!.modules.find((m) => m.type === "base-doors" && uppersOver(d, m.id).length === 0 && m.width >= 30);
    const target = free ?? d.runs[0]!.modules.find((m) => m.type === "base-drawers")!;
    const prepared = uppersOver(d, target.id).length ? ok(removeUpper(d, uppersOver(d, target.id)[0]!.id)).design : d;
    const r = ok(addUpper(prepared, target.id, "wall-microwave"));
    expect(r.design.brief.appliances.microwave).toBe("upper");
  });

  it("no pone altos bajo una ventana ni sobre columnas", () => {
    const d = lineal();
    const sink = ofType(d, "sink");
    // El fregadero queda bajo la ventana: sin alto y sin poder añadirlo.
    expect(isError(addUpper(d, sink.id, "wall-doors"))).toBe(true);
    const fridge = ofType(d, "tall-fridge");
    expect(isError(addUpper(d, fridge.id, "wall-doors"))).toBe(true);
    const hob = ofType(d, "hob-oven");
    expect(isError(addUpper(d, hob.id, "wall-doors"))).toBe(true);
  });

  it("cambia tipo y ancho de un alto", () => {
    const d = lineal();
    const up = d.uppers.find((u) => u.type === "wall-doors")!;
    expect(ok(setUpperType(d, up.id, "wall-open")).design.uppers.find((u) => u.id === up.id)!.type).toBe("wall-open");
    const wider = setUpperWidth(d, up.id, 120);
    expect(isError(wider)).toBe(true);
    const hood = d.uppers.find((u) => u.type === "hood")!;
    expect(isError(setUpperWidth(d, hood.id, 60))).toBe(true);
  });
});

describe("selección en 3D", () => {
  it("calcula la caja de un módulo, un alto y un módulo de isla", () => {
    const d = isla();
    const sink = ofType(d, "sink");
    const box = selectionBox(d, sink.id)!;
    expect(box.x1 - box.x0).toBeCloseTo(sink.width, 0);
    expect(box.y1).toBeCloseTo(sink.height + d.standards.worktopThickness, 0);
    const up = d.uppers[1]!;
    expect(selectionBox(d, up.id)!.y0).toBeGreaterThan(100);
    expect(selectionBox(d, d.island!.modules[0]!.id)).not.toBeNull();
    expect(selectionBox(d, "no-existe")).toBeNull();
  });
});

describe("avisos en vivo", () => {
  it("identifica el módulo al que se refiere un aviso", async () => {
    const { issueTarget } = await import("../ui/editor/issues");
    const d = isla();
    const sink = ofType(d, "sink");
    const moved = ok(moveModule(d, sink.id, 0)).design;
    const water = moved.issues.find((i) => i.code === "sink-water")!;
    expect(issueTarget(moved, water)).toBe(sink.id);
    const dwSink = moved.issues.find((i) => i.code === "dishwasher-sink");
    if (dwSink) expect(issueTarget(moved, dwSink)).toBe(ofType(moved, "dishwasher").id);
    expect(issueTarget(moved, { code: "aisle", severity: "error", message: "Pasillo entre la isla y la pared A (fondo): 80 cm." })).toBeNull();
  });
});

describe("planta ajustada al ancho", () => {
  it("en pantallas estrechas simplifica las cotas y sube el tamaño de letra", async () => {
    const { floorPlanSvg } = await import("../ui/components/floorPlan");
    const d = lineal();
    const wide = floorPlanSvg(d, { fitWidth: 1000 });
    const narrow = floorPlanSvg(d, { fitWidth: 340 });
    expect(wide).not.toContain("data-reduced");
    expect(wide).toContain("fp-dim--room");
    expect(narrow).toContain('data-reduced="true"');
    expect(narrow).not.toContain("fp-dim--room");
    const fs = (svg: string) => Number(/class="fp-mod-label" font-size="([\d.]+)"/.exec(svg)?.[1]);
    expect(fs(narrow)).toBeGreaterThan(fs(wide));
    // Ambas conservan los identificadores para la edición.
    expect(narrow).toContain("data-module-id");
  });
});
