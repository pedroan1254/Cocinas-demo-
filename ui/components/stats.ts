import { isTall, type KitchenDesign } from "../../schema/design";

export interface DesignStats {
  /** Módulos de los tramos y de la isla (incluye columnas y rellenos). */
  modules: number;
  /** Centímetros lineales de encimera (bajos sin columnas + isla). */
  counterCm: number;
  bases: number;
  talls: number;
  uppers: number;
}

export function designStats(d: KitchenDesign): DesignStats {
  const all = [...d.runs.flatMap((r) => r.modules), ...(d.island?.modules ?? [])];
  const counterCm = d.runs.reduce((acc, r) => acc + r.modules.filter((m) => !isTall(m.type)).reduce((a, m) => a + m.width, 0), 0) + (d.island?.length ?? 0);
  return {
    modules: all.length,
    counterCm,
    bases: all.filter((m) => !isTall(m.type) && m.type !== "filler").length,
    talls: all.filter((m) => isTall(m.type)).length,
    uppers: d.uppers.length,
  };
}

/** Huella de la composición (tramos, altos e isla) para detectar diseños idénticos. */
export function layoutSignature(d: KitchenDesign): string {
  return JSON.stringify({ runs: d.runs, uppers: d.uppers, island: d.island });
}
