import Anthropic from "@anthropic-ai/sdk";
import type { DesignRequest } from "../../schema/request";
import type { ServerConfig } from "../env";
import { planKitchen } from "./demoPlanner";
import { SYSTEM_PROMPT, buildCorrectionMessage, buildUserMessage } from "./prompt";
import { KITCHEN_TOOL, KITCHEN_TOOL_NAME } from "./toolSchema";

export interface TokenUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export const emptyUsage = (): TokenUsage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });

export function addUsage(target: TokenUsage, u: TokenUsage) {
  target.input += u.input;
  target.output += u.output;
  target.cacheRead += u.cacheRead;
  target.cacheWrite += u.cacheWrite;
}

export interface Proposal {
  /** Entrada de la herramienta (sin validar) o null si no hubo propuesta. */
  input: unknown;
  usage: TokenUsage;
  /** Motivo interno (solo para registros) cuando no hay propuesta. */
  failure?: "refusal" | "max_tokens" | "no-tool";
}

export interface LayoutSession {
  propose(): Promise<Proposal>;
  /** Devuelve a la IA los errores concretos para que corrija. */
  reject(errors: string[]): void;
}

export interface LayoutModel {
  kind: "ai" | "demo" | "test";
  open(req: DesignRequest, signal?: AbortSignal): LayoutSession;
}

/* ------------------------------------------------------------------ */

export function createAiModel(cfg: ServerConfig["ai"]): LayoutModel {
  // El SDK ya reintenta errores transitorios (429, 5xx, red) con espera exponencial.
  const client = new Anthropic({ apiKey: cfg.apiKey, timeout: cfg.timeoutMs, maxRetries: cfg.sdkRetries });

  return {
    kind: "ai",
    open(req, signal) {
      const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: buildUserMessage(req) }];
      let pendingToolId: string | null = null;

      return {
        async propose() {
          const usage = emptyUsage();
          for (let nudge = 0; nudge < 2; nudge++) {
            const res = await client.beta.messages.create(
              {
                model: cfg.model,
                max_tokens: cfg.maxTokens,
                system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
                tools: [KITCHEN_TOOL as unknown as Anthropic.Beta.BetaTool],
                // Este modelo no admite forzar herramienta: "auto" + instrucción explícita + esquema estricto.
                tool_choice: { type: "auto", disable_parallel_tool_use: true },
                output_config: { effort: cfg.effort },
                messages,
                ...(cfg.fallbacks ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
              },
              { signal },
            );
            addUsage(usage, {
              input: res.usage.input_tokens,
              output: res.usage.output_tokens,
              cacheRead: res.usage.cache_read_input_tokens ?? 0,
              cacheWrite: res.usage.cache_creation_input_tokens ?? 0,
            });
            // Se devuelve el contenido íntegro (incluidos los bloques de razonamiento) en el siguiente turno.
            messages.push({ role: "assistant", content: res.content as Anthropic.Beta.BetaContentBlockParam[] });

            if (res.stop_reason === "refusal") return { input: null, usage, failure: "refusal" };
            if (res.stop_reason === "max_tokens") return { input: null, usage, failure: "max_tokens" };
            const tool = res.content.find((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use" && b.name === KITCHEN_TOOL_NAME);
            if (tool) {
              pendingToolId = tool.id;
              return { input: tool.input, usage };
            }
            messages.push({ role: "user", content: "Responde únicamente llamando a create_kitchen_layout con el diseño completo." });
          }
          return { input: null, usage, failure: "no-tool" };
        },
        reject(errors) {
          const text = buildCorrectionMessage(errors);
          if (pendingToolId) {
            messages.push({ role: "user", content: [{ type: "tool_result", tool_use_id: pendingToolId, is_error: true, content: text }] });
            pendingToolId = null;
          } else {
            messages.push({ role: "user", content: text });
          }
        },
      };
    },
  };
}

/* ------------------------------------------------------------------ */

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    });
  });

/** Modo demostración: planificador por reglas, sin coste. */
export function createDemoModel(delayMs = 700): LayoutModel {
  return {
    kind: "demo",
    open(req, signal) {
      return {
        async propose() {
          await sleep(delayMs, signal);
          return { input: planKitchen(req), usage: emptyUsage() };
        },
        reject() {},
      };
    },
  };
}

export function estimateCostUsd(u: TokenUsage, p: ServerConfig["ai"]["pricing"]): number {
  return (u.input * p.inputPerMTok + u.output * p.outputPerMTok + u.cacheRead * p.cacheReadPerMTok + u.cacheWrite * p.cacheWritePerMTok) / 1_000_000;
}
