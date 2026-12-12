import type { LayoutType } from "../../schema/design";

const NAMES: Record<LayoutType, [string, string]> = {
  lineal: ["Lineal", "lineal"],
  l: ["En L", "en L"],
  u: ["En U", "en U"],
  paralela: ["Paralela", "paralela"],
  isla: ["Con isla", "con isla"],
  peninsula: ["Con península", "con península"],
};

/** Nombre de la distribución para títulos ("En L"). */
export const layoutName = (t: LayoutType) => NAMES[t][0];
/** Nombre en mitad de frase ("Tu cocina en L"). */
export const layoutPhrase = (t: LayoutType) => NAMES[t][1];
