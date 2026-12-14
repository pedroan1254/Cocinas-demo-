import { randomUUID } from "node:crypto";
import { transaction, type Db } from "./index";

export interface AdminRow {
  id: string;
  email: string;
  passwordHash: string;
  createdAt: number;
  lastLoginAt: number | null;
}

export type TenantStatus = "active" | "suspended";

export interface TenantRow {
  id: string;
  name: string;
  contactEmail: string | null;
  contactPhone: string | null;
  status: TenantStatus;
  aiKeyEnc: string | null;
  aiKeyLast4: string | null;
  aiModel: string | null;
  limitDesignsDay: number;
  limitRefinesDay: number;
  limitVariantsDay: number;
  monthlyBudgetUsd: number | null;
  notes: string;
  /** Override parcial de precios (JSON) o null = valores por defecto. */
  pricingJson: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface TenantUserRow {
  id: string;
  tenantId: string;
  username: string;
  passwordHash: string;
  mustChangePassword: boolean;
  createdAt: number;
  lastLoginAt: number | null;
}

export type SessionKind = "admin" | "tenant";

export interface SessionRow {
  id: string;
  kind: SessionKind;
  subjectId: string;
  createdAt: number;
  expiresAt: number;
  lastSeenAt: number;
}

export type UsageKind = "design" | "refine" | "variants";

export interface UsageInput {
  tenantId: string;
  kind: UsageKind;
  mode: "ai" | "demo";
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
  ok: boolean;
  ms: number;
}

export interface UsageTotals {
  calls: number;
  failed: number;
  costUsd: number;
}

export interface TenantCreate {
  name: string;
  contactEmail?: string | null;
  contactPhone?: string | null;
  aiKeyEnc?: string | null;
  aiKeyLast4?: string | null;
  aiModel?: string | null;
  limitDesignsDay: number;
  limitRefinesDay: number;
  limitVariantsDay: number;
  monthlyBudgetUsd?: number | null;
  notes?: string;
}

export type TenantPatch = Partial<Pick<TenantRow, "name" | "contactEmail" | "contactPhone" | "aiModel" | "limitDesignsDay" | "limitRefinesDay" | "limitVariantsDay" | "monthlyBudgetUsd" | "notes">>;

export const PROJECT_STATUSES = ["borrador", "presentado", "aceptado", "descartado"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

/** Proyecto de un cliente final de la empresa. `designJson` solo viene al pedir el detalle. */
export interface ProjectRow {
  id: string;
  tenantId: string;
  title: string;
  clientName: string;
  clientPhone: string | null;
  clientEmail: string | null;
  clientAddress: string | null;
  clientNotes: string | null;
  privacyInformedAt: number;
  designSummary: string;
  hasDesign: boolean;
  quoteTotal: number | null;
  status: ProjectStatus;
  createdAt: number;
  updatedAt: number;
  designJson?: string | null;
}

export interface ProjectInput {
  title: string;
  clientName: string;
  clientPhone: string | null;
  clientEmail: string | null;
  clientAddress: string | null;
  clientNotes: string | null;
  designJson: string | null;
  designSummary: string;
  quoteTotal: number | null;
  status: ProjectStatus;
}

export interface ProjectStats {
  total: number;
  byStatus: Record<ProjectStatus, number>;
  lastUpdatedAt: number | null;
}

type Rec = Record<string, any>;

const mapAdmin = (r: Rec): AdminRow => ({ id: r.id, email: r.email, passwordHash: r.password_hash, createdAt: r.created_at, lastLoginAt: r.last_login_at });
const mapTenant = (r: Rec): TenantRow => ({
  id: r.id,
  name: r.name,
  contactEmail: r.contact_email,
  contactPhone: r.contact_phone,
  status: r.status,
  aiKeyEnc: r.ai_key_enc,
  aiKeyLast4: r.ai_key_last4,
  aiModel: r.ai_model,
  limitDesignsDay: r.limit_designs_day,
  limitRefinesDay: r.limit_refines_day,
  limitVariantsDay: r.limit_variants_day,
  monthlyBudgetUsd: r.monthly_budget_usd,
  notes: r.notes,
  pricingJson: r.pricing_json ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});
const mapUser = (r: Rec): TenantUserRow => ({
  id: r.id,
  tenantId: r.tenant_id,
  username: r.username,
  passwordHash: r.password_hash,
  mustChangePassword: r.must_change_password === 1,
  createdAt: r.created_at,
  lastLoginAt: r.last_login_at,
});
const mapSession = (r: Rec): SessionRow => ({
  id: r.id,
  kind: r.kind,
  subjectId: r.subject_id,
  createdAt: r.created_at,
  expiresAt: r.expires_at,
  lastSeenAt: r.last_seen_at,
});

const mapProject = (r: Rec): ProjectRow => ({
  id: r.id,
  tenantId: r.tenant_id,
  title: r.title,
  clientName: r.client_name,
  clientPhone: r.client_phone,
  clientEmail: r.client_email,
  clientAddress: r.client_address,
  clientNotes: r.client_notes,
  privacyInformedAt: r.privacy_informed_at,
  designSummary: r.design_summary,
  hasDesign: r.has_design === 1,
  quoteTotal: r.quote_total,
  status: r.status,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  ...(r.design_json !== undefined ? { designJson: r.design_json } : {}),
});

/** Columnas sin el JSON del diseño (que pesa), con un indicador de si lo tiene. */
/** Minúsculas y sin acentos, para buscar «alvaro» y encontrar «Álvaro». */
export function foldText(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

const PROJECT_LIGHT = "id, tenant_id, title, client_name, client_phone, client_email, client_address, client_notes, privacy_informed_at, design_summary, design_json IS NOT NULL AS has_design, quote_total, status, created_at, updated_at";

const PATCH_COLUMNS: Record<keyof TenantPatch, string> = {
  name: "name",
  contactEmail: "contact_email",
  contactPhone: "contact_phone",
  aiModel: "ai_model",
  limitDesignsDay: "limit_designs_day",
  limitRefinesDay: "limit_refines_day",
  limitVariantsDay: "limit_variants_day",
  monthlyBudgetUsd: "monthly_budget_usd",
  notes: "notes",
};

export const dayStart = (t: number) => Date.UTC(new Date(t).getUTCFullYear(), new Date(t).getUTCMonth(), new Date(t).getUTCDate());
export const monthStart = (t: number) => Date.UTC(new Date(t).getUTCFullYear(), new Date(t).getUTCMonth(), 1);

/** Acceso tipado a la base. Todas las consultas están parametrizadas. */
export class Store {
  constructor(
    readonly db: Db,
    private now: () => number = Date.now,
  ) {}

  /* ---------- admins ---------- */
  countAdmins(): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM admins").get() as Rec).n;
  }
  createAdmin(email: string, passwordHash: string): AdminRow {
    const id = randomUUID();
    this.db.prepare("INSERT INTO admins (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)").run(id, email, passwordHash, this.now());
    return this.getAdmin(id)!;
  }
  getAdmin(id: string): AdminRow | null {
    const r = this.db.prepare("SELECT * FROM admins WHERE id = ?").get(id);
    return r ? mapAdmin(r) : null;
  }
  findAdminByEmail(email: string): AdminRow | null {
    const r = this.db.prepare("SELECT * FROM admins WHERE email = ?").get(email);
    return r ? mapAdmin(r) : null;
  }
  setAdminPassword(id: string, hash: string) {
    this.db.prepare("UPDATE admins SET password_hash = ? WHERE id = ?").run(hash, id);
  }
  touchAdminLogin(id: string) {
    this.db.prepare("UPDATE admins SET last_login_at = ? WHERE id = ?").run(this.now(), id);
  }

  /* ---------- tiendas ---------- */
  createTenant(t: TenantCreate, user: { username: string; passwordHash: string; mustChangePassword: boolean }): { tenant: TenantRow; user: TenantUserRow } {
    const id = randomUUID();
    const userId = randomUUID();
    const now = this.now();
    transaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO tenants (id, name, contact_email, contact_phone, status, ai_key_enc, ai_key_last4, ai_model,
            limit_designs_day, limit_refines_day, limit_variants_day, monthly_budget_usd, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          t.name,
          t.contactEmail ?? null,
          t.contactPhone ?? null,
          t.aiKeyEnc ?? null,
          t.aiKeyLast4 ?? null,
          t.aiModel ?? null,
          t.limitDesignsDay,
          t.limitRefinesDay,
          t.limitVariantsDay,
          t.monthlyBudgetUsd ?? null,
          t.notes ?? "",
          now,
          now,
        );
      this.db
        .prepare("INSERT INTO tenant_users (id, tenant_id, username, password_hash, must_change_password, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .run(userId, id, user.username, user.passwordHash, user.mustChangePassword ? 1 : 0, now);
    });
    return { tenant: this.getTenant(id)!, user: this.getUser(userId)! };
  }
  getTenant(id: string): TenantRow | null {
    const r = this.db.prepare("SELECT * FROM tenants WHERE id = ?").get(id);
    return r ? mapTenant(r) : null;
  }
  listTenants(): TenantRow[] {
    return this.db.prepare("SELECT * FROM tenants ORDER BY name COLLATE NOCASE, created_at").all().map(mapTenant);
  }
  updateTenant(id: string, patch: TenantPatch) {
    const entries = Object.entries(patch).filter(([, v]) => v !== undefined) as [keyof TenantPatch, unknown][];
    if (!entries.length) return;
    const sets = entries.map(([k]) => `${PATCH_COLUMNS[k]} = ?`).join(", ");
    this.db.prepare(`UPDATE tenants SET ${sets}, updated_at = ? WHERE id = ?`).run(...(entries.map(([, v]) => v) as any[]), this.now(), id);
  }
  setPricingJson(id: string, json: string | null) {
    this.db.prepare("UPDATE tenants SET pricing_json = ?, updated_at = ? WHERE id = ?").run(json, this.now(), id);
  }
  setTenantStatus(id: string, status: TenantStatus) {
    this.db.prepare("UPDATE tenants SET status = ?, updated_at = ? WHERE id = ?").run(status, this.now(), id);
  }
  setAiKey(id: string, enc: string | null, last4: string | null) {
    this.db.prepare("UPDATE tenants SET ai_key_enc = ?, ai_key_last4 = ?, updated_at = ? WHERE id = ?").run(enc, last4, this.now(), id);
  }
  deleteTenant(id: string) {
    transaction(this.db, () => {
      this.db.prepare("DELETE FROM sessions WHERE kind = 'tenant' AND subject_id IN (SELECT id FROM tenant_users WHERE tenant_id = ?)").run(id);
      this.db.prepare("DELETE FROM tenants WHERE id = ?").run(id);
    });
  }

  /* ---------- usuarios de tienda ---------- */
  getUser(id: string): TenantUserRow | null {
    const r = this.db.prepare("SELECT * FROM tenant_users WHERE id = ?").get(id);
    return r ? mapUser(r) : null;
  }
  findUserByUsername(username: string): TenantUserRow | null {
    const r = this.db.prepare("SELECT * FROM tenant_users WHERE username = ?").get(username);
    return r ? mapUser(r) : null;
  }
  usersOfTenant(tenantId: string): TenantUserRow[] {
    return this.db.prepare("SELECT * FROM tenant_users WHERE tenant_id = ? ORDER BY created_at").all(tenantId).map(mapUser);
  }
  setUserPassword(id: string, hash: string, mustChange: boolean) {
    this.db.prepare("UPDATE tenant_users SET password_hash = ?, must_change_password = ? WHERE id = ?").run(hash, mustChange ? 1 : 0, id);
  }
  touchUserLogin(id: string) {
    this.db.prepare("UPDATE tenant_users SET last_login_at = ? WHERE id = ?").run(this.now(), id);
  }

  /* ---------- sesiones ---------- */
  createSession(s: { idHash: string; kind: SessionKind; subjectId: string; expiresAt: number; ip: string; userAgent: string }) {
    const now = this.now();
    this.db
      .prepare("INSERT INTO sessions (id, kind, subject_id, created_at, expires_at, last_seen_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(s.idHash, s.kind, s.subjectId, now, s.expiresAt, now, s.ip.slice(0, 64), s.userAgent.slice(0, 200));
  }
  getSession(idHash: string): SessionRow | null {
    const r = this.db.prepare("SELECT * FROM sessions WHERE id = ?").get(idHash);
    return r ? mapSession(r) : null;
  }
  touchSession(idHash: string) {
    this.db.prepare("UPDATE sessions SET last_seen_at = ? WHERE id = ?").run(this.now(), idHash);
  }
  deleteSession(idHash: string) {
    this.db.prepare("DELETE FROM sessions WHERE id = ?").run(idHash);
  }
  /** Cierra todas las sesiones de un sujeto, salvo (opcionalmente) una. */
  deleteSubjectSessions(kind: SessionKind, subjectId: string, exceptHash?: string) {
    this.db.prepare("DELETE FROM sessions WHERE kind = ? AND subject_id = ? AND id != ?").run(kind, subjectId, exceptHash ?? "");
  }
  deleteTenantSessions(tenantId: string) {
    this.db.prepare("DELETE FROM sessions WHERE kind = 'tenant' AND subject_id IN (SELECT id FROM tenant_users WHERE tenant_id = ?)").run(tenantId);
  }
  /** Borra las sesiones caducadas (absolutas o por inactividad). */
  purgeSessions(idle: Record<SessionKind, number>) {
    const now = this.now();
    this.db
      .prepare("DELETE FROM sessions WHERE expires_at <= ? OR (kind = 'tenant' AND last_seen_at <= ?) OR (kind = 'admin' AND last_seen_at <= ?)")
      .run(now, now - idle.tenant, now - idle.admin);
  }

  /* ---------- uso ---------- */
  recordUsage(u: UsageInput) {
    this.db
      .prepare(
        `INSERT INTO usage (tenant_id, kind, mode, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, ok, ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(u.tenantId, u.kind, u.mode, u.inputTokens, u.outputTokens, u.cacheReadTokens, u.cacheWriteTokens, u.costUsd, u.ok ? 1 : 0, u.ms, this.now());
  }
  /** Totales desde `since` por tienda. */
  usageTotalsByTenant(since: number): Map<string, UsageTotals> {
    const rows = this.db
      .prepare("SELECT tenant_id, COUNT(*) AS calls, SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS failed, COALESCE(SUM(cost_usd), 0) AS cost FROM usage WHERE created_at >= ? GROUP BY tenant_id")
      .all(since) as Rec[];
    return new Map(rows.map((r) => [r.tenant_id, { calls: r.calls, failed: r.failed ?? 0, costUsd: round(r.cost) }]));
  }
  monthCostUsd(tenantId: string): number {
    const r = this.db.prepare("SELECT COALESCE(SUM(cost_usd), 0) AS c FROM usage WHERE tenant_id = ? AND created_at >= ?").get(tenantId, monthStart(this.now())) as Rec;
    return r.c;
  }
  dailySeries(tenantId: string, from: number, to: number) {
    const rows = this.db
      .prepare(
        `SELECT strftime('%Y-%m-%d', created_at / 1000, 'unixepoch') AS day, COUNT(*) AS calls,
                SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS failed,
                SUM(CASE WHEN kind = 'design' THEN 1 ELSE 0 END) AS designs,
                SUM(CASE WHEN kind = 'refine' THEN 1 ELSE 0 END) AS refines,
                SUM(CASE WHEN kind = 'variants' THEN 1 ELSE 0 END) AS variants,
                SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens, SUM(cost_usd) AS cost
         FROM usage WHERE tenant_id = ? AND created_at >= ? AND created_at < ? GROUP BY day ORDER BY day`,
      )
      .all(tenantId, from, to) as Rec[];
    return rows.map((r) => ({
      day: r.day as string,
      calls: r.calls as number,
      failed: (r.failed ?? 0) as number,
      designs: r.designs as number,
      refines: r.refines as number,
      variants: r.variants as number,
      inputTokens: r.input_tokens as number,
      outputTokens: r.output_tokens as number,
      costUsd: round(r.cost),
    }));
  }

  /* ---------- proyectos de clientes (siempre acotados a la empresa) ---------- */
  createProject(tenantId: string, p: ProjectInput): ProjectRow {
    const id = randomUUID();
    const now = this.now();
    this.db
      .prepare(
        `INSERT INTO projects (id, tenant_id, title, client_name, client_phone, client_email, client_address, client_notes, privacy_informed_at,
          design_json, design_summary, quote_total, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, tenantId, p.title, p.clientName, p.clientPhone, p.clientEmail, p.clientAddress, p.clientNotes, now, p.designJson, p.designSummary, p.quoteTotal, p.status, now, now);
    return this.getProject(tenantId, id)!;
  }
  /** Detalle con el diseño. Devuelve null si no existe o es de otra empresa. */
  getProject(tenantId: string, id: string): ProjectRow | null {
    const r = this.db.prepare("SELECT *, design_json IS NOT NULL AS has_design FROM projects WHERE id = ? AND tenant_id = ?").get(id, tenantId);
    return r ? mapProject(r) : null;
  }
  /** Reemplaza los datos del proyecto. Devuelve null si no existe o es de otra empresa. */
  updateProject(tenantId: string, id: string, p: ProjectInput): ProjectRow | null {
    const res = this.db
      .prepare(
        `UPDATE projects SET title = ?, client_name = ?, client_phone = ?, client_email = ?, client_address = ?, client_notes = ?,
          design_json = ?, design_summary = ?, quote_total = ?, status = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`,
      )
      .run(p.title, p.clientName, p.clientPhone, p.clientEmail, p.clientAddress, p.clientNotes, p.designJson, p.designSummary, p.quoteTotal, p.status, this.now(), id, tenantId);
    return res.changes ? this.getProject(tenantId, id) : null;
  }
  /** Lista ligera (sin diseño), más recientes primero; `q` filtra por nombre del cliente o título. */
  listProjects(tenantId: string, opts: { q?: string; limit?: number } = {}): ProjectRow[] {
    const limit = opts.limit ?? 200;
    const rows = this.db
      .prepare(`SELECT ${PROJECT_LIGHT} FROM projects WHERE tenant_id = ? ORDER BY updated_at DESC, rowid DESC LIMIT 1000`)
      .all(tenantId)
      .map(mapProject);
    // SQLite solo ignora mayúsculas en ASCII: la búsqueda sin acentos se hace aquí (máximo 1000 filas por empresa).
    const needle = opts.q ? foldText(opts.q) : "";
    const found = needle ? rows.filter((p) => foldText(p.clientName).includes(needle) || foldText(p.title).includes(needle)) : rows;
    return found.slice(0, limit);
  }
  countProjects(tenantId: string): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM projects WHERE tenant_id = ?").get(tenantId) as Rec).n;
  }
  deleteProject(tenantId: string, id: string): boolean {
    return this.db.prepare("DELETE FROM projects WHERE id = ? AND tenant_id = ?").run(id, tenantId).changes > 0;
  }
  /** Recuentos para el panel de admin (sin datos personales). */
  projectStats(tenantId: string): ProjectStats {
    const rows = this.db.prepare("SELECT status, COUNT(*) AS n, MAX(updated_at) AS last FROM projects WHERE tenant_id = ? GROUP BY status").all(tenantId) as Rec[];
    const byStatus = { borrador: 0, presentado: 0, aceptado: 0, descartado: 0 } as Record<ProjectStatus, number>;
    let last: number | null = null;
    for (const r of rows) {
      byStatus[r.status as ProjectStatus] = r.n;
      last = Math.max(last ?? 0, r.last);
    }
    return { total: Object.values(byStatus).reduce((a, b) => a + b, 0), byStatus, lastUpdatedAt: last };
  }

  /* ---------- auditoría ---------- */
  audit(adminId: string | null, action: string, target: string | null = null) {
    this.db.prepare("INSERT INTO audit_log (admin_id, action, target, created_at) VALUES (?, ?, ?, ?)").run(adminId, action, target, this.now());
  }
  listAudit(limit = 200) {
    const rows = this.db
      .prepare("SELECT a.id, a.admin_id, a.action, a.target, a.created_at, ad.email AS admin_email FROM audit_log a LEFT JOIN admins ad ON ad.id = a.admin_id ORDER BY a.id DESC LIMIT ?")
      .all(limit) as Rec[];
    return rows.map((r) => ({ id: r.id as number, adminId: r.admin_id as string | null, adminEmail: (r.admin_email ?? null) as string | null, action: r.action as string, target: r.target as string | null, at: new Date(r.created_at).toISOString() }));
  }
}

const round = (n: number) => Number(Number(n ?? 0).toFixed(5));
