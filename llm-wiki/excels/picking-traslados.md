---
status: migrado
fase: 6
updated: 2026-12-29
playbook: v0.2
sources:
  - ../../excels-origen/picking-traslados/origen.json
  - ../../data/picking-traslados/perfil.md
  - ../../data/picking-traslados-pasillos/perfil.md
---

# Excel: Picking4.xlsm (+ PICKING POR PASILLOS.xlsm)

Picking de **solicitudes de traslado** del Almacén de Materia Prima (MP-01 → MP-03). El dato sale de **SAP** (decisión del desarrollador, 2026-12-15: el «sistema» del proceso es SAP, no MapyWork). En Vibeworkflow es el flujo «picking y traslados» (área Logística), donde aparece como «Libro de picking cuatro».

## 0. Recepción

| Campo | Valor |
|---|---|
| Archivo original | `excels-origen/picking-traslados/Picking4.xlsm`, entregado por el desarrollador desde su carpeta de Descargas (2026-12-15). No está en SharePoint con ese nombre. |
| Archivo enlazado | `excels-origen/picking-traslados/PICKING POR PASILLOS.xlsm`, en la raíz de «LOGISTICA - Documentos» (modificado 2025-09-04). Picking4 lee de su hoja `TOTAL MP` el pasillo de cada artículo (vínculo externo a SharePoint). |
| Dueño (valida las cifras) | Logística (desarrollador, 2026-12-16) |
| Usuarios y frecuencia de uso | Auxiliar de Almacén MP (Vibeworkflow). La hoja PICKING tiene `=NOW()` con 2026-12-14 9:28: se usa a diario. Frecuencia exacta `pendiente`. |
| Frecuencia de actualización | Cada picking: se pega la solicitud copiada de SAP. |
| Dolor actual | Copiar y pegar desde SAP; liberar ítems que aún no han entrado al almacén; firma en papel de quien recibe (ver sección 2). |
| Tamaño | Picking4: 0,2 MB, 316 líneas pegadas en QUERY. TOTAL MP: 3.196 artículos con pasillo. |

Hojas de trabajo relacionadas (instructivos, no datos): `ALMACÉN MP/HDT's ALMACEN/HDT Picking y entrega ok.xlsx`, `HDT Picking accesorios hidro ok.xlsx`, `HDT Picking tableros y fondos (PEND).xlsx`.

## 1. Perfil

Perfiles completos: [`data/picking-traslados/perfil.md`](../../data/picking-traslados/perfil.md) (Picking4) y [`data/picking-traslados-pasillos/perfil.md`](../../data/picking-traslados-pasillos/perfil.md) (PICKING POR PASILLOS).

**Picking4.xlsm**

| Hoja | Qué es |
|---|---|
| `QUERY` | Pegado de las líneas de la solicitud de traslado tal como salen de SAP (112 columnas, casi todas vacías: campos de usuario del documento). Útiles: `Número de artículo`, `Descripción del artículo`, `De almacén` (MP-01), `Almacén destino` (MP-03 en 315 de 316), `Cantidad`, `UndComp`. **No trae el número de la solicitud.** No es Power Query: es una hoja donde se pega. |
| `PICKING` | Resultado: artículos únicos con descripción, cantidad total, marca PESADO y pasillo. Encabezado en la fila 3 (fila 1: fecha `=NOW()`). 74 artículos en la copia recibida. |
| `Hoja1` | Lista de 147 materias primas pesadas (igual a `MP PESADA` del otro libro). |
| `Hoja2` | Copia vieja de PICKING (fecha 2025-07-01). |

**Macro `Macro1`** (4 botones la ejecutan): borra PICKING!A3:C2000, copia QUERY!A1:A5000 como valores en PICKING!A3, quita duplicados y copia las fórmulas de B2:D2 a B4:D120.

**PICKING POR PASILLOS.xlsm**: `TOTAL MP` (3.196 artículos: código, descripción, **PASILLO**, tipo TOC, stock), `MP PESADA` (147), y sus propias `QUERY`/`PICKING` ocultas (versión anterior del mismo picking, con «tipo de MP» CAÓTICO/PESADO).

