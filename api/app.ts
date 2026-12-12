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
import { ensureSession } from "./http/session";
import { openNdjson } from "./http/stream";

/** Rutas con flujo NDJSON: no se comprimen para no retrasar el progreso. */
const STREAMING_PATHS = ["/api/design", "/api/refine", "/api/variants"];

const validationError = (error: z.ZodError) => ({
  error: MESSAGES.invalidInput,
  fields: error.issues.slice(0, 20).map((i) => ({ path: i.path.join("."), message: i.message })),
});

export interface AppDeps {
  config: ServerConfig;
  model: LayoutModel;
  quota?: QuotaStore;
  /** Carpeta con el frontend compilado (solo producción). */
  staticDir?: string;
}

export function createApp({ config, model, quota = new QuotaStore(), staticDir }: AppDeps) {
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
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      if (req.method === "OPTIONS") {
        res.status(204).end();
        return;
      }
    }
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  app.use("/api", express.json({ limit: "64kb" }));

  const ipOf = (req: Request) => req.ip ?? req.socket.remoteAddress ?? "unknown";

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  const remaining = (key: string, limit: number) => ({ limit, remaining: Math.max(0, limit - quota.used(key)) });

  app.get("/api/quota", (req, res) => {
    const sid = ensureSession(req, res, config.sessionSecret, config.isProduction);
    const { limits } = config;
    res.json({
      ...remaining(`s:${sid}`, limits.designsPerDayPerSession),
      refine: remaining(`r:${sid}`, limits.refinesPerDayPerSession),
      variants: remaining(`v:${sid}`, limits.variantsPerDayPerSession),
    });
  });

  /**
   * Comprueba y consume el cupo (sesión + IP + ráfaga). Si no hay cupo ya ha respondido 429
   * y devuelve null; si lo hay, devuelve cómo reembolsarlo y cuánto queda.
   */
  const takeQuota = (
    req: Request,
    res: Response,
    q: { sessionKey: string; sessionLimit: number; sessionMessage: string },
  ): { refund: () => void; remaining: () => { limit: number; remaining: number } } | null => {
    const ip = ipOf(req);
    const reserved = reserveQuota(quota, {
      sessionKey: q.sessionKey,
      sessionLimit: q.sessionLimit,
      ipKey: `ip:${ip}`,
      ipLimit: config.limits.designsPerDayPerIp,
      burstLimit: config.limits.burstPerMinutePerIp,
    });
    if (!reserved.ok) {
      const messages: Record<QuotaDenied, string> = { session: q.sessionMessage, ip: MESSAGES.quotaIp, burst: MESSAGES.burst };
      res.status(429).json({ error: messages[reserved.reason] });
      return null;
    }
    return { refund: reserved.refund, remaining: () => remaining(q.sessionKey, q.sessionLimit) };
  };

  const costOf = (usage: Parameters<typeof estimateCostUsd>[0]) => Number(estimateCostUsd(usage, config.ai.pricing).toFixed(5));
  const modelName = () => (model.kind === "ai" ? config.ai.model : model.kind);

  app.post("/api/design", async (req, res) => {
    const sid = ensureSession(req, res, config.sessionSecret, config.isProduction);

    const parsed = DesignRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(validationError(parsed.error));
      return;
    }

    const sKey = `s:${sid}`;
    const q = takeQuota(req, res, { sessionKey: sKey, sessionLimit: config.limits.designsPerDayPerSession, sessionMessage: MESSAGES.quotaSession });
    if (!q) return;

    const { send, controller } = openNdjson(res);

    const started = Date.now();
    try {
      const outcome = await runDesign(parsed.data, model, {
        maxRetries: config.ai.designRetries,
        signal: controller.signal,
        onProgress: (step: ProgressStep, attempt: number) => send({ type: "progress", step, attempt }),
      });
      await logUsage(config.logs.usageFile, {
        event: "design",
        designId: outcome.design.id,
        session: sid.slice(0, 8),
        mode: model.kind,
        model: modelName(),
        layout: parsed.data.brief.layout,
        attempts: outcome.attempts,
        errors: outcome.report.errors.length,
        warnings: outcome.report.warnings.length,
        failures: outcome.failures,
        usage: outcome.usage,
        costUsd: costOf(outcome.usage),
        ms: Date.now() - started,
      });
      send({ type: "result", design: outcome.design, quota: q.remaining() });
    } catch (err) {
      if (controller.signal.aborted) {
        log("info", "design_aborted", { session: sid.slice(0, 8) });
      } else {
        const message = clientMessageFor(err);
        log("error", "design_failed", { session: sid.slice(0, 8), ms: Date.now() - started, ...describeError(err) });
        if (err instanceof DesignFailure) {
          await logUsage(config.logs.usageFile, { event: "design_failed", session: sid.slice(0, 8), usage: err.usage, costUsd: costOf(err.usage) });
        }
        send({ type: "error", message });
      }
      // No se cobra al cliente un diseño que no ha recibido.
      q.refund();
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  const refineSchema = refineRequestSchema(config.limits.chatMaxChars);

  app.post("/api/refine", async (req, res) => {
    const sid = ensureSession(req, res, config.sessionSecret, config.isProduction);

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

    const q = takeQuota(req, res, {
      sessionKey: `r:${sid}`,
      sessionLimit: config.limits.refinesPerDayPerSession,
      sessionMessage: MESSAGES.quotaRefine,
    });
    if (!q) return;

    const { send, controller } = openNdjson(res);

    const started = Date.now();
    try {
      const outcome = await runRefine(designReq.data, { design, message, history }, model, {
        maxRetries: config.ai.designRetries,
        signal: controller.signal,
        onProgress: (step, attempt) => send({ type: "progress", step, attempt }),
      });
      await logUsage(config.logs.usageFile, {
        event: "refine",
        designId: outcome.design.id,
        session: sid.slice(0, 8),
        mode: model.kind,
        model: modelName(),
        changed: outcome.changed,
        attempts: outcome.attempts,
        errors: outcome.errors,
        warnings: outcome.warnings,
        failures: outcome.failures,
        usage: outcome.usage,
        costUsd: costOf(outcome.usage),
        ms: Date.now() - started,
      });
            // Las respuestas de texto (también las de fuera de tema) consumen una unidad de refine a propósito:
      // es disuasorio frente a quien intente usar el chat como asistente general. Solo se reembolsa si hay error.
      if (outcome.offTopic) log("info", "refine_off_topic", { session: sid.slice(0, 8) });
send({ type: "result", design: outcome.design, reply: outcome.reply, changed: outcome.changed, quota: q.remaining() });
    } catch (err) {
      if (controller.signal.aborted) {
        log("info", "refine_aborted", { session: sid.slice(0, 8) });
      } else {
        log("error", "refine_failed", { session: sid.slice(0, 8), ms: Date.now() - started, ...describeError(err) });
        if (err instanceof DesignFailure) {
          await logUsage(config.logs.usageFile, { event: "refine_failed", session: sid.slice(0, 8), usage: err.usage, costUsd: costOf(err.usage) });
        }
        send({ type: "error", message: clientMessageFor(err, MESSAGES.refineFailed) });
      }
      q.refund();
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  app.post("/api/variants", async (req, res) => {
    const sid = ensureSession(req, res, config.sessionSecret, config.isProduction);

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

    const q = takeQuota(req, res, {
      sessionKey: `v:${sid}`,
      sessionLimit: config.limits.variantsPerDayPerSession,
      sessionMessage: MESSAGES.quotaVariants,
    });
    if (!q) return;

    const { send, controller } = openNdjson(res);

    const started = Date.now();
    try {
      const outcome = await runVariants(designReq.data, model, {
        maxRetries: config.ai.designRetries,
        signal: controller.signal,
        onProgress: (index, step, attempt) => send({ type: "progress", index, step, attempt }),
        onVariant: (index, d, design) => send({ type: "variant", index, id: d.id, label: d.label, design }),
        onError: (index, d, err) => {
          log("error", "variant_failed", { session: sid.slice(0, 8), variant: d.id, ...describeError(err) });
          send({ type: "variant-error", index, id: d.id, label: d.label, message: clientMessageFor(err, MESSAGES.variantsFailed) });
        },
      });
      await logUsage(config.logs.usageFile, {
        event: "variants",
        session: sid.slice(0, 8),
        mode: model.kind,
        model: modelName(),
        succeeded: outcome.succeeded,
        failed: outcome.failed,
        usage: outcome.usage,
        costUsd: costOf(outcome.usage),
        ms: Date.now() - started,
      });
      // Si no llega ninguna variante, no se cobra la petición.
      if (outcome.succeeded === 0 || controller.signal.aborted) q.refund();
      if (!controller.signal.aborted) send({ type: "done", quota: q.remaining() });
    } catch (err) {
      log("error", "variants_failed", { session: sid.slice(0, 8), ms: Date.now() - started, ...describeError(err) });
      q.refund();
      if (!controller.signal.aborted) send({ type: "error", message: MESSAGES.variantsFailed });
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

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
      res.setHeader("Cache-Control", "no-cache");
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
