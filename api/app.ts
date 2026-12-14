import { z } from "zod";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import compression from "compression";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { requestFromDesign, refineRequestSchema, VariantsRequestSchema } from "../schema/refine";
import { DesignRequestSchema } from "../schema/request";
import { runDesign, DesignFailure, type ProgressStep } from "./ai/designService";
import { estimateCostUsd, type LayoutModel } from "./ai/model";
import { runRefine } from "./ai/refineService";
import { runVariants } from "./ai/variants";
import type { ServerConfig } from "./env";
import { describeError, log, logUsage } from "./log";
import { MESSAGES } from "./messages";
import { clientMessageFor } from "./http/clientError";
import { QuotaStore, reserveQuota, type QuotaDenied } from "./http/quota";
import { openNdjson } from "./http/stream";
import { checkAiKey, type KeyChecker } from "./ai/keyCheck";
import { createTenantModels, type TenantModels } from "./ai/tenantModels";
import { LoginGuard } from "./auth/loginGuard";
import { SessionManager } from "./auth/sessions";
import { openDb } from "./db";
import { Store, type TenantRow, type UsageKind } from "./db/store";
import { projectsRouter } from "./routes/projects";
import { adminRouter } from "./routes/admin";
import { authRouter } from "./routes/auth";
import { requireTenant, tenantQuota, type Ctx } from "./routes/context";

// Mensajes de validación en español.
z.config(z.locales.es());

/** Rutas con flujo NDJSON: no se comprimen para no retrasar el progreso. */
const STREAMING_PATHS = ["/api/design", "/api/refine", "/api/variants"];

const validationError = (error: z.ZodError) => ({
  error: MESSAGES.invalidInput,
  fields: error.issues.slice(0, 20).map((i) => ({ path: i.path.join("."), message: i.message })),
});

