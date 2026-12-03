-- Seguimiento de entregas de proveedores (confirmación automática de entregas del VAB MP).
-- Ficha: llm-wiki/excels/vab-mp.md (sección 10). Permisos: entregas.consultar / entregas.aprobar / entregas.configurar.
--
-- Quién escribe qué:
--   - Personas (sesión + RLS): configuración general y tiempos de proveedores (entregas.configurar).
--   - Aprobación de reprogramaciones: función entregas_decidir_reprogramacion() (entregas.aprobar).
--   - El motor programado y la página pública del proveedor: el servidor de la app con la clave de servicio
--     (no hay sesión), siempre después de validar el token o la clave del cron.
-- SAP no se modifica: la fecha que propone el proveedor queda aquí, pendiente de Compras.

-- ── Configuración general (una sola fila) ───────────────────────────────

create table if not exists logistica.entregas_config (
  id smallint primary key default 1 check (id = 1),
  correo_remitente text check (correo_remitente is null or correo_remitente ~* '^[^\s@]+@firplak\.com$'),
  cuenta_organizadora text check (cuenta_organizadora is null or cuenta_organizadora ~* '^[^\s@]+@firplak\.com$'),
  correo_almacen_mp text check (correo_almacen_mp is null or correo_almacen_mp ~* '^[^\s@]+@firplak\.com$'),
  correos_compras text[] not null default '{}',
  hora_ejecucion time not null default '07:00',
  zona_horaria text not null default 'America/Bogota',
  tipo_dias text not null default 'calendario' check (tipo_dias in ('calendario', 'habiles')),
  vigencia_enlace_dias smallint not null default 15 check (vigencia_enlace_dias between 1 and 90),
  recordatorio_horas smallint not null default 24 check (recordatorio_horas between 4 and 240),
  max_recordatorios smallint not null default 2 check (max_recordatorios between 0 and 10),
  avisar_compras_sin_respuesta boolean not null default true,
  usar_fecha_estimada boolean not null default false,
  duracion_evento_min smallint not null default 30 check (duracion_evento_min between 15 and 480),
  hora_evento_defecto time,
  correos_activos boolean not null default false,
  eventos_activos boolean not null default false,
  teams_activo boolean not null default false,
  modo_pruebas boolean not null default true,
  correos_prueba text[] not null default '{}',
  asunto_plantilla text not null default 'FIRPLAK | Solicitud de confirmación de entrega – OC {oc}'
    check (length(asunto_plantilla) between 5 and 200),
  actualizado_por text not null default coalesce(nullif(logistica.correo_sesion(), ''), 'sql'),
  actualizado_el timestamptz not null default now(),
  constraint entregas_config_correos_compras check (array_position(correos_compras, null) is null),
  constraint entregas_config_pruebas check (not modo_pruebas or not correos_activos or cardinality(correos_prueba) > 0)
);

insert into logistica.entregas_config (id, correos_prueba, actualizado_por)
values (1, array['milton.rendon@firplak.com'], 'sql')
on conflict (id) do nothing;

-- ── Tiempos por proveedor ───────────────────────────────────────────────

create table if not exists logistica.entregas_proveedores (
  id bigint generated always as identity primary key,
  codigo_proveedor text unique check (codigo_proveedor is null or length(codigo_proveedor) between 2 and 50),
  nombre text not null check (length(trim(nombre)) between 2 and 200),
  lead_time_dias smallint check (lead_time_dias is null or lead_time_dias between 0 and 365),
  aviso_dias smallint check (aviso_dias is null or aviso_dias between 0 and 365),
  notificaciones_activas boolean not null default false,
  -- No se activa sin tiempos ni sin CardCode.
  constraint entregas_proveedores_activo check (not notificaciones_activas or (codigo_proveedor is not null and aviso_dias is not null and lead_time_dias is not null)),
  origen text not null default 'plataforma' check (origen in ('tabla-inicial', 'plataforma')),
  observacion text check (observacion is null or length(observacion) <= 500),
  creado_por text not null default coalesce(nullif(logistica.correo_sesion(), ''), 'sql'),
  creado_el timestamptz not null default now(),
  actualizado_por text not null default coalesce(nullif(logistica.correo_sesion(), ''), 'sql'),
  actualizado_el timestamptz not null default now()
);

