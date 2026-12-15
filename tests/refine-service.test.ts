import { describe, expect, it } from "vitest";
import { interpretRefine } from "../api/ai/demoRefine";
import { createDemoModel, emptyUsage, type LayoutModel, type RefineProposal } from "../api/ai/model";
import { noChangeMessage, newErrors, runRefine } from "../api/ai/refineService";
import type { KitchenDesign } from "../schema/design";
import type { DesignRequest } from "../schema/request";
import { validateDesign } from "../validation";
import { designFor } from "./helpers";
import { lRequest } from "./fixtures/requests";

const reqOf = (d: KitchenDesign): DesignRequest => ({ room: d.room, standards: d.standards, brief: d.brief, materials: d.materials });

/** Diseño con un error previo: la columna de horno movida al medio del tramo A. */
function withPreviousError(): KitchenDesign {
  const d = structuredClone(designFor(lRequest));
  const mods = d.runs[0]!.modules;
  const [tall] = mods.splice(1, 1);
  mods.splice(3, 0, tall!);
  return d;
}

/** Propuesta de diseño completo a partir de un diseño dado y unos acabados. */
const layoutProposal = (d: KitchenDesign, materials = d.materials): RefineProposal => ({
  kind: "layout",
  input: { runs: d.runs, uppers: d.uppers, island: d.island, lighting: d.lighting, notes: d.notes, reply: "Hecho.", brief: { layout: d.brief.layout, appliances: d.brief.appliances }, materials },
  reply: "Hecho.",
  usage: emptyUsage(),
});

function scripted(proposals: RefineProposal[]) {
  const rejected: string[][] = [];
  let i = 0;
  const model: LayoutModel = {
    kind: "test",
    open: () => {
      throw new Error("no se usa");
    },
    openRefine: () => ({
      async propose() {
        return proposals[Math.min(i++, proposals.length - 1)]!;
      },
      reject(errors) {
        rejected.push(errors);
      },
    }),
  };
  return { model, rejected };
}

const ctx = (design: KitchenDesign, message: string) => ({ design, message, history: [] });

