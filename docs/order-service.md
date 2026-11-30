# Pedidos y pago previo

Order Service (NestJS, TypeScript estricto y Prisma 7) posee `saborfusion_order`, con rol propio sin privilegios administrativos y base exclusiva `saborfusion_order_test`. Menu y Table se consultan por HTTP interno; no se comparten tablas. Checkout de demostración vive en este servicio para guardar pago, pedido y outbox con un único commit PostgreSQL.

## Operación actual

La guía [QR directo y pago previo](qr-payments.md) describe arranque, contratos y recuperación. El mozo abre la visita en `/mozo`; el cliente abre el QR vigente, añade platos, revisa la cotización y elige digital simulado o efectivo. Una solicitud pendiente no aparece en cocina. Solo pagar crea el pedido PENDING y publica `order.created` mediante outbox. El carrito se vacía después de recibir un resultado válido.

`POST /api/orders` conserva únicamente la recuperación de pedidos anteriores mediante su credencial y clave originales; no crea nuevos pedidos sin pagar. Devuelve 409 `PAYMENT_REQUIRED` para intentos nuevos. Los pedidos históricos se mantienen sin añadir pagos ficticios.

Las credenciales asistidas anteriores permanecen en la API técnica `POST /api/admin/tables/:tableId/sessions/:sessionId/grants`, con Bearer `TABLE_ADMIN_API_KEY` y cuerpo `{ "fulfillment": "TAKEAWAY" }` o `DINE_IN`; requieren TABLE_ADMIN_ENABLED y una visita abierta. No hay formulario de códigos para clientes nuevos ni emisor en el panel del mozo. La interfaz normal utiliza QR; solo conserva acceso manual para recuperar intentos anteriores pendientes. El flujo público para llevar queda pendiente. Los clientes técnicos también deben pasar por checkout para crear pedidos nuevos.

## Datos y validaciones

- Order conserva cliente, sesión, mesa/número, modalidad, estado, versión, observaciones, clave de idempotencia, huella y fechas. OrderItem guarda nombre histórico, cantidad, observaciones y céntimos enteros unitarios/subtotales.
- Checkout guarda selección/cotización del servidor, método CASH/DEMO_DIGITAL, estado PENDING/PAID/CANCELLED/EXPIRED, vencimiento, total, efectivo/vuelto opcionales y el pedido único confirmado. `isDemo` es siempre verdadero por restricción SQL.
- `SessionCheckoutGate` coordina cierre normal del mozo con creación y confirmación de pagos. Si ya está bloqueada, no acepta nuevas operaciones de esa visita.
- Productos y precios se obtienen de Menu. La cotización se liga al cliente, modalidad, notas, líneas y total mediante hash. Se revalida al crear solicitud y al pagar; si cambia, se requiere cancelar y revisar de nuevo.
- Se aceptan 1–50 productos distintos, 1–99 unidades por línea y hasta 300 caracteres de observaciones. Los DTO rechazan campos extra, precios enviados por el navegador, IDs arbitrarios y claves de idempotencia no UUID.
- La credencial cliente se valida en Table para CREATE/READ. Para efectivo, Order usa la ruta interna autenticada de validación por grantId; no guarda el token de cliente. Una autorización incompleta se rechaza sin consultar pedidos con filtros vacíos.

## Estados y permisos

Los pedidos conservan PENDING, ACCEPTED, PREPARING, READY, DELIVERED y CANCELLED. Kitchen usa su contrato interno con versión y credencial separada para PENDING/ACCEPTED → PREPARING y PREPARING → READY. El mozo solo puede READY → DELIVERED en pedidos de mesa; no cancela ni modifica precios. La administración técnica de estados requiere claves por rol y está deshabilitada por defecto (`ORDER_ADMIN_ENABLED=false`).

Los endpoints `/api/orders/quote`, `/api/orders/checkouts*` y `/api/orders/:id` requieren Bearer de cliente y limitan respuestas a ese cliente. Las rutas `/api/staff/*` requieren el token temporal del mozo; las claves internas no se publican al navegador. `PATCH /api/admin/orders/:id/status` requiere la clave del rol habilitado.

## Idempotencia y outbox

Una solicitud única combina clientGrantId e Idempotency-Key, con huella de selección/método. Reintentar conserva el resultado; cambiar el cuerpo con la misma clave da 409. El pago bloquea sesión y fila de solicitud: solo una confirmación crea el pedido. Una solicitud pagada devuelve ese pedido sin escribir otro evento. La cancelación compite bajo los mismos bloqueos.

Pago PAID, Order/OrderItem y OutboxEvent `order.created` se escriben en la misma transacción. Si falla outbox se revierte el pago y el pedido. El publicador confirma en RabbitMQ antes de marcar publishedAt, con reintentos. Un fallo después de publicar puede repetir el evento; Kitchen deduplica por eventId/orderId. No es entrega exactamente una vez entre servicios.

El contrato `order.created` versión 1 conserva `eventId`, `type`, `version`, `occurredAt` y snapshot del pedido; no incluye secretos ni datos bancarios. El contrato `order.ready` y los avisos de Notification siguen vigentes. Las solicitudes pendientes no publican ninguno de esos eventos.

## Verificar

```powershell
npm.cmd run test:order:integration
npm.cmd test --workspace @saborfusion/order-service
npm.cmd run test:web:browser -- --workers=1 e2e/orders.spec.ts
node infrastructure/verify-checkout.cjs UUID_DE_LA_SOLICITUD
node infrastructure/order-e2e.cjs verify UUID_DEL_PEDIDO
```

Integración usa exclusivamente `_test`, dependencias HTTP controladas y fixtures propios; verifica rollback, outbox caído, idempotencia concurrente, pagos, permisos, expiración y barrera de cierre. El E2E usa PostgreSQL, RabbitMQ y servicios reales, pierde la respuesta de pago después del commit y recupera el mismo pedido. Selecciona una mesa libre con QR exportado vigente, verifica efectivo, entrega sus pedidos y cierra su propia visita; deja los registros como demostración. No ejecutarlo sobre mesas en atención.

Salud: `http://127.0.0.1:3003/health`. Requiere PostgreSQL; `outbox: pending-or-idle` puede indicar broker desconectado sin impedir guardar el commit. Las migraciones son aditivas y se aplican al arrancar el contenedor. No usar reset ni eliminar volúmenes.

## Límites

Solo pagos de demostración: no hay proveedor bancario, webhook, cobro real, reembolso ni comprobante fiscal. Un QR copiado no demuestra presencia física; antes de uso público se necesita control adicional, HTTPS y personal con identidades individuales. El pago simulado no evita abuso. La lectura de pedidos sigue sujeta al vencimiento/revocación de la credencial, incluso después de pagar; si vence durante un resultado incierto, el personal debe verificar antes de repetir.

El cierre normal se coordina en Order antes de cerrar Table; mantenimiento administrativo y expiración automática quedan fuera de ese protocolo. La carta se revalida, pero no se reserva inventario ni se bloquea Menu durante el pago. Consultar las limitaciones detalladas y el procedimiento de recuperación en [qr-payments.md](qr-payments.md).
