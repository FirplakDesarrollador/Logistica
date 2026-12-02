/*
  Validación del VAB MP (solo lectura). Ejecutar después de la primera carga y pegar los resultados en la ficha
  llm-wiki/excels/vab-mp.md (sección 5). Compara la tabla contra la lógica del query original
  (fuentes/vab-mp/query-sap-original.sql) en el MISMO rango y muestra el efecto de cada corrección C1–C5.
*/

USE [Planos_Symphony];
GO

/* V1. Bitácora: la última carga debe estar sin Error */
SELECT TOP (5) Proceso, Modo, Inicio, Fin, DATEDIFF(SECOND, Inicio, Fin) AS Segundos, Eliminados, Insertados, Error
FROM dbo.Cargas_Log WHERE Proceso = N'Informe_vab_mp' ORDER BY Inicio DESC;

/* V2. Volumen y rango de la foto actual */
SELECT YEAR(FechaEntregaOC) AS AnioEntregaOC, EstadoLinea, COUNT(1) AS Lineas, COUNT(DISTINCT NumeroOC) AS Ordenes,
       COUNT(DISTINCT CodigoProveedor) AS Proveedores, MIN(FechaEntregaOC) AS Desde, MAX(FechaEntregaOC) AS Hasta
FROM dbo.Informe_vab_mp
GROUP BY YEAR(FechaEntregaOC), EstadoLinea
ORDER BY 1, 2;

/* V3. Reglas de alcance: deben dar 0 */
SELECT
    SUM(CASE WHEN CodigoProveedor LIKE 'PE%' THEN 1 ELSE 0 END)                                   AS ProveedoresPE,
    SUM(CASE WHEN FechaEntregaOC <  DATEFROMPARTS(YEAR(GETDATE()) - 1, 1, 1)
               OR FechaEntregaOC >= DATEFROMPARTS(YEAR(GETDATE()) + 1, 1, 1) THEN 1 ELSE 0 END)    AS FueraDeRango,
    SUM(CASE WHEN Recibido < 0 THEN 1 ELSE 0 END)                                                  AS RecibidoNegativo,
    SUM(CASE WHEN EstadoLinea = N'Cerrada' AND FechaCierreLinea IS NULL THEN 1 ELSE 0 END)         AS CerradasSinEntrada  -- informativo: serían «CERRADA»
FROM dbo.Informe_vab_mp;

/* V4. Historial: después de la primera carga, todas las versiones son ALTA y vigentes */
SELECT TipoCambio, MotivoCierre, CASE WHEN ValidoHasta IS NULL THEN 'vigente' ELSE 'cerrada' END AS Version, COUNT(1) AS Filas
FROM dbo.Informe_vab_mp_historial
GROUP BY TipoCambio, MotivoCierre, CASE WHEN ValidoHasta IS NULL THEN 'vigente' ELSE 'cerrada' END;

-- V4b. Idempotencia: ejecutar de nuevo EXEC dbo.sp_Actualizar_Informe_vab_mp; sin cambios en SAP no debe abrir versiones nuevas
--      (salvo líneas que realmente cambiaron entre las dos cargas). Repetir V4 y comparar.

/* V5. Comparación contra el query original en el mismo rango ─────────────────────────────────────────────
   Recalcula Recibido y Fecha de cierre de línea con la lógica ORIGINAL y cuenta las diferencias por corrección. */
DECLARE @FECHAINI date = DATEFROMPARTS(YEAR(GETDATE()) - 1, 1, 1);
DECLARE @FECHAFIN date = DATEFROMPARTS(YEAR(GETDATE()), 12, 31);

