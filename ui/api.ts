import type { KitchenDesign } from "../schema/design";
import type { DesignRequest } from "../schema/request";

export type ProgressStep = "analyzing" | "generating" | "validating" | "fixing" | "done";
export interface Quota {
  limit: number;
  remaining: number;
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
const OFFLINE = "No hay conexión. Comprueba tu red e inténtalo de nuevo.";

type StreamEvent =
  | { type: "progress"; step: ProgressStep; attempt: number }
  | { type: "result"; design: KitchenDesign; quota: Quota }
  | { type: "error"; message: string };

/** Pide un diseño y va informando del progreso (flujo NDJSON). */
export async function requestDesign(
  req: DesignRequest,
  opts: { signal?: AbortSignal; onProgress?: (step: ProgressStep, attempt: number) => void } = {},
): Promise<{ design: KitchenDesign; quota: Quota }> {
  let res: Response;
  try {
    res = await fetch("/api/design", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
      credentials: "same-origin",
      body: JSON.stringify(req),
      signal: opts.signal,
    });
  } catch (err) {
    if (opts.signal?.aborted) throw err;
    throw new ApiError(navigator.onLine ? FALLBACK : OFFLINE);
  }

  if (!res.ok || !res.body) {
    const data = (await res.json().catch(() => null)) as { error?: string; fields?: { path: string; message: string }[] } | null;
    throw new ApiError(data?.error ?? FALLBACK, res.status, data?.fields ?? []);
  }

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let result: { design: KitchenDesign; quota: Quota } | null = null;
  const handle = (line: string) => {
    if (!line.trim()) return;
    let ev: StreamEvent;
    try {
      ev = JSON.parse(line) as StreamEvent;
    } catch {
      return;
    }
    if (ev.type === "progress") opts.onProgress?.(ev.step, ev.attempt);
    else if (ev.type === "result") result = { design: ev.design, quota: ev.quota };
    else if (ev.type === "error") throw new ApiError(ev.message || FALLBACK, 500);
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
    throw new ApiError(FALLBACK);
  }
  if (!result) throw new ApiError(FALLBACK);
  return result;
}

export async function fetchQuota(): Promise<Quota | null> {
  try {
    const res = await fetch("/api/quota", { credentials: "same-origin" });
    return res.ok ? ((await res.json()) as Quota) : null;
  } catch {
    return null;
  }
}
