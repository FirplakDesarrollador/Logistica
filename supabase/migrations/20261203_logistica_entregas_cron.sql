-- Programación del motor de entregas: pg_cron + pg_net llaman a POST /api/entregas/motor (Vercel)
-- cada hora entre las 7:00 y las 18:00 de Colombia (12:00–23:00 UTC). El motor decide qué hacer según
-- la configuración (hora de envío, correos activos); es seguro repetirlo.
--
-- La clave NO va en este archivo: se lee de Vault en cada ejecución. Crearla una vez en el SQL Editor:
--   select vault.create_secret('<valor de ENTREGAS_CRON_SECRET>', 'entregas_cron_secret', 'Clave del motor de entregas (Logística)');
-- Para cambiarla:
--   select vault.update_secret((select id from vault.secrets where name = 'entregas_cron_secret'), '<nuevo valor>');

create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function logistica.entregas_disparar_motor()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clave text;
begin
  select decrypted_secret into v_clave from vault.decrypted_secrets where name = 'entregas_cron_secret';
  if v_clave is null then
    raise warning 'Falta el secreto entregas_cron_secret en Vault: el motor de entregas no se disparó.';
    return null;
  end if;
  return net.http_post(
    url := 'https://logistica-livid.vercel.app/api/entregas/motor',
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_clave, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 300000
  );
end;
$$;

revoke all on function logistica.entregas_disparar_motor() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'logistica-entregas-motor';
select cron.schedule('logistica-entregas-motor', '0 12-23 * * *', 'select logistica.entregas_disparar_motor()');
