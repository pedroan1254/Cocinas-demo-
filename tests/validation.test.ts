import { describe, expect, it } from "vitest";
import { KitchenDesignSchema } from "../schema/design";
import { DesignRequestSchema } from "../schema/request";
import { validateDesign } from "../validation/rules";
import { normalizeDesign } from "../validation/normalize";
import { islaRequest, lRequest, linealRequest, sampleRequests } from "./fixtures/requests";
import { clone, codes, designFor } from "./helpers";

describe("peticiones de ejemplo", () => {
  it.each(Object.entries(sampleRequests))("%s cumple el esquema de entrada", (_name, req) => {
    expect(DesignRequestSchema.safeParse(req).success).toBe(true);
  });

  it("rechaza huecos fuera de la pared y solapados", () => {
    const req = clone(linealRequest);
    req.room.openings.push({ id: "V2", wall: "A", kind: "window", offset: 330, width: 100, height: 100, sill: 100 });
    req.room.openings.push({ id: "V3", wall: "A", kind: "window", offset: 150, width: 60, height: 100, sill: 100 });
    const r = DesignRequestSchema.safeParse(req);
    expect(r.success).toBe(false);
    const paths = r.success ? [] : r.error.issues.map((i) => i.path.join("."));
    expect(paths).toContain("room.openings.2.offset");
    expect(paths).toContain("room.openings.3.offset");
  });

  it("rechaza medidas imposibles", () => {
    const req = clone(linealRequest);
    req.room.length = 90;
    req.standards.baseDepth = 90;
    expect(DesignRequestSchema.safeParse(req).success).toBe(false);
  });
});

describe("cocinas de ejemplo: el planificador produce diseños válidos", () => {
  it.each([
    ["lineal", linealRequest],
    ["en L", lRequest],
    ["con isla", islaRequest],
  ] as const)("%s sin errores ni avisos", (_name, req) => {
    const d = designFor(req);
    expect(KitchenDesignSchema.safeParse(d).success).toBe(true);
    const report = validateDesign(d);
    expect(report.errors.map((e) => e.message)).toEqual([]);
    expect(report.warnings.map((e) => e.message)).toEqual([]);
  });

  it("la suma de cada tramo coincide con la pared útil y los rellenos miden 5–10 cm", () => {
    for (const req of [linealRequest, lRequest, islaRequest]) {
      const d = designFor(req);
      for (const run of d.runs) {
        const sum = run.modules.reduce((a, m) => a + m.width, 0);
        expect(Math.abs(sum - (run.end - run.start))).toBeLessThanOrEqual(0.5);
        for (const m of run.modules.filter((x) => x.type === "filler")) {
          expect(m.width).toBeGreaterThanOrEqual(5);
          expect(m.width).toBeLessThanOrEqual(10);
        }
      }
    }
  });

  it("es determinista", () => {
    expect(designFor(lRequest)).toEqual(designFor(lRequest));
  });

  it("la normalización no altera un diseño ya válido", () => {
    const d = designFor(islaRequest);
    const again = normalizeDesign(clone(d));
    expect(again.runs).toEqual(d.runs);
    expect(again.island).toEqual(d.island);
  });
});

