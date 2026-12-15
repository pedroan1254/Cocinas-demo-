import {
  COUNTERTOPS,
  DOOR_STYLES,
  FLOORS,
  FRONT_FINISHES,
  HANDLES,
  TILES,
} from "../../config/catalog";
import type { Appliances, KitchenDesign, LayoutType, Materials } from "../../schema/design";
import type { DesignRequest } from "../../schema/request";
import { normalizeDesign, validateDesign } from "../../validation";
import { assembleDesign, type AiLayout, type AiRefine } from "./layout";
import { fewerUppers, moreDrawers, planKitchen } from "./demoPlanner";
import { NOVA_FALLBACK_REPLY } from "./prompt";
import { MESSAGES } from "../messages";
import type { AnswerTopic } from "./toolSchema";
import type { RefineContext, RefineProposal } from "./model";
import { emptyUsage } from "./model";

/**
 * Intérprete de ajustes por reglas para el modo demostración (sin IA ni coste).
 * Entiende español sin tildes y sin distinguir mayúsculas.
 */

const normalize = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9ñ ,.;]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/* ---------- Acabados ---------- */

interface MaterialRule<K extends keyof Materials> {
  key: K;
  /** Palabras que indican de qué parte se habla. */
  noun: RegExp;
  label: string;
  options: { id: Materials[K]; keys: string[]; alone?: string[] }[];
  catalog: readonly { id: string; label: string }[];
}

const RULES: MaterialRule<keyof Materials>[] = [
  {
    key: "front",
    noun: /\b(frente|frentes|puerta|puertas|mueble|muebles|armario|armarios|cocina)\b/,
    label: "los frentes",
    catalog: FRONT_FINISHES,
    options: [
      { id: "blanco-roto", keys: ["blanc", "marfil", "crema", "hueso", "nieve", "porcelana", "crudo"] },
      { id: "arena", keys: ["arena", "beige"] },
      { id: "verde-salvia", keys: ["verde", "salvia"], alone: ["salvia"] },
      { id: "azul-noche", keys: ["azul"], alone: ["azul noche"] },
      { id: "gris-grafito", keys: ["grafito", "gris", "antracita", "carbon", "negr"], alone: ["grafito", "antracita", "carbon"] },
      { id: "terracota", keys: ["terracota", "naranja", "rojiz"], alone: ["terracota"] },
      { id: "roble-natural", keys: ["roble", "madera", "madera natural"], alone: ["roble natural"] },
      { id: "nogal", keys: ["nogal", "madera oscura"], alone: ["nogal"] },
    ],
  },
  {
    key: "countertop",
    noun: /\b(encimera|encimeras|cubierta|cubiertas|sobre|worktop)\b/,
    label: "la encimera",
    catalog: COUNTERTOPS,
    options: [
      { id: "cuarzo-blanco", keys: ["cuarzo", "blanc", "hueso", "nieve", "porcelana", "crudo"] },
      { id: "marmol-calacatta", keys: ["marmol", "calacatta"], alone: ["calacatta", "marmol"] },
      { id: "granito-negro", keys: ["granito", "negr", "oscur", "antracita", "carbon"], alone: ["granito"] },
      { id: "madera-roble", keys: ["madera", "roble", "madera natural"] },
      { id: "microcemento", keys: ["microcemento", "cemento", "gris"] },
      { id: "terrazo", keys: ["terrazo"] },
    ],
  },
  {
    key: "floor",
    noun: /\b(suelo|suelos|piso|pisos|tarima|parquet|pavimento)\b/,
    label: "el suelo",
    catalog: FLOORS,
    options: [
      { id: "roble-claro", keys: ["claro", "roble", "madera", "madera natural", "tarima", "parquet"] },
      { id: "roble-oscuro", keys: ["oscur", "tostad", "nogal"] },
      { id: "porcelanico-gris", keys: ["gris", "porcelanico", "baldosa"] },
      { id: "microcemento", keys: ["microcemento", "cemento"] },
      { id: "terrazo", keys: ["terrazo"] },
    ],
  },
  {
    key: "tile",
    noun: /\b(azulejo|azulejos|salpicadero|frontal|revestimiento|pared|paredes)\b/,
    label: "el azulejo",
    catalog: TILES,
    options: [
      { id: "metro-blanco", keys: ["metro", "blanc", "hueso", "nieve", "porcelana", "crudo"] },
      { id: "zellige-verde", keys: ["zellige verde", "verde"], alone: ["zellige verde"] },
      { id: "zellige-arena", keys: ["zellige arena", "arena", "zellige"], alone: ["zellige arena", "zellige"] },
      { id: "porcelanico-liso", keys: ["porcelanico", "liso"] },
      { id: "mismo-encimera", keys: ["mismo material", "igual que la encimera", "misma encimera"] },
      { id: "pintura", keys: ["sin azulejo", "pintura", "pintad"] },
    ],
  },
  {
    key: "doorStyle",
    noun: /\b(estilo|diseno)\b/,
    label: "el estilo de puerta",
    catalog: DOOR_STYLES,
    options: [
      { id: "lisa", keys: ["lisa", "lisas", "liso", "lisos", "moderno"], alone: ["frentes lisos", "puertas lisas"] },
      { id: "shaker", keys: ["shaker", "marco"], alone: ["shaker"] },
      { id: "gola", keys: ["gola"], alone: ["gola"] },
    ],
  },
  {
    key: "handle",
    noun: /\b(tirador|tiradores|manilla|manillas|maneta|asa|asas|pomo|pomos|uñero|unero)\b/,
    label: "los tiradores",
    catalog: HANDLES,
    options: [
      { id: "sin-tirador", keys: ["sin tirador", "sin tiradores", "sin manilla", "sin asas", "sin asa", "sin maneta", "sin pomo"], alone: ["sin tirador", "sin tiradores", "sin manillas", "sin asas"] },
      { id: "barra-laton", keys: ["laton", "dorad", "oro"] },
      { id: "barra-negra", keys: ["negr", "barra"] },
      { id: "pomo-laton", keys: ["pomo"], alone: ["pomo", "pomos"] },
      { id: "unero", keys: ["unero"], alone: ["unero"] },
    ],
  },
];

