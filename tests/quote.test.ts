import { describe, expect, it } from "vitest";
import { PRICING } from "../config/pricing";
import { isTall, type KitchenDesign } from "../schema/design";
import { buildCutList, estimateQuote, formatCm, formatEuros } from "../quote";
import { sampleRequests } from "./fixtures/requests";
import { clone, designFor } from "./helpers";

const designs = Object.entries(sampleRequests).map(([name, req]) => [name, designFor(req)] as const);

const nonFiller = (d: KitchenDesign) => [...d.runs.flatMap((r) => r.modules), ...(d.island?.modules ?? [])].filter((m) => m.type !== "filler");

describe.each(designs)("presupuesto: cocina %s", (_name, design) => {
  const cut = buildCutList(design);
  const quote = estimateQuote(design, cut);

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

  it("total = subtotal + IVA y la horquilla lo contiene", () => {
    expect(quote.total).toBe(quote.subtotal + quote.vat);
    expect(quote.subtotal).toBe(quote.lines.reduce((a, l) => a + l.amount, 0));
    expect(quote.rangeMin).toBeLessThanOrEqual(quote.total);
    expect(quote.rangeMax).toBeGreaterThanOrEqual(quote.total);
    expect(quote.rangeMin % 10).toBe(0);
    expect(quote.rangeMax % 10).toBe(0);
    expect(quote.vatRate).toBe(0.21);
    expect(quote.currency).toBe("EUR");
  });

  it("los importes son enteros y positivos", () => {
    expect(quote.lines.length).toBeGreaterThan(3);
    for (const l of quote.lines) {
      expect(Number.isInteger(l.amount)).toBe(true);
      expect(l.amount).toBeGreaterThan(0);
    }
    for (const n of [quote.subtotal, quote.vat, quote.total, quote.rangeMin, quote.rangeMax]) expect(Number.isInteger(n)).toBe(true);
  });

  it("un acabado de frente más caro sube el total", () => {
    const pricey = clone(design);
    pricey.materials.front = "nogal";
    const cheap = clone(design);
    cheap.materials.front = "blanco-roto";
    expect(estimateQuote(pricey).total).toBeGreaterThan(estimateQuote(cheap).total);
  });

  it("una encimera más cara sube el total", () => {
    const a = clone(design);
    a.materials.countertop = "marmol-calacatta";
    const b = clone(design);
    b.materials.countertop = "cuarzo-blanco";
    expect(estimateQuote(a).total).toBeGreaterThan(estimateQuote(b).total);
  });

  it("budgetFit refleja el presupuesto indicado por el cliente", () => {
    const low = clone(design);
    low.brief.budget = "hasta-6000";
    const high = clone(design);
    high.brief.budget = "mas-25000";
    const lowFit = estimateQuote(low).budgetFit;
    const highFit = estimateQuote(high).budgetFit;
    expect(highFit).toBe("below");
    expect(lowFit === "within" || lowFit === "above").toBe(true);
    if (quote.total > 6000) expect(lowFit).toBe("above");
    expect(quote.budgetFit).not.toBeNull();
  });
});

describe("presupuesto: casos concretos", () => {
  it("la cocina con isla incluye partida de isla y pieza de encimera propia", () => {
    const d = designFor(sampleRequests.isla);
    const q = estimateQuote(d);
    expect(q.lines.some((l) => l.id === "isla")).toBe(true);
    expect(buildCutList(d).countertops.some((c) => c.zone === "Isla" || c.zone === "Península")).toBe(true);
  });

  it("la cocina lineal no tiene partida de isla", () => {
    const q = estimateQuote(designFor(sampleRequests.lineal));
    expect(q.lines.some((l) => l.id === "isla")).toBe(false);
  });

  it("el diseño vacío no rompe y no suma importes", () => {
    const d = clone(designFor(sampleRequests.lineal));
    d.runs = [];
    d.uppers = [];
    d.island = null;
    d.lighting = { pendants: 0, underCabinetLed: false, spots: 0 };
    const q = estimateQuote(d);
    expect(q.total).toBe(0);
    expect(q.lines).toHaveLength(0);
  });

  it("los precios vienen de la configuración (cambiar la tarifa cambia el total)", () => {
    const d = designFor(sampleRequests.lineal);
    const base = estimateQuote(d).total;
    const caro = estimateQuote(d, undefined, { ...PRICING, transport: PRICING.transport + 1000 }).total;
    expect(caro).toBeGreaterThan(base);
  });

  it("los formatos son los españoles", () => {
    expect(formatEuros(12345)).toBe("12.345 €");
    expect(formatEuros(1234)).toBe("1.234 €");
    expect(formatCm(62.5)).toBe("62,5 cm");
  });
});
