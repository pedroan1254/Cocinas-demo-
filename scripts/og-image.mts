/**
 * Genera ui/public/og-image.png (1200×630) con el nombre y los colores de
 * /config/brand.ts. Ejecútalo tras cambiar la marca: `npm run og-image`.
 * Usa el Chromium de Playwright si está instalado (npx playwright install chromium).
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { brand } from "../config/brand";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const root = resolve(import.meta.dirname, "..");
// Misma cocina 3D del visor que el héroe de la web (ui/public/kitchen-3d.webp).
const kitchen = readFileSync(resolve(root, "ui/public/kitchen-3d.webp")).toString("base64");
const font = readFileSync(resolve(root, "node_modules/@fontsource-variable/geologica/files/geologica-latin-wght-normal.woff2")).toString("base64");
const c = brand.colors;

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:G;font-weight:100 900;src:url(data:font/woff2;base64,${font}) format("woff2")}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;background:${c.background};font-family:G,system-ui,sans-serif;color:${c.ink};position:relative;overflow:hidden}
.img{position:absolute;right:0;top:0;width:800px;height:630px;background:url(data:image/webp;base64,${kitchen}) 0 50%/cover;-webkit-mask-image:linear-gradient(to right,transparent,#000 38%)}
.copy{position:absolute;left:64px;top:56px;bottom:56px;width:560px;display:flex;flex-direction:column;justify-content:space-between}
.brand{display:flex;align-items:center;gap:14px;font-size:28px;font-weight:500;letter-spacing:-.5px}
.brand span.logo{width:44px;height:44px;color:${c.accent}}
.brand svg{width:100%;height:100%}
h1{font-size:68px;line-height:1.02;font-weight:420;letter-spacing:-2.6px;margin-bottom:20px}
h1 em{font-style:normal;color:${c.accent}}
p{font-size:23px;color:${c.inkMuted};line-height:1.4}
.pill{display:inline-block;margin-top:22px;font-size:20px;font-weight:600;color:${c.accentInk};background:${c.accent};padding:12px 22px;border-radius:10px;box-shadow:0 10px 30px -10px ${c.accent}}
.rule{position:absolute;left:0;right:0;bottom:0;height:2px;background:linear-gradient(to right,transparent,${c.accent} 25%,transparent 90%)}
</style></head><body>
<div class="img"></div>
<div class="copy">
  <div class="brand"><span class="logo">${brand.logoSvg}</span>${esc(brand.productName)}</div>
  <div><h1>Tu cocina a medida, <em>en 3D</em></h1><p>Medidas reales, distribución con IA y acabados al momento.</p><span class="pill">Diseña tu cocina</span></div>
</div>
<div class="rule"></div>
</body></html>`;

// require() respeta NODE_PATH, útil si Playwright está instalado globalmente.
const { chromium } = createRequire(import.meta.url)("playwright") as typeof import("playwright");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.setContent(html);
await page.screenshot({ path: resolve(import.meta.dirname, "../ui/public/og-image.png") });
await browser.close();
console.log("ui/public/og-image.png generada.");
