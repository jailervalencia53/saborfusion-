# Verificación QR y pagos de demostración — 29 de noviembre de 2026

La carta ya permite acceso QR sin códigos para una mesa abierta por el mozo. Una solicitud de pago no crea pedido ni evento de cocina. Pago digital simulado o efectivo confirmado por el mozo guarda pago, pedido y outbox en un único commit. Guía operativa y contratos: [qr-payments.md](qr-payments.md).

## Archivos principales

- Table: `src/ordering.controller.ts`, registro en AppModule, esquema Prisma y migración `202611290002_qr_customer`. Añade acceso privado por QR con identidad estable por pestaña, validación interna por grantId e invalidación al reemplazar/revocar QR.
- Order: `src/checkout.service.ts`, `checkout.controller.ts`, registro/configuración, esquema y migración `202611290001_checkouts`. Solicitudes PENDING/PAID/CANCELLED/EXPIRED, métodos CASH/DEMO_DIGITAL, céntimos enteros, idempotencia, transacción con outbox y barrera de cierre por visita. La creación directa anterior solo recupera pedidos existentes.
- Gateway: nuevas rutas de acceso QR, checkout y efectivo del mozo; conserva autorizaciones e idempotencia.
- Notification: listado paginado de pagos, confirmación autenticada de efectivo, aviso de cambio a otros mozos y bloqueo de cierre en Order antes de cerrar Table.
- Web-client: `dining/customer-access.ts`, contexto/banner QR, checkout, persistencia/validación de intentos, confirmación, formulario de efectivo en `waiter`, vuelto y bloqueo de cierre ante pagos pendientes. Conserva diseño y activos gastronómicos.
- Pruebas de servicios, componentes y navegador actualizadas al pago previo. La fixture asistida de E2E cocina se adaptó, sin ejecutar esa suite de navegador en esta entrega.
- `compose.yaml`, `.env.example`: `CHECKOUT_TTL_MINUTES=5`. `.env` local completado sin sustituir secretos. Nuevo verificador de solo lectura `infrastructure/verify-checkout.cjs`. README y guías actualizadas.

## Pruebas ejecutadas

| Selección | Aprobadas |
| --- | ---: |
| Vitest web-client: carta, carrito, QR, pagos y mozo | 55 |
| API Gateway | 25 |
| Order unitarias | 5 |
| Order integración con PostgreSQL `_test` | 14 |
| Table integración con PostgreSQL `_test` | 13 |
| Notification unitarias | 8 |
| Regresión de carta, carrito y QR en escritorio/móvil | 6 |
| E2E pago digital y efectivo en escritorio/móvil | 2 |
| E2E mozo: permisos, redirección y flujo real con escritura | 3 |
| **Total de la selección** | **131** |

Compilaron web-client y los cuatro servicios modificados; las imágenes Docker también se construyeron correctamente. Typecheck raíz y `docker compose config --quiet` terminaron con código 0. Las migraciones se aplicaron en bases de pruebas y en el entorno local existente.

Durante la adaptación, fallaron comprobaciones antiguas que aún buscaban el botón/texto del flujo sin pago. Se actualizaron a la nueva interacción; las ejecuciones finales de esas pruebas están aprobadas. El error de PostgreSQL `test rollback` que aparece en integración es provocado deliberadamente por un trigger temporal en `_test`: confirma que fallar outbox revierte pedido y pago; el test pasa y retira el trigger.

No se ejecutó toda la suite de servicios no modificados ni las pruebas de navegador del pase de cocina. Sí se comprobó cocina por HTTP real en ambos flujos de pago y por RabbitMQ/outbox, con persistencia única de sus tickets. No se probó un dispositivo físico por LAN ni una pasarela bancaria.

## Flujos reales y datos