Problemas conocidos detectados (de `lecciones.md`):

- [x] Encabezado que no está en la fila 1 (PICKING: fila 3; el perfilador detectó la fila 6).
- [x] Catálogo con variantes: PASILLO en TOTAL MP mezcla números 1–8 con textos `MESA`/`mesa`, `FPK`/`fpk`, `PAPELERIA`/`papeleria`, `PESADO`, `NC O NE` (468), `T` (248), `P`, `CEDI`, `INHOUSE`, `FERMETAL`.
- [x] Tipos mixtos: `Cantidad` de QUERY tiene un "0.7" como texto; el pasillo de PICKING trae `#N/A` cuando el artículo no está en TOTAL MP.
- [x] Hoja vieja que se conserva (`Hoja2`).
- [ ] Dependencia de otro libro: **nueva** (vínculo externo a SharePoint para el pasillo).

## 2. Análisis (aprobado por el desarrollador el 2026-12-16)

### Proceso actual (Vibeworkflow + HDT)

1. SAP: Inventario > Efectuar picking y embalar > gestor de picking; solo solicitudes de traslado de MP-01 o MP-11; liberar para lista de picking. (En Vibeworkflow: copiar la tabla de la solicitud y pegarla en `QUERY`.)
2. Picking4: Macro1 consolida por artículo, marca PESADO y pone el pasillo; se imprime.
3. Separar por pasillo; el líder revisa el picking contra la lista.
4. Entregar en la bodega destino; **quien recibe firma el documento impreso** («letra legible»).
5. SAP: desde la lista de picking, crear la **transferencia de stock** e imprimirla.

### Reglas de negocio (fórmulas)

| Regla | Fórmula original (celda) | Función TypeScript | Validada |
|---|---|---|---|
| Artículos únicos de la solicitud | Macro1 (`RemoveDuplicates` sobre QUERY!A) | `pendiente` | no |
| Descripción | `PICKING!B2 = IFERROR(VLOOKUP(A2,QUERY!A:B,2,0),"")` | `pendiente` | no |
| Cantidad total por artículo | `PICKING!C2 = SUMIF(QUERY!A:A,A2,QUERY!E:E)` | `pendiente` | no |
| MP pesada | `PICKING!D2 = IF(VLOOKUP(A2,Hoja1!A:A,1,0)=A2,"PESADO","")` | `pendiente` | no |
| Pasillo | `PICKING!E3 = VLOOKUP(A3,'[PICKING POR PASILLOS]TOTAL MP'!B:D,3,0)` | `pendiente` | no |

### Códigos de pasillo (TOTAL MP, columna PASILLO)

Significados confirmados por el desarrollador (2026-12-16):

| Código | Significado | Artículos |
|---|---|---|
| `1` a `8` | Número de pasillo del Almacén MP | 1.666 |
| `T` | Zona de **tableros**; ahí también se guardan las láminas (cartón) | 248 |
| `NC O NE` | **No se mueven o no existen** | 468 (25 con stock) |
| `FPK` / `fpk` | La misma caja tiene **otro código para fabricarla en Firplak** | 25 |
| `FERMETAL` | Material **de ese cliente** | 3 |
| `INHOUSE` | **Dotación que maneja un proveedor dentro de la planta** | 2 |
| `PESADO`, `MESA`, `PAPELERIA` | Por su nombre: MP pesada, mesa de apoyo, papelería (no confirmados) | 146, 20, 26 |
| `CEDI` | Se almacena en el CEDI | 2 |
| `P` | `pendiente` (nadie lo sabe todavía) | 2 |

Las variantes en minúscula (`mesa`, `fpk`, `papeleria`) se tratan como el mismo código.

### Decisiones

