import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { brand } from "./config/brand";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Inyecta en index.html y admin.html lo que depende de /config/brand.ts (título, color del tema, aviso de IA y colores). */
function brandHtml(): Plugin {
  const c = brand.colors;
  const cssVars = `:root{--c-bg:${c.background};--c-surface:${c.surface};--c-surface-alt:${c.surfaceAlt};--c-ink:${c.ink};--c-ink-muted:${c.inkMuted};--c-line:${c.line};--c-primary:${c.primary};--c-primary-ink:${c.primaryInk};--c-accent:${c.accent};--c-accent-ink:${c.accentInk};--c-accent-soft:${c.accentSoft};--c-highlight:${c.highlight};--c-danger:${c.danger};--c-warning:${c.warning};--c-success:${c.success}}`;
  const favicon = brand.logoSvg.replace('fill="currentColor"', `fill="${c.primary}"`).replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ');
  const vars: Record<string, string> = {
    "%BRAND_THEME%": esc(brand.seo.themeColor),
    "%BRAND_PRODUCT%": esc(brand.productName),
    "%BRAND_NAME%": esc(brand.name),
    "%BRAND_AI_NOTICE%": esc(brand.legal.aiNotice),
    "%BRAND_CSS_VARS%": cssVars,
  };
  return {
    name: "brand-html",
    transformIndexHtml: {
      // Antes que el resto de transformaciones de Vite (que procesan el <style> en línea).
      order: "pre",
      handler: (html) => html.replace(/%BRAND_[A-Z_]+%/g, (k) => vars[k] ?? k),
    },
    configureServer(server) {
      server.middlewares.use("/favicon.svg", (_req, res) => {
        res.setHeader("Content-Type", "image/svg+xml");
        res.end(favicon);
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "favicon.svg", source: favicon });
    },
  };
}

export default defineConfig({
  publicDir: "ui/public",
  plugins: [brandHtml()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    target: "es2020",
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      // Dos páginas: la aplicación de diseñadores y el panel de administración.
      input: { index: resolve(__dirname, "index.html"), admin: resolve(__dirname, "admin.html") },
      output: {
        // Nombres de archivo neutros (sin nombres de librerías ni proveedores).
        chunkFileNames: "assets/[hash].js",
        entryFileNames: "assets/[hash].js",
        assetFileNames: "assets/[hash][extname]",
        manualChunks: (id) => (id.includes("node_modules/three") ? "visor" : undefined),
      },
    },
  },
  server: {
    port: 5173,
    proxy: { "/api": { target: "http://localhost:8787", changeOrigin: false } },
  },
  preview: { port: 4173 },
});