-- ── Solicitudes de confirmación (una por proveedor + destinatario + fecha de entrega) ──

create table if not exists logistica.entregas_solicitudes (
  id uuid primary key default gen_random_uuid(),
  codigo_proveedor text not null,
  nombre_proveedor text not null,
  destinatario text not null,
  fecha_entrega date not null,                -- POR1.ShipDate de las líneas (o estimada si se autoriza)
  fecha_estimada boolean not null default false,
  fecha_notificacion date not null,           -- fecha_entrega − aviso_dias
  estado text not null default 'pendiente_notificacion' check (estado in (
    'pendiente_notificacion', 'notificacion_enviada', 'entrega_confirmada', 'reprogramacion_solicitada',
    'reprogramacion_aprobada', 'reprogramacion_rechazada', 'sin_confirmacion', 'entrega_vencida',
    'entrega_parcial', 'entrega_completada', 'cancelada', 'error_notificacion'
  )),
  token_hash bytea unique,                    -- SHA-256 del token; el token nunca se guarda
  token_expira timestamptz,
  enviado_el timestamptz,
  recordatorios smallint not null default 0,
  ultimo_recordatorio_el timestamptz,
  respondido_el timestamptz,
  respuesta text check (respuesta in ('confirma', 'reprograma')),
  fecha_confirmada date,
  hora_estimada time,
  nueva_fecha_propuesta date,
  motivo_reprogramacion text check (motivo_reprogramacion is null or length(motivo_reprogramacion) between 3 and 1000),
  observaciones text check (observaciones is null or length(observaciones) <= 1000),
  diferencia_dias integer,
  decidido_por text,
  decidido_el timestamptz,
  comentario_decision text check (comentario_decision is null or length(comentario_decision) <= 1000),
  evento_id text,
  evento_link text,
  creado_el timestamptz not null default now(),
  actualizado_el timestamptz not null default now()
);
create index if not exists entregas_solicitudes_estado_idx on logistica.entregas_solicitudes (estado);
create index if not exists entregas_solicitudes_proveedor_idx on logistica.entregas_solicitudes (codigo_proveedor, fecha_entrega);
create index if not exists entregas_solicitudes_fecha_idx on logistica.entregas_solicitudes (fecha_entrega);

create table if not exists logistica.entregas_solicitud_lineas (
  solicitud_id uuid not null references logistica.entregas_solicitudes (id),
  doc_entry integer not null,
  line_num integer not null,
  numero_oc integer not null,
  numero_linea integer not null,
  fecha_oc date,
  codigo_articulo text not null,
  descripcion text,
  cantidad numeric(19, 6) not null,
  recibido numeric(19, 6) not null,
  pendiente numeric(19, 6) not null,
  unidad text,
  almacen text,
  fecha_entrega date not null,
  estado_linea text not null default 'pendiente' check (estado_linea in ('pendiente', 'parcial', 'completada', 'cancelada', 'cambiada')),
  primary key (solicitud_id, doc_entry, line_num)
);
-- Idempotencia: la misma línea con la misma fecha de entrega nunca entra en dos solicitudes.
create unique index if not exists entregas_lineas_unica on logistica.entregas_solicitud_lineas (doc_entry, line_num, fecha_entrega);

-- ── Notificaciones (correo, calendario, Teams) ──────────────────────────

create table if not exists logistica.entregas_notificaciones (
  id bigint generated always as identity primary key,
  solicitud_id uuid references logistica.entregas_solicitudes (id),
  tipo text not null check (tipo in ('solicitud', 'recordatorio', 'aviso_compras', 'aviso_almacen', 'evento', 'teams', 'sin_respuesta')),
  canal text not null check (canal in ('correo', 'calendario', 'teams')),
  destinatario text not null,
  destinatario_real text,                     -- en modo de pruebas, a quién iba dirigido
  clave text not null unique,                 -- idempotencia: no se envía dos veces lo mismo
  estado text not null default 'pendiente' check (estado in ('pendiente', 'enviado', 'error', 'omitido')),
  intentos smallint not null default 0,
  error text,
  id_externo text,
  creado_el timestamptz not null default now(),
  enviado_el timestamptz
);
create index if not exists entregas_notificaciones_solicitud_idx on logistica.entregas_notificaciones (solicitud_id);
create index if not exists entregas_notificaciones_pendientes_idx on logistica.entregas_notificaciones (estado) where estado in ('pendiente', 'error');

