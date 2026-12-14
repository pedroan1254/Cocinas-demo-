import { brand } from "../config/brand";
import type { KitchenDesign } from "../schema/design";
import type { DesignRequest } from "../schema/request";
import { setPricing } from "./pricingContext";

export type ProgressStep = "analyzing" | "generating" | "validating" | "fixing" | "done";
export interface Quota {
  limit: number;
  remaining: number;
}
/** Cupos del día: diseños (nivel superior), ajustes de Nova y variantes. */
export interface QuotaInfo extends Quota {
  refine: Quota;
  variants: Quota;
}

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

export interface RefineResult {
  design: KitchenDesign;
  reply: string;
  changed: boolean;
  quota: Quota;
}

export interface VariantResult {
  index: number;
  id: string;
  label: string;
  design: KitchenDesign;
}
export interface VariantFailure {
  index: number;
  id: string;
  label: string;
  message: string;
}

/** Qué pide la respuesta del servidor a la interfaz. */
export type ApiErrorKind = "login_required" | "must_change_password" | "no_ai" | "other";

/** Clasifica un fallo HTTP. Función pura: el manejo de sesión de toda la app parte de aquí. */
export function classifyApiError(status: number, code?: string): ApiErrorKind {
  if (status === 401) return "login_required";
  if (status === 403 && code === "must_change_password") return "must_change_password";
  if (status === 503) return "no_ai";
  return "other";
}

/** Mensaje propio cuando la tienda no tiene el diseñador activado (503). */
export const NO_AI_MESSAGE = `Tu tienda todavía no tiene el diseñador activado. Contacta con ${brand.name} para activarlo.`;

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  constructor(
    message: string,
    readonly status = 0,
    readonly fields: { path: string; message: string }[] = [],
    readonly code?: string,
  ) {
    super(message);
    this.kind = classifyApiError(status, code);
  }
}

/** Avisos de sesión que el servidor provoca en cualquier llamada de diseño. */
export type SessionIssue = "login_required" | "must_change_password";
type IssueListener = (issue: SessionIssue) => void;
const issueListeners = new Set<IssueListener>();

/** Suscripción única para reaccionar a 401 y a «cambia tu contraseña» sin repetir lógica en cada llamada. */
export function onSessionIssue(fn: IssueListener): () => void {
  issueListeners.add(fn);
  return () => issueListeners.delete(fn);
}

interface ErrorBody {
  error?: string;
  code?: string;
  fields?: { path: string; message: string }[];
}

/** Convierte una respuesta no válida en `ApiError` (mensaje propio en 503) y avisa de los problemas de sesión. */
async function errorFrom(res: Response, fallback: string, notify: boolean): Promise<ApiError> {
  const data = (await res.json().catch(() => null)) as ErrorBody | null;
  const kind = classifyApiError(res.status, data?.code);
  const message = kind === "no_ai" ? NO_AI_MESSAGE : (data?.error ?? fallback);
  const err = new ApiError(message, res.status, data?.fields ?? [], data?.code);
  if (notify && (kind === "login_required" || kind === "must_change_password")) issueListeners.forEach((fn) => fn(kind));
  return err;
}

const FALLBACK = "No hemos podido generar el diseño, inténtalo de nuevo.";
const REFINE_FALLBACK = "No he podido aplicar ese ajuste. Inténtalo de nuevo.";
const VARIANTS_FALLBACK = "No hemos podido generar las variantes. Inténtalo de nuevo.";
const OFFLINE = "No hay conexión. Comprueba tu red e inténtalo de nuevo.";

interface StreamOptions<E> {
  signal?: AbortSignal;
  fallback: string;
  onEvent: (ev: E) => void;
}

/**
 * Envía un POST JSON y lee la respuesta como NDJSON (un JSON por línea).
 * Un evento `{type:"error"}` se convierte en `ApiError`; los fallos de red,
 * en mensajes propios. Reutilizable por todos los endpoints.
 */
