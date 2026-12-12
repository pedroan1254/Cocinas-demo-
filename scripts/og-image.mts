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
const kitchen = readFileSync(resolve(import.meta.dirname, "assets/og-kitchen.jpg")).toString("base64");
const c = brand.colors;

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;background:${c.background};font-family:Georgia,serif;color:${c.ink};display:grid;grid-template-columns:520px 1fr;overflow:hidden}
.copy{padding:64px 0 56px 64px;display:flex;flex-direction:column;justify-content:space-between}
.brand{display:flex;align-items:center;gap:14px;font-size:30px;font-weight:600}
.brand span.logo{width:44px;height:44px;color:${c.accent}}
.brand svg{width:100%;height:100%}
h1{font-size:60px;line-height:1.04;font-weight:500;letter-spacing:-1px;margin-bottom:18px}
h1 em{color:${c.accent}}
p{font-family:Helvetica,Arial,sans-serif;font-size:22px;color:${c.inkMuted};line-height:1.4}
.pill{display:inline-block;margin-top:18px;font-family:Helvetica,Arial,sans-serif;font-size:18px;font-weight:700;color:${c.accentInk};background:${c.accent};padding:10px 18px;border-radius:999px}
.img{margin:36px 36px 36px 0;border-radius:28px;background:url(data:image/jpeg;base64,${kitchen}) center/cover;box-shadow:0 30px 60px -30px rgba(0,0,0,.4)}
</style></head><body>
<div class="copy">
  <div class="brand"><span class="logo">${brand.logoSvg}</span>${esc(brand.productName)}</div>
  <div><h1>Tu cocina a medida, <em>en 3D</em></h1><p>Medidas reales, distribución con IA y acabados al momento.</p><span class="pill">Diseña con ${esc(brand.assistant.name)}</span></div>
</div>
<div class="img"></div>
</body></html>`;

// require() respeta NODE_PATH, útil si Playwright está instalado globalmente.
const { chromium } = createRequire(import.meta.url)("playwright") as typeof import("playwright");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.setContent(html);
await page.screenshot({ path: resolve(import.meta.dirname, "../ui/public/og-image.png") });
await browser.close();
console.log("ui/public/og-image.png generada.");
