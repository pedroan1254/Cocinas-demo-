import { z } from "zod";
import { KitchenDesignSchema } from "./design";

// Mensajes de validación en español (cliente y servidor).
z.config(z.locales.es());

export const PROJECT_STATUS_IDS = ["borrador", "presentado", "aceptado", "descartado"] as const;
export const ProjectStatusSchema = z.enum(PROJECT_STATUS_IDS, "Estado no válido.");
export type ProjectStatusId = z.infer<typeof ProjectStatusSchema>;

const noControlChars = (v: string) => !/[\u0000-\u001f\u007f]/.test(v);

/** Los campos opcionales de texto aceptan "" (se tratan como ausentes). */
const optional = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), schema.optional());

/** Datos del cliente final, que introduce el diseñador de la empresa. */
export const ProjectClientSchema = z.object({
  name: z.string("Indica el nombre del cliente.").trim().min(2, "El nombre es demasiado corto.").max(80, "Máximo 80 caracteres.").refine(noControlChars, "El nombre contiene caracteres no válidos."),
  phone: optional(
    z
      .string()
      .trim()
      .min(6, "El teléfono es demasiado corto.")
      .max(20, "Máximo 20 caracteres.")
      .regex(/^[0-9+\-\s]+$/, "Usa solo dígitos, espacios, + y guiones.")
      .refine((v) => v.replace(/\D/g, "").length >= 6, "El teléfono debe tener al menos 6 dígitos."),
  ),
  email: optional(z.email("Correo no válido.").max(120, "Máximo 120 caracteres.")),
  address: optional(z.string().trim().max(200, "Máximo 200 caracteres.")),
  notes: optional(z.string().trim().max(2000, "Máximo 2000 caracteres.")),
  /** El diseñador confirma que ha informado al cliente del tratamiento de sus datos: obligatorio. */
  privacyInformed: z.literal(true, { error: "Confirma que has informado al cliente del tratamiento de sus datos." }),
});
export type ProjectClient = z.infer<typeof ProjectClientSchema>;

/** Cuerpo de `POST /api/projects` y `PUT /api/projects/:id` (el PUT reemplaza el proyecto entero). */
export const ProjectSaveSchema = z.object({
  /** Si falta, se usa «Cocina de <nombre>». */
  title: optional(z.string().trim().max(120, "Máximo 120 caracteres.")),
  client: ProjectClientSchema,
  /** Un proyecto puede existir sin diseño todavía (null). */
  design: KitchenDesignSchema.nullable(),
  quoteTotal: z.number("Importe no válido.").finite().min(0, "No puede ser negativo.").max(100_000_000, "Importe demasiado alto.").nullish(),
  status: ProjectStatusSchema.default("borrador"),
});
export type ProjectSave = z.infer<typeof ProjectSaveSchema>;
