# Paso 10: seguimiento privado del cliente

La carta incluye **Mis pedidos** en el encabezado y **Ver seguimiento de mi pedido** después del pago. Presenta mesa, identificador corto, fecha, platos, cantidades, observaciones, importes históricos en PEN y pago de demostración. Conserva el carrito y el pago anticipado: ningún endpoint nuevo crea pedidos ni evita pagar.

## Probar con los servicios existentes

Desde PowerShell, en `D:\saborfusion-restaurant`:

```powershell
docker compose ps
npm.cmd run dev:web
```

Si la carta ya está escuchando en 5173, reutilizarla. `dev:staff` es un alias del mismo servidor, no iniciar ambos. En otra terminal, si la pantalla de cocina todavía no está abierta:

```powershell
npm.cmd run dev:kitchen
```

1. En `http://127.0.0.1:5173/mozo`, ingresar con la clave local del mozo y abrir una mesa con QR vigente. Las claves del personal se introducen en sus formularios, nunca en la carta del cliente.
2. Conectar el teléfono a la misma red y escanear su QR de `qr-exports`. Los exportados de **01 y 09 siguen revocados**. El origen LAN verificado fue `http://192.168.15.121:5173`; localhost en el teléfono apunta al teléfono. Si cambia la IP, seguir la guía LAN existente sin reactivar esos QR.
3. Añadir platos y observaciones, revisar la cotización y completar **Simular pago digital**. También funciona el flujo existente de efectivo: el mozo confirma el cobro antes de que exista el pedido. Abrir **Mis pedidos** o el acceso desde la confirmación.
4. En `http://127.0.0.1:5174`, ingresar como cocina, pulsar **Iniciar preparación** y **Marcar como listo**. El cliente ve los cambios sin recargar.
5. En `/mozo`, confirmar la entrega. El cliente ve **Entregado**. Hacer otra selección pagada desde la misma pestaña agrega otro pedido al mismo seguimiento. Otro navegador recibe otra credencial y no puede ver los anteriores.
6. Desconectar y reconectar el teléfono: se vuelve a consultar la fuente de verdad. El sonido solo se activa pulsando **Activar sonido**; el seguimiento visual no depende del audio.

No cerrar la pestaña para probar recuperación: las credenciales son privadas y temporales en sessionStorage. No se garantiza recuperar el historial después de perderlas. Una visita cerrada conserva lectura mientras Table Service siga autorizando READ; no permite crear pedidos nuevos.

## Contratos HTTP y Socket.IO

| Contrato | Acceso y resultado |
| --- | --- |
| `GET /api/orders?limit=20&after=UUID` | Bearer de cliente; lista exclusivamente por grant validado en Table. Paginación por UUID, máximo 100. Devuelve `data`, `next` y `expiresAt`. No acepta filtros de mesa o cliente. |
| `GET /api/orders/:id/tracking` | Bearer de su propietario; detalle curado. Pedido ajeno devuelve 404. |
| `GET /api/orders/:id` | Lectura anterior reutilizada, sigue protegida por propiedad. |
| Socket namespace `/customer`, path `/staff/socket.io` | Credencial en `auth.token`, nunca en URL. Reutiliza Notification Service y el proxy de la carta. |
| `customer.subscribe` con UUID y ACK | Autoriza cada pedido; suscripción ajena devuelve `{ok:false}`. |
| `customer.order.changed` | Invalidación privada `{eventId, orderId, version}`; dispara lectura HTTP, nunca sustituye el estado de la base. |
| `customer.stream-status`, `customer.sync-required`, `customer.expired` | Disponibilidad, resincronización y vencimiento. |

Los endpoints internos siguientes **no tienen rutas en Gateway** y exigen claves distintas del personal:

- Order: `POST /internal/customer/authorize`, `GET /internal/customer/orders/:id/audience`, con `ORDER_NOTIFICATION_SERVICE_KEY`.
- Kitchen: `POST /internal/tracking/receipts` con hasta 100 identificadores y `KITCHEN_TRACKING_SERVICE_KEY`. Solo devuelve recepción, no contenido de otros pedidos.

## Estados y fuente de verdad

Order Service sigue siendo propietario del estado. Se muestran Confirmado, Recibido en cocina, En preparación, Listo y Entregado. PENDING/ACCEPTED no prueban recepción: **Recibido en cocina** requiere un ticket persistido. PREPARING, READY y DELIVERED acreditan los hitos previos, pero sus fechas solo aparecen cuando están registradas. ACCEPTED sin recepción se explica por separado. CANCELLED se muestra como cancelado y no avanza; no se simulan devoluciones.

La migración aditiva de Order agrega `OrderStatusEvent`, único por pedido y versión. Creación pagada y transiciones guardan estado, historial y evento `order.tracking.changed` en la misma transacción. Las fechas proceden de la escritura real. No se reconstruyen transiciones antiguas.

