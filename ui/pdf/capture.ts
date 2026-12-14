/**
 * Captura de imágenes para el PDF (necesita DOM y canvas): logo y planta rasterizados.
 * Las vistas 3D las genera el visor (`KitchenViewer.captureViews`).
 */
import { brand } from "../../config/brand";
import type { KitchenDesign } from "../../schema/design";
import floorplanCss from "../styles/floorplan.css?inline";
import { floorPlanSvg } from "../components/floorPlan";

export interface RasterImage {
  dataUrl: string;
  width: number;
  height: number;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("No se pudo preparar la imagen."));
    img.src = url;
  });
}

/** Rasteriza un SVG autónomo a PNG con fondo opcional. */
async function svgToPng(svg: string, width: number, height: number, background: string | null): Promise<RasterImage> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const img = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No se pudo preparar la imagen.");
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(img, 0, 0, width, height);
    return { dataUrl: canvas.toDataURL("image/png"), width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Logo de la marca en PNG (grafito, fondo transparente). */
export async function rasterizeLogo(size = 256): Promise<RasterImage | null> {
  try {
    let svg = brand.logoSvg.replace(/currentColor/g, brand.colors.primary);
    if (!/xmlns=/.test(svg)) svg = svg.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ');
    svg = svg.replace("<svg ", `<svg width="${size}" height="${size}" `);
    return await svgToPng(svg, size, size, null);
  } catch {
    return null;
  }
}

/** Colores de la planta para papel blanco: grafito, gris y azul tinta (los de la lámina en pantalla). */
const PAPER_VARS = `.fp{--fp-ink:#1c1d1f;--fp-muted:#5e615f;--fp-line:#e3e1dc;--fp-surface:#ffffff;--fp-stone:#f0efeb;--fp-accent:#2f5d8a;--fp-accent-soft:#e8eef5;--fp-dim:#2f5d8a;--fp-water:#2f74b5;--fp-drain:#7a7f86;--fp-extract:#a8711a;font-family:Helvetica,Arial,sans-serif}`;

/** Planta acotada rasterizada, nítida (≥ 2x respecto a su tamaño en el papel) y con colores de papel. */
export async function rasterizePlan(design: KitchenDesign, title: string, width = 2200): Promise<RasterImage | null> {
  try {
    const raw = floorPlanSvg(design, { title });
    const vb = /viewBox="([\d.\-]+) ([\d.\-]+) ([\d.\-]+) ([\d.\-]+)"/.exec(raw);
    const ratio = vb ? Number(vb[4]) / Number(vb[3]) : 0.65;
    const height = Math.round(width * ratio);
    const open = raw.indexOf(">") + 1;
    const head = raw.slice(0, open).replace("<svg ", `<svg width="${width}" height="${height}" `);
    const svg = `<?xml version="1.0" encoding="UTF-8"?>\n${head}<style><![CDATA[${floorplanCss}\n${PAPER_VARS}]]></style>${raw.slice(open)}`;
    return await svgToPng(svg, width, height, "#ffffff");
  } catch {
    return null;
  }
}
