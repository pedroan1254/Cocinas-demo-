# [MARCA] Cocinas: diseño de cocinas con IA en 3D

Aplicación web de marca blanca. El cliente introduce las medidas reales de su cocina, **Nova** (la diseñadora con IA de la marca) propone una distribución que cumple las reglas de ergonomía y fabricación, y el resultado se ve en un visor 3D interactivo: se puede girar, abrir puertas y cajones, medir, cambiar entre día y noche y probar acabados al instante.

> Estado: **fase 1 (MVP) completa**: formulario por pasos, IA en el servidor, visor 3D y marca blanca. Las fases 2 y 3 están al final de este documento.

---

## 1. Puesta en marcha rápida

Requisitos: **Node 20.19 o superior** (recomendado Node 22) y npm.

```bash
npm install
npm run dev          # http://localhost:5173
```

Sin clave de IA, la app arranca en **modo demostración**: un planificador por reglas, sin coste, genera los diseños. Sirve para probar el flujo completo, enseñar la app y desarrollar la interfaz.

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Frontend (Vite, puerto 5173) y API (Express, puerto 8787) con recarga automática. Vite redirige `/api` a la API. |
| `npm test` | Tests de reglas de validación, renderer (cocinas lineal, en L y con isla) y API. |
| `npm run build` | Comprobación de tipos, build minificado del frontend (`dist/`), build del servidor (`dist-server/`) y **control de marca** (falla si encuentra el proveedor de IA en `dist/`). |
| `npm start` | Arranca el servidor compilado: sirve la web y la API en el mismo dominio. |
| `npm run og-image` | Regenera `ui/public/og-image.png` con la marca actual (necesita Playwright). |

---

## 2. Configurar la marca

**Todo lo visible de la marca está en un único archivo: [`config/brand.ts`](config/brand.ts).**

| Campo | Para qué sirve |
| --- | --- |
| `name`, `productName` | Nombre comercial («[MARCA]») y nombre del producto en cabecera, título y pie. |
| `fileSlug` | Prefijo de los archivos que descarga el cliente (p. ej. `marca-cocinas-cocina-l-400x260.png`). |
| `tagline` | Lema del pie de página. |
| `logoSvg` | Logotipo en SVG en línea. Usa `currentColor` para que tome el color de marca. El favicon se genera a partir de él. |
| `assistant` | Nombre de la asistente («Nova»), título («Nova, tu diseñadora de cocinas con IA») y saludo. |
| `colors` | Paleta completa. `accent` es el color de botones, enlaces y foco; debe contrastar AA con blanco. |
| `seo` | URL pública, título, descripción, imagen OG, idioma y color del navegador. |
| `business` | Razón social, CIF, contacto, dirección, horario y rango de precios (datos estructurados schema.org). |
| `legal` | Aviso de IA (obligatorio en la interfaz y en los PDF), enlaces legales y texto del pie. |

Al compilar, el plugin de [`vite.config.ts`](vite.config.ts) inyecta estos valores en `index.html` (título, metadatos, Open Graph, JSON-LD, variables CSS y logotipo). No hay que tocar ningún otro archivo.

Después de cambiar la marca:

1. Ejecuta `npm run og-image` (o sustituye `ui/public/og-image.png` por una imagen propia de 1200×630).
2. Revisa los textos legales enlazados (`/privacidad`, `/aviso-legal`, `/cookies`): esas páginas son de tu web.
3. `npm run build`.

El catálogo de acabados (frentes, encimeras, suelos, azulejos, tiradores y presupuestos) está en [`config/catalog.ts`](config/catalog.ts), y las medidas estándar y reglas de ergonomía en [`config/standards.ts`](config/standards.ts).

> `config/brand.ts` se incluye en el navegador: **no pongas claves ni secretos en él.**

---

## 3. Configurar la clave de IA

La IA se usa **solo desde el servidor**. Copia el ejemplo y rellena los valores:

```bash
cp .env.example .env
```

