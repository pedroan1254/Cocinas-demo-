import { z } from "zod";
import { BriefSchema, MaterialsSchema, RoomSchema, StandardsSchema, type WallId } from "./design";

/** Datos que el formulario envía a /api/design. */
export const DesignRequestSchema = z
  .object({
    room: RoomSchema,
    standards: StandardsSchema,
    brief: BriefSchema,
    materials: MaterialsSchema,
  })
  .superRefine((req, ctx) => {
    const { room } = req;
    const wallLen = (w: WallId) => (w === "A" || w === "C" ? room.length : room.width);

    room.openings.forEach((o, i) => {
      if (o.offset + o.width > wallLen(o.wall) + 0.5) {
        ctx.addIssue({
          code: "custom",
          path: ["room", "openings", i, "offset"],
          message: `El hueco se sale de la pared ${o.wall} (mide ${wallLen(o.wall)} cm).`,
        });
      }
      if (o.kind === "window" && o.sill + o.height > room.height) {
        ctx.addIssue({
          code: "custom",
          path: ["room", "openings", i, "height"],
          message: "La ventana supera la altura del techo.",
        });
      }
      if (o.kind === "door" && o.height > room.height) {
        ctx.addIssue({ code: "custom", path: ["room", "openings", i, "height"], message: "La puerta supera la altura del techo." });
      }
    });

    for (let i = 0; i < room.openings.length; i++) {
      for (let j = i + 1; j < room.openings.length; j++) {
        const a = room.openings[i]!;
        const b = room.openings[j]!;
        if (a.wall === b.wall && a.offset < b.offset + b.width && b.offset < a.offset + a.width) {
          ctx.addIssue({
            code: "custom",
            path: ["room", "openings", j, "offset"],
            message: `Este hueco se solapa con otro de la pared ${a.wall}.`,
          });
        }
      }
    }

    (["water", "drain", "extraction"] as const).forEach((key) => {
      const p = room.utilities[key];
      if (p.offset > wallLen(p.wall)) {
        ctx.addIssue({
          code: "custom",
          path: ["room", "utilities", key, "offset"],
          message: `La toma está fuera de la pared ${p.wall}.`,
        });
      }
    });

    if (req.standards.fillerMin > req.standards.fillerMax) {
      ctx.addIssue({ code: "custom", path: ["standards", "fillerMin"], message: "El relleno mínimo no puede superar al máximo." });
    }
  });

export type DesignRequest = z.infer<typeof DesignRequestSchema>;
