import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../api/app";
import { loadConfig } from "../api/env";
import { planKitchen } from "../api/ai/demoPlanner";
import { emptyUsage, type LayoutModel } from "../api/ai/model";
import { QuotaStore } from "../api/http/quota";
import { sanitizeText, containsForbidden } from "../api/sanitize";
import { linealRequest, lRequest } from "./fixtures/requests";

const PROVIDER = /claude|anthropic|sonnet|opus|haiku|request[-_]?id|req_/i;
const logDir = mkdtempSync(join(tmpdir(), "cocinas-test-"));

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

let server: Server;
let base = "";
const quota = new QuotaStore();

beforeAll(async () => {
  const config = loadConfig({
    NODE_ENV: "test",
    AI_DEMO_MODE: "false",
    AI_API_KEY: "test-key",
    LIMIT_DESIGNS_PER_DAY_SESSION: "3",
    LIMIT_BURST_PER_MINUTE_IP: "50",
    USAGE_LOG_FILE: join(logDir, "usage.jsonl"),
  });
  const app = createApp({ config, model: fakeModel, quota });
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function design(body: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}/api/design`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  const text = await res.text();
  return { res, text, events: res.headers.get("content-type")?.includes("ndjson") ? text.trim().split("\n").map((l) => JSON.parse(l)) : [] };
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
    const { res, text, events } = await design(linealRequest, { Cookie: "" });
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

  it("aplica el límite diario por sesión (los fallos no cuentan)", async () => {
    mode = "fix-then-ok";
    const local = new QuotaStore();
    const config = loadConfig({ NODE_ENV: "test", AI_API_KEY: "x", LIMIT_DESIGNS_PER_DAY_SESSION: "1", USAGE_LOG_FILE: join(logDir, "u2.jsonl") });
    const app = createApp({ config, model: fakeModel, quota: local });
    const srv = await new Promise<Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/design`;
    const post = (cookie?: string) =>
      fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(linealRequest) });
    const first = await post();
    const cookie = first.headers.get("set-cookie")!.split(";")[0]!;
    await first.text();
    const second = await post(cookie);
    expect(second.status).toBe(429);
    expect((await second.json()).error).toMatch(/diseños/i);
    await new Promise<void>((r) => srv.close(() => r()));
  });

  it("endpoints desconocidos devuelven 404 propio", async () => {
    const res = await fetch(`${base}/api/variants`);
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