| Variable | Valor |
| --- | --- |
| `AI_API_KEY` | Clave de la API del proveedor de IA. Obligatoria en producción. |
| `AI_MODEL` | Modelo a usar. Por defecto `claude-sonnet-5-5`. |
| `AI_EFFORT` | Profundidad de razonamiento: `low`, `medium` (por defecto), `high`… Más alto, mejor resultado y más coste y latencia. |
| `AI_DESIGN_RETRIES` | Veces que se devuelven los errores a la IA para que corrija (máximo 2). |
| `AI_TIMEOUT_MS`, `AI_SDK_RETRIES` | Tiempo máximo por llamada y reintentos de red con espera exponencial. |
| `AI_DEMO_MODE` | `true` fuerza el modo demostración (sin IA ni coste). |
| `SESSION_SECRET` | Secreto de la cookie de sesión. **Mínimo 32 caracteres en producción.** |
| `ALLOWED_ORIGINS` | Orígenes permitidos además del propio dominio, separados por comas. |
| `TRUST_PROXY` | Número de proxies delante de la app (normalmente `1`) para leer la IP real. |
| `LIMIT_*` | Límites de uso: diseños por sesión y por IP al día y ráfaga por minuto. |
| `LIMIT_REFINES_PER_DAY_SESSION` | Ajustes con Nova (chat) por sesión y día (por defecto 25). Comparten con los diseños el límite diario y la ráfaga por IP. |
| `LIMIT_VARIANTS_PER_DAY_SESSION` | Peticiones de variantes (3 diseños cada una) por sesión y día (por defecto 4). |
| `LIMIT_CHAT_MAX_CHARS` | Longitud máxima de cada mensaje del chat de ajustes (por defecto 500). |
| `AI_PRICE_*` | Precios por millón de tokens para estimar el coste de cada diseño. |
| `USAGE_LOG_FILE` | Archivo JSONL con uso y coste por diseño (por defecto `logs/usage.jsonl`). |

El archivo `.env` está en `.gitignore`: nunca lo subas al repositorio.

### Usar la clave de otra cuenta

La cuenta que paga la IA de la app es la dueña de la clave puesta en `AI_API_KEY`, y no tiene por qué ser la misma con la que se programa. Para usar otra cuenta:

1. Entra con esa cuenta en la consola de desarrolladores del proveedor (platform.claude.com). Una suscripción de chat no da acceso a la API: hace falta una cuenta de la consola con facturación.
2. Crea un *workspace* solo para esta app y ponle un **límite de gasto mensual**.
3. Genera una clave de API en ese workspace y ponla en el `.env` **del servidor** (`AI_API_KEY=…`). Deja `AI_MODEL=claude-sonnet-5-5`.
4. Reinicia la app. El consumo y el coste estimado de cada diseño, ajuste y variante quedan en `logs/usage.jsonl`, y el gasto real en la consola de esa cuenta.

La clave nunca llega al navegador ni al repositorio: si alguna vez se expone, revócala en la consola y genera otra.

---

## 4. Desplegar

### Con Docker (recomendado)

```bash
docker build -t marca-cocinas .
docker run -d --name cocinas -p 8787:8787 --env-file .env \
  -v $(pwd)/logs:/app/logs marca-cocinas
```

La imagen compila el proyecto (incluido el control de marca), instala solo las dependencias de producción y arranca como usuario sin privilegios, con comprobación de salud en `/api/health`.

### En un servidor con Node

```bash
npm ci
npm run build
NODE_ENV=production npm start      # lee .env si existe
```

Ponlo detrás de un proxy inverso con HTTPS (Nginx, Caddy, un balanceador o Cloudflare), con `TRUST_PROXY=1`. Si usas Nginx, desactiva el búfer en `/api/design` para que el progreso llegue en directo:

```nginx
location /api/design {
  proxy_pass http://127.0.0.1:8787;
  proxy_buffering off;
  proxy_read_timeout 300s;
}
location / {
  proxy_pass http://127.0.0.1:8787;
}
```

