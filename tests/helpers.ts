import { planKitchen } from "../api/ai/demoPlanner";
import { assembleDesign } from "../api/ai/layout";
import type { KitchenDesign } from "../schema/design";
import type { DesignRequest } from "../schema/request";
import { normalizeDesign } from "../validation/normalize";
import { validateDesign } from "../validation/rules";

/** Diseño completo y determinista a partir de una petición (planificador por reglas). */
export function designFor(req: DesignRequest): KitchenDesign {
  const d = normalizeDesign(assembleDesign(req, planKitchen(req), "test", "2026-01-01T00:00:00.000Z"));
  return { ...d, issues: validateDesign(d).issues };
}

export const clone = <T>(v: T): T => structuredClone(v);

export const codes = (d: KitchenDesign) => validateDesign(d).issues.map((i) => i.code);
