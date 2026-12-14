# [MARCA] Cocinas: diseño de cocinas con IA en 3D

Aplicación **interna** de marca blanca para el **diseñador de una empresa de cocinas**. No es una web pública ni un escaparate: el diseñador entra con el usuario de su empresa, crea el proyecto de un cliente, introduce las medidas reales de la cocina y **Nova** (la diseñadora con IA de la marca) propone una distribución que cumple las reglas de ergonomía y fabricación. El resultado se ve en un visor 3D interactivo (girar, abrir puertas y cajones, medir, luz de día, acabados al instante) y se ajusta hablando con Nova o moviendo los muebles a mano. Después, en la **reunión con el cliente**, el diseñador lo enseña en **modo presentación**, cambia acabados delante de él, le muestra el **presupuesto orientativo** y le entrega una **propuesta en PDF**.

> Estado: **fases 1, 2 y 3 completas**: editor manual de muebles, varias empresas con panel de administración, proyectos de clientes guardados en el servidor, presupuesto y despiece, modo presentación y PDF para el cliente. Tema visual «Piedra y luz» (ver `DESIGN.md`).

---

## 1. Puesta en marcha rápida

Requisitos: **Node 22.13 o superior** (usa `node:sqlite`) y npm.

```bash
npm install
npm run dev          # http://localhost:5173
```

Sin clave de IA, la app arranca en **modo demostración**: un planificador por reglas, sin coste, genera los diseños. Sirve para probar el flujo completo, enseñar la app y desarrollar la interfaz.

La app se abre en la pantalla de acceso para diseñadores y, tras entrar, en la lista de **proyectos**. En local, crea un admin (`ADMIN_BOOTSTRAP_EMAIL` y `ADMIN_BOOTSTRAP_PASSWORD` en `.env`, o `npm run admin:create`), entra en `http://localhost:5173/admin`, da de alta una tienda y usa su usuario en la app. El primer acceso de la tienda pide cambiar la contraseña.

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Frontend (Vite, puerto 5173) y API (Express, puerto 8787) con recarga automática. Vite redirige `/api` a la API. |
| `npm test` | Tests de reglas de validación, renderer (cocinas lineal, en L y con isla) y API. |
| `npm run build` | Comprobación de tipos, build minificado del frontend (`dist/`), build del servidor (`dist-server/`) y **control de marca** (falla si encuentra el proveedor de IA en `dist/`). |
| `npm start` | Arranca el servidor compilado: sirve la web y la API en el mismo dominio. |

---

## 2. Configurar la marca

**Todo lo visible de la marca está en un único archivo: [`config/brand.ts`](config/brand.ts).**

| Campo | Para qué sirve |
| --- | --- |
| `name`, `productName` | Nombre comercial («[MARCA]») y nombre del producto en cabecera, título y pie. |
| `fileSlug` | Prefijo de los archivos que se descargan (p. ej. `marca-cocinas-propuesta-lucia-fernandez-2026-12-14.pdf`). |
| `tagline` | Lema de la marca (portada del PDF). |
| `logoSvg` | Logotipo en SVG en línea. Usa `currentColor` para que tome el color de marca. El favicon se genera a partir de él. |
| `assistant` | Nombre de la asistente («Nova»), título («Nova, tu diseñadora de cocinas con IA») y saludo. |
| `colors` | Paleta completa. `accent` es el color de botones, enlaces y foco; debe contrastar AA con blanco. |
| `seo` | Solo el color del navegador (`themeColor`). La app no se indexa: `noindex` en `index.html` y `robots.txt` con `Disallow: /`. |
| `business` | Razón social, CIF, contacto y dirección: aparecen en el pie de cada página del PDF. |
| `legal` | Aviso de IA (obligatorio en la interfaz y en los PDF) y enlace a la política de privacidad (se enlaza en la ficha del cliente). |

