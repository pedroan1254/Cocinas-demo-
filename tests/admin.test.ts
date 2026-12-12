import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createDemoModel } from "../api/ai/model";
import { FAKE_KEY, loginAsAdmin, loginAsTenant, startServer, TEST_PASSWORD, type TestServer } from "./server";
import { linealRequest } from "./fixtures/requests";

describe("panel de administración", () => {
  let srv: TestServer;
  let adm = "";
  let keyOk = true;
  const logs: string[] = [];
  const spies: ReturnType<typeof vi.spyOn>[] = [];

  beforeAll(async () => {
    for (const m of ["log", "error"] as const) {
      spies.push(vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.join(" "))));
    }
    srv = await startServer(createDemoModel(0), { AI_DEMO_MODE: "true", AI_MODEL: "modelo-base", AI_ALLOWED_MODELS: "modelo-base,modelo-pro" }, {
      login: false,
      checkKey: async () => keyOk,
    });
    adm = (await loginAsAdmin(srv)).cookie;
  });
  afterAll(async () => {
    spies.forEach((s) => s.mockRestore());
    await srv.close();
  });

  const a = (method: string, path: string, body?: unknown) => srv.send(method, "/api/admin" + path, body, adm);
  const create = async (extra: Record<string, unknown> = {}) => {
    const r = await a("POST", "/tenants", { name: `Tienda ${Math.random().toString(36).slice(2, 7)}`, username: `u${Math.random().toString(36).slice(2, 9)}`, ...extra });
    expect(r.res.status).toBe(201);
    return r.json as { tenant: any; generatedPassword?: string };
  };

  it("exige sesión de admin: sin cookie y con cookie de tienda dan 401", async () => {
    const t = await loginAsTenant(srv);
    for (const cookie of ["", t.cookie]) {
      const r = await srv.send("GET", "/api/admin/tenants", undefined, cookie);
      expect(r.res.status).toBe(401);
      expect(r.json.error).toBe("Inicia sesión como administrador.");
    }
    expect((await srv.get("/api/admin/me", "")).res.status).toBe(401);
  });

  it("login de admin: me, errores genéricos y logout", async () => {
    const bad = await srv.post("/api/admin/login", { email: "admin@ejemplo.es", password: "contraseña-mala-1" }, "");
    expect(bad.res.status).toBe(401);
    expect(bad.json.error).toBe("Usuario o contraseña incorrectos.");
    expect((await srv.get("/api/admin/me", adm)).json).toEqual({ admin: { email: "admin@ejemplo.es" } });
    const other = await loginAsAdmin(srv);
    expect((await srv.post("/api/admin/logout", {}, other.cookie)).res.status).toBe(200);
    expect((await srv.get("/api/admin/me", other.cookie)).res.status).toBe(401);
  });

  it("crea una tienda: la contraseña generada solo se devuelve una vez y sirve para entrar", async () => {
    const { tenant, generatedPassword } = await create({ name: "Cocinas Sur", username: "sur" });
    expect(generatedPassword).toHaveLength(14);
    expect(tenant.user).toMatchObject({ username: "sur", mustChangePassword: true });
    for (const path of [`/tenants/${tenant.id}`, "/tenants"]) {
      expect((await a("GET", path)).text).not.toContain(generatedPassword!);
    }
    expect((await a("GET", "/audit")).text).not.toContain(generatedPassword!);
    const login = await srv.post("/api/auth/login", { username: "sur", password: generatedPassword }, "");
    expect(login.res.status).toBe(200);
    expect(login.json.user.mustChangePassword).toBe(true);
    // Con la contraseña temporal no se puede diseñar hasta cambiarla.
    const blocked = await srv.post("/api/design", linealRequest, login.cookie);
    expect(blocked.res.status).toBe(403);
    expect(blocked.json.code).toBe("must_change_password");
    const change = await srv.post("/api/auth/password", { current: generatedPassword, next: "mi-contraseña-nueva" }, login.cookie);
    expect(change.res.status).toBe(200);
    expect((await srv.post("/api/design", linealRequest, change.cookie)).res.status).toBe(200);
  });

  it("valida con mensajes en español y rechaza usuarios duplicados", async () => {
    const bad = await a("POST", "/tenants", { name: "x", username: "a b", password: "corta", aiModel: "otro", limitDesignsDay: -1 });
    expect(bad.res.status).toBe(400);
    const fields = bad.json.fields.map((f: any) => f.path);
    expect(fields).toEqual(expect.arrayContaining(["name", "username", "password", "aiModel", "limitDesignsDay"]));
    const { tenant } = await create({ username: "duplicado" });
    expect(tenant.id).toBeTruthy();
    const dup = await a("POST", "/tenants", { name: "Otra", username: "DUPLICADO" });
    expect(dup.res.status).toBe(409);
    expect((await a("PATCH", "/tenants/" + tenant.id, { aiKey: FAKE_KEY })).res.status).toBe(400);
  });

  it("la clave de IA nunca aparece en respuestas de admin ni en los registros", async () => {
    const secret = "sk-secreto-NUNCA-visible-0000-ZZ99";
    const { tenant } = await create({ aiKey: secret, aiModel: "modelo-pro" });
    expect(tenant).toMatchObject({ hasKey: true, aiKeyLast4: "ZZ99", aiModel: "modelo-pro" });
    const outputs = [
      (await a("GET", `/tenants/${tenant.id}`)).text,
      (await a("GET", "/tenants")).text,
      (await a("PUT", `/tenants/${tenant.id}/ai-key`, { aiKey: secret })).text,
      (await a("POST", `/tenants/${tenant.id}/ai-key/test`)).text,
      (await a("PATCH", `/tenants/${tenant.id}`, { notes: "hola" })).text,
      (await a("GET", "/audit")).text,
    ];
    for (const o of outputs) expect(o).not.toContain(secret);
    const rows = JSON.stringify(srv.store.db.prepare("SELECT * FROM tenants WHERE id = ?").all(tenant.id));
    expect(rows).not.toContain(secret);
    expect(logs.join("\n")).not.toContain(secret);
    const del = await a("DELETE", `/tenants/${tenant.id}/ai-key`);
    expect(del.json.tenant).toMatchObject({ hasKey: false, aiKeyLast4: null });
  });

  it("prueba la clave y responde solo ok o un mensaje propio", async () => {
    const none = await create();
    expect((await a("POST", `/tenants/${none.tenant.id}/ai-key/test`)).res.status).toBe(400);
    const { tenant } = await create({ aiKey: FAKE_KEY });
    keyOk = true;
    expect((await a("POST", `/tenants/${tenant.id}/ai-key/test`)).json).toEqual({ ok: true });
    keyOk = false;
    expect((await a("POST", `/tenants/${tenant.id}/ai-key/test`)).json).toEqual({ ok: false, error: "La clave no es válida o no tiene saldo." });
  });

  it("PATCH solo cambia la tienda indicada", async () => {
    const A = (await create({ name: "Tienda A" })).tenant;
    const B = (await create({ name: "Tienda B", limitDesignsDay: 7 })).tenant;
    const r = await a("PATCH", `/tenants/${A.id}`, { limitDesignsDay: 99, monthlyBudgetUsd: 12.5, contactEmail: "a@a.es", aiModel: null });
    expect(r.json.tenant).toMatchObject({ limitDesignsDay: 99, monthlyBudgetUsd: 12.5, contactEmail: "a@a.es" });
    expect((await a("GET", `/tenants/${B.id}`)).json.tenant).toMatchObject({ name: "Tienda B", limitDesignsDay: 7, monthlyBudgetUsd: null });
    expect((await a("PATCH", "/tenants/no-existe", { notes: "x" })).res.status).toBe(404);
  });

  it("una tienda no puede usar /api/admin ni tocar otra tienda", async () => {
    const t = await loginAsTenant(srv);
    const other = (await create({ name: "Víctima" })).tenant;
    for (const [m, p, b] of [
      ["GET", "/api/admin/tenants", undefined],
      ["PATCH", `/api/admin/tenants/${other.id}`, { name: "Hackeada" }],
      ["POST", `/api/admin/tenants/${other.id}/suspend`, {}],
      ["PUT", `/api/admin/tenants/${other.id}/ai-key`, { aiKey: FAKE_KEY }],
    ] as const) {
      expect((await srv.send(m, p, b, t.cookie)).res.status).toBe(401);
    }
    expect((await a("GET", `/tenants/${other.id}`)).json.tenant).toMatchObject({ name: "Víctima", status: "active", hasKey: false });
  });

  it("DELETE exige el nombre exacto", async () => {
    const { tenant } = await create({ name: "Para borrar" });
    expect((await a("DELETE", `/tenants/${tenant.id}`, { confirm: "otro" })).res.status).toBe(400);
    expect((await a("DELETE", `/tenants/${tenant.id}`)).res.status).toBe(400);
    expect((await a("DELETE", `/tenants/${tenant.id}`, { confirm: "Para borrar" })).res.status).toBe(200);
    expect((await a("GET", `/tenants/${tenant.id}`)).res.status).toBe(404);
  });

  it("restablecer contraseña: genera una, fuerza el cambio y cierra sesiones", async () => {
    const t = await loginAsTenant(srv, { username: "reset1" });
    const r = await a("POST", `/tenants/${t.tenant.id}/password`, {});
    expect(r.json.generatedPassword).toHaveLength(14);
    expect((await srv.get("/api/auth/me", t.cookie)).res.status).toBe(401);
    expect((await srv.post("/api/auth/login", { username: "reset1", password: TEST_PASSWORD }, "")).res.status).toBe(401);
    const login = await srv.post("/api/auth/login", { username: "reset1", password: r.json.generatedPassword }, "");
    expect(login.json.user.mustChangePassword).toBe(true);
    const own = await a("POST", `/tenants/${t.tenant.id}/password`, { password: "elegida-por-el-admin" });
    expect(own.json).toEqual({ ok: true });
  });

  it("uso: el listado y la serie diaria reflejan las llamadas", async () => {
    const t = await loginAsTenant(srv, { username: "usoconsumo" });
    expect((await srv.post("/api/design", linealRequest, t.cookie)).res.status).toBe(200);
    const row = (await a("GET", "/tenants")).json.tenants.find((x: any) => x.id === t.tenant.id);
    expect(row.usage.today.calls).toBe(1);
    expect(row.usage.month.calls).toBe(1);
    const series = (await a("GET", `/tenants/${t.tenant.id}/usage?from=2020-01-01&to=2020-01-03`)).json;
    expect(series.days).toHaveLength(3);
    const now = (await a("GET", `/tenants/${t.tenant.id}/usage`)).json;
    expect(now.days.at(-1).calls).toBe(1);
    expect((await a("GET", `/tenants/${t.tenant.id}/usage?from=mal`)).res.status).toBe(400);
  });

  it("auditoría: registra las acciones sin secretos", async () => {
    const items = (await a("GET", "/audit")).json.items;
    const actions = items.map((i: any) => i.action);
    expect(actions).toEqual(expect.arrayContaining(["tenant.create", "tenant.update", "tenant.key_set", "tenant.password_reset", "admin.login"]));
    expect(items.length).toBeLessThanOrEqual(200);
  });

  it("marca blanca: nada de proveedor en las respuestas de admin (salvo /config, que lista los modelos configurados)", async () => {
    const { tenant } = await create({ aiKey: FAKE_KEY });
    const texts = [
      (await a("GET", "/tenants")).text,
      (await a("GET", `/tenants/${tenant.id}`)).text,
      (await a("GET", "/audit")).text,
      (await a("POST", `/tenants/${tenant.id}/ai-key/test`)).text,
      (await a("GET", "/me")).text,
    ];
    for (const t of texts) expect(t).not.toMatch(/claude|anthropic/i);
    expect((await a("GET", "/config")).json.allowedModels).toEqual(["modelo-base", "modelo-pro"]);
  });
});
