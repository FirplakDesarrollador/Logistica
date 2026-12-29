# Registro de mantenimiento

Formato: `## [AAAA-MM-DD] tipo | título` (tipos: migracion, playbook, leccion, ux, fix, decision).

## [2026-11-06] decision | Creación de la app de Logística

- App de demostración con el stack del ecosistema Firplak (Next.js 16, React 19, TypeScript, Lucide, Recharts, SheetJS) y la identidad visual de IndicadoresFirplak.
- Login de demostración sin base de datos (ver [ADR-001](decisiones/ADR-001-demo-sin-base-de-datos.md)).
- Agentes `migrador-excel` y `disenador-firplak`; skills `migrar-excel` y `crear-modulo`; playbook v0.1 y catálogo de lecciones inicial.
- Pendiente: recibir el primer Excel.

## [2026-11-06] migracion | razones-incumplimiento-lib: respuestas de recepción

- Área dueña: Logística. Responsable: Kevin Julian Hernandez Ramos. Actualización diaria.
- Dolor confirmado: no es lentitud sino **volumen de información**. El mensaje para dirección se enfoca en consulta y análisis rápido sobre mucho volumen.
- Pregunta 2 de la ficha resuelta (salvo quién más lo consulta).

## [2026-11-06] migracion | razones-incumplimiento-lib: el Excel no reproduce el indicador oficial

- Comparado contra la gráfica "Indicador de Liberación" (Power BI, octubre 2026): el BI da ~88 % diario; el Excel solo, 0–6 %.
- El Excel es la tabla de **razones** por orden; el universo de órdenes liberadas sale de otra fuente (pendiente: el .pbix o su origen).
- "lib" confirmado: liberación de órdenes de producción.

## [2026-11-06] decision | razones-incumplimiento-lib: migrar todo el Excel

- El desarrollador decide migrar el Excel completo: todas las filas y hojas, sin excluir ni corregir. Las anomalías se marcan, no se ocultan.
- Sin % de cumplimiento propio mientras no exista la fuente del total de órdenes.

## [2026-11-06] decision | Modelo de módulo: formulario + visualización

- Cada Excel migrado se convierte en un formulario de captura (reemplaza escribir en el Excel) más una vista de datos.
- razones-incumplimiento-lib: No Orden es solo el número de la orden (pregunta 4 resuelta).

## [2026-11-06] migracion | razones-incumplimiento-lib: reglas del formulario

- FECHA = fecha programada de la orden (selector obligatorio).
- No Orden repetido → se edita el registro existente; el histórico migrado se conserva intacto y la edición prevalece.

## [2026-11-06] migracion | razones-incumplimiento-lib: cumple con cambio de fecha

- Se distingue "cumple con cambio de fecha": casilla en el formulario y detección en el histórico (6.718 de 12.751 CUMPLE).

## [2026-11-06] migracion | razones-incumplimiento-lib: grupos de razones

- Aprobada la agrupación de razones por área responsable (provisional). Solo para análisis.

## [2026-11-06] decision | Roles y permisos aplazados

- Por ahora todos los usuarios de la demo pueden registrar, editar y ver. Los roles se definirán más adelante con el desarrollador.

## [2026-11-06] decision | Sin BI en la app

- La app es manejo de datos tipo Excel: formulario + previsualizaciones. Nada de indicadores de Power BI ni % de cumplimiento.
- razones-incumplimiento-lib: preguntas abiertas cerradas; análisis listo para aprobación.

## [2026-11-09] migracion | razones-incumplimiento-lib: fases 3 y 4

- Fase 2 aprobada por el desarrollador. Modelo en `src/lib/razones-incumplimiento-lib/` y módulo en `/razones-incumplimiento-lib`: resumen, formulario de registro/edición, tabla completa paginada en el servidor, calidad del registro, catálogo y notas.
- Registros nuevos y editados en `data/razones-incumplimiento-lib/registros.json` (Server Action); el histórico no se toca y la edición prevalece. Se entrega vacío (`[]`).
- Perfilador: nuevo sidecar `<hoja>.originales.json` (fila real del Excel y textos originales con espacios). `obs.json` no cambió (comparado byte a byte).
- Corrección de cifra de la fase 2: las razones fuera del catálogo son **43 filas**, no 46. Las filas con espacios sobrantes son 2.172.
- AppShell: `activeHref` opcional e iconos de navegación como elementos (antes fallaba al usarse desde un layout de servidor).
- Login y portal: el mensaje pasa de "Excel saturado/lento" a "mucho volumen de información".
- Verificado con lint, build, curl y Chrome headless. Falta la revisión humana a 375/820/1440 y la conciliación (fase 5).