Al compilar, el plugin de [`vite.config.ts`](vite.config.ts) inyecta estos valores en `index.html` (título, color, variables CSS y logotipo). No hay que tocar ningún otro archivo.

Después de cambiar la marca, revisa que `legal.privacyUrl` apunte a la política de privacidad real de la empresa y ejecuta `npm run build`.

El catálogo de acabados (frentes, encimeras, suelos, azulejos, tiradores y presupuestos) está en [`config/catalog.ts`](config/catalog.ts), las medidas estándar y reglas de ergonomía en [`config/standards.ts`](config/standards.ts) y los **precios del presupuesto** en [`config/pricing.ts`](config/pricing.ts) (valores de ejemplo sin IVA: revísalos con la empresa). Son los valores por defecto: cada empresa puede cambiar los suyos desde el panel `/admin` (ficha de la empresa → «Precios»).

> `config/brand.ts` se incluye en el navegador: **no pongas claves ni secretos en él.**

---

## 3. Configurar la clave de IA

La IA se usa **solo desde el servidor**. Copia el ejemplo y rellena los valores:

```bash
cp .env.example .env
```

| Variable | Valor |
| --- | --- |
| `AI_API_KEY` | Ya no se usa para las tiendas: cada una tiene su clave (ver «Panel de administración y tiendas»). Opcional y sin efecto. |
| `AI_ALLOWED_MODELS` | Modelos que el admin puede asignar a una tienda, separados por comas. Por defecto, solo `AI_MODEL`. |
| `DATA_DIR` | Carpeta de la base SQLite `app.db` (por defecto `data/`). Persistente y con copia de seguridad. |
| `DATA_ENCRYPTION_KEY` | 64 caracteres hex: clave maestra que cifra (AES-256-GCM) las claves de IA de las tiendas. **Obligatoria en producción.** En desarrollo hay una por defecto con aviso. |
| `ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD` | Crean el primer admin al arrancar, solo si no existe ninguno (la contraseña no se registra). |
| `TENANT_SESSION_IDLE_HOURS`, `TENANT_SESSION_MAX_HOURS` | Caducidad de la sesión de tienda: inactividad (12) y absoluta (168 = 7 días). |
| `ADMIN_SESSION_IDLE_HOURS`, `ADMIN_SESSION_MAX_HOURS` | Ídem para el admin (2 y 12). |
| `LOGIN_MAX_FAILURES_USER`, `LOGIN_MAX_FAILURES_IP`, `LOGIN_WINDOW_MINUTES` | Bloqueo temporal de inicio de sesión: fallos por usuario (5), por IP (20) y ventana (15 min). |
| `AI_MODEL` | Modelo a usar. Por defecto `claude-sonnet-5-5`. |
| `AI_EFFORT` | Profundidad de razonamiento: `low`, `medium` (por defecto), `high`… Más alto, mejor resultado y más coste y latencia. |
| `AI_DESIGN_RETRIES` | Veces que se devuelven los errores a la IA para que corrija (máximo 2). |
| `AI_TIMEOUT_MS`, `AI_SDK_RETRIES` | Tiempo máximo por llamada y reintentos de red con espera exponencial. |
| `AI_DEMO_MODE` | `true`: las tiendas sin clave de IA usan el planificador por reglas (sin coste). Por defecto, activo fuera de producción. |
| `SESSION_SECRET` | Secreto de la cookie de sesión. **Mínimo 32 caracteres en producción.** |
| `ALLOWED_ORIGINS` | Orígenes permitidos además del propio dominio, separados por comas. |
| `TRUST_PROXY` | Número de proxies delante de la app (normalmente `1`) para leer la IP real. |
| `LIMIT_DESIGNS_PER_DAY_SESSION` | Diseños al día **por defecto de las tiendas nuevas** (10). Cada tienda guarda los suyos y se editan en el panel. |
| `LIMIT_REFINES_PER_DAY_SESSION` | Ajustes con Nova (chat) al día por defecto de las tiendas nuevas (25). |
| `LIMIT_VARIANTS_PER_DAY_SESSION` | Peticiones de variantes (3 diseños cada una) al día por defecto de las tiendas nuevas (4). |
| `LIMIT_BURST_PER_MINUTE_IP` | Ráfaga máxima por IP y minuto (5). |
| `LIMIT_CHAT_MAX_CHARS` | Longitud máxima de cada mensaje del chat de ajustes (por defecto 500). |
| `AI_PRICE_*` | Precios por millón de tokens para estimar el coste de cada diseño. |
| `USAGE_LOG_FILE` | Archivo JSONL con uso y coste por diseño (por defecto `logs/usage.jsonl`). |