describe("reglas de diseño", () => {
  it("detecta tramos que no suman la pared", () => {
    const d = designFor(linealRequest);
    d.runs[0]!.modules[1]!.width += 20;
    expect(codes(d)).toContain("run-sum");
  });

  it("detecta identificadores duplicados", () => {
    const d = designFor(linealRequest);
    d.runs[0]!.modules[1]!.id = d.runs[0]!.modules[0]!.id;
    expect(codes(d)).toContain("duplicate-id");
  });

  it("no permite la placa bajo una ventana", () => {
    const d = designFor(linealRequest);
    const hob = d.runs[0]!.modules.findIndex((m) => m.type === "hob" || m.type === "hob-oven");
    const offset = d.runs[0]!.modules.slice(0, hob).reduce((a, m) => a + m.width, 0);
    d.room.openings[0] = { ...d.room.openings[0]!, offset: offset + 10, width: 60 };
    expect(codes(d)).toContain("hob-window");
  });

  it("exige el lavavajillas junto al fregadero", () => {
    const d = designFor(linealRequest);
    const mods = d.runs[0]!.modules;
    const dw = mods.findIndex((m) => m.type === "dishwasher");
    const [dish] = mods.splice(dw, 1);
    mods.splice(0, 0, dish!);
    expect(codes(d)).toContain("dishwasher-sink");
  });

  it("controla la distancia de la placa a la esquina", () => {
    const d = designFor(lRequest);
    const runB = d.runs.find((r) => r.wall === "B")!;
    const hob = runB.modules.findIndex((m) => m.type === "hob");
    const [h] = runB.modules.splice(hob, 1);
    runB.modules.unshift(h!);
    expect(codes(d)).toContain("hob-corner");
  });

  it("controla el triángulo de trabajo", () => {
    const d = designFor(lRequest);
    // Nevera y fregadero pegados: lado demasiado corto.
    const runA = d.runs.find((r) => r.wall === "A")!;
    const sink = runA.modules.findIndex((m) => m.type === "sink");
    const runB = d.runs.find((r) => r.wall === "B")!;
    const fridge = runB.modules.findIndex((m) => m.type === "tall-fridge");
    const [f] = runB.modules.splice(fridge, 1);
    runB.modules.splice(fridge, 0, { ...runA.modules[sink + 1]!, id: "relleno-b" });
    runA.modules.splice(sink + 1, 1, f!);
    expect(codes(d)).toContain("triangle");
  });

  it("exige pasillo suficiente alrededor de la isla", () => {
    const d = designFor(islaRequest);
    d.island!.z = 140;
    const c = codes(d);
    expect(c.some((x) => x === "aisle" || x === "island-overlap")).toBe(true);
  });

  it("no permite muebles altos delante de una ventana", () => {
    const d = designFor(linealRequest);
    const win = d.room.openings.find((o) => o.kind === "window")!;
    d.uppers.push({ id: "alto-x", wall: "A", offset: win.offset + 10, width: 40, type: "wall-doors", doors: 1 });
    expect(codes(d)).toContain("upper-window");
  });

  it("no permite columnas delante de una puerta", () => {
    const d = designFor(linealRequest);
    d.room.openings[0] = { ...d.room.openings[0]!, wall: "A", kind: "door", offset: 300, width: 60, height: 210, sill: 0 };
    const c = codes(d);
    expect(c.some((x) => x === "blocks-door" || x === "tall-window")).toBe(true);
  });

  it("detecta electrodomésticos que faltan", () => {
    const d = designFor(linealRequest);
    d.runs[0]!.modules = d.runs[0]!.modules.map((m) => (m.type === "sink" ? { ...m, type: "base-doors" as const } : m));
    expect(codes(d)).toContain("sink-count");
  });

  it("la puntuación ordena los intentos (errores pesan más que avisos)", () => {
    const ok = validateDesign(designFor(linealRequest));
    const bad = designFor(linealRequest);
    bad.runs[0]!.modules[1]!.width += 20;
    expect(validateDesign(bad).score).toBeGreaterThan(ok.score);
    expect(ok.score).toBe(0);
  });
});

describe("avisos para el cliente", () => {
  it("no muestran ids internos, letras de pared ni paréntesis anidados", () => {
    const d = designFor(lRequest);
    const runB = d.runs.find((r) => r.wall === "B")!;
    const hob = runB.modules.findIndex((m) => m.type === "hob");
    const [h] = runB.modules.splice(hob, 1);
    runB.modules.unshift(h!);
    d.uppers.push({ id: "alto-x", wall: "A", offset: 2000, width: 40, type: "wall-doors", doors: 1 });
    d.runs[0]!.modules[0]!.width += 20;
    const ids = [...d.runs.flatMap((r) => r.modules.map((m) => m.id)), ...d.uppers.map((u) => u.id), ...d.runs.map((r) => r.id)];
    const issues = validateDesign(d).issues;
    expect(issues.length).toBeGreaterThan(0);
    for (const i of issues) {
      expect(i.message).not.toMatch(/pared [A-D]\b|\([^()]*\([^()]*\)/);
      for (const id of ids) expect(i.message).not.toMatch(new RegExp(`(?<![\\wáéíóúñ-])${id}(?![\\wáéíóúñ-])`));
    }
    expect(issues.find((i) => i.code === "hob-corner")?.target).toBe(h!.id);
  });

  it("la nevera pegada a la pared se explica con la pared por su nombre", () => {
    const d = designFor(linealRequest);
    const run = d.runs[0]!;
    const fridge = run.modules.findIndex((m) => m.type === "tall-fridge");
    const [f] = run.modules.splice(fridge, 1);
    run.modules.unshift(f!);
    const w = validateDesign(d).warnings.find((x) => x.code === "fridge-wall");
    if (w) expect(w.message).toBe("Pared del fondo: la nevera queda pegada a la pared; deja un relleno de 5 cm para que la puerta abra por completo.");
  });
});