## [2026-11-09] ux | razones-incumplimiento-lib: vacío específico al filtrar por razón

- Reporte del desarrollador: al filtrar por una razón sin órdenes parecía quedarse cargando. No se reprodujo (Chrome automatizado contra next start y next dev: el vacío aparece en <1 s), pero se mejoró el mensaje.
- Ahora el vacío distingue: razón del catálogo sin uso («Ninguna orden tiene la razón …»), razón con órdenes que no cumplen los demás filtros (dice cuántas tiene), y el caso general.
- La lista de razones muestra el conteo de órdenes de cada una, p. ej. «SALDOS (0)».

## [2026-11-20] decision | Supabase (Manufactura, schema logistica) y login Microsoft 365

- Schema `logistica` creado en Manufactura con las tablas `razones_lib_catalogo`, `razones_lib_historico`, `razones_lib_notas` y `razones_lib_registros`, todas con RLS (solo @firplak.com; anon sin acceso). Migración: `supabase/migrations/20261120_logistica_razones_lib.sql`.
- Login de demostración reemplazado por Microsoft 365 (Supabase Auth, Azure) con validación de dominio en callback, proxy y RLS. Ver [ADR-002](decisiones/ADR-002-supabase-manufactura.md).
- La app lee de Supabase (`src/lib/datos.ts`); el formulario guarda con upsert y la base pone usuario y fechas.
- Pendiente del desarrollador: exponer `logistica` en la Data API, habilitar Azure y agregar la URL de retorno. Después: cargar el histórico con `scripts/cargar-supabase.mjs` y conciliar conteos.
- MCP de Supabase configurado con `scripts/mcp-supabase.mjs` (token en `.env.local`, limitado al proyecto Manufactura).

## [2026-11-20] migracion | razones-incumplimiento-lib: histórico cargado en Supabase

- `scripts/cargar-supabase.mjs`: 47 filas de catálogo, 40.277 órdenes y 15 notas en `logistica`; conteos iguales al Excel.
- Conciliación en SQL: CUMPLE 12.751, NO MEDIR 1.336, fuera de catálogo 43, textos con espacios 2.172, fecha como texto 12, sin fecha 27.317 (+12 texto = 27.329 que muestra la app).
- Corrección: el valor suelto "NEGOCIACION" está en Razones!B14715 (fin del rango inflado), no en B48.
- Next.js actualizado de 16.4.2 a 16.4.6 (avisos de seguridad); `npm audit` sin vulnerabilidades.

## [2026-11-20] fix | Login Microsoft: URL de retorno y error 431

- La URL de retorno iba con `?next=`; Supabase exige coincidencia exacta con *Redirect URLs* y, si no, manda al Site URL del proyecto (app de FlutterFlow de Manufactura). Ahora se envía `/auth/callback` sin parámetros y la ruta de destino viaja en la cookie `logistica_siguiente`.
- HTTP 431 tras iniciar sesión: en localhost las cookies se comparten entre puertos (sesiones de Supabase de otras apps locales) y la sesión de Azure es grande. `npm run dev`/`start` suben el límite de cabeceras de Node a 64 KB.

## [2026-11-20] ux | Login Microsoft probado y carga del histórico más rápida

- El desarrollador entró con Microsoft 365 (`/auth/callback` → portal → módulo) y el módulo leyó las 40.277 órdenes desde Supabase.
- `leerTabla` ahora cuenta y pide las páginas de 1.000 en paralelo (de a 8): la carga inicial del histórico bajó de 8,5 s a 2,3 s (medido).
- Aviso de consola «This library called use() to suspend…» al navegar a Registrar: viene de Next.js en desarrollo (todos los frames internos); la app no llama a `use()`. No afecta producción.

## [2026-11-20] migracion | razones-incumplimiento-lib: prueba de punta a punta en Supabase

- El desarrollador registró la orden de prueba 99000001 desde el formulario; quedó en `razones_lib_registros` con `creado_por` = su correo y apareció en Órdenes como "Nuevo en la plataforma".
- Orden de prueba borrada. Estado final: 0 registros de la app, 40.277 del histórico.

## [2026-11-20] migracion | razones-incumplimiento-lib: eliminar orden con confirmación

- Pedido del desarrollador. Borrado lógico en `logistica.razones_lib_eliminadas` (no_orden, motivo opcional ≤300, eliminado, eliminado_por puestos por trigger; RLS solo @firplak.com). Migración `supabase/migrations/20261120_logistica_razones_lib_eliminadas.sql`.
- La orden eliminada desaparece de todas las vistas y conteos; la fila del histórico y el registro se conservan. Volver a guardar el mismo número la restaura ("Orden N restaurada").
- UI: botón "Eliminar orden" al editar una orden existente → diálogo de confirmación (`src/components/formulario/Dialogo.tsx`, `<dialog>` nativo) con motivo opcional y botón de peligro.
- Verificado en SQL con sesiones simuladas (firplak elimina/restaura; gmail rechazado). Pendiente: prueba en navegador por el desarrollador.

