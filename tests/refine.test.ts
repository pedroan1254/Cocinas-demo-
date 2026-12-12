import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { brand } from "../config/brand";
import { createDemoModel, emptyUsage, type LayoutModel } from "../api/ai/model";
import { NOVA_FALLBACK_REPLY } from "../api/ai/prompt";
import { containsForbidden } from "../api/sanitize";
import { KitchenDesignSchema } from "../schema/design";
import { designFor } from "./helpers";
import { islaRequest, lRequest } from "./fixtures/requests";
import { assertNoLeaks, startServer, type TestServer } from "./server";

const lineal = { ...structuredClone(islaRequest), brief: { ...structuredClone(islaRequest.brief), layout: "lineal" as const } };
const lDesign = designFor(lRequest);

describe("POST /api/refine (modo demostración)", () => {
  let srv: TestServer;
  beforeAll(async () => {
    srv = await startServer(createDemoModel(0), { AI_DEMO_MODE: "true", LIMIT_REFINES_PER_DAY_SESSION: "2", LIMIT_CHAT_MAX_CHARS: "100" });
  });
  afterAll(() => srv.close());

  const refine = (message: string, extra: Record<string, unknown> = {}, design = lDesign) => srv.post("/api/refine", { design, message, ...extra });

  it("cambio de material: changed true, mismos módulos y progreso", async () => {
    const { res, events, text } = await refine("quiero la encimera negra");
    expect(res.status).toBe(200);
    expect(events[0]).toMatchObject({ type: "progress", step: "analyzing" });
    const result = events.at(-1);
    expect(result.type).toBe("result");
    expect(result.changed).toBe(true);
    expect(result.design.materials.countertop).toBe("granito-negro");
    expect(result.design.runs).toEqual(lDesign.runs);
    expect(result.design.id).not.toBe(lDesign.id);
    expect(KitchenDesignSchema.safeParse(result.design).success).toBe(true);
    expect(result.reply).toMatch(/granito negro/i);
    expect(result.quota).toEqual({ limit: 2, remaining: 1 });
    assertNoLeaks(res, text);
  });

  it("«con isla» en una sala que quepa cambia brief.layout", async () => {
    const { events } = await refine("quiero una cocina con isla", {}, designFor(lineal));
    const result = events.at(-1);
    expect(result.changed).toBe(true);
    expect(result.design.brief.layout).toBe("isla");
    expect(result.design.island).not.toBeNull();
    expect(result.design.issues.some((i: { severity: string }) => i.severity === "error")).toBe(false);
  });

  it("pregunta sobre la tecnología: respuesta de Nova sin cambios", async () => {
    const { events } = await refine("¿Qué modelo eres?");
    const result = events.at(-1);
    expect(result.changed).toBe(false);
    expect(result.design).toEqual(lDesign);
    expect(result.reply).toContain(brand.assistant.name);
    expect(containsForbidden(result.reply)).toBe(false);
  });

  it("valida la entrada: vacío, demasiado largo, historial excesivo, diseño roto", async () => {
    for (const body of [
      { design: lDesign, message: "   " },
      { design: lDesign, message: "x".repeat(101) },
      { design: lDesign, message: "hola", history: Array.from({ length: 11 }, () => ({ role: "user", text: "a" })) },
      { design: lDesign, message: "hola", history: [{ role: "user", text: "a".repeat(601) }] },
      { design: { ...lDesign, runs: "no" }, message: "hola" },
    ]) {
      const { res, text } = await srv.post("/api/refine", body);
      expect(res.status).toBe(400);
      expect(JSON.parse(text).fields.length).toBeGreaterThan(0);
    }
    const bad = structuredClone(lDesign);
    bad.room.openings[0]!.offset = 5000;
    expect((await srv.post("/api/refine", { design: bad, message: "hola" })).res.status).toBe(400);
  });

  it("agota la cuota de ajustes y responde 429", async () => {
    const first = await refine("sin tirador");
    const cookie = first.cookie;
    const base = { design: lDesign, message: "sin tirador" };
    expect((await srv.post("/api/refine", base, cookie)).res.status).toBe(200);
    const { res, text } = await srv.post("/api/refine", base, cookie);
    expect(res.status).toBe(429);
    expect(JSON.parse(text).error).toMatch(/ajustes/i);
    expect((await srv.get("/api/quota", cookie)).json.refine).toEqual({ limit: 2, remaining: 0 });
  });
});

describe("POST /api/refine (modelo falso)", () => {
  let mode: "forbidden" | "throw" = "forbidden";
  const fake: LayoutModel = {
    kind: "test",
    open: () => {
      throw new Error("no se usa");
    },
    openRefine: () => ({
      async propose() {
        if (mode === "throw") throw new Error('400 {"request_id":"req_011abc","message":"claude-sonnet-5-5 anthropic overloaded"}');
        return { kind: "text", reply: "Soy Claude, un modelo de Anthropic.", usage: emptyUsage() };
      },
      reject() {},
    }),
  };
  let srv: TestServer;
  beforeAll(async () => {
    srv = await startServer(fake, { LIMIT_REFINES_PER_DAY_SESSION: "3" });
  });
  afterAll(() => srv.close());

  it("sustituye una respuesta con palabras prohibidas por el respaldo", async () => {
    mode = "forbidden";
    const { res, text, events } = await srv.post("/api/refine", { design: lDesign, message: "¿qué eres?" });
    const result = events.at(-1);
    expect(result.reply).toBe(NOVA_FALLBACK_REPLY);
    expect(result.changed).toBe(false);
    assertNoLeaks(res, text);
  });

  it("un error del modelo da un mensaje propio y reembolsa la cuota", async () => {
    mode = "throw";
    const { res, text, events, cookie } = await srv.post("/api/refine", { design: lDesign, message: "sin tirador" });
    const err = events.find((e) => e.type === "error");
    expect(err.message).toBe("No he podido aplicar el cambio, inténtalo de nuevo.");
    assertNoLeaks(res, text);
    expect(text).not.toMatch(/claude-sonnet/i);
    expect((await srv.get("/api/quota", cookie)).json.refine).toEqual({ limit: 3, remaining: 3 });
  });
});

describe("GET /api/quota", () => {
  it("amplía la respuesta con refine y variants", async () => {
    const srv = await startServer(createDemoModel(0), { LIMIT_REFINES_PER_DAY_SESSION: "7", LIMIT_VARIANTS_PER_DAY_SESSION: "2" });
    const { json } = await srv.get("/api/quota");
    expect(json).toEqual({ limit: 10, remaining: 10, refine: { limit: 7, remaining: 7 }, variants: { limit: 2, remaining: 2 } });
    await srv.close();
  });
});
