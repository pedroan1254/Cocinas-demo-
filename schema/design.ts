import { z } from "zod";

// Mensajes de validación en español (cliente y servidor).
z.config(z.locales.es());
import { DEFAULT_STANDARDS, STANDARD_LIMITS } from "../config/standards";
import {
  BUDGET_IDS,
  COUNTERTOP_IDS,
  DOOR_STYLE_IDS,
  FLOOR_IDS,
  FRONT_IDS,
  HANDLE_IDS,
  TILE_IDS,
} from "../config/catalog";

/**
 * Convenciones (todas las medidas en cm):
 * - Planta rectangular. Eje X = largo (pared A), eje Z = ancho (pared B). Y = altura.
 * - Pared A: fondo (z = 0). B: derecha (x = largo). C: frente (z = ancho). D: izquierda (x = 0).
 * - Las posiciones sobre una pared ("offset") se miden desde su esquina izquierda
 *   mirando la pared desde dentro de la cocina.
 */

export const WALL_IDS = ["A", "B", "C", "D"] as const;
export const WallIdSchema = z.enum(WALL_IDS);
export type WallId = z.infer<typeof WallIdSchema>;

export const LAYOUT_TYPES = ["lineal", "l", "u", "paralela", "isla", "peninsula"] as const;
export const LayoutTypeSchema = z.enum(LAYOUT_TYPES);
export type LayoutType = z.infer<typeof LayoutTypeSchema>;

const cm = (min: number, max: number) => z.number().finite().min(min).max(max);

export const OpeningSchema = z.object({
  id: z.string().min(1).max(40),
  wall: WallIdSchema,
  kind: z.enum(["door", "window"]),
  offset: cm(0, 1500),
  width: cm(30, 400),
  height: cm(30, 300),
  /** Altura del antepecho (ventanas). 0 en puertas. */
  sill: cm(0, 250),
});
export type Opening = z.infer<typeof OpeningSchema>;

export const UtilityPointSchema = z.object({
  wall: WallIdSchema,
  offset: cm(0, 1500),
});
export type UtilityPoint = z.infer<typeof UtilityPointSchema>;

export const RoomSchema = z.object({
  length: cm(150, 1500),
  width: cm(150, 1500),
  height: cm(220, 400),
  openings: z.array(OpeningSchema).max(12),
  utilities: z.object({
    water: UtilityPointSchema,
    drain: UtilityPointSchema,
    extraction: UtilityPointSchema,
  }),
});
export type Room = z.infer<typeof RoomSchema>;

export const StandardsSchema = z.object({
  baseDepth: cm(STANDARD_LIMITS.baseDepth.min, STANDARD_LIMITS.baseDepth.max),
  worktopHeight: cm(STANDARD_LIMITS.worktopHeight.min, STANDARD_LIMITS.worktopHeight.max),
  worktopThickness: cm(1, 8),
  plinthHeight: cm(5, 20),
  upperDepth: cm(STANDARD_LIMITS.upperDepth.min, STANDARD_LIMITS.upperDepth.max),
  upperHeight: cm(STANDARD_LIMITS.upperHeight.min, STANDARD_LIMITS.upperHeight.max),
  upperClearance: cm(STANDARD_LIMITS.upperClearance.min, STANDARD_LIMITS.upperClearance.max),
  moduleWidths: z.array(cm(20, 150)).min(1).max(12),
  fillerMin: cm(0, 10),
  fillerMax: cm(2, 15),
});

export const AppliancesSchema = z.object({
  fridge: z.enum(["integrated", "freestanding"]),
  oven: z.enum(["under-counter", "column"]),
  hob: z.enum(["induction", "gas"]),
  hood: z.boolean(),
  dishwasher: z.boolean(),
  microwave: z.enum(["none", "column", "upper"]),
  sink: z.enum(["single", "double"]),
});
export type Appliances = z.infer<typeof AppliancesSchema>;

export const BriefSchema = z.object({
  layout: LayoutTypeSchema,
  appliances: AppliancesSchema,
  budget: z.enum(BUDGET_IDS),
  comments: z.string().max(400),
});
export type Brief = z.infer<typeof BriefSchema>;

export const MaterialsSchema = z.object({
  front: z.enum(FRONT_IDS),
  doorStyle: z.enum(DOOR_STYLE_IDS),
  handle: z.enum(HANDLE_IDS),
  countertop: z.enum(COUNTERTOP_IDS),
  floor: z.enum(FLOOR_IDS),
  tile: z.enum(TILE_IDS),
});
export type Materials = z.infer<typeof MaterialsSchema>;

