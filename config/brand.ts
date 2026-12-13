/**
 * Configuración de marca. ÚNICO archivo que hay que tocar para personalizar
 * nombre, logotipo, colores, textos legales, SEO y datos del negocio.
 *
 * Este archivo se incluye en el navegador: no pongas aquí claves ni secretos.
 */

export interface BrandConfig {
  /** Nombre comercial corto. Se usa en títulos, PDF y nombres de archivo. */
  name: string;
  /** Nombre del producto tal y como aparece en la cabecera. */
  productName: string;
  /** Slug para nombres de archivo exportados (sin espacios ni acentos). */
  fileSlug: string;
  tagline: string;
  /** Logotipo en SVG en línea (usa currentColor para que herede el color). */
  logoSvg: string;
  assistant: {
    name: string;
    title: string;
    greeting: string;
  };
  colors: {
    /** Fondo general (piedra sinterizada grafito). */
    background: string;
    surface: string;
    surfaceAlt: string;
    ink: string;
    inkMuted: string;
    line: string;
    /** Luz de marca (LED cálido): acción principal, foco y cotas. Debe tener contraste AA con `accentInk`. */
    accent: string;
    accentInk: string;
    accentSoft: string;
    /** Color secundario para detalles (cotas, insignias). */
    highlight: string;
    danger: string;
    warning: string;
    success: string;
  };
  seo: {
    siteUrl: string;
    title: string;
    description: string;
    ogImage: string;
    locale: string;
    themeColor: string;
  };
  business: {
    legalName: string;
    taxId: string;
    email: string;
    phone: string;
    address: {
      street: string;
      city: string;
      postalCode: string;
      region: string;
      country: string;
    };
    openingHours: string[];
    priceRange: string;
  };
  legal: {
    aiNotice: string;
    privacyUrl: string;
    termsUrl: string;
    cookiesUrl: string;
    footerText: string;
  };
}

const NAME = "[MARCA]";

export const brand: BrandConfig = {
  name: NAME,
  productName: `${NAME} Cocinas`,
  fileSlug: "marca-cocinas",
  tagline: "Tu cocina a medida, diseñada en minutos",
  logoSvg:
    '<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><rect x="3" y="3" width="26" height="26" rx="7" fill="currentColor"/><path d="M9 21.5V11h14v10.5M9 15.5h14M16 15.5v6" fill="none" stroke="#17130B" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  assistant: {
    name: "Nova",
    title: "Nova, tu diseñadora de cocinas con IA",
    greeting:
      "Hola, soy Nova. Dime cómo es tu cocina y te propongo una distribución a medida que podrás ver en 3D.",
  },
  colors: {
    background: "#131416",
    surface: "#1C1D20",
    surfaceAlt: "#25272B",
    ink: "#F4F1EA",
    inkMuted: "#A3A7AD",
    line: "#34363B",
    accent: "#EBBB74",
    accentInk: "#1B1409",
    accentSoft: "#2B2418",
    highlight: "#F2C887",
    danger: "#FF9C8D",
    warning: "#F0B24E",
    success: "#86D6A4",
  },
  seo: {
    siteUrl: "https://www.ejemplo-marca.es",
    title: `${NAME} Cocinas · Diseña tu cocina en 3D con IA a partir de tus medidas`,
    description:
      "Introduce las medidas de tu cocina y Nova, nuestra diseñadora con inteligencia artificial, te propone una distribución real en 3D: módulos, electrodomésticos y acabados. Gratis y sin compromiso.",
    ogImage: "/og-image.png",
    locale: "es_ES",
    themeColor: "#131416",
  },
  business: {
    legalName: `${NAME} Interiorismo S.L.`,
    taxId: "B00000000",
    email: "hola@ejemplo-marca.es",
    phone: "+34 900 000 000",
    address: {
      street: "Calle Mayor 1",
      city: "Madrid",
      postalCode: "28013",
      region: "Madrid",
      country: "ES",
    },
    openingHours: ["Mo-Fr 10:00-14:00", "Mo-Fr 16:30-20:00", "Sa 10:00-14:00"],
    priceRange: "€€",
  },
  legal: {
    aiNotice:
      "Diseños generados con inteligencia artificial. Revisa las medidas con un profesional antes de fabricar.",
    privacyUrl: "/privacidad",
    termsUrl: "/aviso-legal",
    cookiesUrl: "/cookies",
    footerText:
      "Los presupuestos son orientativos y no constituyen una oferta vinculante. Las medidas definitivas se toman en una visita técnica.",
  },
};
