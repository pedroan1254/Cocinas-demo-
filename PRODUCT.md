# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Tiendas de cocinas (clientes de pago).** Cada tienda tiene su cuenta (usuario y contraseña) y su propia cuenta de IA. Sus comerciales usan la app para diseñar cocinas con sus clientes, en la tienda o enviándoles el resultado. Deben percibir una herramienta profesional, potente y fiable que les ayuda a vender.
- **Cliente final de la tienda.** Particular que reforma su cocina. Introduce o revisa las medidas reales de su estancia y ve su cocina en 3D. Tiene que ilusionarse y querer comprarla.
- **Administradores internos.** Dan de alta tiendas, les asignan clave de IA y límites, y vigilan el consumo.

## Product Purpose

Diseñar en minutos una cocina a medida a partir de las medidas reales de la estancia (paredes, huecos, tomas), con propuesta de distribución generada por IA, comprobación automática de ergonomía y visualización 3D propia y determinista. Éxito: el cliente final ve una cocina que cabe y le gusta, y la tienda convierte ese diseño en una venta (presupuesto, fase 3).

## Positioning

La propuesta parte de las medidas reales y se valida con reglas de fabricación y ergonomía (anchos estándar, triángulo de trabajo, pasos libres) antes de mostrarse; el render 3D y la planta acotada salen del mismo JSON, no de una imagen generada. Se puede ajustar hablando con la asistente (Nova) o a mano sobre la planta, sin coste de IA.

## Operating Context

- Uso en tienda (escritorio o tablet junto al comercial) y en casa (móvil o portátil).
- Flujo: landing pública → inicio de sesión de la tienda → asistente de 4 pasos (estancia, distribución, electrodomésticos, estilo) → espacio de trabajo con visor 3D, planta acotada, chat de ajustes, variantes y editor manual.
- Medidas en centímetros, con la unidad siempre visible. Interfaz en español.

## Capabilities and Constraints

- Marca blanca: una sola marca configurable en `config/brand.ts`; nunca aparece el proveedor de IA en nada visible.
- Asistente con IA llamada Nova, «tu diseñadora de cocinas con IA»; solo trata el diseño de la cocina.
- Aviso obligatorio visible: «Diseños generados con inteligencia artificial. Revisa las medidas con un profesional antes de fabricar.»
- Accesibilidad AA, teclado, `prefers-reduced-motion`, responsive móvil, tablet y escritorio.
- Sin dependencias de terceros en el navegador (CSP `self`); fuentes autoalojadas.
- Pendiente (fase 3): PDF, despiece, presupuesto y contacto.

## Brand Commitments

- Nombre provisional «[MARCA] Cocinas» (placeholder hasta tener la marca real); la asistente se llama Nova.
- Dirección pedida por el propietario: debe sentirse como un **showroom de cocinas de lujo**, **con energía** (no apagada), **premium** y **tecnológica**. El aspecto anterior (crema, verde apagado, terracota, serif display) se considera apagado, poco premium y poco tecnológico: no repetirlo.