- **Fuente: SAP por Service Layer**, no SQL directo (desarrollador, 2026-12-15; alineado con la decisión de la Dirección del 2026-12-09). Skill `sap-service-layer-lectura`. La cuenta de Service Layer la entrega el desarrollador como variables de entorno.
- **El pasillo solo existe en la hoja `TOTAL MP`** (no en SAP): la app necesita un catálogo de pasillos editable por Logística, cargado inicialmente desde `TOTAL MP`.
- Artículo sin ubicación (`NC O NE`, código `P` o sin pasillo) dentro de una solicitud: se muestra **con alerta**, no se bloquea.
- **Alcance: traslados entre todas las bodegas**, no solo MP-01 → MP-03.
- **La app escribe en SAP** (desarrollador, 2026-12-16: «la gracia es quitar esos tres procesos y volverlos automáticos»). Skill `sap-service-layer-escritura`.

### Escrituras en SAP (aprobadas por el desarrollador; cuerpos por confirmar contra ``)

| Paso manual de hoy | En la app | Operación en Service Layer |
|---|---|---|
| Liberar para lista de picking | Al generar el picking de las solicitudes elegidas | Crear lista de picking (`PickLists`) con las líneas de las solicitudes de traslado |
| Efectuar picking completo | Al confirmar las cantidades separadas (y la revisión del líder) | Actualizar las cantidades recogidas de la lista de picking |
| Crear transferencia de stock | Al firmar quien recibe | Crear la transferencia (`StockTransfers`) basada en la solicitud, con las cantidades entregadas |
| (solo en pruebas) | Antes de transferir, si PruebasFirplak no tiene la tasa del día | Copiar la tasa USD del día de Firplak_SA (solo lectura allá) a PruebasFirplak con `SBOBobService_SetCurrencyRate`. Aprobada por el desarrollador el 2026-12-16 («usa la 2»). Nunca corre si la compañía es Firplak_SA. Queda en `sap_escrituras` como `tasa.pruebas` |

Cada una la dispara una persona con permiso, se prueba primero en la compañía de pruebas de SAP, no se duplica en reintentos y queda en un historial.

### Entrega y firma (decisión del desarrollador, 2026-12-16)

**Firma en la pantalla**, con el mismo proceso de la app de TI (acta de entrega de equipos: `Desktop/TI`, `src/components/SignaturePad.tsx`, `src/app/dashboard/inventory/assign/page.tsx`, `src/lib/pdf-utils.ts`). Reemplaza la firma en papel del paso 4 del proceso actual.

1. El auxiliar (con su sesión @firplak.com) abre la solicitud entregada y elige **quién recibe** de una lista de personas.
2. Quien recibe **firma en la pantalla** (`signature_pad`, ventana a pantalla completa con Limpiar / Cancelar / Guardar; la firma se reduce a ~600 px en PNG para que pese poco).
3. Validaciones antes de guardar: persona, solicitud y firma obligatorias; bloqueo contra doble toque.
4. **Sin PDF ni acta** (decisión del desarrollador, 2026-12-16). Se guarda solo un registro del traslado: fecha y hora, solicitud(es) de SAP, bodega de origen y destino, artículos y cantidades entregadas, alertas u observaciones, quién entrega (sesión) y quién recibe.
5. La firma se guarda **solo como PNG cifrado** (AES-256-GCM en el servidor, clave en la variable `FIRMAS_CLAVE`; nunca en texto claro en la base). Al consultar, el servidor la descifra y la app la muestra como imagen.
6. **Historial**: listado de los traslados con sus detalles y la firma como imagen. Si se reintenta tras un error no se duplica. Con la firma, la app crea la transferencia de stock en SAP.

