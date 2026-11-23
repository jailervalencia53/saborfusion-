# Pedidos y autorización de clientes

Kitchen Service y su pase autenticado se incorporan en la [fase de cocina](kitchen-service.md). Las referencias a ausencia de cocina que siguen describen el alcance de la fase inicial de pedidos. El contrato actual permite a cocina iniciar preparación y marcar READY con versión y credencial interna, sin publicar ese contrato al navegador.

Order Service (NestJS, TypeScript estricto y Prisma 7) es propietario de `saborfusion_order`, con rol `order_service` sin privilegios administrativos. Su base de integración es `saborfusion_order_test`. No consulta tablas de Menu ni Table: utiliza HTTP interno. Menu Service no se modifica.

## Iniciar desde PowerShell

```powershell
Set-Location D:\saborfusion-restaurant
node infrastructure/init-env.cjs
npm.cmd ci
docker compose config --quiet
docker compose build order-service table-service api-gateway
docker compose up -d --no-deps order-db-init
docker compose wait order-db-init
docker compose up -d --no-deps --wait --wait-timeout 180 order-service table-service api-gateway
npm.cmd run dev:web
```

El inicializador debe finalizar con 0. Solo crea bases/rol ausentes y verifica permisos; nunca elimina datos. Los servicios aplican migraciones aditivas al arrancar. No ejecutar `down -v`, `prisma migrate reset` ni recrear PostgreSQL. Para detener únicamente lo nuevo: `docker compose stop order-service`. Salud: `http://127.0.0.1:3003/health`. El healthcheck requiere PostgreSQL; el campo `outbox` puede estar pendiente con RabbitMQ desconectado, porque guardar pedidos no depende de que el broker esté disponible.

## Autorizar y confirmar

1. Abrir `http://127.0.0.1:5173/admin/tables`. Habilitar `TABLE_ADMIN_ENABLED=true` en el `.env` local si aún está deshabilitado; reiniciar solo Table Service. Usar `TABLE_ADMIN_API_KEY` en el formulario administrativo, nunca en el carrito.
2. Abrir una sesión en la mesa verificada por el personal y pulsar **Autorizar cliente en mesa** o **Autorizar para llevar**. Se muestra una credencial aleatoria de 256 bits, únicamente una vez. Entregarla privadamente al cliente. Se guarda solo SHA-256 en Table Service y vence al expirar la sesión (`DINING_SESSION_TTL_MINUTES`, máximo 720 minutos).
3. El cliente abre el QR vigente o explora la carta sin QR, agrega platos y observaciones y elige modalidad. **Para llevar también requiere autorización del personal vinculada a una sesión** en esta fase. Con QR la modalidad es en mesa. El código recibido determina la mesa y modalidad; no se aceptan IDs de mesa/sesión del navegador.
4. Introducir el **código de cliente**, pulsar **Revisar pedido con el servidor**, revisar la cotización y **Confirmar pedido**. El resumen muestra identificador, mesa, modalidad, líneas, observaciones, total y `PENDING`. Solo una confirmación HTTP válida vacía el carrito. No hay envío a Kitchen Service ni cobro.
5. Ante desconexión, usar **Reintentar mismo pedido**. Se reutilizan cuerpo y UUID originales. Incluso después de recargar se recupera el intento de `sessionStorage`; hay que reintroducir el mismo código, que nunca se persiste. Durante un resultado incierto se bloquean cambios y nuevos pedidos en esa pestaña. No borrar manualmente el intento ni abrir un pedido equivalente en otra pestaña antes de verificar con el personal.

Si una cotización dejó de coincidir con el precio vigente, se rechaza con 409 y se requiere revisar otra. Productos retirados/agotados no se guardan. Las observaciones admiten 300 caracteres por línea y por pedido; 1–99 unidades, 1–50 productos distintos; no se admiten duplicados en la misma solicitud.

## Contratos HTTP

Todos los paths siguientes pasan por Gateway en `http://127.0.0.1:3000`. Las respuestas sensibles llevan `Cache-Control: no-store`.

