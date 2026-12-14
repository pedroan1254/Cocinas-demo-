/**
 * Parte pura de la propuesta en PDF: nombres de archivo, filas de las tablas, acabados y paginación.
 * No toca el DOM ni jsPDF, así que se puede probar con Vitest.
 */
import { COUNTERTOPS, DOOR_STYLES, FLOORS, FRONT_FINISHES, HANDLES, TILES, findFinish, type FinishOption } from "../../config/catalog";
import type { KitchenDesign } from "../../schema/design";
import { formatCm, formatDecimal, formatEuros, type CutList, type Quote } from "../../quote";

/** Datos del proyecto y del cliente que aporta quien monta el espacio de trabajo. */
export interface ProjectInfo {
  title: string;
  client: { name: string; phone: string | null; email: string | null; address: string | null };
}

/** Texto en minúsculas, sin tildes y con guiones: seguro para nombres de archivo. */
export function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/ñ/g, "n")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** AAAA-MM-DD con la fecha local. */
export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** «14 de diciembre de 2026», sin depender de la configuración regional del navegador. */
export function formatDateEs(d: Date): string {
  return `${d.getDate()} de ${MONTHS[d.getMonth()]} de ${d.getFullYear()}`;
}

/** Parte del nombre que identifica el trabajo: cliente, si no proyecto, si no «cocina». */
function subjectSlug(project: ProjectInfo | null, fallback: string): string {
  return slugify(project?.client.name || "") || slugify(project?.title || "") || fallback;
}

/** `<marca>-propuesta-<cliente-o-proyecto>-<AAAA-MM-DD>.pdf` */
export function proposalFileName(fileSlug: string, project: ProjectInfo | null, date: Date): string {
  return `${fileSlug}-propuesta-${subjectSlug(project, "cocina")}-${isoDate(date)}.pdf`;
}

/** `<marca>-diseno-<cliente-o-proyecto>-<AAAA-MM-DD>.json` */
export function designFileName(fileSlug: string, project: ProjectInfo | null, date: Date): string {
  return `${fileSlug}-diseno-${subjectSlug(project, "cocina")}-${isoDate(date)}.json`;
}

/**
 * Deja el texto apto para las fuentes estándar del PDF (codificación Windows-1252):
 * espacios especiales a espacio normal y se retiran los caracteres de control.
 */
export function pdfText(text: string): string {
  return text
    .replace(/[    ]/g, " ")
    .replace(/[‐‑‒]/g, "-")
    .replace(/[​-‍﻿]/g, "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
}

/* ---------- Presupuesto ---------- */

export interface QuoteRow {
  label: string;
  detail: string;
  amount: string;
}

export function quoteRows(quote: Quote): QuoteRow[] {
  return quote.lines.map((l) => ({ label: l.label, detail: l.detail, amount: formatEuros(l.amount) }));
}

export interface QuoteSums {
  subtotal: string;
  vatLabel: string;
  vat: string;
  total: string;
  range: string;
}

export function quoteSums(quote: Quote): QuoteSums {
  const rate = Math.round(quote.vatRate * 100);
  return {
    subtotal: formatEuros(quote.subtotal),
    vatLabel: `IVA (${rate} %)`,
    vat: formatEuros(quote.vat),
    total: formatEuros(quote.total),
    range: `Entre ${formatEuros(quote.rangeMin)} y ${formatEuros(quote.rangeMax)}`,
  };
}

/* ---------- Acabados ---------- */

export interface FinishRow {
  label: string;
  value: string;
  /** Color de la muestra; null si no tiene (estilo de puerta). */
  color: string | null;
}

export function finishRows(design: KitchenDesign): FinishRow[] {
  const m = design.materials;
  const pick = (list: FinishOption[], id: string) => {
    const f = findFinish(list, id);
    return { value: f.label, color: f.color };
  };
  const door = DOOR_STYLES.find((d) => d.id === m.doorStyle);
  const handle = HANDLES.find((x) => x.id === m.handle);
  return [
    { label: "Frente", ...pick(FRONT_FINISHES, m.front) },
    { label: "Estilo de puerta", value: door?.label ?? m.doorStyle, color: null },
    { label: "Tirador", value: handle?.label ?? m.handle, color: null },
    { label: "Encimera", ...pick(COUNTERTOPS, m.countertop) },
    { label: "Suelo", ...pick(FLOORS, m.floor) },
    { label: "Azulejo", ...pick(TILES, m.tile) },
  ];
}

/** «#RRGGBB» a [r, g, b]. Devuelve gris claro si el valor no es válido. */
export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [200, 200, 200];
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/* ---------- Despiece ---------- */

export const CUT_HEADERS = ["Ref.", "Zona", "Tipo", "Ancho × alto × fondo (cm)", "Puertas", "Cajones", "Electrodoméstico"] as const;

const fmtNum = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

export function cutListRows(cut: CutList): string[][] {
  return cut.items.map((i) => [i.ref, i.zone, i.typeLabel, `${fmtNum(i.width)} × ${fmtNum(i.height)} × ${fmtNum(i.depth)}`, String(i.doors), String(i.drawers), i.appliance ?? "—"]);
}

/** Datos sueltos del despiece (encimera, zócalo, tiradores…), igual que en la pestaña Presupuesto. */
export function cutListFacts(c: CutList): [string, string][] {
  const facts: [string, string][] = [];
  for (const p of c.countertops) {
    facts.push([`Encimera · ${p.zone}`, `${formatCm(p.length)} × ${formatCm(p.depth)}${p.cutouts.length ? ` · huecos: ${p.cutouts.join(", ").toLowerCase()}` : ""}`]);
  }
  facts.push(["Material de encimera", c.countertopMaterial]);
  facts.push(["Zócalo", formatCm(c.plinthLength)]);
  if (c.fillers && c.fillers.count > 0) facts.push(["Regletas y rellenos", `${c.fillers.count} · ${formatCm(c.fillers.width)}`]);
  facts.push(["Superficie de frentes", `${formatDecimal(c.frontsArea)} m² · ${c.frontFinish}, ${c.doorStyle.toLowerCase()}`]);
  facts.push(["Tiradores", c.handles > 0 ? `${c.handles} · ${c.handle}` : c.handle]);
  if (c.appliances.length) facts.push(["Electrodomésticos", c.appliances.map((a) => (a.count > 1 ? `${a.count} × ${a.label}` : a.label)).join(" · ")]);
  return facts;
}

/**
 * Reparte filas en páginas. `firstCapacity` es el número de filas que caben en la primera
 * página (puede ser menor porque comparte hoja con un título) y `nextCapacity` el de las demás.
 * Nunca devuelve páginas vacías, salvo cuando no hay filas (devuelve una lista vacía).
 */
export function paginate<T>(rows: readonly T[], firstCapacity: number, nextCapacity: number): T[][] {
  const first = Math.max(1, Math.floor(firstCapacity));
  const next = Math.max(1, Math.floor(nextCapacity));
  const pages: T[][] = [];
  let i = 0;
  while (i < rows.length) {
    const cap = pages.length === 0 ? first : next;
    pages.push(rows.slice(i, i + cap));
    i += cap;
  }
  return pages;
}

/** Recorta un texto largo añadiendo «…», para notas del cliente muy extensas. */
export function clampText(text: string, max: number): string {
  const t = text.trim();
  return t.length <= max ? t : `${t.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}
