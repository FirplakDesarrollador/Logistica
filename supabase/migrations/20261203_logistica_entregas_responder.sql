-- Respuesta del proveedor desde la página pública: una sola transacción que valida el token (hash),
-- la vigencia y el estado, y registra la respuesta. Evita respuestas dobles (bloqueo de la fila + estado)
-- y deja «proveedor» como actor en el historial. Solo la llama el servidor con la clave de servicio.

create or replace function logistica.entregas_responder(
  p_hash bytea, p_respuesta text, p_hoy date,
  p_nueva_fecha date default null, p_hora time default null, p_motivo text default null, p_observaciones text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s logistica.entregas_solicitudes%rowtype;
  v_motivo text := nullif(left(regexp_replace(trim(coalesce(p_motivo, '')), '\s+', ' ', 'g'), 1000), '');
  v_obs text := nullif(left(trim(coalesce(p_observaciones, '')), 1000), '');
begin
  select * into s from logistica.entregas_solicitudes where token_hash = p_hash for update;
  if not found then
    return jsonb_build_object('resultado', 'no_encontrada');
  end if;
  if s.estado <> 'notificacion_enviada' then
    return jsonb_build_object('resultado', 'ya_respondida', 'estado', s.estado, 'id', s.id);
  end if;
  if s.token_expira is null or s.token_expira < now() then
    return jsonb_build_object('resultado', 'expirada', 'id', s.id);
  end if;

  perform set_config('logistica.actor', 'proveedor', true);

  if p_respuesta = 'confirma' then
    update logistica.entregas_solicitudes
    set estado = 'entrega_confirmada', respuesta = 'confirma', respondido_el = now(),
        fecha_confirmada = s.fecha_entrega, hora_estimada = p_hora, observaciones = v_obs
    where id = s.id;
  elsif p_respuesta = 'reprograma' then
    if p_nueva_fecha is null or p_nueva_fecha < p_hoy then
      return jsonb_build_object('resultado', 'fecha_invalida');
    end if;
    if v_motivo is null or length(v_motivo) < 3 then
      return jsonb_build_object('resultado', 'motivo_invalido');
    end if;
    update logistica.entregas_solicitudes
    set estado = 'reprogramacion_solicitada', respuesta = 'reprograma', respondido_el = now(),
        nueva_fecha_propuesta = p_nueva_fecha, hora_estimada = p_hora, motivo_reprogramacion = v_motivo,
        observaciones = v_obs, diferencia_dias = p_nueva_fecha - s.fecha_entrega
    where id = s.id;
  else
    return jsonb_build_object('resultado', 'respuesta_invalida');
  end if;

  return jsonb_build_object('resultado', 'ok', 'id', s.id);
end;
$$;

revoke all on function logistica.entregas_responder(bytea, text, date, date, time, text, text) from public, anon, authenticated;
grant execute on function logistica.entregas_responder(bytea, text, date, date, time, text, text) to service_role;

-- Registro explícito en el historial con su actor (motor, reenvíos manuales, eventos y notificaciones).
create or replace function logistica.entregas_anotar(p_solicitud uuid, p_accion text, p_detalle jsonb, p_actor text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into logistica.entregas_historial (solicitud_id, codigo_proveedor, accion, detalle, actor)
  select p_solicitud, s.codigo_proveedor, p_accion, p_detalle, coalesce(nullif(p_actor, ''), 'sistema')
  from logistica.entregas_solicitudes s where s.id = p_solicitud
$$;

revoke all on function logistica.entregas_anotar(uuid, text, jsonb, text) from public, anon, authenticated;
grant execute on function logistica.entregas_anotar(uuid, text, jsonb, text) to service_role;
