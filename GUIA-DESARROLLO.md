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

- En desarrollo cambia `NODE_ENV=production` por `NODE_ENV=development`, o bórralo.
- Pon `ADMIN_BOOTSTRAP_EMAIL` y `ADMIN_BOOTSTRAP_PASSWORD` (10 caracteres o más) para que se cree el primer admin al arrancar.
- **Modo demostración (sin coste):** las tiendas sin clave de IA usan un planificador por reglas (activo por defecto fuera de producción). Es lo ideal para trabajar en la interfaz y en el visor 3D.
- **Con IA real:** la clave ya no va en `.env`. Se guarda por tienda desde el panel `/admin` (ficha de la tienda → «Cuenta de IA»), cifrada con `DATA_ENCRYPTION_KEY`. `AI_MODEL=claude-sonnet-5-5` es el modelo por defecto.
- En producción hacen falta `SESSION_SECRET` (32 caracteres o más) y `DATA_ENCRYPTION_KEY` (64 hex). Genera cada uno con:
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
npm test           # debe decir: Tests 270 passed (o más)
npm run build      # debe terminar con: [check:brand] ✓ ... sin referencias al proveedor
```

Prueba en el navegador: entra en `/admin` con el admin, crea una empresa y apunta su contraseña. Abre la app (se abre en la pantalla de acceso), entra con la empresa (te pedirá una contraseña nueva), pulsa **Nuevo proyecto**, rellena la ficha del cliente, completa los 4 pasos y pulsa **Diseñar con Nova**. Prueba las cámaras, Luz de día, Medir, Abrir todo, Editar muebles, Ajustar con Nova, Variantes, las pestañas Acabados y Presupuesto, **Presentar** (modo reunión) y Exportar (PDF para el cliente, JSON, imagen y plano). Vuelve a **Proyectos** y comprueba que el proyecto aparece con su total.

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

**Orientación:** herramienta interna para el diseñador de la empresa. No hay web pública ni landing: la app se abre en el acceso y, después, en los proyectos. El diseñador prepara la cocina y se la enseña al cliente en una reunión.

**Fase 3 terminada:** proyectos de clientes en el servidor (`/api/projects`, ficha con confirmación de privacidad, estados, buscador, duplicar, guardado automático), presupuesto orientativo y despiece (`quote/`, precios en `config/pricing.ts`, pestaña «Presupuesto»), modo presentación para la reunión, propuesta en PDF (`ui/pdf/`, jsPDF cargado bajo demanda) y exportación JSON. El admin solo ve recuentos de proyectos, nunca datos de clientes.

**Fase 4 (en curso, rama `fase-4`):** precios por empresa editables en `/admin` (ficha de la empresa → «Precios»; se guardan solo los valores cambiados en `tenants.pricing_json`, migración 3, y el resto sale de `config/pricing.ts`). El planificador de demostración hace una búsqueda ampliada para cumplir el triángulo de trabajo. 373 tests.

**Tema «Piedra y luz»:** showroom oscuro con piedra veteada y acento ámbar LED en la app y el panel. Sistema visual en `DESIGN.md` y tokens comunes en `ui/styles/tokens.css`.

**Multi-tienda terminado:** acceso por tienda (cabecera «Acceder», cambio obligatorio de contraseña, menú de cuenta), clave de IA por tienda cifrada, cuotas y presupuesto por tienda, panel `/admin` con tiendas, consumo y actividad.

**Editor manual terminado:** mover, cambiar, redimensionar, añadir y quitar muebles sobre la planta, con reglas en vivo en el navegador, selección desde el 3D y deshacer/rehacer. Los avisos se leen en lenguaje del cliente y tienen «Pedir a Nova que lo arregle».

**Fase 2 terminada:** chat «Ajustar con Nova» (`/api/refine`, solo diseño de cocinas, respuestas siempre mediante herramientas y decididas por el servidor), tres variantes (`/api/variants`) con miniaturas, planta acotada (`ui/components/floorPlan.ts`) imprimible y en SVG, deshacer y rehacer, y persistencia del chat. Más de 100 tests.

**Fase 1 terminada:** landing, asistente por pasos con validación y plano en vivo, `/api/design` con progreso, IA en el servidor con corrección automática, modo demostración, visor 3D completo, marca blanca con control en el build, 48 tests, Dockerfile y README.

**Pendiente de comprobar:**

- [ ] Probar con una clave real: calidad de las propuestas, tiempos y coste por diseño (`logs/usage.jsonl`).
- [ ] Construir la imagen Docker (`docker build -t marca-cocinas .`).
- [ ] Modo demo (solo afecta a la demostración): el triángulo de trabajo sigue sin cumplirse con la ventana centrada en la pared del fregadero en una L de 360 × 260 y en penínsulas de 450 × 300, 500 × 320 y 500 × 350 (marcados con `it.skip` en `tests/demo-planner.test.ts`), y con la toma de agua en una pared corta en paralelas de 400 cm o más entre paredes. Arreglarlo exige cambiar reglas (placa en la península o frigorífico fuera del extremo).

**Antes de publicar:**

- [ ] Marca real en `config/brand.ts` (nombre, logo, colores, datos fiscales y de contacto, que salen en el PDF).
- [ ] Precios reales revisados con la empresa: los comunes en `config/pricing.ts` y los propios de cada empresa en `/admin` → «Precios». Los muebles (fijo y €/cm) y los huecos de encimera aún no se editan en el panel.
- [ ] Política de privacidad real en `brand.legal.privacyUrl` (se enlaza en la ficha del cliente).
- [ ] Dominio con HTTPS y `.env` de producción (consulta el apartado «Desplegar» del README).

---

## 7. Hoja de ruta: encargos listos para dar a Opus

### Ideas para después de la fase 3

1. ~~**Precios por empresa**~~ (hecho en la fase 4). Queda poder editar también los precios de los muebles y de los huecos de encimera.
2. **Varios diseñadores por empresa**, cada uno con su usuario, y proyectos compartidos dentro de la empresa.
3. **Enviar la propuesta** al cliente desde la app (correo con el PDF adjunto) y registro de cuándo se presentó.

---

## 8. Problemas frecuentes

| Problema | Solución |
| --- | --- |
| `npm run build` falla en `check:brand` | Algo del cliente importa código del servidor o menciona al proveedor. El mensaje indica el archivo y el fragmento. |
| `SESSION_SECRET debe tener al menos 32 caracteres` | Estás con `NODE_ENV=production`: pon un secreto largo o usa `development` en local. |
| «Tu tienda todavía no tiene el diseñador activado» | La tienda no tiene clave de IA y el modo demostración está apagado (producción). Añade la clave en `/admin` o pon `AI_DEMO_MODE=true`. |
| Al arrancar falta `DATA_ENCRYPTION_KEY` | En producción es obligatoria: 64 caracteres hex. |
| «Inicia sesión para diseñar tu cocina» | Hay que entrar como tienda con «Acceder». |
| Error 429 al generar | Has llegado a los límites de uso. Súbelos en `.env` (`LIMIT_*`) para desarrollo. |
| El visor 3D no aparece | El navegador no tiene WebGL activo. Prueba con Chrome o Edge actualizados. |
| Puerto ocupado | Cambia `PORT` en `.env` (API) o el puerto de Vite en `vite.config.ts`. |

Para todo lo demás (configurar la marca, la clave y desplegar), consulta el **README.md**.
