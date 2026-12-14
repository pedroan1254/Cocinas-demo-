/** Tipos del presupuesto y del despiece. Sin dependencias: se usan en navegador y servidor. */

export type CutListCategory = "bajo" | "alto" | "columna" | "isla";

export interface CutListItem {
  id: string; // id del módulo del diseño
  ref: string; // referencia corta legible: «B1», «A3», «C1», «I2»…
  zone: string; // «Pared A», «Isla», «Península»…
  category: CutListCategory;
  typeLabel: string; // «Bajo con cajones», «Fregadero», «Columna frigorífico»…
  width: number;
  height: number;
  depth: number; // cm
  doors: number;
  drawers: number;
  appliance: string | null; // nombre legible del electrodoméstico, si lo hay
  /** Identificador interno del tipo de módulo (para valorar). */
  type?: string;
  /** Claves de electrodoméstico (para valorar). */
  applianceKeys?: string[];
}

export interface CountertopPiece {
  zone: string;
  length: number;
  depth: number;
  cutouts: string[];
  /** Claves de hueco (para valorar). */
  cutoutKeys?: string[];
}

export interface CutList {
  items: CutListItem[];
  countertops: CountertopPiece[];
  countertopMaterial: string; // etiqueta legible
  frontFinish: string;
  doorStyle: string;
  handle: string; // etiquetas legibles
  plinthLength: number; // cm
  frontsArea: number; // m², 2 decimales
  handles: number; // nº de tiradores (0 si gola/uñero/sin tirador)
  appliances: { label: string; count: number; key?: string }[];
  lighting: { ledLength: number; spots: number; pendants: number };
  /** Regletas y rellenos (no son muebles): unidades y ancho total en cm. */
  fillers?: { count: number; width: number };
  /** Nº de frentes (puertas y cajones) con tirador, uñero o apertura por presión. */
  frontPieces?: number;
  /** Longitud de perfil gola en cm (0 si la puerta no es gola). */
  golaLength?: number;
}

export interface QuoteLine {
  id: string;
  label: string;
  detail: string;
  amount: number; // € sin IVA, redondeado a euros
}

export interface Quote {
  lines: QuoteLine[];
  subtotal: number;
  vatRate: number;
  vat: number;
  total: number;
  rangeMin: number;
  rangeMax: number; // total con IVA ± horquilla, redondeado a 10 €
  currency: "EUR";
  budgetFit: "below" | "within" | "above" | null; // comparación con design.brief.budget
}