-- ── Historial (todo cambio de estado, respuesta, decisión y evento) ─────

create table if not exists logistica.entregas_historial (
  id bigint generated always as identity primary key,
  solicitud_id uuid references logistica.entregas_solicitudes (id),
  codigo_proveedor text,
  accion text not null,
  estado_anterior text,
  estado_nuevo text,
  detalle jsonb,
  actor text not null,
  fecha timestamptz not null default now()
);
create index if not exists entregas_historial_solicitud_idx on logistica.entregas_historial (solicitud_id, fecha desc);
create index if not exists entregas_historial_fecha_idx on logistica.entregas_historial (fecha desc);

-- ── Ejecuciones del motor (y bloqueo contra ejecuciones simultáneas) ────

create table if not exists logistica.entregas_ejecuciones (
  id bigint generated always as identity primary key,
  origen text not null check (origen in ('cron', 'manual')),
  inicio timestamptz not null default now(),
  fin timestamptz,
  estado text not null default 'corriendo' check (estado in ('corriendo', 'ok', 'error', 'omitida')),
  resumen jsonb,
  error text
);
-- Solo una ejecución «corriendo» a la vez.
create unique index if not exists entregas_ejecuciones_una on logistica.entregas_ejecuciones ((true)) where estado = 'corriendo';

-- ── Triggers: usuario y fecha, e historial ──────────────────────────────

create or replace function logistica.entregas_marcar_actualizacion()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name in ('entregas_config', 'entregas_proveedores') then
    new.actualizado_por := coalesce(nullif(logistica.correo_sesion(), ''), 'sistema');
  end if;
  new.actualizado_el := now();
  return new;
end;
$$;

drop trigger if exists entregas_config_actualizacion on logistica.entregas_config;
create trigger entregas_config_actualizacion before update on logistica.entregas_config
  for each row execute function logistica.entregas_marcar_actualizacion();
drop trigger if exists entregas_proveedores_actualizacion on logistica.entregas_proveedores;
create trigger entregas_proveedores_actualizacion before update on logistica.entregas_proveedores
  for each row execute function logistica.entregas_marcar_actualizacion();
drop trigger if exists entregas_solicitudes_actualizacion on logistica.entregas_solicitudes;
create trigger entregas_solicitudes_actualizacion before update on logistica.entregas_solicitudes
  for each row execute function logistica.entregas_marcar_actualizacion();

-- Historial de la configuración y de los tiempos de proveedores (quién cambió qué).
create or replace function logistica.entregas_registrar_cambio_config()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text := coalesce(nullif(logistica.correo_sesion(), ''), 'sql');
  v_antes jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) - 'actualizado_el' - 'actualizado_por' - 'creado_el' - 'creado_por' end;
  v_despues jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) - 'actualizado_el' - 'actualizado_por' - 'creado_el' - 'creado_por' end;
begin
  if v_antes is not distinct from v_despues then
    return coalesce(new, old);
  end if;
  insert into logistica.entregas_historial (codigo_proveedor, accion, detalle, actor)
  values (
    case when tg_table_name = 'entregas_proveedores' then coalesce(v_despues ->> 'codigo_proveedor', v_antes ->> 'codigo_proveedor') end,
    case when tg_table_name = 'entregas_config' then 'config_' else 'proveedor_' end || lower(tg_op),
    jsonb_build_object('antes', v_antes, 'despues', v_despues),
    v_actor
  );
  return coalesce(new, old);
end;
$$;

drop trigger if exists entregas_config_historial on logistica.entregas_config;
create trigger entregas_config_historial after update on logistica.entregas_config
  for each row execute function logistica.entregas_registrar_cambio_config();
drop trigger if exists entregas_proveedores_historial on logistica.entregas_proveedores;
create trigger entregas_proveedores_historial after insert or update or delete on logistica.entregas_proveedores
  for each row execute function logistica.entregas_registrar_cambio_config();

