/**
 * Composición de la propuesta en PDF para el cliente (A4 vertical, fondo blanco).
 * Recibe las imágenes ya capturadas: aquí solo se maqueta. jsPDF se carga con `import()`
 * dinámico, así que no forma parte del paquete inicial.
 */
import { brand } from "../../config/brand";
import { getPricing } from "../pricingContext";
import type { KitchenDesign } from "../../schema/design";
import type { CutList, Quote } from "../../quote";
import { layoutPhrase } from "../components/labels";
import type { RasterImage } from "./capture";
import {
  CUT_HEADERS,
  clampText,
  cutListFacts,
  cutListRows,
  finishRows,
  formatDateEs,
  hexToRgb,
  paginate,
  pdfText,
  proposalFileName,
  quoteRows,
  quoteSums,
  type ProjectInfo,
} from "./model";

export interface ProposalImages {
  logo: RasterImage | null;
  /** Vista 3D grande de la portada (JPEG, data URL). */
  cover: string;
  /** Vistas 3D de la segunda página. */
  views: { label: string; dataUrl: string }[];
  plan: RasterImage | null;
}

export interface ProposalInput {
  design: KitchenDesign;
  project: ProjectInfo | null;
  date: Date;
  note: string;
  includeQuote: boolean;
  includeCutList: boolean;
  quote: Quote | null;
  cutList: CutList | null;
  images: ProposalImages;
  onProgress?: (text: string) => void;
}

/* Medidas de página (mm). */
const PW = 210;
const PH = 297;
const M = 20;
const CW = PW - 2 * M;
const TOP = 26;
const BOTTOM = 266;

type RGB = [number, number, number];
const INK: RGB = [29, 33, 31];
const MUTED: RGB = [102, 107, 112];
const RULE: RGB = [222, 216, 205];
const ACCENT: RGB = hexToRgb(brand.colors.accent);
/** Acento oscurecido para texto sobre blanco (el ámbar claro no tiene contraste suficiente). */
const ACCENT_TEXT: RGB = [Math.round(ACCENT[0] * 0.5), Math.round(ACCENT[1] * 0.5), Math.round(ACCENT[2] * 0.5)];

const PRODUCER_PLACEHOLDER = "X".repeat(20);

/** Nombre de la marca en ASCII, para el campo interno «Producer» del PDF. */
function asciiBrand(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7e]/g, "")
    .replace(/[()\\]/g, "");
}

/**
 * jsPDF escribe su nombre en el campo «Producer». Se sustituye por el de la marca con la misma
 * longitud (así no se rompen los desplazamientos internos del archivo).
 */
function brandProducer(buffer: ArrayBuffer): Uint8Array {
  const bytes = new Uint8Array(buffer);
  const needle = `jsPDF ${PRODUCER_PLACEHOLDER}`;
  const replacement = asciiBrand(brand.productName).slice(0, needle.length).padEnd(needle.length, " ");
  const find = [...needle].map((c) => c.charCodeAt(0));
  const repl = [...replacement].map((c) => c.charCodeAt(0));
  outer: for (let i = 0; i <= bytes.length - find.length; i++) {
    for (let j = 0; j < find.length; j++) if (bytes[i + j] !== find[j]) continue outer;
    for (let j = 0; j < repl.length; j++) bytes[i + j] = repl[j]!;
    break;
  }
  return bytes;
}

