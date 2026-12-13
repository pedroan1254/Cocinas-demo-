import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { decryptSecret, encryptSecret } from "../api/security/secrets";
import { generatePassword, hashPassword, passwordProblem, verifyPassword } from "../api/security/password";
import { loginAsTenant, startServer, TEST_PASSWORD, type TestServer } from "./server";

describe("contraseñas", () => {
  it("hash autodescriptivo, con sal y verificable", async () => {
    const a = await hashPassword("una-contraseña-larga");
    const b = await hashPassword("una-contraseña-larga");
    expect(a).toMatch(/^scrypt\$32768\$8\$1\$[^$]+\$[^$]+$/);
    expect(a).not.toBe(b);
    expect(a).not.toContain("una-contraseña-larga");
    expect(await verifyPassword("una-contraseña-larga", a)).toBe(true);
    expect(await verifyPassword("otra-contraseña-larga", a)).toBe(false);
    expect(await verifyPassword("x", "basura")).toBe(false);
  });
  it("política de 10 caracteres y generador de 14", () => {
    expect(passwordProblem("corta")).toMatch(/10/);
    expect(passwordProblem("suficientemente-larga")).toBeNull();
    const p = generatePassword();
    expect(p).toHaveLength(14);
    expect(p).toMatch(/[a-z]/);
    expect(p).toMatch(/[A-Z]/);
    expect(p).toMatch(/[0-9]/);
    expect(generatePassword()).not.toBe(p);
  });
});

describe("cifrado de claves", () => {
  const key = Buffer.alloc(32, 7);
  it("ida y vuelta, y el texto cifrado no contiene la clave", () => {
    const secret = "sk-ejemplo-1234567890-ABCDEFGH";
    const enc = encryptSecret(secret, key);
    expect(enc).not.toContain(secret);
    expect(enc).not.toContain(Buffer.from(secret).toString("base64"));
    expect(decryptSecret(enc, key)).toBe(secret);
    expect(encryptSecret(secret, key)).not.toBe(enc);
  });
  it("falla con otra clave o con datos alterados", () => {
    const enc = encryptSecret("secreto", key);
    expect(() => decryptSecret(enc, Buffer.alloc(32, 9))).toThrow();
    const parts = enc.split(":");
    parts[3] = Buffer.from("alterado").toString("base64");
    expect(() => decryptSecret(parts.join(":"), key)).toThrow();
  });
});