El E2E abrió su propia visita en una mesa libre con QR vigente. Probó parámetros de mesa falsificados sin cambiar la mesa obtenida del QR; el acceso no requirió códigos. Después creó una solicitud digital, perdió la respuesta tras confirmar el pago y recuperó el mismo pedido después de recargar. Verificó que otro cliente del mismo QR no pudiera leer la solicitud ni el pedido.

En la misma visita hizo otra selección para efectivo. PostgreSQL confirmó que antes de registrar efectivo no existía pedido/evento; el cliente no pudo confirmar ese método. El mozo vio la solicitud, registró S/ 48,00 para un total de S/ 38,00 y obtuvo S/ 10,00 de vuelto. Se bloquearon cierre y envío a cocina mientras estaba pendiente. Después se prepararon, marcaron listos y entregaron ambos pedidos. Se repitió en móvil emulado y se cerraron las visitas creadas.

| Solicitud | Método | Pedido | Resultado |
| --- | --- | --- | --- |
| `80cb04e8-5ca8-43bc-addf-0a15c699ff09` | Digital | `7e50de30-55e5-4ebc-88b1-27f6cc7c55a9` | PAID / DELIVERED |
| `d0814873-843d-4aad-99be-1c55b25aaf7d` | Efectivo | `83175df4-a8fc-40c7-9f37-e5756cd3c0e5` | PAID / DELIVERED |
| `3146f635-280a-44a0-9928-5df71950ce03` | Digital | `6efc844a-8cc5-4194-8db1-a6f5acfba5b0` | PAID / DELIVERED |
| `cb58984e-e08a-466a-b767-ef21aad0c098` | Efectivo | `74b24569-c746-4bdb-80d0-fdcce843eb97` | PAID / DELIVERED |

La regresión del mozo añadió otro pedido digital de demostración por S/ 60,00 (`b6eaf694-3ac4-416a-b5a5-c91b067f8791`), entregado y con su visita cerrada. Resultado local: **5 pagos PAID, 5 pedidos nuevos DELIVERED y un solo evento order.created publicado por cada pedido**.

Snapshots antes/después: se conservan los 14 pedidos y 14 tickets anteriores con estados, versiones, importes y actividad intactos. El entorno queda con **19 pedidos y 19 tickets**. Se conservan las diez mesas con capacidad/actividad y los doce productos con precios e imágenes. No se atribuyeron pagos a pedidos históricos ni se eliminaron datos o volúmenes.

Las comprobaciones y resúmenes sin credenciales están en `.cache/qr-payments-20261129/`, ignorado por Git: `data-before.json`, `data-after.json`, `data-comparison.json`, `verification.json`, `qr-checks.json` y resultados E2E por tamaño.

## Docker, accesos y QR

Nueve servicios persistentes running/healthy: PostgreSQL, Redis, RabbitMQ, Gateway, Menu, Table, Order, Kitchen y Notification. Solo se reconstruyeron Table, Order, Notification y Gateway. Se reutilizó el Vite de 5173 que ya estaba abierto; no se detuvo ese proceso del usuario. Las pruebas no dejaron otro servidor en 5174/5175.

- Carta: `http://127.0.0.1:5173/`.
- Mozo: `http://127.0.0.1:5173/mozo`, misma clave STAFF_ACCESS_KEY.
- Cocina: puerto 5174 al ejecutar `npm.cmd run dev:kitchen`, con su acceso existente.

Se probaron los diez enlaces del índice exportado: **mesas 02–08 y 10 responden 200; los enlaces anteriores de 01 y 09 responden 404**, coherente con su revocación previa. No se regeneraron esos archivos ni se cambiaron tokens. Que una mesa tenga un QR activo en base no hace válido un enlace exportado antiguo.

Los bundles de los tres frontends no contienen los valores secretos locales comprobados. La credencial cliente se genera al abrir una visita y se conserva solo en sessionStorage de su pestaña, no en el carrito ni en archivos compilados. El QR estático no prueba presencia física; revisar los controles pendientes antes de exposición pública. Todos los pagos siguen siendo demostración y no se implementaron facturación, pagos parciales ni IA.
