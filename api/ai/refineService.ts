import { randomUUID } from "node:crypto";
import type { KitchenDesign } from "../../schema/design";
import type { ChatTurn } from "../../schema/refine";
import type { DesignRequest } from "../../schema/request";
import { normalizeDesign, validateDesign, type ValidationReport } from "../../validation";
import { MESSAGES } from "../messages";
import { containsForbidden, sanitizeList, sanitizeText } from "../sanitize";
import { DesignFailure, type ProgressStep } from "./designService";
import { AiRefineSchema, assembleDesign } from "./layout";
import { addUsage, emptyUsage, type LayoutModel, type TokenUsage } from "./model";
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
}

/** Partes del diseño que puede cambiar un ajuste (sirve para saber si hubo cambios reales). */
const signature = (d: KitchenDesign) =>
  JSON.stringify([d.runs, d.uppers, d.island, d.lighting, d.brief.layout, d.brief.appliances, d.materials]);

/** Texto para el cliente: siempre filtrado; si queda vacío o delata tecnología interna, el respaldo. */
export function safeReply(reply: string): string {
  const clean = sanitizeText(reply, 600);
  return !clean || containsForbidden(clean) ? NOVA_FALLBACK_REPLY : clean;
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
  const base = { usage, failures, errors: validateDesign(original).errors.length, warnings: 0 };
  const unchanged = (reply: string, attempts: number): RefineOutcome => ({ ...base, design: original, reply: safeReply(reply), changed: false, attempts });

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

    if (proposal.kind === "text") {
      progress("done", attempt);
      return unchanged(proposal.reply, attempt + 1);
    }
    if (proposal.kind === "none") {
      failures.push(proposal.failure);
      if (proposal.failure === "refusal") break;
      session.reject(["No has llamado a update_kitchen_layout ni has respondido con texto."]);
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
    if (attempt < opts.maxRetries) session.reject(report.errors.map((e) => e.message));
  }

  if (!best) throw new DesignFailure(failures.join("; ") || "no-proposal", usage, attempt);
  progress("done", attempt);
  const attempts = Math.min(attempt + 1, opts.maxRetries + 1);

  if (best.report.errors.length > 0) return { ...unchanged(MESSAGES.refineNoChange, attempts), errors: best.report.errors.length };

  const design = best.design;
  design.notes = {
    summary: sanitizeText(design.notes.summary) || "Hemos ajustado el diseño a tu petición.",
    warnings: sanitizeList(design.notes.warnings),
  };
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

