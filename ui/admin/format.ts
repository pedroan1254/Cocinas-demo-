const usd = new Intl.NumberFormat("es-ES", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usdFine = new Intl.NumberFormat("es-ES", { style: "currency", currency: "USD", minimumFractionDigits: 3, maximumFractionDigits: 3 });
const int = new Intl.NumberFormat("es-ES");
const dateTime = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const timeOnly = new Intl.DateTimeFormat("es-ES", { hour: "2-digit", minute: "2-digit" });
const dayLong = new Intl.DateTimeFormat("es-ES", { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" });
const dayShort = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", timeZone: "UTC" });

export const fmtUsd = (n: number) => (n > 0 && n < 1 ? usdFine.format(n) : usd.format(n));
const usdBudget = new Intl.NumberFormat("es-ES", { style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const fmtBudget = (n: number) => (n < 1 ? usdFine.format(n).replace(/(\d)0+(?=\s)/, "$1") : usdBudget.format(n));
export const fmtInt = (n: number) => int.format(n);

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** Fecha legible: «Hoy, 10:32», «Ayer, 18:05» o «3 dic 2026, 09:10». */
export function fmtWhen(iso: string | null, never = "Nunca"): string {
  if (!iso) return never;
  const d = new Date(iso);
  const now = new Date();
  if (sameDay(d, now)) return `Hoy, ${timeOnly.format(d)}`;
  const y = new Date(now.getTime() - 86_400_000);
  if (sameDay(d, y)) return `Ayer, ${timeOnly.format(d)}`;
  return dateTime.format(d).replace(",", "");
}

/** `YYYY-MM-DD` (UTC) → «mié, 3 de diciembre». */
export const fmtDayLong = (day: string) => dayLong.format(new Date(`${day}T00:00:00Z`));
export const fmtDayShort = (day: string) => dayShort.format(new Date(`${day}T00:00:00Z`));
