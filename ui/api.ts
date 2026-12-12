import type { KitchenDesign } from "../schema/design";
import type { DesignRequest } from "../schema/request";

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

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status = 0,
    readonly fields: { path: string; message: string }[] = [],
  ) {
    super(message);
  }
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
    const data = (await res.json().catch(() => null)) as { error?: string; fields?: { path: string; message: string }[] } | null;
    throw new ApiError(data?.error ?? opts.fallback, res.status, data?.fields ?? []);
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

export async function fetchQuota(): Promise<QuotaInfo | null> {
  try {
    const res = await fetch("/api/quota", { credentials: "same-origin" });
    if (!res.ok) return null;
    const q = (await res.json()) as Partial<QuotaInfo>;
    if (typeof q.limit !== "number" || typeof q.remaining !== "number") return null;
    const fallback: Quota = { limit: q.limit, remaining: q.remaining };
    return { limit: q.limit, remaining: q.remaining, refine: q.refine ?? fallback, variants: q.variants ?? fallback };
  } catch {
    return null;
  }
}
