# QR directo y pago previo de demostración

## Uso normal

1. El mozo entra a **http://127.0.0.1:5173/mozo** con `STAFF_ACCESS_KEY`, selecciona la mesa y abre la visita indicando personas.
2. El cliente escanea el QR vigente. Abre directamente la carta de esa mesa, sin introducir códigos. Si la visita aún no está abierta, puede explorar y preparar el carrito; al abrirla el mozo, recargar o esperar la comprobación periódica.
3. El cliente añade platos y observaciones, abre el carrito y pulsa **Revisar pedido con el servidor**. El servidor comprueba productos, disponibilidad, precios y visita.
4. Elige **Digital simulado** o **Efectivo con el mozo**. Se crea una solicitud de pago PENDING con vencimiento configurable, sin pedido ni evento de cocina.
5. Digital: **Simular pago digital** confirma una operación de demostración, sin banco, tarjeta ni billetera real. Efectivo: el cliente espera al mozo; en el panel, este identifica la solicitud, escribe soles recibidos, revisa el vuelto y confirma **efectivo recibido**. El cliente no puede confirmar efectivo por API.
6. La misma transacción PostgreSQL guarda pago PAID, pedido PENDING con precios históricos y evento `order.created` en outbox. Cocina lo recibe mediante RabbitMQ. Solo una respuesta válida con ese pedido vacía el carrito.
7. Se puede hacer otra selección y otro pago durante la misma visita. El mozo entrega los pedidos listos y cierra cuando no quedan pedidos o pagos pendientes.

Todo el módulo es de **demostración**, incluido el registro de efectivo. No hay cargos bancarios, datos de tarjetas, comprobantes fiscales ni conciliación financiera.

Cada cliente/dispositivo conserva su propia autorización y solo puede consultar sus propias solicitudes/pedidos. Esto permite que varias personas paguen sus selecciones por separado; **no divide una selección ya creada en pagos parciales**, ni transfiere platos entre cuentas.

## Arranque en PowerShell

Con la infraestructura existente funcionando, desde `D:\saborfusion-restaurant`:

```powershell
node infrastructure/init-env.cjs
docker compose config --quiet
docker compose build table-service order-service notification-service api-gateway
docker compose up -d --no-deps --no-build --wait --wait-timeout 180 table-service order-service notification-service api-gateway
npm.cmd run dev:web
```

La carta está en `http://127.0.0.1:5173/`, el mozo en `/mozo`; ambos comparten ese servidor Vite. Cocina se abre con `npm.cmd run dev:kitchen` en otra terminal, puerto 5174, con su clave existente. Detener Vite con Ctrl+C. No es necesario reconstruir PostgreSQL, Redis, RabbitMQ, Menu ni Kitchen ni repetir seeds.

`CHECKOUT_TTL_MINUTES` usa 5 minutos por defecto y admite 1–30; el pago vence antes si vence la autorización de la visita. La migración Table añade `OrderingGrant.sourceQrHash`; la migración Order crea `Checkout`, sus restricciones y `SessionCheckoutGate`. Son aditivas: los pedidos y credenciales anteriores se conservan. No se atribuyen pagos a pedidos históricos.

## Contratos

| Ruta pública del Gateway | Uso |
| --- | --- |
| `POST /api/tables/resolve` | Leer contexto del QR; no muta visitas |
| `POST /api/tables/customer-session` | Vincular `{qrToken,clientToken}` a una visita ya abierta |
| `POST /api/orders/quote` | Cotización con Bearer privado de cliente |
| `POST /api/orders/checkouts` | Crear solicitud: selección, quoteHash y method CASH/DEMO_DIGITAL; Bearer e Idempotency-Key UUID |
| `GET /api/orders/checkouts/:id` | Recuperar solicitud y pedido confirmado, si existe; solo su cliente |
| `POST /api/orders/checkouts/:id/demo-pay` | Confirmar únicamente método DEMO_DIGITAL, solo su cliente |
| `POST /api/orders/checkouts/:id/cancel` | Cancelar sin vaciar carrito; si ya pagó, devolver el resultado confirmado |
| `GET /api/orders/:id` | Leer únicamente pedidos propios |
| `GET /api/staff/tables/:id/checkouts` | Pagos vigentes de mesa; Bearer de mozo, paginado con after |
| `POST /api/staff/checkouts/:id/confirm-cash` | Registrar CASH con receivedCents entero; Bearer de mozo |

La ruta anterior `POST /api/orders` solo recupera pedidos existentes con su clave original. Rechaza creaciones nuevas con 409 `PAYMENT_REQUIRED`; no permite saltarse el pago. Las credenciales técnicas asistidas anteriores siguen funcionando, pero también deben pasar por checkout para nuevos pedidos.

Table ofrece `/internal/ordering/validate-grant` a Order mediante `TABLE_ORDER_SERVICE_KEY` para revalidar la credencial guardada antes de cobrar efectivo, sin conservar tokens de cliente en Order. Las acciones internas de cobro y cierre usan `ORDER_STAFF_SERVICE_KEY`. El Gateway no publica rutas `/internal`.

