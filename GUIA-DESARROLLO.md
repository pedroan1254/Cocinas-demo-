# Guía para seguir el desarrollo desde otro ordenador

Esta guía explica, paso a paso, cómo poner en marcha el proyecto **[MARCA] Cocinas** en un ordenador nuevo y cómo seguir programándolo con Claude Code: **Opus supervisa y da órdenes; los agentes Sonnet programan**.

---

## 1. Qué necesitas instalar

| Herramienta | Versión | Cómo comprobarlo |
| --- | --- | --- |
| Node.js | 22 (mínimo 20.19) | `node -v` |
| npm | el que trae Node | `npm -v` |
| Git | cualquiera reciente | `git --version` |
| Claude Code | última | `claude --version` |

- **Node.js**: descárgalo de https://nodejs.org (versión LTS 22) o usa `nvm install 22`.
- **Git**: https://git-scm.com.
- **Claude Code**: sigue las instrucciones de https://code.claude.com. En el terminal: `npm install -g @anthropic-ai/claude-code`, y después ejecuta `claude` e inicia sesión.
- Opcional, para la QA en navegador y la imagen OG: `npx playwright install chromium`.

---

## 2. Descargar el proyecto

```bash
git clone https://github.com/pedroan1254/Cocinas-demo-.git
cd Cocinas-demo-
npm install
```

> Si GitHub pide credenciales, inicia sesión con `gh auth login` (GitHub CLI) o configura una clave SSH.

---

## 3. Configurar las variables de entorno

```bash
cp .env.example .env
```

Abre `.env` y decide el modo de trabajo:

- **Modo demostración (sin coste):** deja `AI_API_KEY` vacía. En desarrollo la app usa un planificador por reglas. Es lo ideal para trabajar en la interfaz y en el visor 3D.
- **Con IA real:** pon tu clave en `AI_API_KEY=` y deja `AI_MODEL=claude-sonnet-5-5`.
- En desarrollo cambia `NODE_ENV=production` por `NODE_ENV=development`, o bórralo. En producción, `SESSION_SECRET` necesita 32 caracteres o más:
  `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

> `.env` no se sube nunca al repositorio: ya está en `.gitignore`.

---

## 4. Arrancar y comprobar que todo funciona

```bash
npm run dev        # abre http://localhost:5173
```

En otra terminal:

```bash
npm run typecheck  # debe terminar sin errores
npm test           # debe decir: Tests 48 passed (o más)
npm run build      # debe terminar con: [check:brand] ✓ ... sin referencias al proveedor
```

Prueba en el navegador: rellena los 4 pasos, pulsa **Diseñar con Nova**, espera al visor 3D y prueba vistas, Noche, Medir, Abrir todo y la pestaña Acabados.

---

## 5. Cómo trabajar con Claude Code (Opus supervisa, Sonnet programa)

El repositorio ya trae la configuración:

| Archivo | Para qué sirve |
| --- | --- |
| `CLAUDE.md` | Reglas que Claude lee al empezar: Opus solo supervisa y da órdenes, y Sonnet programa. Incluye las reglas de marca blanca y los comandos. |
| `.claude/settings.json` | Pone **Opus** como modelo de la sesión principal. |
| `.claude/agents/programador.md` | Agente **Sonnet** que implementa los cambios y los tests. |
| `.claude/agents/qa.md` | Agente **Sonnet** que revisa tests, build, marca y la app en móvil, tablet y escritorio. |

### Paso a paso

1. Abre la terminal en la carpeta del proyecto y arranca Claude Code:
   ```bash
   claude
   ```
2. Comprueba que la sesión principal es Opus con `/model` (debe salir Opus; si no, elige Opus). También puedes arrancar con `claude --model opus`.
3. Comprueba que existen los agentes con `/agents`: deben aparecer `programador` y `qa`, los dos con Sonnet.
4. Pide el trabajo a Opus como si fuera tu jefe de proyecto. Por ejemplo:
   > Empieza la fase 2: el chat de ajustes con Nova. Planifícalo, repártelo entre agentes programador (Sonnet) y, cuando terminen, lanza el agente qa. Tú solo supervisa y revisa.
5. Opus planifica, encarga las tareas a los agentes `programador` (en paralelo si son independientes), revisa lo que devuelven, corrige si hace falta y al final lanza `qa`.
6. Cuando todo esté en verde (typecheck, test, build y QA), pídele a Opus que haga commit y push:
   > Haz commit en una rama nueva y súbela.

### Buenas prácticas

- Pide **una funcionalidad cada vez** y deja que Opus la divida en tareas.
- Si ves que Opus empieza a programar él mismo, recuérdaselo: «Recuerda: tú solo supervisas; delega en el agente programador».
- Si quieres forzar un agente concreto: «Usa el agente programador para…» o «Lanza el agente qa».
- Trabaja en ramas (`git checkout -b fase-2-chat`) y fusiona con `main` cuando esté revisado.
- Antes de cerrar el día: `git add -A && git commit -m "…" && git push`.

---

## 6. Estado actual

**Fase 1 terminada:** landing, asistente por pasos con validación y plano en vivo, `/api/design` con progreso, IA en el servidor con corrección automática, modo demostración, visor 3D completo, marca blanca con control en el build, 48 tests, Dockerfile y README.

**Pendiente de comprobar:**

- [ ] Probar con una clave real: calidad de las propuestas, tiempos y coste por diseño (`logs/usage.jsonl`).
- [ ] Construir la imagen Docker (`docker build -t marca-cocinas .`).
- [ ] El planificador de demostración no cumple el triángulo de trabajo en algunas cocinas paralelas, con península y en una L de 400 × 260 (solo afecta al modo demo).

**Antes de publicar:**

- [ ] Marca real en `config/brand.ts` (nombre, logo, colores, dominio, datos fiscales) y `npm run og-image`.
- [ ] Páginas de privacidad, aviso legal y cookies (la app solo enlaza a `/privacidad`, `/aviso-legal` y `/cookies`).
- [ ] Dominio con HTTPS y `.env` de producción (consulta el apartado «Desplegar» del README).

---

## 7. Hoja de ruta: encargos listos para dar a Opus

### Fase 2: chat de ajustes, variantes y planta acotada

1. **Chat de ajustes (`POST /api/refine`)**
   - Panel de chat con Nova en el espacio de trabajo, con límite de caracteres (`LIMIT_CHAT_MAX_CHARS`) y contador.
   - El servidor recibe el diseño actual y el mensaje, la IA devuelve un diseño corregido con la misma herramienta, y se valida y corrige igual que en `/api/design`.
   - Respuestas de Nova filtradas con `api/sanitize.ts`. Si preguntan por la tecnología, Nova responde que es la asistente con IA de la marca.
   - Historial de versiones con «deshacer».
2. **Tres variantes (`POST /api/variants`)**
   - Tres propuestas distintas (por ejemplo, otra distribución u otro reparto de módulos), mostradas como tarjetas con miniatura para elegir.
   - Cuentan como un solo diseño en la cuota, o según decidas.
3. **Planta acotada 2D**
   - Vista en SVG con cotas por tramo y por módulo, huecos, tomas y pasillos. Debe poder imprimirse.

### Fase 3: PDF, despiece, presupuesto y contacto

1. **PDF** con portada de marca, vistas 3D, planta acotada, despiece y el aviso de IA. Nombre del archivo: `brand.fileSlug`.
2. **Despiece** de módulos con medidas, frentes, tiradores y electrodomésticos.
3. **Presupuesto orientativo** por partidas, con precios configurables en `config/`.
4. **«Pedir presupuesto»**: formulario de contacto con consentimiento RGPD, envío por correo o CRM y protección antispam.

---

## 8. Problemas frecuentes

| Problema | Solución |
| --- | --- |
| `npm run build` falla en `check:brand` | Algo del cliente importa código del servidor o menciona al proveedor. El mensaje indica el archivo y el fragmento. |
| `SESSION_SECRET debe tener al menos 32 caracteres` | Estás con `NODE_ENV=production`: pon un secreto largo o usa `development` en local. |
| «Falta AI_API_KEY» al arrancar | En producción hace falta la clave, o pon `AI_DEMO_MODE=true`. |
| Error 429 al generar | Has llegado a los límites de uso. Súbelos en `.env` (`LIMIT_*`) para desarrollo. |
| El visor 3D no aparece | El navegador no tiene WebGL activo. Prueba con Chrome o Edge actualizados. |
| Puerto ocupado | Cambia `PORT` en `.env` (API) o el puerto de Vite en `vite.config.ts`. |

Para todo lo demás (configurar la marca, la clave y desplegar), consulta el **README.md**.