El archivo `.env` está en `.gitignore`: nunca lo subas al repositorio.

### Usar la clave de otra cuenta

La cuenta que paga la IA de cada tienda es la dueña de la clave que se le asigna en el panel (ver la sección siguiente). Para crear una clave de una cuenta:

1. Entra con esa cuenta en la consola de desarrolladores del proveedor (platform.claude.com). Una suscripción de chat no da acceso a la API: hace falta una cuenta de la consola con facturación.
2. Crea un *workspace* solo para esta app y ponle un **límite de gasto mensual**.
3. Genera una clave de API en ese workspace y pégala en el panel de administración, en la ficha de la tienda. Deja `AI_MODEL=claude-sonnet-5-5`.
4. El consumo y el coste estimado de cada diseño, ajuste y variante quedan en `logs/usage.jsonl`, y el gasto real en la consola de esa cuenta.

La clave nunca llega al navegador ni al repositorio: si alguna vez se expone, revócala en la consola y genera otra.

---

## Panel de administración y tiendas

Los clientes son **empresas de cocinas** (en el código, «tiendas» o *tenants*). Cada empresa tiene un usuario con contraseña que usan sus diseñadores y **su propia clave de IA** (con la que paga su consumo). Todas ven la marca [MARCA]. No hay parte pública: sin sesión, cualquier ruta muestra la pantalla de acceso y, al entrar, vuelve a la ruta pedida.

Los admins internos usan el panel en **`/admin`** (no indexable): lista de tiendas con uso del día y coste del mes, alta y edición, contraseña, suspender o activar, clave de IA (guardar, probar, quitar), consumo por día y registro de actividad. El panel consume `/api/admin/*`.

**Datos:** SQLite con `node:sqlite` (Node 22.13+, sin dependencias nativas) en `DATA_DIR/app.db`. Las migraciones se aplican solas al arrancar (tabla `schema_version`). El aviso experimental de Node se silencia en `npm start` y en el Dockerfile.

### Crear el primer admin

```bash
npm run admin:create -- --email tu@correo.es --password 'una-contraseña-larga'
npm run admin:reset-password -- --email tu@correo.es --password 'otra-contraseña-larga'
```

O por entorno: `ADMIN_BOOTSTRAP_EMAIL` y `ADMIN_BOOTSTRAP_PASSWORD` crean el admin al arrancar si no existe ninguno (el log lo indica, sin la contraseña). La contraseña tiene mínimo 10 caracteres.

### Dar de alta una tienda con su clave de IA

1. Entra en el panel como admin y crea la tienda: nombre, usuario y (opcional) contraseña. Si no la indicas se genera una de 14 caracteres que **se muestra una sola vez**; la tienda deberá cambiarla en su primer acceso.
2. Recomendado: **una cuenta de la consola del proveedor por tienda** (o un *workspace* por tienda) con **límite de gasto mensual** en la consola; así cada tienda paga su consumo y un abuso no afecta a las demás. Genera la clave en esa cuenta y pégala en la ficha de la tienda («Probar clave» la comprueba listando modelos; no verifica el saldo).
3. Ajusta los límites diarios (diseños, ajustes, variantes), el presupuesto mensual opcional (al superarlo se bloquea hasta el mes siguiente), el modelo (solo de `AI_ALLOWED_MODELS`) y el estado (suspender/activar).

