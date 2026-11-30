# Paso 13: diseño de cuentas compartidas

## Inspección y decisiones

Order Service es propietario de Checkout, Order, líneas históricas, outbox y documentos. No existe Payment separado: un Checkout PAID representa actualmente un pago completo y crea un Order en la misma transacción. SessionCheckoutGate serializa pagos y cierre. La credencial privada se valida mediante Table Service (READ/CREATE); el Gateway verifica sesiones de mozo mediante Notification y administrador mediante cookie y CSRF. Los documentos reservan un Checkout mediante DocumentPayment único; las precuentas son instantáneas.

La cuenta se identifica por la visita (SessionCheckoutGate); los totales se derivan sin reescribir pedidos anteriores. Una selección individual pendiente puede publicarse explícitamente como selección compartida. Sus unidades y precios aceptados se congelan en Order Service. Las aportaciones reservan céntimos de unidades históricas, de forma que ninguna fracción puede cobrarse dos veces. El pedido y order.created se crean una sola vez, cuando se financia toda la selección. Los pedidos anteriores pagados son consumo ya liquidado, nunca saldo que se vuelva a cobrar. Los registros sin pago verificable se señalan para revisión, sin inventar un cobro.

Un cliente de la visita ve importes generales y conceptos compartidos, nunca credenciales, identidad, observaciones privadas ni documentos de otros clientes. Publicar una selección es una acción explícita del propietario. Los pagos y comprobantes parciales pertenecen a quien aporta; el pedido sigue perteneciendo a quien publicó la selección.

Pagar al finalizar permanece bloqueado: una credencial obtenida por QR estático no demuestra presencia ni autorización para generar deuda. Antes de habilitarlo se necesita admisión individual por el personal, límites y revocación. El administrador puede consultar el bloqueo, pero no eludirlo. No existe envío impago a cocina.

Las reservas vencen o se cancelan sin cobro. Los pagos confirmados son inmutables; no se simulan devoluciones. Una anulación de documento conserva la reserva de su pago. Los ajustes que impliquen devolución quedan sujetos a una fase posterior.

## Uso desde el celular

1. El mozo abre la visita en `/mozo`; cada cliente abre el QR vigente en su propio navegador. No necesita cuenta de usuario ni código manual.
2. Quien elige los platos abre el carrito, revisa con el servidor y continúa al pago. Puede mantener el pago individual habitual o pulsar **Compartir selección y dividir el pago**. La confirmación explica qué conceptos se publicarán en la visita; no publica observaciones ni datos personales.
3. La selección se traslada a **Mi cuenta**, en el encabezado. El carrito se limpia únicamente después de confirmar el traslado. Recuperar el mismo checkout reconoce también un traslado cuya respuesta se hubiera perdido.
4. Elegir **Pagar todo el saldo libre**, **Dividir por igual**, **Elegir productos y compartirlos**, o **Abonar un importe parcial**. La opción por productos muestra cada unidad por separado: se pueden elegir dos de tres unidades iguales o compartir una entre varias personas. Elegir una persona paga los productos seleccionados; elegir varias reparte su importe.
5. Cada parte obtiene su identificador y reserva temporal de conceptos. El cliente escoge Yape, tarjeta o efectivo, siempre simulados, y pulsa **Reservar esta parte**. Otro cliente de la misma visita puede reservar otra parte disponible. No puede apropiarse de una reserva ajena.
6. Yape/tarjeta requieren **Confirmar pago simulado** y una confirmación final. Efectivo queda pendiente del mozo; el cliente no puede marcarlo pagado. No se solicitan claves, números de tarjeta, CVV ni datos bancarios.
7. **Comprobante de esta aportación** aparece solo para pagos propios confirmados. DNI/nombre de boleta o RUC/razón social de factura se piden al emitir, nunca al dividir. Los documentos conservan A4/80 mm, descarga, impresión y acceso privado.
8. Cocina recibe una selección únicamente al financiarla por completo. **Mis pedidos** conserva el seguimiento del pedido para su propietario original; los demás participantes consultan sus aportaciones y el identificador de selección/pedido en Mi cuenta, sin acceder a las observaciones privadas del propietario.