## [2026-11-20] migracion | razones-incumplimiento-lib: vista de órdenes eliminadas con restaurar

- Nueva ruta `/razones-incumplimiento-lib/eliminadas` (menú: «Órdenes eliminadas»): número, razón, fecha programada, origen, motivo, cuándo y quién la eliminó, y botón «Restaurar».
- Restaurar quita la marca de `razones_lib_eliminadas` (acción `restaurarOrden`); la orden vuelve con los datos que tenía. Sin confirmación porque no destruye nada.
- El aviso de «orden eliminada» del formulario enlaza a esta vista.

## [2026-11-20] playbook | Excel desde SharePoint sin descarga manual

- Conector de Microsoft 365 (ya conectado, permisos del desarrollador) para buscar Excel y carpetas en SharePoint. Llega al sitio Logística Seguimiento.
- `scripts/descargar-sharepoint.mjs` (`npm run excel:descargar`): flujo de código de dispositivo con la app de Entra de Logística, permiso delegado `Files.Read.All`, sin secreto; sesión en `.cache/` (fuera de git). Escribe `origen.json` con URL, eTag y fecha.
- Hallazgo: existe una copia vieja de «Razones incumplimiento lib.xlsx» en Dirección Manufactura › Documents PC Hector › 04. PLANEACION (modificada 2025-09-03).

## [2026-11-20] playbook | Descarga desde SharePoint bloqueada por política (pendiente TI)

- Con la app de Entra «Logistica» (delegado Files.Read.All + Sites.Read.All, consentimiento de administrador, MFA): Graph ve el sitio LOGISTICA y su biblioteca, pero el contenido sale vacío, la ruta da 404 y `/search/query` da 0 resultados. El conector de Microsoft 365 sí ve los archivos con la misma cuenta.
- Hipótesis: acceso condicional o política de SharePoint para apps nuevas/dispositivos no administrados (el token no trae deviceid). Pendiente revisar con TI los registros de inicio de sesión de la app.
- Mientras tanto: el conector sirve para ubicar y revisar Excel; el archivo .xlsx se descarga a mano.

## [2026-11-20] playbook | Excel desde OneDrive sincronizado (sin descarga manual)

- El desarrollador agregó «LOGISTICA - Documentos» a OneDrive. `scripts/traer-excel.mjs` (`npm run excel:traer`) copia el Excel a `excels-origen/<slug>/` con `origen.json` (fecha, tamaño, SHA-256); nunca escribe en OneDrive.
- razones-incumplimiento-lib: versión del 2026-11-20 09:55 traída. Frente a la del 2026-11-06: 40.492 órdenes (+215 nuevas al final, 0 modificadas, 0 quitadas). 9 de las nuevas usan «RETRASOS PLANTA», que no está en el catálogo (antes era 1 fila).
- Pendiente de decisión: cargar las 215 nuevas al histórico de Supabase.

## [2026-11-20] migracion | razones-incumplimiento-lib: 215 órdenes nuevas y RETRASOS PLANTA al catálogo

- Perfil regenerado con la versión del 2026-11-20 (las 40.277 filas previas idénticas y en la misma posición; nuevas en filas 40.279–40.493). Carga a Supabase: 40.492 órdenes, 47 filas de catálogo del Excel, 15 notas.
- «RETRASOS PLANTA» agregada al catálogo como razón de la plataforma (decisión del desarrollador): el catálogo admite `origen = plataforma` (fila_excel nulo, llave `id`). Grupo: Capacidad de planta. Deja de ser variante. Migración `20261120_logistica_razones_lib_catalogo_plataforma.sql`.
- Fuera de catálogo ahora: ERROR DE LIBERACIÓN 35, CAPACIAD DEL DIA FULL 5, CAMBIO SKU 2 y una nueva, «SOBREDEMANDA FV» 2 (filas 40.492–40.493, del 2026-11-20). Pendiente de decisión del desarrollador.
- Para actualizar el histórico mientras se use el Excel: `npm run excel:traer` → `npm run excel:perfil` → `node scripts/cargar-supabase.mjs <slug>` → reiniciar el servidor.

## [2026-11-20] migracion | razones-incumplimiento-lib: SOBREDEMANDA FV al catálogo

