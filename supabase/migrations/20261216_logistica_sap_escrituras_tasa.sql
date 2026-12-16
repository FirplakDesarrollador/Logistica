-- Operación de apoyo solo para la compañía de pruebas: copiar la tasa del dólar del día desde Firplak_SA
-- (aprobada por el desarrollador el 2026-12-16). Nunca se usa en Firplak_SA.
alter table logistica.sap_escrituras drop constraint if exists sap_escrituras_operacion_check;
alter table logistica.sap_escrituras add constraint sap_escrituras_operacion_check
  check (operacion in ('picklist.crear', 'picklist.efectuar', 'transferencia.crear', 'tasa.pruebas'));