export interface AppDeps {
  config: ServerConfig;
  /** Base de datos. Por defecto, una en memoria (tests). */
  store?: Store;
  /** Si se indica, todas las tiendas usan este modelo (tests). Si no, se usa el de cada tienda. */
  model?: LayoutModel;
  /** Fábrica de modelos por tienda (por defecto, con la clave de cada tienda). */
  models?: TenantModels;
  quota?: QuotaStore;
  /** Comprobador de claves de IA (inyectable en tests). */
  checkKey?: KeyChecker;
  /** Reloj inyectable (sesiones, bloqueo de login, presupuesto). */
  now?: () => number;
  /** Carpeta con el frontend compilado (solo producción). */
  staticDir?: string;
}

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function createApp(deps: AppDeps) {
  const { config, staticDir } = deps;
  const now = deps.now ?? Date.now;
  const quota = deps.quota ?? new QuotaStore(now);
  const store = deps.store ?? new Store(openDb(":memory:"), now);
  const models = deps.models ?? createTenantModels(config);
  const ctx: Ctx = {
    config,
    store,
    quota,
    now,
    models,
    checkKey: deps.checkKey ?? checkAiKey,
    sessions: new SessionManager(store, config.auth, config.isProduction, now),
    guard: new LoginGuard({ maxPerUser: config.auth.loginMaxFailuresPerUser, maxPerIp: config.auth.loginMaxFailuresPerIp, windowMs: config.auth.loginWindowMs }, now),
  };

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy);

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", "data:", "blob:"],
          fontSrc: ["'self'", "data:"],
          connectSrc: ["'self'"],
          workerSrc: ["'self'", "blob:"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'self'"],
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  // Herramienta interna: nada se indexa.
  app.use((_req, res, next) => {
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    next();
  });
  app.use(
    compression({
      // El diseño se envía como flujo de progreso: no se comprime para no retrasarlo.
      filter: (req, res) => !STREAMING_PATHS.some((p) => req.path.startsWith(p)) && compression.filter(req, res),
    }),
  );

  /* ---------- CORS / origen ---------- */
  app.use("/api", (req, res, next) => {
    const origin = req.headers.origin;
    res.setHeader("Vary", "Origin");
    if (origin) {
      const self = `${req.protocol}://${req.get("host")}`;
      const allowed = origin === self || config.allowedOrigins.includes(origin);
      if (!allowed) {
        log("warn", "origin_blocked", { origin });
        res.status(403).json({ error: MESSAGES.forbiddenOrigin });
        return;
      }
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      if (req.method === "OPTIONS") {
        res.status(204).end();
        return;
      }
    }
    res.setHeader("Cache-Control", "no-store");
    // Anti-CSRF: los métodos que modifican datos solo aceptan JSON (un formulario cruzado no puede enviarlo).
    if (UNSAFE_METHODS.has(req.method) && !/^application\/json\b/i.test(req.headers["content-type"] ?? "")) {
      res.status(415).json({ error: MESSAGES.unsupportedMedia });
      return;
    }
    next();
  });

  // Un diseño completo puede rozar los 64 kb: solo los proyectos admiten cuerpos mayores.
  app.use("/api/projects", express.json({ limit: "512kb" }));
  app.use("/api", express.json({ limit: "64kb" }));

  app.use("/api/auth", authRouter(ctx));
  app.use("/api/admin", adminRouter(ctx));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  const needTenant = requireTenant(ctx);

  app.get("/api/quota", needTenant, (_req, res) => {
    const q = tenantQuota(ctx, res.locals.auth!.tenant);
    res.json({ ...q.design, refine: q.refine, variants: q.variants });
  });

  /** Contexto de una llamada de IA ya autorizada: tienda, modelo, cupo y registro de uso. */
  interface Call {
    tenant: TenantRow;
    model: LayoutModel;
    refund: () => void;
    remaining: () => { limit: number; remaining: number };
    /** Registra el uso en la base y en el JSONL. */
    record: (kind: UsageKind, ok: boolean, ms: number, usage: Parameters<typeof estimateCostUsd>[0], extra: Record<string, unknown>) => Promise<void>;
  }

  const QUOTA_BY_KIND = {
    design: { limit: (t: TenantRow) => t.limitDesignsDay, message: MESSAGES.quotaSession },
    refine: { limit: (t: TenantRow) => t.limitRefinesDay, message: MESSAGES.quotaRefine },
    variants: { limit: (t: TenantRow) => t.limitVariantsDay, message: MESSAGES.quotaVariants },
  } as const;

  const costOf = (usage: Parameters<typeof estimateCostUsd>[0]) => Number(estimateCostUsd(usage, config.ai.pricing).toFixed(5));

  /**
   * Autoriza una llamada: modelo de la tienda, presupuesto mensual y cupo (tienda + ráfaga por IP).
   * Si no procede ya ha respondido y devuelve null.
   */
  const beginCall = (req: Request, res: Response, kind: UsageKind): Call | null => {
    const { tenant } = res.locals.auth!;
    const model = deps.model ?? models.getModelForTenant(tenant);
    if (!model) {
      res.status(503).json({ error: MESSAGES.noAiKey });
      return null;
    }
    if (tenant.monthlyBudgetUsd !== null && store.monthCostUsd(tenant.id) >= tenant.monthlyBudgetUsd) {
      res.status(429).json({ error: MESSAGES.budgetExceeded });
      return null;
    }
    const { limit, message } = QUOTA_BY_KIND[kind];
    const key = `t:${tenant.id}:${kind}`;
    const reserved = reserveQuota(quota, {
      sessionKey: key,
      sessionLimit: limit(tenant),
      ipKey: `ip:${req.ip ?? req.socket.remoteAddress ?? "unknown"}`,
      ipLimit: Number.POSITIVE_INFINITY,
      burstLimit: config.limits.burstPerMinutePerIp,
    });
    if (!reserved.ok) {
      const messages: Record<QuotaDenied, string> = { session: message, ip: MESSAGES.quotaIp, burst: MESSAGES.burst };
      res.status(429).json({ error: messages[reserved.reason] });
      return null;
    }
    const modelName = model.kind === "ai" ? models.modelNameFor(tenant) : model.kind;
    return {
      tenant,
      model,
      refund: reserved.refund,
      remaining: () => ({ limit: limit(tenant), remaining: Math.max(0, limit(tenant) - quota.used(key)) }),
      async record(k, ok, ms, usage, extra) {
        const costUsd = costOf(usage);
        try {
          store.recordUsage({
            tenantId: tenant.id,
            kind: k,
            mode: model.kind === "demo" ? "demo" : "ai",
            inputTokens: usage.input,
            outputTokens: usage.output,
            cacheReadTokens: usage.cacheRead,
            cacheWriteTokens: usage.cacheWrite,
            costUsd,
            ok,
            ms,
          });
        } catch (err) {
          log("error", "usage_db_failed", { tenantId: tenant.id, message: (err as Error).message });
        }
        await logUsage(config.logs.usageFile, { event: ok ? k : `${k}_failed`, tenantId: tenant.id, mode: model.kind, model: modelName, ...extra, usage, costUsd, ms });
      },
    };
  };

  app.post("/api/design", needTenant, async (req, res) => {
    const parsed = DesignRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(validationError(parsed.error));
      return;
    }
    const call = beginCall(req, res, "design");
    if (!call) return;
    const tid = call.tenant.id;

    const { send, controller } = openNdjson(res);

    const started = Date.now();
    try {
      const outcome = await runDesign(parsed.data, call.model, {
        maxRetries: config.ai.designRetries,
        signal: controller.signal,
        onProgress: (step: ProgressStep, attempt: number) => send({ type: "progress", step, attempt }),
      });
      await call.record("design", true, Date.now() - started, outcome.usage, {
        designId: outcome.design.id,
        layout: parsed.data.brief.layout,
        attempts: outcome.attempts,
        errors: outcome.report.errors.length,
        warnings: outcome.report.warnings.length,
        failures: outcome.failures,
      });
      send({ type: "result", design: outcome.design, quota: call.remaining() });
    } catch (err) {
      if (controller.signal.aborted) {
        log("info", "design_aborted", { tenantId: tid });
      } else {
        const message = clientMessageFor(err);
        log("error", "design_failed", { tenantId: tid, ms: Date.now() - started, ...describeError(err) });
        if (err instanceof DesignFailure) await call.record("design", false, Date.now() - started, err.usage, {});
        send({ type: "error", message });
      }
      // No se cobra al cliente un diseño que no ha recibido.
      call.refund();
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  const refineSchema = refineRequestSchema(config.limits.chatMaxChars);

  app.post("/api/refine", needTenant, async (req, res) => {
    const parsed = refineSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(validationError(parsed.error));
      return;
    }
    const { design, message, history = [] } = parsed.data;
    const designReq = DesignRequestSchema.safeParse(requestFromDesign(design));
    if (!designReq.success) {
      res.status(400).json(validationError(designReq.error));
      return;
    }

    const call = beginCall(req, res, "refine");
    if (!call) return;
    const tid = call.tenant.id;

    const { send, controller } = openNdjson(res);

    const started = Date.now();
    try {
      const outcome = await runRefine(designReq.data, { design, message, history }, call.model, {
        maxRetries: config.ai.designRetries,
        signal: controller.signal,
        onProgress: (step, attempt) => send({ type: "progress", step, attempt }),
      });
      await call.record("refine", true, Date.now() - started, outcome.usage, {
        designId: outcome.design.id,
        changed: outcome.changed,
        attempts: outcome.attempts,
        errors: outcome.errors,
        warnings: outcome.warnings,
        failures: outcome.failures,
      });
      // Las respuestas de texto (también las de fuera de tema) consumen una unidad de refine a propósito:
      // es disuasorio frente a quien intente usar el chat como asistente general. Solo se reembolsa si hay error.
      if (outcome.offTopic) log("info", "refine_off_topic", { tenantId: tid });
      send({ type: "result", design: outcome.design, reply: outcome.reply, changed: outcome.changed, quota: call.remaining() });
    } catch (err) {
      if (controller.signal.aborted) {
        log("info", "refine_aborted", { tenantId: tid });
      } else {
        log("error", "refine_failed", { tenantId: tid, ms: Date.now() - started, ...describeError(err) });
        if (err instanceof DesignFailure) await call.record("refine", false, Date.now() - started, err.usage, {});
        send({ type: "error", message: clientMessageFor(err, MESSAGES.refineFailed) });
      }
      call.refund();
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  app.post("/api/variants", needTenant, async (req, res) => {
    const parsed = VariantsRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(validationError(parsed.error));
      return;
    }
    const designReq = DesignRequestSchema.safeParse(requestFromDesign(parsed.data.design));
    if (!designReq.success) {
      res.status(400).json(validationError(designReq.error));
      return;
    }

    const call = beginCall(req, res, "variants");
    if (!call) return;
    const tid = call.tenant.id;

    const { send, controller } = openNdjson(res);

    const started = Date.now();
    try {
      const outcome = await runVariants(designReq.data, call.model, {
        maxRetries: config.ai.designRetries,
        signal: controller.signal,
        onProgress: (index, step, attempt) => send({ type: "progress", index, step, attempt }),
        onVariant: (index, d, design) => send({ type: "variant", index, id: d.id, label: d.label, design }),
        onError: (index, d, err) => {
          log("error", "variant_failed", { tenantId: tid, variant: d.id, ...describeError(err) });
          send({ type: "variant-error", index, id: d.id, label: d.label, message: clientMessageFor(err, MESSAGES.variantsFailed) });
        },
      });
      await call.record("variants", outcome.succeeded > 0, Date.now() - started, outcome.usage, { succeeded: outcome.succeeded, failed: outcome.failed });
      // Si no llega ninguna variante, no se cobra la petición.
      if (outcome.succeeded === 0 || controller.signal.aborted) call.refund();
      if (!controller.signal.aborted) send({ type: "done", quota: call.remaining() });
    } catch (err) {
      log("error", "variants_failed", { tenantId: tid, ms: Date.now() - started, ...describeError(err) });
      call.refund();
      if (!controller.signal.aborted) send({ type: "error", message: MESSAGES.variantsFailed });
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  app.use("/api/projects", needTenant, projectsRouter(ctx));

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: MESSAGES.notFound });
  });

  /* ---------- Frontend compilado ---------- */
  if (staticDir && existsSync(staticDir)) {
    const dir = resolve(staticDir);
    app.use(
      "/assets",
      express.static(resolve(dir, "assets"), { immutable: true, maxAge: "1y", fallthrough: false }),
    );
    app.use(express.static(dir, { maxAge: "1h", index: false }));
    app.use((req, res, next) => {
      if ((req.method !== "GET" && req.method !== "HEAD") || req.path.startsWith("/api")) return next();
      // Rutas que parecen archivos (con extensión) y no existen: 404, no el HTML de la app.
      if (/\.[a-z0-9]{1,8}$/i.test(req.path)) {
        res.status(404).type("text/plain").send("No encontrado");
        return;
      }
      res.setHeader("Cache-Control", "no-cache");
      if (req.path === "/admin" || req.path.startsWith("/admin/")) {
        res.setHeader("X-Robots-Tag", "noindex, nofollow");
        res.sendFile(resolve(dir, "admin.html"));
        return;
      }
      res.sendFile(resolve(dir, "index.html"));
    });
  }

  // Errores: nunca se reenvía el detalle original.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = (err as { status?: number; type?: string }).type === "entity.too.large" ? 413 : (err as { status?: number }).status === 400 ? 400 : 500;
    log(status >= 500 ? "error" : "warn", "http_error", describeError(err));
    if (res.headersSent) return;
    res.status(status).json({ error: status === 413 ? MESSAGES.tooLarge : status === 400 ? MESSAGES.invalidInput : MESSAGES.generic });
  });

  return app;
}
