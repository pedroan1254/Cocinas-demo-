import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

type Level = "info" | "warn" | "error";

/** Registro estructurado en JSON (solo servidor). */
export function log(level: Level, event: string, data: Record<string, unknown> = {}) {
  const line = JSON.stringify({ t: new Date().toISOString(), level, event, ...data });
  if (level === "error") console.error(line);
  else console.log(line);
}

let dirReady: Promise<unknown> | null = null;

/** Registro de uso y coste por diseño (JSON Lines). */
export async function logUsage(file: string, record: Record<string, unknown>) {
  if (!file) return;
  try {
    dirReady ??= mkdir(dirname(file), { recursive: true });
    await dirReady;
    await appendFile(file, JSON.stringify({ t: new Date().toISOString(), ...record }) + "\n");
  } catch (err) {
    log("warn", "usage_log_failed", { message: (err as Error).message });
  }
}

/** Extrae datos útiles de un error del proveedor para el registro, sin propagarlos al cliente. */
export function describeError(err: unknown): Record<string, unknown> {
  if (!err || typeof err !== "object") return { message: String(err) };
  const e = err as { name?: string; message?: string; status?: number; requestID?: string; error?: unknown };
  return { name: e.name, status: e.status, requestId: e.requestID, message: e.message?.slice(0, 500) };
}
