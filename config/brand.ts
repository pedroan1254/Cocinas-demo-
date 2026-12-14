/**
 * Configuración de marca. ÚNICO archivo que hay que tocar para personalizar
 * nombre, logotipo, colores, textos legales y datos del negocio.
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
    /** Fondo general (papel blanco roto, liso). */
    background: string;
    surface: string;
    surfaceAlt: string;
    ink: string;
    inkMuted: string;
    line: string;
    /** Acción principal (botón primario, grafito). Debe tener contraste AA con `primaryInk`. */
    primary: string;
    primaryInk: string;
    /** Azul tinta: selección, foco, enlaces y cotas. Debe tener contraste AA con `accentInk`. */
    accent: string;
    accentInk: string;
    accentSoft: string;
    /** Color secundario para detalles (medidas atenuadas en el asistente). */
    highlight: string;
    danger: string;
    warning: string;
    success: string;
  };
  /** Solo el color de la barra del navegador: la app es privada y no se indexa. */
  seo: {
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
  };
  legal: {
    aiNotice: string;
    privacyUrl: string;
    termsUrl: string;
    cookiesUrl: string;
  };
}

const NAME = "[MARCA]";

export const brand: BrandConfig = {
  name: NAME,
  productName: `${NAME} Cocinas`,
  fileSlug: "marca-cocinas",
  tagline: "Tu cocina a medida, diseñada en minutos",
  // Placa de color de marca (currentColor) con el trazo de una cocina en blanco: funciona en grafito sobre papel.
  logoSvg:
    '<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><rect x="3" y="3" width="26" height="26" rx="6" fill="currentColor"/><path d="M9 21.5V11h14v10.5M9 15.5h14M16 15.5v6" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  assistant: {
    name: "Nova",
    title: "Nova, tu diseñadora de cocinas con IA",
    greeting:
      "Hola, soy Nova. Dime cómo es tu cocina y te propongo una distribución a medida que podrás ver en 3D.",
  },
  colors: {
    background: "#F4F3F0",
    surface: "#FFFFFF",
    surfaceAlt: "#F0EFEB",
    ink: "#1C1D1F",
    inkMuted: "#5E615F",
    line: "#E3E1DC",
    primary: "#1C1D1F",
    primaryInk: "#FFFFFF",
    accent: "#2F5D8A",
    accentInk: "#FFFFFF",
    accentSoft: "#E8EEF5",
    highlight: "#2F5D8A",
    danger: "#B3261E",
    warning: "#8A5A00",
    success: "#1E6B45",
  },
  seo: {
    themeColor: "#F4F3F0",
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
  },
  legal: {
    aiNotice:
      "Diseños generados con inteligencia artificial. Revisa las medidas con un profesional antes de fabricar.",
    privacyUrl: "/privacidad",
    termsUrl: "/aviso-legal",
    cookiesUrl: "/cookies",
  },
};
