---
name: "[MARCA] Cocinas · Estudio"
description: "Estudio de arquitectura de día: papel blanco roto, grafito para el texto y la acción, azul tinta para la selección y las cotas. La cocina se muestra como en una lámina de proyecto, con luz de estudio neutra."
colors:
  paper: "#F4F3F0"
  surface: "#FFFFFF"
  surface-2: "#F0EFEB"
  line: "#E3E1DC"
  line-strong: "#8C8A85"
  ink: "#1C1D1F"
  ink-muted: "#5E615F"
  primary: "#1C1D1F"
  primary-ink: "#FFFFFF"
  accent: "#2F5D8A"
  accent-ink: "#FFFFFF"
  accent-soft: "#E8EEF5"
  signal-danger: "#B3261E"
  signal-danger-soft: "#FBECEA"
  signal-warn: "#8A5A00"
  signal-warn-soft: "#FBF3E2"
  signal-ok: "#1E6B45"
  signal-ok-soft: "#E6F2EB"
  plan-window: "#3C7DB0"
  plan-water: "#2F74B5"
  plan-drain: "#7A7F86"
  plan-extraction: "#A8711A"
  viewer-studio-top: "#F2F1EE"
  viewer-studio-bottom: "#DEDCD7"
  viewer-ambient-bg: "#2A2C30"
typography:
  title-page:
    fontFamily: "Instrument Sans Variable, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Instrument Sans Variable, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.015em"
  subtitle:
    fontFamily: "Instrument Sans Variable, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "Instrument Sans Variable, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Instrument Sans Variable, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.3
rounded:
  sm: "4px"
  md: "6px"
  lg: "10px"
  pill: "999px"
spacing:
  base: "4px"
  gutter: "clamp(16px, 3vw, 28px)"
  tap: "44px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-ink}"
    rounded: "{rounded.md}"
    height: "36px"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    border: "1px solid #D6D4CF"
    rounded: "{rounded.md}"
    height: "36px"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    height: "36px"
  panel:
    backgroundColor: "{colors.surface}"
    border: "1px solid {colors.line}"
    rounded: "{rounded.lg}"
  input:
    backgroundColor: "{colors.surface}"
    border: "1px solid #8C8A85"
    rounded: "{rounded.md}"
    height: "38px"
---

# Design System: Estudio

## 1. Overview

**Creative North Star: «La lámina del proyecto».** La app es la mesa de trabajo de un estudio de interiorismo: papel blanco roto, trazo grafito, cotas en azul tinta y la cocina en el centro, iluminada como en una fotografía de catálogo. Nada compite con la cocina. La interfaz es silenciosa, precisa y adulta; la calidad está en los detalles (alineación, filetes de 1 px, cifras tabulares, transiciones cortas), no en el color.

Sustituye por completo al mundo «Piedra y luz» (grafito oscuro con veta, acento ámbar LED), que el propietario rechazó el 2026-12-14 porque **parecía un juego infantil**: muchos botones en cajas ámbar que competían entre sí, cápsulas por todas partes, un aviso de Nova en tarjeta de color y un visor 3D con aspecto de maqueta (caja flotando en el vacío, luz naranja, suelo repetido, sombras duras). No hay compatibilidad visual que mantener.

Modo: **Operate** en acceso, proyectos, asistente, espacio de trabajo y admin; el **modo presentación** es la única superficie donde la cocina ocupa todo y la interfaz casi desaparece.

**Rasgos clave:**
- Fondo papel `#F4F3F0` liso (sin veta, sin textura, sin degradados decorativos). Paneles blancos con filete de 1 px.
- Jerarquía por tipografía, espacio y filetes, nunca por cajas de color.
- **Un solo botón primario por vista** (grafito sólido). Todo lo demás es secundario (blanco con filete) o silencioso (texto e icono, sin borde).
- El azul tinta marca **selección, foco, enlaces y cotas**. No decora.
- Visor 3D con **luz de estudio neutra** sobre fondo claro degradado y una sombra de contacto suave bajo la estancia.
- Prohibido: ámbar o naranja como acento, fondos oscuros en la interfaz (salvo el modo «Ambiente» del visor), cápsulas de color, tarjetas con fondo de color, emojis, glassmorphism, texto con degradado, sombras duras, rebotes.

