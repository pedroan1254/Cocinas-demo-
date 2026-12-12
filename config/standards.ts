/**
 * Medidas estándar de fabricación (cm). El cliente puede editarlas en el
 * formulario; estos son los valores por defecto y los límites admitidos.
 */

export const STANDARD_MODULE_WIDTHS = [30, 40, 45, 60, 80, 90, 120] as const;

export const DEFAULT_STANDARDS = {
  baseDepth: 60,
  worktopHeight: 90,
  worktopThickness: 3,
  plinthHeight: 10,
  upperDepth: 35,
  upperHeight: 70,
  /** Distancia libre entre encimera y la parte inferior de los altos. */
  upperClearance: 55,
  moduleWidths: [...STANDARD_MODULE_WIDTHS] as number[],
  fillerMin: 5,
  fillerMax: 10,
};

export type Standards = typeof DEFAULT_STANDARDS;

export const STANDARD_LIMITS = {
  baseDepth: { min: 45, max: 70 },
  worktopHeight: { min: 85, max: 100 },
  upperDepth: { min: 30, max: 40 },
  upperHeight: { min: 70, max: 90 },
  upperClearance: { min: 45, max: 70 },
} as const;

/** Reglas de ergonomía (cm). */
export const ERGONOMICS = {
  aisleMin: 90,
  aisleIdealMin: 100,
  aisleIdealMax: 120,
  aisleWithStools: 120,
  triangleSideMin: 120,
  triangleSideMax: 270,
  hobCornerMin: 30,
  sinkToWaterMax: 150,
  hobToExtractionMax: 350,
  /** Ancho mínimo de encimera libre a un lado de la placa. */
  hobSideClearance: 30,
  islandOverhangMin: 25,
  stoolWidth: 55,
  tolerance: 0.5,
};

/** Anchos admitidos por electrodoméstico (cm). */
export const APPLIANCE_WIDTHS: Record<string, readonly number[]> = {
  sink: [45, 60, 80, 90, 120],
  dishwasher: [45, 60],
  oven: [60],
  hob: [60, 80, 90],
  "hob-oven": [60, 80, 90],
  "tall-fridge": [60, 70, 90],
  "tall-oven": [60],
  "tall-pantry": [30, 40, 45, 60],
  corner: [90, 120],
};

/** Profundidad real de módulos especiales (cm) cuando difiere del fondo estándar. */
export const FREESTANDING_FRIDGE_DEPTH = 68;