## Integridad y recuperación

- Los precios siempre vienen de Menu Service. Se revalidan disponibilidad, visita y precio al pagar. Una carta cambiada exige cancelar y revisar otra selección antes del cobro; no se añaden importes enviados por el navegador.
- Precios, total, efectivo y vuelto se guardan como céntimos enteros. El backend impide efectivo insuficiente. No hay sumas monetarias con decimales binarios.
- Una clave de idempotencia pertenece a un cliente y una selección/método. Se persiste antes de enviar; los reintentos conservan cuerpo y clave. Solo hay una solicitud vigente por cliente. Cambiar dispositivo o borrar almacenamiento puede crear otra identidad: no es deduplicación de intenciones humanas equivalentes.
- Confirmaciones concurrentes toman bloqueo de sesión y fila de pago. Una solicitud PAID devuelve el mismo pedido sin volver a publicar. Cancelar y pagar concurrentemente produce un solo resultado. Pago, pedido e inserción de outbox comparten commit; si falla outbox, no se registra el cobro.
- Una solicitud CANCELLED o EXPIRED no crea pedidos. El estado EXPIRED se calcula también en lectura por fecha; no requiere un cron ni que una fila cambie de estado en ese instante. El cliente conserva el carrito para volver a revisarlo.
- Si se pierde una respuesta, el carrito permanece bloqueado hasta recuperar **el mismo pago**. La interfaz consulta solicitudes conocidas cada cuatro segundos mientras el carrito está abierto. No debe iniciarse otra selección equivalente antes de verificar el resultado.
- El mozo recibe las solicitudes con el refresco del panel, como máximo aproximadamente 15 segundos en condiciones normales; **Actualizar** permite consultarlas de inmediato. La confirmación de efectivo notifica a las otras pantallas por Socket.IO.

## Cierre coordinado

Crear solicitudes, confirmar pagos y cerrar una visita toman la misma fila `SessionCheckoutGate` de Order. El cierre cuenta todos los pedidos no finalizados y pagos vigentes; si no quedan, bloquea nuevas operaciones y después cierra Table por HTTP. Así el flujo normal del mozo no compite con un nuevo commit de pago/pedido.

Si falla el cierre de Table después de bloquear Order, se mantiene la visita bloqueada y se reintenta el cierre; no se desbloquea automáticamente. El registro de Table puede continuar OPEN mientras se recupera. Las API administrativas técnicas y la expiración de Table no participan en esa barrera: no deben sustituir el cierre normal del panel. No hay transacción distribuida ni reserva de inventario; un cambio de carta justo después de su lectura no está protegido por bloqueo entre servicios.

## Seguridad y alcance

El navegador genera 256 bits aleatorios con Web Crypto y guarda la credencial en `sessionStorage` de la pestaña para soportar recargas. Se guarda solo su hash en Table. No se introduce en URLs, localStorage del carrito o bundles. La vinculación al QR y a la visita se comprueba en servidor, con bloqueo de mesa. IDs manuales de URL no eligen mesa, visita ni cliente. Revocar/reemplazar QR invalida las credenciales que emitió; cerrar la visita impide nuevas selecciones. Cambiar de visita requiere renovar acceso sin pago pendiente.

**Un QR estático copiado no demuestra presencia física.** Quien tenga su enlace puede solicitar su propio acceso mientras el mozo mantenga abierta esa mesa, aunque no puede leer pedidos de otra credencial. Esta simplificación es adecuada para la demostración local; antes de un uso público se necesita un control adicional de presencia/aprobación del personal, HTTPS, identidades individuales y límites distribuidos. Actualmente se limitan las vinculaciones nuevas por QR a 30/minuto en memoria de una instancia; no es un control distribuido. No confiar en que un pago simulado impida abuso.

Sin QR se puede explorar y conservar el carrito, pero no iniciar pagos. El carrito indica que hay que escanear el QR y que el mozo debe abrir la visita; **no pide códigos para pedidos nuevos**. Si la mesa está cerrada, **Comprobar mesa** permite consultar de nuevo después de abrirla desde el panel. Solo los intentos anteriores pendientes sin acceso QR conservan un apartado de recuperación con ayuda del personal. El flujo público para llevar aún requiere una siguiente fase; sus credenciales técnicas permanecen en API, sin un formulario para nuevos clientes. Para tablet/LAN, usar una dirección alcanzable en los QR y configurar los orígenes del panel según [staff-service.md](staff-service.md); localhost en un teléfono apunta al teléfono.

## Verificar un registro

```powershell
node infrastructure/verify-checkout.cjs UUID_DE_LA_SOLICITUD
docker compose ps
```

El verificador solo lee PostgreSQL y comprueba total, líneas y un único evento `order.created`; imprime estado de pago, método, vuelto, pedido y publicación. No muestra credenciales. Resultados de esta entrega en [verificación QR/pagos](qr-payments-verification-2026-11-29.md).