WITH OC AS (   -- Igual que el original (BETWEEN sobre DocDueDate, sin PE, no canceladas)
    SELECT T0.DocNum, T0.DocEntry, T1.LineNum, T1.ItemCode
    FROM FIRPLAK_SA.dbo.OPOR T0
    INNER JOIN FIRPLAK_SA.dbo.POR1 T1 ON T0.DocEntry = T1.DocEntry
    INNER JOIN FIRPLAK_SA.dbo.OITM T2 ON T1.ItemCode = T2.ItemCode
    WHERE T0.DocDueDate BETWEEN @FECHAINI AND @FECHAFIN AND T0.Canceled = 'N' AND T0.CardCode NOT LIKE 'PE%'
),
RECIBIDA_ORIGINAL AS (
    SELECT T2.DocNum, T1.ItemCode, T1.BaseLine, SUM(T1.Quantity) AS CANTIDAD
    FROM FIRPLAK_SA.dbo.PDN1 T1
    INNER JOIN FIRPLAK_SA.dbo.OPOR T2 ON T1.BaseRef = T2.DocNum
    INNER JOIN FIRPLAK_SA.dbo.POR1 T3 ON T2.DocEntry = T3.DocEntry AND T1.ItemCode = T3.ItemCode AND T1.BaseLine = T3.LineNum
    WHERE T2.DocDueDate BETWEEN @FECHAINI AND @FECHAFIN
    GROUP BY T2.DocNum, T1.ItemCode, T1.BaseLine
),
UEPL_ORIGINAL AS (
    SELECT T1.BaseRef, T1.BaseLine, T1.ItemCode, MAX(T0.DocDate) AS FECHA
    FROM FIRPLAK_SA.dbo.OPDN T0
    INNER JOIN FIRPLAK_SA.dbo.PDN1 T1 ON T0.DocEntry = T1.DocEntry
    INNER JOIN FIRPLAK_SA.dbo.OPOR T2 ON T2.DocNum = T1.BaseRef
    INNER JOIN FIRPLAK_SA.dbo.POR1 T3 ON T2.DocEntry = T3.DocEntry
    WHERE T3.LineStatus = 'C' AND T0.DocDueDate BETWEEN @FECHAINI AND @FECHAFIN
    GROUP BY T1.BaseRef, T1.BaseLine, T1.ItemCode
),
COMPARA AS (
    SELECT
        o.DocEntry, o.LineNum,
        ISNULL(r.CANTIDAD, 0)              AS RecibidoOriginal,
        CAST(u.FECHA AS date)              AS CierreLineaOriginal,
        t.Recibido                         AS RecibidoNuevo,
        t.FechaCierreLinea                 AS CierreLineaNuevo,
        CASE WHEN t.DocEntry IS NULL THEN 1 ELSE 0 END AS FaltaEnTabla
    FROM OC o
    LEFT JOIN RECIBIDA_ORIGINAL r ON r.DocNum = o.DocNum AND r.BaseLine = o.LineNum AND r.ItemCode = o.ItemCode
    LEFT JOIN UEPL_ORIGINAL u     ON u.BaseRef = CONVERT(nvarchar(20), o.DocNum) AND u.BaseLine = o.LineNum AND u.ItemCode = o.ItemCode
    LEFT JOIN dbo.Informe_vab_mp t ON t.DocEntry = o.DocEntry AND t.LineNum = o.LineNum
)
SELECT
    COUNT(1)                                                                         AS LineasQueryOriginal,
    (SELECT COUNT(1) FROM dbo.Informe_vab_mp)                                        AS LineasTabla,
    SUM(FaltaEnTabla)                                                                AS LineasQueFaltanEnTabla,      -- debe ser 0
    SUM(CASE WHEN FaltaEnTabla = 0 AND RecibidoOriginal <> RecibidoNuevo THEN 1 ELSE 0 END)   AS RecibidoDistinto,  -- efecto de C1 y C2
    SUM(CASE WHEN FaltaEnTabla = 0 AND ISNULL(CierreLineaOriginal, '19000101') <> ISNULL(CierreLineaNuevo, '19000101')
             THEN 1 ELSE 0 END)                                                      AS CierreLineaDistinto           -- efecto de C1 a C4
FROM COMPARA;

