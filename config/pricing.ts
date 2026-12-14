/**
 * Precios del presupuesto orientativo.
 *
 * VALORES DE EJEMPLO (mercado español, gama media, SIN IVA): hay que revisarlos
 * con la tienda antes de enseñárselos a clientes reales. Es el único archivo que
 * hay que tocar para cambiar tarifas; el cálculo vive en `quote/`.
 *
 * Este archivo se incluye en el navegador y en el servidor: no pongas aquí
 * costes internos ni márgenes que no quieras que vea el cliente.
 *
 * Cómo se calcula (resumen):
 * - Muebles: precio del cuerpo del mueble = fijo + €/cm de ancho (+ extra por cajón).
 *   Los frentes (puertas y cajones) se valoran aparte por m² con multiplicadores.
 * - Encimera: €/ml según material (fondo estándar) + suplemento por cm de fondo
 *   extra + huecos (fregadero, placa).
 * - Electrodomésticos: precio por unidad y variante.
 * - Montaje: porcentaje sobre muebles + frentes + encimera; transporte fijo.
 */
import type { BUDGETS } from "./catalog";

/** Identificadores de electrodoméstico con precio propio (variantes de `AppliancesSchema`). */
export const APPLIANCE_KEYS = [
  "fridge-integrated",
  "fridge-freestanding",
  "oven-under",
  "oven-column",
  "hob-induction",
  "hob-gas",
  "hood",
  "hood-island",
  "dishwasher",
  "microwave-column",
  "microwave-upper",
  "sink-single",
  "sink-double",
] as const;
export type ApplianceKey = (typeof APPLIANCE_KEYS)[number];

/** Tipos de hueco de encimera con suplemento. */
export type CutoutKey = "sink-single" | "sink-double" | "hob-induction" | "hob-gas";

/** Precio de un mueble: `fixed + perCm × ancho`. */
export interface ModulePrice {
  fixed: number;
  perCm: number;
}

export interface Pricing {
  /** Cuerpo del mueble (sin frentes ni electrodoméstico), por tipo de módulo. */
  modules: Record<string, ModulePrice>;
  /** Extra por cajón (guías y fondo de cajón), € por unidad. */
  drawerExtra: number;
  fronts: {
    /** € por m² de frente con acabado y puerta de referencia (multiplicadores = 1). */
    perM2: number;
    /** Multiplicador por acabado de frente (id de `FRONT_FINISHES`). Si falta, 1. */
    finish: Record<string, number>;
    /** Multiplicador por estilo de puerta (id de `DOOR_STYLES`). */
    doorStyle: Record<string, number>;
  };
  /** Precio por frente (puerta o cajón) según el tirador; uñero y presión incluyen el mecanizado/herraje. */
  handlePerFront: Record<string, number>;
  /** Perfil gola de aluminio, € por metro lineal (solo con puerta «gola»). */
  golaPerMl: number;
  countertop: {
    /** € por metro lineal para fondo estándar, por material (id de `COUNTERTOPS`). */
    perMl: Record<string, number>;
    /** Precio por metro lineal si el material no aparece arriba. */
    defaultPerMl: number;
    /** Fondo de referencia incluido en el precio (cm). */
    standardDepth: number;
    /** Suplemento por metro lineal y cada cm de fondo por encima del estándar (islas y penínsulas). */
    extraDepthPerMlPerCm: number;
    /** Suplemento por hueco (€ por unidad). */
    cutouts: Record<CutoutKey, number>;
  };
  /** Electrodomésticos, € por unidad (con grifería en el caso del fregadero). */
  appliances: Record<ApplianceKey, number>;
  /** Zócalo, € por metro lineal. */
  plinthPerMl: number;
  /** Regletas y rellenos laterales, € por cm de ancho. */
  fillerPerCm: number;
  lighting: {
    /** Tira LED bajo muebles altos, € por metro lineal (con transformador). */
    ledPerMl: number;
    spotEach: number;
    pendantEach: number;
  };
  /** Montaje: fracción sobre muebles + frentes + encimera. */
  installRate: number;
  /** Transporte, importe fijo. */
  transport: number;
  vatRate: number;
  /** Margen de la horquilla «desde–hasta» sobre el total con IVA (0,12 = ±12 %). */
  rangeMargin: number;
  /** Tramos de presupuesto del asistente (id de `BUDGETS`) en euros con IVA. */
  budgetRanges: Record<(typeof BUDGETS)[number]["id"], { min: number; max: number }>;
}

