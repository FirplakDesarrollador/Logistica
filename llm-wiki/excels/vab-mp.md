---
status: migrado
fase: 6
updated: 2026-12-04
playbook: v0.1 (con pasos agregados después de razones-incumplimiento-lib)
sources:
  - ../../excels-origen/vab-mp/origen.json
  - ../../data/vab-mp/perfil.md
  - ../../fuentes/vab-mp/query-sap-original.sql
---

# Excel: VAB MP (Visor de Abastecimiento de Materia Prima)

**Diferencia con razones-incumplimiento-lib:** aquí los datos no se digitan; salen de una **consulta de SAP**. El módulo seguirá el patrón de IndicadoresFirplak (decisión del desarrollador, 2026-12-02): SAP (`FIRPLAK_SA`) → SP + tabla de informe en `Planos_Symphony` → endpoint en `reporting-api` → proxy en Next.js → pantalla. Ver `../../../IndicadoresFirplak/.claude/skills/crear-tabla-incremental/` y `crear-endpoint/`.

## 0. Recepción

| Campo | Valor |
|---|---|
| Archivo | `LOGISTICA - Documentos/08. ALMACENAMIENTO Y DISTRIBUCIÓN/1. ALMACENAMIENTO/ALMACÉN MP/VAB MP.xlsm` (modificado 2026-12-02 08:09; copia idéntica a la que dejó el desarrollador en `excels-origen/`) |
| Slug | `vab-mp` (provisional) |
| Nombre | «VAP MP: Visor de Abastecimiento de Materia Prima» (hoja instrucciones) |
| Existe otro | `06. PLANEACIÓN DE ABASTECIMIENTO MP/SEGUIMIENTO OC/VAB.xlsx` — no revisado; `pendiente` confirmar si es otra versión |
| Dueño y usuario | **Daniel Alfonso Cortés** (dueño y quien lo usa; confirmado por el desarrollador 2026-12-02) |
| Frecuencia de actualización | **Diaria a las 11:30 a. m., hora de Colombia** (job del SQL Server Agent; 2026-12-02) |

## 1. Cómo funciona hoy el Excel

