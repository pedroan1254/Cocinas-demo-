import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import compression from "compression";
import Anthropic from "@anthropic-ai/sdk";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { DesignRequestSchema } from "../schema/request";
import { runDesign, DesignFailure, type ProgressStep } from "./ai/designService";
import { estimateCostUsd, type LayoutModel } from "./ai/model";
import type { ServerConfig } from "./env";
import { describeError, log, logUsage } from "./log";
import { MESSAGES } from "./messages";
import { QuotaStore } from "./http/quota";
import { ensureSession } from "./http/session";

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
      filter: (req, res) => !req.path.startsWith("/api/design") && compression.filter(req, res),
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

  app.get("/api/quota", (req, res) => {
    const sid = ensureSession(req, res, config.sessionSecret, config.isProduction);
    const limit = config.limits.designsPerDayPerSession;
    res.json({ limit, remaining: Math.max(0, limit - quota.used(`s:${sid}`)) });
  });

  app.post("/api/design", async (req, res) => {
    const sid = ensureSession(req, res, config.sessionSecret, config.isProduction);
    const ip = ipOf(req);

    const parsed = DesignRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: MESSAGES.invalidInput,
        fields: parsed.error.issues.slice(0, 20).map((i) => ({ path: i.path.join("."), message: i.message })),
      });
      return;
    }

    const sKey = `s:${sid}`;
    const ipKey = `ip:${ip}`;
    if (quota.used(sKey) >= config.limits.designsPerDayPerSession) {
      res.status(429).json({ error: MESSAGES.quotaSession });
      return;
    }
    if (quota.used(ipKey) >= config.limits.designsPerDayPerIp) {
      res.status(429).json({ error: MESSAGES.quotaIp });
      return;
    }
    if (!quota.burst(ipKey, config.limits.burstPerMinutePerIp)) {
      res.status(429).json({ error: MESSAGES.burst });
      return;
    }
    quota.consume(sKey);
    quota.consume(ipKey);

    const controller = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) controller.abort();
    });

    res.status(200);
    res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();
    const send = (obj: unknown) => {
      if (!res.writableEnded) res.write(JSON.stringify(obj) + "\n");
    };

    const started = Date.now();
    try {
      const outcome = await runDesign(parsed.data, model, {
        maxRetries: config.ai.designRetries,
        signal: controller.signal,
        onProgress: (step: ProgressStep, attempt: number) => send({ type: "progress", step, attempt }),
      });
      const costUsd = estimateCostUsd(outcome.usage, config.ai.pricing);
      await logUsage(config.logs.usageFile, {
        event: "design",
        designId: outcome.design.id,
        session: sid.slice(0, 8),
        mode: model.kind,
        model: model.kind === "ai" ? config.ai.model : model.kind,
        layout: parsed.data.brief.layout,
        attempts: outcome.attempts,
        errors: outcome.report.errors.length,
        warnings: outcome.report.warnings.length,
        failures: outcome.failures,
        usage: outcome.usage,
        costUsd: Number(costUsd.toFixed(5)),
        ms: Date.now() - started,
      });
      send({
        type: "result",
        design: outcome.design,
        quota: { limit: config.limits.designsPerDayPerSession, remaining: Math.max(0, config.limits.designsPerDayPerSession - quota.used(sKey)) },
      });
    } catch (err) {
      if (controller.signal.aborted) {
        log("info", "design_aborted", { session: sid.slice(0, 8) });
      } else {
        const message = clientMessageFor(err);
        log("error", "design_failed", { session: sid.slice(0, 8), ms: Date.now() - started, ...describeError(err) });
        if (err instanceof DesignFailure) {
          await logUsage(config.logs.usageFile, {
            event: "design_failed",
            session: sid.slice(0, 8),
            usage: err.usage,
            costUsd: Number(estimateCostUsd(err.usage, config.ai.pricing).toFixed(5)),
          });
        }
        send({ type: "error", message });
      }
      // No se cobra al cliente un diseño que no ha recibido.
      quota.refund(sKey);
      quota.refund(ipKey);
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

function clientMessageFor(err: unknown): string {
  if (err instanceof Anthropic.APIConnectionTimeoutError) return MESSAGES.timeout;
  if (err instanceof Anthropic.RateLimitError) return MESSAGES.busy;
  if (err instanceof Anthropic.InternalServerError) return MESSAGES.busy;
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError || err instanceof Anthropic.NotFoundError) {
    return MESSAGES.unavailable;
  }
  if (err instanceof Anthropic.APIConnectionError) return MESSAGES.busy;
  return MESSAGES.designFailed;
}
