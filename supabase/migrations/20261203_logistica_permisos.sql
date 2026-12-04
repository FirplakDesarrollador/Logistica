-- Permisos de la app de Logística (schema logistica, proyecto Manufactura).
-- Inspirado en los permisos de IndicadoresFirplak, con diferencias a propósito:
--   - Se otorgan ACCIONES por módulo («vab-mp.editar», «entregas.aprobar»), no solo «ver un informe»,
--     porque Logística tiene formularios y aprobaciones.
--   - Una persona puede tener VARIOS perfiles (un auxiliar puede ser de Almacén y de Compras a la vez).
--   - Sin excepciones individuales: todo permiso pasa por un perfil, para que sea fácil de auditar.
--   - Cada cambio exige un MOTIVO escrito (en Indicadores es medio + referencia + aprobador).
-- Diseño y decisiones: llm-wiki/decisiones/ADR-003-permisos.md
--
-- Esta migración NO cambia el acceso actual (las políticas de las tablas siguen con es_firplak()).
-- Las políticas pasan a permisos en 20261203_logistica_permisos_rls.sql, que se aplica
-- cuando la versión de la app que usa los permisos ya esté desplegada.


-- ── Personas que han ingresado (para ver a quién falta darle acceso) ─────

create table if not exists logistica.usuarios (
  email text primary key check (email = lower(email) and email like '%@firplak.com'),
  nombre text check (nombre is null or length(nombre) <= 200),
  primer_ingreso timestamptz not null default now(),
  ultimo_ingreso timestamptz not null default now()
);

-- ── Administradores (ven todo y administran permisos) ────────────────────

create table if not exists logistica.administradores (
  email text primary key check (email = lower(email) and email like '%@firplak.com'),
  otorgado_por text not null default coalesce(nullif(logistica.correo_sesion(), ''), 'sql'),
  otorgado_el timestamptz not null default now()
);

-- ── Perfiles y sus permisos ─────────────────────────────────────────────

create table if not exists logistica.perfiles (
  id bigint generated always as identity primary key,
  nombre text not null check (length(trim(nombre)) between 2 and 80),
  descripcion text check (descripcion is null or length(descripcion) <= 300),
  creado_por text not null default coalesce(nullif(logistica.correo_sesion(), ''), 'sql'),
  creado_el timestamptz not null default now(),
  actualizado_el timestamptz not null default now()
);
create unique index if not exists perfiles_nombre_key on logistica.perfiles (lower(trim(nombre)));

-- Permiso = «<módulo>.<acción>». El catálogo vive en src/lib/auth/permisos.ts.
create table if not exists logistica.perfil_permisos (
  perfil_id bigint not null references logistica.perfiles (id),
  permiso text not null check (permiso ~ '^[a-z0-9]+(-[a-z0-9]+)*\.[a-z]+$'),
  otorgado_por text not null default coalesce(nullif(logistica.correo_sesion(), ''), 'sql'),
  otorgado_el timestamptz not null default now(),
  primary key (perfil_id, permiso)
);

create table if not exists logistica.usuario_perfiles (
  email text not null check (email = lower(email) and email like '%@firplak.com'),
  perfil_id bigint not null references logistica.perfiles (id),
  asignado_por text not null default coalesce(nullif(logistica.correo_sesion(), ''), 'sql'),
  asignado_el timestamptz not null default now(),
  primary key (email, perfil_id)
);
create index if not exists usuario_perfiles_perfil_idx on logistica.usuario_perfiles (perfil_id);

-- ── Historial (lo escriben los triggers) ─────────────────────────────────

create table if not exists logistica.permisos_historial (
  id bigint generated always as identity primary key,
  accion text not null check (accion in (
    'dar_admin', 'quitar_admin', 'asignar_perfil', 'quitar_perfil',
    'crear_perfil', 'editar_perfil', 'eliminar_perfil', 'agregar_permiso', 'quitar_permiso'
  )),
  email text,
  perfil_id bigint,
  perfil_nombre text,
  permiso text,
  detalle text,
  -- Quiénes tenían el perfil cuando cambiaron sus permisos: responde «¿quién podía hacer X en tal fecha?».
  afectados text[],
  motivo text,
  actor text not null,
  fecha timestamptz not null default now()
);
create index if not exists permisos_historial_fecha_idx on logistica.permisos_historial (fecha desc);