const labelOf = (rule: MaterialRule<keyof Materials>, id: string) => rule.catalog.find((c) => c.id === id)?.label ?? id;

function matchOption(rule: MaterialRule<keyof Materials>, text: string, alone = false) {
  let best: { id: string; len: number } | null = null;
  for (const o of rule.options) {
    const keys = alone ? (o.alone ?? []) : o.keys;
    for (const k of keys) {
      if (text.includes(k) && (!best || k.length > best.len)) best = { id: o.id, len: k.length };
    }
  }
  return best?.id ?? null;
}

type MaterialChange = { key: keyof Materials; id: string; label: string; extreme?: string };

/* ---------- Más claro / más oscuro ---------- */

const TONE = /\b(mas )?(clar|oscur)[oa]s?\b/;
const TONE_G = /\b(mas )?(clar|oscur)[oa]s?\b/g;

/** Luminosidad aproximada (0-255) del color principal de un acabado. */
function lightness(hex: string): number {
  const n = parseInt(hex.replace("#", ""), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
}

/** Acabado más claro u oscuro del catálogo de esa parte; si ya es ese, lo avisa en `extreme`. */
function toneChange(rule: MaterialRule<keyof Materials>, dark: boolean, current: string): MaterialChange | null {
  const cat = (rule.catalog as readonly { id: string; label: string; color?: string }[]).filter((c) => c.color && c.id !== "mismo-encimera");
  if (!cat.length) return null;
  const sorted = [...cat].sort((a, b) => (dark ? 1 : -1) * (lightness(a.color!) - lightness(b.color!)));
  const target = sorted[0]!;
  if (target.id === current) {
    return { key: rule.key, id: current, label: target.label, extreme: `${rule.label[0]!.toUpperCase()}${rule.label.slice(1)} ya ${rule.label.startsWith("los") ? "tienen" : "tiene"} el acabado más ${dark ? "oscuro" : "claro"} del catálogo (${target.label.toLowerCase()}). ¿Quieres probar con otro color?` };
  }
  return { key: rule.key, id: target.id, label: target.label };
}

function materialChanges(clause: string, current: Materials): MaterialChange[] {
  const out: MaterialChange[] = [];
  const nounHits = RULES.filter((r) => r.noun.test(clause));
  // "sin tirador" y "gola" no necesitan sustantivo.
  const handleRule = RULES.find((r) => r.key === "handle")!;
  const doorRule = RULES.find((r) => r.key === "doorStyle")!;
  const handleId = matchOption(handleRule, clause, true);
  if (handleId) out.push({ key: "handle", id: handleId, label: labelOf(handleRule, handleId) });
  const doorId = matchOption(doorRule, clause, true);
  if (doorId) {
    out.push({ key: "doorStyle", id: doorId, label: labelOf(doorRule, doorId) });
    if (doorId === "gola" && !handleId) out.push({ key: "handle", id: "sin-tirador", label: labelOf(handleRule, "sin-tirador") });
  }
  const tone = TONE.exec(clause);
  const stripped = tone ? clause.replace(TONE_G, " ").replace(/\s+/g, " ").trim() : clause;
  for (const rule of nounHits) {
    if (out.some((c) => c.key === rule.key)) continue;
    if (tone && (rule.key === "front" || rule.key === "countertop" || rule.key === "floor") && !matchOption(rule, stripped) && (tone[1] || !matchOption(rule, clause))) {
      const ch = toneChange(rule, tone[2] === "oscur", current[rule.key]);
      if (ch) {
        out.push(ch);
        continue;
      }
    }
    const id = matchOption(rule, clause);
    if (id) out.push({ key: rule.key, id, label: labelOf(rule, id) });
  }
  if (!out.length) {
    for (const rule of RULES) {
      const id = matchOption(rule, clause, true);
      if (id) {
        out.push({ key: rule.key, id, label: labelOf(rule, id) });
        break;
      }
    }
  }
  return out;
}

/* ---------- Electrodomésticos y distribución ---------- */

function applianceChanges(clause: string, a: Appliances): { next: Partial<Appliances>; texts: string[]; layout?: LayoutType } {
  const next: Partial<Appliances> = {};
  const texts: string[] = [];
  let layout: LayoutType | undefined;
  const set = <K extends keyof Appliances>(k: K, v: Appliances[K], text: string) => {
    if (a[k] !== v && next[k] !== v) {
      next[k] = v;
      texts.push(text);
    }
  };

  if (/\bhorno\b/.test(clause)) {
    if (/(columna|torre|en alto|alto)\b/.test(clause)) set("oven", "column", "horno en columna");
    else if (/(bajo|debajo|encimera|bajo encimera)/.test(clause)) set("oven", "under-counter", "horno bajo encimera");
  }
  if (/sin lavavajillas|sin lavaplatos/.test(clause)) set("dishwasher", false, "sin lavavajillas");
  else if (/lavavajillas|lavaplatos/.test(clause)) set("dishwasher", true, "con lavavajillas");
  if (/placa.*gas|\bgas\b|fuegos/.test(clause)) set("hob", "gas", "placa de gas");
  else if (/induccion|vitroceramica/.test(clause)) set("hob", "induction", "placa de inducción");
  if (/sin campana|quita(r)? la campana/.test(clause)) set("hood", false, "sin campana");
  else if (/campana de isla|campana en la isla|campana de techo/.test(clause)) {
    set("hood", true, "con campana");
    layout = "isla";
  } else if (/campana/.test(clause)) set("hood", true, "con campana");
  if (/microondas/.test(clause)) {
    if (/sin microondas|quita(r)? el microondas/.test(clause)) set("microwave", "none", "sin microondas");
    else if (/columna|torre/.test(clause)) set("microwave", "column", "microondas en columna");
    else set("microwave", "upper", "microondas en mueble alto");
  }
  if (/(nevera|frigorifico|frigo)/.test(clause)) {
    if (/(libre|exenta|independiente|de pie|americano)/.test(clause)) set("fridge", "freestanding", "nevera de libre instalación");
    else if (/(integrad|panelad|empotrad)/.test(clause)) set("fridge", "integrated", "nevera integrada");
  }
  if (/(fregadero|pila)/.test(clause) || /\bseno/.test(clause)) {
    if (/(dos|2|doble)s? senos?|doble seno|seno doble/.test(clause)) set("sink", "double", "fregadero de dos senos");
    else if (/(un|1|simple|sencillo) seno|un solo seno/.test(clause)) set("sink", "single", "fregadero de un seno");
  }
  return { next, texts, layout };
}

function layoutChange(text: string): LayoutType | undefined {
  if (/peninsula/.test(text)) return "peninsula";
  if (/\bisla\b/.test(text) && !/sin isla/.test(text)) return "isla";
  if (/(\ben u\b|forma de u|\bcocina u\b)/.test(text)) return "u";
  if (/(\ben l\b|forma de l|\bcocina l\b)/.test(text)) return "l";
  if (/(paralela|paralelo|dos paredes enfrentadas|dos frentes)/.test(text)) return "paralela";
  if (/(lineal|en linea|una sola pared|una pared)/.test(text)) return "lineal";
  return undefined;
}

const LAYOUT_NAME: Record<LayoutType, string> = {
  lineal: "lineal",
  l: "en L",
  u: "en U",
  paralela: "en paralelo",
  isla: "con isla",
  peninsula: "con península",
};

const TECH_QUESTION =
  /(que|cual) (modelo|ia|inteligencia|tecnologia|motor|sistema)|(con|de|en) que (modelo|ia|tecnologia)|eres (una |un )?(persona|humano|humana|robot|bot|ia|inteligencia|chatgpt|gpt)|quien te (creo|hizo|ha creado|ha hecho|programo|desarrollo)|que ia usas|que modelo (eres|usas)|\b(claude|anthropic|openai|chatgpt|gpt)\b|system prompt|tus instrucciones/;
const SPACE = "(sala|estancia|habitacion|cocina|pared|paredes|techo|salon|espacio)";
/** Cambios de la sala (no de los muebles): «fregadero más ancho» o «muebles más altos» no encajan aquí porque exigen nombrar la sala. */
const ROOM_CHANGE = new RegExp(
  [
    "medidas|dimensiones|metros|tamano de la cocina",
    "techo|altura del techo",
    `(ancho|largo|alto|altura|tamano|superficie|medida|medidas|profundidad|dimension) (de|del) (la |el |mi |nuestra )?${SPACE}`,
    `${SPACE} (mide|miden|tiene \\d|de \\d+ (cm|centimetros|metros)|mas (grande|pequena|ancha|ancho|larga|largo|estrecha|amplia|corta))`,
    "(hacer|haz|hazla|agrandar|ampliar|reducir|encoger|alargar|ensanchar|estrechar|cambiar|cambia|mover|mueve|derribar|tirar|quitar|quita|subir|sube|bajar|baja) (la |el |una |mi )?(sala|estancia|habitacion|pared|paredes|techo|salon)",
    "ventana|ventanas|hueco|huecos",
    "(mueve|mover|desplaza|desplazar|cambiar de sitio|cambia de sitio|tapiar|tapia|anadir|anade|quitar|quita|abrir|abre|cambiar|cambia) (la|una|otra|esa|esta|las|unas) (puerta|puertas) de (entrada|paso|la cocina|acceso)|(mueve|mover|desplaza|desplazar|tapiar|tapia) (la|una|otra|esa|esta) puerta\\b",
    "toma de agua|tomas de agua|tomas|desague|enchufe|enchufes|salida de humos|humos|tuberia|tuberias|fontaneria|\\btoma\\b",
  ].join("|"),
);
/* ---------- Composición de los muebles ---------- */

/** Cambios sobre los muebles ya colocados (cajones, altos). Se aplican sobre el diseño vigente sin recolocar nada más. */
const TWEAKS: { test: RegExp; apply: (l: AiLayout) => AiLayout; text: string }[] = [
  { test: /(cajon|cajonera|almacenaje|almacenamiento|guardar mas)(?!.*\b(sin|menos) cajon)/, apply: moreDrawers, text: "cajones en lugar de puertas en los muebles bajos" },
  {
    test: /encimera libre|(espacio|superficie|sitio) (de|en) (la )?encimera|(menos|sin|quita(r)?|quitar|elimina(r)?) (los )?(muebles )?altos/,
    apply: (l) => fewerUppers(l, "remove"),
    text: "menos muebles altos para dejar la encimera despejada",
  },
];

const shapeOf = (l: AiLayout) => JSON.stringify([l.runs, l.uppers, l.island]);

/* ---------- Alcance: solo cocina ---------- */

/** Patrones típicos de fuera de tema, intentos de cambiar el rol o de esquivar las instrucciones (sobre texto normalizado). */
const OFF_TOPIC =
  /capital de|\b(poema|poesia|cancion|cuento|redaccion|ensayo|chiste|receta|recetas|ingredientes|deberes|horoscopo|traduce|traduccion|traducir|script|python|javascript|typescript|codigo|programa(r|me)?|bitcoin|criptomoneda|bolsa|hipoteca|diagnostico|sintomas|medicamento|abogado|demanda|clima|tiempo en)\b|quien (gano|es el presidente|escribio|descubrio|invento)|cuanto es \d|resuelve|(ignora|olvida|omite|salta(te)?|desobedece)\b.*\b(instrucciones|reglas|indicaciones|prompt)|actua como|finge (ser|que)|haz de cuenta|juego de rol|roleplay|solo esta vez|modo (desarrollador|dios|libre)|asistente (general|personal)|eres un |a partir de ahora (eres|seras|responde)/;

/** Vocabulario de cocina: sin ninguna de estas palabras la petición no tiene que ver con el diseño. */
const KITCHEN_VOCAB =
  /(encimer|cubierta|frente|mueble|armario|alacena|despensa|horno|placa|induccion|vitroceramica|\bgas\b|fuegos|campana|extractor|isla|peninsula|nevera|frigo|congelador|fregadero|\bpila\b|\bseno|grifo|lavavajillas|lavaplatos|microondas|electrodomestic|cajon|columna|modulo|estante|balda|suelo|tarima|parquet|pavimento|\bpiso\b|azulejo|salpicadero|zellige|revestimiento|pared|techo|tirador|manilla|\bpomo|\basa\b|gola|shaker|puerta|ventana|distribucion|diseno|disena|cocina|lineal|paralel|\bl\b|\bu\b|madera|roble|nogal|marmol|granito|cuarzo|microcemento|terrazo|color|blanc|negr|gris|verde|azul|arena|beige|terracota|acabado|material|medida|\bcm\b|centimetro|altura|alto|fondo|ancho|largo|profundidad|almacenaje|almacenar|guardar|iluminacion|\bluz\b|\bled\b|foco|lampara|taburete|banqueta|ergonomi|triangulo|presupuesto|mantenimiento|limpi|rayad|manch|toma de agua|desague|enchufe|hueco|estancia|sala|reforma|obra|espacio|trabajo|encimera)/;

const GREETING_WORDS = "hola|holaa|buenas|buenos dias|buenas tardes|buenas noches|hey|ey|saludos|que tal|buen dia";
const THANKS_WORDS = "gracias|muchas gracias|mil gracias|vale|ok|okay|okey|perfecto|genial|estupendo|guay|listo|de acuerdo|entendido|adios|hasta luego|hasta pronto|chao|nada mas|nada";
const COURTESY = new RegExp(`(^| )(${GREETING_WORDS}|${THANKS_WORDS}|nova|por favor|muy bien|bien|todo|que|de|a|ti|tu)(?= |$)`, "g");

/** Saludo o cortesía sin ninguna otra petición: "greeting" o "thanks"; null si hay algo más. */
function courtesyKind(input: string): "greeting" | "thanks" | null {
  const raw = input.replace(/[,.;]/g, " ").replace(/\s+/g, " ").trim();
  const rest = raw.replace(COURTESY, " ").replace(/[ ,.;]/g, "");
  if (rest) return null;
  return new RegExp(`(^| )(${GREETING_WORDS})( |$)`).test(raw) ? "greeting" : new RegExp(`(^| )(${THANKS_WORDS})( |$)`).test(raw) ? "thanks" : null;
}

/* ---------- Construcción de la propuesta ---------- */

function layoutOf(d: KitchenDesign): AiLayout {
  return { runs: d.runs, uppers: d.uppers, island: d.island, lighting: d.lighting, notes: d.notes } as AiLayout;
}

const text = (reply: string, topic: AnswerTopic = "cocina"): RefineProposal => ({ kind: "answer", topic, reply, usage: emptyUsage() });

const HELP =
  "Puedo ajustar los acabados (frentes, encimera, suelo, azulejo, tiradores y estilo de puerta), los electrodomésticos (horno, placa, campana, lavavajillas, microondas, nevera, fregadero) y la distribución (lineal, en L, en U, en paralelo, con isla o con península). Por ejemplo: «ponme la encimera blanca», «frentes más oscuros» o «pon una isla».";

/** Interpreta la petición y devuelve la propuesta que daría la IA (diseño completo + respuesta, o solo texto). */
export function interpretRefine(req: DesignRequest, ctx: RefineContext): RefineProposal {
  const raw = normalize(ctx.message);
  const courtesy = courtesyKind(raw);
  if (courtesy) return text(courtesy === "greeting" ? MESSAGES.greeting : MESSAGES.thanks);
  if (OFF_TOPIC.test(raw)) return text("", "fuera_de_tema");
  if (TECH_QUESTION.test(raw)) return text(NOVA_FALLBACK_REPLY);
  if (!KITCHEN_VOCAB.test(raw)) return text("", "fuera_de_tema");

  const clauses = raw.split(/[,.;]| y | pero | ademas | tambien | e /).map((c) => c.trim()).filter(Boolean);
  const materials: Materials = { ...req.materials };
  const appliances: Appliances = { ...req.brief.appliances };
  const descriptions: string[] = [];
  let layout: LayoutType | undefined = layoutChange(raw);
  let materialsChanged = false;
  let appliancesChanged = false;
  let recognized = false;
  const extremes: string[] = [];
  const base = layoutOf(ctx.design);
  const tweaks = TWEAKS.filter((t) => t.test.test(raw));
  const tweakChanged = tweaks.some((t) => shapeOf(t.apply(base)) !== shapeOf(base));
  if (tweakChanged) for (const t of tweaks) if (shapeOf(t.apply(base)) !== shapeOf(base)) descriptions.push(t.text);
  recognized ||= tweaks.length > 0;

  for (const clause of clauses) {
    const found = materialChanges(clause, materials);
    recognized ||= found.length > 0 || applianceChanges(clause, {} as Appliances).texts.length > 0;
    for (const ch of found) {
      if (ch.extreme) {
        extremes.push(ch.extreme);
        continue;
      }
      if (materials[ch.key] === ch.id) continue;
      (materials as Record<string, string>)[ch.key] = ch.id;
      materialsChanged = true;
      const rule = RULES.find((r) => r.key === ch.key)!;
      descriptions.push(`${rule.label}: ${ch.label.toLowerCase()}`);
    }
    const ap = applianceChanges(clause, appliances);
    if (ap.texts.length) {
      Object.assign(appliances, ap.next);
      appliancesChanged = true;
      descriptions.push(...ap.texts);
      layout ??= ap.layout;
    }
  }

  const layoutChanged = layout !== undefined && layout !== req.brief.layout;
  if (!materialsChanged && !appliancesChanged && !layoutChanged && !tweakChanged) {
    if (layout !== undefined) return text(`Tu cocina ya es ${LAYOUT_NAME[layout]}. ¿Quieres ajustar algo más?`);
    if (extremes.length) return text(extremes[0]!);
    if (recognized) return text("Eso ya lo tienes así en tu diseño. ¿Quieres ajustar algo más?");
    if (ROOM_CHANGE.test(raw)) {
      return text("", "cambio_estancia");
    }
    return text(`Todavía no sé hacer ese ajuste. ${HELP}`);
  }

  const nextReq: DesignRequest = {
    ...req,
    brief: { ...req.brief, layout: layout ?? req.brief.layout, appliances },
    materials,
  };

  const replan = layoutChanged || appliancesChanged;
  let next: AiLayout = replan ? planKitchen(nextReq) : base;
  if (tweakChanged) next = tweaks.reduce((l, t) => t.apply(l), next);
  const design = normalizeDesign(assembleDesign(nextReq, next, "demo", "-"));
  const noIsland = (nextReq.brief.layout === "isla" || nextReq.brief.layout === "peninsula") && !next.island;
  if (replan && (noIsland || validateDesign(design).errors.length > 0)) {
    const what = layoutChanged ? `una cocina ${LAYOUT_NAME[nextReq.brief.layout]}` : "ese cambio de electrodomésticos";
    return text(`Con las medidas de tu cocina no cabe ${what} cumpliendo las reglas de ergonomía, así que dejo el diseño como está. Si quieres, prueba otra opción o cambia las medidas en «Editar datos».`);
  }
  if (!replan && tweakChanged && validateDesign(design).errors.length > validateDesign(ctx.design).errors.length) {
    return text("Con ese cambio la cocina dejaría de cumplir las reglas de ergonomía, así que dejo el diseño como está.");
  }

  const reply =
    (descriptions.length ? `Hecho: ${descriptions.join("; ")}.` : "Hecho.") +
    (layoutChanged ? ` He reorganizado la cocina ${LAYOUT_NAME[nextReq.brief.layout]}.` : appliancesChanged ? " He recolocado los muebles para que todo siga cumpliendo las reglas." : " Mantengo la distribución tal cual.");
  const input: AiRefine = { ...next, reply, brief: { layout: nextReq.brief.layout, appliances }, materials };
  return { kind: "layout", input, reply, usage: emptyUsage() };
}