- Agregada desde la plataforma por decisión del desarrollador; grupo Comercial / pedido (igual que SOBREDEMANDA STOCK; ajustable). Migración `20261120_logistica_razones_lib_sobredemanda_fv.sql`.
- Fuera de catálogo quedan solo variantes de digitación: ERROR DE LIBERACIÓN 35, CAPACIAD DEL DIA FULL 5, CAMBIO SKU 2.

## [2026-11-20] migracion | razones-incumplimiento-lib: envío de razones al portal de Indicadores

- El BI de Liberación (IndicadoresFirplak, `llm-wiki/bi/liberacion.md`) toma las razones de aquí. Decisión del desarrollador: Supabase empuja las razones a la Reporting API; no se instala nada en SQL Server.
- Migración `supabase/migrations/20261120_logistica_razones_lib_envio_liberacion.sql`:
  - Vista `logistica.razones_lib_vigentes`: la razón vigente de cada orden, con las mismas reglas de `cargarOrdenes`, `normalizarRazon` y `detectarCambioFecha`. **Si cambian esas reglas en la app, hay que cambiar la vista.**
  - `logistica.liberacion_enviar_razones()` y `pg_cron` cada 15 minutos: envía con `pg_net` a `POST https://api.firplak.com:8443/api/v1/liberacion/razones` solo si cambió la huella. Bitácora en `logistica.liberacion_envios`.
  - Requiere `pg_cron`, `pg_net` y dos secretos en Vault (`liberacion_api_url`, `liberacion_api_token`).
- Vista probada en PGlite con un caso por regla. `pendiente`: aplicar la migración (desarrollador), después de desplegar la API.
- 2026-11-20: migración aplicada por el desarrollador, con los secretos en Vault. Primer envío forzado: la API respondió 200 con 40 492 razones recibidas. Job `liberacion-enviar-razones` activo cada 15 minutos.

## [2026-11-24] migracion | razones-incumplimiento-lib: recarga del histórico (versión del 2026-11-23)

- Pedido del desarrollador, para la conciliación del BI de Liberación en IndicadoresFirplak: noviembre no cuadraba porque el Power BI lee el Excel en vivo y Supabase tenía la carga del 2026-11-20.
- `excel:traer` trajo la versión modificada el 2026-11-23 12:44. Comparada fila por fila con la del 20 antes de cargar: las 40 492 filas previas siguen en su posición, 1 editada (OP 10076471: FALTA O PROBLEMAS DE MP → FECHA ENTREGA ERRADA) y 48 nuevas al final (38 CUMPLE, 4 NO MEDIR, 6 con otras razones). Sin OP repetidas.
- `cargar-supabase`: 40 540 órdenes, 47 filas de catálogo, 15 notas. El envío a Indicadores sale solo en la siguiente corrida de `liberacion-enviar-razones` (cada 15 min). La app de Logística necesita reiniciarse para leer el histórico nuevo (se guarda en memoria por proceso).

## [2026-11-24] playbook | Recarga automática de razones-incumplimiento-lib

- Pedido del desarrollador: mientras Logística siga usando el Excel, recargar Supabase solo, para que el BI de Liberación no se atrase.
- `scripts/recargar-razones.mjs`: `traer-excel` → si cambió, `excel-a-json` → verificación → `cargar-supabase`. Solo carga si las filas que ya existían siguen en su posición con la misma OP y las nuevas van al final, sin OP repetidas. Si no, restaura el perfil anterior, no toca Supabase y lo anota. Conserva las últimas 10 copias fechadas del Excel. Bitácora en `logs/recarga-razones.log` (fuera de git).
- Probado: sin cambios → no recarga; perfiles reales del 20 y del 23 de noviembre → 48 nuevas y 1 editada (igual que la revisión manual); Excel reordenado, fila borrada y OP repetida → rechazados.
- Programador de tareas de Windows, equipo del desarrollador: «Logistica - Recarga razones liberacion», lunes a viernes 16:30, solo con la sesión iniciada (lee el Excel de OneDrive). Primera corrida manual: resultado 0.
- Rollback: `Unregister-ScheduledTask -TaskName "Logistica - Recarga razones liberacion"`.

## [2026-11-25] decision | Repositorio en GitHub y flujo de ramas

- Repo `FirplakDesarrollador/Logistica` con ramas `main` → `Dev` → `Milton`. Se trabaja y se hace push solo en `Milton`; el desarrollador hace los merge en GitHub.
- Fuera de git: `.env*` (salvo `.env.example`), `excels-origen/`, `data/` (órdenes con comentarios que traen nombres), `.cache/`, `logs/`, `.claude/settings.local.json`. Revisado antes del primer push: sin secretos ni datos del Excel.

## [2026-11-26] ux | Módulo «Picking y Traslados» en desarrollo