## 2. Colors

Estrategia **neutra y clara con dos voces**: grafito para el texto y la acción principal, azul tinta para selección y medida. Las variables viven en `config/brand.ts` (única fuente), se inyectan como `--c-*` y `ui/styles/base.css`/`tokens.css` derivan el resto. Los nombres de variable se mantienen (`--c-bg`, `--c-surface`, `--c-surface-2`, `--c-line`, `--c-line-strong`, `--c-ink`, `--c-ink-muted`, `--c-accent`, `--c-accent-ink`, `--c-accent-soft`, `--c-danger`, `--c-warn`, `--c-ok` y sus `-soft`), y se añaden `--c-primary` y `--c-primary-ink`.

| Rol | Variable | Valor | Uso |
|---|---|---|---|
| Papel | `--c-bg` | `#F4F3F0` | fondo de página |
| Superficie | `--c-surface` | `#FFFFFF` | paneles, diálogos, barras, campos |
| Superficie 2 | `--c-surface-2` | `#F0EFEB` | hover de silenciosos, pista de segmentados, filas alternas |
| Filete | `--c-line` | `#E3E1DC` | separadores y bordes de panel |
| Borde de control | `--c-line-strong` | `#8C8A85` | bordes que deben verse (≥ 3:1 sobre blanco) |
| Tinta | `--c-ink` | `#1C1D1F` | texto principal |
| Tinta secundaria | `--c-ink-muted` | `#5E615F` | texto secundario (≥ 6:1 sobre blanco) |
| Primario | `--c-primary` | `#1C1D1F` | botón primario; texto `#FFFFFF` |
| Acento | `--c-accent` | `#2F5D8A` | selección, foco, enlaces, pestaña activa, cotas; texto encima `#FFFFFF` |
| Acento suave | `--c-accent-soft` | `#E8EEF5` | fondo de elemento seleccionado y de la selección de texto |
| Error | `--c-danger` | `#B3261E` | texto e icono; fondo `#FBECEA` solo en avisos de error |
| Aviso | `--c-warn` | `#8A5A00` | texto e icono; fondo `#FBF3E2` solo en avisos |
| Correcto | `--c-ok` | `#1E6B45` | texto e icono; fondo `#E6F2EB` |

Planta en pantalla: hueco `#3C7DB0`, agua `#2F74B5`, desagüe `#7A7F86`, humos `#A8711A`. Visor: estudio de `#F2F1EE` (arriba) a `#DEDCD7` (abajo); ambiente `#2A2C30`.

**Reglas**
- Todo texto ≥ 4,5:1; bordes de control ≥ 3:1. El acento azul sobre blanco ≈ 6,9:1.
- Los colores funcionales van en el **icono y el texto**; el fondo suave solo en un aviso que lo necesite, nunca en tarjetas normales.
- `theme-color` y `color-scheme: light`.

## 3. Typography

**Una sola familia: Instrument Sans Variable** (autoalojada, ya en el proyecto). Se retira Geologica: una segunda voz display hacía la interfaz más llamativa de lo necesario. Pesos 400 (texto), 500 (etiquetas y botones), 600 (títulos). Sin mayúsculas sostenidas salvo siglas; sin etiquetas «eyebrow» sobre los títulos.

| Token | Valor | Uso |
|---|---|---|
| `--fs-xs` | 0,8125 rem | etiquetas, pies, avisos, chips |
| `--fs-sm` | 0,875 rem | controles densos, tablas, panel lateral |
| `--fs-base` | 0,9375 rem | lectura y controles |
| `--fs-md` | 1 rem | subtítulos de sección (600) |
| `--fs-lg` | 1,25 rem | título de vista y de diálogo (600, −0,015 em) |
| `--fs-xl` | 1,75 rem | título de página: «Proyectos», acceso (600, −0,02 em) |

Cifras tabulares (`tabular-nums lining-nums`) en medidas, cotas, contadores, fechas y cuotas. Medida de lectura 60–72 ch.

## 4. Layout