**Regla de planta** (desarrollador, 2026-12-16): quien recibe debe ser de la planta del almacén de destino. Si no lo es, la app muestra «{nombre} es de {planta} y la mercancía va a {almacén} ({plantas}). No puede recibirla.» y no deja firmar. La planta sale de `talento_humano.empleados`; la relación almacén → plantas está en `logistica.picking_almacen_plantas` y se edita en «Pasillos y almacenes». La búsqueda de quién recibe ya filtra a esas plantas, y el servidor lo vuelve a comprobar. Un almacén sin plantas asignadas no se puede entregar. **Las plantas de Calidad («Calidad», «Marmol (Calidad)», «Muebles (Calidad)», «Fibra (Calidad)») y «Todos» no pueden recibir** (desarrollador, 2026-12-29): no salen en la lista para asignar y la tabla las rechaza (migración `20261229_logistica_picking_plantas_excluidas.sql`). **Propuesta inicial, por confirmar:** MP-03 Fibra de vidrio, MP-04 Muebles, MP-06 Moldes, MP-07 Servicios, MP-09 I+D+I, MP-10 Marmol sintetico, MP-11 y MP-12 Cefi (por el nombre del almacén). Sin asignar todavía: MP-01, MP-02, MP-05, MP-08, PT-*, CT-*, CN-*, CO-01.

**Quién recibe:** se elige de `talento_humano.empleados`, **solo activos** (desarrollador, 2026-12-16). Hoy: 340 activos de 1.029 (empresas Firplak, Jiro, Saitemp y Vinculamos; 28 plantas). Se muestran nombre, cargo, área y planta. La tabla la mantiene otra app y solo el rol `postgres` tiene acceso: **no se modifica nada en `talento_humano`**. La app la lee con una función `security definer` en el schema `logistica` que devuelve solo esas columnas de los activos y exige permiso del módulo (se crea en la fase 3, en una migración). No tiene correo, así que la identidad de quien recibe es la persona elegida más su firma; quien entrega queda con su sesión @firplak.com.

### Preguntas abiertas

1. Código de pasillo `P`: sin significado conocido.
2. Cuenta de Service Layer: resuelta. Variables `SAP_*` en `.env.local` (2026-12-16) y en Vercel (2026-12-29). Verificado: la app desplegada en Vercel lee las solicitudes de PruebasFirplak (el firewall deja pasar a Vercel). Es una cuenta administradora (decisión del desarrollador), así que el límite a las tres operaciones lo pone el código, no el permiso del usuario de SAP.

### Conexión a SAP (verificada 2026-12-16)

- Cliente `src/lib/sap/service-layer.ts` con certificate pinning (`SAP_SL_CERT_SHA256`). Prueba: `npm run sap:probar [-- --compania PruebasFirplak]`, solo lectura.
- Compañía de pruebas: **PruebasFirplak**. Las escrituras se prueban ahí antes de Firplak_SA.
- Lectura OK en ambas compañías (`InventoryTransferRequests`: DocEntry, DocNum, DocDate, FromWarehouse, ToWarehouse, DocumentStatus). Un primer intento contra Firplak_SA agotó los 60 s y el siguiente respondió en 2 s: tratar los tiempos agotados de SAP como error temporal con mensaje claro.
- Falta verificar que Vercel llega al host de Service Layer.
- **Candado de escritura** (desarrollador, 2026-12-16): variable `SAP_ESCRITURA_COMPANIA`. Solo se escribe si es igual a `SAP_COMPANY_DB`.
- **Todo en pruebas hasta confirmar el proceso** (desarrollador, 2026-12-16): local y Vercel con `SAP_COMPANY_DB=PruebasFirplak` y `SAP_ESCRITURA_COMPANIA=PruebasFirplak`. El módulo muestra el aviso «Entorno de pruebas de SAP» en todas las pantallas. Para pasar a producción, cuando el desarrollador lo confirme: cambiar las dos variables a `Firplak_SA` en Vercel. Los pickings de Supabase se guardan por compañía, así que los de prueba no se mezclan con los reales.

### Cómo se hace hoy en SAP (lectura de `$metadata` y documentos reales, 2026-12-16)

Caso seguido en Firplak_SA (solo lectura): solicitud 74936 (MP-01 → MP-10) → lista de picking 45613 → transferencia 147641.

