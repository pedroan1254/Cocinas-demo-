/**
 * Override de precios de una empresa. Solo se guardan los valores que cambia;
 * todo lo demás sale de `PRICING` (ver `resolvePricing` en `config/pricing.ts`).
 * Se valida en el servidor (admin) y se puede usar en el navegador.
 */
import { z } from "zod";
import { APPLIANCE_KEYS } from "../config/pricing";
import { COUNTERTOPS, DOOR_STYLES, FRONT_FINISHES, HANDLES } from "../config/catalog";

const euros = (max: number) =>
  z.number("Debe ser un número.").finite("Debe ser un número.").min(0, "No puede ser negativo.").max(max, `No puede superar ${max.toLocaleString("es-ES")}.`);

/** Porcentaje guardado como fracción (0,21 = 21 %); el mensaje habla en porcentaje. */
const fraction = (max = 1) =>
  z
    .number("Debe ser un número.")
    .finite("Debe ser un número.")
    .min(0, "No puede ser negativo.")
    .max(max, `No puede superar el ${Math.round(max * 100)} %.`);

/** Objeto estricto con mensaje propio para las claves desconocidas. */
const strictObject = <T extends z.ZodRawShape>(shape: T) =>
  z.strictObject(shape, {
    error: (iss) => (iss.code === "unrecognized_keys" ? `Campo no reconocido: ${iss.keys.join(", ")}` : undefined),
  });

/** Objeto estricto con una clave opcional por id conocido: rechaza ids desconocidos. */
const byIds = (ids: readonly string[], value: z.ZodType<number>) =>
  strictObject(Object.fromEntries(ids.map((id) => [id, value.optional()])));

export const PricingOverrideSchema = strictObject({
    vatRate: fraction(1).optional(),
    installRate: fraction(1).optional(),
    transport: euros(100_000).optional(),
    rangeMargin: fraction(0.5).optional(),
    drawerExtra: euros(10_000).optional(),
    golaPerMl: euros(10_000).optional(),
    plinthPerMl: euros(10_000).optional(),
    fillerPerCm: euros(1_000).optional(),
    fronts: strictObject({
        perM2: euros(10_000).optional(),
        finish: byIds(
          FRONT_FINISHES.map((f) => f.id),
          euros(10),
        ).optional(),
        doorStyle: byIds(
          DOOR_STYLES.map((d) => d.id),
          euros(10),
        ).optional(),
      }).optional(),
    handlePerFront: byIds(
      HANDLES.map((x) => x.id),
      euros(1_000),
    ).optional(),
    countertop: strictObject({
        perMl: byIds(
          COUNTERTOPS.map((c) => c.id),
          euros(20_000),
        ).optional(),
        defaultPerMl: euros(20_000).optional(),
        extraDepthPerMlPerCm: euros(1_000).optional(),
      }).optional(),
    appliances: byIds(APPLIANCE_KEYS, euros(100_000)).optional(),
    lighting: strictObject({
        ledPerMl: euros(10_000).optional(),
        spotEach: euros(10_000).optional(),
        pendantEach: euros(10_000).optional(),
      }).optional(),
});

export type PricingOverrideInput = z.infer<typeof PricingOverrideSchema>;

/** Quita valores `undefined` y objetos vacíos. Devuelve `null` si no queda nada (= valores por defecto). */
export function compactOverride(o: unknown): Record<string, unknown> | null {
  const clean = (v: unknown): unknown => {
    if (typeof v !== "object" || v === null) return v;
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      const c = clean(x);
      if (c === undefined) continue;
      if (typeof c === "object" && c !== null && Object.keys(c).length === 0) continue;
      out[k] = c;
    }
    return out;
  };
  const r = clean(o) as Record<string, unknown>;
  return Object.keys(r).length ? r : null;
}
