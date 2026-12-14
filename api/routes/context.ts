import type { z } from "zod";
import type { NextFunction, Request, Response } from "express";
import type { KeyChecker } from "../ai/keyCheck";
import type { TenantModels } from "../ai/tenantModels";
import { LoginGuard } from "../auth/loginGuard";
import type { SessionManager } from "../auth/sessions";
import type { ServerConfig } from "../env";
import type { AdminRow, Store, TenantRow, TenantUserRow } from "../db/store";
import type { QuotaStore } from "../http/quota";
import { MESSAGES } from "../messages";
import { PRICING, resolvePricing, type Pricing } from "../../config/pricing";

/** Dependencias compartidas por las rutas. */
export interface Ctx {
  config: ServerConfig;
  store: Store;
  sessions: SessionManager;
  guard: LoginGuard;
  quota: QuotaStore;
  models: TenantModels;
  checkKey: KeyChecker;
  now: () => number;
}

export const ipOf = (req: Request) => req.ip ?? req.socket.remoteAddress ?? "unknown";

export const validationError = (error: z.ZodError) => ({
  error: MESSAGES.invalidInput,
  fields: error.issues.slice(0, 20).map((i) => ({ path: i.path.join("."), message: i.message })),
});

export interface TenantAuth {
  user: TenantUserRow;
  tenant: TenantRow;
}

declare module "express-serve-static-core" {
  interface Locals {
    auth?: TenantAuth;
    admin?: AdminRow;
  }
}

/** Exige sesión de tienda activa. Con `allowMustChange` deja pasar a quien debe cambiar la contraseña. */
export function requireTenant(ctx: Ctx, opts: { allowMustChange?: boolean } = {}) {
  return (req: Request, res: Response, next: NextFunction) => {
    const resolved = ctx.sessions.resolve(req, "tenant");
    const user = resolved ? ctx.store.getUser(resolved.session.subjectId) : null;
    const tenant = user ? ctx.store.getTenant(user.tenantId) : null;
    if (!resolved || !user || !tenant) {
      res.status(401).json({ error: MESSAGES.loginRequired });
      return;
    }
    if (tenant.status !== "active") {
      ctx.store.deleteTenantSessions(tenant.id);
      res.status(403).json({ error: MESSAGES.suspended });
      return;
    }
    if (user.mustChangePassword && !opts.allowMustChange) {
      res.status(403).json({ error: MESSAGES.mustChangePassword, code: "must_change_password" });
      return;
    }
    res.locals.auth = { user, tenant };
    next();
  };
}

export function requireAdmin(ctx: Ctx) {
  return (req: Request, res: Response, next: NextFunction) => {
    const resolved = ctx.sessions.resolve(req, "admin");
    const admin = resolved ? ctx.store.getAdmin(resolved.session.subjectId) : null;
    if (!admin) {
      res.status(401).json({ error: MESSAGES.adminRequired });
      return;
    }
    res.locals.admin = admin;
    next();
  };
}

export const dayRemaining = (ctx: Ctx, tenantId: string, kind: "design" | "refine" | "variants", limit: number) => ({
  limit,
  remaining: Math.max(0, limit - ctx.quota.used(`t:${tenantId}:${kind}`)),
});

export const tenantQuota = (ctx: Ctx, t: TenantRow) => ({
  design: dayRemaining(ctx, t.id, "design", t.limitDesignsDay),
  refine: dayRemaining(ctx, t.id, "refine", t.limitRefinesDay),
  variants: dayRemaining(ctx, t.id, "variants", t.limitVariantsDay),
});

/** Override de precios guardado (JSON propio, pero si estuviera dañado se ignora y se usan los valores por defecto). */
export function tenantPricingOverride(tenant: TenantRow): Record<string, unknown> | null {
  if (!tenant.pricingJson) return null;
  try {
    const v = JSON.parse(tenant.pricingJson) as unknown;
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Sin los tramos del asistente (llevan «infinito», que no viaja en JSON): el navegador los toma de los valores por defecto. */
export const forJson = (p: Pricing): Omit<Pricing, "budgetRanges"> => {
  const { budgetRanges: _omit, ...rest } = p;
  return rest;
};

/** Precios que usa la empresa: los de por defecto con su override encima. */
export const tenantPricing = (tenant: TenantRow): Pricing => resolvePricing(tenantPricingOverride(tenant));
export const defaultPricingForJson = () => forJson(PRICING);