1. Una consulta de SAP («FPK - Indicador cumplimiento proveedor MP», ver [query](../../fuentes/vab-mp/query-sap-original.sql)) se exporta a un Excel en `J:\LOGÍSTICA\Almacenamiento y Distribución\Almacén MP\VAB\` (unidad de red, no disponible desde OneDrive).
2. **Power Query** (`Consulta - Sheet1`) lee la hoja `Sheet1` de ese archivo y la carga en la hoja **VAB** (tabla `Sheet1`, 6.470 líneas de OC, fechas de contabilización 2025–2026).
3. Dos columnas calculadas en **VAB**: `ESTADO` (fórmula anidada) e `IMPORTADOS` (`LEFT(CardCode, 2)`: PN 5.482, PE 566, AC 422).
4. Macro `ActualizarVABMP1` (Módulo1): versión anterior del proceso; copiaba `FPK - Indicador cumplimiento proveedor MP.xls` a la hoja oculta **VAB MP**. Macro de Hoja1: solo resalta la fila seleccionada.
5. Hojas ocultas de versiones viejas: **VAB MP** (3.416 filas, 2021) y **FPK - Indicador cumplimiento pr** (2.993 filas, 2018). `Hoja1`/`Hoja2`: restos.

Estados según la hoja instrucciones: PENDIENTE TOTAL / PENDIENTE PARCIAL / ATRASADA TOTAL / ATRASADA PARCIAL (línea abierta); CUMPLIDA / INCUMPLIDA (línea cerrada). La fórmula además produce `CERRADA` y `REVISAR`.

Conteo actual en VAB: CERRADA 3.729 · CUMPLIDA 1.395 · INCUMPLIDA 743 · PENDIENTE TOTAL 238 · ATRASADA PARCIAL 181 · REVISAR 133 · ATRASADA TOTAL 47 · PENDIENTE PARCIAL 4.

## 2. Hallazgos (para validar con el desarrollador)

1. **La fórmula ESTADO de la hoja VAB mezcla filas de otra hoja.** En la fila 2 usa `G2`, `R2`, `T2`, `N2`, `K2` de VAB, pero desde la segunda condición usa `'VAB MP'!R4`, `N4`, `G4`, `U4`, `M4`: la hoja oculta de 2021, dos filas más abajo. Es decir, el estado de cada línea actual se calcula en parte con datos de **otra orden** de 2021. Los conteos de ESTADO de la tabla de arriba no son confiables.
2. La instrucción «filtrar la columna V (Importados) por vacíos» corresponde a la hoja vieja (donde `Importado = SI` si el número de documento tenía ≤ 5 dígitos). En VAB, `IMPORTADOS` vale PN/PE/AC y nunca está vacía.
3. **El query actual excluye proveedores `PE%`** (extranjeros), pero el Excel tiene 566 líneas PE: el Excel se generó con una versión anterior del query o con otro rango.
4. El query devuelve 4 columnas que el Excel no tiene: correo principal del proveedor, correos de todos sus contactos, nombre y correo del contacto de la OC (**datos personales**).
5. Observaciones técnicas del query (no son cambios todavía):
   - Las entradas (`PDN1`) se unen a la OC por `BaseRef = DocNum` sin filtrar `BaseType = 22` (orden de compra).
   - `ULTIMA_ENTRADA` y `ULTIMA_ENTRADA_POR_LINEA` filtran por `DocDueDate` de la **entrada** (`OPDN`), no de la OC.
   - `ULTIMA_ENTRADA_POR_LINEA` une `POR1 T3` sin relacionar la línea (`T3.LineNum = T1.BaseLine`).
   - `ENTRADAS_DE_MERCANCIA` se une pero no se usa en el resultado.
   - `PENDIENTE` solo se calcula para órdenes y líneas abiertas; en las cerradas queda nulo.
   - El rango de fechas (`@FECHAINI`/`@FECHAFIN`, sobre `DocDueDate` de la OC) se escribe a mano en SAP.
6. Columnas `U_HoraCompOC` y `U_FechaRecepcionMcia` (campos de usuario de SAP): 100 % vacías en el Excel actual.

## 3. Decisiones y preguntas

Resueltas (desarrollador, 2026-12-02):

1. El Excel es `VAB MP.xlsm` de Almacén MP.
2. VAB = Visor de Abastecimiento (de Materia Prima), según la hoja instrucciones.
3. La fuente es el query de SAP entregado ([query-sap-original.sql](../../fuentes/vab-mp/query-sap-original.sql)).
4. **Consulta + edición:** los datos vienen de SAP, pero el área podrá editar algunos campos (por ejemplo, cambiar el estado). Las ediciones viven en la app (Supabase), no en SAP. **Editables (2026-12-02): el estado y el correo del proveedor.** El estado editado a mano **queda fijo**: no se recalcula aunque cambien los datos de SAP. **Correos editables: todos** (correo principal del proveedor, correos de contactos del proveedor y correo del contacto de la OC). **El correo principal y los de contactos del proveedor se editan a nivel de proveedor** (se ven en todas sus órdenes). **El correo del contacto de la OC se edita a nivel de ese contacto** (`OCPR.CntctCode`): se ve en todas las OC de ese contacto y no afecta a otros contactos del mismo proveedor (2026-12-02).
5. **Historial de ambos** (2026-12-02): (a) de las **ediciones** (quién cambió qué, de qué valor a cuál y cuándo) y (b) **fotos de los datos de SAP en el tiempo** (cómo estaba cada línea de OC en cada corte). Fotos (2026-12-02): **se guardan todas las actualizaciones**, **se conservan siempre** y su uso es **medir el cumplimiento** (de proveedores). **Almacenamiento aprobado (2026-12-02): historial de cambios** — en cada actualización se compara con la anterior y solo se guarda la línea si algo cambió (qué cambió y cuándo). Permite reconstruir cualquier línea en cualquier fecha sin copiar las ~6.500 líneas cada vez.

7. **Misma reporting-api** de IndicadoresFirplak (mismo servidor, URL y token), con un **endpoint propio** de Logística (p. ej. `GET /api/v1/vab-mp`). La app de Logística necesitará `REPORTING_API_URL` y `REPORTING_API_TOKEN` en su entorno (solo servidor), y un proxy `src/app/api/vab-mp/route.ts` como el de Indicadores.

8. **reporting-api:** se sigue su convención (`bi/<tema>` para BI, `proyecto/<tema>` para proyectos, `deploy/<fecha>` para despliegues). Rama **`proyecto/vab-mp`** creada desde `origin/main` el 2026-12-02; push solo a esa rama y el desarrollador hace el merge a `main`. El despliegue sigue el procedimiento de la skill `crear-endpoint` de IndicadoresFirplak (copiar `dist/` al servidor; primero la API, después la app).

9. Dueño y usuario: Daniel Alfonso Cortés.

6. Actualización desde SAP: todos los días a las 11:30 a. m. (Colombia).
10. Commits en reporting-api firmados como **Milton Rendón <milton.rendon@firplak.com>** (configuración local de ese repo).

11. **Rango:** «los últimos dos años en curso» (2026-12-02). Confirmado: **año anterior y año actual completos** (hoy 01/01/2025–31/12/2026; en 2027 será 2026–2027), por fecha de entrega de la OC (`DocDueDate`).
12. **Proveedores PE (extranjeros) excluidos**, como el query (2026-12-02).
13. **Reglas de estado aprobadas por Daniel Alfonso Cortés** (2026-12-02), según la lectura de la fórmula: PENDIENTE TOTAL/PARCIAL y ATRASADA TOTAL/PARCIAL para líneas abiertas (nada o parte recibida; fecha de entrega por llegar o vencida); CUMPLIDA e INCUMPLIDA para líneas cerradas. INCUMPLIDA = línea cerrada **después** de la fecha de entrega (aunque haya llegado todo). **CERRADA y REVISAR se conservan** como estados (decisión del desarrollador): una línea puede estar cerrada sin ser cumplida ni incumplida.

14. **Query:** se corrigen en la versión del SP las observaciones técnicas de la sección 2 y, en la validación, se muestran las diferencias contra el query original para que Daniel decida con números. El original queda intacto en `fuentes/`.

15. Estado: la app lo **calcula** y la persona lo puede **cambiar a mano**; el manual queda fijo hasta que alguien lo **devuelve a automático**. Editar exige **motivo**. El cumplimiento se muestra **con y sin** las ediciones manuales (2026-12-02).

Abiertas: confirmar con Daniel CERRADA = sin entradas y fecha de entrega por línea (no afectan el script SQL: la tabla guarda ambas fechas y el estado se calcula en la API); zona horaria del servidor SQL (consulta entregada al desarrollador). (frecuencia, API a usar, ramas en reporting-api, dueño) y los hallazgos de la sección 2.

## 4. Diseño (aprobado por el desarrollador el 2026-12-02)

```text
SAP FIRPLAK_SA ──(job diario 11:30, SP)──► Planos_Symphony.dbo.Informe_vab_mp            foto actual
                                        └► Planos_Symphony.dbo.Informe_vab_mp_historial  versiones (solo cambios)
