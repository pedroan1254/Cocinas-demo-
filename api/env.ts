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
  ai: {
    apiKey: string;
    model: string;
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
    designsPerDayPerSession: number;
    designsPerDayPerIp: number;
    burstPerMinutePerIp: number;
    chatMaxChars: number;
    refinesPerDayPerSession: number;
    variantsPerDayPerSession: number;
  };
  logs: { usageFile: string };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const isProduction = env.NODE_ENV === "production";
  const apiKey = env.AI_API_KEY ?? "";
  const demoMode = bool(env.AI_DEMO_MODE, !apiKey && !isProduction);
  const effort = (env.AI_EFFORT ?? "medium") as Effort;
  const sessionSecret = env.SESSION_SECRET ?? "";
  if (isProduction && sessionSecret.length < 32) {
    throw new Error("SESSION_SECRET debe tener al menos 32 caracteres en producción.");
  }
  const trust = env.TRUST_PROXY;
  return {
    isProduction,
    port: num(env.PORT, 8787),
    host: env.HOST ?? "0.0.0.0",
    trustProxy: trust === undefined || trust === "" ? false : /^\d+$/.test(trust) ? Number(trust) : bool(trust, false),
    allowedOrigins: list(env.ALLOWED_ORIGINS),
    sessionSecret: sessionSecret || "dev-only-secret-change-me-in-production-please",
    ai: {
      apiKey,
      model: env.AI_MODEL || "claude-sonnet-5-5",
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
      designsPerDayPerIp: num(env.LIMIT_DESIGNS_PER_DAY_IP, 30),
      burstPerMinutePerIp: num(env.LIMIT_BURST_PER_MINUTE_IP, 5),
      chatMaxChars: num(env.LIMIT_CHAT_MAX_CHARS, 500),
      refinesPerDayPerSession: num(env.LIMIT_REFINES_PER_DAY_SESSION, 25),
      variantsPerDayPerSession: num(env.LIMIT_VARIANTS_PER_DAY_SESSION, 4),
    },
    logs: { usageFile: env.USAGE_LOG_FILE ?? "logs/usage.jsonl" },
  };
}
