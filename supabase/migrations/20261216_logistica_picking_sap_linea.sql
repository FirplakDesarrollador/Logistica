-- Número de línea de la lista de picking en SAP (PickListsLines.LineNumber) para cada línea de la app.
-- Se llena al crear la lista en SAP y se usa al efectuar el picking.
alter table logistica.picking_lineas add column if not exists sap_linea integer;
