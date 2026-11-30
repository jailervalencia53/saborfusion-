# Verificación del paso 13 — 29 de noviembre de 2026

## Resultados automatizados

| Comprobación | Resultado final |
| --- | --- |
| Frontend: componentes/unidades, incluidos ocho casos de cuentas | 91 aprobadas |
| Gateway: contratos, privacidad, permisos y CSRF | 43 aprobadas |
| Order + PostgreSQL `_test`: pedidos, documentos y 26 casos de cuentas | 51 aprobadas |
| Navegador: carta, carrito y QR, escritorio y móvil emulado | 6 aprobadas |
| Navegador con Docker real: cuenta compartida, escritorio y móvil emulado | 2 aprobadas |
| **Casos distintos ejecutados en esta fase** | **193 aprobados** |

No se suman repeticiones ni resultados históricos. Los cambios adicionales al resumen del mozo detectaron respuestas incompletas en pruebas: se añadió validación de payload para impedir tratar una respuesta ajena/incompleta como una cuenta financiera. Se corrigieron los selectores de navegador y tipos de helpers de pruebas. La primera validación de Compose detectó una indentación incorrecta de la nueva variable y se corrigió antes de recrear servicios. Las ejecuciones finales son las informadas en la tabla.

Compilaciones de frontend, Gateway y Order correctas, TypeScript estricto correcto y `docker compose config --quiet` válido. La migración `202611290004_shared_accounts` está aplicada en las bases Order real y `_test`. No se hizo reset, seed ni borrado de volúmenes. Se reconstruyeron/recrearon únicamente Order y Gateway. Los otros siete contenedores se conservaron.

## Archivos principales

- Nuevos: `services/order-service/src/accounts/{accounts.service.ts,accounts.controller.ts,contracts.ts}`, `services/order-service/test/accounts.test.ts`, migración `202611290004_shared_accounts/migration.sql` y `apps/api-gateway/src/billing/accounts.controller.ts`.
- Order modificados: `prisma/schema.prisma`, `src/app.module.ts`, `src/checkout.service.ts`, `src/customer-tracking.ts`, `src/billing/{billing.service.ts,contracts.ts,pdf.service.ts}` y `package.json`.
- Gateway modificados: `src/app.module.ts` y `test/billing.test.ts`.
- Frontend nuevos: `src/accounts/{account.tsx,account.test.tsx,styles.css}` y `e2e/accounts.spec.ts`. Modificados: `App.tsx`, paneles existentes de mozo/administrador, checkout/API de pedidos, documentos/API de billing y modelo/vista de seguimiento.
- Infraestructura/documentación: `compose.yaml`, `.env.example`, script `test:accounts:browser` en `package.json`, modo de cuentas en `infrastructure/billing-browser.cjs`, README y guías de cuentas/documentos. `.env`, datos de productos, fotografías y exportaciones QR no se modificaron.

## Casos financieros comprobados

Pago completo, divisiones de dos/tres/más personas con céntimos sobrantes, selección de unidades iguales y cantidades parciales, un producto compartido, aportaciones por importe, métodos mixtos, reservas concurrentes, claves duplicadas y reintentos, expiración/liberación, cancelación auditada, protección de pagos confirmados, privacidad entre clientes, boleta/factura parcial, vínculo posterior al pedido, anulación sin liberar el pago, bloqueo de emisión completa del Checkout compartido, precuenta antes/después de financiar, cierre con saldo, históricos sin Checkout y regresión del pago individual.

Una prueba provoca un fallo deliberado del outbox dentro de la transacción compartida: el pago permanece RESERVED, no se crea pedido, se registra un código de error sin datos sensibles y el reintento posterior funciona. El test anterior de rollback del pago individual conserva su excepción esperada en el log, sin fallar la suite. Estos triggers existen únicamente en la base `_test` y se retiran al terminar cada caso.

## Flujo real de escritorio y móvil

En cada ejecución Edge abrió un QR vigente de mesa 10 con una visita nueva de tres personas. Desde el carrito se compartió un Lomo saltado de S/ 38.00. No se creó un pedido al publicar la selección ni al confirmar los primeros abonos. Se repartió en **S/ 12.67, S/ 12.67 y S/ 12.66**. Un primer cliente pagó Yape simulado y tarjeta simulada; un segundo cliente independiente de la misma mesa reservó efectivo, confirmado en `/mozo`.

