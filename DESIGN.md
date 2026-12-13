---
name: "[MARCA] Cocinas · Piedra y luz"
description: "Showroom de cocinas de noche: piedra sinterizada grafito, canto pulido en las superficies y una única luz LED cálida (ámbar champán) para la acción, el foco y las cotas."
colors:
  stone-bg: "#131416"
  stone-surface: "#1C1D20"
  stone-surface-2: "#25272B"
  stone-line: "#34363B"
  stone-line-strong: "#70757C"
  light-ink: "#F4F1EA"
  steel-ink-muted: "#A3A7AD"
  led-accent: "#EBBB74"
  led-accent-ink: "#1B1409"
  led-accent-soft: "#2B2418"
  led-highlight: "#F2C887"
  signal-danger: "#FF9C8D"
  signal-warn: "#F0B24E"
  signal-ok: "#86D6A4"
  plan-window: "#6FB0D6"
  plan-water: "#5AA6E0"
  plan-drain: "#9AA1AB"
  plan-extraction: "#E0A63D"
  viewer-showroom-bg: "#16171A"
  viewer-day-bg: "#3A3F47"
typography:
  display:
    fontFamily: "Geologica Variable, Instrument Sans Variable, system-ui, sans-serif"
    fontSize: "clamp(2.6rem, 1.2rem + 4.9vw, 4.6rem)"
    fontWeight: 420
    lineHeight: 1.02
    letterSpacing: "-0.04em"
  headline:
    fontFamily: "Geologica Variable, system-ui, sans-serif"
    fontSize: "clamp(1.73rem, 1.25rem + 1.9vw, 2.49rem)"
    fontWeight: 450
    lineHeight: 1.08
    letterSpacing: "-0.03em"
  title:
    fontFamily: "Geologica Variable, system-ui, sans-serif"
    fontSize: "1.44rem"
    fontWeight: 450
    lineHeight: 1.1
    letterSpacing: "-0.02em"
  body:
    fontFamily: "Instrument Sans Variable, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "Instrument Sans Variable, system-ui, sans-serif"
    fontSize: "0.8333rem"
    fontWeight: 600
    lineHeight: 1.3
rounded:
  sm: "6px"
  md: "10px"
  lg: "14px"
spacing:
  gutter: "clamp(16px, 4vw, 32px)"
  section: "clamp(56px, 8vw, 104px)"
  tap: "44px"
components:
  button-primary:
    backgroundColor: "{colors.led-accent}"
    textColor: "{colors.led-accent-ink}"
    rounded: "{rounded.md}"
    padding: "0.6em 1.15em"
    height: "44px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.light-ink}"
    rounded: "{rounded.md}"
    padding: "0.6em 1.15em"
    height: "44px"
  card:
    backgroundColor: "{colors.stone-surface}"
    textColor: "{colors.light-ink}"
    rounded: "{rounded.lg}"
    padding: "clamp(20px, 3.5vw, 36px)"
  input:
    backgroundColor: "#17181B"
    textColor: "{colors.light-ink}"
    rounded: "{rounded.md}"
    padding: "10px 12px"
    height: "46px"
  chat-bubble-nova:
    backgroundColor: "{colors.stone-surface-2}"
    textColor: "{colors.light-ink}"
    rounded: "18px"
    padding: "10px 14px"
---

# Design System: Piedra y luz

## 1. Overview

**Creative North Star: «El showroom de noche».** La cocina a medida se presenta como en un showroom a puerta cerrada: el producto iluminado sobre piedra oscura, nada más compite con él. Todo lo demás (superficies, texto, controles) es piedra grafito y luz blanca cálida; la **única** cosa con saturación es la luz LED ámbar champán (~3000 K), y se gasta en cuatro sitios: la acción principal, el foco de teclado, las líneas de luz y los datos destacados (cotas y cifras de dominio).

El mundo sustituye al anterior (crema, verde apagado, terracota y serif) por completo; no hay compatibilidad visual que mantener. Sigue siendo un producto B2B2C de uso en tienda: la landing persuade (Persuade), el asistente y el espacio de trabajo operan (Operate) con el mismo lenguaje pero más contención: menos brillo, más densidad.

