# Boletas, facturas y precuentas de demostración

El módulo registra documentos reales en la base exclusiva de Order Service y reconstruye sus PDF desde datos persistidos. No crea servicios, bases ni aplicaciones adicionales. Todos los documentos muestran **DOCUMENTO DE DEMOSTRACIÓN — SIN VALIDEZ TRIBUTARIA**. No se envían a SUNAT, no usan series autorizadas, QR tributarios, firmas fiscales ni un desglose de IGV inventado.

## Cómo usarlo

### Cliente

1. El mozo abre la visita y el cliente entra por el QR vigente de su mesa, conservando su acceso privado en la pestaña.
2. Selecciona productos y completa el pago digital simulado o espera que el mozo confirme el efectivo. El modelo de pago anticipado no cambia.
3. En la confirmación del pedido pulsa **Mi comprobante**, o abre **Mis pedidos** y usa ese mismo botón en el pedido correspondiente.
4. Elige boleta o factura. En boleta el nombre es opcional y el DNI depende de las reglas de demostración configuradas. En factura se exigen RUC de once dígitos y razón social; la dirección depende de la configuración.
5. Revisa los datos y pulsa **Emitir documento de demostración**. Una vez emitido, el contenido no se edita. Se puede consultar el historial, descargar A4 o ticket de 80 mm y abrir el PDF para imprimirlo desde el navegador.