- Barra superior de 56 px, blanca, con filete inferior. Marca a la izquierda, navegación de texto, cuenta a la derecha.
- Contenido con gutter `clamp(16px, 3vw, 28px)` y ancho máximo 1200 px en listas y formularios.
- Ritmo en múltiplos de 4 px: 4/8/12/16/24/32/48. Más aire encima de un título que debajo.
- **Espacio de trabajo:** cabecera de proyecto compacta (título 1,25 rem, meta en una línea gris), visor a la izquierda y panel lateral blanco de 380 px a la derecha (≥ 1000 px); apilado por debajo.
- Objetivos táctiles de 44 px en `pointer: coarse`; 36 px en escritorio.

## 5. Elevation & Depth

Casi plano. La profundidad se dice con **filete + sombra muy suave**:
- `--shadow-sm`: `0 1px 2px rgb(16 18 20 / .05)` (barras, campos con foco).
- `--shadow`: `0 1px 2px rgb(16 18 20 / .04), 0 8px 24px -12px rgb(16 18 20 / .10)` (paneles flotantes, barra del visor).
- `--shadow-lg`: `0 2px 4px rgb(16 18 20 / .04), 0 24px 48px -16px rgb(16 18 20 / .18)` (diálogos, menús).
- Velo de diálogo `rgb(20 22 25 / .38)`. Nada de `backdrop-filter`, nada de halos de color.

## 6. Shapes

Radios pequeños y arquitectónicos: 4 px (chips, casillas), 6 px (botones, campos), 10 px (paneles, diálogos, visor). **Muestras de acabado circulares** (28–32 px) con anillo de 1 px; nada de cuadraditos de color. Avatares circulares. Cotas y remates en trazo de 1 px.

## 7. Components

### Botones
- **Primario**: grafito sólido, texto blanco 500, 36 px, radio 6 px; hover aclara al `#33363A`; `:active` sin desplazamiento, solo oscurece. **Uno por vista.**
- **Secundario** (`btn--ghost`): blanco, borde `#D6D4CF`, texto tinta; hover fondo `--c-surface-2` y borde `--c-line-strong`.
- **Silencioso** (`btn--quiet`): sin borde ni fondo, icono 16 px + texto; hover `--c-surface-2`. Para acciones de barra (Variantes, Otra propuesta, Editar muebles, deshacer/rehacer, acciones de fila).
- `btn--soft` desaparece: sus usos pasan a secundario o silencioso.
- Iconos de 16 px, trazo 1,5 px, color `currentColor`; nunca iconos dentro de una caja de color.

### Pestañas y segmentados
- **Pestañas** de texto (500) con subrayado de 2 px en azul tinta en la activa; inactivas en tinta secundaria. Sin cápsulas ni cajas.
- **Segmentado** (3D/Planta, Perspectiva/Frontal/Cenital, Estudio/Ambiente): pista `--c-surface-2` con radio 6 px y el elegido en blanco con `--shadow-sm`. Texto 500 tamaño `sm`.

### Campos y selección
- Campo blanco, borde `--c-line-strong` (`#8C8A85`, ≥ 3:1 sobre blanco), radio 6 px, 38 px; foco = borde acento + anillo `0 0 0 3px rgb(47 93 138 / .18)`. Unidad (`cm`) visible como sufijo gris.
- **Opciones** (tipo de puerta, tirador, distribución): lista de filas o segmentado; la elegida con borde acento de 1 px y fondo `--c-accent-soft`, o con un indicador de radio. Nada de rejillas de cajas que parecen fichas de juego.
- **Muestras de acabado**: círculos con el color real y anillo `rgb(0 0 0 / .12)`; la elegida con anillo de 2 px en acento separado 2 px. Nombre del acabado elegido en texto al lado del título.

### Estado y avisos
- **Estado del proyecto** (Borrador, Presentado…): punto de 6 px + texto, sin cápsula de color.
- **Avisos de reglas**: lista con icono funcional pequeño y texto; el contenedor es blanco con filete. Solo un error bloqueante lleva fondo `-soft`. Sin bordes laterales de color.
- **Toasts**: blancos con filete y `--shadow-lg`, icono funcional, abajo a la derecha (abajo en móvil).

