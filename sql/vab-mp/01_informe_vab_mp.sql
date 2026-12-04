/*
  VAB MP (Visor de Abastecimiento de Materia Prima): tabla de informe, historial de cambios y SP de carga diaria.
  Ficha: llm-wiki/excels/vab-mp.md (secciones 3 y 4). Query de origen: fuentes/vab-mp/query-sap-original.sql

  Servidor: SQL Server 2016 SP2 (13.0), hora de Colombia (UTC-5). Sin funciones de 2017+ (STRING_AGG, TRIM).
  El SP lee FIRPLAK_SA (SAP Business One, misma instancia) con nombres de tres partes.

  Qué hace:
    - dbo.Informe_vab_mp            Foto actual: una fila por línea de OC (DocEntry, LineNum).
    - dbo.Informe_vab_mp_Carga      Misma estructura; se usa para el intercambio (SWITCH).
    - dbo.Informe_vab_mp_historial  Una fila por VERSIÓN de cada línea. Solo se agrega una versión cuando algo
                                    cambió (huella SHA2_256 de las columnas de datos). Nunca se borra.
    - dbo.sp_Actualizar_Informe_vab_mp  Carga diaria (job a las 11:30, ver 02_job_vab_mp.sql).

  Alcance (decisiones del desarrollador, 2026-12-02):
    - OC no canceladas, sin proveedores 'PE%' (extranjeros).
    - Fecha de entrega de la OC (OPOR.DocDueDate) en el año anterior o el actual, completos.
    - El ESTADO no se guarda: depende de la fecha del día y se calcula en la API.

  Correcciones frente al query original (decisión 14; la validación de 03_validacion.sql muestra las diferencias):
    C1. Entradas unidas a la línea de OC por BaseType = 22, BaseEntry = DocEntry y BaseLine = LineNum
        (antes: BaseRef = DocNum, sin verificar que el documento base sea una OC).
    C2. Solo entradas no canceladas (OPDN.CANCELED = 'N') en Recibido y en las fechas de cierre
        (antes, Recibido sumaba también entradas canceladas).
    C3. Fecha de cierre de línea: última entrada de ESA línea (antes, la unión con POR1 no amarraba la línea).
    C4. Sin filtro por la fecha de vencimiento de la entrada (antes se filtraba OPDN.DocDueDate con el rango de la OC).
    C5. Se quita ENTRADAS_DE_MERCANCIA (no se usaba en el resultado).

  Revisión y ejecución: SOLO el desarrollador.
  Orden: 0) verificación (enviar resultado)  1) tablas  2) SP  3) primera carga  4) 03_validacion.sql  5) job
  Rollback: DROP PROCEDURE dbo.sp_Actualizar_Informe_vab_mp;
            DROP TABLE dbo.Informe_vab_mp, dbo.Informe_vab_mp_Carga, dbo.Informe_vab_mp_historial;
*/

USE [Planos_Symphony];
GO

/* ───────────── 0. Verificación previa (solo lectura; enviar el resultado antes de seguir) ─────────────
   Tipos de los campos de usuario que trae el query y de las columnas usadas, para definir la tabla sin suponer. */
