-- Picking y traslados (ficha: llm-wiki/excels/picking-traslados.md).
--
-- Tablas:
--   picking_ubicaciones      códigos de pasillo y su significado (1 a 8, T, NC O NE, FPK…)
--   picking_articulos        catálogo editable: pasillo y si es MP pesada (antes TOTAL MP y Hoja1)
--   picking_articulos_cambios historial de cambios del catálogo
--   picking_listas           cada picking generado en la app (= lista de picking en SAP)
--   picking_lineas           líneas de las solicitudes de traslado incluidas en el picking
--   picking_entregas         entrega firmada: quién recibe y la firma (PNG cifrado, AES-256-GCM)
--   sap_escrituras           historial de toda escritura en SAP (skill sap-service-layer-escritura)
--
-- Escritura: el catálogo lo edita la persona con permiso (RLS). Listas, líneas, entregas y escrituras
-- en SAP las graba solo el servidor con la clave de servicio, después de validar el permiso, porque
-- van atadas a la llamada a SAP y al cifrado de la firma. La sesión solo las lee.

-- ── Códigos de pasillo ─────────────────────────────────────────────────

create table if not exists logistica.picking_ubicaciones (
  codigo text primary key check (codigo = upper(trim(codigo)) and length(codigo) between 1 and 30),
  significado text not null check (length(trim(significado)) between 1 and 200),
  -- true = el artículo no tiene un lugar donde separarlo: se muestra con alerta (no se bloquea)
  alerta boolean not null default false,
  orden smallint not null default 100
);

insert into logistica.picking_ubicaciones (codigo, significado, alerta, orden) values
  ('1', 'Pasillo 1', false, 1), ('2', 'Pasillo 2', false, 2), ('3', 'Pasillo 3', false, 3),
  ('4', 'Pasillo 4', false, 4), ('5', 'Pasillo 5', false, 5), ('6', 'Pasillo 6', false, 6),
  ('7', 'Pasillo 7', false, 7), ('8', 'Pasillo 8', false, 8),
  ('T', 'Zona de tableros (también láminas)', false, 20),
  ('PESADO', 'MP pesada', false, 21),
  ('MESA', 'Mesa de apoyo (por confirmar)', false, 22),
  ('PAPELERIA', 'Papelería (por confirmar)', false, 23),
  ('CEDI', 'Se almacena en el CEDI', false, 30),
  ('FPK', 'La misma caja tiene otro código para fabricarla en Firplak', false, 31),
  ('FERMETAL', 'Material del cliente Fermetal', false, 32),
  ('INHOUSE', 'Dotación que maneja un proveedor dentro de la planta', false, 33),
  ('NC O NE', 'No se mueven o no existen', true, 90),
  ('P', 'Sin significado conocido', true, 91)
on conflict (codigo) do nothing;

-- ── Catálogo de artículos (pasillo y MP pesada) ────────────────────────

create table if not exists logistica.picking_articulos (
  item_code text primary key check (length(trim(item_code)) between 1 and 50),
  descripcion text check (descripcion is null or length(descripcion) <= 300),
  pasillo text references logistica.picking_ubicaciones (codigo) on update cascade,
  pesado boolean not null default false,
  actualizado_por text not null default coalesce(nullif(logistica.correo_sesion(), ''), 'sql'),
  actualizado_el timestamptz not null default now()
);
create index if not exists picking_articulos_pasillo_idx on logistica.picking_articulos (pasillo);

create table if not exists logistica.picking_articulos_cambios (
  id bigint generated always as identity primary key,
  item_code text not null,
  accion text not null check (accion in ('crear', 'editar', 'eliminar')),
  antes jsonb,
  despues jsonb,
  hecho_por text not null,
  hecho_el timestamptz not null default now()
);
create index if not exists picking_articulos_cambios_item_idx on logistica.picking_articulos_cambios (item_code, hecho_el desc);

create or replace function logistica.picking_articulos_antes() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.actualizado_por := coalesce(nullif(logistica.correo_sesion(), ''), 'sql');
  new.actualizado_el := now();
  return new;
end $$;

create or replace function logistica.picking_articulos_registrar() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into logistica.picking_articulos_cambios (item_code, accion, antes, despues, hecho_por)
  values (
    coalesce(new.item_code, old.item_code),
    case tg_op when 'INSERT' then 'crear' when 'UPDATE' then 'editar' else 'eliminar' end,
    case when tg_op <> 'INSERT' then jsonb_build_object('pasillo', old.pasillo, 'pesado', old.pesado, 'descripcion', old.descripcion) end,
    case when tg_op <> 'DELETE' then jsonb_build_object('pasillo', new.pasillo, 'pesado', new.pesado, 'descripcion', new.descripcion) end,
    coalesce(nullif(logistica.correo_sesion(), ''), 'sql')
  );
  return null;