reporting-api (rama proyecto/vab-mp) ──► GET /api/v1/vab-mp            (líneas actuales)
                                     └► GET /api/v1/vab-mp/historial  (versiones de una línea / cumplimiento)
Supabase logistica (ediciones) ─┐
                                ├─► app Logística (servidor) une SAP + ediciones ─► pantalla
proxy src/app/api/vab-mp ───────┘
```

### 4.1 SQL Server (lo ejecuta el desarrollador)

| Pieza | Diseño |
|---|---|
| `dbo.Informe_vab_mp` | **Una fila por línea de OC** (`DocEntry`, `LineNum`). Columnas del query + `DocEntry`, `LineNum`, `CntctCode` (para editar el correo por contacto), `FechaCarga`. Sin proveedores `PE%`; OC con `DocDueDate` entre el 1 de enero del año anterior y el 31 de diciembre del año actual. Correos del proveedor y del contacto calculados en el SP. |
| `dbo.Informe_vab_mp_historial` | **Una fila por versión** de cada línea: mismas columnas + `ValidoDesde`, `ValidoHasta` (nula = versión vigente) y `TipoCambio` (`ALTA`, `CAMBIO`, `SALE_DEL_RANGO`). Se inserta solo si cambió algo (comparación por huella `HASHBYTES` de las columnas de datos). Nunca se borra. |
| `dbo.sp_Actualizar_Informe_vab_mp` | Arma el resultado en una tabla de carga, compara contra la versión vigente, cierra las versiones que cambiaron y abre las nuevas, e intercambia la foto actual sin dejar la API con la tabla vacía (como costo PT). Bitácora en `dbo.Cargas_Log` (`Proceso = 'Informe_vab_mp'`). `sp_getapplock` contra cargas simultáneas. |
| Job | `BI - VAB MP carga diaria`: todos los días a las **11:30** (hora del servidor; confirmar que está en hora de Colombia). |
| Correcciones al query (decisión 14) | Entradas unidas a la OC por `BaseType = 22` + `BaseEntry`/`BaseLine` en vez de solo `BaseRef = DocNum`; fecha de cierre por línea amarrada a su línea; filtros de fecha sobre la OC; se quita `ENTRADAS_DE_MERCANCIA` (no se usa). Validación: conteos y fechas del SP contra el query original. |

### 4.2 Estado (se calcula en la API, con la fecha del día)

El estado depende de «hoy» (una línea pasa de PENDIENTE a ATRASADA sin que cambie nada en SAP), así que no se guarda: se calcula en cada consulta, como el cumplimiento de liberación. El historial guarda los datos (recibido, pendiente, fechas), con los que el estado se puede recalcular para cualquier fecha.

| Estado | Regla propuesta |
|---|---|
| PENDIENTE TOTAL | Línea abierta, recibido = 0, hoy ≤ fecha de entrega |
| PENDIENTE PARCIAL | Línea abierta, 0 < recibido < cantidad, hoy ≤ fecha de entrega |
| ATRASADA TOTAL | Línea abierta, recibido = 0, hoy > fecha de entrega |
| ATRASADA PARCIAL | Línea abierta, 0 < recibido < cantidad, hoy > fecha de entrega |
| CUMPLIDA | Línea cerrada con fecha de cierre ≤ fecha de entrega |
| INCUMPLIDA | Línea cerrada con fecha de cierre > fecha de entrega |
| CERRADA | Línea cerrada a mano en SAP **por acuerdo con el proveedor** (p. ej., no tiene la MP y se cancela, o ya no es necesario mantenerla abierta) — confirmado por Daniel 2026-12-02. Regla: cerrada **sin ninguna entrada** de mercancía. Una línea cerrada a mano **con entrega parcial se mide por fecha** (CUMPLIDA/INCUMPLIDA) — Daniel, 2026-12-02. |
| REVISAR | Cualquier otro caso (p. ej., sin fecha de entrega, o abierta con todo recibido) |

«Fecha de entrega» = **la de cada línea**, `POR1.ShipDate` (columna «Fecha de entrega» del Excel) — confirmado por Daniel 2026-12-02. Para CUMPLIDA/INCUMPLIDA se compara la fecha de cierre de la línea (última entrada vigente) con esa fecha.

### 4.3 Ediciones (Supabase, schema `logistica`, con RLS @firplak.com)

| Tabla | Clave | Contenido |
|---|---|---|
| `vab_mp_estado_manual` | `doc_entry`, `line_num` | Estado fijado a mano (prevalece sobre el calculado) con **motivo obligatorio**. Se puede **quitar para volver al automático** (queda en el historial). |
| `vab_mp_correo_proveedor` | `card_code` | Correo principal y correos de contactos editados del proveedor |
| `vab_mp_correo_contacto` | `cntct_code` | Correo editado del contacto de la OC |
| `vab_mp_ediciones` | — | Historial de cada edición: tabla, clave, campo, valor anterior, valor nuevo, quién, cuándo (trigger; no se borra) |

**Unión:** el volumen es manejable (~15.000 líneas: 9.174 con entrega en 2025 y 5.915 en 2026, sección 0 del 2026-12-02), así que el servidor de la app trae las líneas de la API, aplica las ediciones de Supabase y luego filtra, resume y pagina (como el módulo de razones). Así un estado editado cuenta bien en filtros y resúmenes sin enviar las ediciones a SQL Server.

**Cumplimiento: se muestran ambas medidas** — con los estados editados a mano y solo con el cálculo desde SAP (decisión 2026-12-02).

### 4.4 Pantallas (para detallar después)

Visor de líneas con filtros (proveedor, estado, almacén, fechas, artículo) y edición de estado y correos; cumplimiento por proveedor a partir del historial; historial de una línea y de sus ediciones.

## 5. Scripts de SQL Server (entregados 2026-12-02; los ejecuta el desarrollador)

Servidor: SQL Server 2016 SP2 (13.0.5108.50), Enterprise, hora de Colombia (UTC-5). Sin funciones de 2017+.

| Script | Contenido |
|---|---|
| [`sql/vab-mp/01_informe_vab_mp.sql`](../../sql/vab-mp/01_informe_vab_mp.sql) | 0) verificación previa (tipos de `U_HoraCompOC`, `U_FechaRecepcionMcia` y columnas usadas; estructura de `Cargas_Log`; volumen) · 1) tablas `Informe_vab_mp`, `Informe_vab_mp_Carga`, `Informe_vab_mp_historial` · 2) `sp_Actualizar_Informe_vab_mp` con las correcciones C1–C5 · 3) primera carga · permisos de la API |
| [`sql/vab-mp/02_job_vab_mp.sql`](../../sql/vab-mp/02_job_vab_mp.sql) | Job `BI - VAB MP carga diaria`, todos los días 11:30, 2 reintentos cada 10 min |
| [`sql/vab-mp/03_validacion.sql`](../../sql/vab-mp/03_validacion.sql) | V1 bitácora · V2 volumen · V3 reglas de alcance · V4 historial e idempotencia · V5/V6 comparación contra el query original (efecto de C1–C5) |

Orden: sección 0 (enviar resultado; puede ajustar los tipos de dos columnas) → tablas y SP → primera carga → 03_validacion.sql (resultados aquí) → job.

Sección 0 (2026-12-02): `U_HoraCompOC` es `smallint` (HHMM) y `U_FechaRecepcionMcia` es `datetime` → la tabla los guarda con esos tipos. `Cargas_Log`: Id, Proceso nvarchar(50), Modo varchar(12), Inicio, Fin, Eliminados, Insertados, Error nvarchar(4000) — coincide con el SP. Volumen: 2025 = 9.174 líneas / 4.340 OC; 2026 = 5.915 líneas / 3.244 OC.

Primera carga (desarrollador, 2026-12-02): **2 segundos**. Validación (03_validacion.sql, desarrollador 2026-12-02):

| Consulta | Resultado |
|---|---|
| V1 bitácora | OK: 11:39:06–11:39:08 (2 s), 15.089 insertados, sin error |
| V2 volumen | 2025: 23 abiertas (12 OC, 9 proveedores) y 9.151 cerradas (4.332 OC); 2026: 324 abiertas (131 OC, 60 proveedores) y 5.591 cerradas (3.133 OC). Rango 2025-01-07 a 2026-12-28 |
| V3 alcance | OK: 0 PE, 0 fuera de rango, 0 recibido negativo. 447 líneas cerradas sin entrada (quedarían como CERRADA) |
| V4 historial | OK: 15.089 versiones ALTA vigentes |
| V5 vs. query original | OK en líneas: 15.089 = 15.089, 0 faltan. **307 líneas con Recibido distinto y 112 con fecha de cierre de línea distinta** por las correcciones C1–C4 (revisar con V6 y Daniel) |

V6 (muestra de 50 diferencias, 2026-12-02): todas explicadas por dos correcciones.

- **C2 — entradas canceladas:** el original contaba la entrada cancelada y su documento de cancelación (ambos con cantidad positiva en PDN1), así que el Recibido salía duplicado (p. ej., OC 2024816 línea 1: 28.000 vs. 14.000; OC 2025253: 64.000 vs. 32.000). También corría la fecha de cierre a la del documento de cancelación (1–3 días después). El valor nuevo cuenta solo entradas vigentes.
- **C4 — filtro por fecha de la entrada:** OC con entrega en 2025 recibidas en diciembre de 2024 (p. ej., OC 2024344, 2024380): el original filtraba la fecha de la entrada y las dejaba sin fecha de cierre (habrían quedado como CERRADA). El nuevo pone la fecha real.
- C1 no apareció en la muestra. Verificación sugerida a Daniel en SAP: OC 2024816 (cantidad recibida real) y OC 2024344 (fecha de la entrada).
- **Verificación OC 2024816 en SAP (desarrollador, 2026-12-02):** línea 1 pedía 14.000 y línea 2 15.000 (`OpenQty` 0, cerradas). Entradas del 31/01/2025: 37369 **cancelada** (`CANCELED = Y`) por 14.000 y 15.000, y 37381 válida (`N`) por 14.000 y 15.000 (se registró, se canceló y se volvió a registrar). Recibido real = lo pedido; el original mostraba 28.000 y 30.000. **C2 confirmada.** Daniel recordaba «28 mil»: es el valor inflado que mostraba el Excel.

## 6. Contrato del endpoint (aprobado por el desarrollador el 2026-12-02)

Repo `reporting-api`, rama `proyecto/vab-mp`. Mismo token (`REPORTING_API_TOKEN`), mismos errores (502 sin detalles internos) y variables nuevas `REPORT_VAB_MP_TABLE_SCHEMA=dbo`, `REPORT_VAB_MP_TABLE=Informe_vab_mp`, `REPORT_VAB_MP_HISTORY_TABLE=Informe_vab_mp_historial`.

**Diferencias con el patrón de facturación:** los filtros, resúmenes y la paginación los hace el servidor de la app de Logística, porque ahí se aplican las ediciones de Supabase (estado manual, correos) y un estado editado debe contar en filtros y resúmenes (decisión 4.3). La API entrega los datos completos; son ~15.000 líneas y cambian una vez al día, así que la app los guarda en memoria hasta la siguiente carga (`loadedAt`).

### `GET /api/v1/vab-mp` — foto actual

Sin parámetros. Respuesta:

```json
{
  "loadedAt": "2026-12-02T11:39:08",
  "today": "2026-12-02",
  "rows": [
    {
      "docEntry": 12345, "lineNum": 0,
      "orderNumber": 2024816, "lineNumber": 1,
      "supplierCode": "PN890800788-01", "contactCode": 321,
      "orderStatus": "Cerrada", "lineStatus": "Cerrada",
      "postingDate": "2025-01-10", "orderDueDate": "2025-01-31", "lineDueDate": "2025-01-31",
      "itemCode": "CMPD07-0006-000-0000", "itemDescription": "…",
      "quantity": 14000, "conversionFactor": 1, "received": 14000, "pending": null,
      "warehouse": "MP-01", "unitPrice": 120.5, "lineTotal": 1687000,
      "orderCloseDate": "2025-01-31", "lineCloseDate": "2025-01-31",
      "commitmentTime": "14:30", "goodsReceiptDate": null,
      "state": "CUMPLIDA"
    }
  ],
  "suppliers": { "PN890800788-01": { "name": "…", "email": "…", "contactEmails": "a@x.com; b@x.com" } },
  "contacts":  { "321": { "supplierCode": "PN890800788-01", "name": "…", "email": "…" } },
  "source": "Planos_Symphony.dbo.Informe_vab_mp"
}
```

- `state`: estado **calculado** con la fecha del servidor (`today`) y las reglas de la sección 4.2. La app lo reemplaza por el estado manual cuando existe.
- `suppliers` y `contacts` van aparte para no repetir los correos en cada línea; la app les aplica las ediciones.
- `commitmentTime`: `U_HoraCompOC` (HHMM) como `"HH:MM"`; `null` si no hay.

### `GET /api/v1/vab-mp/historial` — versiones de una línea

Parámetros: `docEntry`, `lineNum` (obligatorios). Respuesta: `versions` (de la más reciente a la más antigua) con `validFrom`, `validTo`, `changeType` (`ALTA`/`CAMBIO`), `closeReason` (`CAMBIO`/`NO_APARECE`), los mismos campos de datos de `rows` y `changedFields` (nombres de los campos que cambiaron frente a la versión anterior).

### `GET /api/v1/vab-mp/cumplimiento` — base para medir cumplimiento

Parámetros: `fechaDesde`, `fechaHasta` (obligatorios, por **fecha de entrega de la línea**), `proveedor` (opcional). Usa la **última versión** de cada línea en el historial, así incluye líneas que ya salieron de la foto actual (más de dos años). Respuesta: `rows` con `docEntry`, `lineNum`, `orderNumber`, `lineNumber`, `supplierCode`, `lineDueDate`, `lineStatus`, `lineCloseDate`, `quantity`, `received`, `state` (calculado con la misma regla) y `inCurrentSnapshot`. La app aplica los estados manuales y calcula las dos medidas (con y sin ediciones).

Regla de cumplimiento propuesta (a confirmar con Daniel en las pantallas): `CUMPLIDA / (CUMPLIDA + INCUMPLIDA)` sobre las líneas con fecha de entrega en el periodo; CERRADA (por acuerdo) no cuenta en el denominador.

## 7. Endpoints en reporting-api

- Job `BI - VAB MP carga diaria` creado por el desarrollador (2026-12-02).
- Código en la rama **`proyecto/vab-mp`** (commit `d212590`, firmado Milton Rendón): `src/vab-mp.ts` (módulo propio, como `liberacion.ts` y `semaforo.ts`), rutas en `src/server.ts`, variables `REPORT_VAB_MP_*` en `.env.example` y documentación en el README.
- **Bloqueo para desplegar (2026-12-02):** `main` de reporting-api **no compila** (23 errores: faltan en `types.ts` los tipos de PKT y Semáforo) y le faltan 15 commits que sí están en `deploy/2026-11-30` (estados financieros, NS plantas, refresco de facturación). `deploy/2026-11-30` compila sin errores y parece ser lo desplegado. Un `dist/` armado desde `main` quitaría esas funciones del servidor. Sobre `deploy/2026-11-30`, el commit del VAB MP tiene conflictos simples (listas de rutas, README, .env.example). Pendiente: decisión del desarrollador sobre la base del despliegue.
- Aparte (no es de este proyecto): en `main`, la ruta `/api/v1/semaforo-produccion` no está en la validación de rutas y respondería 404.
- **Base del despliegue resuelta (2026-12-02, decisión del desarrollador):** se unió `origin/deploy/2026-11-30` a `proyecto/vab-mp` (commit `29d9e8d`). `types.ts` y `db.ts` de deploy (main no tenía líneas propias); `server.ts`, README y `.env.example` de deploy más el VAB MP. Build sin errores, 4/4 pruebas, rutas 17 → 20. Al unir la rama a `main`, `main` recibe los 15 commits que le faltaban y vuelve a compilar.
- Paquete de despliegue: `Desktop/reporting-api-dist-29d9e8d.zip` (dist compilado limpio desde `29d9e8d`). Despliegue y prueba: `pendiente` (desarrollador).
- **Desplegado** por el desarrollador (2026-12-02). Prueba desde la app de Logística: `/vab-mp` 200 en 2,2 s (15.089 líneas, ~8,8 MB, 179 proveedores, 85 contactos); `/historial` 200 en 0,18 s; `/cumplimiento` 2026 200 en 0,24 s (5.649 líneas); fechas al revés → 400. OC 2024816 línea 1: 14.000 recibidas, CUMPLIDA. Estados: CUMPLIDA 12.364, INCUMPLIDA 1.931, CERRADA 447, PENDIENTE TOTAL 216, PENDIENTE PARCIAL 13, ATRASADA TOTAL 90, ATRASADA PARCIAL 25, REVISAR 3.

## 8. Ediciones en Supabase

Migración [`20261202_logistica_vab_mp_ediciones.sql`](../../supabase/migrations/20261202_logistica_vab_mp_ediciones.sql) aplicada (2026-12-02): `vab_mp_estado_manual` (motivo obligatorio, borrar = volver a automático), `vab_mp_correo_proveedor`, `vab_mp_correo_contacto` y `vab_mp_ediciones` (historial por trigger, solo lectura). Probado con sesiones simuladas: historial de FIJAR/CAMBIAR/QUITAR con el usuario puesto por la base; rechaza estado sin motivo, correo inválido, borrar el historial y cuentas que no son @firplak.com.

## 9. Módulo en la app (construido 2026-12-02)

Pantallas aprobadas por el desarrollador: Resumen (`/vab-mp`), Visor (`/vab-mp/visor`), Detalle de línea (`/vab-mp/linea?doc=&linea=`), Cumplimiento (`/vab-mp/cumplimiento`, por defecto el mes actual), Proveedores y correos (`/vab-mp/proveedores`) e Historial de ediciones (`/vab-mp/ediciones`).

- Datos: `src/lib/vab-mp/api.ts` (reporting-api, caché de 10 min en memoria del servidor; la foto pesa ~9 MB), `ediciones.ts` (Supabase, sin caché) y `datos.ts` (unión, filtros, orden por prioridad y cumplimiento). Acciones: `src/app/vab-mp/acciones.ts`.
- **Regla de cumplimiento** (decidida al construir, el desarrollador la puede cambiar): `CUMPLIDA ÷ (CUMPLIDA + INCUMPLIDA + ATRASADA TOTAL + ATRASADA PARCIAL)`, por fecha de entrega de la línea; PENDIENTE, CERRADA y REVISAR no cuentan. Se muestra con estados de SAP y con ajustes manuales. Código: `cuentaEnCumplimiento` en `src/lib/vab-mp/types.ts`.
- Correos: vacío en la edición = se usa el de SAP; igual a SAP = no se guarda edición.
- Verificado: lint, build, 6 rutas protegidas (redirigen al login sin sesión). Diciembre 2026 a la fecha: 256 líneas, 27 cumplidas, 0 incumplidas → 100 %. **Pantallas revisadas por el desarrollador con su sesión (2026-12-04).** La edición de estado y de correo de prueba desde la app no consta: `vab_mp_ediciones` está vacía (las reglas se probaron en la base, sección 8).

## 10. Seguimiento de entregas de proveedores (construido 2026-12-03)

Requerimiento: pedir al proveedor que confirme o reprograme la entrega antes de la fecha de la OC. **SAP no se modifica.**

- **Cuándo se pide:** fecha de entrega (`POR1.ShipDate`) − tiempo de aviso del proveedor (días calendario por decisión del desarrollador; configurable). Una solicitud agrupa las líneas de un proveedor con la misma fecha; un correo por proveedor y destinatario. Correo: el principal del proveedor (el editado en *Proveedores y correos* o el de SAP).
- **Motor** (`src/lib/entregas/motor.ts`): pg_cron (`logistica-entregas-motor`, `0 12-23 * * *` UTC = 7:00–18:00 Colombia) llama `POST /api/entregas/motor` con la clave `ENTREGAS_CRON_SECRET` guardada en Vault (`entregas_cron_secret`). Pasos: revisar contra SAP (recepciones, cierres, cambio de fecha → nueva solicitud), crear y enviar solicitudes desde la hora de envío, reintentar errores (máx. 5), recordatorios, «Sin confirmación» + aviso a Compras cuando pasa el día de entrega sin respuesta (el mismo día todavía puede responder). Una sola ejecución a la vez; idempotente por claves únicas.
- **Proveedor:** `/confirmar-entrega/<token>` sin sesión. Hora de llegada: lista de 6:00 a. m. a 3:00 p. m. (horario de recepción). El token (256 bits) solo se guarda en hash; abrir el enlace no registra nada, solo el POST del formulario (`logistica.entregas_responder`, bloquea la fila y evita respuestas dobles). Reenvíos y recordatorios generan un enlace nuevo y el anterior deja de servir.
- **Después de responder:** confirma → evento de calendario (Graph, Teams) para Almacén MP y correo; reprograma → correo a Compras y Almacén; Compras aprueba o rechaza en el panel (`entregas.aprobar`) → evento creado/actualizado y aviso.
- **Panel** (`/vab-mp/entregas`): solicitudes con KPIs y filtros, detalle con notificaciones e historial (aprobar, rechazar, reenviar), calendario día/semana/mes, tiempos de proveedores (`entregas.configurar` edita) y configuración con «Ejecutar ahora» y ejecuciones recientes.
- **Graph:** app de Entra de Logística con permisos de aplicación `Mail.Send` y `Calendars.ReadWrite` (decisión del desarrollador; se puede restringir a buzones con RBAC de Exchange). Variables: `GRAPH_CLIENT_ID`, `GRAPH_CLIENT_SECRET`, `APP_URL`.
- **Modo de pruebas:** todos los correos y eventos van a los correos de prueba con el destinatario real indicado. Arranca con correos y eventos apagados.
- **Unidad de medida:** `UnidadMedida` (POR1.unitMsr) agregada a `dbo.Informe_vab_mp` (`sql/vab-mp/05_unidad_medida.sql`) y al endpoint (`unitOfMeasure`). 32 líneas sin unidad en SAP.
- Teams (mensaje al chat): fase 2, no viable con permisos de aplicación; se evaluará con un flujo de Workflows.

## 11. Cierre (2026-12-04)

Cerrado por decisión del desarrollador después de revisar las ejecuciones en producción del 2026-12-04.

- **En producción:** visor, cumplimiento, ediciones (Supabase) y seguimiento de entregas. Primer día: 27 solicitudes, 21 correos a proveedores, 2 entregas confirmadas (evento de calendario y aviso a Almacén MP sin errores) y 1 solicitud cerrada sola por la conciliación con SAP (entrega recibida, de 11:30 a. m.). Ejecuciones de pg_cron de 9:00 a 13:00 sin errores.
- **Incidente del paso a producción** (vencimiento el mismo día) corregido y verificado: ver `log.md`, 2026-12-04.
- **Conciliación:** no hay KPIs del Excel para comparar (el Excel es una foto de SAP con una fórmula de estado defectuosa, sección 2). Se verificó contra SAP: OC 2024816 (C2) y conteo de estados de la sección 7.
- **Queda abierto (no bloquea el cierre):**
  - Primera edición real de estado o correo desde la app (hasta hoy no hay ninguna; sección 9).
  - `06. PLANEACIÓN DE ABASTECIMIENTO MP/SEGUIMIENTO OC/VAB.xlsx` no se revisó (sección 0).
  - Mensaje al chat de Teams: fase 2 (Workflows), cuando el desarrollador lo pida.
  - Correo de Compras para «Sin confirmación» y reprogramaciones: configurado en *Configuración de entregas*; cambiarlo ahí si cambia la persona.