La migración de Kitchen agrega `receivedAt` nullable y `ReceiptOutbox`. Primer ticket y evento durable `order.kitchen.received` se guardan juntos. Los 22 tickets anteriores conservan fecha de recepción desconocida: su existencia puede acreditarse, su fecha no se inventa. Una caída de Kitchen no oculta los estados de Order; se informa que falta actualizar la recepción.

Ambos outbox publican con confirmación RabbitMQ al exchange existente `saborfusion.orders`. Notification consume `customer.order.tracking`, confirma después de procesar, reintenta hasta tres veces mediante `customer.order.tracking.retry` y aparta fallos permanentes en `customer.order.tracking.dead`. No crea otra copia persistente de los estados. La entrega puede repetirse; no se promete exactamente una vez.

El cliente deduplica eventId, evita retrocesos de versión y serializa las consultas, repitiéndolas si llega un aviso mientras hay una en curso. Sincroniza al abrir, reconectar, recuperar foco/red y cada 12 segundos como respaldo. La lista completa de páginas se reconstruye desde Order. Cada receptor se reautoriza antes de emitir información privada; no se usa broadcast global. El servidor revisa vigencia periódicamente y al vencer desconecta. El cliente también oculta el historial al alcanzar `expiresAt`, incluso sin conexión.

## Configuración y actualización

Variables nuevas sin valores secretos en `.env.example`: `ORDER_NOTIFICATION_SERVICE_KEY`, `KITCHEN_TRACKING_SERVICE_KEY` y `CUSTOMER_ALLOWED_ORIGINS` (orígenes exactos, incluido el de la carta LAN). `KITCHEN_SERVICE_URL` apunta al servicio interno desde Order. El inicializador solo completa claves ausentes; no rotar las existentes. El frontend no recibe claves de servicio.

Para aplicar esta versión en otra copia de desarrollo con la infraestructura ya preparada:

```powershell
node infrastructure/init-env.cjs
# Revisar CUSTOMER_ALLOWED_ORIGINS en .env antes de levantar.
docker compose config --quiet
docker compose build order-service kitchen-service notification-service api-gateway
npm.cmd run order:migrate
npm.cmd run kitchen:migrate
docker compose up -d --no-deps --no-build --wait --wait-timeout 180 order-service kitchen-service notification-service api-gateway
```

Los comandos order:migrate y kitchen:migrate aplican únicamente las migraciones pendientes sobre las bases existentes; los procesos de servicio no migran automáticamente. Ejecutarlos antes de arrancar las imágenes nuevas. No hace falta reconstruir PostgreSQL, Redis, RabbitMQ, Menu ni Table. No usar reset, down -v ni borrar bases.

## Pruebas reproducibles

```powershell
npm.cmd run test:web
npm.cmd run build:web
npm.cmd run test --workspace @saborfusion/api-gateway
npm.cmd run test:notification
npm.cmd run test:order:integration
npm.cmd run test:kitchen:integration
npm.cmd run typecheck
npm.cmd run test:web:browser -- --workers=1 e2e/menu.spec.ts e2e/cart.spec.ts e2e/tables.spec.ts
$env:E2E_MENU_BASE_URL = 'http://192.168.15.121:5173'
try {
    npm.cmd run test:web:browser -- --project=mobile --workers=1 e2e/tracking.spec.ts
} finally {
    Remove-Item Env:E2E_MENU_BASE_URL -ErrorAction SilentlyContinue
}
```

Las integraciones usan las bases `_test` existentes y limpian exclusivamente sus fixtures. El último comando es un E2E **con escrituras reales de demostración**: necesita una mesa libre y QR vigente, crea tres pedidos pagados (dos clientes), los entrega y cierra su propia visita. Conserva los pedidos, no borra historial. Usar un origen permitido. No ejecutar simultáneamente otras pruebas que cambien esa mesa. La evidencia se guarda sin credenciales en `.cache/step10-tracking-20261129/`.

## Límites

Se verificó Edge con emulación móvil y acceso LAN; no se operó un teléfono físico. Las pruebas de ACCEPTED/CANCELLED usan integración con PostgreSQL de prueba y componentes; el flujo Docker real recorre PENDING → PREPARING → READY → DELIVERED. No se cambia el estado de pedidos previos para probar.

Las claves compartidas del personal continúan siendo un control temporal pendiente de usuarios/roles individuales. Un QR estático copiado no prueba presencia física. Permanecen pendientes HTTPS de producción, límites distribuidos y controles adicionales antes de exposición pública. No hay nuevos pagos bancarios, facturación, IA ni despliegue.

Resultados concretos: [verificación del 29 de noviembre](customer-tracking-verification-2026-11-29.md).
