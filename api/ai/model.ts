import Anthropic from "@anthropic-ai/sdk";
import type { KitchenDesign } from "../../schema/design";
import type { ChatTurn } from "../../schema/refine";
import type { DesignRequest } from "../../schema/request";
import type { ServerConfig } from "../env";
import { planKitchen } from "./demoPlanner";
import { interpretRefine } from "./demoRefine";
import { REFINE_SYSTEM_PROMPT, SYSTEM_PROMPT, buildCorrectionMessage, buildRefineMessage, buildUserMessage } from "./prompt";
import { AiAnswerSchema } from "./layout";
import { ANSWER_TOOL, ANSWER_TOOL_NAME, KITCHEN_TOOL, REFINE_TOOL, REFINE_TOOL_NAME, type AnswerTopic } from "./toolSchema";
import type { VariantDirective } from "./variants";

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

export interface OpenOptions {
  /** Directriz de estilo (variantes). */
  directive?: VariantDirective;
}

/** Contexto de un ajuste: diseño actual, petición del cliente e historial reciente. */
export interface RefineContext {
  design: KitchenDesign;
  message: string;
  history: ChatTurn[];
}

/**
 * Resultado de un turno de ajuste: nueva distribución, respuesta sin cambios o nada utilizable.
 * Nunca hay texto libre: una respuesta es siempre un `topic` y el servidor decide qué texto ve el cliente
 * (en `fuera_de_tema` y `cambio_estancia` se ignora `reply`).
 */
export type RefineProposal = { usage: TokenUsage } & (
  | { kind: "layout"; input: unknown; reply: string }
  | { kind: "answer"; topic: AnswerTopic; reply: string }
  | { kind: "none"; failure: "refusal" | "max_tokens" | "no-tool" }
);

export interface RefineSession {
  propose(): Promise<RefineProposal>;
  reject(errors: string[]): void;
}

export interface LayoutModel {
  kind: "ai" | "demo" | "test";
  open(req: DesignRequest, signal?: AbortSignal, opts?: OpenOptions): LayoutSession;
  /** Chat de ajustes. Opcional para que los modelos de prueba antiguos sigan siendo válidos. */
  openRefine?(req: DesignRequest, ctx: RefineContext, signal?: AbortSignal): RefineSession;
}

/* ------------------------------------------------------------------ */

type ToolDef = typeof KITCHEN_TOOL | typeof REFINE_TOOL | typeof ANSWER_TOOL;

/** Parte del cliente del SDK que usamos (permite inyectar uno falso en los tests). */
export interface AiClient {
  beta: { messages: { create: (body: any, options?: any) => Promise<Anthropic.Beta.BetaMessage> } };
}

export function createAiModel(cfg: ServerConfig["ai"], injected?: AiClient): LayoutModel {
  // El SDK ya reintenta errores transitorios (429, 5xx, red) con espera exponencial.
  const client: AiClient = injected ?? new Anthropic({ apiKey: cfg.apiKey, timeout: cfg.timeoutMs, maxRetries: cfg.sdkRetries });

  /** Un turno con el modelo: añade la respuesta íntegra al historial y contabiliza el uso. */
  async function turn(system: string, tools: ToolDef[], messages: Anthropic.Beta.BetaMessageParam[], usage: TokenUsage, signal?: AbortSignal) {
    const res = await client.beta.messages.create(
      {
        model: cfg.model,
        max_tokens: cfg.maxTokens,
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
        tools: tools as unknown as Anthropic.Beta.BetaTool[],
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
    const toolUse = res.content.find((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use" && tools.some((t) => t.name === b.name));
    const text = res.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    const failure = res.stop_reason === "refusal" ? ("refusal" as const) : res.stop_reason === "max_tokens" ? ("max_tokens" as const) : undefined;
    return { toolUse, text, failure };
  }

  /** Devuelve los errores a la IA como resultado fallido de la herramienta (o como mensaje si no hay llamada pendiente). */
  const rejecter = (messages: Anthropic.Beta.BetaMessageParam[], pending: { id: string | null }) => (errors: string[]) => {
    const text = buildCorrectionMessage(errors);
    if (pending.id) {
      messages.push({ role: "user", content: [{ type: "tool_result", tool_use_id: pending.id, is_error: true, content: text }] });
      pending.id = null;
    } else {
      messages.push({ role: "user", content: text });
    }
  };

  return {
    kind: "ai",
    open(req, signal, opts) {
      const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: buildUserMessage(req, opts?.directive?.instruction) }];
      const pending = { id: null as string | null };

      return {
        async propose() {
          const usage = emptyUsage();
          for (let nudge = 0; nudge < 2; nudge++) {
            const { toolUse, failure } = await turn(SYSTEM_PROMPT, [KITCHEN_TOOL], messages, usage, signal);
            if (failure) return { input: null, usage, failure };
            if (toolUse) {
              pending.id = toolUse.id;
              return { input: toolUse.input, usage };
            }
            messages.push({ role: "user", content: "Responde únicamente llamando a create_kitchen_layout con el diseño completo." });
          }
          return { input: null, usage, failure: "no-tool" };
        },
        reject: rejecter(messages, pending),
      };
    },

    openRefine(req, ctx, signal) {
      const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: buildRefineMessage(req, ctx) }];
      const pending = { id: null as string | null };

      return {
        async propose() {
          const usage = emptyUsage();
          let sawText = false;
          for (let nudge = 0; nudge < 2; nudge++) {
            const { toolUse, text, failure } = await turn(REFINE_SYSTEM_PROMPT, [REFINE_TOOL, ANSWER_TOOL], messages, usage, signal);
            if (failure) return { kind: "none", usage, failure };
            if (toolUse?.name === REFINE_TOOL_NAME) {
              pending.id = toolUse.id;
              const reply = (toolUse.input as { reply?: unknown } | null)?.reply;
              return { kind: "layout", input: toolUse.input, reply: typeof reply === "string" ? reply : "", usage };
            }
            if (toolUse?.name === ANSWER_TOOL_NAME) {
              const parsed = AiAnswerSchema.safeParse(toolUse.input);
              // Una llamada mal formada se trata como fuera de tema: nunca se improvisa texto para el cliente.
              return parsed.success
                ? { kind: "answer", topic: parsed.data.topic, reply: parsed.data.reply, usage }
                : { kind: "answer", topic: "fuera_de_tema", reply: "", usage };
            }
            sawText ||= text.length > 0;
            messages.push({ role: "user", content: "Responde únicamente llamando a update_kitchen_layout o answer_client." });
          }
          // Texto sin herramienta tras el empujón: el texto del modelo se descarta y el servidor responde con el mensaje fijo.
          if (sawText) return { kind: "answer", topic: "fuera_de_tema", reply: "", usage };
          return { kind: "none", usage, failure: "no-tool" };
        },
        reject: rejecter(messages, pending),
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
    open(req, signal, opts) {
      return {
        async propose() {
          await sleep(delayMs, signal);
          return { input: planKitchen(req, { variant: opts?.directive?.id }), usage: emptyUsage() };
        },
        reject() {},
      };
    },
    openRefine(req, ctx, signal) {
      return {
        async propose() {
          await sleep(delayMs, signal);
          return interpretRefine(req, ctx);
        },
        reject() {},
      };
    },
  };
}

export function estimateCostUsd(u: TokenUsage, p: ServerConfig["ai"]["pricing"]): number {
  return (u.input * p.inputPerMTok + u.output * p.outputPerMTok + u.cacheRead * p.cacheReadPerMTok + u.cacheWrite * p.cacheWritePerMTok) / 1_000_000;
}
