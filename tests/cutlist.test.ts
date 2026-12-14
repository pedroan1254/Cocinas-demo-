import { describe, expect, it } from "vitest";
import { isTall, type KitchenDesign } from "../schema/design";
import { buildCutList, formatCm } from "../quote";
import { sampleRequests } from "./fixtures/requests";
import { clone, designFor } from "./helpers";

const designs = Object.entries(sampleRequests).map(([name, req]) => [name, designFor(req)] as const);

const nonFiller = (d: KitchenDesign) => [...d.runs.flatMap((r) => r.modules), ...(d.island?.modules ?? [])].filter((m) => m.type !== "filler");

describe.each(designs)("despiece: cocina %s", (_name, design) => {
  const cut = buildCutList(design);

  it("el despiece tiene un item por mueble (sin rellenos) y referencias únicas", () => {
    expect(cut.items.length).toBe(nonFiller(design).length + design.uppers.length);
    const refs = cut.items.map((i) => i.ref);
    expect(new Set(refs).size).toBe(refs.length);
    expect(new Set(cut.items.map((i) => i.id)).size).toBe(cut.items.length);
    for (const i of cut.items) {
      expect(i.ref).toMatch(/^[BACI]\d+$/);
      expect(i.width).toBeGreaterThan(0);
      expect(i.height).toBeGreaterThan(0);
      expect(i.depth).toBeGreaterThan(0);
    }
  });

  it("las categorías cuadran con el diseño", () => {
    const count = (c: string) => cut.items.filter((i) => i.category === c).length;
    expect(count("columna")).toBe(design.runs.flatMap((r) => r.modules).filter((m) => isTall(m.type)).length);
    expect(count("alto")).toBe(design.uppers.length);
    expect(count("isla")).toBe((design.island?.modules ?? []).filter((m) => m.type !== "filler").length);
  });

  it("la longitud de encimera coincide con los tramos sin columnas", () => {
    const runCm = design.runs.reduce((a, r) => a + r.modules.filter((m) => !isTall(m.type)).reduce((x, m) => x + m.width, 0), 0);
    const pieceCm = cut.countertops.filter((c) => c.zone.startsWith("Pared")).reduce((a, c) => a + c.length, 0);
    expect(pieceCm).toBeCloseTo(runCm, 5);
    if (design.island) {
      const isl = cut.countertops.find((c) => c.zone === "Isla" || c.zone === "Península");
      expect(isl?.length).toBe(design.island.length);
    }
  });
});

describe("despiece: casos concretos", () => {
  it("la cocina con isla tiene pieza de encimera propia", () => {
    const d = designFor(sampleRequests.isla);
    expect(buildCutList(d).countertops.some((c) => c.zone === "Isla" || c.zone === "Península")).toBe(true);
  });

  it("la cocina lineal no tiene pieza de isla", () => {
    expect(buildCutList(designFor(sampleRequests.lineal)).countertops.some((c) => c.zone === "Isla")).toBe(false);
  });

  it("el diseño vacío no rompe y no tiene muebles", () => {
    const d = clone(designFor(sampleRequests.lineal));
    d.runs = [];
    d.uppers = [];
    d.island = null;
    d.lighting = { pendants: 0, underCabinetLed: false, spots: 0 };
    const c = buildCutList(d);
    expect(c.items).toHaveLength(0);
    expect(c.plinthLength).toBe(0);
  });

  it("los formatos son los españoles", () => {
    expect(formatCm(62.5)).toBe("62,5\u00a0cm");
  });
});
