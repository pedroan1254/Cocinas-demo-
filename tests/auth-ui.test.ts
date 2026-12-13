import { describe, expect, it, vi } from "vitest";
import { ApiError, NO_AI_MESSAGE, classifyApiError, toQuotaInfo, toSessionInfo } from "../ui/api";
import { createAuthStore } from "../ui/components/auth";
import { MIN_PASSWORD_LENGTH, checkNewPassword } from "../ui/components/passwordRules";
import { brand } from "../config/brand";

describe("clasificador de errores de la API", () => {
  it("reconoce 401, cambio de contraseña y 503", () => {
    expect(classifyApiError(401)).toBe("login_required");
    expect(classifyApiError(403, "must_change_password")).toBe("must_change_password");
    expect(classifyApiError(503)).toBe("no_ai");
  });
  it("el resto es «other» (un 403 sin código es cuenta suspendida)", () => {
    expect(classifyApiError(403)).toBe("other");
    expect(classifyApiError(403, "otro")).toBe("other");
    expect(classifyApiError(400)).toBe("other");
    expect(classifyApiError(429)).toBe("other");
    expect(classifyApiError(500)).toBe("other");
    expect(classifyApiError(0)).toBe("other");
  });
  it("ApiError guarda status, code y kind", () => {
    const e = new ApiError("x", 403, [], "must_change_password");
    expect(e).toMatchObject({ status: 403, code: "must_change_password", kind: "must_change_password" });
  });
  it("el mensaje de 503 usa el nombre de marca", () => {
    expect(NO_AI_MESSAGE).toBe(`Tu tienda todavía no tiene el diseñador activado. Contacta con ${brand.name} para activarlo.`);
  });
});

describe("lectura de /api/auth/me", () => {
  it("convierte el cupo anidado en el plano de la interfaz", () => {
    const q = toQuotaInfo({ design: { limit: 5, remaining: 3 }, refine: { limit: 20, remaining: 18 }, variants: { limit: 2, remaining: 0 } });
    expect(q).toEqual({ limit: 5, remaining: 3, refine: { limit: 20, remaining: 18 }, variants: { limit: 2, remaining: 0 } });
  });
  it("rellena con el cupo de diseños los que falten y rechaza formas raras", () => {
    expect(toQuotaInfo({ design: { limit: 5, remaining: 5 } })?.refine).toEqual({ limit: 5, remaining: 5 });
    expect(toQuotaInfo(null)).toBeNull();
    expect(toQuotaInfo({ design: { limit: "5" } })).toBeNull();
  });
  it("lee la sesión y exige usuario y tienda", () => {
    expect(toSessionInfo({ user: { username: "sur", mustChangePassword: true }, tenant: { name: "Cocinas Sur" } })).toEqual({ username: "sur", mustChangePassword: true, tenantName: "Cocinas Sur" });
    expect(toSessionInfo({ user: { username: "sur" }, tenant: { name: "X" } })?.mustChangePassword).toBe(false);
    expect(toSessionInfo({ user: {} })).toBeNull();
    expect(toSessionInfo({ user: null })).toBeNull();
  });
});

describe("estado de sesión", () => {
  const info = { username: "sur", tenantName: "Cocinas Sur", mustChangePassword: false };
  it("sin consultar se deja intentar; sin sesión o con cambio pendiente, no", () => {
    const s = createAuthStore();
    expect(s.canDesign()).toBe(true);
    s.setAnon();
    expect(s.canDesign()).toBe(false);
    s.setUser({ ...info, mustChangePassword: true });
    expect(s.canDesign()).toBe(false);
    s.passwordChanged();
    expect(s.canDesign()).toBe(true);
    expect(s.get()).toMatchObject({ status: "user", tenantName: "Cocinas Sur", mustChange: false });
  });
  it("avisa a los suscriptores y permite darse de baja", () => {
    const s = createAuthStore();
    const fn = vi.fn();
    const off = s.subscribe(fn);
    s.setUser(info);
    off();
    s.setAnon();
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it("la acción pendiente se entrega una sola vez y la última gana", () => {
    const s = createAuthStore();
    const a = vi.fn();
    const b = vi.fn();
    s.setPending(a);
    s.setPending(b);
    s.takePending()?.();
    expect(s.takePending()).toBeNull();
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledOnce();
    s.setPending(a);
    s.clearPending();
    expect(s.takePending()).toBeNull();
  });
});

describe("requisitos de la contraseña nueva", () => {
  const ok = "una-contraseña-larga";
  it("acepta una válida", () => {
    expect(checkNewPassword("temporal-123", ok, ok)).toEqual({ met: [true, true], problem: null });
  });
  it("detecta cada problema en orden", () => {
    expect(checkNewPassword("", ok, ok).problem).toMatch(/actual/);
    expect(checkNewPassword("a", "corta", "corta")).toMatchObject({ met: [false, true], problem: expect.stringContaining(String(MIN_PASSWORD_LENGTH)) });
    expect(checkNewPassword(ok, ok, ok)).toMatchObject({ met: [true, false], problem: expect.stringMatching(/distinta/) });
    expect(checkNewPassword("a", ok, ok + "x").problem).toMatch(/no coinciden/);
  });
});
