/** Cliente de la API interna del panel. Todo es JSON con cookie de sesión. */

export interface FieldIssue {
  path: string;
  message: string;
}

export class AdminApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly fields: FieldIssue[] = [],
  ) {
    super(message);
  }
}

export interface UsageTotals {
  calls: number;
  failed: number;
  costUsd: number;
}

export interface Tenant {
  id: string;
  name: string;
  contactEmail: string | null;
  contactPhone: string | null;
  status: "active" | "suspended";
  hasKey: boolean;
  aiKeyLast4: string | null;
  aiModel: string | null;
  limitDesignsDay: number;
  limitRefinesDay: number;
  limitVariantsDay: number;
  monthlyBudgetUsd: number | null;
  notes: string;
  user: { username: string; mustChangePassword: boolean; lastLoginAt: string | null } | null;
  usage: { today: UsageTotals; month: UsageTotals };
  /** Solo recuentos de los proyectos de clientes (sin datos personales). */
  projects: { total: number; byStatus: { borrador: number; presentado: number; aceptado: number; descartado: number }; lastUpdatedAt: string | null };
  createdAt: string;
  updatedAt: string;
}

/** Árbol de precios (override parcial, valores por defecto o efectivos). Los porcentajes van como fracción (0,21 = 21 %). */
export type PricingTree = { [key: string]: number | PricingTree };
export interface TenantPricing {
  override: PricingTree;
  defaults: PricingTree;
  effective: PricingTree;
}

export interface AdminConfig {
  allowedModels: string[];
  defaults: { limitDesignsDay: number; limitRefinesDay: number; limitVariantsDay: number };
  passwordMinLength: number;
}

export interface UsageDay {
  day: string;
  calls: number;
  failed: number;
  designs: number;
  refines: number;
  variants: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface AuditItem {
  id: number;
  adminId: string | null;
  adminEmail: string | null;
  action: string;
  target: string | null;
  at: string;
}

export type TenantInput = Partial<{
  name: string;
  username: string;
  password: string;
  mustChangePassword: boolean;
  contactEmail: string | null;
  contactPhone: string | null;
  aiKey: string;
  aiModel: string | null;
  limitDesignsDay: number;
  limitRefinesDay: number;
  limitVariantsDay: number;
  monthlyBudgetUsd: number | null;
  notes: string;
}>;

let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

async function call<T>(method: string, path: string, body?: unknown, opts: { auth?: boolean } = {}): Promise<T> {
  const init: RequestInit = { method, credentials: "include", headers: { Accept: "application/json" } };
  if (method !== "GET") {
    (init.headers as Record<string, string>)["Content-Type"] = "application/json";
    init.body = JSON.stringify(body ?? {});
  }
  let res: Response;
  try {
    res = await fetch(`/api/admin${path}`, init);
  } catch {
    throw new AdminApiError("No hay conexión con el servidor. Revisa tu red e inténtalo de nuevo.", 0);
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* sin cuerpo JSON */
  }
  if (!res.ok) {
    const d = (data ?? {}) as { error?: string; fields?: FieldIssue[] };
    if (res.status === 401 && opts.auth !== false) onUnauthorized();
    throw new AdminApiError(d.error || "No se pudo completar la acción. Inténtalo de nuevo.", res.status, d.fields ?? []);
  }
  return data as T;
}

const enc = encodeURIComponent;

export const api = {
  login: (email: string, password: string) => call<{ admin: { email: string } }>("POST", "/login", { email, password }, { auth: false }),
  logout: () => call<{ ok: true }>("POST", "/logout", undefined, { auth: false }),
  me: () => call<{ admin: { email: string } }>("GET", "/me", undefined, { auth: false }),
  config: () => call<AdminConfig>("GET", "/config"),
  tenants: () => call<{ tenants: Tenant[] }>("GET", "/tenants").then((r) => r.tenants),
  tenant: (id: string) => call<{ tenant: Tenant }>("GET", `/tenants/${enc(id)}`).then((r) => r.tenant),
  create: (input: TenantInput) => call<{ tenant: Tenant; generatedPassword?: string }>("POST", "/tenants", input),
  update: (id: string, input: TenantInput) => call<{ tenant: Tenant }>("PATCH", `/tenants/${enc(id)}`, input).then((r) => r.tenant),
  remove: (id: string, confirm: string) => call<{ ok: true }>("DELETE", `/tenants/${enc(id)}`, { confirm }),
  resetPassword: (id: string, password?: string) => call<{ ok: true; generatedPassword?: string }>("POST", `/tenants/${enc(id)}/password`, password ? { password } : {}),
  suspend: (id: string) => call<{ tenant: Tenant }>("POST", `/tenants/${enc(id)}/suspend`).then((r) => r.tenant),
  activate: (id: string) => call<{ tenant: Tenant }>("POST", `/tenants/${enc(id)}/activate`).then((r) => r.tenant),
  setKey: (id: string, aiKey: string) => call<{ tenant: Tenant }>("PUT", `/tenants/${enc(id)}/ai-key`, { aiKey }).then((r) => r.tenant),
  removeKey: (id: string) => call<{ tenant: Tenant }>("DELETE", `/tenants/${enc(id)}/ai-key`).then((r) => r.tenant),
  testKey: (id: string) => call<{ ok: boolean; error?: string }>("POST", `/tenants/${enc(id)}/ai-key/test`),
  usage: (id: string, from?: string, to?: string) => {
    const q = new URLSearchParams();
    if (from) q.set("from", from);
    if (to) q.set("to", to);
    const qs = q.toString();
    return call<{ from: string; to: string; days: UsageDay[] }>("GET", `/tenants/${enc(id)}/usage${qs ? `?${qs}` : ""}`);
  },
  pricing: (id: string) => call<TenantPricing>("GET", `/tenants/${enc(id)}/pricing`),
  setPricing: (id: string, override: PricingTree) => call<TenantPricing>("PUT", `/tenants/${enc(id)}/pricing`, override),
  resetPricing: (id: string) => call<TenantPricing>("DELETE", `/tenants/${enc(id)}/pricing`),
  audit: () => call<{ items: AuditItem[] }>("GET", "/audit").then((r) => r.items),
};
