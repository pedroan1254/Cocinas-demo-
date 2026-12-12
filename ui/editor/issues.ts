import type { DesignIssue, KitchenDesign } from "../../schema/design";

/**
 * Identifica el módulo o alto al que se refiere un aviso de las reglas. Busca
 * identificadores en el texto y, si no hay, usa el código de la regla. Es una
 * ayuda para seleccionar: devuelve null si no se puede saber con claridad.
 */
export function issueTarget(d: KitchenDesign, issue: DesignIssue): string | null {
  const ids = [...d.runs.flatMap((r) => r.modules.map((m) => m.id)), ...(d.island?.modules.map((m) => m.id) ?? []), ...d.uppers.map((u) => u.id)].filter((id) => id.length > 0);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let best: { id: string; at: number } | null = null;
  for (const id of ids) {
    const m = new RegExp(`(?<![\\w-])${esc(id)}(?![\\w-])`).exec(issue.message);
    if (m && (!best || m.index < best.at)) best = { id, at: m.index };
  }
  if (best) return best.id;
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
