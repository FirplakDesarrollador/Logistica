-- VAB MP (Visor de Abastecimiento de MP): ediciones que el área hace sobre los datos de SAP.
-- Los datos vienen de reporting-api (Planos_Symphony.dbo.Informe_vab_mp); aquí solo viven las ediciones.
-- Ficha: llm-wiki/excels/vab-mp.md (decisiones 4, 5 y 15; diseño 4.3).
--
-- - Estado manual por línea de OC: queda fijo (prevalece sobre el calculado) hasta que alguien lo devuelve
--   a automático (borrar la fila). Motivo obligatorio al fijarlo.
-- - Correo principal y correos de contactos: por proveedor (aplican a todas sus OC).
-- - Correo del contacto de la OC: por contacto (OCPR.CntctCode).
-- - vab_mp_ediciones: historial de cada cambio (campo, antes, después, quién, cuándo). Lo llena un trigger;
--   nadie lo escribe ni lo borra desde la app.
-- - RLS: solo sesiones @firplak.com (logistica.es_firplak()).

-- ── Estado manual ──
create table logistica.vab_mp_estado_manual (
  doc_entry integer not null,
  line_num integer not null,
  numero_oc integer not null,
  numero_linea integer not null,
  estado text not null check (estado in ('PENDIENTE TOTAL', 'PENDIENTE PARCIAL', 'ATRASADA TOTAL', 'ATRASADA PARCIAL',
                                         'CUMPLIDA', 'INCUMPLIDA', 'CERRADA', 'REVISAR')),
  motivo text not null check (char_length(btrim(motivo)) between 3 and 500),
  actualizado timestamptz not null default now(),
  actualizado_por text not null default logistica.correo_sesion(),
  primary key (doc_entry, line_num)
);
comment on table logistica.vab_mp_estado_manual is 'Estado fijado a mano por línea de OC (VAB MP). Prevalece sobre el calculado; borrar la fila lo devuelve a automático.';

-- ── Correos editados ──
create table logistica.vab_mp_correo_proveedor (
  codigo_proveedor text primary key,
  correo_principal text check (correo_principal is null or correo_principal ~* '^[^@\s;]+@[^@\s;]+\.[^@\s;]+$'),
  correos_contactos text check (correos_contactos is null or char_length(correos_contactos) <= 2000),
  actualizado timestamptz not null default now(),
  actualizado_por text not null default logistica.correo_sesion()
);
comment on table logistica.vab_mp_correo_proveedor is 'Correos del proveedor editados en la app (VAB MP). Nulo = se usa el de SAP. Aplican a todas las OC del proveedor.';

create table logistica.vab_mp_correo_contacto (
  codigo_contacto integer primary key,
  codigo_proveedor text not null,
  correo text check (correo is null or correo ~* '^[^@\s;]+@[^@\s;]+\.[^@\s;]+$'),
  actualizado timestamptz not null default now(),
  actualizado_por text not null default logistica.correo_sesion()
);
comment on table logistica.vab_mp_correo_contacto is 'Correo del contacto de la OC editado en la app (VAB MP), por contacto de SAP (OCPR.CntctCode).';

-- ── Historial de ediciones ──
create table logistica.vab_mp_ediciones (
  id bigint generated always as identity primary key,
  tabla text not null,
  clave text not null,                -- doc_entry-line_num, código de proveedor o código de contacto
  referencia text,                    -- OC y línea, para mostrar
  campo text not null,
  accion text not null check (accion in ('FIJAR', 'CAMBIAR', 'QUITAR')),
  valor_anterior text,
  valor_nuevo text,
  motivo text,
  usuario text not null,
  fecha timestamptz not null default now()
);
create index vab_mp_ediciones_clave_idx on logistica.vab_mp_ediciones (tabla, clave, fecha desc);
create index vab_mp_ediciones_fecha_idx on logistica.vab_mp_ediciones (fecha desc);
comment on table logistica.vab_mp_ediciones is 'Historial de ediciones del VAB MP (estado manual y correos). Lo escribe un trigger; no se modifica ni se borra.';

-- Usuario y fecha los pone la base (el navegador no los puede falsear); también exige cuenta @firplak.com.
create or replace function logistica.vab_mp_antes_de_guardar() returns trigger language plpgsql set search_path = '' as $$
begin
  if not logistica.es_firplak() and current_user <> 'service_role' then
    raise exception 'Solo las cuentas @firplak.com pueden editar el VAB MP.' using errcode = '42501';
  end if;
  new.actualizado := now();
  new.actualizado_por := logistica.correo_sesion();
  return new;
end;
$$;

-- Registra cada cambio campo por campo. SECURITY DEFINER: escribe en el historial aunque el usuario no pueda.
create or replace function logistica.vab_mp_registrar_edicion() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_clave text;
  v_ref text;
  v_usuario text := coalesce(nullif(logistica.correo_sesion(), ''), current_user);
  v_viejo jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) else '{}'::jsonb end;
  v_nuevo jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) else '{}'::jsonb end;
  v_campo text;
  v_campos text[];
