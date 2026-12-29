-- Permisos por persona, módulo y acción (decisión del desarrollador, 2026-12-29: «que no sean por roles, que
-- sean por módulos»). Reemplaza a los perfiles: cada persona tiene sus permisos «<módulo>.<acción>» directamente.
-- Ver llm-wiki/decisiones/ADR-003-permisos.md.
--
-- - Nadie pierde acceso: a cada persona se le copian los permisos que hoy recibe por sus perfiles.
-- - tiene_permiso() y permisos_sesion() pasan a leer logistica.usuario_permisos. El RLS de todas las tablas usa
--   tiene_permiso(), así que cambia con ellas sin tocar ninguna política.
-- - Las tablas de perfiles se conservan sin uso (para volver atrás y por su historial); la app ya no las muestra.
-- - Motivo obligatorio e historial por trigger, como antes.

create table if not exists logistica.usuario_permisos (
  email text not null check (email = lower(email) and email like '%@firplak.com'),
  permiso text not null check (permiso ~ '^[a-z0-9]+(-[a-z0-9]+)*\.[a-z]+$'),
  otorgado_por text not null default coalesce(nullif(logistica.correo_sesion(), ''), 'sql'),
  otorgado_el timestamptz not null default now(),
  primary key (email, permiso)
);

alter table logistica.usuario_permisos enable row level security;
drop policy if exists "admin o el mismo lee permisos" on logistica.usuario_permisos;
create policy "admin o el mismo lee permisos" on logistica.usuario_permisos for select to authenticated
  using (email = (select logistica.correo_sesion()) or (select logistica.es_admin()));
revoke all on logistica.usuario_permisos from anon, authenticated;
grant select on logistica.usuario_permisos to authenticated;

-- Historial: acciones nuevas para permisos de una persona.
alter table logistica.permisos_historial drop constraint if exists permisos_historial_accion_check;
alter table logistica.permisos_historial add constraint permisos_historial_accion_check check (accion in (
  'dar_admin', 'quitar_admin', 'asignar_perfil', 'quitar_perfil',
  'crear_perfil', 'editar_perfil', 'eliminar_perfil', 'agregar_permiso', 'quitar_permiso',
  'dar_permiso', 'retirar_permiso'
));

create or replace function logistica.registrar_cambio_permiso()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text := coalesce(nullif(logistica.correo_sesion(), ''), 'sql');
  v_motivo text := nullif(current_setting('logistica.motivo_permiso', true), '');
  v_perfil_id bigint;
  v_nombre text;
  v_detalle text;
  v_afectados text[];
begin
  if v_motivo is null and v_actor <> 'sql' then
    raise exception 'Todo cambio de permisos necesita un motivo.';
  end if;

  if tg_table_name = 'administradores' then
    insert into logistica.permisos_historial (accion, email, motivo, actor)
    values (case when tg_op = 'INSERT' then 'dar_admin' else 'quitar_admin' end, coalesce(new.email, old.email), v_motivo, v_actor);

  elsif tg_table_name = 'usuario_permisos' then
    insert into logistica.permisos_historial (accion, email, permiso, motivo, actor)
    values (case when tg_op = 'INSERT' then 'dar_permiso' else 'retirar_permiso' end, coalesce(new.email, old.email), coalesce(new.permiso, old.permiso), v_motivo, v_actor);

  elsif tg_table_name = 'usuario_perfiles' then
    v_perfil_id := coalesce(new.perfil_id, old.perfil_id);
    select nombre into v_nombre from logistica.perfiles where id = v_perfil_id;
    insert into logistica.permisos_historial (accion, email, perfil_id, perfil_nombre, motivo, actor)
    values (case when tg_op = 'INSERT' then 'asignar_perfil' else 'quitar_perfil' end, coalesce(new.email, old.email), v_perfil_id, v_nombre, v_motivo, v_actor);

  elsif tg_table_name = 'perfil_permisos' then
    v_perfil_id := coalesce(new.perfil_id, old.perfil_id);
    select nombre into v_nombre from logistica.perfiles where id = v_perfil_id;
    select coalesce(array_agg(email order by email), '{}') into v_afectados from logistica.usuario_perfiles where perfil_id = v_perfil_id;
    insert into logistica.permisos_historial (accion, perfil_id, perfil_nombre, permiso, afectados, motivo, actor)
    values (case when tg_op = 'INSERT' then 'agregar_permiso' else 'quitar_permiso' end, v_perfil_id, v_nombre, coalesce(new.permiso, old.permiso), v_afectados, v_motivo, v_actor);

  elsif tg_table_name = 'perfiles' then
    if tg_op = 'UPDATE' then
      if new.nombre is not distinct from old.nombre and new.descripcion is not distinct from old.descripcion then
        return new;
      end if;
      v_detalle := case when new.nombre is distinct from old.nombre then 'Nombre anterior: ' || old.nombre else 'Cambió la descripción' end;
    end if;
    insert into logistica.permisos_historial (accion, perfil_id, perfil_nombre, detalle, motivo, actor)
    values (
      case tg_op when 'INSERT' then 'crear_perfil' when 'UPDATE' then 'editar_perfil' else 'eliminar_perfil' end,
      coalesce(new.id, old.id), coalesce(new.nombre, old.nombre), v_detalle, v_motivo, v_actor
    );
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists usuario_permisos_historial on logistica.usuario_permisos;
create trigger usuario_permisos_historial after insert or delete on logistica.usuario_permisos
  for each row execute function logistica.registrar_cambio_permiso();