Se emitió una boleta de S/ 12.67 con datos explícitos de prueba y se descargó su PDF. El segundo cliente recibió 404 al consultar ese documento y el pedido del otro cliente. El administrador temporal revisó `/admin → Cuentas` y el control bloqueado de pago al finalizar, sin modificar la cuenta real del propietario.

Al completar S/ 38.00 apareció un único Order, su `order.created` se publicó en RabbitMQ y Kitchen creó su ticket. Se comprobó preparación → listo → entrega del mozo → seguimiento Entregado en el navegador del propietario. Los reintentos de pago no crearon otro pedido. Ambas visitas se cerraron con saldo cero.

| Prueba | Pedido conservado | Estado final |
| --- | --- | --- |
| Escritorio | 5114dd40-131b-497c-b846-4084f1260f1c | DELIVERED, versión 3, S/ 38.00 |
| Móvil emulado | 2cdc47e7-df9d-4dac-b702-20cab5a3c94c | DELIVERED, versión 3, S/ 38.00 |

Se verificaron seis SharedPart PAID: dos YAPE por S/ 25.34 en conjunto, dos CASH por S/ 25.34 y dos CARD por S/ 25.32. Total S/ 76.00. Ninguna SharedUnit está sobreasignada; cada pedido tiene exactamente un evento `order.created`, publicado. Las boletas DEMO-BOLETA-00000002 y DEMO-BOLETA-00000003 reservan cada una su aporte exacto de 1267 céntimos. No se volvió a emitir el total de esos pedidos ni se alteraron los tres documentos anteriores.

Las dos selecciones sin pagos de la primera ejecución de navegador fallida se cancelaron mediante el nuevo endpoint autenticado del mozo, con motivo auditado, conservando sus registros y cerrando sus visitas. No generaron pedidos ni pagos. La prueba ahora contempla esa recuperación de sus propias selecciones impagas.

## Conservación e infraestructura

La comparación antes/después no encontró cambios ni pérdidas en los campos auditados de los **31 pedidos y 31 tickets anteriores**. Ahora hay **33 pedidos y 33 tickets** por los dos nuevos de prueba. Las diez mesas conservan número, capacidad, estado y active; los doce productos conservan nombre, precio e imageUrl. No se tocaron fotografías ni se regeneraron QR. Los QR exportados 01 y 09 responden 404; 02–08 y 10 responden 200.

Los nueve contenedores continúan healthy: api-gateway, menu-service, table-service, order-service, kitchen-service, notification-service, postgres, redis y rabbitmq. El health del Gateway responde 200 y `/api/account` sin credencial devuelve 401. La supervisión del administrador consulta Table Service para identificar visitas efectivamente cerradas, además del bloqueo local del cierre.

Se analizaron cuatro PDF reconstruidos desde los documentos parciales persistidos: dos A4 de 210 mm de ancho y dos tickets de 80 mm. Un lector independiente confirmó aviso SIN VALIDEZ TRIBUTARIA, S/ 12.67, Yape simulado y referencia del pago. A4 tiene una página y los tickets dos páginas con los avisos/observaciones actuales. No se probó una impresora física ni un celular físico.

Evidencia local: `.cache/shared-accounts-20261129/`, con referencias antes/después, `verification.json`, `e2e-desktop.json`, `e2e-mobile.json`, `recovery.json`, `pdf-verification.json`, capturas y PDF. No contiene las credenciales efímeras de clientes ni contraseñas del personal. Los scripts de verificación leen secretos exclusivamente del entorno sin imprimirlos.

## Límites pendientes

Pago al finalizar bloqueado; no existe cierre excepcional con deuda. No hay pagos bancarios, devoluciones/reversos reales, ajustes de importes, consolidación de aportaciones ya documentadas, reemisión automática después de anular, SUNAT ni validez tributaria. Si un producto se agota después de un abono, hace falta revisión y un procedimiento de resolución antes de operar con dinero real. Las cuentas se sincronizan mediante consultas periódicas; el seguimiento del pedido conserva su infraestructura de tiempo real existente.

No se promete recuperar una credencial perdida en sessionStorage ni observar los pedidos privados de otro comensal. La supervisión muestra hasta 200 visitas y las últimas 100 operaciones por visita; hace falta paginación de archivo para uso prolongado. No se ejecutaron suites de servicios no modificados; cocina y notificaciones se comprobaron mediante los dos flujos reales.

Guía de uso, modelos, endpoints y comandos: [shared-accounts.md](shared-accounts.md).