end $$;
revoke all on function logistica.picking_articulos_registrar() from public, anon, authenticated;

drop trigger if exists picking_articulos_antes on logistica.picking_articulos;
create trigger picking_articulos_antes before insert or update on logistica.picking_articulos
  for each row execute function logistica.picking_articulos_antes();
drop trigger if exists picking_articulos_registrar on logistica.picking_articulos;
create trigger picking_articulos_registrar after insert or update or delete on logistica.picking_articulos
  for each row execute function logistica.picking_articulos_registrar();

-- ── Picking (lista de picking) y sus líneas ────────────────────────────

create table if not exists logistica.picking_listas (
  id bigint generated always as identity primary key,
  -- La compañía de SAP donde vive la lista (Firplak_SA o PruebasFirplak); no se mezclan.
  compania text not null check (length(compania) between 1 and 50),
  -- Clave que manda el navegador al generar: un reintento no crea un segundo picking.
  clave_idempotencia uuid not null unique,
  estado text not null default 'generada'
    check (estado in ('generada', 'separada', 'entregada', 'anulada')),
  sap_picklist_entry integer, -- Absoluteentry de la lista de picking en SAP
  observaciones text check (observaciones is null or length(observaciones) <= 1000),
  creado_por text not null,
  creado_el timestamptz not null default now(),
  separado_por text,
  separado_el timestamptz,
  anulado_por text,
  anulado_el timestamptz,
  motivo_anulacion text check (motivo_anulacion is null or length(motivo_anulacion) <= 500)
);
create index if not exists picking_listas_estado_idx on logistica.picking_listas (estado, creado_el desc);

create table if not exists logistica.picking_lineas (
  id bigint generated always as identity primary key,
  lista_id bigint not null references logistica.picking_listas (id) on delete cascade,
  solicitud_entry integer not null,  -- DocEntry de la solicitud de traslado (OWTQ)
  solicitud_num integer not null,    -- DocNum
  solicitud_linea integer not null,  -- LineNum en WTQ1
  item_code text not null,
  descripcion text,
  desde_almacen text not null,
  hacia_almacen text not null,
  unidad text,
  cantidad_solicitada numeric(19, 6) not null check (cantidad_solicitada > 0),
  cantidad_separada numeric(19, 6) check (cantidad_separada is null or cantidad_separada >= 0),
  cantidad_entregada numeric(19, 6) check (cantidad_entregada is null or cantidad_entregada >= 0),
  -- Foto del catálogo al generar el picking (el catálogo puede cambiar después)
  pasillo text,
  pesado boolean not null default false,
  alerta text check (alerta is null or length(alerta) <= 300),
  unique (lista_id, solicitud_entry, solicitud_linea)
);
create index if not exists picking_lineas_solicitud_idx on logistica.picking_lineas (solicitud_entry);

-- ── Entrega firmada ────────────────────────────────────────────────────

create table if not exists logistica.picking_entregas (
  id bigint generated always as identity primary key,
  lista_id bigint not null references logistica.picking_listas (id),
  clave_idempotencia uuid not null unique,
  entrega_email text not null check (entrega_email = lower(entrega_email) and entrega_email like '%@firplak.com'),
  -- Quien recibe: copia de talento_humano.empleados al momento de firmar
  recibe_empleado_id bigint not null,
  recibe_nombre text not null check (length(trim(recibe_nombre)) between 1 and 200),
  recibe_cargo text,
  recibe_area text,
  recibe_planta text,
  -- PNG cifrado con AES-256-GCM en el servidor (clave FIRMAS_CLAVE). Formato: versión(1) | iv(12) | tag(16) | datos.
  firma_cifrada bytea not null check (octet_length(firma_cifrada) between 30 and 600000),
  observaciones text check (observaciones is null or length(observaciones) <= 1000),
  creado_el timestamptz not null default now()
);
create index if not exists picking_entregas_lista_idx on logistica.picking_entregas (lista_id);
create index if not exists picking_entregas_fecha_idx on logistica.picking_entregas (creado_el desc);

-- ── Historial de escrituras en SAP (todas las operaciones aprobadas) ───

create table if not exists logistica.sap_escrituras (
  id bigint generated always as identity primary key,
  modulo text not null check (modulo ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  operacion text not null check (operacion in ('picklist.crear', 'picklist.efectuar', 'transferencia.crear')),
  compania text not null,
  -- p. ej. «picklist.crear:lista:12» o «transferencia.crear:entrega:5:solicitud:3456»: no se repite una escritura hecha
  clave text not null unique,
  referencia jsonb not null default '{}'::jsonb,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'ok', 'error')),
  sap_doc_entry integer,
  sap_doc_num integer,
  error text check (error is null or length(error) <= 2000),
  intentos smallint not null default 1,
  solicitado_por text not null,
  creado_el timestamptz not null default now(),
  terminado_el timestamptz
);
create index if not exists sap_escrituras_fecha_idx on logistica.sap_escrituras (creado_el desc);
create index if not exists sap_escrituras_pendientes_idx on logistica.sap_escrituras (estado) where estado <> 'ok';

