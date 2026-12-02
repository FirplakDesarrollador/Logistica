---
status: en-migracion
fase: 1
updated: 2026-12-02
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

11. **Rango:** «los últimos dos años en curso» (2026-12-02). Interpretación por confirmar: desde el 1 de enero del año anterior hasta hoy, por fecha de entrega de la OC.
12. **Proveedores PE (extranjeros) excluidos**, como el query (2026-12-02).
13. **Reglas de estado aprobadas por Daniel Alfonso Cortés** (2026-12-02), según la lectura de la fórmula: PENDIENTE TOTAL/PARCIAL y ATRASADA TOTAL/PARCIAL para líneas abiertas (nada o parte recibida; fecha de entrega por llegar o vencida); CUMPLIDA e INCUMPLIDA para líneas cerradas. Por precisar: el criterio exacto de INCUMPLIDA y qué hacer con CERRADA/REVISAR.

Abiertas: precisiones de 11 y 13, y las observaciones técnicas del query (sección 2). (frecuencia, API a usar, ramas en reporting-api, dueño) y los hallazgos de la sección 2.
