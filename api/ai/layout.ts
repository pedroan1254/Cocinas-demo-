import { z } from "zod";
import {
  AppliancesSchema,
  BaseModuleTypeSchema,
  LayoutTypeSchema,
  LightingSchema,
  MaterialsSchema,
  UpperTypeSchema,
  WallIdSchema,
  type KitchenDesign,
} from "../../schema/design";
import type { DesignRequest } from "../../schema/request";
import { ANSWER_TOPICS } from "./toolSchema";

/**
 * Lo que devuelve la IA (o el planificador de demostración): solo la
 * distribución. La estancia, las medidas estándar y los materiales vienen del
 * formulario y no se pueden alterar.
 */
const num = z.number().finite();

export const AiModuleSchema = z.object({
  id: z.string().max(40),
  type: BaseModuleTypeSchema,
  width: num.min(1).max(150),
  doors: z.number().int().min(0).max(2),
  drawers: z.number().int().min(0).max(5),
});
export type AiModule = z.infer<typeof AiModuleSchema>;

export const AiLayoutSchema = z.object({
  runs: z
    .array(
      z.object({
        id: z.string().max(40),
        wall: WallIdSchema,
        start: num.min(0).max(1500),
        end: num.min(0).max(1500),
        modules: z.array(AiModuleSchema).min(1).max(30),
      }),
    )
    .max(8),
  uppers: z
    .array(
      z.object({
        id: z.string().max(40),
        wall: WallIdSchema,
        offset: num.min(0).max(1500),
        width: num.min(20).max(150),
        type: UpperTypeSchema,
        doors: z.number().int().min(0).max(2),
      }),
    )
    .max(40),
  island: z
    .object({
      kind: z.enum(["island", "peninsula"]),
      x: num.min(0).max(1500),
      z: num.min(0).max(1500),
      length: num.min(60).max(600),
      depth: num.min(40).max(160),
      facing: WallIdSchema,
      overhang: num.min(0).max(60),
      stools: z.number().int().min(0).max(8),
      hood: z.boolean(),
      modules: z.array(AiModuleSchema).max(12),
    })
    .nullable(),
  lighting: LightingSchema,
  notes: z.object({
    // Margen amplio: el servidor recorta (sanitizeNotes) en vez de rechazar el diseño entero.
    summary: z.string().max(5000),
    warnings: z.array(z.string().max(1000)).max(12),
  }),
});
export type AiLayout = z.infer<typeof AiLayoutSchema>;

/** Salida de update_kitchen_layout: distribución nueva, respuesta y preferencias/acabados resultantes. */
export const AiRefineSchema = AiLayoutSchema.extend({
  // El texto se recorta después en el servidor; aquí solo se acota para no arrastrar basura enorme.
  reply: z.string().transform((s) => s.slice(0, 4000)),
  brief: z.object({ layout: LayoutTypeSchema, appliances: AppliancesSchema }),
  materials: MaterialsSchema,
});
export type AiRefine = z.infer<typeof AiRefineSchema>;

/** Salida de answer_client. */
export const AiAnswerSchema = z.object({
  topic: z.enum(ANSWER_TOPICS),
  reply: z.string().transform((s) => s.slice(0, 4000)),
});
export type AiAnswer = z.infer<typeof AiAnswerSchema>;

const withDefaults = (m: AiModule) => ({ ...m, height: 0, appliance: null });

/** Combina la petición del cliente con la distribución propuesta. */
export function assembleDesign(req: DesignRequest, layout: AiLayout, id: string, createdAt = new Date().toISOString()): KitchenDesign {
  return {
    version: 1,
    id,
    createdAt,
    room: req.room,
    standards: req.standards,
    brief: req.brief,
    runs: layout.runs.map((r) => ({ ...r, modules: r.modules.map(withDefaults) })),
    uppers: layout.uppers,
    island: layout.island ? { ...layout.island, modules: layout.island.modules.map(withDefaults) } : null,
    materials: req.materials,
    lighting: layout.lighting,
    notes: { summary: layout.notes.summary, warnings: layout.notes.warnings },
    issues: [],
  };
}
