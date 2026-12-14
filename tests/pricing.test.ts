import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDemoModel } from "../api/ai/model";
import { PRICING, resolvePricing } from "../config/pricing";
import { compactOverride, PricingOverrideSchema } from "../schema/pricing";
import { estimateQuote } from "../quote";
import { getPricing, setPricing } from "../ui/pricingContext";
import { migrate } from "../api/db";
import { MIGRATIONS } from "../api/db/migrations";
import { sampleRequests } from "./fixtures/requests";
import { designFor } from "./helpers";
import { loginAsAdmin, loginAsTenant, startServer, type TestServer } from "./server";

describe("resolvePricing", () => {
  it("sin override devuelve los valores por defecto (copia, sin tocar PRICING)", () => {
    const p = resolvePricing();
    expect(p).toEqual(PRICING);
    expect(p).not.toBe(PRICING);
  });

  it("mezcla en profundidad: solo cambia lo indicado", () => {
    const p = resolvePricing({ vatRate: 0.1, fronts: { finish: { nogal: 2 } }, appliances: { hood: 999 } });
    expect(p.vatRate).toBe(0.1);
    expect(p.fronts.finish.nogal).toBe(2);
    expect(p.fronts.finish.arena).toBe(PRICING.fronts.finish.arena);
    expect(p.fronts.perM2).toBe(PRICING.fronts.perM2);
    expect(p.appliances.hood).toBe(999);
    expect(p.appliances.dishwasher).toBe(PRICING.appliances.dishwasher);
    expect(PRICING.vatRate).toBe(0.21);
  });

  it("ignora claves desconocidas, negativos y valores que no son números", () => {
    const p = resolvePricing({ vatRate: -1, transport: "9", hacker: 1, __proto__: { x: 1 }, appliances: { inventado: 5 } });
    expect(p.vatRate).toBe(PRICING.vatRate);
    expect(p.transport).toBe(PRICING.transport);
    expect("hacker" in p).toBe(false);
    expect("inventado" in p.appliances).toBe(false);
  });

  it("conserva los tramos de presupuesto aunque el JSON no los lleve (infinito)", () => {
    const viaJson = JSON.parse(JSON.stringify(PRICING));
    expect(resolvePricing(viaJson).budgetRanges["mas-25000"].max).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("PricingOverrideSchema", () => {
  it("acepta un override parcial válido y el vacío", () => {
    expect(PricingOverrideSchema.safeParse({}).success).toBe(true);
    expect(PricingOverrideSchema.safeParse({ vatRate: 0.1, installRate: 0.15, fronts: { perM2: 250, finish: { nogal: 1.6 } }, countertop: { perMl: { terrazo: 320 } }, appliances: { hood: 400 } }).success).toBe(true);
  });

  it.each([
    ["clave desconocida", { descuento: 0.5 }],
    ["acabado desconocido", { fronts: { finish: { dorado: 1 } } }],
    ["material desconocido", { countertop: { perMl: { oro: 5 } } }],
    ["electrodoméstico desconocido", { appliances: { nevera: 5 } }],
    ["negativo", { transport: -1 }],
    ["porcentaje mayor que 1", { vatRate: 1.5 }],
    ["margen de horquilla demasiado alto", { rangeMargin: 0.9 }],
    ["no es número", { transport: "180" }],
    ["infinito", { transport: Number.POSITIVE_INFINITY }],
    ["campo extra anidado", { lighting: { ledPerMl: 3, otro: 1 } }],
  ])("rechaza %s", (_n, body) => {
    expect(PricingOverrideSchema.safeParse(body).success).toBe(false);
  });

  it("mensajes propios: porcentajes en % y claves desconocidas en español", () => {
    const msg = (body: unknown) => {
      const r = PricingOverrideSchema.safeParse(body);
      return r.success ? [] : r.error.issues.map((i) => i.message);
    };
    expect(msg({ vatRate: 1.5 })).toEqual(["No puede superar el 100 %."]);
    expect(msg({ rangeMargin: 0.9 })).toEqual(["No puede superar el 50 %."]);
    expect(msg({ foo: 1 })).toEqual(["Campo no reconocido: foo"]);
    expect(msg({ fronts: { finish: { dorado: 1 } } })).toEqual(["Campo no reconocido: dorado"]);
  });

  it("compactOverride quita vacíos y devuelve null si no queda nada", () => {
    expect(compactOverride({ fronts: { finish: {} }, lighting: {} })).toBeNull();
    expect(compactOverride({ vatRate: 0.1, fronts: { finish: {} } })).toEqual({ vatRate: 0.1 });
  });
});

describe("presupuesto con precios de la empresa", () => {
  const design = designFor(sampleRequests.lineal);
  it("un override cambia el total; sin override sale igual", () => {
    const base = estimateQuote(design);
    expect(estimateQuote(design, undefined, resolvePricing()).total).toBe(base.total);
    const cheaper = estimateQuote(design, undefined, resolvePricing({ vatRate: 0.1, transport: 0 }));
    expect(cheaper.vatRate).toBe(0.1);
    expect(cheaper.total).toBeLessThan(base.total);
  });

  it("el contexto del navegador usa los precios fijados y vuelve a los de por defecto", () => {
    setPricing({ vatRate: 0.07 });
    expect(getPricing().vatRate).toBe(0.07);
    setPricing();
    expect(getPricing()).toBe(PRICING);
  });
});

describe("migración 3", () => {
  it("añade pricing_json a una base en versión 2 sin perder datos", async () => {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    db.exec("CREATE TABLE schema_version (version INTEGER NOT NULL)");
    for (const m of MIGRATIONS.filter((x) => x.version <= 2)) {
      db.exec(m.sql);
      db.prepare("INSERT INTO schema_version (version) VALUES (?)").run(m.version);
    }
    db.prepare(
      "INSERT INTO tenants (id,name,limit_designs_day,limit_refines_day,limit_variants_day,created_at,updated_at) VALUES ('t1','Vieja',1,1,1,1,1)",
    ).run();
    migrate(db);
    const row = db.prepare("SELECT name, pricing_json FROM tenants WHERE id='t1'").get() as { name: string; pricing_json: string | null };
    expect(row).toEqual({ name: "Vieja", pricing_json: null });
  });
});

describe("API de precios", () => {
  let srv: TestServer;
  let adm = "";
  beforeAll(async () => {
    srv = await startServer(createDemoModel(0), { AI_DEMO_MODE: "true" }, { login: false });
    adm = (await loginAsAdmin(srv)).cookie;
  });
  afterAll(() => srv.close());

  const a = (method: string, path: string, body?: unknown, cookie = adm) => srv.send(method, "/api/admin" + path, body, cookie);

  it("solo el admin: sin sesión y con sesión de tienda dan 401", async () => {
    const t = await loginAsTenant(srv);
    for (const cookie of ["", t.cookie]) {
      for (const [m, body] of [["GET", undefined], ["PUT", { vatRate: 0.1 }], ["DELETE", undefined]] as const) {
        const r = await a(m, `/tenants/${t.tenant.id}/pricing`, body, cookie);
        expect(r.res.status, `${m} con cookie «${cookie ? "tienda" : ""}»`).toBe(401);
      }
    }
    expect(srv.store.getTenant(t.tenant.id)!.pricingJson).toBeNull();
  });

  it("GET devuelve override vacío, valores por defecto y efectivos", async () => {
    const t = await loginAsTenant(srv);
    const r = await a("GET", `/tenants/${t.tenant.id}/pricing`);
    expect(r.res.status).toBe(200);
    expect(r.json.override).toEqual({});
    expect(r.json.defaults.vatRate).toBe(0.21);
    expect(r.json.effective).toEqual(r.json.defaults);
    expect((await a("GET", "/tenants/no-existe/pricing")).res.status).toBe(404);
  });

  it("PUT guarda solo el override, valida y registra solo ids en la auditoría; DELETE restablece", async () => {
    const t = await loginAsTenant(srv);
    const url = `/tenants/${t.tenant.id}/pricing`;
    const bad = await a("PUT", url, { vatRate: -0.1 });
    expect(bad.res.status).toBe(400);
    expect(bad.json.error).toBe("Revisa los datos marcados: hay valores fuera de rango.");
    expect(bad.json.fields[0].path).toBe("vatRate");
    expect((await a("PUT", url, { descuento: 1 })).res.status).toBe(400);
    expect((await a("PUT", url, { fronts: { finish: { dorado: 1 } } })).res.status).toBe(400);
    expect(srv.store.getTenant(t.tenant.id)!.pricingJson).toBeNull();

    const ok = await a("PUT", url, { vatRate: 0.1, appliances: { hood: 400 }, fronts: { finish: {} } });
    expect(ok.res.status).toBe(200);
    expect(ok.json.override).toEqual({ vatRate: 0.1, appliances: { hood: 400 } });
    expect(ok.json.effective.vatRate).toBe(0.1);
    expect(ok.json.effective.appliances.hood).toBe(400);
    expect(ok.json.effective.appliances.dishwasher).toBe(480);

    const audit = srv.store.listAudit(50).filter((x: any) => x.action.startsWith("tenant.pricing"));
    expect(audit.some((x: any) => x.action === "tenant.pricing_set" && x.target === `tenant:${t.tenant.id}`)).toBe(true);
    expect(JSON.stringify(audit)).not.toContain("400");

    const del = await a("DELETE", url);
    expect(del.res.status).toBe(200);
    expect(del.json.override).toEqual({});
    expect(srv.store.getTenant(t.tenant.id)!.pricingJson).toBeNull();
    expect((await a("PUT", url, {})).json.override).toEqual({});
  });

  it("aislamiento: cada empresa recibe en /api/auth/me solo sus precios", async () => {
    const t1 = await loginAsTenant(srv);
    const t2 = await loginAsTenant(srv);
    const before = await srv.get("/api/auth/me", t1.cookie);
    expect(before.json.pricing.vatRate).toBe(0.21);
    expect(before.json.pricing.budgetRanges).toBeUndefined();

    await a("PUT", `/tenants/${t1.tenant.id}/pricing`, { vatRate: 0.1, transport: 0 });
    const m1 = await srv.get("/api/auth/me", t1.cookie);
    const m2 = await srv.get("/api/auth/me", t2.cookie);
    expect(m1.json.pricing.vatRate).toBe(0.1);
    expect(m1.json.pricing.transport).toBe(0);
    expect(m1.json.pricing.fronts.perM2).toBe(PRICING.fronts.perM2);
    expect(m2.json.pricing.vatRate).toBe(0.21);
    expect(m2.json.pricing.transport).toBe(PRICING.transport);

    // Una empresa no puede leer ni cambiar precios por ninguna vía de /api/admin ni /api/auth.
    expect((await srv.send("PUT", `/api/admin/tenants/${t2.tenant.id}/pricing`, { vatRate: 0.5 }, t1.cookie)).res.status).toBe(401);
    expect((await srv.send("GET", `/api/admin/tenants/${t1.tenant.id}/pricing`, undefined, t2.cookie)).res.status).toBe(401);
    expect(srv.store.getTenant(t2.tenant.id)!.pricingJson).toBeNull();

    // El navegador reconstruye los precios completos y el presupuesto cambia.
    const design = designFor(sampleRequests.lineal);
    const own = resolvePricing(m1.json.pricing);
    expect(own.budgetRanges).toEqual(PRICING.budgetRanges);
    expect(estimateQuote(design, undefined, own).total).toBeLessThan(estimateQuote(design, undefined, resolvePricing(m2.json.pricing)).total);
  });

  it("un JSON dañado en la base no rompe /me: usa los valores por defecto", async () => {
    const t = await loginAsTenant(srv);
    srv.store.setPricingJson(t.tenant.id, "{no es json");
    expect((await srv.get("/api/auth/me", t.cookie)).json.pricing.vatRate).toBe(0.21);
  });
});
