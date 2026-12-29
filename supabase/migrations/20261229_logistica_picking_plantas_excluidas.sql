-- Las plantas de Calidad y la planta «Todos» no pueden recibir traslados (decisión del desarrollador, 2026-12-29).
-- Se quitan de la lista para asignar a un almacén y la tabla las rechaza.
-- Cubre «Calidad», «Marmol (Calidad)», «Muebles (Calidad)», «Fibra (Calidad)» y «Todos».

alter table logistica.picking_almacen_plantas drop constraint if exists picking_almacen_plantas_planta_permitida;
alter table logistica.picking_almacen_plantas add constraint picking_almacen_plantas_planta_permitida
  check (planta !~* 'calidad' and lower(trim(planta)) <> 'todos');

create or replace function logistica.picking_plantas()
returns table (planta text, activos bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select e.planta::text, count(*)
  from talento_humano.empleados e
  where e.activo is true and e.planta is not null
    and e.planta::text !~* 'calidad' and lower(trim(e.planta::text)) <> 'todos'
    and logistica.tiene_permiso('picking-traslados.consultar')
  group by e.planta
  order by e.planta
$$;