describe("runRefine con un diseño de partida que ya tenía errores", () => {
  const original = withPreviousError();

  it("el diseño de prueba tiene errores previos", () => {
    expect(validateDesign(original).errors.length).toBeGreaterThan(0);
  });

  it("acepta un cambio de encimera que no empeora el diseño", async () => {
    const { model, rejected } = scripted([layoutProposal(original, { ...original.materials, countertop: "terrazo" })]);
    const out = await runRefine(reqOf(original), ctx(original, "encimera de terrazo"), model, { maxRetries: 2 });
    expect(out.changed).toBe(true);
    expect(out.design.materials.countertop).toBe("terrazo");
    expect(out.attempts).toBe(1);
    expect(rejected).toHaveLength(0);
  });

  it("rechaza una propuesta con un error nuevo y el reintento solo lleva el error nuevo", async () => {
    const worse = structuredClone(original);
    const run = worse.runs[1]!;
    const fridge = run.modules.findIndex((m) => m.type === "tall-fridge");
    const [t] = run.modules.splice(fridge, 1);
    run.modules.splice(2, 0, t!);
    const fresh = newErrors(validateDesign(original), validateDesign(worse));
    expect(fresh.length).toBeGreaterThan(0);

    const good = layoutProposal(original, { ...original.materials, countertop: "granito-negro" });
    const { model, rejected } = scripted([layoutProposal(worse), good]);
    const out = await runRefine(reqOf(original), ctx(original, "encimera negra"), model, { maxRetries: 2 });
    expect(rejected).toHaveLength(1);
    const msg = rejected[0]!.join("\n");
    expect(msg).toMatch(/no son culpa de este cambio/);
    expect(msg).toContain(fresh[0]!.message);
    // No se devuelven los errores que ya existían.
    for (const e of validateDesign(original).errors) if (!fresh.some((f) => f.code === e.code && f.target === e.target)) expect(msg).not.toContain(e.message);
    expect(out.changed).toBe(true);
    expect(out.design.materials.countertop).toBe("granito-negro");
  });

  it("si ninguna propuesta evita errores nuevos conserva el original y explica la regla", async () => {
    const worse = structuredClone(original);
    const run = worse.runs[1]!;
    const fridge = run.modules.findIndex((m) => m.type === "tall-fridge");
    const [t] = run.modules.splice(fridge, 1);
    run.modules.splice(2, 0, t!);
    const { model } = scripted([layoutProposal(worse)]);
    const out = await runRefine(reqOf(original), ctx(original, "mueve la nevera"), model, { maxRetries: 1 });
    expect(out.changed).toBe(false);
    expect(out.design).toEqual(original);
    expect(out.reply).toMatch(/^No he podido aplicar ese cambio: /);
    expect(out.reply).not.toMatch(/\[regla|tall-|rules:/);
  });

  it("«ponme la encimera blanca» con encimera negra y un error previo se aplica de punta a punta", async () => {
    const black = { ...original, materials: { ...original.materials, countertop: "granito-negro" as const } };
    const out = await runRefine(reqOf(black), ctx(black, "ponme la encimera blanca"), createDemoModel(0), { maxRetries: 2 });
    expect(out.changed).toBe(true);
    expect(out.design.materials.countertop).toBe("cuarzo-blanco");
    expect(out.reply).not.toMatch(/No he podido/);
  });
});

describe("noChangeMessage", () => {
  it("usa una sola regla en lenguaje del cliente, sin códigos", () => {
    const msg = noChangeMessage([
      { code: "tall-position", severity: "error", message: "Pared del fondo: la columna corta la encimera.", target: "A2" },
      { code: "x", severity: "error", message: "Otra regla." },
    ]);
    expect(msg).toBe("No he podido aplicar ese cambio: Pared del fondo: la columna corta la encimera. Prueba a pedirlo de otra forma.");
  });
  it("sin errores usa el mensaje genérico", () => {
    expect(noChangeMessage([])).toMatch(/No he podido aplicar ese cambio/);
  });
});

describe("demoRefine: claro, oscuro y sinónimos", () => {
  const design = designFor(lRequest);
  const run = (message: string, d = design) => {
    const p = interpretRefine(reqOf(d), ctx(d, message));
    return p.kind === "layout" ? ((p.input as { materials: DesignRequest["materials"] }).materials) : p.kind === "answer" ? p.reply : null;
  };

  it("más claro / más oscuro eligen el extremo del catálogo", () => {
    expect(run("frentes más oscuros")).toMatchObject({ front: "azul-noche" });
    expect(run("la encimera más oscura")).toMatchObject({ countertop: "granito-negro" });
    expect(run("encimera más clara", { ...design, materials: { ...design.materials, countertop: "granito-negro" } } as KitchenDesign)).toMatchObject({ countertop: "marmol-calacatta" });
    expect(run("suelo más oscuro")).toMatchObject({ floor: "roble-oscuro" });
    expect(run("los frentes más claros", { ...design, materials: { ...design.materials, front: "nogal" } } as KitchenDesign)).toMatchObject({ front: "blanco-roto" });
  });

  it("avisa si ya es el extremo", () => {
    const d = { ...design, materials: { ...design.materials, countertop: "granito-negro" } } as KitchenDesign;
    expect(run("encimera más oscura", d)).toMatch(/ya tiene el acabado más oscuro/);
  });

  it("entiende sinónimos de color", () => {
    const dark = { ...design, materials: { ...design.materials, countertop: "granito-negro", front: "nogal" } } as KitchenDesign;
    expect(run("encimera hueso", dark)).toMatchObject({ countertop: "cuarzo-blanco" });
    expect(run("frentes nieve", dark)).toMatchObject({ front: "blanco-roto" });
    expect(run("encimera porcelana", dark)).toMatchObject({ countertop: "cuarzo-blanco" });
    expect(run("frentes crudo", dark)).toMatchObject({ front: "blanco-roto" });
    expect(run("encimera antracita")).toMatchObject({ countertop: "granito-negro" });
    expect(run("frentes carbón")).toMatchObject({ front: "gris-grafito" });
    expect(run("frentes de madera natural")).toMatchObject({ front: "roble-natural" });
  });

  it("el texto de ayuda propone ejemplos que funcionan", () => {
    const help = run("haz el frente brillante") as string;
    expect(help).toMatch(/Todavía no sé hacer ese ajuste/);
    expect(help).toContain("ponme la encimera blanca");
    expect(run("ponme la encimera blanca", { ...design, materials: { ...design.materials, countertop: "granito-negro" } } as KitchenDesign)).toMatchObject({ countertop: "cuarzo-blanco" });
  });
});
