import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createDemoModel, type LayoutModel } from "../api/ai/model";
import { createTenantModels } from "../api/ai/tenantModels";
import { loadConfig } from "../api/env";
import { encryptSecret } from "../api/security/secrets";
import { designFor } from "./helpers";
import { linealRequest, lRequest } from "./fixtures/requests";
import { FAKE_KEY, loginAsAdmin, loginAsTenant, PROVIDER, startServer, type TestServer } from "./server";

const lDesign = designFor(lRequest);

describe("getModelForTenant", () => {
  const config = loadConfig({ NODE_ENV: "test", AI_DEMO_MODE: "false", AI_MODEL: "modelo-base" });
  const row = (over: Record<string, unknown> = {}) =>
    ({ id: "t1", aiKeyEnc: encryptSecret("clave-de-la-tienda-1-0000", config.encryptionKey), aiModel: null, ...over }) as any;

  it("crea el modelo con la clave descifrada y el modelo de la tienda, y lo cachea", () => {
    const built: { apiKey: string; model: string }[] = [];
    const models = createTenantModels(config, (cfg) => {
      built.push({ apiKey: cfg.apiKey, model: cfg.model });
      return createDemoModel(0);
    });
    const t = row();
    const m1 = models.getModelForTenant(t);
    expect(models.getModelForTenant(t)).toBe(m1);
    expect(built).toEqual([{ apiKey: "clave-de-la-tienda-1-0000", model: "modelo-base" }]);
    // otra tienda: otra clave
    models.getModelForTenant(row({ id: "t2", aiKeyEnc: encryptSecret("clave-de-la-tienda-2-1111", config.encryptionKey), aiModel: "modelo-pro" }));
    expect(built[1]).toEqual({ apiKey: "clave-de-la-tienda-2-1111", model: "modelo-pro" });
  });

  it("la caché se invalida al cambiar la clave o el modelo", () => {
    let n = 0;
    const models = createTenantModels(config, () => ({ ...createDemoModel(0), id: ++n }) as unknown as LayoutModel);
    const a = models.getModelForTenant(row());
    const newKey = row({ aiKeyEnc: encryptSecret("clave-nueva-de-la-tienda-9", config.encryptionKey) });
    const b = models.getModelForTenant(newKey);
    expect(b).not.toBe(a);
    const c = models.getModelForTenant({ ...newKey, aiModel: "modelo-pro" });
    expect(c).not.toBe(b);
    models.invalidate("t1");
    expect(models.getModelForTenant({ ...newKey, aiModel: "modelo-pro" })).not.toBe(c);
  });

  it("sin clave: null, o el demo en modo demostración", () => {
    expect(createTenantModels(config).getModelForTenant(row({ aiKeyEnc: null }))).toBeNull();
    const demoCfg = loadConfig({ NODE_ENV: "test", AI_DEMO_MODE: "true" });
    expect(createTenantModels(demoCfg).getModelForTenant(row({ aiKeyEnc: null }))?.kind).toBe("demo");
  });
});