async function postNdjson<E extends { type: string }>(path: string, body: unknown, opts: StreamOptions<E>): Promise<void> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
      credentials: "same-origin",
      body: JSON.stringify(body),
      signal: opts.signal,
    });
  } catch (err) {
    if (opts.signal?.aborted) throw err;
    throw new ApiError(navigator.onLine ? opts.fallback : OFFLINE);
  }

  if (!res.ok || !res.body) {
    throw await errorFrom(res, opts.fallback, true);
  }

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  const handle = (line: string) => {
    if (!line.trim()) return;
    let ev: E;
    try {
      ev = JSON.parse(line) as E;
    } catch {
      return;
    }
    if (ev.type === "error") throw new ApiError((ev as unknown as { message?: string }).message || opts.fallback, 500);
    opts.onEvent(ev);
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        handle(buffer.slice(0, nl));
        buffer = buffer.slice(nl + 1);
      }
    }
    handle(buffer);
  } catch (err) {
    if (opts.signal?.aborted || err instanceof ApiError) throw err;
    throw new ApiError(opts.fallback);
  }
}

type DesignEvent =
  | { type: "progress"; step: ProgressStep; attempt: number }
  | { type: "result"; design: KitchenDesign; quota: Quota };

/** Pide un diseño y va informando del progreso (flujo NDJSON). */
export async function requestDesign(
  req: DesignRequest,
  opts: { signal?: AbortSignal; onProgress?: (step: ProgressStep, attempt: number) => void } = {},
): Promise<{ design: KitchenDesign; quota: Quota }> {
  let result: { design: KitchenDesign; quota: Quota } | null = null;
  await postNdjson<DesignEvent>("/api/design", req, {
    signal: opts.signal,
    fallback: FALLBACK,
    onEvent: (ev) => {
      if (ev.type === "progress") opts.onProgress?.(ev.step, ev.attempt);
      else if (ev.type === "result") result = { design: ev.design, quota: ev.quota };
    },
  });
  if (!result) throw new ApiError(FALLBACK);
  return result;
}

type RefineEvent =
  | { type: "progress"; step: ProgressStep; attempt: number }
  | ({ type: "result" } & RefineResult);

/** Pide a Nova un ajuste del diseño actual. */
export async function requestRefine(
  design: KitchenDesign,
  message: string,
  history: ChatTurn[],
  opts: { signal?: AbortSignal; onProgress?: (step: ProgressStep, attempt: number) => void } = {},
): Promise<RefineResult> {
  let result: RefineResult | null = null;
  await postNdjson<RefineEvent>("/api/refine", { design, message, history }, {
    signal: opts.signal,
    fallback: REFINE_FALLBACK,
    onEvent: (ev) => {
      if (ev.type === "progress") opts.onProgress?.(ev.step, ev.attempt);
      else if (ev.type === "result") result = { design: ev.design, reply: ev.reply, changed: ev.changed, quota: ev.quota };
    },
  });
  if (!result) throw new ApiError(REFINE_FALLBACK);
  return result;
}

type VariantsEvent =
  | { type: "progress"; index: number; step: ProgressStep; attempt: number }
  | ({ type: "variant" } & VariantResult)
  | ({ type: "variant-error" } & VariantFailure)
  | { type: "done"; quota: Quota };

/** Pide tres variantes del diseño; cada una llega en cuanto está lista. */
export async function requestVariants(
  design: KitchenDesign,
  opts: {
    signal?: AbortSignal;
    onProgress?: (index: number, step: ProgressStep) => void;
    onVariant?: (v: VariantResult) => void;
    onVariantError?: (e: VariantFailure) => void;
  } = {},
): Promise<{ quota: Quota | null }> {
  let quota: Quota | null = null;
  await postNdjson<VariantsEvent>("/api/variants", { design }, {
    signal: opts.signal,
    fallback: VARIANTS_FALLBACK,
    onEvent: (ev) => {
      if (ev.type === "progress") opts.onProgress?.(ev.index, ev.step);
      else if (ev.type === "variant") opts.onVariant?.({ index: ev.index, id: ev.id, label: ev.label, design: ev.design });
      else if (ev.type === "variant-error") opts.onVariantError?.({ index: ev.index, id: ev.id, label: ev.label, message: ev.message });
      else if (ev.type === "done") quota = ev.quota;
    },
  });
  return { quota };
}

