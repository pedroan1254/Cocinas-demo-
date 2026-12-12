import type { KitchenDesign } from "../../schema/design";
import type { DesignRequest } from "../../schema/request";
import { DesignFailure, runDesign, type DesignOutcome, type ProgressStep } from "./designService";
import { addUsage, emptyUsage, type LayoutModel, type TokenUsage } from "./model";

export type VariantId = "equilibrada" | "almacenaje" | "encimera";

export interface VariantDirective {
  id: VariantId;
  label: string;
  /** Instrucción adicional para la IA (solo servidor). */
  instruction: string;
}

export const VARIANT_DIRECTIVES: VariantDirective[] = [
  {
    id: "equilibrada",
    label: "Equilibrada",
    instruction: "Busca el mejor equilibrio entre almacenaje, superficie de trabajo y circulación.",
  },
  {
    id: "almacenaje",
    label: "Más almacenaje",
    instruction:
      "Prioriza el almacenaje: añade columnas despensa si caben, muebles altos en todos los tramos posibles y cajoneros (módulos de cajones) en los bajos.",
  },
  {
    id: "encimera",
    label: "Más encimera libre",
    instruction:
      "Maximiza la zona de trabajo continua de encimera, agrupando columnas y electrodomésticos altos en un extremo, y usa menos muebles altos.",
  },
];

export interface VariantsCallbacks {
  onProgress: (index: number, step: ProgressStep, attempt: number) => void;
  onVariant: (index: number, directive: VariantDirective, design: KitchenDesign) => void;
  onError: (index: number, directive: VariantDirective, err: unknown) => void;
}

export interface VariantsOutcome {
  succeeded: number;
  failed: number;
  usage: TokenUsage;
  outcomes: (DesignOutcome | null)[];
}

/** Lanza todas las variantes en paralelo; cada una avisa en cuanto termina. */
export async function runVariants(
  req: DesignRequest,
  model: LayoutModel,
  opts: { maxRetries: number; signal?: AbortSignal; directives?: VariantDirective[] } & VariantsCallbacks,
): Promise<VariantsOutcome> {
  const directives = opts.directives ?? VARIANT_DIRECTIVES;
  const usage = emptyUsage();
  const outcomes = await Promise.all(
    directives.map(async (directive, index): Promise<DesignOutcome | null> => {
      try {
        const outcome = await runDesign(req, model, {
          maxRetries: opts.maxRetries,
          signal: opts.signal,
          directive,
          onProgress: (step, attempt) => opts.onProgress(index, step, attempt),
        });
        addUsage(usage, outcome.usage);
        if (!opts.signal?.aborted) opts.onVariant(index, directive, outcome.design);
        return outcome;
      } catch (err) {
        if (err instanceof DesignFailure) addUsage(usage, err.usage);
        if (!opts.signal?.aborted) opts.onError(index, directive, err);
        return null;
      }
    }),
  );
  const succeeded = outcomes.filter(Boolean).length;
  return { succeeded, failed: outcomes.length - succeeded, usage, outcomes };
}