La clave se guarda cifrada con AES-256-GCM; **nunca** se devuelve al navegador (solo `hasKey` y los 4 últimos caracteres) ni se registra. Una tienda sin clave usa el modo demostración si está activo; si no, ve «Tu cuenta todavía no tiene la IA configurada».

**Modo de una sola tienda:** no hay uno especial; crea una tienda con su clave. `AI_API_KEY` global no se usa.

### Proyectos de clientes

Cada empresa (tienda) guarda en el servidor los proyectos de sus clientes para prepararlos antes de la reunión: datos del cliente, diseño, total orientativo y estado (`borrador`, `presentado`, `aceptado`, `descartado`). La API es `/api/projects` (solo con sesión de empresa; cada empresa solo accede a los suyos, y el resto responde 404). Máximo por empresa: `LIMIT_PROJECTS_PER_TENANT` (500). Para guardar datos personales el diseñador debe confirmar que ha informado al cliente del tratamiento (`privacyInformed`), y se registra la fecha. El panel de admin **no** muestra datos de los clientes, solo recuentos por estado. Los registros del servidor solo incluyen ids de empresa y proyecto. Al eliminar una empresa se borran sus proyectos.

### Copias de seguridad

Copia `data/app.db` (con la app parada, o con `sqlite3 app.db ".backup copia.db"`; en modo WAL incluye también `app.db-wal`). Guarda `DATA_ENCRYPTION_KEY` **aparte y de forma segura**: sin ella las claves de IA guardadas no se pueden descifrar.

### Rotar `DATA_ENCRYPTION_KEY`

1. Copia `data/app.db`.
2. Con la app parada: `OLD_KEY=<actual> NEW_KEY=<nueva> npm run keys:rotate` (vuelve a cifrar todas las claves de IA en una transacción; si alguna no descifra, no cambia nada).
3. Pon `NEW_KEY` en `DATA_ENCRYPTION_KEY` y arranca.

### Seguridad resumida

Contraseñas con scrypt (N=2^15); cookies `ses` (tienda) y `adm` (admin) httpOnly, SameSite=Lax y Secure en producción, separadas; la tienda caduca a las 12 h de inactividad o a los 7 días, el admin a las 2 h o 12 h; bloqueo tras 5 fallos en 15 min; las peticiones que modifican datos exigen `Content-Type: application/json` y el `Origin` propio.

Limitaciones conocidas: las cuotas diarias y el bloqueo de login están en memoria (se reinician con el servidor y no se comparten entre instancias); el presupuesto mensual sí se calcula desde la base.

---

## 4. Desplegar

### Con Docker (recomendado)

```bash
docker build -t marca-cocinas .
docker run -d --name cocinas -p 8787:8787 --env-file .env \
  -v $(pwd)/logs:/app/logs -v $(pwd)/data:/app/data marca-cocinas
```

La imagen compila el proyecto (incluido el control de marca), instala solo las dependencias de producción y arranca como usuario sin privilegios, con comprobación de salud en `/api/health`.

### En un servidor con Node

```bash
npm ci
npm run build
NODE_ENV=production npm start      # lee .env si existe
```

Ponlo detrás de un proxy inverso con HTTPS (Nginx, Caddy, un balanceador o Cloudflare), con `TRUST_PROXY=1`. Si usas Nginx, desactiva el búfer en las rutas que transmiten progreso (`/api/design`, `/api/refine` y `/api/variants`) para que lleguen en directo:

```nginx
location ~ ^/api/(design|refine|variants)$ {
  proxy_pass http://127.0.0.1:8787;
  proxy_buffering off;
  proxy_read_timeout 300s;
}
location / {
  proxy_pass http://127.0.0.1:8787;
}
```

Lista de comprobación de producción:

- [ ] `NODE_ENV=production`, `SESSION_SECRET` (32 caracteres o más) y `DATA_ENCRYPTION_KEY` (64 hex) definidos; primer admin creado.
- [ ] Carpeta `data/` persistente y con copia de seguridad.
- [ ] `seo.siteUrl` de `config/brand.ts` apunta al dominio real (canonical, OG y JSON-LD).
- [ ] HTTPS activo (la cookie de sesión es `Secure` en producción).
- [ ] `npm run build` termina sin errores (incluido `check:brand`).
- [ ] Carpeta `logs/` persistente y con copia de seguridad, si quieres conservar el registro de costes.

---

## 5. Marca blanca y privacidad del proveedor

El cliente solo ve la marca. Cómo se garantiza:

- **El navegador solo habla con el propio dominio** (`/api/design`, `/api/refine` y `/api/variants` para la IA; además `/api/auth` y `/api/projects`). La CSP (`connect-src 'self'`) impide conectar con cualquier otro host.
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
  db/        SQLite (node:sqlite): migraciones, tiendas, usuarios, uso y registro de actividad
  auth/      Sesiones con cookie httpOnly y bloqueo de intentos de acceso
  routes/    /api/auth (empresas), /api/projects (proyectos de clientes), /api/admin (panel)
  projects/  Resumen legible del diseño que se guarda con cada proyecto
  security/  Contraseñas (scrypt) y cifrado de claves de IA (AES-256-GCM)
quote/       Despiece (buildCutList) y presupuesto orientativo (estimateQuote): puro, se usa
             en el navegador y en el servidor; precios en config/pricing.ts
ui/          Interfaz: acceso de diseñadores, proyectos y ficha del cliente, asistente por pasos,
             plano en vivo, progreso, espacio de trabajo 3D, chat con Nova, variantes, planta
             acotada, presupuesto y modo presentación (routes.ts, projectSync.ts: guardado automático)
  pdf/       Propuesta en PDF para el cliente (jsPDF, cargado solo al exportar)
  editor/    Editor manual sobre la planta (operaciones puras + validación en el navegador)
  admin/     Panel de administración (admin.html)
  styles/    tokens.css (tokens comunes) y una hoja por zona
tests/       Vitest: reglas, renderer, editor, API, acceso, admin, empresas, proyectos,
             presupuesto y PDF