- Nuevo estado de módulo `en-desarrollo` (chip sage «En desarrollo» en el portal); `excelOrigen` es opcional para módulos sin Excel todavía.
- Ruta `/picking-traslados` con el shell de los módulos y una página «Este módulo está en desarrollo». Sin datos ni funciones hasta que el desarrollador indique qué Excel se migra.

## [2026-12-02] migracion | vab-mp: recepción y análisis inicial

- Nuevo módulo «VAB MP» (Visor de Abastecimiento de MP). Datos desde SAP: se seguirá el patrón de IndicadoresFirplak (SP + tabla de informe en Planos_Symphony → reporting-api → proxy). Ficha: [vab-mp](excels/vab-mp.md).
- Query de SAP entregado por el desarrollador, guardado literal en `fuentes/vab-mp/query-sap-original.sql`.
- Hallazgo principal: la fórmula ESTADO del Excel toma parte de sus datos de una hoja oculta de 2021 (filas desplazadas): los estados actuales no son confiables.

## [2026-12-02] migracion | vab-mp: diseño aprobado y scripts de SQL Server

- Diseño aprobado: foto actual + historial de versiones (solo cambios) en Planos_Symphony; estado calculado en la API; ediciones (estado con motivo y reversible, correos por proveedor y por contacto) en Supabase con historial; cumplimiento con y sin ediciones.
- Servidor SQL: 2016 SP2, hora de Colombia. Job diario 11:30.
- Scripts en `sql/vab-mp/` (tablas, SP con correcciones C1–C5 al query, job, validación contra el query original). Pendiente: el desarrollador corre la sección 0 y envía el resultado.

## [2026-12-02] migracion | vab-mp: sección 0 y definición de CERRADA

- Tipos verificados: U_HoraCompOC smallint (HHMM), U_FechaRecepcionMcia datetime; script ajustado. Volumen: ~15.000 líneas (2025 y 2026).
- Daniel: CERRADA = OC cerrada a mano en SAP por acuerdo con el proveedor.

## [2026-12-02] migracion | vab-mp: endpoints programados; despliegue bloqueado por el estado de main en reporting-api

- Contrato aprobado. Endpoints en reporting-api, rama proyecto/vab-mp (d212590).
- main de reporting-api no compila y está detrás de deploy/2026-11-30 (15 commits). Pendiente decidir sobre qué rama se arma el paquete de despliegue.

## [2026-12-02] migracion | vab-mp: reporting-api al día y paquete de despliegue

- deploy/2026-11-30 unido a proyecto/vab-mp (29d9e8d): no se pierde nada de lo desplegado y main quedará arreglado al hacer el merge.
- Paquete reporting-api-dist-29d9e8d.zip listo para desplegar.

## [2026-12-02] migracion | vab-mp: API desplegada y ediciones en Supabase

- Endpoints del VAB MP desplegados y probados desde la app. Tablas de ediciones aplicadas y probadas. Variables REPORTING_API_URL/TOKEN agregadas a .env.local por el desarrollador.

## [2026-12-02] migracion | vab-mp: módulo construido en la app

- 6 pantallas (resumen, visor, detalle de línea, cumplimiento, proveedores y correos, historial de ediciones) sobre reporting-api + ediciones de Supabase. Módulo registrado en el portal («VAB MP · Abastecimiento de MP», en migración).
- Regla de cumplimiento: cumplidas ÷ (cumplidas + incumplidas + atrasadas). Pendiente: revisión del desarrollador.

## [2026-12-03] decision | Permisos por perfil y acción

- Perfiles con permisos `<módulo>.<acción>`, varios por persona, administradores y motivo obligatorio en cada cambio. Ver [ADR-003](decisiones/ADR-003-permisos.md).
- Aplicada la migración de estructura (no cambia el acceso actual). La de RLS se aplica después de desplegar la app.
- Pantalla `/admin/permisos` (personas, perfiles, historial). Módulos y acciones validan el permiso.

## [2026-12-03] decision | vab-mp: confirmación automática de entregas (inicio)

- Requerimiento recibido: el proveedor confirma o reprograma la entrega por un enlace con token; eventos de Teams y avisos a Almacén MP y Compras. Sin escribir en SAP.
- Decisiones del desarrollador: app en Vercel; el job del VAB MP corre también a las 06:30 (`sql/vab-mp/04_job_horario_0630.sql`); correo al correo principal del proveedor; días calendario; modo de pruebas con el correo del desarrollador hasta recibir buzones reales.
- Tabla de tiempos: 98 de 103 filas cruzan exacto con un CardCode; 5 proveedores repetidos con tiempos distintos pendientes de decisión; MATIZ INK con los mismos tiempos en sus dos códigos; los 17 proveedores con líneas abiertas sin tiempos quedan sin notificaciones.
- Motor programado: pg_cron + pg_net de Supabase llaman un endpoint de la app en Vercel.