-- ── Funciones de acceso ─────────────────────────────────────────────────

create or replace function logistica.es_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select logistica.es_firplak()
     and exists (select 1 from logistica.administradores where email = logistica.correo_sesion())
$$;

-- ¿La sesión tiene el permiso? Los administradores tienen todos.
create or replace function logistica.tiene_permiso(p_permiso text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select logistica.es_firplak() and (
    exists (select 1 from logistica.administradores where email = logistica.correo_sesion())
    or exists (
      select 1 from logistica.usuario_perfiles u
      join logistica.perfil_permisos p on p.perfil_id = u.perfil_id
      where u.email = logistica.correo_sesion() and p.permiso = p_permiso
    )
  )
$$;

-- Acceso efectivo de la sesión, para la app (menú, portal y botones).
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
    'perfiles', coalesce((
      select jsonb_agg(p.nombre order by p.nombre)
      from logistica.usuario_perfiles u join logistica.perfiles p on p.id = u.perfil_id
      where u.email = logistica.correo_sesion()
    ), '[]'::jsonb),
    'permisos', coalesce((
      select jsonb_agg(distinct pp.permiso)
      from logistica.usuario_perfiles u join logistica.perfil_permisos pp on pp.perfil_id = u.perfil_id
      where u.email = logistica.correo_sesion()
    ), '[]'::jsonb)
  ) end
$$;

