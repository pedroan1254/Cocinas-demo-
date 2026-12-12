import { z } from "zod";
import { KitchenDesignSchema, type KitchenDesign } from "./design";
import type { DesignRequest } from "./request";

export const REFINE_HISTORY_MAX = 10;
export const REFINE_HISTORY_TEXT_MAX = 600;

export const ChatTurnSchema = z.object({
  role: z.enum(["user", "assistant"]),
  text: z.string().max(REFINE_HISTORY_TEXT_MAX),
});
export type ChatTurn = z.infer<typeof ChatTurnSchema>;

/** Petición de /api/refine. El largo del mensaje lo fija el servidor (LIMIT_CHAT_MAX_CHARS). */
export const refineRequestSchema = (maxChars: number) =>
  z.object({
    design: KitchenDesignSchema,
    message: z.string().trim().min(1).max(maxChars),
    history: z.array(ChatTurnSchema).max(REFINE_HISTORY_MAX).optional(),
  });
export type RefineRequest = z.infer<ReturnType<typeof refineRequestSchema>>;

/** Petición de /api/variants. */
export const VariantsRequestSchema = z.object({ design: KitchenDesignSchema });

/** Datos de entrada del diseño original (sala, medidas, preferencias y acabados). */
export function requestFromDesign(d: KitchenDesign): DesignRequest {
  return { room: d.room, standards: d.standards, brief: d.brief, materials: d.materials };
}
