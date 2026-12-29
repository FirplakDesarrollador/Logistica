---
name: sap-service-layer-escritura
description: Escribe en SAP Business One (Firplak_SA) por Service Layer desde la app de Logística, solo para operaciones aprobadas por el desarrollador (hoy: lista de picking, picking efectuado y transferencia de stock de picking-traslados; en pruebas, copiar la tasa USD del día a PruebasFirplak). Úsala junto con sap-service-layer-lectura cuando un módulo deba crear o actualizar documentos en SAP.
---

# Escribir en SAP por Service Layer

Base de conexión, sesión, certificado y variables: skill [`sap-service-layer-lectura`](../sap-service-layer-lectura/SKILL.md). Esta skill agrega las reglas para escribir.

## Reglas que no se rompen

1. **Lista cerrada de operaciones.** El cliente de escritura solo expone funciones con nombre de negocio para las operaciones aprobadas en la ficha del módulo (sección «Escrituras en SAP»). No hay un `slPost` genérico. Operación nueva = aprobación del desarrollador + ficha + `llm-wiki/log.md`.
2. **Las dispara una persona.** Cada escritura sale de una acción del usuario en la app (botón con confirmación), con permiso del módulo, nunca de un proceso automático sin persona ni de un agente de IA. El agente de IA nunca escribe en `Firplak_SA`: escribe el código y el desarrollador lo prueba. Solo puede correr una prueba de escritura en `PruebasFirplak` cuando el desarrollador la aprueba de forma explícita para ese caso (como la del 2026-12-16, registrada en la ficha).
3. **Primero en la base de pruebas.** Toda operación se prueba en la compañía de pruebas de SAP, **PruebasFirplak**, antes de usarla en `Firplak_SA`. Sin prueba registrada en la ficha, no va a producción.
   - **Candado:** `exigirEscrituraPermitida()` (`src/lib/sap/escritura.ts`) se llama antes de cada operación. Solo deja escribir si `SAP_COMPANY_DB` es igual a `SAP_ESCRITURA_COMPANIA`. Mientras el desarrollador valida el proceso, **local y Vercel apuntan a `PruebasFirplak` en las dos variables** (decisión 2026-12-16). Pasar a `Firplak_SA` solo cuando él lo diga.
   - La cuenta de Service Layer es administradora (decisión del desarrollador): el código es el único límite. Nunca agregar una operación sin aprobarla en la ficha.
4. **Idempotencia.** Antes de crear, buscar si el documento ya existe (por la referencia guardada en Supabase o por el documento base en SAP). Guardar en Supabase el `DocEntry`/`DocNum` que devuelve SAP en la misma acción. Un reintento no puede duplicar un documento.
5. **Datos desde SAP, no desde el navegador.** Cantidades, artículos y almacenes se vuelven a leer de SAP en el servidor justo antes de escribir; del navegador solo llegan identificadores y las cantidades que la persona confirma, validadas contra lo pendiente.
6. **Trazabilidad.** Cada escritura queda en una tabla de historial en `logistica` (operación, documento SAP, usuario, fecha, resultado y error si lo hubo). Los errores de SAP se muestran en español, sin ocultarlos.
7. **Usuario de Service Layer con permisos mínimos:** solo los documentos de las operaciones aprobadas. Las credenciales, en variables de entorno (las de lectura y escritura pueden ser usuarios distintos).

## Cómo escribir

- Leer `GET /$metadata` y un documento real de cada tipo antes de armar el cuerpo: los nombres de campos y los tipos de objeto base (`BaseType`) se confirman, no se suponen.
- Crear: `POST /<Entidad>` con el cuerpo mínimo; respuesta `201` con el documento.
- Actualizar: `PATCH /<Entidad>(<DocEntry>)` solo con los campos que cambian.
- Acciones de documento (cerrar, cancelar): solo si están en la lista aprobada.
- Ante error, no reintentar a ciegas: leer el documento para saber si quedó creado.

## Dónde va el código

- `src/lib/sap/escritura.ts`: una función por operación aprobada, usando la sesión del cliente de lectura.
- Server Actions del módulo: permiso, confirmación, idempotencia y registro en el historial.
