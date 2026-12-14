/**
 * Presupuesto orientativo a partir del diseño y de las tarifas de `config/pricing.ts`.
 * Código puro: se usa en el navegador y en el servidor.
 *
 * Todos los importes de las partidas son euros enteros sin IVA; el IVA se redondea
 * a euros y el total es siempre subtotal + IVA (sin descuadres de céntimos).
 */
import type { ApplianceKey, CutoutKey } from "../config/pricing";
import { PRICING, type Pricing } from "../config/pricing";
import type { KitchenDesign } from "../schema/design";
import { buildCutList } from "./cutlist";
import { formatCm, formatDecimal } from "./format";
import type { CutList, CutListItem, Quote, QuoteLine } from "./types";

const ratio = (table: Record<string, number>, id: string) => table[id] ?? 1;

function modulePrice(item: CutListItem, pricing: Pricing): number {
  const type = item.type ?? "";
  const p = pricing.modules[type];
  if (!p) return 0;
  // El frigorífico libre no lleva cuerpo de mueble.
  if (item.applianceKeys?.includes("fridge-freestanding")) return 0;
  return p.fixed + p.perCm * item.width + item.drawers * pricing.drawerExtra;
}

function summary(items: CutListItem[]): string {
  const width = items.reduce((a, i) => a + i.width, 0);
  return `${items.length} ${items.length === 1 ? "módulo" : "módulos"} · ${formatCm(width)}`;
}

function roundDownTo10(n: number) {
  return Math.floor(n / 10) * 10;
}
function roundUpTo10(n: number) {
  return Math.ceil(n / 10) * 10;
}

export function estimateQuote(design: KitchenDesign, cutList: CutList = buildCutList(design), pricing: Pricing = PRICING): Quote {
  const lines: QuoteLine[] = [];
  const add = (id: string, label: string, detail: string, amount: number) => {
    const rounded = Math.max(0, Math.round(amount));
    if (rounded > 0) lines.push({ id, label, detail, amount: rounded });
  };

  const byCategory = (c: CutListItem["category"]) => cutList.items.filter((i) => i.category === c);
  const cabinets = (items: CutListItem[]) => items.reduce((a, i) => a + modulePrice(i, pricing), 0);

  const bajos = byCategory("bajo");
  const altos = byCategory("alto");
  const columnas = byCategory("columna");
  const isla = byCategory("isla");
  const bajosTotal = cabinets(bajos);
  const altosTotal = cabinets(altos);
  const columnasTotal = cabinets(columnas);
  const islaTotal = cabinets(isla);
  add("bajos", "Muebles bajos", summary(bajos), bajosTotal);
  add("altos", "Muebles altos", summary(altos), altosTotal);
  add("columnas", "Columnas", summary(columnas), columnasTotal);
  add("isla", "Isla/Península", summary(isla), islaTotal);

  /* Frentes y tiradores */
  const m = design.materials;
  const frontsArea = cutList.frontsArea * pricing.fronts.perM2 * ratio(pricing.fronts.finish, m.front) * ratio(pricing.fronts.doorStyle, m.doorStyle);
  const gola = m.doorStyle === "gola";
  const hardware = gola ? ((cutList.golaLength ?? 0) / 100) * pricing.golaPerMl : (cutList.frontPieces ?? 0) * (pricing.handlePerFront[m.handle] ?? 0);
  const fronts = frontsArea + hardware;
  const handleDetail = gola ? "perfil gola" : cutList.handles > 0 ? `${cutList.handles} tiradores` : cutList.handle.toLowerCase();
  add("frentes", "Frentes y tiradores", `${formatDecimal(cutList.frontsArea)} m² · ${cutList.frontFinish} · ${cutList.doorStyle} · ${handleDetail}`, fronts);

  /* Encimera */
  const ct = pricing.countertop;
  const perMl = ct.perMl[m.countertop] ?? ct.defaultPerMl;
  let counter = 0;
  let counterCm = 0;
  for (const piece of cutList.countertops) {
    const ml = piece.length / 100;
    counterCm += piece.length;
    counter += ml * perMl;
    counter += ml * Math.max(0, piece.depth - ct.standardDepth) * ct.extraDepthPerMlPerCm;
    for (const k of piece.cutoutKeys ?? []) counter += ct.cutouts[k as CutoutKey] ?? 0;
  }
  add("encimera", "Encimera", `${cutList.countertopMaterial} · ${formatDecimal(counterCm / 100)} ml`, counter);

  /* Electrodomésticos */
  let appliances = 0;
  let applianceUnits = 0;
  for (const a of cutList.appliances) {
    appliances += (a.key ? (pricing.appliances[a.key as ApplianceKey] ?? 0) : 0) * a.count;
    applianceUnits += a.count;
  }
  add("electrodomesticos", "Electrodomésticos", `${applianceUnits} ${applianceUnits === 1 ? "unidad" : "unidades"}`, appliances);

  /* Iluminación */
  const l = cutList.lighting;
  const lighting = (l.ledLength / 100) * pricing.lighting.ledPerMl + l.spots * pricing.lighting.spotEach + l.pendants * pricing.lighting.pendantEach;
  const lightParts: string[] = [];
  if (l.ledLength > 0) lightParts.push(`LED ${formatDecimal(l.ledLength / 100, 1)} ml`);
  if (l.spots > 0) lightParts.push(`${l.spots} ${l.spots === 1 ? "foco" : "focos"}`);
  if (l.pendants > 0) lightParts.push(`${l.pendants} ${l.pendants === 1 ? "colgante" : "colgantes"}`);
  add("iluminacion", "Iluminación", lightParts.join(" · "), lighting);

  /* Zócalo y remates */
  const fillers = cutList.fillers ?? { count: 0, width: 0 };
  const plinthAndTrim = (cutList.plinthLength / 100) * pricing.plinthPerMl + fillers.width * pricing.fillerPerCm;
  const trimParts = [`zócalo ${formatDecimal(cutList.plinthLength / 100, 1)} ml`];
  if (fillers.count > 0) trimParts.push(`${fillers.count} ${fillers.count === 1 ? "regleta" : "regletas"}`);
  add("zocalo", "Zócalo y remates", trimParts.join(" · "), plinthAndTrim);

  /* Montaje y transporte: el montaje se calcula sobre lo ya redondeado en las partidas. */
  const base = lines.filter((x) => ["bajos", "altos", "columnas", "isla", "frentes", "encimera"].includes(x.id)).reduce((a, x) => a + x.amount, 0);
  const install = base * pricing.installRate;
  if (lines.length > 0) {
    add("montaje", "Montaje y transporte", `Montaje ${Math.round(pricing.installRate * 100)} % · transporte`, install + pricing.transport);
  }

  const subtotal = lines.reduce((a, x) => a + x.amount, 0);
  const vat = Math.round(subtotal * pricing.vatRate);
  const total = subtotal + vat;
  const rangeMin = roundDownTo10(total * (1 - pricing.rangeMargin));
  const rangeMax = roundUpTo10(total * (1 + pricing.rangeMargin));

  const range = pricing.budgetRanges[design.brief.budget];
  const budgetFit: Quote["budgetFit"] = !range ? null : total < range.min ? "below" : total > range.max ? "above" : "within";

  return { lines, subtotal, vatRate: pricing.vatRate, vat, total, rangeMin, rangeMax, currency: "EUR", budgetFit };
}