«Pagar todo» no toma reservas de otra persona: paga solo el saldo libre. Para pagar una parte ya asignada, se reserva su identificador disponible. Las partes impagas vencen y liberan los céntimos; las pagadas permanecen. La interfaz consulta el servidor cada cinco segundos mientras está abierta y se sincroniza al volver la conexión. Una respuesta anterior no reemplaza una consulta más reciente. Ante una respuesta de escritura incierta, **Reintentar la misma operación** conserva cuerpo y clave; el backend verifica todo nuevamente.

## Atención del mozo y supervisión

En la mesa seleccionada, `/mozo` muestra total, pagado, pendiente, cantidad de pagos y estado. **Ver cuenta y pagos compartidos** permite revisar conceptos/partes y confirmar el importe exacto de una reserva de efectivo recibida. Para ayudar a dividir, acompaña al cliente en Mi cuenta de su celular, sin pedirle su credencial. **Precuenta y comprobantes** conserva la impresión de la instantánea de la visita.

El mozo puede **Cancelar selección sin cobros**, con motivo de al menos diez caracteres, para atender selecciones abandonadas. Se comprueba su visita vigente; no depende de recuperar la credencial del cliente. Libera reservas impagas, registra actor/motivo y no borra datos. Si hay algún abono confirmado, la cancelación se bloquea: no simula una devolución. El cierre de visita verifica en servidor que no haya selecciones compartidas abiertas, pagos individuales pendientes o pedidos sin atender.

En `/admin → Cuentas` se consultan cuentas abiertas/cerradas, importes, métodos, aportaciones y operaciones de auditoría. Se señalan pedidos cancelados y registros sin pago comprobable. La consulta inicial está limitada a 200 visitas y su historial de operaciones a las 100 más recientes por visita. Los historiales completos permanecen en PostgreSQL. El acceso conserva cookie HttpOnly, sesión y CSRF actuales; no se modificó ni reinicializó la cuenta administrativa. El control **Pagar al finalizar** aparece deshabilitado con el motivo técnico. El servidor rechaza `enabled:true`; no existe una configuración oculta que eluda esa restricción.

## Persistencia y reglas financieras

Migración aditiva `202611290004_shared_accounts`, aplicada mediante `prisma migrate deploy` sin reset ni seed:

| Tabla | Función |
| --- | --- |
| SharedCharge | Selección explícitamente compartida, vinculada uno a uno al Checkout original y a la visita; no equivale a un pedido impago. |
| SharedUnit | Cada unidad elegida, con nombre y precio histórico entero necesarios para asignaciones independientes. Las observaciones permanecen en el snapshot privado original. |
| SharedPart | Parte independiente: AVAILABLE, RESERVED, PAID, CANCELLED o EXPIRED; propietario del pago, método, vencimiento y fecha real de confirmación. |
| SharedAllocation | Céntimos exactos de una unidad cubiertos por una parte; clave compuesta evita repetir su enlace. |
| SharedOperation | Idempotencia por actor/clave y auditoría de creación, reserva, confirmación, cancelación, vencimiento y errores transaccionales sin datos sensibles. |
| SharedDocumentPayment | Reserva única del pago parcial para un comprobante, independiente de DocumentPayment de pagos individuales. |

No se crea otra tabla con totales mutables de cuenta: SessionCheckoutGate identifica y bloquea la visita, y el estado OPEN/PARTIALLY_PAID/PAID/CLOSED y los importes se derivan. La reapertura de una mesa crea otra visita; no reutiliza sus consumos ni pagos.

Los importes son bigint en PostgreSQL y cadenas decimales de céntimos en HTTP. No se usan flotantes financieros. Una división 10001/3 genera 3334, 3334 y 3333. Las asignaciones consumen el saldo restante de unidades en orden determinista; una fracción compartida se identifica como céntimos de esa unidad, sin inventar otra unidad consumida. La suma pagada más la pendiente coincide con el total y no puede superar el exigible. El dinero de pedidos históricos pagados no vuelve a ofrecerse para cobro.

El bloqueo `SELECT … FOR UPDATE` de visita serializa planes, reservas, pagos y cierre. Un trigger PostgreSQL impide sobreasignar una unidad, valida pertenencia a la visita y protege pagos PAID contra modificaciones. Otro límite evita crear más de 100 partes pendientes por visita; una selección compartida admite hasta 100 unidades. El número de personas no supera la capacidad de la mesa ni 30. Las reservas vencen a los `ACCOUNT_RESERVATION_MINUTES` (predeterminado 5, rango 1–15), como máximo al vencer la credencial que creó el plan. Se liberan al siguiente acceso/operación, bajo bloqueo; no es necesario un cron para impedir cobrarlas vencidas.

