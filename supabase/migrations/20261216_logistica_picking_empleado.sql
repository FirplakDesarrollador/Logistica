-- Un empleado activo por id (para validar en el servidor a quién se eligió como receptor).
-- Igual que picking_empleados_activos: solo nombre, cargo, área y planta; exige el permiso «entregar».
-- No se modifica nada en talento_humano.
create or replace function logistica.picking_empleado(p_id bigint)
returns table (id bigint, nombre text, cargo text, area text, planta text)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, e."nombreCompleto"::text, e.cargo::text, e.area::text, e.planta::text
  from talento_humano.empleados e
  where e.id = p_id
    and e.activo is true
    and logistica.tiene_permiso('picking-traslados.entregar')
$$;
revoke all on function logistica.picking_empleado(bigint) from public, anon;
grant execute on function logistica.picking_empleado(bigint) to authenticated;