## [2026-12-03] migracion | vab-mp: tablas del seguimiento de entregas y tiempos de proveedores

- Migración `20261203_logistica_entregas.sql` aplicada: configuración general (arranca en modo de pruebas, correos y eventos apagados), tiempos por proveedor, solicitudes con token en hash, líneas (una línea + fecha nunca va en dos solicitudes), notificaciones con clave de idempotencia, historial por trigger, ejecuciones con bloqueo y aprobación de reprogramaciones por función (`entregas.aprobar`).
- Tabla de tiempos cargada: 115 proveedores. 95 activos con CardCode; repetidos con la opción B (la segunda aparición) por decisión del desarrollador; 3 sin CardCode (sin OC en dos años) y 17 con líneas abiertas sin tiempos, inactivos.
- Migración de RLS por permisos aplicada después del despliegue; probado: sin perfil no se lee nada.
- Pendiente: unidad de medida (POR1.unitMsr) no está en `dbo.Informe_vab_mp`; hay que agregarla al SP y al endpoint.

## [2026-12-03] migracion | vab-mp: seguimiento de entregas construido

- Página del proveedor con token, panel (solicitudes, detalle, calendario, tiempos, configuración), motor y avisos por Graph. Ver la [ficha, sección 10](excels/vab-mp.md).
- Migraciones aplicadas: `20261203_logistica_entregas_responder.sql` (respuesta del proveedor en una transacción) y `20261203_logistica_entregas_cron.sql` (pg_cron cada hora de 7:00 a 18:00; la clave se lee de Vault).
- Unidad de medida en el informe y en reporting-api: hecho por el desarrollador (SQL, SP y despliegue).
- Pendiente: secreto en Vault, prueba de punta a punta en modo de pruebas y revisión del desarrollador.

## [2026-12-03] verificacion | vab-mp: prueba de punta a punta del seguimiento de entregas

- Prueba en modo de pruebas con un solo proveedor activo: el motor (disparado por pg_cron/Vault → Vercel) creó la solicitud, envió el correo por Graph; el desarrollador confirmó por el enlace y salieron el evento de calendario y el aviso a Almacén MP. Sin errores.
- Después se dejó todo como estaba (95 proveedores activos, correos y eventos apagados, sin solicitudes ni ejecuciones).
- Decisión del desarrollador: la hora de llegada se elige de una lista de 6:00 a. m. a 3:00 p. m. (cada 30 min), horario de recepción de Almacén MP; el servidor rechaza horas fuera de ese rango.

## [2026-12-04] incidente | vab-mp: paso a producción del seguimiento de entregas

- Activado en producción a las 8:21 (remitente auxiliaralmacenmp@firplak.com, sin modo de pruebas). Primera ejecución: 27 solicitudes, 47 líneas, 21 correos a proveedores sin errores.
- Error: 14 solicitudes con entrega el mismo día se marcaron «Sin confirmación» en la misma ejecución y se enviaron 14 avisos a Compras. Causa: el paso de vencimiento usaba `fecha_entrega <= hoy`. Corregido a `< hoy` (se vence cuando pasa el día). Se pausó pg_cron hasta desplegar, se devolvieron las 14 a «Pendiente de confirmación» y se liberaron las claves de esos avisos para que el aviso real salga si de verdad no responden.
- Verificado después del arreglo: ejecuciones de 9:00 a 13:00 sin errores, ninguna solicitud marcada «Sin confirmación» el mismo día, 2 entregas confirmadas y 1 cerrada por la conciliación con SAP.

## [2026-12-04] cierre | vab-mp: migración cerrada

- Decisión del desarrollador: VAB MP queda cerrado y en producción. Ficha en fase 6, estado `migrado` ([sección 11](excels/vab-mp.md)).
- Playbook a v0.2 y lecciones nuevas (datos desde SAP, vencimientos por día, prueba de punta a punta con un solo proveedor).

## [2026-12-07] operacion | vab-mp: motor de entregas pausado

- A pedido del desarrollador se pausó pg_cron (`logistica-entregas-motor`, `active = false`) a las 12:53: hay correos de proveedores errados mientras el área los organiza. No salen solicitudes, recordatorios ni avisos de «Sin confirmación». Los enlaces ya enviados siguen funcionando. Para reanudar: `cron.alter_job(..., active := true)`.

## [2026-12-15] migracion | picking-traslados: recepción y perfilado

