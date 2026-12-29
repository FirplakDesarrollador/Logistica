---
status: active
updated: 2026-12-29
sources:
  - ../../supabase/migrations/20261203_logistica_permisos.sql
  - ../../supabase/migrations/20261203_logistica_permisos_rls.sql
  - ../../supabase/migrations/20261229_logistica_permisos_por_persona.sql
  - ../../src/lib/auth/permisos.ts
---

# ADR-003: Permisos por módulo y acción

> **Cambio del 2026-12-29** (decisión del desarrollador: «que no sean por roles, que sean por módulos»): ya no hay perfiles. A cada persona se le marcan, en cada módulo, las acciones que puede hacer (`logistica.usuario_permisos`). La migración `20261229_logistica_permisos_por_persona.sql` copió a cada persona los permisos que le daban sus perfiles (8 permisos de 2 personas, verificados iguales antes y después), así que nadie perdió acceso. `tiene_permiso()` y `permisos_sesion()` leen la tabla nueva y el RLS de todas las tablas cambió con ellas. Dar una acción incluye el «Consultar» del módulo. Motivo obligatorio e historial (`dar_permiso`, `retirar_permiso`) siguen igual. Las tablas de perfiles se conservan sin uso para volver atrás; la pestaña Perfiles salió de `/admin/permisos`. Lo de abajo describe el diseño original con perfiles.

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