**Rasgos clave:**
- Fondo de piedra sinterizada grafito, no negro puro, con una veta procedural muy tenue.
- Superficies un punto más claras, con **canto pulido**: un filo de 1 px más claro en el borde superior.
- Las **líneas de luz** sustituyen a bordes y separadores importantes (cabecera, secciones, tarjeta activa, pestaña activa, foco).
- El visor 3D es la pieza estrella: la cocina real, encendida (LED bajo muebles, colgantes, foco cálido), sobre grafito.
- Prohibido: glassmorphism, degradados morados, neón chillón, texto con degradado, serif.

## 2. Colors

Estrategia **contenida y oscura con un único acento de luz**. Las variables viven en `config/brand.ts` (única fuente), se inyectan en `<head>` como `--c-*` y `ui/styles/base.css` deriva el resto (`--c-surface-2`, `--c-line-strong`, `--c-ok`, `--c-warn`, `--c-focus`, `--c-accent-rgb`).

### Primary
- **LED ámbar champán** (`--c-accent`, `#EBBB74`): CTA, foco, enlaces, línea de luz, chip activo, cotas (`--c-highlight #F2C887`). Sobre él, tinta `#1B1409` (`--c-accent-ink`, ≈ 11:1).

### Neutral
- **Piedra** (`--c-bg #131416`): fondo de página. **Superficie** (`--c-surface #1C1D20`) y **superficie 2** (`--c-surface-2 #25272B`): tarjetas, paneles, burbujas de Nova.
- **Canto** (`--c-line #34363B`): hairline decorativa; **borde de control** (`--c-line-strong #70757C`, ≥ 3:1 sobre superficie).
- **Luz blanca** (`--c-ink #F4F1EA`, ≈ 16:1 sobre piedra) y **gris acero** (`--c-ink-muted #A3A7AD`, ≈ 7:1 sobre piedra, ≥ 6:1 sobre superficie 2).

### Funcionales
- Error `#FF9C8D`, aviso `#F0B24E`, correcto `#86D6A4`: texto legible sobre oscuro; los fondos son su mezcla al 13–14 % con la superficie (`--c-danger-soft`, `--c-warn-soft`, `--c-ok-soft`).
- Planta (solo pantalla): hueco `#6FB0D6`, agua `#5AA6E0`, desagüe `#9AA1AB`, humos `#E0A63D`.
- Visor: fondo showroom `#16171A`, luz de día `#3A3F47`; ver §6.

### Reglas
- **Una sola voz de color.** El ámbar nunca decora; si algo no es acción, foco, luz o dato destacado, no lleva ámbar.
- Todo texto ≥ 4,5:1 (3:1 en tamaño grande) y todo borde de control ≥ 3:1. Medido sobre captura con el texto oculto, no solo con axe (axe no resuelve fondos con pseudoelementos).
- Muestras de acabado: color real + canto claro de 1 px (`rgb(255 255 255 / .24)`) para que los frentes negros no desaparezcan.

## 3. Typography

**Titulares: Geologica Variable** (fontsource, autoalojada). Sans amplia y nítida con aire de diseño industrial y arquitectura contemporánea; peso 420–450 y tracking negativo controlado (−0,04 em en display, −0,03 em en titulares, −0,02 em en títulos). Elegida frente a Familjen, Schibsted, Hanken, Onest o Golos por su anchura generosa y su geometría limpia: a tamaño grande se lee como rotulación de despacho de arquitectura, no como tecnología genérica. **UI y medidas: Instrument Sans Variable**, sans de trabajo muy legible en 13–16 px.

**Cifras tabulares** (`font-variant-numeric: tabular-nums lining-nums`) en medidas, cotas, contadores y cuotas (`.num`, `input[type=number]`, `.figure__num`).