export async function buildProposalPdf(input: ProposalInput): Promise<{ blob: Blob; fileName: string }> {
  const { design, project, date, images } = input;
  input.onProgress?.("Preparando el documento…");
  const { jsPDF } = await import("jspdf");
  (jsPDF as unknown as { version: string }).version = PRODUCER_PLACEHOLDER;

  const title = project?.title?.trim() || "Tu cocina";
  const clientName = project?.client.name?.trim() || "";
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  doc.setProperties({
    // Metadatos en ASCII: así se leen igual en cualquier visor.
    title: asciiBrand(`${brand.productName} - Propuesta de cocina - ${title}`),
    subject: "Propuesta de cocina",
    author: asciiBrand(brand.name),
    creator: asciiBrand(brand.productName),
  });

  let y = TOP;

  /* ---------- Utilidades de dibujo ---------- */
  const font = (style: "normal" | "bold", size: number, color: RGB = INK) => {
    doc.setFont("helvetica", style);
    doc.setFontSize(size);
    doc.setTextColor(color[0], color[1], color[2]);
  };
  const text = (s: string, x: number, yy: number, opts?: { align?: "left" | "right" | "center"; maxWidth?: number }) => {
    doc.text(pdfText(s), x, yy, opts);
  };
  const wrap = (s: string, width: number): string[] => doc.splitTextToSize(pdfText(s), width) as string[];
  const rule = (yy: number, color: RGB = RULE, x1 = M, x2 = M + CW, w = 0.25) => {
    doc.setDrawColor(color[0], color[1], color[2]);
    doc.setLineWidth(w);
    doc.line(x1, yy, x2, yy);
  };
  /** Recorta con «…» para que el texto quepa en `width` mm en una sola línea. */
  const fit = (s: string, width: number): string => {
    let t = pdfText(s);
    if (doc.getTextWidth(t) <= width) return t;
    while (t.length > 1 && doc.getTextWidth(`${t}…`) > width) t = t.slice(0, -1);
    return `${t.trimEnd()}…`;
  };
  const pageHeader = () => {
    font("normal", 8, MUTED);
    text(brand.productName, M, 14);
    text(title, M + CW, 14, { align: "right" });
    rule(17);
  };
  const newPage = () => {
    doc.addPage();
    pageHeader();
    y = TOP;
  };
  const ensure = (h: number) => {
    if (y + h > BOTTOM) newPage();
  };
  const heading = (s: string, sub?: string) => {
    font("bold", 16, INK);
    text(s, M, y + 5);
    doc.setDrawColor(ACCENT[0], ACCENT[1], ACCENT[2]);
    doc.setLineWidth(0.7);
    doc.line(M, y + 8.5, M + 16, y + 8.5);
    y += 15;
    if (sub) {
      font("normal", 9.5, MUTED);
      for (const l of wrap(sub, CW)) {
        text(l, M, y);
        y += 4.6;
      }
      y += 2;
    }
  };

  /* ---------- 1. Portada ---------- */
  input.onProgress?.("Componiendo la portada…");
  const logoSize = 13;
  let brandX = M;
  if (images.logo) {
    doc.addImage(images.logo.dataUrl, "PNG", M, 20, logoSize, logoSize);
    brandX = M + logoSize + 4;
  }
  font("bold", 14, INK);
  text(brand.productName, brandX, 27.5);
  font("normal", 8.5, MUTED);
  text(brand.tagline, brandX, 32.2);
  rule(40);

  font("bold", 8.5, ACCENT_TEXT);
  doc.setCharSpace(1.2);
  text("PROPUESTA DE COCINA", M, 55);
  doc.setCharSpace(0);

  font("bold", 27, INK);
  let ty = 66;
  for (const l of wrap(title, CW).slice(0, 2)) {
    text(l, M, ty);
    ty += 11;
  }
  y = ty - 3;
  if (clientName) {
    font("normal", 13, INK);
    text(clientName, M, y + 3);
    y += 8;
    const contact = [project?.client.phone, project?.client.email].filter(Boolean).join("  ·  ");
    font("normal", 9.5, MUTED);
    if (contact) {
      text(contact, M, y + 1);
      y += 5;
    }
    if (project?.client.address) {
      text(fit(project.client.address, CW), M, y + 1);
      y += 5;
    }
  }
  font("normal", 10, MUTED);
  text(formatDateEs(date), M, y + 3);
  y += 9;

  const coverY = Math.max(y + 4, 98);
  const coverH = (CW * 1000) / 1600;
  doc.addImage(images.cover, "JPEG", M, coverY, CW, coverH, undefined, "FAST");
  doc.setDrawColor(RULE[0], RULE[1], RULE[2]);
  doc.setLineWidth(0.25);
  doc.rect(M, coverY, CW, coverH);
  font("normal", 8.5, MUTED);
  text(`Cocina ${layoutPhrase(design.brief.layout)} · ${design.room.length} × ${design.room.width} cm`, M, coverY + coverH + 5);
  y = coverY + coverH + 14;

  const note = clampText(input.note, 700);
  if (note) {
    font("bold", 8.5, ACCENT_TEXT);
    doc.setCharSpace(0.8);
    text("NOTA", M, y);
    doc.setCharSpace(0);
    y += 5.5;
    font("normal", 10.5, INK);
    const maxLines = Math.max(1, Math.floor((BOTTOM - y) / 5.2));
    for (const l of wrap(note, CW).slice(0, maxLines)) {
      text(l, M, y);
      y += 5.2;
    }
  }

  /* ---------- 2. Vistas 3D ---------- */
  if (images.views.length) {
    input.onProgress?.("Añadiendo las vistas 3D…");
    newPage();
    heading("Vistas 3D", "Imágenes de la propuesta desde distintos puntos de vista.");
    const vw = 150;
    const vh = (vw * 1000) / 1600;
    const vx = M + (CW - vw) / 2;
    for (const v of images.views) {
      ensure(vh + 12);
      doc.addImage(v.dataUrl, "JPEG", vx, y, vw, vh, undefined, "FAST");
      doc.setDrawColor(RULE[0], RULE[1], RULE[2]);
      doc.setLineWidth(0.25);
      doc.rect(vx, y, vw, vh);
      font("normal", 8.5, MUTED);
      text(v.label, vx, y + vh + 5);
      y += vh + 13;
    }
  }

  /* ---------- 3. Planta acotada ---------- */
  if (images.plan) {
    input.onProgress?.("Añadiendo la planta…");
    newPage();
    heading("Planta acotada", `Estancia de ${design.room.length} × ${design.room.width} cm, altura ${design.room.height} cm. Medidas en centímetros.`);
    // Si así caben también los acabados en la misma hoja, se reduce un poco la planta.
    const withFinishes = BOTTOM - y - 8 - (16 + finishRows(design).length * 12.5) - 6;
    const maxH = withFinishes >= 95 ? withFinishes : BOTTOM - y - 8;
    let pw = CW;
    let ph = (pw * images.plan.height) / images.plan.width;
    if (ph > maxH) {
      ph = maxH;
      pw = (ph * images.plan.width) / images.plan.height;
    }
    doc.addImage(images.plan.dataUrl, "PNG", M + (CW - pw) / 2, y, pw, ph, undefined, "FAST");
    y += ph + 8;
  } else {
    y = Math.max(y, TOP);
  }

  /* ---------- 4. Acabados ---------- */
  input.onProgress?.("Añadiendo los acabados…");
  const finishes = finishRows(design);
  const finishesH = 16 + finishes.length * 12.5;
  if (!images.plan && !images.views.length) newPage();
  else if (y + finishesH > BOTTOM) newPage();
  else y += 6;
  heading("Acabados elegidos");
  for (const f of finishes) {
    if (f.color) {
      const [r, g, b] = hexToRgb(f.color);
      doc.setFillColor(r, g, b);
      doc.setDrawColor(190, 184, 172);
      doc.setLineWidth(0.3);
      doc.circle(M + 4.2, y + 4, 3.8, "FD");
    } else {
      doc.setDrawColor(190, 184, 172);
      doc.setLineWidth(0.3);
      doc.circle(M + 4.2, y + 4, 3.8, "S");
    }
    font("normal", 8, MUTED);
    doc.setCharSpace(0.5);
    text(f.label.toUpperCase(), M + 14, y + 2.6);
    doc.setCharSpace(0);
    font("bold", 11, INK);
    text(fit(f.value, CW - 14), M + 14, y + 8);
    y += 12.5;
  }

  /* ---------- 5. Presupuesto ---------- */
  if (input.includeQuote && input.quote) {
    input.onProgress?.("Añadiendo el presupuesto…");
    const q = input.quote;
    const sums = quoteSums(q);
    newPage();
    heading("Presupuesto orientativo");
    font("normal", 9.5, MUTED);
    text("Total con IVA incluido", M, y + 1);
    font("bold", 30, INK);
    text(sums.total, M, y + 12);
    font("normal", 9.5, MUTED);
    text(`${sums.vatLabel} incluido`, M, y + 18.5);
    font("normal", 11, INK);
    text(sums.range, M, y + 25);
    y += 33;
    rule(y);
    y += 3;

    font("bold", 8, MUTED);
    doc.setCharSpace(0.6);
    text("QUÉ INCLUYE", M, y + 4);
    doc.setCharSpace(0);
    y += 8;
    const rows = quoteRows(q);
    if (!rows.length) {
      font("normal", 10, MUTED);
      text("Todavía no hay muebles que valorar.", M, y + 4);
      y += 9;
    }
    for (const r of rows) {
      font("normal", 8.5, MUTED);
      const detail = r.detail ? wrap(r.detail, CW - 42) : [];
      const h = 6.5 + detail.length * 4.1 + 2.5;
      ensure(h);
      font("bold", 10.5, INK);
      text(fit(r.label, CW - 42), M, y + 4.5);
      text(r.amount, M + CW, y + 4.5, { align: "right" });
      font("normal", 8.5, MUTED);
      detail.forEach((l, i) => text(l, M, y + 9 + i * 4.1));
      y += h;
      rule(y - 1.2);
    }

    ensure(34);
    y += 3;
    const sumRow = (label: string, value: string, strong = false) => {
      font(strong ? "bold" : "normal", strong ? 13 : 10, strong ? INK : MUTED);
      text(label, M + CW - 70, y + 4.5);
      text(value, M + CW, y + 4.5, { align: "right" });
      y += strong ? 9 : 6.5;
    };
    sumRow("Subtotal sin IVA", sums.subtotal);
    sumRow(sums.vatLabel, sums.vat);
    rule(y - 1, INK, M + CW - 70, M + CW, 0.4);
    y += 2;
    sumRow("Total con IVA", sums.total, true);
    y += 6;
    ensure(22);
    font("normal", 8.5, MUTED);
    for (const l of wrap(`Presupuesto orientativo, sin valor contractual. Precios con IVA (${Math.round(getPricing().vatRate * 100)} %), sujetos a medición y revisión en tienda.`, CW)) {
      text(l, M, y);
      y += 4.2;
    }
  }

  /* ---------- 6. Despiece ---------- */
  if (input.includeCutList && input.cutList) {
    input.onProgress?.("Añadiendo el despiece…");
    const cut = input.cutList;
    newPage();
    heading("Despiece técnico", "Módulos de la cocina con sus medidas en centímetros.");
    const widths = [12, 24, 40, 34, 12, 12, 36];
    const align: ("left" | "right")[] = ["left", "left", "left", "right", "right", "right", "left"];
    const headH = 10;
    const rowH = 6.6;
    const drawHead = () => {
      font("bold", 7.2, MUTED);
      let x = M;
      CUT_HEADERS.forEach((hd, i) => {
        const w = widths[i]!;
        const lines = wrap(hd, w - 2).slice(0, 2);
        lines.forEach((l, k) => text(l, align[i] === "right" ? x + w - 1 : x + 1, y + 3.6 + k * 3.2, { align: align[i] }));
        x += w;
      });
      rule(y + headH - 1, INK, M, M + CW, 0.4);
      y += headH;
    };
    const rows = cutListRows(cut);
    const firstCap = (BOTTOM - y - headH) / rowH;
    const nextCap = (BOTTOM - TOP - headH) / rowH;
    const pages = paginate(rows, firstCap, nextCap);
    pages.forEach((pageRows, pi) => {
      if (pi > 0) newPage();
      drawHead();
      font("normal", 8, INK);
      for (const r of pageRows) {
        let x = M;
        r.forEach((cell, i) => {
          const w = widths[i]!;
          if (i === 0) font("bold", 8, INK);
          else font("normal", 8, INK);
          text(fit(cell, w - 2), align[i] === "right" ? x + w - 1 : x + 1, y + 4.4, { align: align[i] });
          x += w;
        });
        y += rowH;
        rule(y, RULE, M, M + CW, 0.15);
      }
    });
    y += 6;
    for (const [label, value] of cutListFacts(cut)) {
      const lines = wrap(value, CW - 56);
      ensure(lines.length * 4.4 + 2);
      font("normal", 8.5, MUTED);
      text(label, M, y);
      font("normal", 8.5, INK);
      lines.forEach((l, i) => text(l, M + 56, y + i * 4.4));
      y += lines.length * 4.4 + 1.6;
    }
  }

  /* ---------- Pie de todas las páginas ---------- */
  input.onProgress?.("Terminando el documento…");
  const total = doc.getNumberOfPages();
  const b = brand.business;
  const bizLine = [b.legalName, b.phone, b.email, `${b.address.street}, ${b.address.postalCode} ${b.address.city}`].filter(Boolean).join("  ·  ");
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    rule(PH - 24, RULE);
    font("normal", 7.2, MUTED);
    wrap(brand.legal.aiNotice, CW - 34).slice(0, 2).forEach((l, i) => text(l, M, PH - 20 + i * 3.4));
    text(`Página ${p} de ${total}`, M + CW, PH - 20, { align: "right" });
    font("normal", 7.2, MUTED);
    text(fit(bizLine, CW), M, PH - 12.5);
  }

  const fileName = proposalFileName(brand.fileSlug, project, date);
  const bytes = brandProducer(doc.output("arraybuffer"));
  return { blob: new Blob([bytes as BlobPart], { type: "application/pdf" }), fileName };
}