- **Lista de picking** (`PickLists`, objeto 156, clave `Absoluteentry`): `PickDate`, `Name` (quien recoge, hoy un nombre de rol), `Remarks` (hoy la hora), `Status`. Líneas `PickListsLines`: `BaseObjectType = 1250000001` (solicitud de traslado), `OrderEntry` = DocEntry de la solicitud, `OrderRowID` = LineNum, `ReleasedQuantity`, `PreviouslyReleasedQuantity`, `PickedQuantity`, `PickStatus`.
- Estados (`BoPickStatus`): `ps_Released`, `ps_Picked`, `ps_PartiallyPicked`, `ps_PartiallyDelivered`, `ps_Closed`. En Firplak_SA hay 45.613 listas: 45.611 cerradas, 2 parcialmente entregadas y ninguna abierta. Logística crea, efectúa y cierra la lista el mismo día.
- **Transferencia** (`StockTransfers`): `FromWarehouse`, `ToWarehouse`, `Comments` (hoy «Basado en Solicitud de traslado N»). Líneas `StockTransferLines`: `BaseType = "InventoryTransferRequest"`, `BaseEntry`, `BaseLine`, `ItemCode`, `Quantity`, `FromWarehouseCode`, `WarehouseCode`. Al transferir, la solicitud y la lista de picking quedan cerradas.
- **Línea de la solicitud** (`InventoryTransferRequests.StockTransferLines`): `LineNum`, `ItemCode`, `ItemDescription`, `Quantity`, `RemainingOpenQuantity`, `FromWarehouseCode`, `WarehouseCode`, `LineStatus`, `MeasureUnit`, `UoMCode`.
- **Sin ubicaciones ni lotes:** ninguno de los 32 almacenes tiene ubicaciones activas, y ninguna línea reciente de picking o transferencia lleva lotes ni series. Las escrituras no necesitan asignar ubicaciones ni lotes.
- Acciones de servicio que existen: `PickListsService_UpdateReleasedAllocation` y `PickListsService_Close`.
- PruebasFirplak es una copia del 2026-10-30, con la misma estructura. Ahí se ve una línea recogida por encima de lo liberado (201,15 contra 183,27), así que SAP lo permite. La app no lo permitirá sin una alerta.

**Cuerpos propuestos** (se confirman con pruebas en PruebasFirplak antes de usarlos):