Al confirmar el último abono de una selección, la misma transacción persiste PAID, crea Order/OrderItem con precios históricos, actualiza el Checkout original como pagado, crea la historia de seguimiento y registra `order.created` y `order.tracking.changed` en el outbox existente. Los reintentos no crean otro pedido ni otro evento de creación. RabbitMQ y los consumidores actuales se reutilizan. No se modificaron Kitchen, Notification, Table o Menu Service.

Los precios se revalidan antes de publicar la selección; después se respetan sus precios históricos aceptados. La disponibilidad se comprueba antes de cada abono para todos los productos de las selecciones afectadas. Si el restaurante agota un producto tras un abono parcial, los siguientes abonos pueden bloquearse y se requiere revisión: no se inventan sustituciones ni devoluciones. Antes de pagos reales será necesario completar ese procedimiento.

## Documentos e historial

Una boleta/factura parcial cubre exactamente un SharedPart PAID y sus SharedAllocation. El snapshot identifica el pago, método, fecha, fracciones y precios cubiertos; no factura saldos impagos. SharedDocumentPayment tiene `partId` único. Incluso anulado el documento, ese pago no queda disponible para doble emisión. Se conserva la numeración única, instantánea inmutable, auditoría y reglas configurables de DNI/RUC del módulo existente; sin SUNAT ni validez tributaria.

El propietario de una selección compartida no puede emitir otra boleta por el total del Checkout original: debe emitir por sus aportaciones propias. Los documentos emitidos antes de existir el pedido pueden vincularse a este cuando se crea, sin alterar su snapshot ni inventar una fecha de pedido. El enlace documento–pedido ya es múltiple; una aportación puede abarcar varias selecciones. Una consolidación futura deberá reservar todos los pagos/conceptos en la misma transacción y comprobar propietarios compatibles; en esta versión no se emite un segundo documento consolidado por aportaciones que ya tienen uno.

La precuenta suma pedidos históricos, selecciones compartidas pendientes y selecciones individuales vigentes, con pagos confirmados y saldo. No cuenta otra vez el Checkout total de una selección financiada por aportaciones. Las selecciones individuales pendientes son propuestas privadas, no consumo ya aceptado para dividir; por eso pueden aparecer en la precuenta del mozo aunque todavía no formen parte de Mi cuenta. Los registros históricos sin pago verificable quedan como importe por revisar y no se habilitan para un nuevo cobro automático.

La credencial de cliente sigue siendo privada, vinculada al QR/visita y conservada en sessionStorage. No se comparte por URL, no se restaura un código manual y no se promete recuperar el acceso después de perder la pestaña. El servidor comprueba autorización en cada consulta, reserva, pago y PDF. Las acciones del mozo usan sesión verificada por Gateway; el actor y la clave interna nunca proceden del navegador. Las respuestas privadas GET incluyen `Cache-Control: no-store`.

## Endpoints públicos del Gateway

Todos bajo `/api`; las mutaciones de cliente y mozo requieren `Idempotency-Key: UUID` nuevo por intención y el mismo al reintentar. No enviar precios en el cuerpo.

| Método y ruta | Permiso / función |
| --- | --- |
| GET /account | Credencial privada: cuenta de su visita, importes generales y pagos/documentos propios. |
| POST /account/selections/:checkoutId/share | Propietario del checkout vigente: publicar selección. |
| POST /account/selections/:id/cancel | Propietario: cancelar sin abonos, con `{reason}`. |
| POST /account/plans | Cliente de visita activa: `{mode:ALL}`, `{mode:EQUAL,people:3}`, `{mode:PRODUCT,unitIds:[…],people:2}` o `{mode:AMOUNT,amountCents:5000}`. |
| POST /account/parts/:id/reserve | Cliente de la visita: `{method:YAPE|CARD|CASH}`. |
| POST /account/parts/:id/pay | Dueño de reserva digital: confirma únicamente una simulación. |
| POST /account/parts/:id/cancel | Dueño de reserva o creador de parte todavía sin dueño: `{reason}`. |
| GET /account/parts/:id/documents | Propietario de la aportación: historial y reglas del documento. |
| POST /account/parts/:id/documents | Propietario de pago confirmado: DTO boleta/factura del módulo existente. |
| GET /staff/tables/:tableId/visits/:visitId/account | Mozo autenticado: cuenta vigente sin datos fiscales. |
| POST /staff/account/parts/:id/confirm-cash | Mozo autenticado: confirmar efectivo recibido para esa reserva. |
| POST /staff/account/selections/:id/cancel | Mozo autenticado: cancelar selección abandonada sin abonos, con `{reason}`. |
| GET /admin/accounts | Administrador con cookie: supervisión e inconsistencias. |
| POST /admin/accounts/end-payment | Administrador y CSRF; solo permite conservar `{enabled:false}`. |

