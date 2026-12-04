# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Vendedores de ecommerce y dropshipping en Perú (confirmado por el dueño, 2026-10-21). Buscan un
producto que ya se vende, calculan si les deja margen y lo lanzan con marca propia, anuncios, video y
landing. Trabajan solos o con un equipo chico, en soles, y comparan contra contratar a un diseñador o
una agencia.

## Product Purpose

Legacy Brand es un hub de herramientas de marketing con IA. Un mismo producto (la **ficha**) pasa por
seis herramientas: encontrarlo, calcular su rentabilidad, crearle la marca, generar anuncios, rehacer
un video que ya vende y armar su landing de conversión. El éxito es que el usuario lance un producto
rentable sin volver a escribir sus datos en cada paso.

## Positioning

- La ficha del producto es la que viaja entre herramientas: nombre, precio, beneficios, foto y datos
  de confianza se escriben una vez.
- El buscador solo muestra productos que cumplen tres reglas: ≥40 anuncios activos, ≥10 días
  corriendo y NO pautado en Perú.
- El video se renderiza con la propia key de KIE del usuario (no gasta créditos del plan).

## Operating Context

Herramientas, en el orden del menú: Buscador de productos, Calculadora de costos (Investigar);
Branding, Anuncios, Video ads, Landing pages (Crear). Cada imagen generada cuesta 1 crédito (también
cada cambio); video y calculadora no gastan créditos. Moneda en soles con `S/`.

## Capabilities and Constraints

- Planes (fuente: `packages/shared/plans.ts`): Legacy Start $29.90/mes (10 productos por rango, 30
  créditos), Legacy Scale $69.90/mes (20 productos, 100 créditos), Legacy Empire $89.90/mes (50
  productos, 180 créditos). Cobro y comprobantes por Whop.
- Registro en `/signup`; sin plan activo las herramientas se bloquean.

## Brand Commitments

Nombre Legacy Brand; sistema de diseño en `BRANDBOOK.md` y `app/globals.css` (granate, carmesí de
acción, crema; Poppins, Lato, Bodoni Moda solo en el logotipo). Español, tuteo. Solo tema oscuro.

## Evidence on Hand

No hay cifras de uso verificadas. Los contadores escritos a mano en el home actual (8,900+ productos,
1,200+ anuncios, 340+ marcas, 600+ landings) NO se usan (decisión del dueño, 2026-10-21). No hay
testimonios ni logos de clientes. Los hechos citables son los de Positioning y Capabilities.

## Product Principles

1. Un producto, un solo recorrido: cada herramienta continúa donde terminó la anterior.
2. Lo que la IA no puede saber lo pone el usuario (precios, condiciones, testimonios); la IA no lo inventa.
3. El costo se dice antes de generar.