/*
SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH, NUMERIC_PRECISION, NUMERIC_SCALE
FROM FIRPLAK_SA.INFORMATION_SCHEMA.COLUMNS
WHERE (TABLE_NAME = 'OPOR' AND COLUMN_NAME IN ('U_HoraCompOC', 'U_FechaRecepcionMcia', 'CardCode', 'CardName', 'CANCELED', 'CntctCode'))
   OR (TABLE_NAME = 'POR1' AND COLUMN_NAME IN ('ItemCode', 'Dscription', 'Quantity', 'NumPerMsr', 'unitMsr', 'WhsCode', 'Price', 'LineTotal', 'ShipDate'))
   OR (TABLE_NAME = 'OCRD' AND COLUMN_NAME = 'E_Mail')
   OR (TABLE_NAME = 'OCPR' AND COLUMN_NAME IN ('Name', 'E_MailL'))
ORDER BY TABLE_NAME, COLUMN_NAME;

-- Bitácora existente (debe tener: Proceso, Modo, Inicio, Fin, Eliminados, Insertados, Error)
SELECT COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH, IS_NULLABLE
FROM Planos_Symphony.INFORMATION_SCHEMA.COLUMNS
WHERE TABLE_NAME = 'Cargas_Log'
ORDER BY ORDINAL_POSITION;

-- Volumen esperado (líneas que entrarán en la tabla)
SELECT YEAR(o.DocDueDate) AS AnioEntrega, COUNT_BIG(1) AS Lineas, COUNT(DISTINCT o.DocEntry) AS Ordenes
FROM FIRPLAK_SA.dbo.OPOR o WITH (NOLOCK)
INNER JOIN FIRPLAK_SA.dbo.POR1 l WITH (NOLOCK) ON l.DocEntry = o.DocEntry
INNER JOIN FIRPLAK_SA.dbo.OITM i WITH (NOLOCK) ON i.ItemCode = l.ItemCode
WHERE o.CANCELED = 'N' AND o.CardCode NOT LIKE 'PE%'
  AND o.DocDueDate >= DATEFROMPARTS(YEAR(GETDATE()) - 1, 1, 1)
  AND o.DocDueDate <  DATEFROMPARTS(YEAR(GETDATE()) + 1, 1, 1)
GROUP BY YEAR(o.DocDueDate);
*/

/* ───────────── 1. Tablas ─────────────
   Informe_vab_mp e Informe_vab_mp_Carga deben tener exactamente las mismas columnas e índices (SWITCH).
   Si cambias una, cambia la otra. Tipos verificados con la sección 0 el 2026-12-02. */