describe("inicio de sesión de tienda", () => {
  let srv: TestServer;
  beforeAll(async () => {
    srv = await startServer(undefined, { AI_DEMO_MODE: "true" }, { login: false });
  });
  afterAll(() => srv.close());

  it("login correcto: cookie httpOnly 'ses' y datos de la tienda", async () => {
    const t = await loginAsTenant(srv, { name: "Cocinas Norte", username: "norte" });
    expect(t.cookie).toMatch(/^ses=/);
    const r = await srv.post("/api/auth/login", { username: "NORTE", password: TEST_PASSWORD }, "");
    expect(r.res.status).toBe(200);
    expect(r.json).toEqual({ user: { username: "norte", mustChangePassword: false }, tenant: { name: "Cocinas Norte" } });
    const setCookie = r.res.headers.getSetCookie().join(";");
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Lax/);
    const me = await srv.get("/api/auth/me", t.cookie);
    expect(me.res.status).toBe(200);
    expect(me.json.tenant).toEqual({ name: "Cocinas Norte" });
    expect(me.json.quota.design).toEqual({ limit: 10, remaining: 10 });
  });

  it("login incorrecto: mismo mensaje exista o no el usuario", async () => {
    await loginAsTenant(srv, { username: "existe" });
    const wrong = await srv.post("/api/auth/login", { username: "existe", password: "contraseña-mala-1" }, "");
    const ghost = await srv.post("/api/auth/login", { username: "fantasma", password: "contraseña-mala-1" }, "");
    for (const r of [wrong, ghost]) {
      expect(r.res.status).toBe(401);
      expect(r.json).toEqual({ error: "Usuario o contraseña incorrectos." });
      expect(r.res.headers.getSetCookie()).toHaveLength(0);
    }
  });

  it("bloquea tras 5 fallos, incluso con la contraseña correcta, y se libera con el tiempo", async () => {
    await loginAsTenant(srv, { username: "bloqueada" });
    for (let i = 0; i < 5; i++) {
      expect((await srv.post("/api/auth/login", { username: "bloqueada", password: "contraseña-mala-1" }, "")).res.status).toBe(401);
    }
    const locked = await srv.post("/api/auth/login", { username: "bloqueada", password: TEST_PASSWORD }, "");
    expect(locked.res.status).toBe(429);
    srv.clock.t += 16 * 60_000;
    expect((await srv.post("/api/auth/login", { username: "bloqueada", password: TEST_PASSWORD }, "")).res.status).toBe(200);
  });

  it("el Origin ajeno en el login da 403 y el tipo no JSON da 415", async () => {
    const r = await srv.post("/api/auth/login", { username: "a", password: "b" }, "", { Origin: "https://malo.example" });
    expect(r.res.status).toBe(403);
    const form = await fetch(srv.base + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "username=a&password=b" });
    expect(form.status).toBe(415);
  });

  it("logout cierra la sesión; sin sesión /me da 200 con user null", async () => {
    const t = await loginAsTenant(srv);
    expect((await srv.post("/api/auth/logout", {}, t.cookie)).res.status).toBe(200);
    expect((await srv.get("/api/auth/me", t.cookie)).json.user).toBeNull();
    expect((await srv.get("/api/auth/me", "")).json.user).toBeNull();
  });

  it("al iniciar sesión se rota la sesión anterior", async () => {
    const t = await loginAsTenant(srv, { username: "rota" });
    const again = await srv.post("/api/auth/login", { username: "rota", password: TEST_PASSWORD }, t.cookie);
    const fresh = again.res.headers.getSetCookie().map((c) => c.split(";")[0]!).find((c) => c.startsWith("ses=") && c.length > 5)!;
    expect(fresh).not.toBe(t.cookie);
    expect((await srv.get("/api/auth/me", t.cookie)).json.user).toBeNull();
    expect((await srv.get("/api/auth/me", fresh)).res.status).toBe(200);
  });

  it("cambio de contraseña: valida la actual, exige 10 caracteres y cierra otras sesiones", async () => {
    const t = await loginAsTenant(srv, { username: "cambia" });
    const other = (await srv.post("/api/auth/login", { username: "cambia", password: TEST_PASSWORD }, "")).cookie;
    expect((await srv.post("/api/auth/password", { current: "mala-mala-mala", next: "nueva-contraseña-1" }, t.cookie)).res.status).toBe(400);
    expect((await srv.post("/api/auth/password", { current: TEST_PASSWORD, next: "corta" }, t.cookie)).res.status).toBe(400);
    const ok = await srv.post("/api/auth/password", { current: TEST_PASSWORD, next: "nueva-contraseña-1" }, t.cookie);
    expect(ok.res.status).toBe(200);
    expect((await srv.get("/api/auth/me", other)).json.user).toBeNull();
    expect((await srv.post("/api/auth/login", { username: "cambia", password: TEST_PASSWORD }, "")).res.status).toBe(401);
    expect((await srv.post("/api/auth/login", { username: "cambia", password: "nueva-contraseña-1" }, "")).res.status).toBe(200);
  });

  it("caducidad por inactividad (12 h) y absoluta (7 días) con reloj inyectado", async () => {
    const t = await loginAsTenant(srv, { username: "reloj" });
    srv.clock.t += 11 * 3_600_000;
    expect((await srv.get("/api/auth/me", t.cookie)).res.status).toBe(200);
    srv.clock.t += 11 * 3_600_000; // 11 h desde la última actividad
    expect((await srv.get("/api/auth/me", t.cookie)).res.status).toBe(200);
    srv.clock.t += 13 * 3_600_000; // inactiva más de 12 h
    expect((await srv.get("/api/auth/me", t.cookie)).json.user).toBeNull();

    const u = await loginAsTenant(srv, { username: "reloj2" });
    for (let i = 0; i < 15; i++) {
      srv.clock.t += 11 * 3_600_000;
      expect((await srv.get("/api/auth/me", u.cookie)).res.status).toBe(200);
    }
    srv.clock.t += 11 * 3_600_000; // 176 h: más de 7 días en total
    expect((await srv.get("/api/auth/me", u.cookie)).json.user).toBeNull();
  });

  it("no escribe contraseñas en el registro", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    await srv.post("/api/auth/login", { username: "nadie", password: "SecretoQueNoDebeVerse1" }, "");
    const out = spy.mock.calls.flat().join("\n");
    spy.mockRestore();
    expect(out).not.toContain("SecretoQueNoDebeVerse1");
  });
});
