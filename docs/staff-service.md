# Panel único del mozo

La carta y el panel del mozo viven en `apps/web-client`. La URL del personal es **http://127.0.0.1:5173/mozo**. La ruta antigua `/admin/tables` conduce al mismo panel; ya no existe una interfaz administrativa de mesas. `apps/web-staff` solo conserva una redirección de compatibilidad y las pruebas de navegador.

## Iniciar y acceder

Con los servicios Docker en ejecución, desde PowerShell en `D:\saborfusion-restaurant`:

```powershell
npm.cmd run dev:web
```

Abrir `/mozo` y utilizar `STAFF_ACCESS_KEY` del `.env` raíz. No utilizar `TABLE_ADMIN_API_KEY`. `dev:staff` inicia el mismo servidor; no ejecutar ambos comandos a la vez. Vite se detiene con Ctrl+C, no al cerrar el navegador.

La clave se intercambia por un token temporal de rol `waiter`, conservado solo en memoria. Las sesiones duran hasta ocho horas, se revocan al salir y pertenecen a una única instancia de Notification Service. Reiniciar ese servicio exige volver a ingresar. El acceso temporal deberá sustituirse por identidades individuales y permisos de Auth Service. Las claves internas nunca van en variables `VITE_*`, QR o almacenamiento del navegador.

## Operación

1. Seleccionar una mesa disponible y activa, indicar personas entre 1 y su capacidad y pulsar **Abrir mesa**. El servidor valida la capacidad y guarda `guestCount` en PostgreSQL. La capacidad no se edita aquí. Las sesiones antiguas conservan personas sin registrar.
2. Revisar los pedidos de **Visita actual**. **Pedidos anteriores** es historial de solo lectura, separado por identificador de sesión.
3. Recibir avisos de cocina. El sonido es opcional y se activa mediante interacción. Un pedido READY permite **Marcar entregado** y **Confirmar entrega**; Order Service valida el cambio.
4. En **Pagos pendientes**, comparar el identificador corto de la solicitud con la pantalla del cliente. Para efectivo, indicar el importe recibido en soles; el vuelto se calcula en céntimos. **Registrar efectivo** pide una segunda confirmación. Solo el mozo puede registrar efectivo; el cliente no puede marcarlo pagado. Los pagos digitales simulados los completa el cliente.
5. **Cerrar mesa** pide confirmación y requiere que todos los pedidos de esa visita estén DELIVERED o CANCELLED y no haya solicitudes de pago vigentes. La interfaz bloquea durante errores o desconexión. El backend comprueba todas las páginas de pedidos y bloquea la creación/confirmación de pagos para esa visita antes de cerrar Table. Los pedidos de otras visitas no bloquean la actual.

No hay creación/configuración de mesas, edición de capacidad, emisión/revocación de QR ni generación de códigos de cliente en este panel. Las API administrativas técnicas siguen protegidas para mantenimiento. Este cambio no revoca QR o credenciales existentes.

El flujo QR ya evita códigos manuales para consumo en mesa. Los pagos son **de demostración**, incluido el registro de efectivo; no se conectan a bancos ni generan comprobantes fiscales. Consultar [QR y pagos](qr-payments.md). El acceso asistido para llevar conserva credenciales técnicas anteriores, sin emisor en este panel.

## Contratos y permisos

Todas las rutas requieren Bearer temporal del mozo, salvo la creación de sesión, que verifica la clave de acceso:

| Ruta del Gateway | Función |
| --- | --- |
| `POST /api/staff/auth/session` | Ingresar con clave del mozo |
| `DELETE /api/staff/auth/session` | Salir y revocar token |
| `GET /api/staff/tables` | Mesas, capacidades y visitas actuales |
| `POST /api/staff/tables/:id/sessions` | Abrir visita; cuerpo `{ "guestCount": 2 }` |
| `POST /api/staff/tables/:id/sessions/:sessionId/close` | Cerrar visita sin pedidos pendientes |
| `GET /api/staff/tables/:id/orders` | Pedidos de la mesa, con paginación |
| `GET /api/staff/notifications` | Avisos persistentes, con paginación |
| `PATCH /api/staff/orders/:id/deliver` | READY → DELIVERED |
| `GET /api/staff/tables/:id/checkouts` | Solicitudes de pago vigentes, paginadas |
| `POST /api/staff/checkouts/:id/confirm-cash` | Registrar efectivo; `{ "receivedCents": 5000 }` |

