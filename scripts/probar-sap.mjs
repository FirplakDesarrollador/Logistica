// Prueba de conexión a SAP Service Layer (solo lectura).
// Uso: npm run sap:probar [-- --compania PruebasFirplak]
// Muestra solo el estado de la conexión y conteos; nunca credenciales ni datos de documentos.
import nextEnv from "@next/env";

nextEnv.loadEnvConfig(process.cwd(), true, { info() {}, error() {} });

const i = process.argv.indexOf("--compania");
if (i > 0 && process.argv[i + 1]) process.env.SAP_COMPANY_DB = process.argv[i + 1];

const sap = await import("../src/lib/sap/service-layer.ts");

try {
  console.log(`Compañía: ${sap.companiaSap()}`);
  const abiertas = await sap.slContar("InventoryTransferRequests", "DocumentStatus eq 'bost_Open'");
  console.log(`Conexión OK. Solicitudes de traslado abiertas: ${abiertas}`);

  const muestra = await sap.slGet(
    "InventoryTransferRequests?$select=DocEntry,DocNum,DocDate,FromWarehouse,ToWarehouse,DocumentStatus&$top=1&$orderby=DocEntry desc",
  );
  const campos = Object.keys(muestra.value?.[0] ?? {}).filter((k) => !k.startsWith("odata"));
  console.log(`Campos leídos de la última solicitud: ${campos.join(", ") || "(ninguna)"}`);
} catch (e) {
  console.error(`Falló: ${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
} finally {
  await sap.slCerrarSesion();
}