export const BASE_MODULE_TYPES = [
  "base-doors",
  "base-drawers",
  "sink",
  "dishwasher",
  "oven",
  "hob",
  "hob-oven",
  "corner",
  "filler",
  "tall-fridge",
  "tall-oven",
  "tall-pantry",
] as const;
export const BaseModuleTypeSchema = z.enum(BASE_MODULE_TYPES);
export type BaseModuleType = z.infer<typeof BaseModuleTypeSchema>;

export const TALL_TYPES: readonly BaseModuleType[] = ["tall-fridge", "tall-oven", "tall-pantry"];
export const isTall = (t: BaseModuleType) => TALL_TYPES.includes(t);

export const BaseModuleSchema = z.object({
  id: z.string().min(1).max(40),
  type: BaseModuleTypeSchema,
  width: cm(1, 150),
  height: cm(1, 300),
  doors: z.number().int().min(0).max(2),
  drawers: z.number().int().min(0).max(5),
  /** Electrodoméstico concreto (p. ej. "fregadero-2-senos", "placa-induccion"). */
  appliance: z.string().max(40).nullable(),
});
export type BaseModule = z.infer<typeof BaseModuleSchema>;

export const RunSchema = z.object({
  id: z.string().min(1).max(40),
  wall: WallIdSchema,
  start: cm(0, 1500),
  end: cm(0, 1500),
  modules: z.array(BaseModuleSchema).max(30),
});
export type Run = z.infer<typeof RunSchema>;

export const UPPER_TYPES = ["wall-doors", "wall-open", "hood", "wall-microwave"] as const;
export const UpperTypeSchema = z.enum(UPPER_TYPES);
export type UpperType = z.infer<typeof UpperTypeSchema>;

export const UpperSchema = z.object({
  id: z.string().min(1).max(40),
  wall: WallIdSchema,
  offset: cm(0, 1500),
  width: cm(20, 150),
  type: UpperTypeSchema,
  doors: z.number().int().min(0).max(2),
});
export type Upper = z.infer<typeof UpperSchema>;

export const IslandSchema = z.object({
  kind: z.enum(["island", "peninsula"]),
  /** Centro de la huella total (incluido el vuelo). */
  x: cm(0, 1500),
  z: cm(0, 1500),
  /** Largo total de la encimera. */
  length: cm(60, 600),
  /** Fondo total de la encimera (muebles + vuelo). */
  depth: cm(40, 160),
  /** Pared hacia la que miran los frentes de los muebles. El vuelo queda en el lado contrario. */
  facing: WallIdSchema,
  overhang: cm(0, 60),
  stools: z.number().int().min(0).max(8),
  hood: z.boolean(),
  modules: z.array(BaseModuleSchema).max(12),
});
export type Island = z.infer<typeof IslandSchema>;

export const LightingSchema = z.object({
  pendants: z.number().int().min(0).max(6),
  underCabinetLed: z.boolean(),
  spots: z.number().int().min(0).max(24),
});
export type Lighting = z.infer<typeof LightingSchema>;

export const NotesSchema = z.object({
  summary: z.string().max(1200),
  warnings: z.array(z.string().max(300)).max(12),
});

export const DesignIssueSchema = z.object({
  code: z.string(),
  severity: z.enum(["error", "warning"]),
  message: z.string(),
  /** Id del módulo o mueble alto afectado (solo para seleccionarlo en el editor; no se muestra). */
  target: z.string().max(64).optional(),
});
export type DesignIssue = z.infer<typeof DesignIssueSchema>;

export const KitchenDesignSchema = z.object({
  version: z.literal(1),
  id: z.string().min(1).max(64),
  createdAt: z.string().max(40),
  room: RoomSchema,
  standards: StandardsSchema,
  brief: BriefSchema,
  runs: z.array(RunSchema).max(8),
  uppers: z.array(UpperSchema).max(40),
  island: IslandSchema.nullable(),
  materials: MaterialsSchema,
  lighting: LightingSchema,
  notes: NotesSchema,
  issues: z.array(DesignIssueSchema).max(60),
});
export type KitchenDesign = z.infer<typeof KitchenDesignSchema>;
export type StandardsValues = z.infer<typeof StandardsSchema>;

export const DEFAULT_STANDARD_VALUES: StandardsValues = { ...DEFAULT_STANDARDS, moduleWidths: [...DEFAULT_STANDARDS.moduleWidths] };
