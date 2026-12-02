/*
  Job de SQL Server Agent: carga diaria del VAB MP a las 11:30 (el servidor está en hora de Colombia, UTC-5).
  Ficha: llm-wiki/excels/vab-mp.md (decisión 6).
  Requisitos: dbo.sp_Actualizar_Informe_vab_mp creado (01_informe_vab_mp.sql) y una primera carga correcta
  validada con 03_validacion.sql. Lo ejecuta el desarrollador con permisos en msdb.
  Propietario: el login que ejecuta el script. Si los demás jobs de BI usan otro (p. ej., sa), cámbialo en @owner_login_name.
  Rollback:  EXEC msdb.dbo.sp_delete_job @job_name = N'BI - VAB MP carga diaria', @delete_unused_schedule = 1;
*/

USE [msdb];
GO

DECLARE @JobId binary(16);
DECLARE @Rc int;

IF EXISTS (SELECT 1 FROM msdb.dbo.sysjobs WHERE name = N'BI - VAB MP carga diaria')
BEGIN
    RAISERROR (N'El job "BI - VAB MP carga diaria" ya existe. Bórralo primero (ver rollback) o revisa su configuración.', 16, 1);
    RETURN;
END

BEGIN TRANSACTION;

EXEC @Rc = msdb.dbo.sp_add_job
    @job_name      = N'BI - VAB MP carga diaria',
    @enabled       = 1,
    @description   = N'Actualiza Planos_Symphony.dbo.Informe_vab_mp (líneas de OC de MP desde FIRPLAK_SA, sin proveedores PE, año anterior y actual) y agrega al historial las líneas que cambiaron. Bitácora en dbo.Cargas_Log (Proceso = Informe_vab_mp). App de Logística.',
    @category_name = N'[Uncategorized (Local)]',
    -- @owner_login_name = N'sa',
    @notify_level_eventlog = 2,   -- Registra en el log de eventos de Windows si falla
    @job_id        = @JobId OUTPUT;
IF @Rc <> 0 GOTO Error;

EXEC @Rc = msdb.dbo.sp_add_jobstep
    @job_id            = @JobId,
    @step_name         = N'Actualizar Informe_vab_mp',
    @step_id           = 1,
    @subsystem         = N'TSQL',
    @database_name     = N'Planos_Symphony',
    @command           = N'EXEC dbo.sp_Actualizar_Informe_vab_mp;',
    @retry_attempts    = 2,        -- Una sola carga al día: si falla (p. ej., bloqueo), reintenta
    @retry_interval    = 10,       -- minutos entre reintentos
    @on_success_action = 1,        -- Terminar con éxito
    @on_fail_action    = 2;        -- Terminar con error (queda en Cargas_Log y en el historial del job)
IF @Rc <> 0 GOTO Error;

EXEC @Rc = msdb.dbo.sp_add_jobschedule
    @job_id            = @JobId,
    @name              = N'Diario 11:30',
    @enabled           = 1,
    @freq_type         = 4,        -- Diario
    @freq_interval     = 1,        -- Todos los días
    @freq_subday_type  = 1,        -- Una vez, a la hora indicada
    @active_start_time = 113000;   -- 11:30:00 (HHMMSS), hora del servidor = Colombia
IF @Rc <> 0 GOTO Error;

EXEC @Rc = msdb.dbo.sp_add_jobserver
    @job_id      = @JobId,
    @server_name = N'(local)';
IF @Rc <> 0 GOTO Error;

COMMIT TRANSACTION;
PRINT N'Job "BI - VAB MP carga diaria" creado.';
GOTO Fin;

Error:
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    RAISERROR (N'No se pudo crear el job; no quedó nada a medias.', 16, 1);
Fin:
GO

/* ───────────── Verificación (solo lectura) ───────────── */
-- SELECT j.name, j.enabled, s.name AS horario, js.next_run_date, js.next_run_time
-- FROM msdb.dbo.sysjobs j
-- INNER JOIN msdb.dbo.sysjobschedules js ON js.job_id = j.job_id
-- INNER JOIN msdb.dbo.sysschedules s ON s.schedule_id = js.schedule_id
-- WHERE j.name = N'BI - VAB MP carga diaria';
--
-- SELECT TOP (10) * FROM Planos_Symphony.dbo.Cargas_Log WHERE Proceso = N'Informe_vab_mp' ORDER BY Inicio DESC;