Reutilizados: `/orders/quote`, `/orders/checkouts`, pago individual, seguimiento privado de pedidos, `/documents/:id` y `/documents/:id/pdf?format=A4|80MM`, precuenta del mozo, historial/anulación de documentos del administrador y contratos de cocina/entrega existentes. Las rutas `/internal/accounts/*` pertenecen exclusivamente a Order Service; Gateway no las publica.

## PowerShell

Para actualizar otra copia que ya tiene el entorno configurado:

```powershell
Set-Location D:\saborfusion-restaurant
npm.cmd ci
docker compose config --quiet
npm.cmd run order:migrate
docker compose build order-service api-gateway
docker compose up -d --no-deps --no-build --wait --wait-timeout 180 order-service api-gateway
docker compose ps
# Solo si Vite no está ejecutándose:
npm.cmd run dev:web
```

Abrir http://localhost:5173, http://localhost:5173/mozo y http://localhost:5173/admin. Para el celular, usar la dirección LAN ya configurada en los QR y estar en la misma red; localhost del celular no es la PC. No regenerar QR 01/09. No abrir otro Vite en 5173 si ya existe el proceso. No hace falta reconstruir otros contenedores ni volver a ejecutar admin:init.

Comprobaciones de esta fase:

```powershell
npm.cmd run test:order:integration
npm.cmd run test --workspace @saborfusion/api-gateway
npm.cmd run test:web
npm.cmd run build:web
npm.cmd run typecheck
npm.cmd run test:web:browser -- e2e/menu.spec.ts e2e/cart.spec.ts e2e/tables.spec.ts
# Crea y conserva dos pedidos de demostración reales (escritorio y móvil), pagos y documentos:
npm.cmd run test:accounts:browser
```

La integración PostgreSQL exige la base `_test` y limpia únicamente sus fixtures. El E2E usa Docker real, dos credenciales independientes, efectivo del mozo y cocina/entrega; conserva los pedidos y cierra sus visitas. Para revisar `/admin`, usa un Gateway temporal de loopback con cuenta aleatoria solo en memoria y prefijo Redis aislado; no pide ni modifica la contraseña del administrador real. No se abren túneles públicos ni se despliega la aplicación.

## Límites antes de dinero real

- Pago al finalizar bloqueado hasta disponer de admisión individual y límites de deuda.
- Sin conciliación bancaria, webhooks de proveedor, devoluciones, reversos financieros ni ajustes manuales de importes históricos.
- Un abono confirmado no se cancela desde la UI; un pedido cancelado conserva su pago y se señala para revisión, sin fingir una devolución. No hay cierre excepcional con deuda.
- Disponibilidad puede cambiar después de una confirmación simulada; se necesita un procedimiento real de resolución, stock y compensaciones.
- Sin consolidación posterior que reutilice pagos ya documentados, reemplazo automático de documentos anulados, SUNAT o tratamiento fiscal real.
- Sin afirmación de identidad/RUC ante SUNAT ni impresión física validada. Los PDF e impresión del navegador siguen siendo de demostración.
- Estado de cuenta sincronizado por consultas periódicas, no por un canal WebSocket financiero nuevo. Cocina y seguimiento de pedidos conservan su tiempo real existente.
- La supervisión devuelve hasta 200 visitas y las últimas 100 operaciones por visita; falta paginación de archivo para crecimiento sostenido.

Resultados reales y conservación: [verificación del paso 13](shared-accounts-verification-2026-11-29.md).