IF OBJECT_ID(N'dbo.Informe_vab_mp', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.Informe_vab_mp (
        DocEntry                 int            NOT NULL,   -- OPOR.DocEntry (clave interna de la OC)
        LineNum                  int            NOT NULL,   -- POR1.LineNum (clave interna de la línea)
        NumeroOC                 int            NOT NULL,   -- OPOR.DocNum
        NumeroLinea              int            NOT NULL,   -- POR1.VisOrder + 1 (como lo ve el usuario)
        CodigoProveedor          nvarchar(50)   NOT NULL,   -- OPOR.CardCode
        NombreProveedor          nvarchar(200)  NULL,       -- OPOR.CardName
        EstadoOrden              nvarchar(10)   NOT NULL,   -- 'Abierta' | 'Cerrada'
        EstadoLinea              nvarchar(10)   NOT NULL,   -- 'Abierta' | 'Cerrada'
        FechaContabilizacion     date           NULL,       -- OPOR.DocDate
        FechaEntregaOC           date           NULL,       -- OPOR.DocDueDate (filtro del rango)
        FechaEntregaLinea        date           NULL,       -- POR1.ShipDate («Fecha de entrega» del Excel)
        CodigoArticulo           nvarchar(50)   NOT NULL,
        DescripcionArticulo      nvarchar(200)  NULL,
        Cantidad                 decimal(19, 6) NOT NULL,
        FactorConversion         decimal(19, 6) NULL,
        Recibido                 decimal(19, 6) NOT NULL,   -- Suma de entradas no canceladas de la línea (C1, C2)
        Pendiente                decimal(19, 6) NULL,       -- Cantidad - Recibido, solo si OC y línea están abiertas (como el query)
        Almacen                  nvarchar(20)   NULL,
        PrecioUnidad             decimal(19, 6) NULL,
        TotalML                  decimal(19, 6) NULL,
        FechaCierreOrden         date           NULL,       -- Última entrada de la OC, si la OC está cerrada
        FechaCierreLinea         date           NULL,       -- Última entrada de la línea, si la línea está cerrada (C3)
        HoraCompromisoOC         smallint       NULL,       -- OPOR.U_HoraCompOC: smallint HHMM de SAP (1430 = 14:30)
        FechaRecepcionMercancia  datetime2(0)   NULL,       -- OPOR.U_FechaRecepcionMcia (datetime en SAP)
        CodigoContactoOC         int            NULL,       -- OPOR.CntctCode (para editar el correo por contacto)
        NombreContactoOC         nvarchar(100)  NULL,
        CorreoContactoOC         nvarchar(200)  NULL,
        CorreoProveedor          nvarchar(200)  NULL,       -- OCRD.E_Mail
        CorreosContactosProveedor nvarchar(max) NULL,       -- Todos los OCPR.E_MailL del proveedor, separados por '; '
        Huella                   binary(32)     NOT NULL,   -- SHA2_256 de las columnas de datos (detecta cambios)
        FechaCarga               datetime2(0)   NOT NULL,
        UnidadMedida             nvarchar(100)  NULL,       -- POR1.unitMsr (agregada el 2026-12-03; fuera de la huella)
        CONSTRAINT PK_Informe_vab_mp PRIMARY KEY CLUSTERED (DocEntry, LineNum)
    );
    CREATE NONCLUSTERED INDEX IX_Informe_vab_mp_Proveedor ON dbo.Informe_vab_mp (CodigoProveedor) INCLUDE (EstadoLinea, FechaEntregaLinea);
END
GO

IF OBJECT_ID(N'dbo.Informe_vab_mp_Carga', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.Informe_vab_mp_Carga (
        DocEntry                 int            NOT NULL,
        LineNum                  int            NOT NULL,
        NumeroOC                 int            NOT NULL,
        NumeroLinea              int            NOT NULL,
        CodigoProveedor          nvarchar(50)   NOT NULL,
        NombreProveedor          nvarchar(200)  NULL,
        EstadoOrden              nvarchar(10)   NOT NULL,
        EstadoLinea              nvarchar(10)   NOT NULL,
        FechaContabilizacion     date           NULL,
        FechaEntregaOC           date           NULL,
        FechaEntregaLinea        date           NULL,
        CodigoArticulo           nvarchar(50)   NOT NULL,
        DescripcionArticulo      nvarchar(200)  NULL,
        Cantidad                 decimal(19, 6) NOT NULL,
        FactorConversion         decimal(19, 6) NULL,
        Recibido                 decimal(19, 6) NOT NULL,
        Pendiente                decimal(19, 6) NULL,
        Almacen                  nvarchar(20)   NULL,
        PrecioUnidad             decimal(19, 6) NULL,
        TotalML                  decimal(19, 6) NULL,
        FechaCierreOrden         date           NULL,
        FechaCierreLinea         date           NULL,
        HoraCompromisoOC         smallint       NULL,       -- OPOR.U_HoraCompOC: smallint HHMM de SAP (1430 = 14:30)
        FechaRecepcionMercancia  datetime2(0)   NULL,       -- OPOR.U_FechaRecepcionMcia (datetime en SAP)
        CodigoContactoOC         int            NULL,
        NombreContactoOC         nvarchar(100)  NULL,
        CorreoContactoOC         nvarchar(200)  NULL,
        CorreoProveedor          nvarchar(200)  NULL,
        CorreosContactosProveedor nvarchar(max) NULL,
        Huella                   binary(32)     NOT NULL,
        FechaCarga               datetime2(0)   NOT NULL,
        UnidadMedida             nvarchar(100)  NULL,
        CONSTRAINT PK_Informe_vab_mp_Carga PRIMARY KEY CLUSTERED (DocEntry, LineNum)
    );
    CREATE NONCLUSTERED INDEX IX_Informe_vab_mp_Carga_Proveedor ON dbo.Informe_vab_mp_Carga (CodigoProveedor) INCLUDE (EstadoLinea, FechaEntregaLinea);
END
GO

IF OBJECT_ID(N'dbo.Informe_vab_mp_historial', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.Informe_vab_mp_historial (
        DocEntry                 int            NOT NULL,
        LineNum                  int            NOT NULL,
        ValidoDesde              datetime2(0)   NOT NULL,   -- Carga en la que apareció esta versión
        ValidoHasta              datetime2(0)   NULL,       -- Carga en la que dejó de ser vigente (NULL = vigente)
        TipoCambio               varchar(10)    NOT NULL,   -- 'ALTA' (primera vez) | 'CAMBIO'
        MotivoCierre             varchar(12)    NULL,       -- 'CAMBIO' | 'NO_APARECE' (salió del rango, se canceló o cambió de proveedor)
        NumeroOC                 int            NOT NULL,
        NumeroLinea              int            NOT NULL,
        CodigoProveedor          nvarchar(50)   NOT NULL,
        NombreProveedor          nvarchar(200)  NULL,
        EstadoOrden              nvarchar(10)   NOT NULL,
        EstadoLinea              nvarchar(10)   NOT NULL,
        FechaContabilizacion     date           NULL,
        FechaEntregaOC           date           NULL,
        FechaEntregaLinea        date           NULL,
        CodigoArticulo           nvarchar(50)   NOT NULL,
        DescripcionArticulo      nvarchar(200)  NULL,
        Cantidad                 decimal(19, 6) NOT NULL,
        FactorConversion         decimal(19, 6) NULL,
        Recibido                 decimal(19, 6) NOT NULL,
        Pendiente                decimal(19, 6) NULL,
        Almacen                  nvarchar(20)   NULL,
        PrecioUnidad             decimal(19, 6) NULL,
        TotalML                  decimal(19, 6) NULL,
        FechaCierreOrden         date           NULL,
        FechaCierreLinea         date           NULL,
        HoraCompromisoOC         smallint       NULL,       -- OPOR.U_HoraCompOC: smallint HHMM de SAP (1430 = 14:30)
        FechaRecepcionMercancia  datetime2(0)   NULL,       -- OPOR.U_FechaRecepcionMcia (datetime en SAP)
        CodigoContactoOC         int            NULL,
        NombreContactoOC         nvarchar(100)  NULL,
        CorreoContactoOC         nvarchar(200)  NULL,
        CorreoProveedor          nvarchar(200)  NULL,
        CorreosContactosProveedor nvarchar(max) NULL,
        Huella                   binary(32)     NOT NULL,
        CONSTRAINT PK_Informe_vab_mp_historial PRIMARY KEY CLUSTERED (DocEntry, LineNum, ValidoDesde)
    );
    -- Versión vigente de cada línea (comparación en cada carga)
    CREATE NONCLUSTERED INDEX IX_Informe_vab_mp_historial_Vigente
        ON dbo.Informe_vab_mp_historial (DocEntry, LineNum) INCLUDE (Huella) WHERE ValidoHasta IS NULL;
    -- Cumplimiento por proveedor en el tiempo
    CREATE NONCLUSTERED INDEX IX_Informe_vab_mp_historial_Proveedor
        ON dbo.Informe_vab_mp_historial (CodigoProveedor, ValidoDesde)
        INCLUDE (EstadoLinea, FechaEntregaLinea, FechaCierreLinea, Cantidad, Recibido);
END
GO

/* ───────────── 2. SP de carga diaria ─────────────
   El historial tiene un índice filtrado: el SP debe crearse con ANSI_NULLS y QUOTED_IDENTIFIER en ON
   (quedan guardados con el SP y aplican también cuando lo ejecuta el job del Agente). */
SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Actualizar_Informe_vab_mp
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @Inicio     datetime2(0) = sysdatetime();
    DECLARE @Desde      date = DATEFROMPARTS(YEAR(@Inicio) - 1, 1, 1);   -- 1 de enero del año anterior
    DECLARE @Hasta      date = DATEFROMPARTS(YEAR(@Inicio) + 1, 1, 1);   -- exclusivo: hasta el 31 de diciembre del año actual
    DECLARE @Eliminados int = 0;
    DECLARE @Insertados int = 0;
    DECLARE @Bloqueo    int;

    -- Evita dos cargas simultáneas (por ejemplo, el job y una ejecución manual).
    EXEC @Bloqueo = sp_getapplock
        @Resource = N'sp_Actualizar_Informe_vab_mp', @LockMode = N'Exclusive',
        @LockOwner = N'Session', @LockTimeout = 0;
    IF @Bloqueo < 0
    BEGIN
        INSERT INTO dbo.Cargas_Log (Proceso, Modo, Inicio, Fin, Eliminados, Insertados, Error)
        VALUES (N'Informe_vab_mp', N'DIARIA', @Inicio, sysdatetime(), 0, 0, N'Omitida: ya hay una carga en curso.');
        RETURN;
    END

    BEGIN TRY
        DROP TABLE IF EXISTS #Lineas, #Entradas, #Contactos, #Nuevo;

        /* ── Paso 1. Líneas de OC del rango (CTE «OC» del query original) ── */
        SELECT
            o.DocEntry, l.LineNum, o.DocNum, l.VisOrder,
            o.CardCode, o.CardName, o.DocStatus, l.LineStatus,
            CAST(o.DocDate AS date)    AS DocDate,
            CAST(o.DocDueDate AS date) AS DocDueDate,
            CAST(l.ShipDate AS date)   AS ShipDate,
            l.ItemCode, l.Dscription, l.Quantity, l.NumPerMsr, l.WhsCode, l.Price, l.LineTotal, l.unitMsr,
            o.U_HoraCompOC                                AS HoraCompromisoOC,
            CAST(o.U_FechaRecepcionMcia AS datetime2(0)) AS FechaRecepcionMercancia,
            o.CntctCode
        INTO #Lineas
        FROM FIRPLAK_SA.dbo.OPOR o WITH (NOLOCK)
        INNER JOIN FIRPLAK_SA.dbo.POR1 l WITH (NOLOCK) ON l.DocEntry = o.DocEntry
        INNER JOIN FIRPLAK_SA.dbo.OITM i WITH (NOLOCK) ON i.ItemCode = l.ItemCode
        WHERE o.CANCELED = 'N'
          AND o.CardCode NOT LIKE 'PE%'
          AND o.DocDueDate >= @Desde
          AND o.DocDueDate <  @Hasta;

        CREATE UNIQUE CLUSTERED INDEX IX_Lineas ON #Lineas (DocEntry, LineNum);

        /* ── Paso 2. Entradas de mercancía por línea (C1, C2, C3, C4) ── */
        SELECT
            d.BaseEntry AS DocEntry,
            d.BaseLine  AS LineNum,
            SUM(d.Quantity)            AS Recibido,
            MAX(CAST(h.DocDate AS date)) AS UltimaEntrada
        INTO #Entradas
        FROM FIRPLAK_SA.dbo.PDN1 d WITH (NOLOCK)
        INNER JOIN FIRPLAK_SA.dbo.OPDN h WITH (NOLOCK) ON h.DocEntry = d.DocEntry
        WHERE d.BaseType = 22          -- El documento base es una orden de compra
          AND h.CANCELED = 'N'
          AND EXISTS (SELECT 1 FROM #Lineas x WHERE x.DocEntry = d.BaseEntry AND x.LineNum = d.BaseLine)
        GROUP BY d.BaseEntry, d.BaseLine;

        CREATE UNIQUE CLUSTERED INDEX IX_Entradas ON #Entradas (DocEntry, LineNum);

        /* ── Paso 3. Correos de todos los contactos de cada proveedor (FOR XML PATH: SQL Server 2016) ── */
        SELECT
            p.CardCode,
            STUFF((
                SELECT DISTINCT N'; ' + LTRIM(RTRIM(c.E_MailL))
                FROM FIRPLAK_SA.dbo.OCPR c WITH (NOLOCK)
                WHERE c.CardCode = p.CardCode
                  AND c.E_MailL IS NOT NULL
                  AND LTRIM(RTRIM(c.E_MailL)) <> N''
                FOR XML PATH(''), TYPE
            ).value('.', 'nvarchar(max)'), 1, 2, N'') AS Correos
        INTO #Contactos
        FROM (SELECT DISTINCT CardCode FROM #Lineas) p;

        /* ── Paso 4. Resultado con la huella de cambios ── */
        SELECT
            l.DocEntry,
            l.LineNum,
            l.DocNum                                   AS NumeroOC,
            l.VisOrder + 1                             AS NumeroLinea,
            LTRIM(RTRIM(l.CardCode))                   AS CodigoProveedor,
            LTRIM(RTRIM(l.CardName))                   AS NombreProveedor,
            CASE WHEN l.DocStatus = 'C' THEN N'Cerrada' ELSE N'Abierta' END  AS EstadoOrden,
            CASE WHEN l.LineStatus = 'C' THEN N'Cerrada' ELSE N'Abierta' END AS EstadoLinea,
            l.DocDate                                  AS FechaContabilizacion,
            l.DocDueDate                               AS FechaEntregaOC,
            l.ShipDate                                 AS FechaEntregaLinea,
            l.ItemCode                                 AS CodigoArticulo,
            l.Dscription                               AS DescripcionArticulo,
            CAST(l.Quantity AS decimal(19, 6))         AS Cantidad,
            CAST(l.NumPerMsr AS decimal(19, 6))        AS FactorConversion,
            CAST(ISNULL(e.Recibido, 0) AS decimal(19, 6)) AS Recibido,
            CASE WHEN l.DocStatus = 'O' AND l.LineStatus = 'O'
                 THEN CAST(l.Quantity - ISNULL(e.Recibido, 0) AS decimal(19, 6)) END AS Pendiente,
            l.WhsCode                                  AS Almacen,
            CAST(l.Price AS decimal(19, 6))            AS PrecioUnidad,
            CAST(l.LineTotal AS decimal(19, 6))        AS TotalML,
            CASE WHEN l.DocStatus = 'C'
                 THEN (SELECT MAX(e2.UltimaEntrada) FROM #Entradas e2 WHERE e2.DocEntry = l.DocEntry) END AS FechaCierreOrden,
            CASE WHEN l.LineStatus = 'C' THEN e.UltimaEntrada END AS FechaCierreLinea,
            l.HoraCompromisoOC,
            l.FechaRecepcionMercancia,
            l.CntctCode                                AS CodigoContactoOC,
            ct.Name                                    AS NombreContactoOC,
            NULLIF(LTRIM(RTRIM(ct.E_MailL)), N'')      AS CorreoContactoOC,
            NULLIF(LTRIM(RTRIM(pr.E_Mail)), N'')       AS CorreoProveedor,
            NULLIF(cc.Correos, N'')                    AS CorreosContactosProveedor,
            NULLIF(LTRIM(RTRIM(l.unitMsr)), N'')       AS UnidadMedida
        INTO #Nuevo
        FROM #Lineas l
        LEFT JOIN #Entradas e ON e.DocEntry = l.DocEntry AND e.LineNum = l.LineNum
        LEFT JOIN FIRPLAK_SA.dbo.OCRD pr WITH (NOLOCK) ON pr.CardCode = l.CardCode
        LEFT JOIN #Contactos cc ON cc.CardCode = l.CardCode
        LEFT JOIN FIRPLAK_SA.dbo.OCPR ct WITH (NOLOCK) ON ct.CntctCode = l.CntctCode AND ct.CardCode = l.CardCode
        OPTION (RECOMPILE);

        SELECT @Insertados = COUNT(1) FROM #Nuevo;
        IF @Insertados = 0
            THROW 50001, N'La consulta no devolvió líneas; se conserva la carga anterior.', 1;

        TRUNCATE TABLE dbo.Informe_vab_mp_Carga;
        INSERT INTO dbo.Informe_vab_mp_Carga (
            DocEntry, LineNum, NumeroOC, NumeroLinea, CodigoProveedor, NombreProveedor, EstadoOrden, EstadoLinea,
            FechaContabilizacion, FechaEntregaOC, FechaEntregaLinea, CodigoArticulo, DescripcionArticulo,
            Cantidad, FactorConversion, Recibido, Pendiente, Almacen, PrecioUnidad, TotalML,
            FechaCierreOrden, FechaCierreLinea, HoraCompromisoOC, FechaRecepcionMercancia,
            CodigoContactoOC, NombreContactoOC, CorreoContactoOC, CorreoProveedor, CorreosContactosProveedor,
            Huella, FechaCarga, UnidadMedida)
        SELECT
            n.DocEntry, n.LineNum, n.NumeroOC, n.NumeroLinea, n.CodigoProveedor, n.NombreProveedor, n.EstadoOrden, n.EstadoLinea,
            n.FechaContabilizacion, n.FechaEntregaOC, n.FechaEntregaLinea, n.CodigoArticulo, n.DescripcionArticulo,
            n.Cantidad, n.FactorConversion, n.Recibido, n.Pendiente, n.Almacen, n.PrecioUnidad, n.TotalML,
            n.FechaCierreOrden, n.FechaCierreLinea, n.HoraCompromisoOC, n.FechaRecepcionMercancia,
            n.CodigoContactoOC, n.NombreContactoOC, n.CorreoContactoOC, n.CorreoProveedor, n.CorreosContactosProveedor,
            -- Huella: todas las columnas de datos (no FechaCarga). '|' separa y '∅' distingue NULL de vacío.
            HASHBYTES('SHA2_256', CONCAT(
                n.NumeroOC, N'|', n.NumeroLinea, N'|', n.CodigoProveedor, N'|', ISNULL(n.NombreProveedor, N'∅'), N'|',
                n.EstadoOrden, N'|', n.EstadoLinea, N'|',
                ISNULL(CONVERT(nchar(10), n.FechaContabilizacion, 23), N'∅'), N'|',
                ISNULL(CONVERT(nchar(10), n.FechaEntregaOC, 23), N'∅'), N'|',
                ISNULL(CONVERT(nchar(10), n.FechaEntregaLinea, 23), N'∅'), N'|',
                n.CodigoArticulo, N'|', ISNULL(n.DescripcionArticulo, N'∅'), N'|',
                n.Cantidad, N'|', ISNULL(CONVERT(nvarchar(40), n.FactorConversion), N'∅'), N'|',
                n.Recibido, N'|', ISNULL(CONVERT(nvarchar(40), n.Pendiente), N'∅'), N'|', ISNULL(n.Almacen, N'∅'), N'|',
                ISNULL(CONVERT(nvarchar(40), n.PrecioUnidad), N'∅'), N'|', ISNULL(CONVERT(nvarchar(40), n.TotalML), N'∅'), N'|',
                ISNULL(CONVERT(nchar(10), n.FechaCierreOrden, 23), N'∅'), N'|',
                ISNULL(CONVERT(nchar(10), n.FechaCierreLinea, 23), N'∅'), N'|',
                ISNULL(CONVERT(nvarchar(10), n.HoraCompromisoOC), N'∅'), N'|', ISNULL(CONVERT(nchar(19), n.FechaRecepcionMercancia, 120), N'∅'), N'|',
                ISNULL(CONVERT(nvarchar(20), n.CodigoContactoOC), N'∅'), N'|', ISNULL(n.NombreContactoOC, N'∅'), N'|',
                ISNULL(n.CorreoContactoOC, N'∅'), N'|', ISNULL(n.CorreoProveedor, N'∅'), N'|',
                ISNULL(n.CorreosContactosProveedor, N'∅'))),
            @Inicio,
            n.UnidadMedida   -- fuera de la huella: agregarla no crea versiones nuevas en el historial
        FROM #Nuevo n;

        /* ── Paso 5. Historial e intercambio, en una sola transacción ── */
        BEGIN TRANSACTION;

            -- 5a. Cierra las versiones vigentes que cambiaron o que ya no aparecen.
            UPDATE h
               SET ValidoHasta  = @Inicio,
                   MotivoCierre = CASE WHEN c.DocEntry IS NULL THEN 'NO_APARECE' ELSE 'CAMBIO' END
              FROM dbo.Informe_vab_mp_historial h
              LEFT JOIN dbo.Informe_vab_mp_Carga c ON c.DocEntry = h.DocEntry AND c.LineNum = h.LineNum
             WHERE h.ValidoHasta IS NULL
               AND (c.DocEntry IS NULL OR c.Huella <> h.Huella);

            -- 5b. Abre una versión para las líneas nuevas o que cambiaron (las que no tienen versión vigente).
            INSERT INTO dbo.Informe_vab_mp_historial (
                DocEntry, LineNum, ValidoDesde, ValidoHasta, TipoCambio, MotivoCierre,
                NumeroOC, NumeroLinea, CodigoProveedor, NombreProveedor, EstadoOrden, EstadoLinea,
                FechaContabilizacion, FechaEntregaOC, FechaEntregaLinea, CodigoArticulo, DescripcionArticulo,
                Cantidad, FactorConversion, Recibido, Pendiente, Almacen, PrecioUnidad, TotalML,
                FechaCierreOrden, FechaCierreLinea, HoraCompromisoOC, FechaRecepcionMercancia,
                CodigoContactoOC, NombreContactoOC, CorreoContactoOC, CorreoProveedor, CorreosContactosProveedor, Huella)
            SELECT
                c.DocEntry, c.LineNum, @Inicio, NULL,
                CASE WHEN EXISTS (SELECT 1 FROM dbo.Informe_vab_mp_historial a
                                  WHERE a.DocEntry = c.DocEntry AND a.LineNum = c.LineNum) THEN 'CAMBIO' ELSE 'ALTA' END,
                NULL,
                c.NumeroOC, c.NumeroLinea, c.CodigoProveedor, c.NombreProveedor, c.EstadoOrden, c.EstadoLinea,
                c.FechaContabilizacion, c.FechaEntregaOC, c.FechaEntregaLinea, c.CodigoArticulo, c.DescripcionArticulo,
                c.Cantidad, c.FactorConversion, c.Recibido, c.Pendiente, c.Almacen, c.PrecioUnidad, c.TotalML,
                c.FechaCierreOrden, c.FechaCierreLinea, c.HoraCompromisoOC, c.FechaRecepcionMercancia,
                c.CodigoContactoOC, c.NombreContactoOC, c.CorreoContactoOC, c.CorreoProveedor, c.CorreosContactosProveedor, c.Huella
            FROM dbo.Informe_vab_mp_Carga c
            WHERE NOT EXISTS (SELECT 1 FROM dbo.Informe_vab_mp_historial v
                              WHERE v.DocEntry = c.DocEntry AND v.LineNum = c.LineNum AND v.ValidoHasta IS NULL);

            -- 5c. Intercambio: la foto actual queda vacía solo dentro de la transacción.
            SELECT @Eliminados = COUNT(1) FROM dbo.Informe_vab_mp WITH (TABLOCKX);
            TRUNCATE TABLE dbo.Informe_vab_mp;
            ALTER TABLE dbo.Informe_vab_mp_Carga SWITCH TO dbo.Informe_vab_mp;

        COMMIT TRANSACTION;

        INSERT INTO dbo.Cargas_Log (Proceso, Modo, Inicio, Fin, Eliminados, Insertados, Error)
        VALUES (N'Informe_vab_mp', N'DIARIA', @Inicio, sysdatetime(), @Eliminados, @Insertados, NULL);

        DROP TABLE IF EXISTS #Lineas, #Entradas, #Contactos, #Nuevo;
        EXEC sp_releaseapplock @Resource = N'sp_Actualizar_Informe_vab_mp', @LockOwner = N'Session';
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;

        INSERT INTO dbo.Cargas_Log (Proceso, Modo, Inicio, Fin, Eliminados, Insertados, Error)
        VALUES (N'Informe_vab_mp', N'DIARIA', @Inicio, sysdatetime(), 0, 0, LEFT(ERROR_MESSAGE(), 4000));

        EXEC sp_releaseapplock @Resource = N'sp_Actualizar_Informe_vab_mp', @LockOwner = N'Session';
        THROW;
    END CATCH
END
GO

/* ───────────── 3. Primera carga (la ejecuta el desarrollador) ───────────── */
-- EXEC dbo.sp_Actualizar_Informe_vab_mp;
-- SELECT TOP (5) * FROM dbo.Cargas_Log WHERE Proceso = N'Informe_vab_mp' ORDER BY Inicio DESC;

/* ───────────── Permisos de la API ─────────────
   La reporting-api solo necesita leer. Si su usuario de base de datos no es db_datareader en Planos_Symphony:
   GRANT SELECT ON dbo.Informe_vab_mp TO [<usuario de la API>];
   GRANT SELECT ON dbo.Informe_vab_mp_historial TO [<usuario de la API>];
*/