describe("flujo de tienda (modelo por tienda)", () => {
  const keysUsed: string[] = [];
  let srv: TestServer;

  beforeAll(async () => {
    const models = createTenantModels(loadConfig({ NODE_ENV: "test", AI_DEMO_MODE: "false" }), (cfg) => {
      keysUsed.push(cfg.apiKey);
      return createDemoModel(0);
    });
    srv = await startServer(undefined, { LIMIT_DESIGNS_PER_DAY_SESSION: "2", LIMIT_REFINES_PER_DAY_SESSION: "2", LIMIT_VARIANTS_PER_DAY_SESSION: "1" }, { login: false, models });
  });
  afterAll(() => srv.close());

  it("sin sesión: 401 en diseño, ajuste, variantes y cuota", async () => {
    for (const [m, p] of [["POST", "/api/design"], ["POST", "/api/refine"], ["POST", "/api/variants"], ["GET", "/api/quota"]] as const) {
      const r = await srv.send(m, p, m === "POST" ? {} : undefined, "");
      expect(r.res.status).toBe(401);
      expect(r.json).toEqual({ error: "Inicia sesión para diseñar tu cocina." });
    }
  });

  it("sin clave y sin demostración: mensaje propio 503", async () => {
    const t = await loginAsTenant(srv);
    const r = await srv.post("/api/design", linealRequest, t.cookie);
    expect(r.res.status).toBe(503);
    expect(r.json.error).toBe("Tu cuenta todavía no tiene la IA configurada. Contacta con tu administrador.");
  });

  it("usa la clave de su tienda y la invalida al cambiarla desde el panel", async () => {
    const admin = await loginAsAdmin(srv);
    const t = await loginAsTenant(srv, { withKey: true });
    expect((await srv.post("/api/design", linealRequest, t.cookie)).res.status).toBe(200);
    expect((await srv.post("/api/design", linealRequest, t.cookie)).res.status).toBe(200);
    expect(keysUsed).toEqual([FAKE_KEY]);
    const nueva = "sk-otra-clave-0123456789-QQQQ";
    const put = await srv.send("PUT", `/api/admin/tenants/${t.tenant.id}/ai-key`, { aiKey: nueva }, admin.cookie);
    expect(put.res.status).toBe(200);
    const again = await srv.post("/api/refine", { design: lDesign, message: "sin tirador" }, t.cookie);
    expect(again.res.status).toBe(200);
    expect(keysUsed).toEqual([FAKE_KEY, nueva]);
  });

  it("cuota diaria por tienda, independiente entre tiendas", async () => {
    const A = await loginAsTenant(srv, { withKey: true, limitDesignsDay: 1 });
    const B = await loginAsTenant(srv, { withKey: true, limitDesignsDay: 1 });
    expect((await srv.post("/api/design", linealRequest, A.cookie)).res.status).toBe(200);
    const second = await srv.post("/api/design", linealRequest, A.cookie);
    expect(second.res.status).toBe(429);
    expect(second.json.error).toMatch(/diseños/);
    expect((await srv.get("/api/quota", A.cookie)).json).toMatchObject({ limit: 1, remaining: 0 });
    // B no se ve afectada
    expect((await srv.get("/api/quota", B.cookie)).json).toMatchObject({ limit: 1, remaining: 1 });
    expect((await srv.post("/api/design", linealRequest, B.cookie)).res.status).toBe(200);
    expect((await srv.get("/api/auth/me", A.cookie)).json.quota.design.remaining).toBe(0);
  });

  it("el presupuesto mensual superado bloquea", async () => {
    const t = await loginAsTenant(srv, { withKey: true, monthlyBudgetUsd: 1 });
    expect((await srv.post("/api/design", linealRequest, t.cookie)).res.status).toBe(200);
    srv.store.recordUsage({ tenantId: t.tenant.id, kind: "design", mode: "ai", inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 1.5, ok: true, ms: 1 });
    const r = await srv.post("/api/design", linealRequest, t.cookie);
    expect(r.res.status).toBe(429);
    expect(r.json.error).toMatch(/límite de consumo/);
    expect((await srv.post("/api/refine", { design: lDesign, message: "hola" }, t.cookie)).res.status).toBe(429);
  });

  it("tienda suspendida: no entra, sus sesiones dejan de valer y al reactivar siguen sin valer", async () => {
    const admin = await loginAsAdmin(srv);
    const t = await loginAsTenant(srv, { withKey: true, username: "susp" });
    expect((await srv.post("/api/design", linealRequest, t.cookie)).res.status).toBe(200);
    expect((await srv.send("POST", `/api/admin/tenants/${t.tenant.id}/suspend`, {}, admin.cookie)).res.status).toBe(200);
    const after = await srv.post("/api/design", linealRequest, t.cookie);
    expect([401, 403]).toContain(after.res.status);
    expect((await srv.get("/api/auth/me", t.cookie)).json.user).toBeNull();
    const login = await srv.post("/api/auth/login", { username: "susp", password: t.password }, "");
    expect(login.res.status).toBe(403);
    expect(login.json.error).toMatch(/suspendida/);
    // credenciales erróneas siguen dando el mensaje genérico (no revela el estado)
    expect((await srv.post("/api/auth/login", { username: "susp", password: "mala-mala-mala" }, "")).json.error).toBe("Usuario o contraseña incorrectos.");
    await srv.send("POST", `/api/admin/tenants/${t.tenant.id}/activate`, {}, admin.cookie);
    expect((await srv.get("/api/auth/me", t.cookie)).json.user).toBeNull();
    expect((await srv.post("/api/auth/login", { username: "susp", password: t.password }, "")).res.status).toBe(200);
  });

  it("aislamiento: la acción de una tienda no afecta a otra", async () => {
    const A = await loginAsTenant(srv, { withKey: true });
    const B = await loginAsTenant(srv, { withKey: true });
    await srv.post("/api/auth/password", { current: A.password, next: "otra-contraseña-larga" }, A.cookie);
    await srv.post("/api/auth/logout", {}, A.cookie);
    expect((await srv.get("/api/auth/me", B.cookie)).res.status).toBe(200);
    // el uso de A queda solo en A
    await srv.post("/api/design", linealRequest, B.cookie);
    const used = srv.store.usageTotalsByTenant(0);
    expect(used.get(B.tenant.id)?.calls).toBe(1);
    expect(used.get(A.tenant.id)).toBeUndefined();
  });

  it("marca blanca: ninguna respuesta a la tienda nombra al proveedor, y el JSONL lleva tenantId sin claves", async () => {
    const t = await loginAsTenant(srv, { withKey: true, name: "Cocinas Marca" });
    const replies = [
      await srv.post("/api/auth/login", { username: t.username, password: t.password }, ""),
      await srv.post("/api/design", linealRequest, t.cookie),
      await srv.post("/api/refine", { design: lDesign, message: "sin tirador" }, t.cookie),
      await srv.post("/api/variants", { design: lDesign }, t.cookie),
      await srv.send("GET", "/api/quota", undefined, t.cookie),
      await srv.send("GET", "/api/auth/me", undefined, t.cookie),
      await srv.post("/api/auth/login", { username: t.username, password: "mala-mala-mala" }, ""),
    ];
    for (const r of replies) {
      expect(r.text).not.toMatch(/claude|anthropic/i);
      expect(PROVIDER.test(r.text)).toBe(false);
      for (const [k, v] of r.res.headers) expect(PROVIDER.test(`${k}: ${v}`)).toBe(false);
    }
    const jsonl = readFileSync(srv.config.logs.usageFile, "utf8");
    expect(jsonl).toContain(t.tenant.id);
    expect(jsonl).not.toContain(FAKE_KEY);
  });
});