-- Cambios de estado de una solicitud. El actor lo fija el servidor con set_config('logistica.actor', ...);
-- sin eso queda la sesión o 'sistema'.
create or replace function logistica.entregas_registrar_cambio_estado()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text := coalesce(nullif(current_setting('logistica.actor', true), ''), nullif(logistica.correo_sesion(), ''), 'sistema');
begin
  if tg_op = 'INSERT' then
    insert into logistica.entregas_historial (solicitud_id, codigo_proveedor, accion, estado_nuevo, detalle, actor)
    values (new.id, new.codigo_proveedor, 'creada', new.estado,
      jsonb_build_object('fecha_entrega', new.fecha_entrega, 'fecha_notificacion', new.fecha_notificacion, 'destinatario', new.destinatario), v_actor);
  elsif new.estado is distinct from old.estado then
    insert into logistica.entregas_historial (solicitud_id, codigo_proveedor, accion, estado_anterior, estado_nuevo, detalle, actor)
    values (new.id, new.codigo_proveedor, 'cambio_estado', old.estado, new.estado,
      jsonb_strip_nulls(jsonb_build_object(
        'fecha_confirmada', new.fecha_confirmada, 'hora_estimada', new.hora_estimada,
        'nueva_fecha_propuesta', new.nueva_fecha_propuesta, 'motivo', new.motivo_reprogramacion,
        'diferencia_dias', new.diferencia_dias, 'comentario', new.comentario_decision)), v_actor);
  end if;
  return new;
end;
$$;

drop trigger if exists entregas_solicitudes_historial on logistica.entregas_solicitudes;
create trigger entregas_solicitudes_historial after insert or update on logistica.entregas_solicitudes
  for each row execute function logistica.entregas_registrar_cambio_estado();

-- ── Aprobación de reprogramaciones (Compras) ────────────────────────────

