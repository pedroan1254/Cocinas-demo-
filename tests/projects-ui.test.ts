import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../ui/api";
import { validateClientForm } from "../ui/components/clientDialog";
import { limitMessage } from "../ui/components/projectsView";
import { getCurrentProject, setCurrentProject } from "../ui/projectContext";
import { buildSaveBody, clientFromForm, toProject, toSummary } from "../ui/projectsApi";
import { createProjectSync, type SyncState } from "../ui/projectSync";
import { buildHash, designHash, parseHash, sameRoute, workspaceHash } from "../ui/routes";
import { clearAllLocal, clearPending, forgetProject, hasPending, loadChat, loadDesign, loadRequest, markPending, requestFromDesign, saveChat, saveDesign, saveRequest, stateKey, defaultRequest } from "../ui/state";
import { timeAgo } from "../ui/timeAgo";
import { designFor } from "./helpers";
import { linealRequest } from "./fixtures/requests";

describe("rutas con hash", () => {
  it("interpreta las tres rutas", () => {
    expect(parseHash("#proyectos")).toEqual({ name: "projects" });
    expect(parseHash("#proyecto/abc-123")).toEqual({ name: "workspace", id: "abc-123" });
    expect(parseHash("#proyecto/abc-123/disenar")).toEqual({ name: "design", id: "abc-123" });
    expect(parseHash("#/proyecto/abc/disenar/")).toEqual({ name: "design", id: "abc" });
  });
  it("lo desconocido o inválido vuelve a la lista de proyectos", () => {
    for (const h of ["", "#", "#resultado", "#disenar", "#proyecto", "#proyecto/", "#proyecto/a/b", "#proyecto/a/disenar/x", "#proyecto/a b", "#proyecto/%E0%A4%A", "#proyecto/../x"]) {
      expect(parseHash(h)).toEqual({ name: "projects" });
    }
  });
  it("construir y volver a leer da la misma ruta", () => {
    const id = "0b9e6f3a-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
    for (const r of [{ name: "projects" }, { name: "design", id }, { name: "workspace", id }] as const) {
      expect(parseHash(buildHash(r))).toEqual(r);
    }
    expect(designHash("x")).toBe("#proyecto/x/disenar");
    expect(workspaceHash("x")).toBe("#proyecto/x");
    expect(sameRoute(parseHash("#proyecto/x"), { name: "workspace", id: "x" })).toBe(true);
  });
});

describe("estado local por proyecto", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      key: (i: number) => [...store.keys()][i] ?? null,
      get length() {
        return store.size;
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("las claves incluyen el id del proyecto y son distintas por tipo", () => {
    expect(stateKey("diseno", "a")).not.toBe(stateKey("diseno", "b"));
    expect(stateKey("diseno", "a")).not.toBe(stateKey("chat", "a"));
    expect(stateKey("formulario", "p1")).toContain("p1");
  });
  it("los proyectos no se mezclan", () => {
    const d = designFor(linealRequest);
    saveDesign("a", d);
    saveRequest("a", { ...defaultRequest(), brief: { ...defaultRequest().brief, comments: "solo A" } });
    saveChat("a", { designId: d.id, messages: [{ id: "1", role: "user", text: "hola" }] });
    expect(loadDesign("a")?.id).toBe(d.id);
    expect(loadRequest("a")?.brief.comments).toBe("solo A");
    expect(loadChat("a")?.messages).toHaveLength(1);
    expect(loadDesign("b")).toBeNull();
    expect(loadRequest("b")).toBeNull();
    expect(loadChat("b")).toBeNull();
  });
  it("marca de pendiente, olvidar un proyecto y limpiar todo", () => {
    markPending("a");
    saveDesign("a", designFor(linealRequest));
    saveDesign("b", designFor(linealRequest));
    store.set("cocina:diseno:v1", "{}");
    store.set("otra-cosa", "x");
    expect(hasPending("a")).toBe(true);
    clearPending("a");
    expect(hasPending("a")).toBe(false);
    forgetProject("a");
    expect(loadDesign("a")).toBeNull();
    expect(loadDesign("b")).not.toBeNull();
    clearAllLocal();
    expect(loadDesign("b")).toBeNull();
    expect(store.has("cocina:diseno:v1")).toBe(false);
    expect(store.get("otra-cosa")).toBe("x");
  });
  it("reconstruye el formulario a partir de un diseño", () => {
    const d = designFor(linealRequest);
    const req = requestFromDesign(d);
    expect(req?.room.length).toBe(d.room.length);
    expect(req?.brief.layout).toBe(d.brief.layout);
    expect(requestFromDesign(null)).toBeNull();
  });
});