begin
  if tg_table_name = 'vab_mp_estado_manual' then
    v_clave := coalesce(v_nuevo ->> 'doc_entry', v_viejo ->> 'doc_entry') || '-' || coalesce(v_nuevo ->> 'line_num', v_viejo ->> 'line_num');
    v_ref := 'OC ' || coalesce(v_nuevo ->> 'numero_oc', v_viejo ->> 'numero_oc') || ' línea ' || coalesce(v_nuevo ->> 'numero_linea', v_viejo ->> 'numero_linea');
    v_campos := array['estado'];
  elsif tg_table_name = 'vab_mp_correo_proveedor' then
    v_clave := coalesce(v_nuevo ->> 'codigo_proveedor', v_viejo ->> 'codigo_proveedor');
    v_ref := 'Proveedor ' || v_clave;
    v_campos := array['correo_principal', 'correos_contactos'];
  else
    v_clave := coalesce(v_nuevo ->> 'codigo_contacto', v_viejo ->> 'codigo_contacto');
    v_ref := 'Contacto ' || v_clave || ' (' || coalesce(v_nuevo ->> 'codigo_proveedor', v_viejo ->> 'codigo_proveedor') || ')';
    v_campos := array['correo'];
  end if;

  foreach v_campo in array v_campos loop
    if (v_viejo ->> v_campo) is distinct from (v_nuevo ->> v_campo) then
      insert into logistica.vab_mp_ediciones (tabla, clave, referencia, campo, accion, valor_anterior, valor_nuevo, motivo, usuario)
      values (
        tg_table_name, v_clave, v_ref, v_campo,
        case tg_op when 'INSERT' then 'FIJAR' when 'DELETE' then 'QUITAR' else 'CAMBIAR' end,
        v_viejo ->> v_campo, v_nuevo ->> v_campo,
        case when tg_table_name = 'vab_mp_estado_manual' then v_nuevo ->> 'motivo' end,
        v_usuario
      );
    end if;
  end loop;
  return null;
end;
$$;
revoke all on function logistica.vab_mp_registrar_edicion() from public, anon, authenticated;

create trigger vab_mp_estado_manual_antes before insert or update on logistica.vab_mp_estado_manual
  for each row execute function logistica.vab_mp_antes_de_guardar();
create trigger vab_mp_correo_proveedor_antes before insert or update on logistica.vab_mp_correo_proveedor
  for each row execute function logistica.vab_mp_antes_de_guardar();
create trigger vab_mp_correo_contacto_antes before insert or update on logistica.vab_mp_correo_contacto
  for each row execute function logistica.vab_mp_antes_de_guardar();

create trigger vab_mp_estado_manual_historial after insert or update or delete on logistica.vab_mp_estado_manual
  for each row execute function logistica.vab_mp_registrar_edicion();
create trigger vab_mp_correo_proveedor_historial after insert or update or delete on logistica.vab_mp_correo_proveedor
  for each row execute function logistica.vab_mp_registrar_edicion();
create trigger vab_mp_correo_contacto_historial after insert or update or delete on logistica.vab_mp_correo_contacto
  for each row execute function logistica.vab_mp_registrar_edicion();

-- ── Permisos y RLS ──
alter table logistica.vab_mp_estado_manual enable row level security;
alter table logistica.vab_mp_correo_proveedor enable row level security;
alter table logistica.vab_mp_correo_contacto enable row level security;
alter table logistica.vab_mp_ediciones enable row level security;

grant select, insert, update, delete on logistica.vab_mp_estado_manual, logistica.vab_mp_correo_proveedor, logistica.vab_mp_correo_contacto to authenticated;
grant select on logistica.vab_mp_ediciones to authenticated;
grant all on logistica.vab_mp_estado_manual, logistica.vab_mp_correo_proveedor, logistica.vab_mp_correo_contacto, logistica.vab_mp_ediciones to service_role;

create policy "firplak lee estados manuales" on logistica.vab_mp_estado_manual for select to authenticated using ((select logistica.es_firplak()));
create policy "firplak fija estados" on logistica.vab_mp_estado_manual for insert to authenticated with check ((select logistica.es_firplak()));
create policy "firplak cambia estados" on logistica.vab_mp_estado_manual for update to authenticated using ((select logistica.es_firplak())) with check ((select logistica.es_firplak()));
create policy "firplak devuelve a automático" on logistica.vab_mp_estado_manual for delete to authenticated using ((select logistica.es_firplak()));

create policy "firplak lee correos de proveedor" on logistica.vab_mp_correo_proveedor for select to authenticated using ((select logistica.es_firplak()));
create policy "firplak edita correos de proveedor" on logistica.vab_mp_correo_proveedor for insert to authenticated with check ((select logistica.es_firplak()));
create policy "firplak cambia correos de proveedor" on logistica.vab_mp_correo_proveedor for update to authenticated using ((select logistica.es_firplak())) with check ((select logistica.es_firplak()));
create policy "firplak quita correos de proveedor" on logistica.vab_mp_correo_proveedor for delete to authenticated using ((select logistica.es_firplak()));

create policy "firplak lee correos de contacto" on logistica.vab_mp_correo_contacto for select to authenticated using ((select logistica.es_firplak()));
create policy "firplak edita correos de contacto" on logistica.vab_mp_correo_contacto for insert to authenticated with check ((select logistica.es_firplak()));
create policy "firplak cambia correos de contacto" on logistica.vab_mp_correo_contacto for update to authenticated using ((select logistica.es_firplak())) with check ((select logistica.es_firplak()));
create policy "firplak quita correos de contacto" on logistica.vab_mp_correo_contacto for delete to authenticated using ((select logistica.es_firplak()));

create policy "firplak lee el historial de ediciones" on logistica.vab_mp_ediciones for select to authenticated using ((select logistica.es_firplak()));