create or replace function logistica.entregas_decidir_reprogramacion(p_solicitud uuid, p_aprobar boolean, p_comentario text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_estado text;
  v_comentario text := nullif(left(regexp_replace(trim(coalesce(p_comentario, '')), '\s+', ' ', 'g'), 1000), '');
begin
  if not logistica.tiene_permiso('entregas.aprobar') then
    raise exception 'No tienes permiso para aprobar reprogramaciones.' using errcode = '42501';
  end if;
  if not p_aprobar and v_comentario is null then
    raise exception 'Escribe por qué se rechaza la reprogramación.';
  end if;
  select estado into v_estado from logistica.entregas_solicitudes where id = p_solicitud for update;
  if v_estado is null then
    raise exception 'La solicitud no existe.';
  end if;
  if v_estado <> 'reprogramacion_solicitada' then
    raise exception 'Esta solicitud ya no está pendiente de aprobación.';
  end if;
  update logistica.entregas_solicitudes
  set estado = case when p_aprobar then 'reprogramacion_aprobada' else 'reprogramacion_rechazada' end,
      fecha_confirmada = case when p_aprobar then nueva_fecha_propuesta else fecha_confirmada end,
      decidido_por = logistica.correo_sesion(), decidido_el = now(), comentario_decision = v_comentario
  where id = p_solicitud;
  return case when p_aprobar then 'reprogramacion_aprobada' else 'reprogramacion_rechazada' end;
end;
$$;

-- ── RLS ─────────────────────────────────────────────────────────────────

alter table logistica.entregas_config enable row level security;
alter table logistica.entregas_proveedores enable row level security;
alter table logistica.entregas_solicitudes enable row level security;
alter table logistica.entregas_solicitud_lineas enable row level security;
alter table logistica.entregas_notificaciones enable row level security;
alter table logistica.entregas_historial enable row level security;
alter table logistica.entregas_ejecuciones enable row level security;

drop policy if exists "consulta config de entregas" on logistica.entregas_config;
create policy "consulta config de entregas" on logistica.entregas_config for select to authenticated using ((select logistica.tiene_permiso('entregas.consultar')) or (select logistica.tiene_permiso('entregas.configurar')));
drop policy if exists "configura entregas" on logistica.entregas_config;
create policy "configura entregas" on logistica.entregas_config for update to authenticated
  using ((select logistica.tiene_permiso('entregas.configurar'))) with check ((select logistica.tiene_permiso('entregas.configurar')));

drop policy if exists "consulta tiempos de proveedores" on logistica.entregas_proveedores;
create policy "consulta tiempos de proveedores" on logistica.entregas_proveedores for select to authenticated using ((select logistica.tiene_permiso('entregas.consultar')) or (select logistica.tiene_permiso('entregas.configurar')));
drop policy if exists "agrega proveedores" on logistica.entregas_proveedores;
create policy "agrega proveedores" on logistica.entregas_proveedores for insert to authenticated with check ((select logistica.tiene_permiso('entregas.configurar')));
drop policy if exists "edita tiempos de proveedores" on logistica.entregas_proveedores;
create policy "edita tiempos de proveedores" on logistica.entregas_proveedores for update to authenticated
  using ((select logistica.tiene_permiso('entregas.configurar'))) with check ((select logistica.tiene_permiso('entregas.configurar')));

drop policy if exists "consulta solicitudes" on logistica.entregas_solicitudes;
create policy "consulta solicitudes" on logistica.entregas_solicitudes for select to authenticated using ((select logistica.tiene_permiso('entregas.consultar')));
drop policy if exists "consulta líneas de solicitudes" on logistica.entregas_solicitud_lineas;
create policy "consulta líneas de solicitudes" on logistica.entregas_solicitud_lineas for select to authenticated using ((select logistica.tiene_permiso('entregas.consultar')));
drop policy if exists "consulta notificaciones" on logistica.entregas_notificaciones;
create policy "consulta notificaciones" on logistica.entregas_notificaciones for select to authenticated using ((select logistica.tiene_permiso('entregas.consultar')));
drop policy if exists "consulta historial de entregas" on logistica.entregas_historial;
create policy "consulta historial de entregas" on logistica.entregas_historial for select to authenticated using ((select logistica.tiene_permiso('entregas.consultar')) or (select logistica.tiene_permiso('entregas.configurar')));
drop policy if exists "consulta ejecuciones" on logistica.entregas_ejecuciones;
create policy "consulta ejecuciones" on logistica.entregas_ejecuciones for select to authenticated using ((select logistica.tiene_permiso('entregas.consultar')));

revoke all on logistica.entregas_config, logistica.entregas_proveedores, logistica.entregas_solicitudes, logistica.entregas_solicitud_lineas,
  logistica.entregas_notificaciones, logistica.entregas_historial, logistica.entregas_ejecuciones from anon, authenticated;
grant select on logistica.entregas_config, logistica.entregas_proveedores, logistica.entregas_solicitudes, logistica.entregas_solicitud_lineas,
  logistica.entregas_notificaciones, logistica.entregas_historial, logistica.entregas_ejecuciones to authenticated;
grant update on logistica.entregas_config to authenticated;
grant insert, update on logistica.entregas_proveedores to authenticated;
-- La clave de servicio (servidor) tiene acceso completo por defecto y omite el RLS.
grant all on logistica.entregas_config, logistica.entregas_proveedores, logistica.entregas_solicitudes, logistica.entregas_solicitud_lineas,
  logistica.entregas_notificaciones, logistica.entregas_historial, logistica.entregas_ejecuciones to service_role;

revoke all on function logistica.entregas_decidir_reprogramacion(uuid, boolean, text), logistica.entregas_registrar_cambio_estado(),
  logistica.entregas_registrar_cambio_config(), logistica.entregas_marcar_actualizacion() from public, anon;
grant execute on function logistica.entregas_decidir_reprogramacion(uuid, boolean, text) to authenticated;

-- Rollback:
--   drop table if exists logistica.entregas_ejecuciones, logistica.entregas_historial, logistica.entregas_notificaciones,
--     logistica.entregas_solicitud_lineas, logistica.entregas_solicitudes, logistica.entregas_proveedores, logistica.entregas_config cascade;
--   drop function if exists logistica.entregas_decidir_reprogramacion(uuid, boolean, text), logistica.entregas_registrar_cambio_estado(),
--     logistica.entregas_registrar_cambio_config(), logistica.entregas_marcar_actualizacion();
