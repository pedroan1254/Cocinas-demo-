import type { DesignIssue, KitchenDesign } from "../../schema/design";

/**
 * Identifica el módulo o alto al que se refiere un aviso de las reglas: usa el
 * `target` que fija la regla y, si no hay, deduce el módulo por el código. Es una
 * ayuda para seleccionar: devuelve null si no se puede saber con claridad.
 */
export function issueTarget(d: KitchenDesign, issue: DesignIssue): string | null {
  if (issue.target) return issue.target;
  const mods = [...d.runs.flatMap((r) => r.modules), ...(d.island?.modules ?? [])];
  const firstOf = (...types: string[]) => mods.find((m) => types.includes(m.type))?.id ?? null;
  switch (issue.code) {
    case "sink-water":
    case "sink-window":
    case "sink-count":
      return firstOf("sink");
    case "hob-corner":
    case "hob-window":
    case "hob-count":
      return firstOf("hob", "hob-oven");
    case "hood-extraction":
    case "hood-align":
    case "hood-missing":
      return d.uppers.find((u) => u.type === "hood")?.id ?? firstOf("hob", "hob-oven");
    case "fridge-wall":
    case "fridge-count":
      return firstOf("tall-fridge");
    case "dishwasher-count":
      return firstOf("dishwasher");
    case "oven-missing":
      return firstOf("oven", "hob-oven", "tall-oven");
    default:
      return null;
  }
}
