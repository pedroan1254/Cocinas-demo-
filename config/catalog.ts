/**
 * Catálogo de acabados. Los identificadores se guardan en el JSON del diseño;
 * los nombres y colores se pueden cambiar libremente.
 */

export type TextureKind = "none" | "wood" | "marble" | "stone" | "concrete" | "tile-subway" | "tile-zellige" | "tile-square" | "planks" | "terrazzo";

export interface FinishOption {
  id: string;
  label: string;
  /** Color base en hex (también se usa en las muestras del formulario). */
  color: string;
  /** Color secundario (veta, junta, fibra…). */
  color2?: string;
  texture: TextureKind;
  roughness: number;
  metalness?: number;
  clearcoat?: number;
}

export const FRONT_FINISHES: FinishOption[] = [
  { id: "blanco-roto", label: "Blanco roto mate", color: "#EEEAE2", texture: "none", roughness: 0.55 },
  { id: "arena", label: "Arena", color: "#D8CBB6", texture: "none", roughness: 0.6 },
  { id: "verde-salvia", label: "Verde salvia", color: "#8E9E86", texture: "none", roughness: 0.58 },
  { id: "azul-noche", label: "Azul noche", color: "#2E3A4E", texture: "none", roughness: 0.5 },
  { id: "gris-grafito", label: "Grafito", color: "#45474A", texture: "none", roughness: 0.55 },
  { id: "terracota", label: "Terracota", color: "#B0644A", texture: "none", roughness: 0.6 },
  { id: "roble-natural", label: "Roble natural", color: "#C49A6C", color2: "#9C7248", texture: "wood", roughness: 0.62 },
  { id: "nogal", label: "Nogal", color: "#6E4B33", color2: "#4E3322", texture: "wood", roughness: 0.6 },
];

export const COUNTERTOPS: FinishOption[] = [
  { id: "cuarzo-blanco", label: "Cuarzo blanco", color: "#F2F0EC", color2: "#D9D6D0", texture: "stone", roughness: 0.25, clearcoat: 0.4 },
  { id: "marmol-calacatta", label: "Mármol Calacatta", color: "#F3F1EC", color2: "#A8A39A", texture: "marble", roughness: 0.18, clearcoat: 0.6 },
  { id: "granito-negro", label: "Granito negro", color: "#222325", color2: "#4A4B4E", texture: "stone", roughness: 0.22, clearcoat: 0.5 },
  { id: "madera-roble", label: "Madera de roble", color: "#C29568", color2: "#9A6E45", texture: "wood", roughness: 0.55 },
  { id: "microcemento", label: "Microcemento", color: "#B9B4AC", color2: "#A29C93", texture: "concrete", roughness: 0.7 },
  { id: "terrazo", label: "Terrazo", color: "#E9E3DA", color2: "#8E8578", texture: "terrazzo", roughness: 0.35, clearcoat: 0.3 },
];

export const FLOORS: FinishOption[] = [
  { id: "roble-claro", label: "Tarima roble claro", color: "#CFAE85", color2: "#A9845B", texture: "planks", roughness: 0.6 },
  { id: "roble-oscuro", label: "Tarima roble tostado", color: "#8F6A4A", color2: "#6C4C33", texture: "planks", roughness: 0.6 },
  { id: "porcelanico-gris", label: "Porcelánico gris", color: "#B7B3AD", color2: "#9E9A94", texture: "tile-square", roughness: 0.45 },
  { id: "microcemento", label: "Microcemento", color: "#C2BCB2", color2: "#ABA59B", texture: "concrete", roughness: 0.7 },
  { id: "terrazo", label: "Terrazo", color: "#E4DDD2", color2: "#8E8578", texture: "terrazzo", roughness: 0.4 },
];

export const TILES: FinishOption[] = [
  { id: "metro-blanco", label: "Metro blanco", color: "#F4F2EE", color2: "#CFCBC4", texture: "tile-subway", roughness: 0.2, clearcoat: 0.5 },
  { id: "zellige-verde", label: "Zellige verde", color: "#5F7F6E", color2: "#C9C5BB", texture: "tile-zellige", roughness: 0.15, clearcoat: 0.7 },
  { id: "zellige-arena", label: "Zellige arena", color: "#D9C8AE", color2: "#C7BFB2", texture: "tile-zellige", roughness: 0.15, clearcoat: 0.7 },
  { id: "porcelanico-liso", label: "Porcelánico liso", color: "#E6E2DB", color2: "#D3CEC6", texture: "tile-square", roughness: 0.3 },
  { id: "mismo-encimera", label: "Mismo material que la encimera", color: "#F2F0EC", texture: "none", roughness: 0.3 },
  { id: "pintura", label: "Sin azulejo (pintura lavable)", color: "#F1EEE8", texture: "none", roughness: 0.85 },
];

export const DOOR_STYLES = [
  { id: "lisa", label: "Lisa", description: "Frente liso, líneas limpias." },
  { id: "shaker", label: "Shaker", description: "Marco perimetral y panel rehundido." },
  { id: "gola", label: "Perfil gola", description: "Sin tirador, con perfil de aluminio para abrir." },
] as const;

export const HANDLES = [
  { id: "barra-negra", label: "Barra negra mate" },
  { id: "barra-laton", label: "Barra latón cepillado" },
  { id: "pomo-laton", label: "Pomo latón" },
  { id: "unero", label: "Uñero integrado" },
  { id: "sin-tirador", label: "Sin tirador (apertura por presión)" },
] as const;

export const BUDGETS = [
  { id: "hasta-6000", label: "Hasta 6.000 €" },
  { id: "6000-10000", label: "6.000 – 10.000 €" },
  { id: "10000-15000", label: "10.000 – 15.000 €" },
  { id: "15000-25000", label: "15.000 – 25.000 €" },
  { id: "mas-25000", label: "Más de 25.000 €" },
] as const;

export const FRONT_IDS = FRONT_FINISHES.map((f) => f.id) as [string, ...string[]];
export const COUNTERTOP_IDS = COUNTERTOPS.map((f) => f.id) as [string, ...string[]];
export const FLOOR_IDS = FLOORS.map((f) => f.id) as [string, ...string[]];
export const TILE_IDS = TILES.map((f) => f.id) as [string, ...string[]];
export const DOOR_STYLE_IDS = DOOR_STYLES.map((d) => d.id) as unknown as ["lisa", "shaker", "gola"];
export const HANDLE_IDS = HANDLES.map((h) => h.id) as unknown as ["barra-negra", "barra-laton", "pomo-laton", "unero", "sin-tirador"];
export const BUDGET_IDS = BUDGETS.map((b) => b.id) as unknown as ["hasta-6000", "6000-10000", "10000-15000", "15000-25000", "mas-25000"];

export function findFinish(list: FinishOption[], id: string): FinishOption {
  return list.find((f) => f.id === id) ?? list[0]!;
}
