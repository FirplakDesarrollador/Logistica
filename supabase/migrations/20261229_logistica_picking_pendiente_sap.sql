-- Liberar solo lo que haya (decisión del desarrollador, 2026-12-29): si el almacén de origen no tiene stock
-- suficiente, el picking libera en SAP solo lo disponible. cantidad_solicitada pasa a ser lo liberado en la
-- lista de picking; cantidad_pendiente guarda lo que estaba pendiente en la solicitud de SAP al generar.
alter table logistica.picking_lineas
  add column if not exists cantidad_pendiente numeric check (cantidad_pendiente is null or cantidad_pendiente > 0);

comment on column logistica.picking_lineas.cantidad_solicitada is 'Cantidad liberada en la lista de picking de SAP (puede ser menor que lo pendiente si no había stock).';
comment on column logistica.picking_lineas.cantidad_pendiente is 'Pendiente de la línea en la solicitud de SAP al generar el picking.';