- Excel entregado por el desarrollador: `Picking4.xlsm` («Libro de picking cuatro» del flujo de Vibeworkflow). Depende de `PICKING POR PASILLOS.xlsm` (SharePoint) para el pasillo de cada artículo; ambos copiados a `excels-origen/picking-traslados/` y perfilados.
- Fuente de datos: SAP (solicitudes de traslado), no MapyWork (decisión del desarrollador).
- Pregunta de la Dirección de Logística: qué reemplaza la firma de quien recibe; queda en la ficha como pregunta abierta.

## [2026-12-15] decision | SAP por Service Layer (solo lectura)

- Picking-traslados lee SAP por Service Layer, no por SQL directo (desarrollador), en línea con la decisión de la Dirección del 2026-12-09 (Vibeworkflow: «Migrar consultas SQL a Service Layer y Supabase»).
- Nueva skill `sap-service-layer-lectura` y variables `SAP_*` en `.env.example`. Las credenciales que aparecen en tarjetas de Vibeworkflow no se copian al repositorio.

## [2026-12-16] migracion | picking-traslados: códigos de pasillo

- El desarrollador confirmó el significado de T (tableros y láminas), NC O NE (no se mueven o no existen), FPK (la caja tiene otro código para fabricarla en Firplak), FERMETAL (de ese cliente) e INHOUSE (dotación de un proveedor en planta). Pendientes: P y CEDI. Ver ficha.

## [2026-12-16] decision | picking-traslados: firma en pantalla

- La firma de quien recibe el traslado se toma en la pantalla, con el mismo proceso de la app de TI (signature_pad, acta PDF con jsPDF, PDF en Storage privado y registro con RLS). Reemplaza la firma en papel. Ver ficha, sección 2.

## [2026-12-16] decision | picking-traslados: pasillos, alcance y dueño

- El pasillo solo existe en `TOTAL MP` (no en SAP): catálogo editable en la app. CEDI = se almacena en el CEDI; P sin significado conocido.
- Artículos sin ubicación en una solicitud: alerta, no bloqueo. Alcance: traslados entre todas las bodegas. Dueño: Logística.
- Variables `SAP_*` agregadas sin valores a `.env.local` (las llena el desarrollador).

## [2026-12-16] decision | picking-traslados: receptores desde talento_humano.empleados

- Quien recibe se elige de `talento_humano.empleados`, solo activos (340 hoy). Lectura por una función security definer en `logistica` (fase 3); no se toca el schema de la otra app.

## [2026-12-16] decision | picking-traslados: firma cifrada sin PDF; análisis aprobado

- Sin PDF ni actas: historial en listado con los detalles del traslado y la firma; la firma se guarda solo como PNG cifrado (AES-256-GCM, clave `FIRMAS_CLAVE`) y se descifra en el servidor para mostrarla.
- El desarrollador aprobó la propuesta del módulo (solicitudes, picking, entrega con firma, historial, pasillos). La app no escribe en SAP.

## [2026-12-16] decision | picking-traslados: la app escribe en SAP

- Corrección del desarrollador: la app debe hacer los tres pasos manuales en SAP (lista de picking, picking efectuado, transferencia de stock) por Service Layer. Nueva skill `sap-service-layer-escritura`: operaciones cerradas, disparadas por una persona, probadas primero en la compañía de pruebas, idempotentes y con historial.

## [2026-12-16] decision | picking-traslados: conexión a SAP verificada

- Cliente de Service Layer con certificate pinning (`src/lib/sap/service-layer.ts`) y prueba `npm run sap:probar`. Lectura OK en Firplak_SA y en la compañía de pruebas **PruebasFirplak**.
- La cuenta es administradora (decisión del desarrollador): el límite a las tres escrituras aprobadas lo impone el código.

## [2026-12-16] migracion | picking-traslados: tablas y catálogo (fase 3)

- Migración `20261216_logistica_picking_traslados.sql`: 7 tablas con RLS, historial del catálogo, función de empleados activos y permisos `separar`, `entregar` y `pasillos`.
- Catálogo inicial: 2.362 artículos (TOTAL MP más 24 MP pesadas que no estaban ahí).
- Candado de escritura en SAP: `SAP_ESCRITURA_COMPANIA` debe ser igual a `SAP_COMPANY_DB` (local PruebasFirplak; Vercel vacía).

## [2026-12-16] migracion | picking-traslados: lectura de SAP (lista de picking y transferencia)

- `$metadata` y un caso real (solicitud → lista de picking → transferencia) leídos por Service Layer, solo lectura. Sin ubicaciones ni lotes en los almacenes. Cuerpos de escritura propuestos en la ficha; se prueban en PruebasFirplak con aprobación del desarrollador.

## [2026-12-16] migracion | picking-traslados: prueba de escritura en PruebasFirplak

