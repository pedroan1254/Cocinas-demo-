/** «hace 3 h», «ayer»… para «Modificado hace…». `now` se inyecta para poder probarlo. */
export function timeAgo(iso: string, now: number = Date.now()): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return "hace un momento";
  const min = Math.round(s / 60);
  if (min < 60) return min === 1 ? "hace 1 min" : `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return h === 1 ? "hace 1 h" : `hace ${h} h`;
  const d = Math.round(h / 24);
  if (d === 1) return "ayer";
  if (d < 7) return `hace ${d} días`;
  const w = Math.round(d / 7);
  if (d < 30) return w === 1 ? "hace 1 semana" : `hace ${w} semanas`;
  return `el ${new Date(t).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: new Date(t).getFullYear() === new Date(now).getFullYear() ? undefined : "numeric" })}`;
}
