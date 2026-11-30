# Verificación de documentos de demostración — 29 de noviembre de 2026

| Comprobación ejecutada | Resultado |
| --- | --- |
| Frontend: unidades/componentes, incluidos cinco casos de documentos | 83 aprobadas |
| Gateway: contratos y permisos, incluidos cuatro casos nuevos | 40 aprobadas |
| Order + PostgreSQL _test: pedidos, pagos y nueve casos de documentos/PDF | 25 aprobadas |
| Notification: contratos, autenticación y consumidores existentes | 11 aprobadas |
| Navegador: carta, carrito y QR, escritorio y móvil | 6 aprobadas |
| Navegador: flujo real móvil de documentos con Docker | 1 aprobada |
| **Casos distintos de esta verificación** | **166 aprobados** |

No se suman repeticiones ni los recuentos históricos de pasos anteriores. Las primeras pruebas detectaron selectores ambiguos en los tests y una configuración unitaria incompleta; se corrigieron. Una primera carga de la regresión del carrito agotó su espera durante la actualización de servicios; se repitió con servicios saludables. Los resultados de la tabla corresponden a las ejecuciones finales.

Compilación de frontend, Order, Gateway y Notification, typecheck y Compose aprobados. La migración 202611290003_demo_documents está aplicada en la base de Order real y su base de pruebas. Se actualizaron únicamente Order, Gateway y Notification; no se reconstruyeron infraestructura, Menu, Table ni Kitchen.

## Flujo real y conservación

El E2E se ejecutó en Edge con emulación móvil. Entró mediante QR vigente de mesa 10, agregó Lomo saltado, confirmó pago digital simulado y emitió una boleta sin DNI según las reglas configuradas. Descargó A4 y 80 mm y abrió el PDF en una ventana de impresión. Desde Mis pedidos emitió una factura para un segundo pedido pagado con datos explícitamente de prueba, sin afirmar identidad ni estado tributario del RUC.

Un segundo cliente de la misma mesa obtuvo 404 al intentar leer el documento ajeno. El mozo generó una precuenta que incluía los dos pagos y una selección pendiente de efectivo, diferenciada de los pedidos. Su lista de comprobantes no incluyó destinatario ni datos fiscales. El administrador de verificación filtró por pedido, consultó detalle y registró una anulación auditada de la factura creada por el propio test. La cuenta real del usuario no se modificó ni se pidió su contraseña.

La prueba terminó con sus dos pedidos DELIVERED, versión 3, la selección pendiente CANCELLED y la visita cerrada. Se conservaron todos los registros de demostración. Comparación de referencias: los **29 pedidos y 29 tickets anteriores** mantienen sus campos auditados; ahora existen **31 pedidos y 31 tickets** por los dos nuevos. Las diez mesas y los doce productos conservan sus campos auditados, incluidas capacidades, precios e imageUrl. No se modificaron fotografías ni se borraron volúmenes. Los QR exportados 01 y 09 continúan devolviendo 404; 02–08 y 10 resuelven 200.

## Documentos persistidos

| Documento | Estado | Total | Pagado | Saldo de la instantánea |
| --- | --- | --- | --- | --- |
| DEMO-BOLETA-00000001 | ISSUED | S/ 38.00 | S/ 38.00 | S/ 0.00 |
| DEMO-FACTURA-00000001 | VOID, anulación de prueba | S/ 30.00 | S/ 30.00 | S/ 0.00 |
| DEMO-PRECUENTA-00000001 | ISSUED | S/ 98.00 | S/ 68.00 | S/ 30.00 |

La precuenta se generó **antes de cancelar la selección pendiente**. Sus S/ 30.00 son históricos, no una deuda actual ni otro pedido: se conserva la instantánea sin reescribirla. La anulación de la factura no produjo devolución ni cambió el pago.

Se verificaron dos relaciones DocumentPayment, ambas por el importe exacto de un Checkout PAID, y ninguna reserva de pago para la precuenta. Auditoría: dos emisiones CLIENT, una WAITER y una anulación ADMIN. Los dos eventos order.created están publicados. La instantánea y numeración se preservan al anular; el trigger impide modificar el contenido o reabrir una anulación. Los endpoints públicos sin autorización devuelven 401 y el bundle del frontend no contiene los secretos de servidor auditados.

Identificadores de pedidos de demostración:

- 36a3374e-1430-4235-b1dc-092d38b120ae
- 8211c2a3-adbc-4e76-9b01-beb3e736c1cf

Los identificadores por sí solos no conceden acceso HTTP. Sus credenciales efímeras de cliente no se guardaron en el informe.

## PDF comprobados

Se reconstruyeron y analizaron seis PDF: boleta, factura y precuenta, cada uno en A4 y 80 mm. Un lector PDF independiente confirmó texto extraíble, nombre del restaurante, aviso de demostración, importes, numeración y dimensiones: A4 de 210 mm de ancho y ticket de 80 mm. La factura reconstruida muestra ANULADO. Las precuentas muestran que no son comprobantes tributarios. Una prueba adicional paginó ochenta líneas y observaciones en formato térmico sin cambiar el ancho.

Evidencia local: .cache/billing-demo-20261129/e2e.json, verification.json, pdf-verification.json, referencias antes/después, capturas y PDF. Se instaló pypdf únicamente dentro de esa caché para la lectura independiente; no se cambió Python global.

Ejemplos reales de demostración: [boleta A4](../.cache/billing-demo-20261129/boleta-A4.pdf), [boleta 80 mm](../.cache/billing-demo-20261129/boleta-80mm.pdf), [factura anulada A4](../.cache/billing-demo-20261129/factura-A4.pdf) y [precuenta A4](../.cache/billing-demo-20261129/prebill-A4.pdf).

## Límites comprobables

- No se probó una impresora física ni un teléfono real; se verificaron emulación móvil, archivos y apertura del visor. La impresión usa el navegador y su controlador.
- DNI/RUC: formato y longitud; no dígito verificador, identidad ni consulta SUNAT.
- Sin validez tributaria, IGV desglosado, datos legales inventados del emisor, QR tributario ni integración de facturación real.
- Un comprobante final por pedido/pago completo. Sin pagos parciales, cuentas divididas, combinación entre clientes, devoluciones ni reemplazo automático tras anulación.
- Los pedidos antiguos sin pago confirmado no se transforman en comprobantes mediante pagos ficticios; quedan para revisión.
- El administrador conserva su autenticación actual; la gestión completa de empleados y roles individuales sigue pendiente.
- El mozo accede a precuentas de visitas abiertas y metadatos de comprobantes; el administrador conserva el historial después del cierre.

Los nueve contenedores persistentes continúan healthy. Guía de uso, endpoints y comandos: [demo-documents.md](demo-documents.md).