Las identificaciones se verifican **solo por formato y longitud**: DNI de ocho dígitos y RUC de once. No se verifica identidad, dígito verificador del RUC, existencia, estado activo ni condición de habido. El dato no se considera consultado ante SUNAT. La [consulta oficial de RUC](https://www.gob.pe/institucion/sunat/pages/565-consultar-el-estado-del-ruc) es un procedimiento distinto que este módulo no realiza.

El acceso HTTP al documento se revalida con Table Service en cada consulta, emisión o descarga, incluso después de cerrar la visita mientras READ siga permitido. Cerrar la pestaña o perder sessionStorage puede impedir recuperar el acceso. Un archivo ya descargado es una copia local; revocar la credencial no elimina esas copias. No se incluye una credencial en enlaces, archivos PDF ni nombres de descarga.

Un pedido anterior sin Checkout PAID y paidAt acreditados no obtiene boleta/factura automáticamente. El historial sigue intacto y se informa que necesita revisión; no se crean pagos ficticios para habilitar documentos.

### Mozo — /mozo

En una visita abierta, usar **Precuenta y comprobantes**. **Generar precuenta actualizada** registra una instantánea nueva; **Actualizar lista** solo consulta. Las precuentas previas se pueden descargar e imprimir mientras la visita esté autorizada.

La precuenta incluye pedidos de esa visita, sus precios históricos, pagos registrados y selecciones vigentes pendientes de pago, identificadas como **aún no son pedidos**. Las selecciones canceladas o vencidas no se incluyen en una instantánea nueva. El saldo corresponde al momento de emisión: una precuenta antigua no es una deuda actual ni un cargo adicional.

Para pedidos de fases anteriores sin pago registrado, el importe queda **por confirmar**, sin asumir que está pagado o adeudado. Un pedido cancelado con pago registrado se señala para revisión; no se inventa una devolución. No se añade pago al finalizar la mesa, no se envían selecciones pendientes a cocina y no se cambia la barrera actual de cierre.

El mozo puede consultar número, tipo, estado, mesa e importe de los comprobantes de la visita, pero **no el DNI/RUC, destinatario ni PDF de boletas/facturas de los clientes**. Solo puede abrir el detalle y PDF de precuentas. Las precuentas de visitas cerradas quedan disponibles en el historial administrativo, no en el acceso operativo actual del mozo.

### Administrador — /admin → Comprobantes

Utiliza la cuenta administrativa existente; no hay que reinicializarla. La sección permite filtrar por tipo, fecha de emisión en America/Lima y UUID completo del pedido; consultar el detalle y su auditoría; descargar e imprimir los dos formatos. **Actualizar historial** vuelve a consultar Order Service. No se suman precuentas y comprobantes como ventas: podrían contener los mismos consumos.

Si hay un error, el administrador puede registrar una **anulación de demostración** con motivo de al menos diez caracteres y confirmación explícita. Conserva número, contenido y auditoría. No elimina el documento, no devuelve el pago, no cancela el pedido y no libera automáticamente ese pago para emitir otro. El PDF reconstruido muestra ANULADO. El reemplazo controlado, devoluciones y notas fiscales quedan pendientes; no corregir mediante SQL ni modificar directamente la instantánea.

## Importes, numeración e idempotencia

- Boleta/factura solo sobre un pedido propio con pago PAID de demostración, paidAt registrado, titular/visita/mesa coincidentes e importes conciliados. Se comprueba el total y la suma de cantidades por precios históricos; no se aceptan precios del navegador.
- Los importes se guardan en céntimos BIGINT y viajan como cadenas decimales enteras en los contratos nuevos. El formateo usa aritmética entera, sin redondeos binarios.
- Series exclusivamente internas: DEMO-BOLETA, DEMO-FACTURA y DEMO-PRECUENTA. Un contador por serie se incrementa en la misma transacción PostgreSQL que crea documento, relaciones y auditoría.
- Cada emisión exige Idempotency-Key UUID, asociada al actor y al contenido de la solicitud. El navegador conserva la misma intención al reintentar un resultado incierto, sin guardar datos fiscales en localStorage/sessionStorage.
- Una relación única reserva cada Checkout para un solo comprobante final. El bloqueo del pago serializa emisiones concurrentes. Repetir la misma solicitud devuelve el original; cambiar tipo o destinatario después de emitir devuelve conflicto. Una precuenta no reserva ni vuelve a consumir pagos.
- La instantánea guarda destinatario, líneas históricas, pagos, importes y fecha. Un trigger PostgreSQL impide alterar su contenido o reabrir una anulación. No hay endpoint de edición/borrado. La anulación y su auditoría se guardan juntas.
- La precuenta utiliza una transacción y la misma barrera por visita que checkout para leer un estado coherente. Generar una precuenta con la misma clave recupera la instantánea original; una clave nueva crea otra versión documental con otro número.

## Modelos y separación de responsabilidades

Migración aditiva de Order: `202611290003_demo_documents`.

| Modelo | Responsabilidad |
| --- | --- |
| DemoDocument | Tipo, serie/número, estado interno, titular, visita, importes e instantánea v1 inmutable. |
| DocumentSequence | Contadores transaccionales por serie de demostración. |
| DocumentPayment | Relación con Checkout y céntimos aplicados; una sola reserva por pago en esta fase. |
| DocumentOrder | Relación con uno o varios pedidos, sin modificar sus líneas históricas. |
| DocumentAudit | Emisión/anulación, actor, fecha y motivo, con acceso administrativo. |

BillingService administra reglas y persistencia; BillingPdf solo genera representaciones. El contrato FiscalProvider queda separado para añadir un proveedor futuro y sus envíos/respuestas. No tiene implementación activa ni produce aceptaciones tributarias simuladas. La identidad legal del restaurante queda nula: no se inventan RUC o domicilio.

El endpoint individual conserva la emisión por un pedido y su pago completo. Desde el paso 13, las selecciones compartidas utilizan aportaciones y asignaciones de céntimos independientes: cada cliente puede emitir por su pago parcial confirmado, con reserva única de ese pago en SharedDocumentPayment. No se permite emitir otra vez el total del Checkout compartido ni consolidar pagos que ya tengan documento. La anulación conserva las reservas. Consulta las reglas, precuentas y nuevos endpoints en [cuentas compartidas](shared-accounts.md).

Para facturación real se necesitarán identidad fiscal del emisor, reglas tributarias verificadas, tratamiento de impuestos, series autorizadas y un proveedor/certificados adecuados, además del procedimiento de correcciones. Los documentos DEMO históricos nunca se convertirán en comprobantes fiscales.

## PDF e impresión

PDFKit 0.21.0, ya utilizado por el proyecto, genera los archivos en memoria con Playfair Display y DM Sans locales. Se reconstruyen desde PostgreSQL; no se guardan binarios en la base ni archivos públicos con datos personales. Se reutilizan los [tamaños de página de PDFKit](https://pdfkit.org/docs/paper_sizes.html) y sus [opciones de texto y salto de página](https://pdfkit.org/docs/text.html).

A4 usa 595.28 × 841.89 puntos; el ticket usa ancho exacto de 80 mm. Los consumos largos se paginan y cada página mantiene el aviso de demostración. Para térmica, elegir papel de 80 mm y tamaño real/100 % en el controlador; no ajustar a A4. La aplicación no configura impresoras de Windows ni puede garantizar márgenes/corte de un dispositivo que no se ha probado.

Imprimir PDF abre una representación obtenida con autorización en una ventana local del navegador. Usar la impresión del visor/menú del navegador. Si se bloquean ventanas, permitirlas para este sitio o descargar el PDF y abrirlo localmente. No se imprime silenciosamente ni se promete una impresión física: se verificó la apertura del visor y las descargas, no un dispositivo térmico real.

## Endpoints y permisos

| Endpoint del Gateway | Autorización |
| --- | --- |
| GET /api/orders/:id/documents | Credencial privada; lista solo los documentos del propietario y sus opciones de emisión. |
| POST /api/orders/:id/documents | Credencial privada, pago confirmado e Idempotency-Key; cuerpo kind y destinatario. |
| GET /api/documents/:id | Credencial privada del propietario. |
| GET /api/documents/:id/pdf?format=A4\|80MM | Mismo propietario; PDF con Cache-Control: no-store. |
| GET /api/admin/documents | Cookie administrativa; filtros kind, from, to, orderId, page, limit. Sin consultas por DNI/RUC en URL. |
| GET /api/admin/documents/:id | Cookie administrativa; detalle y auditoría. |
| GET /api/admin/documents/:id/pdf?format=A4\|80MM | Cookie administrativa; descarga/reimpresión. |
| POST /api/admin/documents/:id/void | Cookie, origen y CSRF; motivo obligatorio. |
| POST /api/staff/tables/:tableId/visits/:visitId/prebill | Sesión vigente del mozo, visita abierta e Idempotency-Key. |
| GET /api/staff/tables/:tableId/visits/:visitId/documents | Sesión del mozo y visita abierta; solo metadatos. |
| GET /api/staff/documents/:id y /pdf | Mozo autorizado, exclusivamente precuentas de la visita vigente. |

Gateway verifica la sesión del mozo con GET /staff/auth/session de Notification Service y añade una identidad de actor validada; ignora identidades administrativas elegidas por el navegador. Las claves BILLING_ADMIN_SERVICE_KEY y BILLING_STAFF_SERVICE_KEY son distintas, solo servidor y verificadas nuevamente en Order. Los endpoints /internal/billing no se publican como rutas internas en Gateway. Table se consulta por HTTP con su permiso de lectura; no hay acceso directo entre bases.

Las listas no incluyen destinatario, DNI/RUC, claves de idempotencia ni hashes de solicitud. Los detalles y PDF sí incluyen la información necesaria, solo con autorización. Los filtros de persistencia evitan imprimir instantáneas con datos personales ante errores del ORM. Se conservan las protecciones administrativas de cookies, expiración, CSRF y límites de login existentes.

## Variables y actualización local

Las opciones son **reglas de demostración configurables, no umbrales legales**:

```dotenv
BILLING_ADMIN_SERVICE_KEY=
BILLING_STAFF_SERVICE_KEY=
BILLING_BOLETA_REQUIRE_DNI=false
BILLING_BOLETA_DNI_THRESHOLD_CENTS=0
BILLING_FACTURA_REQUIRE_ADDRESS=false
```

Con threshold=0 no se exige DNI por importe; require_dni=true lo exige siempre. Un umbral positivo se expresa en céntimos y requiere DNI cuando el total alcanza ese valor. El servidor informa al formulario la regla aplicable al pedido. No copiar claves de servicio al frontend.

En esta copia ya están aplicados la migración y los servicios. Para aplicar el código en otra copia con los servicios existentes:

```powershell
npm.cmd install
node infrastructure/init-env.cjs
docker compose config --quiet
npm.cmd run order:migrate
docker compose build order-service api-gateway notification-service
docker compose up -d --no-deps --no-build --wait --wait-timeout 180 order-service api-gateway notification-service
# Solo si la carta no está abierta en 5173:
npm.cmd run dev:web
```

El inicializador solo completa claves ausentes. No ejecutar admin:init otra vez: la cuenta actual se conserva. No se reconstruyen PostgreSQL, Redis, RabbitMQ, Menu, Table ni Kitchen. Notification mantiene sesiones de mozo en memoria: después de recrearlo puede solicitar ingresar de nuevo con la clave habitual. No cambia visitas ni pedidos guardados.

## Pruebas

```powershell
npm.cmd run test:order:integration
npm.cmd run test --workspace @saborfusion/api-gateway
npm.cmd run test:notification
npm.cmd run test:web
npm.cmd run build:web
npm.cmd run typecheck
npm.cmd run test:web:browser -- --workers=1 e2e/menu.spec.ts e2e/cart.spec.ts e2e/tables.spec.ts
# Atención: crea datos reales de demostración nuevos y conserva su historial.
npm.cmd run test:billing:browser
docker compose ps
```

Las integraciones de Order usan exclusivamente su base _test. Los casos de documentos y pedidos se ejecutan secuencialmente para no interferir con la prueba de rollback existente. El E2E real requiere una mesa libre con QR vigente, crea dos pedidos pagados, una selección de efectivo pendiente que luego cancela, boleta, factura y precuenta. Marca sus pedidos entregados y cierra su propia visita. No borra esos registros ni reemite los QR 01/09.

Para verificar el administrador sin pedir ni cambiar la contraseña del propietario, el runner crea un Gateway temporal de loopback con credenciales aleatorias solo en memoria y prefijo Redis aislado. Únicamente el navegador de prueba dirige sus solicitudes administrativas allí; el resto utiliza el Gateway Docker real. Order, pagos, documentos, cocina, sesiones y permisos son reales. El proceso temporal se cierra y no crea otra cuenta o servicio persistente ni modifica .env.

Resultados y ejemplos: [verificación de documentos](demo-documents-verification-2026-11-29.md).