-- Copia: cada persona conserva lo que hoy le dan sus perfiles (queda en el historial con este motivo).
do $$
begin
  perform set_config('logistica.motivo_permiso', 'Paso de perfiles a permisos por persona: se conserva lo que daban sus perfiles.', true);
  insert into logistica.usuario_permisos (email, permiso)
  select distinct u.email, p.permiso
  from logistica.usuario_perfiles u
  join logistica.perfil_permisos p on p.perfil_id = u.perfil_id
  on conflict do nothing;
end;
$$;

-- Funciones de acceso: ahora leen los permisos de la persona.
create or replace function logistica.tiene_permiso(p_permiso text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select logistica.es_firplak() and (
    exists (select 1 from logistica.administradores where email = logistica.correo_sesion())
    or exists (select 1 from logistica.usuario_permisos where email = logistica.correo_sesion() and permiso = p_permiso)
  )
$$;

create or replace function logistica.permisos_sesion()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not logistica.es_firplak() then jsonb_build_object('es_admin', false, 'perfiles', '[]'::jsonb, 'permisos', '[]'::jsonb)
  else jsonb_build_object(
    'es_admin', logistica.es_admin(),
    'perfiles', '[]'::jsonb,
    'permisos', coalesce((
      select jsonb_agg(permiso order by permiso) from logistica.usuario_permisos where email = logistica.correo_sesion()
    ), '[]'::jsonb)
  ) end
$$;

-- Cambios desde la app: se agregan dar_permiso y retirar_permiso. Las operaciones de perfiles quedan para
-- volver atrás, pero la app ya no las usa.
create or replace function logistica.cambiar_permisos(p_motivo text, p_cambios jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cambio jsonb;
  v_email text;
  v_perfil_id bigint;
  v_motivo text := left(regexp_replace(trim(coalesce(p_motivo, '')), '\s+', ' ', 'g'), 500);
begin
  if not logistica.es_admin() then
    raise exception 'Solo un administrador puede cambiar permisos.' using errcode = '42501';
  end if;
  if length(v_motivo) < 5 then
    raise exception 'Escribe el motivo del cambio (mínimo 5 caracteres).';
  end if;
  if jsonb_typeof(p_cambios) is distinct from 'array' or jsonb_array_length(p_cambios) = 0 then
    raise exception 'No hay cambios para guardar.';
  end if;

  perform set_config('logistica.motivo_permiso', v_motivo, true);

  for v_cambio in select value from jsonb_array_elements(p_cambios) loop
    v_email := lower(trim(v_cambio ->> 'email'));
    v_perfil_id := (v_cambio ->> 'perfil_id')::bigint;
    case v_cambio ->> 'op'
      when 'dar_admin' then
        insert into logistica.administradores (email) values (v_email) on conflict do nothing;
      when 'quitar_admin' then
        if v_email = logistica.correo_sesion() then
          raise exception 'No puedes quitarte a ti mismo el rol de administrador.';
        end if;
        delete from logistica.administradores where email = v_email;
      when 'dar_permiso' then
        insert into logistica.usuario_permisos (email, permiso) values (v_email, v_cambio ->> 'permiso') on conflict do nothing;
      when 'retirar_permiso' then
        delete from logistica.usuario_permisos where email = v_email and permiso = v_cambio ->> 'permiso';
      when 'asignar_perfil' then
        insert into logistica.usuario_perfiles (email, perfil_id) values (v_email, v_perfil_id) on conflict do nothing;
      when 'quitar_perfil' then
        delete from logistica.usuario_perfiles where email = v_email and perfil_id = v_perfil_id;
      when 'crear_perfil' then
        insert into logistica.perfiles (nombre, descripcion)
        values (trim(v_cambio ->> 'nombre'), nullif(trim(coalesce(v_cambio ->> 'descripcion', '')), ''))
        returning id into v_perfil_id;
        insert into logistica.perfil_permisos (perfil_id, permiso)
        select v_perfil_id, value from jsonb_array_elements_text(coalesce(v_cambio -> 'permisos', '[]'::jsonb));
        insert into logistica.usuario_perfiles (email, perfil_id)
        select lower(trim(value)), v_perfil_id from jsonb_array_elements_text(coalesce(v_cambio -> 'emails', '[]'::jsonb))
        on conflict do nothing;
      when 'editar_perfil' then
        update logistica.perfiles
        set nombre = trim(v_cambio ->> 'nombre'), descripcion = nullif(trim(coalesce(v_cambio ->> 'descripcion', '')), ''), actualizado_el = now()
        where id = v_perfil_id;
      when 'agregar_permiso' then
        insert into logistica.perfil_permisos (perfil_id, permiso) values (v_perfil_id, v_cambio ->> 'permiso') on conflict do nothing;
      when 'quitar_permiso' then
        delete from logistica.perfil_permisos where perfil_id = v_perfil_id and permiso = v_cambio ->> 'permiso';
      when 'eliminar_perfil' then
        if exists (select 1 from logistica.usuario_perfiles where perfil_id = v_perfil_id) then
          raise exception 'El perfil tiene personas asignadas: quítaselo antes de eliminarlo.';
        end if;
        delete from logistica.perfil_permisos where perfil_id = v_perfil_id;
        delete from logistica.perfiles where id = v_perfil_id;
      else
        raise exception 'Cambio no reconocido: %', v_cambio ->> 'op';
    end case;
  end loop;
end;
$$;

-- Validación (solo lectura):
--   select email, string_agg(permiso, ', ' order by permiso) from logistica.usuario_permisos group by email;
--   select logistica.permisos_sesion();  -- con sesión
--
-- Rollback (vuelve a permisos por perfil; los perfiles no se tocaron):
--   begin;
--   -- recrear tiene_permiso() y permisos_sesion() como en 20261203_logistica_permisos.sql
--   drop table if exists logistica.usuario_permisos;
--   commit;
