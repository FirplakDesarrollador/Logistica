/*
  VAB MP · Unidad de medida (POR1.unitMsr) para el correo de confirmación de entregas.

  Qué hace:
    1. Agrega la columna UnidadMedida al final de dbo.Informe_vab_mp y de dbo.Informe_vab_mp_Carga
       (las dos tablas deben quedar iguales para el ALTER TABLE ... SWITCH del SP).
    2. Después de este script, ejecutar de nuevo 01_informe_vab_mp.sql completo: es idempotente
       (las tablas ya existen) y actualiza el SP con CREATE OR ALTER.
    3. Ejecutar el SP una vez para llenar la columna:  EXEC dbo.sp_Actualizar_Informe_vab_mp;

  La unidad NO entra en la huella: agregarla no crea versiones nuevas en dbo.Informe_vab_mp_historial.
  Ejecuta: el desarrollador, en Planos_Symphony.
  Rollback (después de restaurar el SP anterior):
    ALTER TABLE dbo.Informe_vab_mp DROP COLUMN UnidadMedida;
    ALTER TABLE dbo.Informe_vab_mp_Carga DROP COLUMN UnidadMedida;
*/
USE Planos_Symphony;
GO

-- 0. Comprobación: la columna existe en SAP (debe salir 1 fila).
SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH
FROM FIRPLAK_SA.INFORMATION_SCHEMA.COLUMNS
WHERE TABLE_NAME = 'POR1' AND COLUMN_NAME = 'unitMsr';
GO

IF COL_LENGTH(N'dbo.Informe_vab_mp', N'UnidadMedida') IS NULL
    ALTER TABLE dbo.Informe_vab_mp ADD UnidadMedida nvarchar(100) NULL;
GO
IF COL_LENGTH(N'dbo.Informe_vab_mp_Carga', N'UnidadMedida') IS NULL
    ALTER TABLE dbo.Informe_vab_mp_Carga ADD UnidadMedida nvarchar(100) NULL;
GO

-- Verificación: las dos tablas con la columna en la misma posición.
SELECT OBJECT_NAME(object_id) AS Tabla, column_id, name
FROM sys.columns
WHERE object_id IN (OBJECT_ID(N'dbo.Informe_vab_mp'), OBJECT_ID(N'dbo.Informe_vab_mp_Carga'))
  AND name = N'UnidadMedida';
GO

-- Después de ejecutar 01_informe_vab_mp.sql y el SP:
-- SELECT TOP (20) NumeroOC, CodigoArticulo, Cantidad, UnidadMedida FROM dbo.Informe_vab_mp WHERE EstadoLinea = N'Abierta';
-- SELECT UnidadMedida, COUNT(1) AS Lineas FROM dbo.Informe_vab_mp GROUP BY UnidadMedida ORDER BY Lineas DESC;
