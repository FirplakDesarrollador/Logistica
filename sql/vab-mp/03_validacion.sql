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

/* V6. Muestra de diferencias (hasta 50) para revisarlas con Daniel en SAP */
-- Repetir el bloque V5 cambiando el SELECT final por:
-- SELECT TOP (50) c.*, t.NumeroOC, t.NumeroLinea, t.CodigoArticulo, t.EstadoLinea
-- FROM COMPARA c JOIN dbo.Informe_vab_mp t ON t.DocEntry = c.DocEntry AND t.LineNum = c.LineNum
-- WHERE c.RecibidoOriginal <> c.RecibidoNuevo
--    OR ISNULL(c.CierreLineaOriginal, '19000101') <> ISNULL(c.CierreLineaNuevo, '19000101')
-- ORDER BY t.NumeroOC, t.NumeroLinea;