Lista de comprobación de producción:

- [ ] `NODE_ENV=production`, `AI_API_KEY` y `SESSION_SECRET` (32 caracteres o más) definidos.
- [ ] `seo.siteUrl` de `config/brand.ts` apunta al dominio real (canonical, OG y JSON-LD).
- [ ] HTTPS activo (la cookie de sesión es `Secure` en producción).
- [ ] `npm run build` termina sin errores (incluido `check:brand`).
- [ ] Carpeta `logs/` persistente y con copia de seguridad, si quieres conservar el registro de costes.

---

## 5. Marca blanca y privacidad del proveedor

El cliente solo ve la marca. Cómo se garantiza:

- **El navegador solo habla con el propio dominio** (`/api/design`, `/api/refine` y `/api/variants`). La CSP (`connect-src 'self'`) impide conectar con cualquier otro host.
- **El SDK de IA solo existe en el servidor.** El frontend no lo importa; el build lo comprueba.
- **Errores propios.** El backend registra en el servidor cabeceras, IDs de petición, modelo y errores originales, y al cliente solo le devuelve mensajes propios en español («No hemos podido generar el diseño, inténtalo de nuevo»).
- **Respuestas filtradas.** Los textos que genera la IA pasan por un filtro que elimina cualquier frase que mencione proveedores, modelos o detalles internos. El prompt de sistema (solo en el servidor) indica a Nova que no dé detalles técnicos y que nunca diga que es una persona.
- **Alcance del chat.** El chat de ajustes (`/api/refine`) solo sirve para diseñar la cocina del cliente, y se protege en capas: (1) el prompt acota lo permitido (cambios de diseño y dudas sobre su cocina o el diseño de cocinas) y manda rechazar cualquier otro tema o intento de cambiar el rol; (2) la IA no puede escribir texto libre: solo responde llamando a `update_kitchen_layout` (cambio de diseño) o `answer_client` (con `topic`: `cocina`, `cambio_estancia` o `fuera_de_tema`), y si no llama a ninguna el servidor usa el mensaje fijo; (3) el servidor decide qué texto ve el cliente: en `fuera_de_tema` y `cambio_estancia` descarta el texto de la IA y envía un mensaje fijo (`api/messages.ts`), y en `cocina` y en los cambios de diseño filtra y recorta la respuesta a 400 caracteres; (4) las notas del diseño se recortan en el servidor (resumen 600, avisos 200 × 6) y el historial y los comentarios del cliente llegan al modelo como datos etiquetados, no como instrucciones; (5) las respuestas de texto consumen una unidad de ajustes (disuasorio) y se registra `refine_off_topic` sin guardar el texto del cliente. El modo demostración aplica reglas equivalentes.
- **Build verificado.** `npm run check:brand` recorre `dist/` (contenido y nombres de archivo) y hace fallar el build si encuentra «claude», «anthropic» o nombres de modelos. Los nombres de archivo del build son hashes neutros y el código se minifica sin comentarios.
- **Aviso de IA visible** en el asistente, en el visor y en el pie: «Diseños generados con inteligencia artificial. Revisa las medidas con un profesional antes de fabricar.»

---

## 6. Arquitectura

```
config/      Marca, catálogo de acabados y medidas estándar (único punto de personalización)
schema/      Esquemas Zod y tipos: petición del formulario y JSON del diseño
validation/  Geometría, normalización y reglas de diseño (compartidas por servidor y tests)
api/         Servidor Express: rutas, sesión, cuotas, registro de uso y servicio de IA
  ai/        Prompt (solo servidor), herramienta create_kitchen_layout con esquema estricto,
             bucle de corrección y planificador por reglas del modo demostración
renderer/    Renderizador propio: layout.ts (JSON → piezas, sin Three.js y testeable),
             builder.ts, materials.ts, textures.ts y viewer.ts (Three.js)
ui/          Interfaz: asistente por pasos, plano en vivo, progreso, espacio de trabajo 3D
tests/       Vitest: reglas, renderer con 3 cocinas de ejemplo y API con un modelo falso
scripts/     Control de marca del build y generador de la imagen OG
```