-- Registra el ingreso (lo llama /auth/callback). Solo cuentas @firplak.com.
create or replace function logistica.registrar_ingreso(p_nombre text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not logistica.es_firplak() then
    return;
  end if;
  insert into logistica.usuarios (email, nombre)
  values (logistica.correo_sesion(), nullif(left(trim(coalesce(p_nombre, '')), 200), ''))
  on conflict (email) do update
    set ultimo_ingreso = now(), nombre = coalesce(excluded.nombre, logistica.usuarios.nombre);
end;
$$;

-- ── Historial por trigger ───────────────────────────────────────────────
-- Desde la app (sesión con correo) el cambio exige el motivo de la transacción;
-- desde el editor SQL (sin sesión) el actor queda como 'sql'.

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

drop trigger if exists administradores_historial on logistica.administradores;
create trigger administradores_historial after insert or delete on logistica.administradores
  for each row execute function logistica.registrar_cambio_permiso();
drop trigger if exists usuario_perfiles_historial on logistica.usuario_perfiles;
create trigger usuario_perfiles_historial after insert or delete on logistica.usuario_perfiles
  for each row execute function logistica.registrar_cambio_permiso();
drop trigger if exists perfil_permisos_historial on logistica.perfil_permisos;
create trigger perfil_permisos_historial after insert or delete on logistica.perfil_permisos
  for each row execute function logistica.registrar_cambio_permiso();
drop trigger if exists perfiles_historial on logistica.perfiles;
create trigger perfiles_historial after insert or update or delete on logistica.perfiles
  for each row execute function logistica.registrar_cambio_permiso();

-- ── Cambios desde la app: una transacción, solo administradores, con motivo ──
-- p_cambios: arreglo de { op, email?, perfil_id?, permiso?, nombre?, descripcion?, permisos?, emails? }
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

-- ── RLS: lectura solo para administradores (y cada quien ve lo suyo); escritura solo por cambiar_permisos() ──

alter table logistica.usuarios enable row level security;
alter table logistica.administradores enable row level security;
alter table logistica.perfiles enable row level security;
alter table logistica.perfil_permisos enable row level security;
alter table logistica.usuario_perfiles enable row level security;
alter table logistica.permisos_historial enable row level security;

drop policy if exists "admin lee usuarios" on logistica.usuarios;
create policy "admin lee usuarios" on logistica.usuarios for select to authenticated using ((select logistica.es_admin()));
drop policy if exists "admin lee administradores" on logistica.administradores;
create policy "admin lee administradores" on logistica.administradores for select to authenticated using ((select logistica.es_admin()));
drop policy if exists "admin lee perfiles" on logistica.perfiles;
create policy "admin lee perfiles" on logistica.perfiles for select to authenticated using ((select logistica.es_admin()));
drop policy if exists "admin lee permisos de perfiles" on logistica.perfil_permisos;
create policy "admin lee permisos de perfiles" on logistica.perfil_permisos for select to authenticated using ((select logistica.es_admin()));
drop policy if exists "admin o el mismo lee asignaciones" on logistica.usuario_perfiles;
create policy "admin o el mismo lee asignaciones" on logistica.usuario_perfiles for select to authenticated
  using (email = (select logistica.correo_sesion()) or (select logistica.es_admin()));
drop policy if exists "admin lee historial de permisos" on logistica.permisos_historial;
create policy "admin lee historial de permisos" on logistica.permisos_historial for select to authenticated using ((select logistica.es_admin()));

revoke all on logistica.usuarios, logistica.administradores, logistica.perfiles, logistica.perfil_permisos,
  logistica.usuario_perfiles, logistica.permisos_historial from anon, authenticated;
grant select on logistica.usuarios, logistica.administradores, logistica.perfiles, logistica.perfil_permisos,
  logistica.usuario_perfiles, logistica.permisos_historial to authenticated;

revoke all on function logistica.es_admin(), logistica.tiene_permiso(text), logistica.permisos_sesion(),
  logistica.registrar_ingreso(text), logistica.cambiar_permisos(text, jsonb), logistica.registrar_cambio_permiso() from public, anon;
grant execute on function logistica.es_admin(), logistica.tiene_permiso(text), logistica.permisos_sesion(),
  logistica.registrar_ingreso(text), logistica.cambiar_permisos(text, jsonb) to authenticated;

-- ── Datos iniciales ─────────────────────────────────────────────────────
-- Perfiles sugeridos, sin personas: el administrador los asigna (o los cambia) desde /admin/permisos.

insert into logistica.perfiles (nombre, descripcion) values
  ('Consulta general', 'Consulta todos los módulos, sin editar.'),
  ('Liberación de órdenes', 'Registra, elimina y restaura razones de liberación.'),
  ('Abastecimiento MP', 'Consulta y edita el VAB MP (estados y correos) y consulta el seguimiento de entregas.'),
  ('Compras', 'Aprueba o rechaza reprogramaciones de entrega y reenvía solicitudes a proveedores.'),
  ('Almacén MP', 'Consulta el VAB MP y el calendario de recepción de mercancía.')
on conflict do nothing;

insert into logistica.perfil_permisos (perfil_id, permiso)
select p.id, x.permiso
from logistica.perfiles p
join (values
  ('Consulta general', 'razones-incumplimiento-lib.consultar'),
  ('Consulta general', 'vab-mp.consultar'),
  ('Consulta general', 'entregas.consultar'),
  ('Consulta general', 'picking-traslados.consultar'),
  ('Liberación de órdenes', 'razones-incumplimiento-lib.consultar'),
  ('Liberación de órdenes', 'razones-incumplimiento-lib.registrar'),
  ('Abastecimiento MP', 'vab-mp.consultar'),
  ('Abastecimiento MP', 'vab-mp.editar'),
  ('Abastecimiento MP', 'entregas.consultar'),
  ('Compras', 'vab-mp.consultar'),
  ('Compras', 'entregas.consultar'),
  ('Compras', 'entregas.aprobar'),
  ('Almacén MP', 'vab-mp.consultar'),
  ('Almacén MP', 'entregas.consultar')
) as x (perfil, permiso) on x.perfil = p.nombre
on conflict do nothing;


-- El primer administrador se agrega desde el editor SQL (sin sesión el actor queda 'sql'):
--   insert into logistica.administradores (email) values ('<correo>@firplak.com');
--
-- Validación (solo lectura):
--   select logistica.permisos_sesion();     -- con sesión
--   select * from logistica.permisos_historial order by fecha desc limit 20;
--
-- Rollback:
--   begin;
--   drop function if exists logistica.cambiar_permisos(text, jsonb), logistica.registrar_ingreso(text),
--     logistica.permisos_sesion(), logistica.tiene_permiso(text), logistica.es_admin() cascade;
--   drop table if exists logistica.permisos_historial, logistica.usuario_perfiles, logistica.perfil_permisos,
--     logistica.perfiles, logistica.administradores, logistica.usuarios cascade;
--   drop function if exists logistica.registrar_cambio_permiso();
--   commit;
