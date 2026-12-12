import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { brand } from "./config/brand";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Inyecta en index.html todo lo que depende de /config/brand.ts (título, SEO, colores, datos del negocio). */
function brandHtml(): Plugin {
  const c = brand.colors;
  const cssVars = `:root{--c-bg:${c.background};--c-surface:${c.surface};--c-surface-alt:${c.surfaceAlt};--c-ink:${c.ink};--c-ink-muted:${c.inkMuted};--c-line:${c.line};--c-accent:${c.accent};--c-accent-ink:${c.accentInk};--c-accent-soft:${c.accentSoft};--c-highlight:${c.highlight};--c-danger:${c.danger};--c-warning:${c.warning};--c-success:${c.success}}`;
  const b = brand.business;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "HomeAndConstructionBusiness",
    name: brand.productName,
    legalName: b.legalName,
    url: brand.seo.siteUrl,
    logo: `${brand.seo.siteUrl}/favicon.svg`,
    image: `${brand.seo.siteUrl}${brand.seo.ogImage}`,
    description: brand.seo.description,
    email: b.email,
    telephone: b.phone,
    priceRange: b.priceRange,
    address: {
      "@type": "PostalAddress",
      streetAddress: b.address.street,
      addressLocality: b.address.city,
      postalCode: b.address.postalCode,
      addressRegion: b.address.region,
      addressCountry: b.address.country,
    },
    openingHours: b.openingHours,
    makesOffer: { "@type": "Offer", itemOffered: { "@type": "Service", name: "Diseño de cocinas a medida en 3D" } },
  };
  const favicon = brand.logoSvg.replace('fill="currentColor"', `fill="${c.accent}"`).replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ');
  const vars: Record<string, string> = {
    "%BRAND_TITLE%": esc(brand.seo.title),
    "%BRAND_DESCRIPTION%": esc(brand.seo.description),
    "%BRAND_URL%": esc(brand.seo.siteUrl),
    "%BRAND_OG_IMAGE%": esc(brand.seo.siteUrl + brand.seo.ogImage),
    "%BRAND_LOCALE%": esc(brand.seo.locale),
    "%BRAND_THEME%": esc(brand.seo.themeColor),
    "%BRAND_PRODUCT%": esc(brand.productName),
    "%BRAND_NAME%": esc(brand.name),
    "%BRAND_TAGLINE%": esc(brand.tagline),
    "%BRAND_ASSISTANT%": esc(brand.assistant.name),
    "%BRAND_ASSISTANT_TITLE%": esc(brand.assistant.title),
    "%BRAND_AI_NOTICE%": esc(brand.legal.aiNotice),
    "%BRAND_FOOTER%": esc(brand.legal.footerText),
    "%BRAND_LEGAL_NAME%": esc(b.legalName),
    "%BRAND_TAX_ID%": esc(b.taxId),
    "%BRAND_EMAIL%": esc(b.email),
    "%BRAND_PHONE%": esc(b.phone),
    "%BRAND_PHONE_LINK%": esc(b.phone.replace(/\s+/g, "")),
    "%BRAND_ADDRESS%": esc(`${b.address.street}, ${b.address.postalCode} ${b.address.city}`),
    "%BRAND_PRIVACY%": esc(brand.legal.privacyUrl),
    "%BRAND_TERMS%": esc(brand.legal.termsUrl),
    "%BRAND_COOKIES%": esc(brand.legal.cookiesUrl),
    "%BRAND_LOGO%": brand.logoSvg,
    "%BRAND_CSS_VARS%": cssVars,
    "%BRAND_JSONLD%": JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
    "%BRAND_YEAR%": String(new Date().getFullYear()),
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
      // Dos páginas: la web pública y el panel de administración.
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
