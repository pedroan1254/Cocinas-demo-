import { z } from "zod";
import { Router } from "express";
import { log } from "../log";
import { MESSAGES } from "../messages";
import { dummyHash, hashPassword, passwordProblem, verifyPassword } from "../security/password";
import { forJson, ipOf, requireTenant, tenantPricing, tenantQuota, validationError, type Ctx } from "./context";

const LoginSchema = z.object({ username: z.string().trim().min(1).max(100), password: z.string().min(1).max(200) });
const PasswordSchema = z.object({ current: z.string().min(1).max(200), next: z.string().max(200) });

export function authRouter(ctx: Ctx) {
  const r = Router();

  r.post("/login", async (req, res) => {
    const parsed = LoginSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json(validationError(parsed.error));
      return;
    }
    const { username, password } = parsed.data;
    const ip = ipOf(req);
    if (ctx.guard.blocked("tenant", ip, username)) {
      log("warn", "login_blocked", { scope: "tenant", ip });
      res.status(429).json({ error: MESSAGES.loginLocked });
      return;
    }
    const user = ctx.store.findUserByUsername(username);
    // Se verifica siempre (contra un hash de relleno si no existe): mismo tiempo y misma respuesta.
    const ok = await verifyPassword(password, user ? user.passwordHash : await dummyHash());
    if (!user || !ok) {
      ctx.guard.failure("tenant", ip, username);
      log("warn", "login_failed", { scope: "tenant", ip });
      res.status(401).json({ error: MESSAGES.badCredentials });
      return;
    }
    const tenant = ctx.store.getTenant(user.tenantId)!;
    if (tenant.status !== "active") {
      res.status(403).json({ error: MESSAGES.suspended });
      return;
    }
    ctx.guard.success("tenant", username);
    ctx.store.touchUserLogin(user.id);
    ctx.sessions.create(req, res, "tenant", user.id);
    res.json({ user: { username: user.username, mustChangePassword: user.mustChangePassword }, tenant: { name: tenant.name } });
  });

  r.post("/logout", (req, res) => {
    ctx.sessions.destroy(req, res, "tenant");
    res.json({ ok: true });
  });

  // Sin sesión no es un error: 200 con `user: null` (así la consola del navegador no se llena de 401).
  r.get(
    "/me",
    (req, res, next) => {
      const resolved = ctx.sessions.resolve(req, "tenant");
      const user = resolved ? ctx.store.getUser(resolved.session.subjectId) : null;
      if (!user || !ctx.store.getTenant(user.tenantId)) {
        res.json({ user: null });
        return;
      }
      next();
    },
    requireTenant(ctx, { allowMustChange: true }),
    (_req, res) => {
      const { user, tenant } = res.locals.auth!;
      res.json({
        user: { username: user.username, mustChangePassword: user.mustChangePassword },
        tenant: { name: tenant.name },
        quota: tenantQuota(ctx, tenant),
        pricing: forJson(tenantPricing(tenant)),
      });
    },
  );

  r.post("/password", requireTenant(ctx, { allowMustChange: true }), async (req, res) => {
    const parsed = PasswordSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json(validationError(parsed.error));
      return;
    }
    const { user } = res.locals.auth!;
    const { current, next } = parsed.data;
    const ip = ipOf(req);
    if (ctx.guard.blocked("password", ip, user.id)) {
      res.status(429).json({ error: MESSAGES.loginLocked });
      return;
    }
    if (!(await verifyPassword(current, user.passwordHash))) {
      ctx.guard.failure("password", ip, user.id);
      res.status(400).json({ error: MESSAGES.wrongCurrentPassword });
      return;
    }
    const problem = passwordProblem(next);
    if (problem) {
      res.status(400).json({ error: problem });
      return;
    }
    if (next === current) {
      res.status(400).json({ error: MESSAGES.samePassword });
      return;
    }
    ctx.store.setUserPassword(user.id, await hashPassword(next), false);
    // Se cierran todas las sesiones y se abre una nueva para este navegador.
    ctx.store.deleteSubjectSessions("tenant", user.id);
    ctx.sessions.create(req, res, "tenant", user.id);
    res.json({ ok: true });
  });

  return r;
}
