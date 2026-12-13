import { randomUUID } from "node:crypto";
import type { KitchenDesign } from "../../schema/design";
import type { ChatTurn } from "../../schema/refine";
import type { DesignRequest } from "../../schema/request";
import { issueForModel, normalizeDesign, validateDesign, type ValidationReport } from "../../validation";
import { MESSAGES } from "../messages";
import { clipText, containsForbidden, sanitizeNotes, sanitizeText } from "../sanitize";
import { DesignFailure, type ProgressStep } from "./designService";
import { AiRefineSchema, assembleDesign } from "./layout";
import { addUsage, emptyUsage, type LayoutModel, type TokenUsage } from "./model";
import type { AnswerTopic } from "./toolSchema";
import { NOVA_FALLBACK_REPLY } from "./prompt";

export interface RefineOutcome {
  design: KitchenDesign;
  reply: string;
  changed: boolean;
  attempts: number;
  usage: TokenUsage;
  /** Motivos internos de los intentos fallidos (solo para registros). */
  failures: string[];
  errors: number;
  warnings: number;
  /** La petición se rechazó por ser ajena a la cocina (solo para registros). */
  offTopic: boolean;
}

/** Partes del diseño que puede cambiar un ajuste (sirve para saber si hubo cambios reales). */
const signature = (d: KitchenDesign) =>
  JSON.stringify([d.runs, d.uppers, d.island, d.lighting, d.brief.layout, d.brief.appliances, d.materials]);

export const REPLY_MAX = 400;

/** Texto del modelo para el cliente: filtrado y recortado a 400; si queda vacío o delata tecnología interna, el respaldo. */
export function safeReply(reply: string): string {
  const clean = clipText(sanitizeText(reply, 4000), REPLY_MAX);
  return !clean || containsForbidden(clean) ? NOVA_FALLBACK_REPLY : clean;
}

/** El servidor decide qué texto ve el cliente según el tema: el texto del modelo solo llega en «cocina». */
export function replyForTopic(topic: AnswerTopic, modelReply: string): string {
  if (topic === "fuera_de_tema") return MESSAGES.offTopic;
  if (topic === "cambio_estancia") return MESSAGES.roomChange;
  return safeReply(modelReply);
}

/**
 * Bucle de ajuste: propuesta → reglas → corrección (hasta `maxRetries`).
 * Si la IA solo responde con texto, o no consigue un diseño sin errores,
 * se conserva el diseño original.
 */
export async function runRefine(
  req: DesignRequest,
  ctx: { design: KitchenDesign; message: string; history: ChatTurn[] },
  model: LayoutModel,
  opts: { maxRetries: number; signal?: AbortSignal; onProgress?: (step: ProgressStep, attempt: number) => void },
): Promise<RefineOutcome> {
  const progress = opts.onProgress ?? (() => {});
  const usage = emptyUsage();
  const failures: string[] = [];
  const original = ctx.design;
  const base = { usage, failures, errors: validateDesign(original).errors.length, warnings: 0, offTopic: false };
  const unchanged = (reply: string, attempts: number): RefineOutcome => ({ ...base, design: original, reply, changed: false, attempts });

  if (!model.openRefine) throw new DesignFailure("model-without-refine", usage, 0);

  const id = randomUUID();
  const createdAt = new Date().toISOString();
  let best: { design: KitchenDesign; report: ValidationReport; reply: string } | null = null;

  progress("analyzing", 0);
  const session = model.openRefine(req, ctx, opts.signal);
  let attempt = 0;

  for (; attempt <= opts.maxRetries; attempt++) {
    progress(attempt === 0 ? "generating" : "fixing", attempt);
    const proposal = await session.propose();
    addUsage(usage, proposal.usage);

    if (proposal.kind === "answer") {
      progress("done", attempt);
      return { ...unchanged(replyForTopic(proposal.topic, proposal.reply), attempt + 1), offTopic: proposal.topic === "fuera_de_tema" };
    }
    if (proposal.kind === "none") {
      failures.push(proposal.failure);
      if (proposal.failure === "refusal") break;
      session.reject(["No has llamado a update_kitchen_layout ni a answer_client."]);
      continue;
    }

    const parsed = AiRefineSchema.safeParse(proposal.input);
    if (!parsed.success) {
      const errs = parsed.error.issues.slice(0, 10).map((i) => `Campo ${i.path.join(".") || "(raíz)"}: ${i.message}`);
      failures.push(`schema: ${errs.join(" | ").slice(0, 300)}`);
      session.reject(errs);
      continue;
    }

    progress("validating", attempt);
    // La IA solo puede tocar distribución, electrodomésticos y acabados; sala y medidas estándar no cambian.
    const nextReq: DesignRequest = { ...req, brief: { ...req.brief, ...parsed.data.brief }, materials: parsed.data.materials };
    const design = normalizeDesign(assembleDesign(nextReq, parsed.data, id, createdAt));
    const report = validateDesign(design);
    if (!best || report.score < best.report.score) best = { design, report, reply: parsed.data.reply || proposal.reply };
    if (report.errors.length === 0) break;
    failures.push(`rules: ${report.errors.map((e) => e.code).join(",")}`);
    if (attempt < opts.maxRetries) session.reject(report.errors.map(issueForModel));
  }

  if (!best) throw new DesignFailure(failures.join("; ") || "no-proposal", usage, attempt);
  progress("done", attempt);
  const attempts = Math.min(attempt + 1, opts.maxRetries + 1);

  if (best.report.errors.length > 0) return { ...unchanged(MESSAGES.refineNoChange, attempts), errors: best.report.errors.length };

  const design = best.design;
  design.notes = sanitizeNotes(design.notes, "Hemos ajustado el diseño a tu petición.");
  design.issues = best.report.issues;
  return {
    ...base,
    design,
    reply: safeReply(best.reply),
    changed: signature(design) !== signature(original),
    attempts,
    errors: 0,
    warnings: best.report.warnings.length,
  };
}

