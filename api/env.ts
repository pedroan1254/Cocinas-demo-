/** Configuración del servidor a partir de variables de entorno. */

const num = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) && v !== undefined && v !== "" ? n : fallback;
};
const bool = (v: string | undefined, fallback: boolean) => (v === undefined || v === "" ? fallback : ["1", "true", "yes", "si", "sí"].includes(v.toLowerCase()));
const list = (v: string | undefined) =>
  (v ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface ServerConfig {
  isProduction: boolean;
  port: number;
  host: string;
  trustProxy: string | number | boolean;
  allowedOrigins: string[];
  sessionSecret: string;
  /** Carpeta de datos (base SQLite `app.db`). */
  dataDir: string;
  /** Clave maestra (32 bytes) con la que se cifran las claves de IA de las tiendas. */
  encryptionKey: Buffer;
  /** true si se está usando la clave de desarrollo por defecto. */
  encryptionKeyIsDefault: boolean;
  /** Admin inicial opcional (solo se crea si no hay ninguno). */
  adminBootstrap: { email: string; password: string } | null;
  auth: {
    tenantIdleMs: number;
    tenantAbsoluteMs: number;
    adminIdleMs: number;
    adminAbsoluteMs: number;
    loginMaxFailuresPerUser: number;
    loginMaxFailuresPerIp: number;
    loginWindowMs: number;
  };
  ai: {
    /** Clave global opcional. No se usa para las tiendas (cada una tiene la suya). */
    apiKey: string;
    model: string;
    /** Modelos que el admin puede asignar a una tienda (lista blanca). */
    allowedModels: string[];
    effort: Effort;
    maxTokens: number;
    timeoutMs: number;
    sdkRetries: number;
    designRetries: number;
    fallbacks: boolean;
    demoMode: boolean;
    pricing: { inputPerMTok: number; outputPerMTok: number; cacheReadPerMTok: number; cacheWritePerMTok: number };
  };
  limits: {
    /** Límites diarios por defecto de las tiendas nuevas (cada tienda guarda los suyos). */
    designsPerDayPerSession: number;
    refinesPerDayPerSession: number;
    variantsPerDayPerSession: number;
    burstPerMinutePerIp: number;
    chatMaxChars: number;
    /** Máximo de proyectos de clientes guardados por empresa. */
    projectsPerTenant: number;
  };
  logs: { usageFile: string };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const isProduction = env.NODE_ENV === "production";
  const apiKey = env.AI_API_KEY ?? "";
  // Modo demostración: se usa para las tiendas sin clave de IA. Por defecto, solo fuera de producción.
  const demoMode = bool(env.AI_DEMO_MODE, !isProduction);
  const effort = (env.AI_EFFORT ?? "medium") as Effort;
  const sessionSecret = env.SESSION_SECRET ?? "";
  if (isProduction && sessionSecret.length < 32) {
    throw new Error("SESSION_SECRET debe tener al menos 32 caracteres en producción.");
  }
  const trust = env.TRUST_PROXY;

  const rawKey = env.DATA_ENCRYPTION_KEY ?? "";
  if (rawKey && !/^[0-9a-fA-F]{64}$/.test(rawKey)) {
    throw new Error("DATA_ENCRYPTION_KEY debe tener 64 caracteres hexadecimales (32 bytes).");
  }
  if (isProduction && !rawKey) {
    throw new Error("DATA_ENCRYPTION_KEY es obligatoria en producción (64 caracteres hexadecimales).");
  }
  // Clave de desarrollo: NO usar en producción (por eso se exige arriba).
  const encryptionKey = Buffer.from(rawKey || "00".repeat(16) + "11".repeat(16), "hex");
  const bootEmail = (env.ADMIN_BOOTSTRAP_EMAIL ?? "").trim();
  const bootPassword = env.ADMIN_BOOTSTRAP_PASSWORD ?? "";
  const model = env.AI_MODEL || "claude-sonnet-5-5";
  const hours = (v: string | undefined, fallback: number) => Math.round(num(v, fallback) * 3_600_000);
  return {
    isProduction,
    port: num(env.PORT, 8787),
    host: env.HOST ?? "0.0.0.0",
    trustProxy: trust === undefined || trust === "" ? false : /^\d+$/.test(trust) ? Number(trust) : bool(trust, false),
    allowedOrigins: list(env.ALLOWED_ORIGINS),
    sessionSecret: sessionSecret || "dev-only-secret-change-me-in-production-please",
    dataDir: env.DATA_DIR || "data",
    encryptionKey,
    encryptionKeyIsDefault: !rawKey,
    adminBootstrap: bootEmail && bootPassword ? { email: bootEmail, password: bootPassword } : null,
    auth: {
      tenantIdleMs: hours(env.TENANT_SESSION_IDLE_HOURS, 12),
      tenantAbsoluteMs: hours(env.TENANT_SESSION_MAX_HOURS, 24 * 7),
      adminIdleMs: hours(env.ADMIN_SESSION_IDLE_HOURS, 2),
      adminAbsoluteMs: hours(env.ADMIN_SESSION_MAX_HOURS, 12),
      loginMaxFailuresPerUser: num(env.LOGIN_MAX_FAILURES_USER, 5),
      loginMaxFailuresPerIp: num(env.LOGIN_MAX_FAILURES_IP, 20),
      loginWindowMs: Math.round(num(env.LOGIN_WINDOW_MINUTES, 15) * 60_000),
    },
    ai: {
      apiKey,
      model,
      allowedModels: list(env.AI_ALLOWED_MODELS).length ? list(env.AI_ALLOWED_MODELS) : [model],
      effort: ["low", "medium", "high", "xhigh", "max"].includes(effort) ? effort : "medium",
      maxTokens: num(env.AI_MAX_TOKENS, 16000),
      timeoutMs: num(env.AI_TIMEOUT_MS, 120_000),
      sdkRetries: num(env.AI_SDK_RETRIES, 2),
      designRetries: Math.min(2, Math.max(0, num(env.AI_DESIGN_RETRIES, 2))),
      fallbacks: bool(env.AI_FALLBACKS, true),
      demoMode,
      pricing: {
        inputPerMTok: num(env.AI_PRICE_INPUT_PER_MTOK, 2),
        outputPerMTok: num(env.AI_PRICE_OUTPUT_PER_MTOK, 10),
        cacheReadPerMTok: num(env.AI_PRICE_CACHE_READ_PER_MTOK, 0.1),
        cacheWritePerMTok: num(env.AI_PRICE_CACHE_WRITE_PER_MTOK, 2.5),
      },
    },
    limits: {
      designsPerDayPerSession: num(env.LIMIT_DESIGNS_PER_DAY_SESSION, 10),
      burstPerMinutePerIp: num(env.LIMIT_BURST_PER_MINUTE_IP, 5),
      chatMaxChars: num(env.LIMIT_CHAT_MAX_CHARS, 500),
      projectsPerTenant: num(env.LIMIT_PROJECTS_PER_TENANT, 500),
      refinesPerDayPerSession: num(env.LIMIT_REFINES_PER_DAY_SESSION, 25),
      variantsPerDayPerSession: num(env.LIMIT_VARIANTS_PER_DAY_SESSION, 4),
    },
    logs: { usageFile: env.USAGE_LOG_FILE ?? "logs/usage.jsonl" },
  };
}