1. Crear lista: `POST PickLists` con `PickDate`, `Name` (persona de la app), `Remarks` («App Logística, picking #id») y una línea por línea de solicitud: `{ BaseObjectType: 1250000001, OrderEntry, OrderRowID, ReleasedQuantity }`.
2. Efectuar: `PATCH PickLists(id)` con `PickListsLines: [{ LineNumber, PickedQuantity }]`.
3. Transferir: un `POST StockTransfers` por solicitud, con `FromWarehouse`, `ToWarehouse`, `Comments` («Basado en Solicitud de traslado N. App Logística, entrega #id») y líneas `{ BaseType: "InventoryTransferRequest", BaseEntry, BaseLine, ItemCode, Quantity, FromWarehouseCode, WarehouseCode }`. Luego se verifica que la lista quede `ps_Closed`.

### Prueba de escritura en PruebasFirplak (aprobada por el desarrollador, 2026-12-16)

Código: `crearListaPicking`, `efectuarPicking` y `crearTransferencia` en `src/lib/sap/escritura.ts`, con el candado `SAP_ESCRITURA_COMPANIA`. Solicitud de prueba 73489 (DocEntry 76197, PT-03 → PT-08, 1 unidad):

| Paso | Resultado |
|---|---|
| 1. `POST PickLists` | Lista **44418**, `ps_Released`, liberado 1 |
| 2. `PATCH PickLists(44418)` con `PickedQuantity` | `ps_Picked`, recogido 1 |
| 3. `POST StockTransfers` basada en la solicitud | Transferencia **145344**. SAP cerró la lista (`ps_Closed`) y la solicitud (`bost_Close`) solo |

Aprendido en la prueba:

- **Tasa de cambio del día:** SAP no crea la transferencia sin la tasa de cambio de la fecha («Update the exchange rate»). La revisa en `DocDate`, `DueDate` y `TaxDate`, que por defecto son hoy. PruebasFirplak no tiene tasas después del 2026-10-30, así que la prueba se hizo con fecha 2026-10-30 en las tres. En Firplak_SA las tasas se cargan a diario. Si falta, la app muestra «SAP no tiene cargada la tasa de cambio del día…». `crearTransferencia` acepta `fecha` solo para pruebas; en la app siempre es hoy.
- **Periodo contable bloqueado** (2026-12-16): la primera entrega desde la app falló con «Posting period locked» porque el periodo 2026-12 de PruebasFirplak estaba `ltLocked` (en Firplak_SA está desbloqueado). Con aprobación explícita del desarrollador, el agente lo pasó a `ltUnlocked` con `CompanyService_UpdateFinancePeriod`, solo en PruebasFirplak y solo ese periodo (respuesta 204, verificado después). No es una operación de la app. En enero de 2027 habrá que repetirlo en PruebasFirplak si se sigue probando.
- **Sin stock en el almacén de origen** (2026-12-23): SAP rechaza la lista de picking entera («Released quantity exceeds available quantity») si un artículo no tiene stock suficiente en el almacén de origen. La app revisa el stock (`Items`, `InStock` por almacén) antes de crear la lista. Para seguir la prueba con la solicitud 73649, con aprobación explícita del desarrollador, el agente creó en PruebasFirplak la entrada de mercancías 1258730 en MP-01 (4 artículos, cuenta 61209540 como los ajustes de inventario reales, costo del almacén). No es una operación de la app.
- **Liberar solo lo que haya** (decisión del desarrollador, 2026-12-29): si el almacén de origen no tiene stock suficiente, el picking libera en SAP solo lo disponible, primero la solicitud más antigua. Las líneas sin nada de stock no entran al picking y siguen libres para otro. Lo que falte sigue pendiente en la solicitud de SAP. La revisión del picking muestra lo que se va a liberar, la marca «Sin stock suficiente» y la tabla «Quedan por fuera». `picking_lineas.cantidad_solicitada` es lo liberado y `cantidad_pendiente` (columna nueva) lo que estaba pendiente al generar. Si ningún artículo tiene stock, no se crea nada. El stock que se compara es el total del almacén (`InStock`); si parte ya está liberado en otra lista, SAP puede rechazarlo igual.
- **Tiempo agotado en el primer inicio de sesión:** dos veces, el primer login después de un rato sin uso no respondió en 60 s; el siguiente respondió en segundos. En una escritura, un tiempo agotado no dice si SAP creó el documento. Antes de reintentar hay que buscarlo en SAP; en la prueba no se había creado nada. La app debe registrar la escritura como `pendiente` en `sap_escrituras` y verificarla en SAP antes de repetirla.

## 3. Datos (Supabase, 2026-12-16)

Migración `supabase/migrations/20261216_logistica_picking_traslados.sql`, aplicada en Manufactura (schema `logistica`):

| Tabla | Para qué | Quién escribe |
|---|---|---|
| `picking_ubicaciones` | Códigos de pasillo, significado y si generan alerta (`NC O NE`, `P`) | Permiso `pasillos` |
| `picking_articulos` | Catálogo: pasillo y MP pesada por artículo | Permiso `pasillos` |
| `picking_articulos_cambios` | Historial del catálogo (trigger) | Automático |
| `picking_listas` | Cada picking (= lista de picking en SAP), con clave de idempotencia | Servidor |
| `picking_lineas` | Líneas de las solicitudes, con cantidades solicitada, separada y entregada, y foto de pasillo y pesado | Servidor |
| `picking_entregas` | Quién recibe (copia de empleados) y firma PNG cifrada (`bytea`) | Servidor |
| `sap_escrituras` | Historial de toda escritura en SAP, con clave única para no repetirla | Servidor |

- Función `picking_empleados_activos(p_buscar)`: nombre, cargo, área y planta de empleados activos; exige el permiso `entregar`. Máximo 50 resultados.
- Permisos nuevos: `picking-traslados.separar`, `picking-traslados.entregar`, `picking-traslados.pasillos`.
- **Carga inicial** (`node scripts/cargar-supabase.mjs picking-traslados`, solo inserta artículos nuevos): 2.362 artículos. Son los 2.338 de TOTAL MP más 24 MP pesadas de Hoja1 que no estaban en TOTAL MP; esas 24 quedan sin pasillo, así que salen con alerta. Las MP pesadas son 147; `MP PESADA` y Hoja1 son la misma lista.
- Dato para revisar con Logística: de los 146 artículos con pasillo `PESADO`, solo 78 están en la lista de MP pesadas; además hay 45 artículos de la zona `T` que sí están en esa lista.

## 4. Pantallas (revisadas y funcionando, 2026-12-29)

| Ruta | Qué hace | Permiso | Escribe en SAP |
|---|---|---|---|
| `/picking-traslados` | Solicitudes abiertas de SAP (todas las bodegas), con filtros, alertas de ubicación y picking activo; se eligen para revisar | consultar (elegir: separar) | No |
| `/picking-traslados/solicitud/[entry]` | Detalle de una solicitud abierta: datos, líneas abiertas con pendiente, pasillo, pesado, alerta y picking activo; acceso directo a «Revisar picking» | consultar | No |
| `/picking-traslados/picking/nuevo?sol=…` | Revisión: hoja de picking por pasillo, un renglón por artículo (como la hoja PICKING), con pesados y alertas | separar | Botón «Generar picking» → `POST PickLists` |
| `/picking-traslados/picking` | Lista de pickings de la compañía actual | consultar | No |
| `/picking-traslados/picking/[id]` | Detalle: cantidades separadas por artículo, historial de escrituras en SAP, «Verificar en SAP» si una respuesta se perdió, «Anular picking» con motivo | consultar (confirmar y anular: separar) | «Confirmar lo separado» → `PATCH PickLists` |
| `/picking-traslados/picking/[id]/entrega` | Entrega: quién recibe (activos de las plantas del destino), cantidades entregadas por artículo (por defecto lo separado), observaciones y firma en pantalla | entregar | «Registrar entrega» → `POST StockTransfers`, una por solicitud |
| `/picking-traslados/historial` | Lista de entregas con quién recibió, quién entregó y las transferencias de SAP | consultar | No |
| `/picking-traslados/historial/[id]` | Detalle de la entrega: datos, firma descifrada, líneas y transferencias; «Reintentar transferencias» si alguna falló | consultar (reintentar: entregar) | Reintento → `POST StockTransfers` (busca antes por la marca) |
| `/picking-traslados/pasillos` | Catálogo de artículos (pasillo y MP pesada) con historial de cambios, códigos de pasillo y quién puede recibir en cada almacén | consultar (editar: pasillos) | No |

- Código: `src/lib/picking-traslados/` (tipos, lectura de SAP con caché de 60 s, consolidación) y `src/app/picking-traslados/acciones.ts` (acciones con permiso, candado, datos frescos de SAP, registro `pendiente` y resultado en `sap_escrituras`).
- **Reparto de lo separado:** se escribe por artículo (como en el Excel) y la app lo reparte entre sus líneas de solicitud, primero la más antigua, sin pasar lo pendiente de cada una. No se permite separar más de lo solicitado.
- **Si SAP no responde al crear la lista**, el picking queda «sin confirmar en SAP». «Verificar en SAP» busca la lista por la marca `App Logística · picking N` en `Remarks`; si la encuentra la enlaza y, si no, la crea.
- Una línea de solicitud que ya está en un picking activo de la app no se puede volver a elegir.
- **Entrega:** una sola por picking. Se pueden entregar menos unidades de las separadas; lo que falte sigue pendiente en la solicitud de SAP. La firma se cifra antes de guardarse. Si una transferencia falla, la entrega queda guardada y se reintenta desde el historial; el reintento busca primero en SAP la marca `App Logística · entrega N.` en `Comments` para no duplicar.
- **Anular** solo cambia el picking en la app (estado `anulada`, con motivo) y libera sus líneas. No cierra la lista en SAP: hay que cerrarla allá. Cerrarla desde la app sería una operación nueva (`PickListsService_Close`) que necesita aprobación.
- Pendiente de definir: si la revisión del líder es un paso aparte (hoy no lo es).
