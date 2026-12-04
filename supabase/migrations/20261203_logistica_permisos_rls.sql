-- Las políticas de las tablas pasan de «cualquier @firplak.com» a permisos por perfil.
-- APLICAR SOLO DESPUÉS de desplegar en Vercel la versión de la app con permisos
-- (si se aplica antes, la app vieja no sabe mostrar «sin acceso» y los usuarios sin perfil verían errores).
-- Requiere 20261203_logistica_permisos.sql. Antes de aplicarla, asignar perfiles a quienes usan la app.
-- logistica.tiene_permiso() incluye la validación del dominio @firplak.com.

-- Razones de incumplimiento de liberación
alter policy "firplak lee el catálogo" on logistica.razones_lib_catalogo using ((select logistica.tiene_permiso('razones-incumplimiento-lib.consultar')));
alter policy "firplak lee el histórico" on logistica.razones_lib_historico using ((select logistica.tiene_permiso('razones-incumplimiento-lib.consultar')));
alter policy "firplak lee las notas" on logistica.razones_lib_notas using ((select logistica.tiene_permiso('razones-incumplimiento-lib.consultar')));
alter policy "firplak lee los registros" on logistica.razones_lib_registros using ((select logistica.tiene_permiso('razones-incumplimiento-lib.consultar')));
alter policy "firplak lee eliminadas" on logistica.razones_lib_eliminadas using ((select logistica.tiene_permiso('razones-incumplimiento-lib.consultar')));
alter policy "firplak registra órdenes" on logistica.razones_lib_registros with check ((select logistica.tiene_permiso('razones-incumplimiento-lib.registrar')));
alter policy "firplak edita órdenes" on logistica.razones_lib_registros using ((select logistica.tiene_permiso('razones-incumplimiento-lib.registrar'))) with check ((select logistica.tiene_permiso('razones-incumplimiento-lib.registrar')));
alter policy "firplak elimina órdenes" on logistica.razones_lib_eliminadas with check ((select logistica.tiene_permiso('razones-incumplimiento-lib.registrar')));
alter policy "firplak actualiza eliminación" on logistica.razones_lib_eliminadas using ((select logistica.tiene_permiso('razones-incumplimiento-lib.registrar'))) with check ((select logistica.tiene_permiso('razones-incumplimiento-lib.registrar')));
alter policy "firplak restaura órdenes" on logistica.razones_lib_eliminadas using ((select logistica.tiene_permiso('razones-incumplimiento-lib.registrar')));

-- VAB MP
alter policy "firplak lee estados manuales" on logistica.vab_mp_estado_manual using ((select logistica.tiene_permiso('vab-mp.consultar')));
alter policy "firplak lee correos de proveedor" on logistica.vab_mp_correo_proveedor using ((select logistica.tiene_permiso('vab-mp.consultar')));
alter policy "firplak lee correos de contacto" on logistica.vab_mp_correo_contacto using ((select logistica.tiene_permiso('vab-mp.consultar')));
alter policy "firplak lee el historial de ediciones" on logistica.vab_mp_ediciones using ((select logistica.tiene_permiso('vab-mp.consultar')));
alter policy "firplak fija estados" on logistica.vab_mp_estado_manual with check ((select logistica.tiene_permiso('vab-mp.editar')));
alter policy "firplak cambia estados" on logistica.vab_mp_estado_manual using ((select logistica.tiene_permiso('vab-mp.editar'))) with check ((select logistica.tiene_permiso('vab-mp.editar')));
alter policy "firplak devuelve a automático" on logistica.vab_mp_estado_manual using ((select logistica.tiene_permiso('vab-mp.editar')));
alter policy "firplak edita correos de proveedor" on logistica.vab_mp_correo_proveedor with check ((select logistica.tiene_permiso('vab-mp.editar')));
alter policy "firplak cambia correos de proveedor" on logistica.vab_mp_correo_proveedor using ((select logistica.tiene_permiso('vab-mp.editar'))) with check ((select logistica.tiene_permiso('vab-mp.editar')));
alter policy "firplak quita correos de proveedor" on logistica.vab_mp_correo_proveedor using ((select logistica.tiene_permiso('vab-mp.editar')));
alter policy "firplak edita correos de contacto" on logistica.vab_mp_correo_contacto with check ((select logistica.tiene_permiso('vab-mp.editar')));
alter policy "firplak cambia correos de contacto" on logistica.vab_mp_correo_contacto using ((select logistica.tiene_permiso('vab-mp.editar'))) with check ((select logistica.tiene_permiso('vab-mp.editar')));
alter policy "firplak quita correos de contacto" on logistica.vab_mp_correo_contacto using ((select logistica.tiene_permiso('vab-mp.editar')));

-- Rollback: volver cada política a ((select logistica.es_firplak())) con los mismos alter policy.
