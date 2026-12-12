import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { planKitchen } from "../api/ai/demoPlanner";
import { createDemoModel, emptyUsage, type LayoutModel } from "../api/ai/model";
import { KitchenDesignSchema } from "../schema/design";
import { designFor } from "./helpers";
import { assembleDesign } from "../api/ai/layout";
import { normalizeDesign, validateDesign } from "../validation";
import { islaRequest, linealRequest, lRequest } from "./fixtures/requests";
import { assertNoLeaks, loginAsTenant, startServer, type TestServer } from "./server";

/** Cocina en L de 360 × 260 cm. */
const small = structuredClone(lRequest);
small.room.length = 360;
small.room.width = 260;
small.room.openings = [
  { id: "V1", wall: "A", kind: "window", offset: 120, width: 100, height: 110, sill: 105 },
  { id: "P1", wall: "C", kind: "door", offset: 40, width: 80, height: 210, sill: 0 },
];
small.room.utilities = { water: { wall: "A", offset: 170 }, drain: { wall: "A", offset: 175 }, extraction: { wall: "A", offset: 300 } };
const design = designFor(small);

describe("POST /api/variants (modo demostración)", () => {
  let srv: TestServer;
  beforeAll(async () => {
    srv = await startServer(createDemoModel(0), { AI_DEMO_MODE: "true", LIMIT_VARIANTS_PER_DAY_SESSION: "1" });
  });
  afterAll(() => srv.close());
  beforeEach(async () => {
    srv.cookie = (await loginAsTenant(srv)).cookie;
  });

  it("devuelve 3 variantes válidas, al menos 2 distintas, y done", async () => {
    const { res, text, events, cookie } = await srv.post("/api/variants", { design });
    expect(res.status).toBe(200);
    const variants = events.filter((e) => e.type === "variant");
    expect(variants.map((v) => v.id).sort()).toEqual(["almacenaje", "encimera", "equilibrada"]);
    expect(variants.map((v) => v.label)).toContain("Más almacenaje");
    for (const v of variants) {
      expect(KitchenDesignSchema.safeParse(v.design).success).toBe(true);
      expect(v.design.issues.some((i: { severity: string }) => i.severity === "error")).toBe(false);
    }
    const shape = (d: typeof design) => JSON.stringify([d.runs, d.uppers, d.island]);
    expect(new Set(variants.map((v) => shape(v.design))).size).toBeGreaterThanOrEqual(2);
    expect(events.filter((e) => e.type === "progress" && typeof e.index === "number")).not.toHaveLength(0);
    expect(events.at(-1)).toEqual({ type: "done", quota: { limit: 1, remaining: 0 } });
    assertNoLeaks(res, text);

    // La cuota de variantes (1 al día) se ha agotado.
    const again = await srv.post("/api/variants", { design }, cookie);
    expect(again.res.status).toBe(429);
    expect(JSON.parse(again.text).error).toMatch(/variantes/i);
  });

  it("valida el diseño recibido", async () => {
    expect((await srv.post("/api/variants", { design: { nope: 1 } })).res.status).toBe(400);
  });

  it("planKitchen sin opción no cambia y la variante equilibrada coincide", () => {
    expect(planKitchen(small, { variant: "equilibrada" })).toEqual(planKitchen(small));
  });
});

describe("POST /api/variants (modelo falso)", () => {
  const fake: LayoutModel = {
    kind: "test",
    open(req, _signal, opts) {
      return {
        async propose() {
          if (opts?.directive?.id === "almacenaje") throw new Error("503 request_id req_x claude-sonnet-5-5 anthropic");
          return { input: planKitchen(req, { variant: opts?.directive?.id }), usage: emptyUsage() };
        },
        reject() {},
      };
    },
  };
  let srv: TestServer;
  beforeAll(async () => {
    srv = await startServer(fake, { LIMIT_VARIANTS_PER_DAY_SESSION: "2" });
  });
  afterAll(() => srv.close());
  beforeEach(async () => {
    srv.cookie = (await loginAsTenant(srv)).cookie;
  });

  it("una variante falla (variant-error) y las otras dos llegan", async () => {
    const { res, text, events, cookie } = await srv.post("/api/variants", { design });
    const err = events.filter((e) => e.type === "variant-error");
    expect(err).toHaveLength(1);
    expect(err[0]).toMatchObject({ id: "almacenaje", label: "Más almacenaje", index: 1 });
    expect(err[0].message).toBe("No hemos podido generar esta variante, inténtalo de nuevo.");
    expect(events.filter((e) => e.type === "variant").map((v) => v.id).sort()).toEqual(["encimera", "equilibrada"]);
    expect(events.at(-1).type).toBe("done");
    assertNoLeaks(res, text);
    // Hubo al menos una variante: la petición cuenta.
    expect((await srv.get("/api/quota", cookie)).json.variants.remaining).toBe(1);
  });

  it("si fallan las tres se reembolsa la cuota", async () => {
    const failing: LayoutModel = { kind: "test", open: () => ({ propose: async () => Promise.reject(new Error("boom")), reject() {} }) };
    const s = await startServer(failing, { LIMIT_VARIANTS_PER_DAY_SESSION: "2" });
    const { events, cookie } = await s.post("/api/variants", { design });
    expect(events.filter((e) => e.type === "variant-error")).toHaveLength(3);
    expect((await s.get("/api/quota", cookie)).json.variants).toEqual({ limit: 2, remaining: 2 });
    await s.close();
  });
});

describe("planKitchen con variantes (modo demostración)", () => {
  const lineal = structuredClone(linealRequest);
  lineal.room.length = 360;
  lineal.room.width = 260;
  const shape = (l: { runs: unknown; uppers: unknown; island: unknown }) => JSON.stringify([l.runs, l.uppers, l.island]);
  const build = (req: typeof lRequest, variant: "equilibrada" | "almacenaje" | "encimera") => {
    const layout = planKitchen(req, { variant });
    const d = normalizeDesign(assembleDesign(req, layout, "t", "-"));
    return { layout: { runs: d.runs, uppers: d.uppers, island: d.island }, errors: validateDesign(d).errors };
  };

  for (const [name, req] of [["lineal 360×260", lineal], ["L", lRequest], ["isla", islaRequest]] as const) {
    it(`${name}: al menos 2 de las 3 variantes difieren del diseño de partida y todas validan`, () => {
      const start = build(req, "equilibrada");
      const all = (["equilibrada", "almacenaje", "encimera"] as const).map((v) => build(req, v));
      for (const v of all) expect(v.errors).toEqual([]);
      const different = all.filter((v) => shape(v.layout) !== shape(start.layout));
      expect(different.length).toBeGreaterThanOrEqual(2);
    });
  }
});