**Flujo de un diseño**

1. El formulario valida en tiempo real con el mismo esquema Zod que el servidor (unidades siempre visibles).
2. `POST /api/design` valida de nuevo, aplica los límites por sesión e IP y responde con un flujo NDJSON de progreso: *analizando → generando → validando → (ajustando) → listo*.
3. La IA solo devuelve **JSON** mediante la herramienta `create_kitchen_layout` (esquema estricto). Nunca dibuja ni genera código.
4. El backend normaliza (anchos estándar, rellenos de 5–10 cm) y comprueba las reglas: suma de tramos, pasillos (≥ 90 cm; ≥ 120 con taburetes), triángulo de trabajo (120–270 cm), placa a ≥ 30 cm de la esquina y nunca bajo una ventana, lavavajillas junto al fregadero, nevera en un extremo, nada tapando puertas ni ventanas, campana alineada…
5. Si hay errores concretos, se devuelven a la IA para que corrija (máximo 2 reintentos). Si persisten, se entrega el mejor intento con sus avisos.
6. El navegador construye la escena con el renderizador propio, de forma determinista a partir del JSON.

**Visor 3D.** Geometría redondeada, materiales PBR, mapa de entorno, sombras suaves y sombra de contacto, texturas procedurales (madera, mármol, piedra, terrazo, azulejo), modo día/noche con LED y colgantes, puertas, cajones, horno y nevera que se abren al tocarlos, modo medir, vistas 3D, frontal y en planta, y paredes que se ocultan cuando la cámara queda por fuera (vista de maqueta). Para el rendimiento en móvil: render bajo demanda, densidad de píxeles limitada a 2, mallas instanciadas, geometría en caché y carga diferida del visor (Three.js no se descarga hasta que hay un diseño).

**Costes y abuso.** Límites diarios por sesión (cookie firmada) y por IP, límite de ráfaga por minuto, validación estricta en el servidor, cuerpo máximo de 64 KB, tiempos máximos y reintentos con espera exponencial. Los diseños fallidos o cancelados no consumen cuota. Cada diseño queda registrado en `logs/usage.jsonl` con tokens, intentos, duración y coste estimado.

> Las cuotas se guardan en memoria: con varias instancias del servidor, cada una cuenta por separado. Para escalar horizontalmente, cambia `QuotaStore` por una implementación con Redis.

---

## 7. Supuestos de la fase 1

- La estancia es rectangular. Las paredes se llaman A (fondo), B (derecha), C (frente) y D (izquierda), y las posiciones se miden desde la esquina izquierda de cada pared mirándola desde dentro.
- Las columnas (nevera, horno en columna, despensa) forman parte de los tramos y se colocan en sus extremos.
- El microondas en columna comparte columna con el horno.
- Los diseños y el formulario se guardan solo en el navegador del cliente (`localStorage`).
- El modo demostración usa un planificador por reglas: resuelve bien los casos habituales, pero la calidad real llega con la IA.

---

## 8. Hoja de ruta

**Fase 2 (hecha).** Chat de ajustes con Nova limitado al diseño de la cocina (`/api/refine`), tres variantes por diseño (`/api/variants`: equilibrada, más almacenaje y más encimera libre), planta acotada en 2D imprimible y descargable en SVG, deshacer y rehacer, y persistencia del diseño y del chat.

**Siguiente: editor manual.** Mover, cambiar, redimensionar, añadir y quitar muebles con el ratón o el dedo sobre la planta (y seleccionar en 3D), con el motor de reglas ejecutándose en el navegador: cambios instantáneos y sin coste de IA.

**Fase 3.** Exportación a PDF (con el aviso de IA) y JSON, despiece de módulos, presupuesto orientativo por partidas y formulario «Pedir presupuesto» con envío al comercial.
