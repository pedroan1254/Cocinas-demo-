import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { planKitchen } from "../api/ai/demoPlanner";
import { emptyUsage, type LayoutModel } from "../api/ai/model";
import { sanitizeText, containsForbidden } from "../api/sanitize";
import { linealRequest, lRequest } from "./fixtures/requests";
import { startServer, type TestServer } from "./server";

const PROVIDER = /claude|anthropic|sonnet|opus|haiku|request[-_]?id|req_/i;

type Mode = "fix-then-ok" | "throw" | "leak";
let mode: Mode = "fix-then-ok";
const rejections: string[][] = [];

/** Modelo falso: simula una IA que se equivoca la primera vez, falla o intenta filtrar datos. */
const fakeModel: LayoutModel = {
  kind: "test",
  open(req) {
    let calls = 0;
    return {
      async propose() {
        calls++;
        if (mode === "throw") {
          const err = new Error("400 {\"type\":\"error\",\"request_id\":\"req_011abc\",\"message\":\"claude-sonnet-5-5 anthropic overloaded\"}");
          throw err;
        }
        if (mode === "leak") {
          const layout = planKitchen(req);
          layout.notes.summary = "Soy Claude, un modelo de Anthropic. El fregadero va bajo la ventana.";
          layout.notes.warnings = ["Generado con claude-sonnet-5-5."];
          return { input: layout, usage: emptyUsage() };
        }
        if (calls === 1) return { input: { runs: "esto no es un diseño" }, usage: { input: 1000, output: 200, cacheRead: 0, cacheWrite: 0 } };
        return { input: planKitchen(req), usage: { input: 1200, output: 900, cacheRead: 800, cacheWrite: 0 } };
      },
      reject(errors) {
        rejections.push(errors);
      },
    };
  },
};

let srv: TestServer;

beforeAll(async () => {
  srv = await startServer(fakeModel, { LIMIT_DESIGNS_PER_DAY_SESSION: "3", LIMIT_BURST_PER_MINUTE_IP: "50" });
});

afterAll(() => srv.close());

async function design(body: unknown, headers: Record<string, string> = {}) {
  const { res, text, events } = await srv.post("/api/design", body, undefined, headers);
  return { res, text, events };
}

function assertNoLeaks(res: Response, text: string) {
  expect(PROVIDER.test(text)).toBe(false);
  for (const [k, v] of res.headers) {
    expect(PROVIDER.test(k), k).toBe(false);
    expect(PROVIDER.test(v), `${k}: ${v}`).toBe(false);
  }
  expect(res.headers.get("x-powered-by")).toBeNull();
}

describe("API /api/design", () => {
  it("devuelve progreso y diseño; corrige el primer intento inválido", async () => {
    mode = "fix-then-ok";
    rejections.length = 0;
    const { res, text, events } = await design(linealRequest);
    expect(res.status).toBe(200);
    const steps = events.filter((e) => e.type === "progress").map((e) => e.step);
    expect(steps).toContain("analyzing");
    expect(steps).toContain("fixing");
    expect(steps.at(-1)).toBe("done");
    const result = events.find((e) => e.type === "result");
    expect(result.design.runs.length).toBeGreaterThan(0);
    expect(result.quota.limit).toBe(3);
    expect(rejections).toHaveLength(1);
    assertNoLeaks(res, text);
  });

  it("filtra cualquier mención al proveedor en las notas del diseño", async () => {
    mode = "leak";
    const { res, text, events } = await design(lRequest);
    const result = events.find((e) => e.type === "result");
    expect(result.design.notes.summary).toContain("fregadero");
    expect(result.design.notes.summary).not.toMatch(/claude|anthropic/i);
    assertNoLeaks(res, text);
  });

  it("no reenvía errores originales: mensaje propio", async () => {
    mode = "throw";
    const { res, text, events } = await design(linealRequest);
    const err = events.find((e) => e.type === "error");
    expect(err.message).toBe("No hemos podido generar el diseño, inténtalo de nuevo.");
    assertNoLeaks(res, text);
  });

  it("valida la entrada en el servidor", async () => {
    const bad = structuredClone(linealRequest);
    bad.room.length = 50;
    const { res, text } = await design(bad);
    expect(res.status).toBe(400);
    const data = JSON.parse(text);
    expect(data.fields.some((f: { path: string }) => f.path === "room.length")).toBe(true);
  });

  it("rechaza peticiones de otros dominios", async () => {
    const { res } = await design(linealRequest, { Origin: "https://otro-dominio.example" });
    expect(res.status).toBe(403);
  });

  it("aplica el límite diario por tienda (los fallos no cuentan)", async () => {
    mode = "fix-then-ok";
    const local = await startServer(fakeModel, { LIMIT_DESIGNS_PER_DAY_SESSION: "1" });
    expect((await local.post("/api/design", linealRequest)).res.status).toBe(200);
    const second = await local.post("/api/design", linealRequest);
    expect(second.res.status).toBe(429);
    expect(second.json.error).toMatch(/diseños/i);
    await local.close();
  });

  it("sin sesión de tienda responde 401 con mensaje propio", async () => {
    const r = await srv.post("/api/design", linealRequest, "");
    expect(r.res.status).toBe(401);
    expect(r.json.error).toBe("Inicia sesión para diseñar tu cocina.");
  });

  it("endpoints desconocidos devuelven 404 propio", async () => {
    const res = await fetch(`${srv.base}/api/nada`);
    expect(res.status).toBe(404);
    assertNoLeaks(res, await res.text());
  });
});

describe("filtro de texto", () => {
  it("elimina frases que mencionan proveedores o modelos", () => {
    const out = sanitizeText("Te propongo una cocina en L. Uso Claude de Anthropic para pensar. La placa va en la pared B.");
    expect(out).toBe("Te propongo una cocina en L. La placa va en la pared B.");
    expect(containsForbidden(out)).toBe(false);
  });
  it("quita etiquetas HTML", () => {
    expect(sanitizeText("<b>Hola</b> <script>x</script>mundo.")).toBe("Hola xmundo.");
  });
});