| Ruta | Autorización y propósito |
| --- | --- |
| `POST /api/orders/quote` | Bearer de cliente; valida sesión abierta y obtiene precios actuales |
| `POST /api/orders` | Bearer de cliente + `Idempotency-Key` UUID; crea o recupera el mismo pedido |
| `GET /api/orders/:id` | Bearer del mismo cliente emisor; otro cliente recibe 404, incluso en la misma mesa |
| `PATCH /api/admin/orders/:id/status` | Clave de rol habilitado, nunca código de cliente |
| `POST /api/admin/tables/:tableId/sessions/:sessionId/grants` | Clave administrativa de mesas; cuerpo `fulfillment` |
| `POST /api/admin/tables/:tableId/sessions/:sessionId/grants/revoke` | Clave administrativa de mesas; revoca todos los códigos de esa sesión |

Cotización:

```json
{"fulfillment":"DINE_IN","items":[{"productId":"UUID_DEL_PRODUCTO","quantity":2,"notes":"Sin cebolla"}],"notes":"Observación general opcional"}
```

Confirmación: mismo cuerpo más `quoteHash` recibido de `/quote`. La huella incluye identidad de cliente y snapshot de productos/precios; el servidor la recalcula, no confía en ella para fijar precios. La respuesta es `{ "order": { ... }, "replayed": false }`, o `true` en recuperación. Un UUID de idempotencia reutilizado con otra selección devuelve 409. Campos como `price`, `tableId`, `diningSessionId` o `status` son rechazados por DTO. GET devuelve el pedido con líneas históricas. 400: datos inválidos; 401: autorización ausente/vencida/revocada/sesión cerrada para crear; 404: pedido ajeno/inexistente; 409: precio/disponibilidad/idempotencia/transición; 502/503: dependencia no disponible. Un 5xx o timeout de creación puede tener resultado incierto: repetir la misma clave.

Internamente Order envía `POST /internal/ordering/validate` a Table con `TABLE_ORDER_SERVICE_KEY` y cuerpo `{token,intent}`. `CREATE` exige sesión OPEN no vencida y mesa activa ocupada. `READ` permite recuperar pedidos de una sesión cerrada mientras la credencial siga vigente y no revocada; una sesión cerrada jamás permite crear otro. El Gateway no publica este endpoint ni conoce la clave interna. Cerrar/revocar QR impide nuevos pedidos; revocar códigos impide también lectura. No usar QR estático como credencial de pedido.

## Dinero, persistencia y eventos

Order conserva UUID, cliente autorizado, sesión, mesa, modalidad, estado, observaciones generales, fecha y total. OrderItem conserva producto, nombre y precio unitario histórico, cantidad, observaciones y subtotal. Los precios decimales del menú se convierten desde texto a céntimos sin multiplicar valores de punto flotante. PostgreSQL almacena importes `BIGINT`; el contrato JSON usa enteros seguros, en PEN. Cambiar el menú después no cambia el pedido guardado.

Order, sus líneas y `OutboxEvent` se insertan en una transacción PostgreSQL. Una restricción única `(clientGrantId,idempotencyKey)` resuelve reintentos concurrentes. El trabajador de outbox bloquea filas con `FOR UPDATE SKIP LOCKED`, publica mensajes persistentes con `mandatory` y publisher confirms y marca `publishedAt` solo después del ACK del broker. Ante error conserva el evento y reintenta tras 5 segundos. El exchange tópico durable es `saborfusion.orders`, routing key y cola durable `order.created`. No existe consumidor de cocina. Payload v1 incluye `eventId`, tipo, fecha y snapshot del pedido; no incluye tokens.