/** Convierte el cupo de /api/auth/me (`design`, `refine`, `variants`) en el formato plano de la interfaz. */
export function toQuotaInfo(raw: unknown): QuotaInfo | null {
  const q = raw as { design?: Partial<Quota>; refine?: Partial<Quota>; variants?: Partial<Quota> } | null;
  const ok = (x?: Partial<Quota>): x is Quota => !!x && typeof x.limit === "number" && typeof x.remaining === "number";
  if (!q || !ok(q.design)) return null;
  const design = { limit: q.design.limit, remaining: q.design.remaining };
  const pick = (x?: Partial<Quota>): Quota => (ok(x) ? { limit: x.limit, remaining: x.remaining } : design);
  return { ...design, refine: pick(q.refine), variants: pick(q.variants) };
}

export interface SessionInfo {
  username: string;
  mustChangePassword: boolean;
  tenantName: string;
}

interface SessionBody {
  user?: { username?: unknown; mustChangePassword?: unknown };
  tenant?: { name?: unknown };
}

/** Lee la sesión de la respuesta de login o de /me. */
export function toSessionInfo(raw: unknown): SessionInfo | null {
  const b = raw as SessionBody | null;
  if (!b || typeof b.user?.username !== "string" || typeof b.tenant?.name !== "string") return null;
  return { username: b.user.username, mustChangePassword: b.user.mustChangePassword === true, tenantName: b.tenant.name };
}

type JsonMethod = "GET" | "POST" | "PUT" | "DELETE";

/** JSON sencillo. Con `notify` los 401 y «cambia la contraseña» avisan a la sesión (proyectos); sin él son errores del propio formulario. */
async function requestJson(method: JsonMethod, path: string, body?: unknown, notify = false, fallback = SESSION_FALLBACK): Promise<unknown> {
  let res: Response;
  const hasBody = method === "POST" || method === "PUT";
  try {
    res = await fetch(path, {
      method,
      // DELETE también envía JSON: el servidor exige ese tipo en todo lo que modifica datos.
      headers: method === "GET" ? { Accept: "application/json" } : { "Content-Type": "application/json", Accept: "application/json" },
      credentials: "same-origin",
      body: hasBody ? JSON.stringify(body ?? {}) : undefined,
    });
  } catch {
    throw new ApiError(OFFLINE);
  }
  if (!res.ok) throw await errorFrom(res, fallback, notify);
  return res.json().catch(() => ({}));
}

/** Llamadas a /api/projects: avisan de la sesión caducada y usan mensajes propios. */
export const projectsJson = (method: JsonMethod, path: string, body?: unknown) => requestJson(method, path, body, true, PROJECTS_FALLBACK);

const SESSION_FALLBACK = "No hemos podido completar la operación. Inténtalo de nuevo.";
const PROJECTS_FALLBACK = "No hemos podido completar la operación con el proyecto. Inténtalo de nuevo.";

export async function login(username: string, password: string): Promise<SessionInfo> {
  const info = toSessionInfo(await requestJson("POST", "/api/auth/login", { username, password }));
  if (!info) throw new ApiError(SESSION_FALLBACK);
  // Los precios de la empresa llegan con /me; si falla, se usan los de por defecto.
  await fetchSession();
  return info;
}

export async function logout(): Promise<void> {
  await requestJson("POST", "/api/auth/logout").catch(() => undefined);
  setPricing();
}

export async function changePassword(current: string, next: string): Promise<void> {
  await requestJson("POST", "/api/auth/password", { current, next });
}

/** Sesión actual y cupos. `null` si no hay sesión (el servidor responde 200 con `user: null`). */
export async function fetchSession(): Promise<{ session: SessionInfo; quota: QuotaInfo | null } | null> {
  try {
    const res = await fetch("/api/auth/me", { credentials: "same-origin", headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    const body = (await res.json()) as unknown & { quota?: unknown; pricing?: unknown };
    const session = toSessionInfo(body);
    setPricing(session ? body.pricing : undefined);
    return session ? { session, quota: toQuotaInfo(body.quota) } : null;
  } catch {
    return null;
  }
}

/** Cupos del día de la tienda con sesión (o `null`). */
export async function fetchQuota(): Promise<QuotaInfo | null> {
  return (await fetchSession())?.quota ?? null;
}