scripts/     Control de marca del build y utilidades de administración
```

**Flujo de un diseño**

1. El formulario valida en tiempo real con el mismo esquema Zod que el servidor (unidades siempre visibles).
2. `POST /api/design` valida de nuevo, aplica los límites por sesión e IP y responde con un flujo NDJSON de progreso: *analizando → generando → validando → (ajustando) → listo*.
3. La IA solo devuelve **JSON** mediante la herramienta `create_kitchen_layout` (esquema estricto). Nunca dibuja ni genera código.
4. El backend normaliza (anchos estándar, rellenos de 5–10 cm) y comprueba las reglas: suma de tramos, pasillos (≥ 90 cm; ≥ 120 con taburetes), triángulo de trabajo (120–270 cm), placa a ≥ 30 cm de la esquina y nunca bajo una ventana, lavavajillas junto al fregadero, nevera en un extremo, nada tapando puertas ni ventanas, campana alineada…
5. Si hay errores concretos, se devuelven a la IA para que corrija (máximo 2 reintentos). Si persisten, se entrega el mejor intento con sus avisos.
6. El navegador construye la escena con el renderizador propio, de forma determinista a partir del JSON.

**Visor 3D.** Geometría redondeada, materiales PBR, mapa de entorno, sombras suaves y sombra de contacto, texturas procedurales (madera, mármol, piedra, terrazo, azulejo), modo «Showroom» (fondo grafito con LED bajo muebles) y «Luz de día», puertas, cajones, horno y nevera que se abren al tocarlos, modo medir, cámaras en perspectiva, frontal y cenital, y paredes que se ocultan cuando la cámara queda por fuera (vista de maqueta). Para el rendimiento en móvil: render bajo demanda, densidad de píxeles limitada a 2, mallas instanciadas, geometría en caché y carga diferida del visor (Three.js no se descarga hasta que hay un diseño).

**Costes y abuso.** Límites diarios y presupuesto mensual por tienda (editables en el panel), límite de ráfaga por minuto e IP, validación estricta en el servidor, cuerpo máximo de 64 KB, tiempos máximos y reintentos con espera exponencial. Los diseños fallidos o cancelados no consumen cuota. Cada diseño queda registrado en `logs/usage.jsonl` con tokens, intentos, duración y coste estimado.

> Las cuotas se guardan en memoria: con varias instancias del servidor, cada una cuenta por separado. Para escalar horizontalmente, cambia `QuotaStore` por una implementación con Redis.

---

## 7. Supuestos de la fase 1

- La estancia es rectangular. Las paredes se llaman A (fondo), B (derecha), C (frente) y D (izquierda), y las posiciones se miden desde la esquina izquierda de cada pared mirándola desde dentro.
- Las columnas (nevera, horno en columna, despensa) forman parte de los tramos y se colocan en sus extremos.
- El microondas en columna comparte columna con el horno.
- Los diseños se guardan en el servidor dentro de cada proyecto (guardado automático) y, como copia, en el navegador por proyecto (`localStorage`), que se reenvía si falló la red.
- El modo demostración usa un planificador por reglas: resuelve bien los casos habituales, pero la calidad real llega con la IA.

---

## 8. Hoja de ruta

**Fase 2 (hecha).** Chat de ajustes con Nova limitado al diseño de la cocina (`/api/refine`), tres variantes por diseño (`/api/variants`: equilibrada, más almacenaje y más encimera libre), planta acotada en 2D imprimible y descargable en SVG, deshacer y rehacer, y persistencia del diseño y del chat.

**Editor manual (hecho).** Mover, cambiar, redimensionar, añadir y quitar muebles con el ratón, el dedo o el teclado sobre la planta (y seleccionar en 3D), con el motor de reglas ejecutándose en el navegador: cambios instantáneos y sin coste de IA.

**Multi-tienda (hecho).** Acceso por tienda con usuario y contraseña, clave de IA propia cifrada, cuotas y presupuesto por tienda, panel de administración en `/admin`.

**Fase 3 (hecha).** La app pasa a ser una herramienta interna del diseñador, sin web pública:
- **Proyectos de clientes** en el servidor (`/api/projects`): lista con buscador (sin distinguir tildes), ficha del cliente con confirmación de privacidad, estados (borrador, presentado, aceptado, descartado), duplicar y borrar, y guardado automático del diseño.
- **Presupuesto orientativo** por partidas con IVA y horquilla, comparado con el presupuesto indicado por el cliente, y **despiece** de módulos (pestaña «Presupuesto»; precios en `config/pricing.ts`).
- **Modo presentación** para la reunión: visor a pantalla completa sin la interfaz técnica, vistas, día y noche, acabados en vivo, planta y presupuesto.
- **Propuesta en PDF** para el cliente (portada, vistas 3D, planta, acabados, presupuesto y despiece opcional, con el aviso de IA en cada página) y exportación del diseño en **JSON**.

**Fase 4 (en curso).**
- **Precios por empresa:** en el panel `/admin`, ficha de la empresa → «Precios», se cambian solo los valores que la empresa quiere distintos (IVA, montaje, transporte, frentes, encimeras, electrodomésticos, iluminación…). El resto sale de `config/pricing.ts`. La empresa recibe sus precios en `/api/auth/me`, y los usan el presupuesto, la presentación, el PDF y el total guardado del proyecto.
- **Modo demostración:** el planificador busca otras posiciones para el fregadero, la placa y el frigorífico cuando la colocación normal no cumple el triángulo de trabajo.

**Siguiente (ideas).** Varios usuarios (diseñadores) por empresa, y enviar la propuesta al cliente desde la app.