export const PRICING: Pricing = {
  modules: {
    "base-doors": { fixed: 45, perCm: 2.0 },
    "base-drawers": { fixed: 70, perCm: 2.4 },
    sink: { fixed: 50, perCm: 2.0 },
    dishwasher: { fixed: 35, perCm: 0.8 },
    oven: { fixed: 55, perCm: 2.0 },
    hob: { fixed: 70, perCm: 2.4 },
    "hob-oven": { fixed: 75, perCm: 2.4 },
    corner: { fixed: 90, perCm: 2.2 },
    // Los rellenos no son muebles: se valoran con `fillerPerCm`.
    filler: { fixed: 0, perCm: 0 },
    "tall-fridge": { fixed: 120, perCm: 2.8 },
    "tall-oven": { fixed: 140, perCm: 3.0 },
    "tall-pantry": { fixed: 130, perCm: 3.4 },
    "wall-doors": { fixed: 38, perCm: 1.3 },
    "wall-open": { fixed: 30, perCm: 1.0 },
    // La campana se valora como electrodoméstico.
    hood: { fixed: 0, perCm: 0 },
    "wall-microwave": { fixed: 45, perCm: 1.4 },
  },
  drawerExtra: 36,
  fronts: {
    perM2: 230,
    finish: {
      "blanco-roto": 1.0,
      arena: 1.0,
      "verde-salvia": 1.05,
      "azul-noche": 1.1,
      "gris-grafito": 1.1,
      terracota: 1.1,
      "roble-natural": 1.35,
      nogal: 1.5,
    },
    doorStyle: { lisa: 1.0, shaker: 1.25, gola: 1.1 },
  },
  handlePerFront: {
    "barra-negra": 12,
    "barra-laton": 19,
    "pomo-laton": 8,
    unero: 5,
    "sin-tirador": 10,
  },
  golaPerMl: 28,
  countertop: {
    perMl: {
      "cuarzo-blanco": 210,
      "marmol-calacatta": 420,
      "granito-negro": 260,
      "madera-roble": 230,
      microcemento: 280,
      terrazo: 300,
    },
    defaultPerMl: 250,
    standardDepth: 62,
    extraDepthPerMlPerCm: 2.8,
    cutouts: { "sink-single": 85, "sink-double": 130, "hob-induction": 65, "hob-gas": 65 },
  },
  appliances: {
    "fridge-integrated": 1150,
    "fridge-freestanding": 850,
    "oven-under": 520,
    "oven-column": 560,
    "hob-induction": 480,
    "hob-gas": 340,
    hood: 360,
    "hood-island": 780,
    dishwasher: 480,
    "microwave-column": 330,
    "microwave-upper": 220,
    "sink-single": 260,
    "sink-double": 360,
  },
  plinthPerMl: 14,
  fillerPerCm: 1.2,
  lighting: { ledPerMl: 32, spotEach: 28, pendantEach: 120 },
  installRate: 0.1,
  transport: 180,
  vatRate: 0.21,
  rangeMargin: 0.12,
  budgetRanges: {
    "hasta-6000": { min: 0, max: 6000 },
    "6000-10000": { min: 6000, max: 10000 },
    "10000-15000": { min: 10000, max: 15000 },
    "15000-25000": { min: 15000, max: 25000 },
    "mas-25000": { min: 25000, max: Number.POSITIVE_INFINITY },
  },
};

/** Override parcial de precios de una empresa: solo lo que cambia respecto a `PRICING` (valida `schema/pricing.ts`). */
export interface PricingOverride {
  vatRate?: number;
  installRate?: number;
  transport?: number;
  rangeMargin?: number;
  drawerExtra?: number;
  golaPerMl?: number;
  plinthPerMl?: number;
  fillerPerCm?: number;
  fronts?: { perM2?: number; finish?: Record<string, number>; doorStyle?: Record<string, number> };
  handlePerFront?: Record<string, number>;
  countertop?: { perMl?: Record<string, number>; defaultPerMl?: number; extraDepthPerMlPerCm?: number };
  appliances?: Partial<Record<ApplianceKey, number>>;
  lighting?: { ledPerMl?: number; spotEach?: number; pendantEach?: number };
}

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Mezcla profunda: solo se toman números finitos ≥ 0 de claves que ya existen en la base. */
function mergeNumbers<T>(base: T, over: unknown): T {
  if (typeof base === "number") return (typeof over === "number" && Number.isFinite(over) && over >= 0 ? over : base) as T;
  if (!isPlain(base) || !isPlain(over)) return base;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(base)) {
    out[key] = mergeNumbers((base as Record<string, unknown>)[key], Object.prototype.hasOwnProperty.call(over, key) ? over[key] : undefined);
  }
  return out as T;
}

/**
 * Precios completos de una empresa: `PRICING` con su override encima.
 * Sirve también para leer el JSON que llega del servidor (los infinitos de `budgetRanges`
 * no viajan en JSON y se conservan de `PRICING`). Código puro: navegador y servidor.
 */
export function resolvePricing(override?: unknown): Pricing {
  return mergeNumbers(structuredClone(PRICING), override);
}
