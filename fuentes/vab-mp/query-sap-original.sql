-- Query de SAP Business One (base FIRPLAK_SA) que alimenta el Excel «VAB MP» (Visor de Abastecimiento de MP).
-- Entregado por el desarrollador el 2026-12-02. Copia literal: NO modificar este archivo.
-- Los cambios y la versión para la tabla de informe van en sql/vab-mp/. Análisis: llm-wiki/excels/vab-mp.md

/* Select From [dbo].[OPOR] p1 */

DECLARE @FECHAINI DATETIME;

/* Where */
SET @FECHAINI =
/* p0.DocDueDate */
/*'[%0]'*/
'20260101';

/* Select From [dbo].[OPOR] p1 */

DECLARE @FECHAFIN DATETIME;

/* Where */
SET @FECHAFIN =
/* p1.DocDueDate */
/*'[%1]'*/
'20261111';


WITH OC AS
(
    SELECT
        T0.CardCode,
        T0.CardName,
        T0.DocNum,
        T0.DocEntry,
        T0.DocStatus,
        T0.CntctCode,
        T1.VisOrder,
        T1.LineNum,
        T1.LineStatus,
        T0.DocDate,
        T1.ItemCode,
        T1.Dscription,
        T1.Quantity,
        T1.NumPerMsr,
        T1.WhsCode,
        T1.Price,
        T1.LineTotal,
        T1.ShipDate,
        T0.U_HoraCompOC,
        T0.U_FechaRecepcionMcia

    FROM OPOR T0

    INNER JOIN POR1 T1
        ON T0.DocEntry = T1.DocEntry

    INNER JOIN OITM T2
        ON T1.ItemCode = T2.ItemCode

    WHERE
        T0.DocDueDate BETWEEN @FECHAINI AND @FECHAFIN
        AND T0.Canceled = 'N'

        -- EXCLUIR PROVEEDORES QUE INICIEN POR PE
        AND T0.CardCode NOT LIKE 'PE%'
),

ENTRADAS_DE_MERCANCIA AS
(
    SELECT
        T1.BaseRef,
        T1.ItemCode,
        T1.Dscription,
        T1.BaseLine,
        MAX(T0.DocDate) AS FECHA

    FROM OPDN T0

    INNER JOIN PDN1 T1
        ON T0.DocEntry = T1.DocEntry

    INNER JOIN OPOR T2
        ON T2.DocNum = T1.BaseRef

    WHERE
        T0.Canceled = 'N'

    GROUP BY
        T1.BaseRef,
        T1.ItemCode,
        T1.Dscription,
        T1.BaseLine
),

ULTIMA_ENTRADA AS
(
    SELECT
        T1.BaseRef,
        MAX(T0.DocDate) AS FECHA

    FROM OPDN T0

    INNER JOIN PDN1 T1
        ON T0.DocEntry = T1.DocEntry

    INNER JOIN OPOR T2
        ON T2.DocNum = T1.BaseRef

    WHERE
        T2.DocStatus = 'C'
        AND T0.DocDueDate BETWEEN @FECHAINI AND @FECHAFIN

    GROUP BY
        T1.BaseRef
),

ULTIMA_ENTRADA_POR_LINEA AS
(
    SELECT
        T1.BaseRef,
        T1.BaseLine,
        T1.ItemCode,
        MAX(T0.DocDate) AS FECHA

    FROM OPDN T0

    INNER JOIN PDN1 T1
        ON T0.DocEntry = T1.DocEntry

    INNER JOIN OPOR T2
        ON T2.DocNum = T1.BaseRef

    INNER JOIN POR1 T3
        ON T2.DocEntry = T3.DocEntry

    WHERE
        T3.LineStatus = 'C'
        AND T0.DocDueDate BETWEEN @FECHAINI AND @FECHAFIN

    GROUP BY
        T1.BaseRef,
        T1.BaseLine,
        T1.ItemCode
),

PENDIENTE AS
(
    SELECT
        DOCNUM,
        ITEMCODE,
        LINENUM,
        SUM(CANTIDAD) AS TOTAL

    FROM
    (
        -- ORDENES DE COMPRA
        SELECT
            T0.DocNum,
            T1.LineNum,
            T1.ItemCode,
            ISNULL(T1.Quantity, 0) AS CANTIDAD

        FROM OPOR T0

        INNER JOIN POR1 T1
            ON T0.DocEntry = T1.DocEntry

        WHERE
            T0.DocStatus = 'O'
            AND T1.LineStatus = 'O'

        UNION ALL

        -- ENTRADAS DE MERCANCIA
        SELECT
            T2.DocNum,
            T1.BaseLine AS LineNum,
            T1.ItemCode,
            T1.Quantity * -1 AS CANTIDAD

        FROM PDN1 T1

        INNER JOIN OPOR T2
            ON T1.BaseRef = T2.DocNum

        INNER JOIN POR1 T3
            ON T2.DocEntry = T3.DocEntry
            AND T1.ItemCode = T3.ItemCode
            AND T1.BaseLine = T3.LineNum

        WHERE
            T2.DocStatus = 'O'
            AND T3.LineStatus = 'O'

    ) T

    GROUP BY
        T.DocNum,
        T.LineNum,
        T.ItemCode
),

