/** Formato de importes y medidas en español. Reutilizable por la interfaz y por el PDF. */

const eurosFormat = new Intl.NumberFormat("es-ES", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
  // El español no agrupa los miles de 4 cifras por defecto («1234 €»); aquí siempre «1.234 €».
  useGrouping: "always" as unknown as boolean,
});

/** «12.345 €» (importes enteros). */
export function formatEuros(n: number): string {
  return eurosFormat.format(n);
}

/** «62,5 cm» con espacio sin salto entre el número y la unidad. */
export function formatCm(n: number): string {
  return `${String(Math.round(n * 10) / 10).replace(".", ",")} cm`;
}

/** Número con coma decimal («2,35»). */
export function formatDecimal(n: number, digits = 2): string {
  return n.toLocaleString("es-ES", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
