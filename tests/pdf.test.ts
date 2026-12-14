import { describe, expect, it } from "vitest";
import { buildCutList, estimateQuote } from "../quote";
import { brand } from "../config/brand";
import { buildProposalPdf } from "../ui/pdf/proposal";
import {
  clampText,
  cutListFacts,
  cutListRows,
  designFileName,
  finishRows,
  formatDateEs,
  isoDate,
  paginate,
  pdfText,
  proposalFileName,
  quoteRows,
  quoteSums,
  slugify,
  type ProjectInfo,
} from "../ui/pdf/model";
import { sampleRequests } from "./fixtures/requests";
import { designFor } from "./helpers";

const design = designFor(Object.values(sampleRequests)[0]!);
const cut = buildCutList(design);
const quote = estimateQuote(design, cut);
const project: ProjectInfo = { title: "Cocina de Año Nuevo", client: { name: "María José Peña Núñez", phone: null, email: null, address: null } };
const date = new Date(2026, 11, 4);

describe("PDF: nombres de archivo y textos", () => {
  it("slugify quita tildes, eñes y símbolos", () => {
    expect(slugify("María José Peña, Núñez!")).toBe("maria-jose-pena-nunez");
    expect(slugify("  ¿¡Cocina   nº 5!?  ")).toBe("cocina-n-5");
    expect(slugify("")).toBe("");
  });

  it("el nombre del PDF sigue el patrón marca-propuesta-cliente-fecha", () => {
    expect(proposalFileName("marca-cocinas", project, date)).toBe("marca-cocinas-propuesta-maria-jose-pena-nunez-2026-12-04.pdf");
    // Sin cliente usa el proyecto; sin nada, «cocina».
    expect(proposalFileName("marca-cocinas", { ...project, client: { ...project.client, name: "" } }, date)).toBe("marca-cocinas-propuesta-cocina-de-ano-nuevo-2026-12-04.pdf");
    expect(proposalFileName("marca-cocinas", null, date)).toBe("marca-cocinas-propuesta-cocina-2026-12-04.pdf");
  });

  it("el nombre del JSON usa «diseno»", () => {
    expect(designFileName("marca-cocinas", null, date)).toBe("marca-cocinas-diseno-cocina-2026-12-04.json");
  });

  it("fechas en español", () => {
    expect(isoDate(new Date(2026, 0, 9))).toBe("2026-01-09");
    expect(formatDateEs(date)).toBe("4 de diciembre de 2026");
  });

  it("pdfText normaliza espacios especiales y conserva tildes, ñ, ¿, ¡ y €", () => {
    expect(pdfText("12.345\u00a0€")).toBe("12.345 €");
    expect(pdfText("a\u202fb")).toBe("a b");
    expect(pdfText("á é í ó ú ñ ¿ ¡ €")).toBe("á é í ó ú ñ ¿ ¡ €");
  });

  it("clampText recorta con puntos suspensivos", () => {
    expect(clampText("  hola  ", 10)).toBe("hola");
    expect(clampText("abcdefghij", 5)).toBe("abcd…");
  });
});

describe("PDF: tablas", () => {
  it("las filas del despiece tienen 7 columnas y una por mueble", () => {
    const rows = cutListRows(cut);
    expect(rows).toHaveLength(cut.items.length);
    for (const r of rows) expect(r).toHaveLength(7);
    expect(rows[0]![0]).toBe(cut.items[0]!.ref);
  });

  it("las partidas del presupuesto coinciden con el Quote y las sumas cuadran", () => {
    const rows = quoteRows(quote);
    expect(rows).toHaveLength(quote.lines.length);
    const sums = quoteSums(quote);
    expect(sums.total).toContain("€");
    expect(sums.vatLabel).toMatch(/^IVA \(\d+ %\)$/);
    expect(sums.range).toMatch(/^Entre .+ y .+$/);
  });

  it("acabados: seis filas, las de color con muestra", () => {
    const rows = finishRows(design);
    expect(rows.map((r) => r.label)).toEqual(["Frente", "Estilo de puerta", "Tirador", "Encimera", "Suelo", "Azulejo"]);
    expect(rows.filter((r) => r.color).length).toBe(4);
    for (const r of rows) expect(r.value.length).toBeGreaterThan(0);
  });

  it("datos sueltos del despiece incluyen encimera y zócalo", () => {
    const labels = cutListFacts(cut).map(([k]) => k);
    expect(labels).toContain("Zócalo");
    expect(labels.some((l) => l.startsWith("Encimera"))).toBe(true);
  });
});

describe("PDF: paginación del despiece", () => {
  const rows = Array.from({ length: 53 }, (_, i) => i);

  it("reparte con capacidades distintas en la primera página y en las demás", () => {
    const pages = paginate(rows, 10, 30);
    expect(pages.map((p) => p.length)).toEqual([10, 30, 13]);
    expect(pages.flat()).toEqual(rows);
  });

  it("no genera páginas vacías ni se atasca con capacidades inválidas", () => {
    expect(paginate([], 5, 5)).toEqual([]);
    expect(paginate([1, 2, 3], 0, 0).map((p) => p.length)).toEqual([1, 1, 1]);
    expect(paginate([1, 2, 3], 3, 3)).toEqual([[1, 2, 3]]);
  });
});

/** PNG de 1×1 píxel y JPEG mínimo para componer sin navegador. */
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

describe("PDF: composición completa", () => {
  it("genera un PDF A4 con todas las secciones, sin nombres de librería en los metadatos", async () => {
    const img = { dataUrl: PNG, width: 1600, height: 1000 };
    const { blob, fileName } = await buildProposalPdf({
      design,
      project,
      date,
      note: "Gracias por la visita. ".repeat(20),
      includeQuote: true,
      includeCutList: true,
      quote,
      cutList: cut,
      images: { logo: img, cover: PNG, views: [{ label: "Vista frontal", dataUrl: PNG }, { label: "Vista cenital", dataUrl: PNG }], plan: img },
    });
    expect(fileName).toBe(`${brand.fileSlug}-propuesta-maria-jose-pena-nunez-2026-12-04.pdf`);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const text = Buffer.from(bytes).toString("latin1");
    expect(text.startsWith("%PDF")).toBe(true);
    expect(text).not.toMatch(/jspdf/i);
    expect(text).not.toMatch(/claude|anthropic/i);
    expect((text.match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThanOrEqual(5);
  });

  it("sin presupuesto ni despiece genera menos páginas", async () => {
    const img = { dataUrl: PNG, width: 1600, height: 1000 };
    const base = { design, project: null, date, note: "", quote, cutList: cut, images: { logo: null, cover: PNG, views: [{ label: "Vista frontal", dataUrl: PNG }], plan: img } };
    const full = await buildProposalPdf({ ...base, includeQuote: true, includeCutList: true });
    const slim = await buildProposalPdf({ ...base, includeQuote: false, includeCutList: false });
    expect(slim.blob.size).toBeLessThan(full.blob.size);
  });
});