### Escala (7 tokens, razón 1,2, anclada en 16 px)
| Token | Valor | Uso |
|---|---|---|
| `--fs-xs` | 0,8333 rem | etiquetas, pies, avisos (mínimo de interfaz) |
| `--fs-base` | 1 rem | lectura y controles (la lectura nunca baja de 16 px) |
| `--fs-md` | 1,2 rem | entradillas, nombre de marca |
| `--fs-lg` | 1,44 rem | títulos de paso, cotas del héroe |
| `--fs-xl` | clamp 1,73–2,49 rem | títulos de sección |
| `--fs-2xl` | clamp 2,49–3,58 rem | cifras de dominio |
| `--fs-display` | clamp 2,6–4,6 rem | titular del héroe |

Cuerpo a 65–75 ch (`max-width` 46–68 ch). Titulares con `text-wrap: balance`.

## 4. Layout

Contenedor de 1180 px, gutter fluido `clamp(16px, 4vw, 32px)`, secciones con `clamp(56px, 8vw, 104px)` de aire vertical (más arriba que abajo del título). Cabecera sticky de 64 px. Objetivos táctiles de 44 px en dispositivos táctiles. CLS ≈ 0 en carga y en el asistente (las fuentes se precargan; los huecos reservan su altura).

**Héroe (≥ 940 px):** rejilla de dos zonas; a la derecha la escena 3D real (`kitchen-3d.webp`, 1600×1200, 70 KB, con `srcset` a 800 px) ocupa ~72 % del ancho y emerge de la piedra con una máscara degradada; a la izquierda titular, entradilla, CTA «Diseña tu cocina», fila de confianza y tres **cotas** (línea de medida con remates sobre cada cifra). La burbuja de Nova flota abajo a la derecha de la escena. En móvil y tablet vertical el texto va primero y la escena debajo.

**Asistente:** panel único con paso a paso, pie fijo opaco y plano en vivo lateral. **Espacio de trabajo:** visor + panel de 380 px (≥ 1000 px) o apilado.

## 5. Elevation & Depth

La profundidad se dice con **canto y sombra proyectada**, no con halos ni vidrio.
- Canto pulido: `border-top-color: var(--c-edge)` (`rgb(255 244 224 / .16)`) y `inset 0 1px 0 rgb(255 244 224 / .09)` en tarjetas, paneles, burbujas y barras.
- Sombras negras con desplazamiento y desenfoque: `--shadow-sm 0 2px 4px`, `--shadow 0 18px 36px -18px / 0 2px 6px`, `--shadow-lg 0 34px 64px -24px`.
- Campos hundidos: interior más oscuro que la superficie y `inset 0 2px 4px rgb(0 0 0 / .35)`.
- **Nada de `backdrop-filter`.** Los diálogos usan un velo `rgb(6 6 8 / .72–.78)`.

## 6. Shapes

Radios contenidos y arquitectónicos: 6 px (chips pequeños), 10 px (botones, campos, tarjetas de elección), 14 px (paneles y diálogos). Burbujas de chat 18 px con la esquina de la cola a 6 px. Avatares y puntos de confianza, circulares. Las cotas y los remates son trazos de 1 px.

## 7. Components

### Luz como material
- **Línea de luz de sección** (gesto firma): cada `.section` y el pie encienden un filo ámbar de 1 px en su borde superior, de izquierda a derecha (1,5 s, `--ease-out`), **una sola vez** al entrar en vista (`IntersectionObserver` en `main.ts`, clase `is-lit`). Con `prefers-reduced-motion` aparece ya encendida.
- **Filo bajo la cabecera** al hacer scroll (`.site-header.is-scrolled::after`) y **subrayado de luz** que crece en los enlaces de navegación.
- **Tira de luz del héroe**: una banda de luz recorre la escena una vez al cargar (2,2 s, solo `transform`/`opacity`, `mix-blend-mode: screen`) y se enciende el filo al pie del héroe.
- **Foco de teclado**: halo `0 0 0 2px bg, 0 0 0 4px acento, 0 0 18px 3px acento/.32`.

