---
status: active
updated: 2026-12-03
sources:
  - ../../supabase/migrations/20261203_logistica_permisos.sql
  - ../../supabase/migrations/20261203_logistica_permisos_rls.sql
  - ../../src/lib/auth/permisos.ts
---

# ADR-003: Permisos por perfil y acción

## Contexto

Hasta el 2026-12-03 cualquier cuenta @firplak.com veía y editaba todo. El módulo de confirmación de entregas necesita que solo Compras apruebe reprogramaciones y que solo algunas personas cambien la configuración del envío a proveedores. El desarrollador pidió permisos «parecidos a los de IndicadoresFirplak, pero no los mismos».

## Decisión

- **Solo @firplak.com** (sin cambio). Los proveedores no entran a la app: responden por un enlace con token (página pública aparte).
- **Permiso = `<módulo>.<acción>`** (`vab-mp.editar`, `entregas.aprobar`…). Catálogo en `src/lib/auth/permisos.ts`.
- **Perfiles** agrupan permisos; una persona puede tener **varios** perfiles. **Administradores** tienen todo y administran permisos en `/admin/permisos`.
- **Sin excepciones individuales**: todo pasa por un perfil.
- **Cada cambio exige un motivo**; el historial (`logistica.permisos_historial`) lo escriben triggers, con las personas afectadas cuando cambia un perfil.
- La base es la fuente de verdad: `logistica.tiene_permiso()` en RLS y `logistica.permisos_sesion()` para la app. La app oculta lo que no se puede hacer y las Server Actions vuelven a validar.
- `logistica.usuarios` registra cada ingreso (desde `/auth/callback`) para ver quién quedó sin acceso.

## Diferencias con IndicadoresFirplak

| Indicadores | Logística |
|---|---|
| Permiso = ver un informe | Permiso = acción en un módulo (consultar, editar, aprobar, configurar) |
| Un cargo por persona + excepciones | Varios perfiles por persona, sin excepciones |
| Soporte: medio + referencia + solicitante + aprobador | Motivo escrito |
| Schema `public` | Schema `logistica` |

## Despliegue en dos pasos

1. `20261203_logistica_permisos.sql` (aplicada el 2026-12-03): tablas, funciones y 5 perfiles sugeridos. No cambia el acceso actual.
2. Primer administrador por SQL (`insert into logistica.administradores (email) values (...)`), asignar perfiles a quienes ya usan la app.
3. Desplegar la app con permisos en Vercel.
4. `20261203_logistica_permisos_rls.sql`: las políticas de las tablas pasan a `tiene_permiso()`.

## Consecuencias

- Quien ingresa sin perfil ve el inicio con el aviso «Todavía no tienes módulos asignados».
- Los datos del VAB MP vienen de reporting-api (no de Supabase): ahí el control es solo de la app (layout y acciones).
- Al crear un módulo nuevo: agregar sus permisos al catálogo y usar `ModuloShell` con `permiso="<slug>.consultar"`.
