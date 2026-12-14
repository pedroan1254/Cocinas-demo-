# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Diseñador de la empresa (único usuario de la app).** Cada empresa de cocinas tiene su cuenta (usuario y contraseña) y su propia cuenta de IA. El diseñador crea el proyecto de cada cliente, prepara la cocina antes de la reunión y la enseña en ella. Debe percibir una herramienta profesional, potente y fiable que le ayuda a vender.
- **Cliente final (no usa la app).** Particular que reforma su cocina. Solo ve su cocina en la reunión, en el modo presentación, y recibe la propuesta en PDF. Tiene que ilusionarse y querer comprarla.
- **Administradores internos.** Dan de alta tiendas, les asignan clave de IA y límites, y vigilan el consumo.

## Product Purpose

Diseñar en minutos una cocina a medida a partir de las medidas reales de la estancia (paredes, huecos, tomas), con propuesta de distribución generada por IA, comprobación automática de ergonomía y visualización 3D propia y determinista. Éxito: el cliente final ve una cocina que cabe y le gusta, y la empresa convierte ese diseño en una venta en la reunión (presentación y propuesta en PDF). La app no calcula precios: los pone la empresa.

## Positioning

La propuesta parte de las medidas reales y se valida con reglas de fabricación y ergonomía (anchos estándar, triángulo de trabajo, pasos libres) antes de mostrarse; el render 3D y la planta acotada salen del mismo JSON, no de una imagen generada. Se puede ajustar hablando con la asistente (Nova) o a mano sobre la planta, sin coste de IA.

## Operating Context

- Preparación en la oficina (escritorio) y reunión con el cliente (pantalla grande, portátil o tablet).
- Sin web pública ni landing: la app no se indexa.
- Flujo: acceso del diseñador → proyectos → ficha del cliente → asistente de 4 pasos (estancia, distribución, electrodomésticos, estilo) → espacio de trabajo con visor 3D, planta acotada, chat de ajustes, variantes, editor manual y despiece → modo presentación en la reunión → propuesta en PDF.
- Medidas en centímetros, con la unidad siempre visible. Interfaz en español.

## Capabilities and Constraints

- Marca blanca: una sola marca configurable en `config/brand.ts`; nunca aparece el proveedor de IA en nada visible.
- Asistente con IA llamada Nova, «tu diseñadora de cocinas con IA»; solo trata el diseño de la cocina.
- Aviso obligatorio visible: «Diseños generados con inteligencia artificial. Revisa las medidas con un profesional antes de fabricar.»
- Accesibilidad AA, teclado, `prefers-reduced-motion`, responsive móvil, tablet y escritorio.
- Sin dependencias de terceros en el navegador (CSP `self`); fuentes autoalojadas.
- Proyectos de clientes guardados en el servidor, despiece, modo presentación y propuesta en PDF (fase 3). Sin precios (fase 4).

## Brand Commitments

- Nombre provisional «[MARCA] Cocinas» (placeholder hasta tener la marca real); la asistente se llama Nova.
- Dirección pedida por el propietario (2026-12-14): debe parecer **lo más profesional posible**, una herramienta seria de estudio de interiorismo. Eligió el estilo **«Estudio» claro** (papel blanco roto, grafito y azul tinta). Le gustan la elegancia, los colores suaves y las animaciones discretas.
- Rechazados: el tema oscuro «Piedra y luz» con acento ámbar (parecía **un juego infantil**: botones en cajas de color, cápsulas, visor tipo maqueta con luz naranja) y, antes, el crema con verde apagado, terracota y serif. Tampoco quiere bloques de color ni «cuadraditos».