RECIBIDA AS
(
    SELECT
        T2.DocNum,
        T1.ItemCode,
        T1.BaseLine,
        SUM(T1.Quantity) AS CANTIDAD

    FROM PDN1 T1

    INNER JOIN OPOR T2
        ON T1.BaseRef = T2.DocNum

    INNER JOIN POR1 T3
        ON T2.DocEntry = T3.DocEntry
        AND T1.ItemCode = T3.ItemCode
        AND T1.BaseLine = T3.LineNum

    WHERE
        T2.DocDueDate BETWEEN @FECHAINI AND @FECHAFIN

    GROUP BY
        T2.DocNum,
        T1.ItemCode,
        T1.BaseLine
),

-- CORREOS DE TODOS LOS CONTACTOS DEL PROVEEDOR
CORREOS_PROVEEDOR AS
(
    SELECT
        P.CardCode,

        STUFF(
            (
                SELECT DISTINCT
                    '; ' + LTRIM(RTRIM(C.E_MailL))

                FROM OCPR C

                WHERE
                    C.CardCode = P.CardCode
                    AND C.E_MailL IS NOT NULL
                    AND LTRIM(RTRIM(C.E_MailL)) <> ''

                FOR XML PATH(''), TYPE

            ).value('.', 'NVARCHAR(MAX)'),
            1,
            2,
            ''
        ) AS CORREOS_CONTACTOS

    FROM OCRD P

    WHERE
        P.CardType = 'S'
)


SELECT
    O.CardCode,
    O.CardName,
    O.DocNum,

    CASE
        WHEN O.DocStatus = 'C' THEN 'Cerrada'
        ELSE 'Abierta'
    END AS 'Estado de la Orden',

    O.VisOrder + 1 AS 'Número de linea',

    CASE
        WHEN O.LineStatus = 'C' THEN 'Cerrada'
        ELSE 'Abierta'
    END AS 'Estado de la linea',

    O.DocDate,

    O.ItemCode AS 'Código de Artículo',

    O.Dscription AS 'Descripción del artículo',

    O.Quantity AS 'Cantidad',

    O.NumPerMsr AS 'Factor de Conversión',

    R.CANTIDAD AS 'Recibido',

    P.TOTAL AS 'Pendiente',

    O.WhsCode AS 'Almacén',

    O.Price AS 'Precio por unidad',

    O.LineTotal AS 'Total (ML)',

    O.ShipDate AS 'Fecha de entrega',

    U.FECHA AS 'Fecha Cierre de Orden',

    UEPL.FECHA AS 'Fecha Cierre de Linea',

    O.U_HoraCompOC,

    O.U_FechaRecepcionMcia,

    -- CORREOS DEL PROVEEDOR
    PROV.E_Mail AS 'Correo Principal Proveedor',

    CP.CORREOS_CONTACTOS AS 'Correos Contactos Proveedor',

    -- CONTACTO ASIGNADO A LA ORDEN DE COMPRA
    CONTACTO.Name AS 'Nombre Contacto OC',

    CONTACTO.E_MailL AS 'Correo Contacto OC'


FROM OC O

LEFT JOIN ULTIMA_ENTRADA U
    ON O.DocNum = U.BaseRef

LEFT JOIN PENDIENTE P
    ON O.DocNum = P.DocNum
    AND O.LineNum = P.LineNum
    AND O.ItemCode = P.ItemCode

LEFT JOIN RECIBIDA R
    ON O.DocNum = R.DocNum
    AND O.LineNum = R.BaseLine
    AND O.ItemCode = R.ItemCode

LEFT JOIN ENTRADAS_DE_MERCANCIA EM
    ON O.DocNum = EM.BaseRef
    AND O.ItemCode = EM.ItemCode
    AND O.LineNum = EM.BaseLine

LEFT JOIN ULTIMA_ENTRADA_POR_LINEA UEPL
    ON O.DocNum = UEPL.BaseRef
    AND O.LineNum = UEPL.BaseLine
    AND O.ItemCode = UEPL.ItemCode

-- DATOS MAESTROS DEL PROVEEDOR
LEFT JOIN OCRD PROV
    ON O.CardCode = PROV.CardCode

-- CORREOS DE CONTACTOS DEL PROVEEDOR
LEFT JOIN CORREOS_PROVEEDOR CP
    ON O.CardCode = CP.CardCode

-- CONTACTO ASIGNADO A LA ORDEN DE COMPRA
LEFT JOIN OCPR CONTACTO
    ON O.CntctCode = CONTACTO.CntctCode
    AND O.CardCode = CONTACTO.CardCode

ORDER BY
    O.DocNum,
    O.VisOrder;