/* V6. Diferencias contra el query original, con su causa (consulta independiente: ejecutar sola) ─────────
   Una fila por línea con Recibido o Fecha de cierre de línea distintos. Columnas de causa:
     RecibidoCancelado     entradas canceladas (OPDN.CANCELED <> 'N') de la línea: el original las sumaba (C2)
     RecibidoOtroBase      cantidades con BaseRef = número de OC pero que NO vienen de esa OC (BaseType <> 22
                           o BaseEntry <> DocEntry): el original las sumaba (C1)
     CierreLineaOtraLinea  1 si el original tomaba la fecha de cierre de otra línea cerrada de la misma OC (C3)
*/
DECLARE @FECHAINI date = DATEFROMPARTS(YEAR(GETDATE()) - 1, 1, 1);
DECLARE @FECHAFIN date = DATEFROMPARTS(YEAR(GETDATE()), 12, 31);

WITH OC AS (
    SELECT T0.DocNum, T0.DocEntry, T1.LineNum, T1.ItemCode, T1.LineStatus
    FROM FIRPLAK_SA.dbo.OPOR T0
    INNER JOIN FIRPLAK_SA.dbo.POR1 T1 ON T0.DocEntry = T1.DocEntry
    INNER JOIN FIRPLAK_SA.dbo.OITM T2 ON T1.ItemCode = T2.ItemCode
    WHERE T0.DocDueDate BETWEEN @FECHAINI AND @FECHAFIN AND T0.Canceled = 'N' AND T0.CardCode NOT LIKE 'PE%'
),
RECIBIDA_ORIGINAL AS (
    SELECT T2.DocNum, T1.ItemCode, T1.BaseLine, SUM(T1.Quantity) AS CANTIDAD
    FROM FIRPLAK_SA.dbo.PDN1 T1
    INNER JOIN FIRPLAK_SA.dbo.OPOR T2 ON T1.BaseRef = T2.DocNum
    INNER JOIN FIRPLAK_SA.dbo.POR1 T3 ON T2.DocEntry = T3.DocEntry AND T1.ItemCode = T3.ItemCode AND T1.BaseLine = T3.LineNum
    WHERE T2.DocDueDate BETWEEN @FECHAINI AND @FECHAFIN
    GROUP BY T2.DocNum, T1.ItemCode, T1.BaseLine
),
UEPL_ORIGINAL AS (
    SELECT T1.BaseRef, T1.BaseLine, T1.ItemCode, MAX(T0.DocDate) AS FECHA
    FROM FIRPLAK_SA.dbo.OPDN T0
    INNER JOIN FIRPLAK_SA.dbo.PDN1 T1 ON T0.DocEntry = T1.DocEntry
    INNER JOIN FIRPLAK_SA.dbo.OPOR T2 ON T2.DocNum = T1.BaseRef
    INNER JOIN FIRPLAK_SA.dbo.POR1 T3 ON T2.DocEntry = T3.DocEntry
    WHERE T3.LineStatus = 'C' AND T0.DocDueDate BETWEEN @FECHAINI AND @FECHAFIN
    GROUP BY T1.BaseRef, T1.BaseLine, T1.ItemCode
),
CANCELADAS AS (   -- C2: entradas canceladas o de cancelación de la línea
    SELECT d.BaseEntry, d.BaseLine, SUM(d.Quantity) AS Cantidad
    FROM FIRPLAK_SA.dbo.PDN1 d INNER JOIN FIRPLAK_SA.dbo.OPDN h ON h.DocEntry = d.DocEntry
    WHERE d.BaseType = 22 AND h.CANCELED <> 'N'
    GROUP BY d.BaseEntry, d.BaseLine
),
OTRO_BASE AS (    -- C1: misma referencia (número) pero otro documento base
    SELECT o.DocEntry, o.LineNum, SUM(d.Quantity) AS Cantidad
    FROM OC o
    INNER JOIN FIRPLAK_SA.dbo.PDN1 d ON d.BaseRef = CONVERT(nvarchar(20), o.DocNum) AND d.BaseLine = o.LineNum AND d.ItemCode = o.ItemCode
    WHERE NOT (d.BaseType = 22 AND d.BaseEntry = o.DocEntry)
    GROUP BY o.DocEntry, o.LineNum
),
COMPARA AS (
    SELECT
        o.DocEntry, o.LineNum, o.LineStatus,
        ISNULL(r.CANTIDAD, 0)     AS RecibidoOriginal,
        t.Recibido                AS RecibidoNuevo,
        ISNULL(c.Cantidad, 0)     AS RecibidoCancelado,
        ISNULL(b.Cantidad, 0)     AS RecibidoOtroBase,
        CAST(u.FECHA AS date)     AS CierreLineaOriginal,
        t.FechaCierreLinea        AS CierreLineaNuevo
    FROM OC o
    LEFT JOIN RECIBIDA_ORIGINAL r ON r.DocNum = o.DocNum AND r.BaseLine = o.LineNum AND r.ItemCode = o.ItemCode
    LEFT JOIN UEPL_ORIGINAL u     ON u.BaseRef = CONVERT(nvarchar(20), o.DocNum) AND u.BaseLine = o.LineNum AND u.ItemCode = o.ItemCode
    LEFT JOIN CANCELADAS c        ON c.BaseEntry = o.DocEntry AND c.BaseLine = o.LineNum
    LEFT JOIN OTRO_BASE b         ON b.DocEntry = o.DocEntry AND b.LineNum = o.LineNum
    INNER JOIN dbo.Informe_vab_mp t ON t.DocEntry = o.DocEntry AND t.LineNum = o.LineNum
)
SELECT TOP (50)
    t.NumeroOC, t.NumeroLinea, t.CodigoProveedor, t.CodigoArticulo, c.LineStatus AS EstadoLineaSAP,
    c.RecibidoOriginal, c.RecibidoNuevo, c.RecibidoCancelado, c.RecibidoOtroBase,
    c.CierreLineaOriginal, c.CierreLineaNuevo,
    CASE
        WHEN c.RecibidoOriginal <> c.RecibidoNuevo AND c.RecibidoCancelado <> 0 AND c.RecibidoOtroBase <> 0 THEN 'C1+C2'
        WHEN c.RecibidoOriginal <> c.RecibidoNuevo AND c.RecibidoCancelado <> 0 THEN 'C2 entradas canceladas'
        WHEN c.RecibidoOriginal <> c.RecibidoNuevo AND c.RecibidoOtroBase  <> 0 THEN 'C1 otro documento base'
        WHEN c.RecibidoOriginal <> c.RecibidoNuevo THEN 'Recibido: revisar'
        WHEN c.LineStatus = 'O' AND c.CierreLineaOriginal IS NOT NULL THEN 'C3 cierre de otra línea (línea abierta)'
        WHEN c.CierreLineaNuevo IS NULL AND c.CierreLineaOriginal IS NOT NULL THEN 'C3/C2 sin entrada válida propia'
        WHEN c.CierreLineaOriginal IS NULL AND c.CierreLineaNuevo IS NOT NULL THEN 'C4 entrada fuera del rango de la OC'
        ELSE 'Cierre: revisar (C3/C4)'
    END AS CausaProbable
FROM COMPARA c
INNER JOIN dbo.Informe_vab_mp t ON t.DocEntry = c.DocEntry AND t.LineNum = c.LineNum
WHERE c.RecibidoOriginal <> c.RecibidoNuevo
   OR ISNULL(c.CierreLineaOriginal, '19000101') <> ISNULL(c.CierreLineaNuevo, '19000101')
ORDER BY t.NumeroOC, t.NumeroLinea;

-- Resumen por causa: cambia el SELECT TOP (50) ... ORDER BY de arriba por:
-- SELECT CausaProbable, COUNT(1) AS Lineas FROM ( <mismo SELECT sin TOP ni ORDER BY> ) x GROUP BY CausaProbable;
