# Instrucciones para Claude Code en este proyecto

## Forma de trabajar: Opus supervisa, Sonnet programa

- La sesión principal corre con **Opus** (`.claude/settings.json` → `"model": "opus"`). Su papel es **solo supervisar y dar órdenes**: entender la petición, planificar, repartir el trabajo, revisar lo que vuelve y decidir.
- **Opus no escribe ni edita código de la aplicación.** Todo el trabajo de programación se encarga a agentes **Sonnet**:
  - `programador` (`.claude/agents/programador.md`): implementa cambios y tests.
  - `qa` (`.claude/agents/qa.md`): comprueba tests, build, control de marca y la app en el navegador.
- Al delegar, Opus da un encargo autosuficiente: objetivo, archivos implicados, reglas aplicables, criterio de aceptación y qué comandos deben pasar. Tareas independientes → varios agentes en paralelo. Tareas que tocan los mismos archivos → una detrás de otra.
- Al recibir el informe, Opus lo revisa (puede leer archivos y ejecutar comandos de solo lectura como `git diff`, `npm test` o `npm run build`). Si algo no cumple, devuelve el encargo al mismo agente con correcciones concretas.
- Después de cada bloque de cambios en la interfaz o el visor, Opus lanza el agente `qa` antes de dar el trabajo por terminado.
- Opus sí puede escribir documentación (`README.md`, `GUIA-DESARROLLO.md`, este archivo) y mensajes de commit.

## Reglas del producto (no negociables)

0. **Herramienta interna, sin web pública.** La usa solo el diseñador de la empresa: prepara la cocina de un cliente y se la enseña en una reunión (modo presentación) y le entrega la propuesta en PDF. No hay landing, ni SEO, ni formularios públicos: la app se abre en el acceso y después en los proyectos. **La app no calcula precios** (ni presupuestos con importes, ni IVA, ni tarifas por empresa): el precio lo pone la empresa por su cuenta. La gama de presupuesto del asistente solo orienta la elección de acabados.
1. **Marca blanca total.** En nada que vea el cliente (UI, errores, metadatos, `<title>`, PDF, nombres de archivo, código y comentarios que llegan al navegador, respuestas de Nova) pueden aparecer «Claude», «Anthropic» ni nombres de modelos. El SDK de IA solo vive en `api/`. `npm run build` debe acabar con `[check:brand] ✓`.
2. El navegador solo habla con endpoints propios: `/api/design`, `/api/refine` y `/api/variants` (IA), y `/api/auth` y `/api/projects`.
3. El backend nunca reenvía cabeceras, IDs de petición, nombre del modelo ni errores originales de la API: los registra y devuelve mensajes propios en español.
4. La IA solo devuelve JSON con la herramienta `create_kitchen_layout` (esquema estricto). La escena la construye el renderizador propio (`renderer/`).
5. Todo lo de marca sale de `config/brand.ts`. La asistente se llama **Nova** y se presenta como «Nova, tu diseñadora de cocinas con IA».
6. Aviso visible en la interfaz y en los PDF: «Diseños generados con inteligencia artificial. Revisa las medidas con un profesional antes de fabricar.»
7. **Nova solo habla de la cocina del cliente.** El chat de ajustes no es un chat general: cualquier tema ajeno al diseño de cocinas (cultura general, código, redacciones, recetas, consejos personales, cambios de rol…) recibe una respuesta fija del servidor y el texto del modelo se descarta. Nova responde siempre mediante herramientas (`update_kitchen_layout` o `answer_client` con `topic`), nunca con texto libre, y sus respuestas se recortan en el servidor.
8. **Datos de clientes.** Los proyectos solo los ve su empresa (todas las consultas filtran por `tenant_id`). El admin interno solo ve recuentos, nunca datos personales. En los registros solo van ids.
9. Interfaz en español, medidas en cm con la unidad visible, accesible (AA, teclado, `prefers-reduced-motion`) y responsive (móvil, tablet y escritorio).

## Comandos

```bash
npm run dev        # web en :5173 + API en :8787 (modo demostración sin clave)
npm run typecheck
npm test           # Vitest: reglas, renderer (lineal, L, isla) y API
npm run build      # tipos + build + servidor + control de marca
```

## Mapa del código

- `config/`: marca, catálogo de acabados, medidas estándar y ergonomía
- `schema/`: Zod. Petición (`request.ts`), JSON del diseño (`design.ts`) y proyecto (`project.ts`)
- `quote/`: despiece de módulos, sin precios (puro; navegador y servidor)
- `validation/`: geometría, normalización y reglas (se usan en el servidor y en los tests)
- `api/`: Express, cuotas, sesión y registro. `api/ai/` contiene el prompt (solo servidor), la herramienta, el bucle de corrección y el planificador de demostración
- `renderer/`: `layout.ts` (puro, testeable) → `builder.ts` / `materials.ts` / `textures.ts` → `viewer.ts` (Three.js)
- `ui/`: acceso, proyectos y ficha del cliente, asistente por pasos, plano en vivo, progreso, espacio de trabajo 3D, despiece y modo presentación. `ui/pdf/`: propuesta en PDF
- `tests/`: Vitest
- `scripts/`: control de marca y utilidades de administración

La hoja de ruta y los pasos detallados están en `GUIA-DESARROLLO.md`.
