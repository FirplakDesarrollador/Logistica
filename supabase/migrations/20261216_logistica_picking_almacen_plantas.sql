-- Regla del desarrollador (2026-12-16): quien recibe debe ser de la planta a la que va la mercancía.
-- Relación almacén de destino (SAP) → plantas de talento_humano.empleados. Catálogo editable con el
-- permiso «picking-traslados.pasillos». Un almacén sin plantas asignadas no se puede entregar hasta configurarlo.
-- Carga inicial: solo las relaciones que el nombre del almacén en SAP deja claras (propuesta por confirmar).

create table if not exists logistica.picking_almacen_plantas (
  almacen text not null check (almacen ~ '^[A-Z0-9-]{2,20}$'),
  planta text not null check (length(trim(planta)) between 1 and 80),
  actualizado_por text not null default coalesce(nullif(logistica.correo_sesion(), ''), 'sql'),
  actualizado_el timestamptz not null default now(),
  primary key (almacen, planta)
);

insert into logistica.picking_almacen_plantas (almacen, planta) values
  ('MP-03', 'Fibra de vidrio'),   -- Planta Fibra de Vidrio
  ('MP-04', 'Muebles'),           -- Producción Muebles
  ('MP-06', 'Moldes'),            -- Moldes
  ('MP-07', 'Servicios'),         -- Servicios
  ('MP-09', 'I+D+I'),             -- I+D+I
  ('MP-10', 'Marmol sintetico'),  -- Planta Mármol Sintético
  ('MP-11', 'Cefi'),              -- Materias Primas CEFI
  ('MP-12', 'Cefi')               -- Producción Muebles CEFI
on conflict do nothing;

alter table logistica.picking_almacen_plantas enable row level security;
revoke all on logistica.picking_almacen_plantas from public, anon, authenticated;
grant select, insert, delete on logistica.picking_almacen_plantas to authenticated;
grant all on logistica.picking_almacen_plantas to service_role;

create policy "picking lee almacenes y plantas" on logistica.picking_almacen_plantas for select to authenticated
  using ((select logistica.tiene_permiso('picking-traslados.consultar')));
create policy "picking asigna plantas" on logistica.picking_almacen_plantas for insert to authenticated
  with check ((select logistica.tiene_permiso('picking-traslados.pasillos')));
create policy "picking quita plantas" on logistica.picking_almacen_plantas for delete to authenticated
  using ((select logistica.tiene_permiso('picking-traslados.pasillos')));

-- Búsqueda de receptores, ahora filtrable por plantas (las del almacén de destino).
drop function if exists logistica.picking_empleados_activos(text);
create or replace function logistica.picking_empleados_activos(p_buscar text default null, p_plantas text[] default null)
returns table (id bigint, nombre text, cargo text, area text, planta text)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, e."nombreCompleto"::text, e.cargo::text, e.area::text, e.planta::text
  from talento_humano.empleados e
  where e.activo is true
    and logistica.tiene_permiso('picking-traslados.entregar')
    and (p_plantas is null or e.planta = any (p_plantas))
    and (p_buscar is null or length(trim(p_buscar)) < 2
         or e."nombreCompleto"::text ilike '%' || replace(replace(trim(p_buscar), '%', ''), '_', '') || '%')
  order by e."nombreCompleto"
  limit 50
$$;
revoke all on function logistica.picking_empleados_activos(text, text[]) from public, anon;
grant execute on function logistica.picking_empleados_activos(text, text[]) to authenticated;

-- Plantas existentes (para elegirlas en el catálogo sin escribirlas a mano). Solo nombres de planta.
create or replace function logistica.picking_plantas()
returns table (planta text, activos bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select e.planta::text, count(*)
  from talento_humano.empleados e
  where e.activo is true and e.planta is not null and logistica.tiene_permiso('picking-traslados.consultar')
  group by e.planta
  order by e.planta
$$;
revoke all on function logistica.picking_plantas() from public, anon;
grant execute on function logistica.picking_plantas() to authenticated;
