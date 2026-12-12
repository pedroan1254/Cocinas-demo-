import { randomUUID } from "node:crypto";
import type { KitchenDesign } from "../../schema/design";
import type { DesignRequest } from "../../schema/request";
import { normalizeDesign, validateDesign, type ValidationReport } from "../../validation";
import { sanitizeList, sanitizeText } from "../sanitize";
import { AiLayoutSchema, assembleDesign } from "./layout";
import { addUsage, emptyUsage, type LayoutModel, type TokenUsage } from "./model";
import type { VariantDirective } from "./variants";

export type ProgressStep = "analyzing" | "generating" | "validating" | "fixing" | "done";

export interface DesignOutcome {
  design: KitchenDesign;
  report: ValidationReport;
  attempts: number;
  usage: TokenUsage;
  /** Motivos internos de los intentos fallidos (solo para registros). */
  failures: string[];
}

export class DesignFailure extends Error {
  constructor(
    public readonly reason: string,
    public readonly usage: TokenUsage,
    public readonly attempts: number,
  ) {
    super(reason);
    this.name = "DesignFailure";
  }
}

/**
 * Bucle de diseño: propuesta → normalización → validación. Si hay errores,
 * se devuelven a la IA para que corrija (máximo `maxRetries` reintentos) y
 * al final se entrega el mejor intento con sus avisos.
 */
export async function runDesign(
  req: DesignRequest,
  model: LayoutModel,
  opts: { maxRetries: number; signal?: AbortSignal; directive?: VariantDirective; onProgress?: (step: ProgressStep, attempt: number) => void },
): Promise<DesignOutcome> {
  const progress = opts.onProgress ?? (() => {});
  const usage = emptyUsage();
  const failures: string[] = [];
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  let best: { design: KitchenDesign; report: ValidationReport } | null = null;

  progress("analyzing", 0);
  const session = model.open(req, opts.signal, opts.directive ? { directive: opts.directive } : undefined);
  let attempt = 0;

  for (; attempt <= opts.maxRetries; attempt++) {
    progress(attempt === 0 ? "generating" : "fixing", attempt);
    const proposal = await session.propose();
    addUsage(usage, proposal.usage);

    if (proposal.input == null) {
      failures.push(proposal.failure ?? "no-input");
      if (proposal.failure === "refusal") break;
      session.reject(["No has llamado a create_kitchen_layout."]);
      continue;
    }

    const parsed = AiLayoutSchema.safeParse(proposal.input);
    if (!parsed.success) {
      const errs = parsed.error.issues.slice(0, 10).map((i) => `Campo ${i.path.join(".") || "(raíz)"}: ${i.message}`);
      failures.push(`schema: ${errs.join(" | ").slice(0, 300)}`);
      session.reject(errs);
      continue;
    }

    progress("validating", attempt);
    const design = normalizeDesign(assembleDesign(req, parsed.data, id, createdAt));
    const report = validateDesign(design);
    if (!best || report.score < best.report.score) best = { design, report };
    if (report.errors.length === 0) break;
    failures.push(`rules: ${report.errors.map((e) => e.code).join(",")}`);
    if (attempt < opts.maxRetries) session.reject(report.errors.map((e) => e.message));
  }

  if (!best) throw new DesignFailure(failures.join("; ") || "no-proposal", usage, attempt);

  const { design, report } = best;
  design.notes = {
    summary: sanitizeText(design.notes.summary) || "Te proponemos esta distribución a partir de tus medidas y preferencias.",
    warnings: sanitizeList(design.notes.warnings),
  };
  design.issues = report.issues;
  progress("done", attempt);
  return { design, report, attempts: Math.min(attempt + 1, opts.maxRetries + 1), usage, failures };
}