describe("guardado automático", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const make = (save: () => Promise<void>) => {
    const states: SyncState[] = [];
    const sync = createProjectSync({ save, onState: (s) => states.push(s), delay: 1500 });
    return { sync, states };
  };

  it("espera 1,5 s tras el último cambio y agrupa varios en un solo envío", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { sync, states } = make(save);
    sync.schedule();
    await vi.advanceTimersByTimeAsync(1000);
    sync.schedule();
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(600);
    expect(save).toHaveBeenCalledTimes(1);
    expect(states).toEqual(["saving", "saved"]);
  });
  it("no solapa peticiones: un cambio durante el envío provoca otro envío después", async () => {
    let release!: () => void;
    let running = 0;
    let maxRunning = 0;
    const save = vi.fn(async () => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      await new Promise<void>((r) => (release = r));
      running--;
    });
    const { sync } = make(save);
    sync.schedule();
    await vi.advanceTimersByTimeAsync(1500);
    expect(save).toHaveBeenCalledTimes(1);
    sync.schedule();
    await vi.advanceTimersByTimeAsync(2000);
    expect(save).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(10);
    expect(save).toHaveBeenCalledTimes(2);
    release();
    await vi.advanceTimersByTimeAsync(10);
    expect(maxRunning).toBe(1);
    expect(sync.isDirty()).toBe(false);
  });
  it("sin red marca «offline», conserva el cambio y reintenta con retry()", async () => {
    const save = vi.fn().mockRejectedValueOnce(new ApiError("sin red")).mockResolvedValue(undefined);
    const { sync, states } = make(save);
    sync.schedule();
    await vi.advanceTimersByTimeAsync(1500);
    expect(states.at(-1)).toBe("offline");
    expect(sync.isDirty()).toBe(true);
    sync.retry();
    await vi.advanceTimersByTimeAsync(10);
    expect(save).toHaveBeenCalledTimes(2);
    expect(states.at(-1)).toBe("saved");
    expect(sync.isDirty()).toBe(false);
  });
  it("un rechazo del servidor es «error» y flush() devuelve false", async () => {
    const save = vi.fn().mockRejectedValue(new ApiError("No válido", 400));
    const { sync, states } = make(save);
    sync.schedule();
    expect(await sync.flush()).toBe(false);
    expect(states.at(-1)).toBe("error");
    expect(sync.getError()?.message).toBe("No válido");
  });
  it("flush() envía ya lo pendiente sin esperar", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { sync } = make(save);
    sync.schedule();
    expect(await sync.flush()).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(save).toHaveBeenCalledTimes(1);
  });
});

describe("datos de proyecto", () => {
  const design = designFor(linealRequest);
  it("el cuerpo de guardado omite vacíos y calcula el total orientativo", () => {
    const body = buildSaveBody({ title: "Cocina de Ana", status: "presentado", client: { name: "Ana", phone: null, email: "a@b.es", address: null, notes: "" }, design });
    expect(body.client).toEqual({ name: "Ana", email: "a@b.es", privacyInformed: true });
    expect(body.quoteTotal).toBeGreaterThan(0);
    expect(body.status).toBe("presentado");
    expect(buildSaveBody({ title: "", status: "borrador", client: { name: "Ana", phone: null, email: null, address: null, notes: null }, design: null }).quoteTotal).toBeNull();
  });
  it("lee proyectos del servidor con valores por defecto seguros", () => {
    expect(toSummary({ id: "x", client: { name: "Ana" }, status: "raro" })).toMatchObject({ id: "x", status: "borrador", hasDesign: false, quoteTotal: null });
    expect(toSummary({})).toBeNull();
    const full = toProject({ id: "x", title: "T", client: { name: "Ana", address: "Calle 1" }, design, status: "aceptado" });
    expect(full?.design?.id).toBe(design.id);
    expect(full?.client.address).toBe("Calle 1");
    expect(toProject({ id: "x", design: { roto: true } })?.design).toBeNull();
  });
  it("el formulario de ficha pasa a datos con nulos", () => {
    expect(clientFromForm({ name: " Ana ", phone: "", email: " a@b.es ", address: "", notes: "" })).toEqual({ name: "Ana", phone: null, email: "a@b.es", address: null, notes: null });
  });
  it("el contexto del proyecto actual se copia al leerlo", () => {
    expect(getCurrentProject()).toBeNull();
    setCurrentProject({ id: "1", title: "T", status: "borrador", client: { name: "Ana", phone: null, email: null, address: null } });
    const a = getCurrentProject()!;
    a.client.name = "Otro";
    expect(getCurrentProject()?.client.name).toBe("Ana");
    setCurrentProject(null);
    expect(getCurrentProject()).toBeNull();
  });
});

describe("ficha del cliente", () => {
  const ok = { title: "", name: "Marta Ruiz", phone: "", email: "", address: "", notes: "", privacy: true };
  it("acepta solo el nombre y la casilla de privacidad", () => {
    expect(validateClientForm(ok).size).toBe(0);
  });
  it("exige nombre y la confirmación de privacidad", () => {
    const e = validateClientForm({ ...ok, name: "", privacy: false });
    expect(e.get("name")).toBeTruthy();
    expect(e.get("privacyInformed")).toMatch(/informado/);
  });
  it("valida teléfono, correo y título", () => {
    const e = validateClientForm({ ...ok, phone: "abc", email: "no-es-correo", title: "x".repeat(130) });
    expect(e.get("phone")).toBeTruthy();
    expect(e.get("email")).toBe("Correo no válido.");
    expect(e.get("title")).toMatch(/120/);
  });
});

describe("lista de proyectos", () => {
  it("avisa al acercarse al máximo y al llegar", () => {
    expect(limitMessage(10, 200)).toBeNull();
    expect(limitMessage(180, 200)).toMatch(/180 de 200/);
    expect(limitMessage(200, 200)).toMatch(/máximo/);
  });
  it("«Modificado hace…» en español", () => {
    const now = new Date("2026-06-15T12:00:00Z").getTime();
    const ago = (ms: number) => new Date(now - ms).toISOString();
    expect(timeAgo(ago(10_000), now)).toBe("hace un momento");
    expect(timeAgo(ago(5 * 60_000), now)).toBe("hace 5 min");
    expect(timeAgo(ago(3 * 3_600_000), now)).toBe("hace 3 h");
    expect(timeAgo(ago(26 * 3_600_000), now)).toBe("ayer");
    expect(timeAgo(ago(4 * 86_400_000), now)).toBe("hace 4 días");
    expect(timeAgo(ago(15 * 86_400_000), now)).toBe("hace 2 semanas");
    expect(timeAgo("no-es-fecha", now)).toBe("");
  });
});
