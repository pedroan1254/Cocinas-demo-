import { z } from "zod";
import { Router } from "express";
import { log } from "../log";
import { MESSAGES } from "../messages";
import { dayStart, monthStart, type TenantRow, type TenantUserRow, type UsageTotals } from "../db/store";
import { dummyHash, generatePassword, hashPassword, MIN_PASSWORD_LENGTH, passwordProblem, verifyPassword } from "../security/password";
import { encryptSecret, decryptSecret } from "../security/secrets";
import { PricingOverrideSchema, compactOverride } from "../../schema/pricing";
import { defaultPricingForJson, forJson, ipOf, requireAdmin, tenantPricing, tenantPricingOverride, validationError, type Ctx } from "./context";

const DAY = 86_400_000;
const ZERO: UsageTotals = { calls: 0, failed: 0, costUsd: 0 };

const LoginSchema = z.object({ email: z.string().trim().min(1).max(200), password: z.string().min(1).max(200) });

export function adminRouter(ctx: Ctx) {
  const r = Router();
  const { store, config } = ctx;

  /* ---------- esquemas (mensajes en español) ---------- */
  const modelSchema = z
    .string()
    .trim()
    .refine((m) => config.ai.allowedModels.includes(m), "Modelo no permitido.");
  const keySchema = z
    .string("Indica la clave de IA.")
    .trim()
    .min(20, "La clave de IA no parece válida.")
    .max(300, "La clave de IA es demasiado larga.")
    .regex(/^\S+$/, "La clave de IA no puede tener espacios.");
  const passwordSchema = z.string().max(200, "La contraseña es demasiado larga.").superRefine((v, c) => {
    const p = passwordProblem(v);
    if (p) c.addIssue({ code: "custom", message: p });
  });
  const optText = (max: number) => z.string().trim().max(max, `Máximo ${max} caracteres.`);
  const limit = z.number("Debe ser un número.").int("Debe ser un número entero.").min(0, "No puede ser negativo.").max(100_000, "Valor demasiado alto.");

  const editable = {
    name: z.string("Indica el nombre de la tienda.").trim().min(2, "El nombre es demasiado corto.").max(100, "Máximo 100 caracteres."),
    contactEmail: z.union([z.literal("").transform(() => null), z.email("Correo no válido.").max(200)]).nullable(),
    contactPhone: optText(30).transform((v) => v || null).nullable(),
    aiModel: modelSchema.nullable(),
    limitDesignsDay: limit,
    limitRefinesDay: limit,
    limitVariantsDay: limit,
    monthlyBudgetUsd: z.number("Debe ser un número.").positive("Debe ser mayor que 0.").max(1_000_000, "Valor demasiado alto.").nullable(),
    notes: optText(2000),
  };

  const CreateSchema = z
    .object({
      name: editable.name,
      contactEmail: editable.contactEmail.optional(),
      contactPhone: editable.contactPhone.optional(),
      username: z
        .string("Indica el usuario.")
        .trim()
        .min(3, "El usuario debe tener al menos 3 caracteres.")
        .max(40, "El usuario puede tener como máximo 40 caracteres.")
        .regex(/^[A-Za-z0-9._-]+$/, "Solo letras, números, punto, guion y guion bajo."),
      password: passwordSchema.optional(),
      mustChangePassword: z.boolean().optional(),
      aiKey: keySchema.optional(),
      aiModel: editable.aiModel.optional(),
      limitDesignsDay: limit.optional(),
      limitRefinesDay: limit.optional(),
      limitVariantsDay: limit.optional(),
      monthlyBudgetUsd: editable.monthlyBudgetUsd.optional(),
      notes: editable.notes.optional(),
    })
    .strict();

  const PatchSchema = z
    .object({
      name: editable.name.optional(),
      contactEmail: editable.contactEmail.optional(),
      contactPhone: editable.contactPhone.optional(),
      aiModel: editable.aiModel.optional(),
      limitDesignsDay: limit.optional(),
      limitRefinesDay: limit.optional(),
      limitVariantsDay: limit.optional(),
      monthlyBudgetUsd: editable.monthlyBudgetUsd.optional(),
      notes: editable.notes.optional(),
    })
    .strict();

  const DeleteSchema = z.object({ confirm: z.string("Escribe el nombre de la tienda.") });
  const PasswordResetSchema = z.object({ password: passwordSchema.optional() }).strict();
  const KeySchema = z.object({ aiKey: keySchema }).strict();
  const DateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa el formato AAAA-MM-DD.");
  const UsageQuery = z.object({ from: DateSchema.optional(), to: DateSchema.optional() });

  /* ---------- vistas (nunca incluyen la clave) ---------- */
  const view = (t: TenantRow, user: TenantUserRow | undefined, today: UsageTotals, month: UsageTotals) => ({
    id: t.id,
    name: t.name,
    contactEmail: t.contactEmail,
    contactPhone: t.contactPhone,
    status: t.status,
    hasKey: Boolean(t.aiKeyEnc),
    aiKeyLast4: t.aiKeyEnc ? t.aiKeyLast4 : null,
    // Solo si se personalizó; si es null se usa el modelo por defecto del servidor.
    aiModel: t.aiModel,
    limitDesignsDay: t.limitDesignsDay,
    limitRefinesDay: t.limitRefinesDay,
    limitVariantsDay: t.limitVariantsDay,
    monthlyBudgetUsd: t.monthlyBudgetUsd,
    notes: t.notes,
    user: user ? { username: user.username, mustChangePassword: user.mustChangePassword, lastLoginAt: user.lastLoginAt ? new Date(user.lastLoginAt).toISOString() : null } : null,
    usage: { today, month },
    // Solo recuentos: el admin interno no ve los datos personales de los clientes de la empresa.
    projects: (() => {
      const st = store.projectStats(t.id);
      return { total: st.total, byStatus: st.byStatus, lastUpdatedAt: st.lastUpdatedAt ? new Date(st.lastUpdatedAt).toISOString() : null };
    })(),
    createdAt: new Date(t.createdAt).toISOString(),
    updatedAt: new Date(t.updatedAt).toISOString(),
  });

  const viewOf = (t: TenantRow) => {
    const now = ctx.now();
    const today = store.usageTotalsByTenant(dayStart(now)).get(t.id) ?? ZERO;
    const month = store.usageTotalsByTenant(monthStart(now)).get(t.id) ?? ZERO;
    return view(t, store.usersOfTenant(t.id)[0], today, month);
  };

  const audit = (res: import("express").Response, action: string, target: string | null = null) => store.audit(res.locals.admin!.id, action, target);

  /* ---------- sesión de admin ---------- */
  r.post("/login", async (req, res) => {
    const parsed = LoginSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json(validationError(parsed.error));
      return;
    }
    const email = parsed.data.email.toLowerCase();
    const ip = ipOf(req);
    if (ctx.guard.blocked("admin", ip, email)) {
      log("warn", "login_blocked", { scope: "admin", ip });
      res.status(429).json({ error: MESSAGES.loginLocked });
      return;
    }
    const admin = store.findAdminByEmail(email);
    const ok = await verifyPassword(parsed.data.password, admin ? admin.passwordHash : await dummyHash());
    if (!admin || !ok) {
      ctx.guard.failure("admin", ip, email);
      log("warn", "login_failed", { scope: "admin", ip });
      res.status(401).json({ error: MESSAGES.badCredentials });
      return;
    }
    ctx.guard.success("admin", email);
    store.touchAdminLogin(admin.id);
    ctx.sessions.create(req, res, "admin", admin.id);
    store.audit(admin.id, "admin.login");
    res.json({ admin: { email: admin.email } });
  });

  r.post("/logout", (req, res) => {
    const resolved = ctx.sessions.resolve(req, "admin");
    if (resolved) store.audit(resolved.session.subjectId, "admin.logout");
    ctx.sessions.destroy(req, res, "admin");
    res.json({ ok: true });
  });

  // Todo lo demás exige sesión de admin.
  r.use(requireAdmin(ctx));

  r.get("/me", (_req, res) => {
    res.json({ admin: { email: res.locals.admin!.email } });
  });

  /** Valores por defecto y lista blanca de modelos, para los formularios. */
  r.get("/config", (_req, res) => {
    res.json({
      allowedModels: config.ai.allowedModels,
      defaults: {
        limitDesignsDay: config.limits.designsPerDayPerSession,
        limitRefinesDay: config.limits.refinesPerDayPerSession,
        limitVariantsDay: config.limits.variantsPerDayPerSession,
      },
      passwordMinLength: MIN_PASSWORD_LENGTH,
    });
  });

  /* ---------- tiendas ---------- */
  r.get("/tenants", (_req, res) => {
    const now = ctx.now();
    const today = store.usageTotalsByTenant(dayStart(now));
    const month = store.usageTotalsByTenant(monthStart(now));
    const users = new Map<string, TenantUserRow>();
    for (const t of store.listTenants()) {
      const u = store.usersOfTenant(t.id)[0];
      if (u) users.set(t.id, u);
    }
    res.json({ tenants: store.listTenants().map((t) => view(t, users.get(t.id), today.get(t.id) ?? ZERO, month.get(t.id) ?? ZERO)) });
  });

  r.post("/tenants", async (req, res) => {
    const parsed = CreateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json(validationError(parsed.error));
      return;
    }
    const d = parsed.data;
    if (store.findUserByUsername(d.username)) {
      res.status(409).json({ error: MESSAGES.usernameTaken });
      return;
    }
    const generated = d.password ? null : generatePassword();
    const password = d.password ?? generated!;
    const { tenant } = store.createTenant(
      {
        name: d.name,
        contactEmail: d.contactEmail ?? null,
        contactPhone: d.contactPhone ?? null,
        aiKeyEnc: d.aiKey ? encryptSecret(d.aiKey, config.encryptionKey) : null,
        aiKeyLast4: d.aiKey ? d.aiKey.slice(-4) : null,
        aiModel: d.aiModel ?? null,
        limitDesignsDay: d.limitDesignsDay ?? config.limits.designsPerDayPerSession,
        limitRefinesDay: d.limitRefinesDay ?? config.limits.refinesPerDayPerSession,
        limitVariantsDay: d.limitVariantsDay ?? config.limits.variantsPerDayPerSession,
        monthlyBudgetUsd: d.monthlyBudgetUsd ?? null,
        notes: d.notes ?? "",
      },
      { username: d.username, passwordHash: await hashPassword(password), mustChangePassword: d.mustChangePassword ?? true },
    );
    audit(res, "tenant.create", `tenant:${tenant.id}`);
    // La contraseña generada solo se devuelve aquí, una vez.
    res.status(201).json({ tenant: viewOf(tenant), ...(generated ? { generatedPassword: generated } : {}) });
  });

  const withTenant = r.use("/tenants/:id", (req, res, next) => {
    const t = store.getTenant(String(req.params.id));
    if (!t) {
      res.status(404).json({ error: MESSAGES.notFound });
      return;
    }
    res.locals.tenantRow = t;
    next();
  });
  void withTenant;
  const tenantOf = (res: import("express").Response) => res.locals.tenantRow as TenantRow;

  r.get("/tenants/:id", (_req, res) => {
    res.json({ tenant: viewOf(tenantOf(res)) });
  });

  r.patch("/tenants/:id", (req, res) => {
    const t = tenantOf(res);
    const parsed = PatchSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json(validationError(parsed.error));
      return;
    }
    store.updateTenant(t.id, parsed.data);
    if ("aiModel" in parsed.data) ctx.models.invalidate(t.id);
    audit(res, "tenant.update", `tenant:${t.id}`);
    res.json({ tenant: viewOf(store.getTenant(t.id)!) });
  });

  r.delete("/tenants/:id", (req, res) => {
    const t = tenantOf(res);
    const parsed = DeleteSchema.safeParse(req.body ?? {});
    if (!parsed.success || parsed.data.confirm.trim() !== t.name) {
      res.status(400).json({ error: MESSAGES.confirmMismatch });
      return;
    }
    store.deleteTenant(t.id);
    ctx.models.invalidate(t.id);
    audit(res, "tenant.delete", `tenant:${t.id} (${t.name})`);
    res.json({ ok: true });
  });

  r.post("/tenants/:id/password", async (req, res) => {
    const t = tenantOf(res);
    const parsed = PasswordResetSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json(validationError(parsed.error));
      return;
    }
    const user = store.usersOfTenant(t.id)[0];
    if (!user) {
      res.status(404).json({ error: MESSAGES.notFound });
      return;
    }
    const generated = parsed.data.password ? null : generatePassword();
    store.setUserPassword(user.id, await hashPassword(parsed.data.password ?? generated!), true);
    store.deleteTenantSessions(t.id);
    audit(res, "tenant.password_reset", `tenant:${t.id}`);
    res.json({ ok: true, ...(generated ? { generatedPassword: generated } : {}) });
  });

  r.post("/tenants/:id/suspend", (_req, res) => {
    const t = tenantOf(res);
    store.setTenantStatus(t.id, "suspended");
    store.deleteTenantSessions(t.id);
    audit(res, "tenant.suspend", `tenant:${t.id}`);
    res.json({ tenant: viewOf(store.getTenant(t.id)!) });
  });

  r.post("/tenants/:id/activate", (_req, res) => {
    const t = tenantOf(res);
    store.setTenantStatus(t.id, "active");
    audit(res, "tenant.activate", `tenant:${t.id}`);
    res.json({ tenant: viewOf(store.getTenant(t.id)!) });
  });

  r.put("/tenants/:id/ai-key", (req, res) => {
    const t = tenantOf(res);
    const parsed = KeySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json(validationError(parsed.error));
      return;
    }
    store.setAiKey(t.id, encryptSecret(parsed.data.aiKey, config.encryptionKey), parsed.data.aiKey.slice(-4));
    ctx.models.invalidate(t.id);
    audit(res, "tenant.key_set", `tenant:${t.id}`);
    res.json({ tenant: viewOf(store.getTenant(t.id)!) });
  });

  r.delete("/tenants/:id/ai-key", (_req, res) => {
    const t = tenantOf(res);
    store.setAiKey(t.id, null, null);
    ctx.models.invalidate(t.id);
    audit(res, "tenant.key_remove", `tenant:${t.id}`);
    res.json({ tenant: viewOf(store.getTenant(t.id)!) });
  });

  r.post("/tenants/:id/ai-key/test", async (_req, res) => {
    const t = tenantOf(res);
    if (!t.aiKeyEnc) {
      res.status(400).json({ error: MESSAGES.noKeyToTest });
      return;
    }
    let ok = false;
    try {
      ok = await ctx.checkKey(decryptSecret(t.aiKeyEnc, config.encryptionKey));
    } catch {
      ok = false;
    }
    audit(res, "tenant.key_test", `tenant:${t.id}`);
    res.json(ok ? { ok: true } : { ok: false, error: MESSAGES.keyTestFailed });
  });

  r.get("/tenants/:id/usage", (req, res) => {
    const t = tenantOf(res);
    const parsed = UsageQuery.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json(validationError(parsed.error));
      return;
    }
    const today = dayStart(ctx.now());
    const to = parsed.data.to ? Date.parse(parsed.data.to + "T00:00:00Z") : today;
    const from = parsed.data.from ? Date.parse(parsed.data.from + "T00:00:00Z") : to - 29 * DAY;
    if (Number.isNaN(from) || Number.isNaN(to) || from > to || to - from > 366 * DAY) {
      res.status(400).json({ error: MESSAGES.invalidInput });
      return;
    }
    const rows = new Map(store.dailySeries(t.id, from, to + DAY).map((d) => [d.day, d]));
    const days = [];
    for (let t0 = from; t0 <= to; t0 += DAY) {
      const day = new Date(t0).toISOString().slice(0, 10);
      days.push(rows.get(day) ?? { day, calls: 0, failed: 0, designs: 0, refines: 0, variants: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 });
    }
    res.json({ from: days[0]!.day, to: days.at(-1)!.day, days });
  });

  /* ---------- precios de la tienda ---------- */
  const pricingView = (t: TenantRow) => ({
    override: tenantPricingOverride(t) ?? {},
    defaults: defaultPricingForJson(),
    effective: forJson(tenantPricing(t)),
  });

  r.get("/tenants/:id/pricing", (_req, res) => {
    res.json(pricingView(tenantOf(res)));
  });

  r.put("/tenants/:id/pricing", (req, res) => {
    const t = tenantOf(res);
    const parsed = PricingOverrideSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json(validationError(parsed.error));
      return;
    }
    const compact = compactOverride(parsed.data);
    store.setPricingJson(t.id, compact ? JSON.stringify(compact) : null);
    audit(res, "tenant.pricing_set", `tenant:${t.id}`);
    res.json(pricingView(store.getTenant(t.id)!));
  });

  r.delete("/tenants/:id/pricing", (_req, res) => {
    const t = tenantOf(res);
    store.setPricingJson(t.id, null);
    audit(res, "tenant.pricing_reset", `tenant:${t.id}`);
    res.json(pricingView(store.getTenant(t.id)!));
  });

  r.get("/audit", (_req, res) => {
    res.json({ items: store.listAudit(200) });
  });

  return r;
}
