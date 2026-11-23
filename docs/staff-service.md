# Panel de mozos y avisos de cocina

El panel usa el rol `waiter` de Notification Service. Table Service conserva las mesas y sesiones, Order Service conserva los pedidos y sus transiciones, y Kitchen Service sigue operando el pase. Notification Service guarda los avisos en una base propia de PostgreSQL y no accede a las tablas de pedidos o mesas.

## Iniciar en Windows

Con Docker Desktop iniciado, desde la raíz del proyecto:

```powershell
$env:Path += ';C:\Program Files\Docker\Docker\resources\bin'
node infrastructure/init-env.cjs
docker compose config --quiet
docker compose build order-service table-service api-gateway notification-service
docker compose up -d --no-deps --no-build --wait order-service table-service api-gateway
docker compose up -d --no-build --wait notification-service
npm.cmd run dev:staff
```

La secuencia presupone que PostgreSQL, RabbitMQ y los servicios del paso 8 ya están en ejecución. La instalación inicial completa se describe en el [README](../README.md). Abre **http://127.0.0.1:5175/** e introduce el valor local de `STAFF_ACCESS_KEY`. El panel usa el token de mozo en memoria. La clave de inicio no se incorpora al bundle. Las claves internas de mesas y pedidos se quedan en los contenedores. En esta etapa las sesiones duran hasta ocho horas, se revocan al salir y viven en una sola instancia de Notification Service.

Para acceder desde una tablet, sirve el frontend en una dirección alcanzable en la red privada y autoriza su origen exacto en `STAFF_ALLOWED_ORIGINS`. Puedes ejecutar `npm.cmd run dev:staff -- --host 0.0.0.0` y abrir el puerto 5175 con la IP del equipo. Para desplegar, sirve el `dist` de `npm.cmd run build:staff` bajo HTTPS y enruta `/api/staff/*` al Gateway y `/staff/socket.io` al servicio de notificaciones, con soporte para WebSocket y conservación del encabezado Origin. Los orígenes del puerto de vista previa 4175 se autorizan explícitamente si se usa esa vista.

## Contrato y recuperación

- Kitchen Service envía el cambio PREPARING → READY a Order Service. Order bloquea la fila, valida el cambio y escribe el aviso del pedido en el mismo commit. El mismo contrato se aplica si el rol preparador de Order marca listo un pedido de mesa.
- El outbox publica de forma persistente en el exchange durable `saborfusion.orders`, con routing key `order.ready` y `messageId = eventId`. El contrato v1 contiene `eventId`, `type`, `version`, `occurredAt`, `orderId`, `tableId` y `tableNumber`. El contrato y la cola de `order.created` se mantienen.
- La cola durable `staff.order.ready` permite que Order publique aunque Notification Service se reinicie. El consumidor valida el contrato y confirma el mensaje después de persistirlo. Una restricción única sobre el ID de evento hace idempotente la redelivery. Se reintenta si PostgreSQL no puede guardar el evento. Los avisos nuevos se emiten como `staff.ready` solo a la sala de mozos autenticados.
- El socket autentica con `auth.token` y comprueba el origen de las conexiones de navegador. Al reconectar, la interfaz recupera páginas de avisos persistentes y deduplica por ID. El aviso de entrega actualiza las otras pantallas, y las mesas y pedidos se refrescan también por HTTP cada 15 segundos. Los pedidos ya READY antes de instalar este paso se ven en sus mesas con su estado real. Los avisos persistentes empiezan con los eventos emitidos desde este cambio.
- `GET /api/staff/tables`, `GET /api/staff/tables/:id/orders` y `GET /api/staff/notifications` requieren el token de mozo. `PATCH /api/staff/orders/:id/deliver` solo ejecuta READY → DELIVERED para pedidos de mesa con el permiso interno de entrega. Los pedidos no tienen acceso a claves ni credenciales de clientes en la respuesta. Las rutas internas de mesas y pedidos usan credenciales distintas y no se publican en el Gateway.
- La pantalla de avisos usa un contrato discriminado por tipo. Llamar al mozo y pedir la cuenta requieren sus propios contratos y endpoints antes de aparecer en el panel.

## Verificar el flujo

1. Usa una mesa libre y abre una sesión en [Administración de mesas](http://127.0.0.1:5173/admin/tables). Emite un código de cliente de consumo en mesa.
2. Confirma un pedido desde la carta con ese código. En [Cocina](http://127.0.0.1:5174/), inicia la preparación y marca el pedido como listo.
3. En [Mozos](http://127.0.0.1:5175/) verifica el aviso y abre la mesa para revisar productos, cantidades y observaciones. Activa el sonido si quieres oír nuevos avisos en vivo. Selecciona **Marcar entregado** y **Confirmar entrega**.
4. Recarga el panel y vuelve a iniciar sesión. El pedido debe figurar como **Entregado** y el aviso debe seguir en el historial.

```powershell
npm.cmd run test:notification
npm.cmd run test:integration --workspace @saborfusion/notification-service
npm.cmd run test:order:integration
npm.cmd run test:staff:browser
$env:STAFF_E2E_WRITE='1'
npm.cmd run test:staff:browser
Remove-Item Env:STAFF_E2E_WRITE
```

La prueba de navegador con escritura abre y cierra una sesión nueva en una mesa disponible y deja un pedido de prueba entregado con su aviso en el entorno local. Las pruebas de integración de Order y Notification usan bases exclusivas de pruebas.