### Botones
- **Primario = perfil LED encendido**: fondo ámbar, filo claro superior (`inset 0 1px 0 rgb(255 255 255 / .5)`), brillo contenido `0 10px 24px -12px acento/.65`; al hover aclara y gana brillo. Tinta oscura.
- **Fantasma**: borde `--c-line-strong`, al hover borde ámbar y fondo superficie 2. **Suave** (`btn--soft`): ámbar sobre `accent-soft` con borde ámbar al 28 %.
- Altura 44 px (40 px `sm`, 52 px `lg`), radio 10 px, `:active` baja 1 px.

### Campos y selección
- Campo hundido con borde `line-strong`; foco = borde ámbar + halo cálido. Unidad (`cm`) siempre visible en el sufijo, cifras tabulares.
- **Muestras de acabado**: cuadrado con el color real, canto claro y sombra; la elegida lleva anillo ámbar.
- **Tarjetas de distribución**: grafito con borde fino; la activa enciende el **canto ámbar** y un fondo `accent-soft`.
- Stepper: el paso activo es una píldora ámbar con número oscuro; los hechos, `accent-soft`.

### Chat con Nova
Burbujas de Nova en grafito (superficie 2 + canto); las del cliente con un tono de luz tenue (ámbar al 20 % sobre superficie 2, borde ámbar al 42 %, texto blanco). Chips de sugerencias ámbar suave; campo hundido.

### Espacio de trabajo
Visor con marco grafito y barra de herramientas (superficie + canto), tabs con filo ámbar inferior en la activa, resumen con cifras tabulares, avisos con fondo funcional al 14 %. Editor: inspector, chips de estado (ok/aviso/error) y botones peligrosos usan los funcionales sobre su fondo suave.

### Planta acotada
En pantalla es un **plano oscuro con trazos claros**: muros en blanco cálido, módulos y símbolos en línea clara, cotas y tiradores en ámbar, huecos/agua/desagüe/humos con los colores funcionales del plano. **En impresión vuelve a blanco y negro** (`@media print`: papel blanco, tinta negra, grises; `html` sin fondo ni veta; leyenda y rótulos en negro).

### Visor 3D (reglas)
- Modo por defecto **«Showroom»**: fondo grafito `#16171A`, paredes bajadas a un greige de piedra (`#6F6B66`), foco cálido direccional (≈ 1,15) con sombra, relleno hemisférico mínimo (0,06), entorno al 15 %, LED bajo muebles y colgantes encendidos, luz general de techo contenida (≤ 3,2). Exposición ≈ 1,10.
- Modo **«Luz de día»** (botón con `aria-pressed`): fondo `#3A3F47`, sol neutro (≈ 2,1), relleno y entorno altos, LED apagados.
- La transición es una interpolación continua (instantánea con movimiento reducido). La geometría no cambia nunca. Comprobar siempre frentes blancos, madera y negros en ambos modos.

### Aviso de IA
Línea `ai-notice` visible bajo el asistente, en el espacio de trabajo y en el pie, en gris acero ≥ 4,5:1 con icono ámbar.

## 8. Do's and Don'ts

**Hacer**
- Usar el ámbar solo para acción, foco, luz y datos destacados.
- Marcar la jerarquía con canto, línea de luz y escala tipográfica, no con color.
- Mostrar siempre la unidad (`cm`) y usar cifras tabulares en medidas.
- Dar a cada superficie su canto superior claro; a cada campo, interior más oscuro.
- Medir el contraste sobre la captura real (texto oculto) y revisar frentes negros sobre fondo oscuro.
- Mantener `prefers-reduced-motion`: sin tira de luz, con las líneas ya encendidas.

**No hacer**
- No volver al crema, al verde apagado ni al terracota; no usar serif ni cursiva display.
- No usar `backdrop-filter`, vidrio, neón con halo de color de relleno ni degradados morados.
- No texto con degradado; el énfasis del titular es color ámbar plano.
- No bordes laterales de acento > 1 px en tarjetas o alertas.
- No tocar la geometría del visor para «mejorar» la imagen; solo iluminación, fondo y exposición.
- No poner nombres de proveedor de IA ni de modelos en nada visible (marca blanca).
