/** Formato de medidas en español. Reutilizable por la interfaz y por el PDF. */

/** «62,5 cm» con espacio sin salto entre el número y la unidad. */
export function formatCm(n: number): string {
  return `${String(Math.round(n * 10) / 10).replace(".", ",")} cm`;
}

/** Número con coma decimal («2,35»). */
export function formatDecimal(n: number, digits = 2): string {
  return n.toLocaleString("es-ES", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
