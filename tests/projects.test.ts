import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createDemoModel } from "../api/ai/model";
import { designFor } from "./helpers";
import { linealRequest } from "./fixtures/requests";
import { loginAsAdmin, loginAsTenant, startServer, type TestServer } from "./server";

describe("proyectos de clientes", () => {
  let srv: TestServer;
  let A = "";
  let B = "";
  let adm = "";
  const logs: string[] = [];
  const spies: ReturnType<typeof vi.spyOn>[] = [];
  const design = designFor(linealRequest);
  const client = { name: "Marta Ejemplo Ruiz", phone: "+34 600 111 222", email: "marta@correo-cliente.es", address: "Calle Falsa 123", notes: "Quiere isla.", privacyInformed: true as const };
  const body = (extra: Record<string, unknown> = {}) => ({ client, design, quoteTotal: 8900, ...extra });

  beforeAll(async () => {
    for (const m of ["log", "error"] as const) spies.push(vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.join(" "))));
    srv = await startServer(createDemoModel(0), { LIMIT_PROJECTS_PER_TENANT: "3" }, { login: false });
    A = (await loginAsTenant(srv, { name: "Empresa A" })).cookie;
    B = (await loginAsTenant(srv, { name: "Empresa B" })).cookie;
    adm = (await loginAsAdmin(srv)).cookie;
  });
  afterAll(async () => {
    spies.forEach((s) => s.mockRestore());
    await srv.close();
  });

  const create = async (cookie = A, extra: Record<string, unknown> = {}) => {
    const r = await srv.send("POST", "/api/projects", body(extra), cookie);
    expect(r.res.status).toBe(201);
    return r.json.project;
  };

  it("sin sesión de empresa da 401 en todos los endpoints", async () => {
    for (const [m, p, b] of [
      ["GET", "/api/projects", undefined],
      ["GET", "/api/projects/x", undefined],
      ["POST", "/api/projects", body()],
      ["PUT", "/api/projects/x", body()],
      ["DELETE", "/api/projects/x", undefined],
    ] as const) {
      expect((await srv.send(m, p, b, "")).res.status).toBe(401);
    }
    // El admin tampoco entra por aquí.
    expect((await srv.send("GET", "/api/projects", undefined, adm)).res.status).toBe(401);
  });

  it("valida: privacyInformed obligatorio, email y nombre", async () => {
    for (const bad of [
      body({ client: { ...client, privacyInformed: false } }),
      body({ client: { name: client.name } }),
      body({ client: { ...client, email: "no-es-correo" } }),
      body({ client: { ...client, name: "x" } }),
      body({ client: { ...client, phone: "abc" } }),
      body({ status: "otro" }),
      body({ quoteTotal: -1 }),
    ]) {
      const r = await srv.send("POST", "/api/projects", bad, A);
      expect(r.res.status).toBe(400);
      expect(r.json.error).toBe("Revisa los datos marcados: hay valores fuera de rango.");
    }
    const r = await srv.send("POST", "/api/projects", body({ client: { ...client, privacyInformed: false } }), A);
    expect(r.json.fields.map((f: any) => f.path)).toContain("client.privacyInformed");
  });

  it("CRUD completo con título por defecto, proyecto sin diseño y estado", async () => {
    const p = await create(A, { title: "" });
    expect(p).toMatchObject({ title: "Cocina de Marta Ejemplo Ruiz", status: "borrador", hasDesign: true, quoteTotal: 8900 });
    expect(p.designSummary).toMatch(/Distribución lineal/);
    expect(p.design.id).toBe(design.id);
    expect(p.privacyInformedAt).toBeTruthy();

    const got = (await srv.get(`/api/projects/${p.id}`, A)).json.project;
    expect(got.client).toMatchObject({ name: client.name, email: client.email, notes: "Quiere isla." });
    expect(got.design.id).toBe(design.id);

    const put = await srv.send("PUT", `/api/projects/${p.id}`, body({ title: "Reforma Marta", status: "presentado", design: null, quoteTotal: null, client: { ...client, phone: "" } }), A);
    expect(put.res.status).toBe(200);
    expect(put.json.project).toMatchObject({ title: "Reforma Marta", status: "presentado", hasDesign: false, design: null, quoteTotal: null, designSummary: "" });
    expect(put.json.project.client.phone).toBeNull();

    const del = await srv.send("DELETE", `/api/projects/${p.id}`, undefined, A);
    expect(del.json).toEqual({ ok: true });
    expect((await srv.get(`/api/projects/${p.id}`, A)).res.status).toBe(404);
    expect((await srv.send("DELETE", `/api/projects/${p.id}`, undefined, A)).res.status).toBe(404);
  });

  it("la lista es ligera y se puede buscar por cliente o título", async () => {
    const t = await loginAsTenant(srv, { name: "Empresa lista" });
    await create(t.cookie, { title: "Piso del centro", client: { ...client, name: "Álvaro Pérez" } });
    await create(t.cookie, { title: "Chalet", client: { ...client, name: "Lucía Gómez" } });
    const all = (await srv.get("/api/projects", t.cookie)).json;
    expect(all.total).toBe(2);
    expect(all.projects[0].title).toBe("Chalet");
    expect(all.projects[0]).not.toHaveProperty("design");
    expect(all.projects[0].client).not.toHaveProperty("notes");
    expect((await srv.get("/api/projects?q=lucía", t.cookie)).json.projects.map((p: any) => p.title)).toEqual(["Chalet"]);
    expect((await srv.get("/api/projects?q=centro", t.cookie)).json.projects.map((p: any) => p.title)).toEqual(["Piso del centro"]);
    expect((await srv.get("/api/projects?q=%25", t.cookie)).json.projects).toHaveLength(0);
  });

  it("la búsqueda ignora acentos y mayúsculas («alvaro» encuentra «Álvaro»)", async () => {
    const t = await loginAsTenant(srv, { name: "Empresa acentos" });
    await create(t.cookie, { title: "Ático", client: { ...client, name: "Álvaro Núñez" } });
    const ids = async (q: string) => (await srv.get(`/api/projects?q=${encodeURIComponent(q)}`, t.cookie)).json.projects.map((p: any) => p.title);
    expect(await ids("alvaro")).toEqual(["Ático"]);
    expect(await ids("ALVARO nunez")).toEqual(["Ático"]);
    expect(await ids("alvaro lopez")).toEqual([]);
    expect(await ids("nunez")).toEqual(["Ático"]);
    expect(await ids("atico")).toEqual(["Ático"]);
    expect(await ids("Álvaro")).toEqual(["Ático"]);
  });

  it("admite un diseño grande: el límite de cuerpo de los proyectos es mayor que el global", async () => {
    const big = design;
    const r = await srv.send("POST", "/api/projects", body({ design: big, client: { ...client, notes: "x".repeat(1900) } }), (await loginAsTenant(srv, { name: "Empresa grande" })).cookie);
    expect(r.res.status).toBe(201);
    const huge = await srv.send("POST", "/api/projects", { ...body(), padding: "y".repeat(600 * 1024) }, A);
    expect(huge.res.status).toBe(413);
  });

  it("aislamiento: la empresa B no ve, edita ni borra los proyectos de A", async () => {
    const p = await create(A);
    expect((await srv.get("/api/projects", B)).json.projects.map((x: any) => x.id)).not.toContain(p.id);
    expect((await srv.get(`/api/projects/${p.id}`, B)).res.status).toBe(404);
    expect((await srv.send("PUT", `/api/projects/${p.id}`, body({ title: "Hackeado" }), B)).res.status).toBe(404);
    expect((await srv.send("DELETE", `/api/projects/${p.id}`, undefined, B)).res.status).toBe(404);
    expect((await srv.get(`/api/projects/${p.id}`, A)).json.project.title).not.toBe("Hackeado");
  });

  it("límite por empresa: responde 429 con mensaje propio", async () => {
    const t = await loginAsTenant(srv, { name: "Empresa límite" });
    for (let i = 0; i < 3; i++) await create(t.cookie);
    const r = await srv.send("POST", "/api/projects", body(), t.cookie);
    expect(r.res.status).toBe(429);
    expect(r.json.error).toMatch(/máximo de proyectos/);
    // Borrar uno libera espacio.
    const first = (await srv.get("/api/projects", t.cookie)).json.projects[0];
    await srv.send("DELETE", `/api/projects/${first.id}`, undefined, t.cookie);
    expect((await srv.send("POST", "/api/projects", body(), t.cookie)).res.status).toBe(201);
  });

  it("el admin solo recibe recuentos, nunca datos personales", async () => {
    const t = await loginAsTenant(srv, { name: "Empresa admin" });
    const p = await create(t.cookie, { client: { ...client, name: "Cliente Secreto", email: "secreto@cliente.es" } });
    await srv.send("PUT", `/api/projects/${p.id}`, body({ status: "aceptado", client: { ...client, name: "Cliente Secreto", email: "secreto@cliente.es" } }), t.cookie);
    await create(t.cookie);
    const one = await srv.send("GET", `/api/admin/tenants/${t.tenant.id}`, undefined, adm);
    expect(one.json.tenant.projects).toMatchObject({ total: 2, byStatus: { borrador: 1, aceptado: 1, presentado: 0, descartado: 0 } });
    expect(one.json.tenant.projects.lastUpdatedAt).toBeTruthy();
    const list = await srv.send("GET", "/api/admin/tenants", undefined, adm);
    for (const text of [one.text, list.text, (await srv.send("GET", "/api/admin/audit", undefined, adm)).text]) {
      expect(text).not.toMatch(/Cliente Secreto|secreto@cliente|Marta Ejemplo|600 111 222|Calle Falsa/);
    }
    // No existen endpoints de admin para ver proyectos.
    expect((await srv.send("GET", `/api/admin/tenants/${t.tenant.id}/projects`, undefined, adm)).res.status).toBe(404);
    // Al eliminar la empresa se borran sus proyectos.
    await srv.send("DELETE", `/api/admin/tenants/${t.tenant.id}`, { confirm: t.tenant.name }, adm);
    expect(srv.store.countProjects(t.tenant.id)).toBe(0);
  });

  it("los registros no contienen datos personales del cliente", () => {
    const all = logs.join("\n");
    expect(all).toContain("project_created");
    expect(all).not.toMatch(/Marta|Ejemplo Ruiz|marta@|600 111|Calle Falsa|Álvaro|Lucía|Cliente Secreto/);
  });
});