### Nova
Mensajes como texto, no tarjetas de color: cabecera «Nova · Diseñadora con IA» en tinta secundaria con un monograma circular de filete fino; burbujas del diseñador en `--c-surface-2`, de Nova sin fondo. Sugerencias como botones silenciosos con filete.

### Espacio de trabajo
- Cabecera: título del proyecto, meta gris en una línea, y a la derecha **Presentar** (primario), **Exportar** (secundario con menú), y **Variantes**, **Otra propuesta**, deshacer/rehacer como silenciosos. Cuota de diseños en texto pequeño gris.
- Visor en un panel blanco de radio 10 px; barra de cámara flotante blanca con filete y `--shadow`, botones silenciosos con icono y etiqueta pequeña; el elegido con fondo `--c-accent-soft` y texto acento.
- Panel lateral blanco, pestañas de texto, secciones separadas por filetes.

### Planta acotada
Lámina blanca: muros en tinta, módulos en trazo gris, **cotas en azul tinta**, símbolos con los colores de planta. Impresión en blanco y negro como hasta ahora.

### Visor 3D
- **Modo por defecto «Estudio»**: fondo degradado vertical `#F2F1EE` → `#DEDCD7`; hemisférica neutra, luz principal blanca neutra (≈ 5500 K) alta y lateral con sombras suaves (PCF suave, radio amplio), relleno suave, entorno neutro; tonemapping ACES, exposición ≈ 1. **Sombra de contacto** suave bajo la estancia (plano que solo recibe sombra o degradado radial) para que no flote en el vacío.
- Paredes en blanco roto mate (`#ECEAE6`), techo nunca visible. Texturas de suelo a escala real (lamas ≈ 18–22 cm × 120–180 cm, piezas de 60 cm), sin repeticiones evidentes ni saturación excesiva.
- Modo **«Ambiente»** (antes «Noche»): fondo `#2A2C30`, luz general baja y neutra, LED bajo muebles en blanco cálido suave (≈ 3000 K, sin naranja), sin bañar paredes de naranja.
- La geometría de la cocina no cambia. Comprobar frentes blancos, madera y negros en ambos modos.

### Modo presentación
Fondo del visor a sangre; título del proyecto arriba a la izquierda en tinta sobre el fondo claro; controles en una barra blanca flotante con filete y sombra suave. En «Ambiente» la barra sigue blanca.

### Aviso de IA
Texto `xs` en tinta secundaria con un icono de información de trazo; visible en el asistente, el espacio de trabajo, la presentación y el PDF.

### Superficies del navegador
`::selection` en `--c-accent-soft` con texto tinta; `caret-color` acento; barras de desplazamiento finas grises (`scrollbar-color: #C9C7C2 transparent`); anillo de foco `0 0 0 2px #fff, 0 0 0 4px var(--c-accent)`.

### Movimiento
Un solo momento con autoría: **la cocina aparece** en el visor con un fundido de 420 ms y una leve subida de 8 px (`cubic-bezier(.16,1,.3,1)`), y la cámara llega a su posición con la misma curva. El resto, transiciones de 120–180 ms en color, sombra y opacidad (cambio de pestaña con fundido cruzado). Sin rebotes, sin escalados de botones, sin animaciones en bucle. Con `prefers-reduced-motion`, todo instantáneo.

## 8. Do's and Don'ts

**Hacer**
- Un primario por vista; el resto secundario o silencioso.
- Separar con espacio y filetes de 1 px antes que con cajas.
- Azul tinta solo para selección, foco, enlaces, pestaña activa y cotas.
- Unidad `cm` siempre visible y cifras tabulares.
- Medir contraste sobre la captura real.

**No hacer**
- No usar ámbar, naranja ni colores saturados como acento.
- No poner fondos de color en tarjetas, mensajes de Nova ni estados.
- No usar rejillas de cajas para opciones ni cuadraditos de color para acabados.
- No fondos oscuros en la interfaz, veta de piedra ni texturas decorativas.
- No sombras duras, halos, vidrio, degradados en texto, rebotes ni emojis.
- No tocar la geometría del visor; solo luz, fondo, materiales y exposición.
- No mostrar el proveedor de IA ni nombres de modelos (marca blanca).