- Aprobada por el desarrollador. Las tres operaciones funcionaron con el código de la app (`src/lib/sap/escritura.ts`): lista de picking 44418, picking efectuado y transferencia 145344. SAP cerró la lista y la solicitud 73489 solo.
- La transferencia exige la tasa de cambio del día (PruebasFirplak no tiene tasas después del 2026-10-30; la prueba se fechó ese día). Lecciones nuevas en la sección SAP.

## [2026-12-16] migracion | picking-traslados: pantallas de Solicitudes y Picking

- Solicitudes abiertas de SAP con selección, revisión del picking por pasillo, generación (crea la lista de picking en SAP), lista de pickings y detalle con confirmación de lo separado (efectúa el picking en SAP). Columna nueva `picking_lineas.sap_linea`.

## [2026-12-16] decision | picking-traslados: todo en PruebasFirplak hasta confirmar el proceso

- Local y Vercel apuntan a PruebasFirplak (lectura y escritura). Aviso de entorno de pruebas en todas las pantallas del módulo. El paso a Firplak_SA es cambiar `SAP_COMPANY_DB` y `SAP_ESCRITURA_COMPANIA` cuando el desarrollador lo confirme.

## [2026-12-16] feature | picking-traslados: entrega con firma, historial y pasillos

- Pantallas nuevas: entrega con firma en pantalla (crea en SAP una transferencia por solicitud), historial de entregas con la firma descifrada y reintento, pasillos y almacenes (catálogo editable y plantas por almacén), anulación de picking con motivo.
- Regla de planta: quien recibe debe ser de una planta asignada al almacén de destino (`picking_almacen_plantas`). Asignación inicial propuesta por nombre del almacén, pendiente de confirmar.
- En PruebasFirplak, la app copia la tasa USD del día desde Firplak_SA antes de transferir (`tasa.pruebas`, aprobada por el desarrollador).

## [2026-12-16] sap | PruebasFirplak: periodo 2026-12 desbloqueado

- Aprobado por el desarrollador. El agente cambió el periodo contable 2026-12 de PruebasFirplak de `ltLocked` a `ltUnlocked` (`CompanyService_UpdateFinancePeriod`) para poder crear transferencias de prueba con fecha de hoy. Firplak_SA no se tocó.

## [2026-12-23] feature | picking-traslados: revisión de stock antes de generar el picking

- Antes de crear la lista de picking, la app revisa el stock del almacén de origen y lista los artículos que no alcanzan. El error de SAP «Released quantity exceeds available quantity» sale en español.
- Tiempos de espera más largos con SAP: lecturas 120 s, escrituras 180 s; `maxDuration = 300` en las páginas que escriben.
- PruebasFirplak: con aprobación del desarrollador, entrada de mercancías 1258730 en MP-01 para tener stock de la solicitud 73649. Firplak_SA no se tocó.

## [2026-12-29] decision | picking-traslados: liberar solo lo que haya

- Decisión del desarrollador: si el almacén de origen no tiene stock suficiente, el picking libera solo lo disponible (primero la solicitud más antigua); lo que no tiene stock queda por fuera. Columna nueva `picking_lineas.cantidad_pendiente` (migración `20261229_logistica_picking_pendiente_sap.sql`).

## [2026-12-29] deploy | picking-traslados: Vercel conectado a SAP

- Variables de SAP y `FIRMAS_CLAVE` en Vercel, redeploy y merge a main. La app desplegada carga las solicitudes de PruebasFirplak.

## [2026-12-29] cierre | picking-traslados marcado como migrado

- El desarrollador confirmó que el flujo completo funciona en Vercel. `modulos.ts`: estado `migrado`, descripción y Excel de origen. Sigue contra PruebasFirplak hasta que el desarrollador confirme el paso a Firplak_SA.

## [2026-12-29] decision | permisos por módulo y acción, sin perfiles

- Decisión del desarrollador: los permisos se dan a cada persona por módulo y acción, no por perfiles (roles). Migración `20261229_logistica_permisos_por_persona.sql` aplicada: tabla `usuario_permisos`, copia de los permisos que daban los perfiles (nadie pierde acceso), `tiene_permiso()` y `permisos_sesion()` sobre la tabla nueva. `/admin/permisos` sin pestaña Perfiles; al editar una persona se marcan las acciones de cada módulo. ADR-003 actualizado.

## [2026-12-29] decision | picking-traslados: Calidad y «Todos» no reciben

- Decisión del desarrollador: las plantas de Calidad y la planta «Todos» no pueden recibir traslados. Se quitan de `picking_plantas()` y `picking_almacen_plantas` las rechaza con un check.
