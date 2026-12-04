/*
  VAB MP · Segundo horario del job: 06:30 (hora del servidor = Colombia).

  Motivo: el motor de confirmación de entregas corre a las 07:00 y necesita
  las líneas abiertas del día. El horario de las 11:30 se conserva.

  Ejecuta: el desarrollador, en SQL Server (Planos_Symphony / msdb).
  Rollback:
    EXEC msdb.dbo.sp_detach_schedule @job_name = N'BI - VAB MP carga diaria', @schedule_name = N'Diario 06:30', @delete_unused_schedule = 1;
*/
USE msdb;
GO

IF NOT EXISTS (
    SELECT 1
    FROM msdb.dbo.sysjobs j
    INNER JOIN msdb.dbo.sysjobschedules js ON js.job_id = j.job_id
    INNER JOIN msdb.dbo.sysschedules s ON s.schedule_id = js.schedule_id
    WHERE j.name = N'BI - VAB MP carga diaria' AND s.name = N'Diario 06:30'
)
BEGIN
    EXEC msdb.dbo.sp_add_jobschedule
        @job_name          = N'BI - VAB MP carga diaria',
        @name              = N'Diario 06:30',
        @enabled           = 1,
        @freq_type         = 4,        -- Diario
        @freq_interval     = 1,        -- Todos los días
        @freq_subday_type  = 1,        -- Una vez, a la hora indicada
        @active_start_time = 063000;   -- 06:30:00 (HHMMSS)
END
GO

-- Verificación: deben salir los dos horarios (06:30 y 11:30) y la próxima ejecución.
SELECT j.name AS Job, s.name AS Horario, s.active_start_time, s.enabled,
       js.next_run_date, js.next_run_time
FROM msdb.dbo.sysjobs j
INNER JOIN msdb.dbo.sysjobschedules js ON js.job_id = j.job_id
INNER JOIN msdb.dbo.sysschedules s ON s.schedule_id = js.schedule_id
WHERE j.name = N'BI - VAB MP carga diaria'
ORDER BY s.active_start_time;
