import { BASE_MODULE_TYPES, UPPER_TYPES, WALL_IDS } from "../../schema/design";

/**
 * JSON Schema estricto de la herramienta create_kitchen_layout.
 * Restricciones del modo estricto: todos los objetos con additionalProperties
 * false y todas las propiedades requeridas; sin mínimos/máximos numéricos (los
 * límites se validan después con Zod y con el motor de reglas).
 */
type JsonSchema = Record<string, unknown>;

const obj = (properties: Record<string, JsonSchema>, description?: string): JsonSchema => ({
  type: "object",
  ...(description ? { description } : {}),
  additionalProperties: false,
  properties,
  required: Object.keys(properties),
});

const wall: JsonSchema = { type: "string", enum: [...WALL_IDS], description: "Pared: A fondo, B derecha, C frente, D izquierda." };
const cm = (description: string): JsonSchema => ({ type: "number", description: `${description} (cm)` });
const int = (description: string): JsonSchema => ({ type: "integer", description });

const baseModule = obj({
  id: { type: "string", description: "Identificador único corto, p. ej. A1, A2, B1, I1." },
  type: { type: "string", enum: [...BASE_MODULE_TYPES] },
  width: cm("Ancho del módulo"),
  doors: int("Número de puertas (0-2)"),
  drawers: int("Número de cajones (0-5)"),
});

export const KITCHEN_TOOL_NAME = "create_kitchen_layout";

export const KITCHEN_TOOL = {
  name: KITCHEN_TOOL_NAME,
  description:
    "Devuelve la distribución completa de la cocina: tramos de muebles bajos y columnas por pared, muebles altos, isla o península (o null), iluminación y notas para el cliente. Debe cumplir todas las reglas del sistema.",
  strict: true,
  input_schema: obj({
    runs: {
      type: "array",
      description: "Tramos de muebles bajos y columnas, uno por fila continua de muebles.",
      items: obj({
        id: { type: "string" },
        wall,
        start: cm("Inicio del tramo medido desde la esquina izquierda de la pared"),
        end: cm("Fin del tramo"),
        modules: { type: "array", items: baseModule },
      }),
    },
    uppers: {
      type: "array",
      description: "Muebles altos, campanas y microondas en alto.",
      items: obj({
        id: { type: "string" },
        wall,
        offset: cm("Inicio del mueble alto desde la esquina izquierda de la pared"),
        width: cm("Ancho"),
        type: { type: "string", enum: [...UPPER_TYPES] },
        doors: int("Número de puertas (0-2)"),
      }),
    },
    island: {
      anyOf: [
        { type: "null" },
        obj(
          {
            kind: { type: "string", enum: ["island", "peninsula"] },
            x: cm("Centro de la encimera en el eje X"),
            z: cm("Centro de la encimera en el eje Z"),
            length: cm("Largo total de la encimera"),
            depth: cm("Fondo total de la encimera, incluido el vuelo"),
            facing: { ...wall, description: "Pared hacia la que miran los frentes de los muebles." },
            overhang: cm("Vuelo de la encimera en el lado de los taburetes"),
            stools: int("Número de taburetes"),
            hood: { type: "boolean", description: "Campana de techo sobre la isla (solo si la placa está en la isla)." },
            modules: { type: "array", items: baseModule },
          },
          "Isla o península. null si la distribución no la lleva.",
        ),
      ],
    },
    lighting: obj({
      pendants: int("Lámparas colgantes sobre la isla o la mesa"),
      underCabinetLed: { type: "boolean", description: "Tira LED bajo los muebles altos" },
      spots: int("Focos empotrados en techo"),
    }),
    notes: obj({
      summary: { type: "string", description: "Justificación breve del diseño para el cliente (2-4 frases, en español)." },
      warnings: { type: "array", items: { type: "string" }, description: "Avisos útiles para el cliente." },
    }),
  }),
} as const;