Notification Service consulta Table y Order mediante HTTP interno. `TABLE_STAFF_SERVICE_KEY` solo permite leer; `TABLE_WAITER_SERVICE_KEY` permite abrir/cerrar y debe ser distinta de las claves de lectura, administración y pedidos. `ORDER_STAFF_SERVICE_KEY` permite consultar y entregar. Ninguna clave interna se expone al navegador. Un token de cocina no autoriza estas operaciones.

Order Service usa una fila de bloqueo por sesión: creación de solicitudes, confirmación de pago y cierre toman el mismo bloqueo PostgreSQL. El cierre verifica pagos vigentes y pedidos no finalizados y bloquea nuevas confirmaciones antes de cerrar Table por HTTP. Si falla Table, la visita permanece bloqueada para nuevos pagos y el mozo debe reintentar el cierre; no se desbloquea a ciegas. No es una transacción distribuida. El mantenimiento administrativo directo y la expiración de Table quedan fuera de ese protocolo y no deben usarse para cerrar visitas en operación normal.

## Avisos y recuperación

Order guarda `order.ready` en su outbox al pasar PREPARING → READY. Publica mensajes persistentes en `saborfusion.orders`; la cola durable `staff.order.ready` permite recuperar avisos tras reinicios. Notification confirma después de persistir y deduplica por ID de evento en su propia base. No consulta directamente las tablas de otros servicios.

Socket.IO usa `/staff/socket.io`, autentica `auth.token` y valida Origin. Eventos `staff.ready`, `staff.delivered` y `staff.tables-changed` actualizan las pantallas autenticadas. Tras reconexión se recuperan avisos por HTTP; también se consultan mesas y pedidos cada 15 segundos. Los avisos históricos permanecen después de entregar o cerrar una visita.

## Tablet y despliegue

```powershell
npm.cmd run dev:web -- --host 0.0.0.0
```

Abrir `http://IP_DEL_EQUIPO:5173/mozo` desde la misma red privada; `localhost` desde la tablet apunta a la propia tablet. Añadir ese origen exacto a `STAFF_ALLOWED_ORIGINS` del `.env` y aplicar con `docker compose up -d --no-deps notification-service`. Vite mantiene `/api` hacia Gateway y `/staff/socket.io` hacia Notification en el equipo servidor. Este proyecto no cambia Firewall ni configuraciones globales. Se necesita conectividad permitida al puerto 5173.

Para despliegue, compilar con `npm.cmd run build:web`, servir `apps/web-client/dist` bajo HTTPS y configurar fallback de SPA para `/mozo`, proxy `/api` hacia Gateway y `/staff/socket.io` hacia Notification con WebSocket y encabezado Origin. Añadir el origen HTTPS exacto a la lista permitida. No publicar los puertos internos de bases y broker.

## Pruebas

```powershell
npm.cmd run test:web
npm.cmd run test:notification
npm.cmd run test:table:integration
npm.cmd run test:staff:browser
$env:STAFF_E2E_WRITE='1'
try { npm.cmd run test:staff:browser } finally { Remove-Item Env:STAFF_E2E_WRITE }
```

La prueba de escritura usa una mesa disponible, abre una visita, crea un pedido real de demostración, lo prepara, entrega y cierra; conserva pedido e historial. Emite el código de cliente por API solo como fixture del mecanismo previo. Las pruebas sin esa variable no crean pedidos. Ver [resultados comprobados](panel-mozo-verification-2026-11-29.md).