Entrega **al menos una vez**: un fallo entre ACK de RabbitMQ y commit de `publishedAt` puede repetir el evento. Futuros consumidores deben deduplicar por `eventId` (también AMQP `messageId`). El UUID de pedido y la idempotencia HTTP evitan duplicar pedidos; no prometen exactamente una entrega del evento. Referencias: [publisher confirms de RabbitMQ](https://www.rabbitmq.com/docs/confirms) y [ConfirmChannel de amqplib](https://amqp-node.github.io/amqplib/channel_api.html#confirmchannel).

## Estados y permisos

`ORDER_ADMIN_ENABLED=false` por defecto. Al habilitarlo deben configurarse claves aleatorias **distintas** para cada rol, generadas localmente con `init-env.cjs`. No se incorporan al frontend ni a los QR.

| Transición | Credencial |
| --- | --- |
| PENDING → ACCEPTED | `ORDER_MANAGER_API_KEY` |
| PENDING / ACCEPTED / PREPARING / READY → CANCELLED | `ORDER_MANAGER_API_KEY` |
| ACCEPTED → PREPARING → READY | `ORDER_PREPARER_API_KEY` |
| READY → DELIVERED | `ORDER_DELIVERY_API_KEY` |

DELIVERED y CANCELLED son terminales. Las transiciones se serializan con bloqueo del pedido. Los clientes no pueden cambiar estados. Se preparan permisos para integraciones posteriores, sin construir Kitchen Service ni su pantalla.

## Verificación

```powershell
npm.cmd run build --workspace @saborfusion/order-service
npm.cmd run build --workspace @saborfusion/table-service
npm.cmd run build --workspace @saborfusion/api-gateway
npm.cmd run build:web
npm.cmd run test --workspace @saborfusion/order-service
npm.cmd run test:order:integration
npm.cmd run test --workspace @saborfusion/table-service
npm.cmd run test:table:integration
npm.cmd run test --workspace @saborfusion/api-gateway
npm.cmd run test:web
npm.cmd run test:web:browser -- --workers=1
```

Integración usa PostgreSQL exclusivo `_test` y dependencias HTTP controladas; fuerza caída del publicador, recuperación y rollback al fallar outbox. E2E usa Gateway/Menu/Table/Order/PostgreSQL/RabbitMQ reales en Edge escritorio y móvil emulado, pierde la primera respuesta después del commit y recupera el mismo pedido tras recarga. **Crea pedidos PENDING reales de demostración en mesa 01 y deja la sesión abierta**; no elimina pedidos ni cierra sesiones existentes. No ejecutar esa prueba sobre clientes atendidos. Trazas/capturas del flujo con códigos reales están deshabilitadas. `.cache/order-e2e.json` es un archivo local privado ignorado que permite la automatización; no compartirlo.

Los identificadores y verificaciones sin credenciales quedan en `.cache/orders-verification.json`. Después de confirmar en navegador, comprobar su ID:

```powershell
node infrastructure/order-e2e.cjs verify UUID_DEL_PEDIDO
docker compose ps -a
Get-Content -Raw infrastructure/inspect-orders.sql | docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d saborfusion_order -v ON_ERROR_STOP=1'
```

La herramienta `verify` es de desarrollo: comprueba persistencia, subtotales, total, unicidad de idempotencia y evento confirmado en outbox. Para consultar HTTP desde PowerShell sin escribir un secreto literal en el historial:

```powershell
$clientCode = Read-Host 'Código de cliente' -MaskInput
$orderId = Read-Host 'UUID del pedido'
Invoke-RestMethod -Uri "http://127.0.0.1:3000/api/orders/$orderId" -Headers @{ Authorization = "Bearer $clientCode" }
Remove-Variable clientCode
```

`-MaskInput` requiere PowerShell 7; en Windows PowerShell 5.1 usar el formulario del carrito o introducir la credencial mediante `Read-Host -AsSecureString` y convertirla únicamente en memoria al formar el encabezado.

## Límites pendientes

El código es una credencial portadora: quien la copie puede realizar pedidos y leer los pedidos de ese cliente durante su vigencia. El personal debe verificar presencia/identidad antes de emitirlo. El QR estático no demuestra presencia física. Antes de publicar en Internet se necesitan Auth Service/identidades individuales de personal, HTTPS, protección de secretos y códigos, rate limiting distribuido, auditoría y estrategia de recuperación de pedidos tras expiración. Las claves de rol actuales son una protección verificable de desarrollo, no una gestión avanzada de usuarios.

La validación de sesión y precio se repite inmediatamente antes de persistir, pero HTTP entre bases separadas no proporciona una transacción distribuida: una sesión puede cerrarse o un plato agotarse justo después de comprobarlo. Esta fase no reserva inventario ni capacidad. Resolver esa carrera con concesiones/reservas coordinadas antes de garantías operativas más fuertes. El bloqueo de intentos del navegador es por pestaña; borrar almacenamiento o emitir otra clave crea otra intención y no puede deduplicar decisiones humanas equivalentes. No hay pagos, facturación, IA ni cocina implementados.
