/**
 * Precios del presupuesto de la empresa con sesión.
 * Se rellena con `/api/auth/me` al iniciar sesión; sin datos vuelve a los valores por defecto.
 */
import { PRICING, resolvePricing, type Pricing } from "../config/pricing";

let current: Pricing = PRICING;

/** Fija los precios de la empresa (JSON del servidor). Sin datos o con datos no válidos, usa `PRICING`. */
export function setPricing(raw?: unknown): void {
  current = raw ? resolvePricing(raw) : PRICING;
}

export function getPricing(): Pricing {
  return current;
}