-- ── Quién recibe: empleados activos de talento_humano ─────────────────
-- No se modifica nada en talento_humano: esta función (dueña postgres) devuelve solo nombre, cargo,
-- área y planta de los activos, y solo a quien puede registrar entregas.

create or replace function logistica.picking_empleados_activos(p_buscar text default null)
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
    and (p_buscar is null or length(trim(p_buscar)) < 2
         or e."nombreCompleto"::text ilike '%' || replace(replace(trim(p_buscar), '%', ''), '_', '') || '%')
  order by e."nombreCompleto"
  limit 50
$$;
revoke all on function logistica.picking_empleados_activos(text) from public, anon;
grant execute on function logistica.picking_empleados_activos(text) to authenticated;

-- ── Permisos y RLS ─────────────────────────────────────────────────────

alter table logistica.picking_ubicaciones enable row level security;
alter table logistica.picking_articulos enable row level security;
alter table logistica.picking_articulos_cambios enable row level security;
alter table logistica.picking_listas enable row level security;
alter table logistica.picking_lineas enable row level security;
alter table logistica.picking_entregas enable row level security;
alter table logistica.sap_escrituras enable row level security;

revoke all on logistica.picking_ubicaciones, logistica.picking_articulos, logistica.picking_articulos_cambios,
  logistica.picking_listas, logistica.picking_lineas, logistica.picking_entregas, logistica.sap_escrituras
  from public, anon, authenticated;

grant select on logistica.picking_ubicaciones, logistica.picking_articulos_cambios,
  logistica.picking_listas, logistica.picking_lineas, logistica.picking_entregas, logistica.sap_escrituras
  to authenticated;
grant select, insert, update, delete on logistica.picking_ubicaciones, logistica.picking_articulos to authenticated;
grant all on logistica.picking_ubicaciones, logistica.picking_articulos, logistica.picking_articulos_cambios,
  logistica.picking_listas, logistica.picking_lineas, logistica.picking_entregas, logistica.sap_escrituras
  to service_role;

-- Lectura: permiso de consultar el módulo
create policy "picking lee ubicaciones" on logistica.picking_ubicaciones for select to authenticated
  using ((select logistica.tiene_permiso('picking-traslados.consultar')));
create policy "picking lee artículos" on logistica.picking_articulos for select to authenticated
  using ((select logistica.tiene_permiso('picking-traslados.consultar')));
create policy "picking lee cambios de artículos" on logistica.picking_articulos_cambios for select to authenticated
  using ((select logistica.tiene_permiso('picking-traslados.consultar')));
create policy "picking lee listas" on logistica.picking_listas for select to authenticated
  using ((select logistica.tiene_permiso('picking-traslados.consultar')));
create policy "picking lee líneas" on logistica.picking_lineas for select to authenticated
  using ((select logistica.tiene_permiso('picking-traslados.consultar')));
create policy "picking lee entregas" on logistica.picking_entregas for select to authenticated
  using ((select logistica.tiene_permiso('picking-traslados.consultar')));
create policy "picking lee escrituras en SAP" on logistica.sap_escrituras for select to authenticated
  using ((select logistica.tiene_permiso('picking-traslados.consultar')));

-- Catálogo de pasillos: permiso «picking-traslados.pasillos»
create policy "picking crea ubicaciones" on logistica.picking_ubicaciones for insert to authenticated
  with check ((select logistica.tiene_permiso('picking-traslados.pasillos')));
create policy "picking edita ubicaciones" on logistica.picking_ubicaciones for update to authenticated
  using ((select logistica.tiene_permiso('picking-traslados.pasillos')))
  with check ((select logistica.tiene_permiso('picking-traslados.pasillos')));
create policy "picking quita ubicaciones" on logistica.picking_ubicaciones for delete to authenticated
  using ((select logistica.tiene_permiso('picking-traslados.pasillos')));
create policy "picking crea artículos" on logistica.picking_articulos for insert to authenticated
  with check ((select logistica.tiene_permiso('picking-traslados.pasillos')));
create policy "picking edita artículos" on logistica.picking_articulos for update to authenticated
  using ((select logistica.tiene_permiso('picking-traslados.pasillos')))
  with check ((select logistica.tiene_permiso('picking-traslados.pasillos')));
create policy "picking quita artículos" on logistica.picking_articulos for delete to authenticated
  using ((select logistica.tiene_permiso('picking-traslados.pasillos')));
