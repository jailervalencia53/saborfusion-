# Caja — Saborfusión Restaurant

## Acceso y uso

Abrir `http://127.0.0.1:5173/caja`, o seleccionar **Caja** en `/personal`. Se solicita una contraseña propia, sin correo ni usuario. Caja comparte ahora la identidad editorial de la carta y Personal: espresso `#15110F`, marfil `#F2E9DA` y oro suave `#D4B67B`, fondo gastronómico discreto, tarjetas compactas y navegación en el encabezado. No requiere otro servidor frontend.

Distribución actual: fondo local `images/fondo1.jpg`, título **CAJA** centrado bajo la barra de utilidades y navegación independiente debajo. Las cuatro secciones centran sus títulos y textos. **Pago en proceso** sustituye al nombre anterior «Por cobrar». Boletas muestra mini tarjetas en cuadrícula con **Imprimir**, que abre la vista compacta del ticket. Las comprobaciones del frontend y de navegador para escritorio/celular pasaron; este ajuste no cambia backend, pagos ni documentos guardados.

Para elegir la contraseña sin copiar hashes ni cambiar las de otros roles:

```powershell
Set-Location D:\saborfusion-restaurant
npm.cmd run personal:claves
# Elegir 5 — Caja. Escribir y repetir una frase de 14–128 caracteres.
# Solo si Vite todavía no está ejecutándose:
npm.cmd run dev:web
```

No hay contraseña predeterminada. `CASHIER_PASSWORD_HASH` queda vacío hasta que el propietario la configure. El comando guarda solo un hash scrypt, conserva los otros secretos y aplica la variable al Gateway. Cerrar el acceso al terminar el turno; la sesión privada de caja se conserva en memoria del navegador, y su hash se guarda en PostgreSQL con vencimiento de ocho horas.

**Por cobrar:** selecciones individuales y aportaciones reservadas de cuentas divididas que aún estén vigentes. La tarjeta muestra mesa, productos/observaciones disponibles, importe, tiempo y método solicitado. Abrirla, elegir Efectivo/Yape/Tarjeta y confirmar recepción. Para efectivo se exige un importe suficiente y se calcula el vuelto con céntimos enteros. Yape y tarjeta indican expresamente **Simulado**; no se ejecutan cargos bancarios. La selección desaparece tras su confirmación o expiración; las respuestas inciertas se reintentan con la misma clave, sin pedir dinero de nuevo.

**Entregas:** únicamente pedidos con pago confirmado y estado `READY` de Order Service. Confirmar la entrega cambia a `DELIVERED` mediante el contrato del propietario; el seguimiento del cliente recibe el evento existente. Caja puede registrar entrega de consumo en mesa o para llevar. Los reintentos no incrementan otra vez la versión ni emiten otra transición.

**Mesas:** las diez mesas reales, capacidad, visita vigente, total, pagado, saldo y todos los métodos registrados. Las solicitudes individuales pendientes se suman una sola vez al consumo; las aportaciones compartidas ya están incluidas en la cuenta y no se vuelven a sumar. `DEMO_DIGITAL` se muestra como «Digital simulado»: nunca se inventa que fue Yape. Los pagos mixtos muestran, por ejemplo, «Yape + Efectivo».

Estados de presentación calculados, sin duplicar estados persistentes: Libre, Consumiendo (visita abierta sin consumo registrado), Pago pendiente, Pago parcial, Pagado y Listo para liberar (sin saldo y con todos los pedidos entregados). Las mesas inactivas indican Fuera de servicio. Una cancelación con dinero registrado o un pedido histórico sin pago verificable indica Revisar cuenta; no se inventan devoluciones. Cerrar/liberar la visita sigue siendo tarea del mozo con sus controles existentes.

**Boletas:** listado compacto por filas, búsqueda por serie/número, filtros de tipo/estado/fechas, páginas, vista de ticket, descarga y reimpresión PDF térmico de **80 mm**. Boletas es el filtro inicial; factura y precuenta siguen disponibles mediante el selector. El ticket incluye logo, fecha, mesa, identificador corto de pedido, cliente, productos, total y todos los métodos de pago. Muestra DNI/RUC/dirección solo cuando están registrados, sin inventar identidad fiscal ni impuestos. Conserva el aviso de demostración y el estado anulado. El PDF ajusta su altura al contenido y pagina consumos largos. A4 sigue disponible en los otros paneles/contratos. No se emiten/anulan documentos desde Caja ni se suman precuentas como ventas.

## Responsabilidades y seguridad

- **Order Service** sigue siendo la única fuente de verdad de Checkout, SharedPart, cuentas, precios históricos, pagos, comprobantes y estado de pedidos. Las nuevas rutas internas de caja requieren `CASHIER_ORDER_SERVICE_KEY` y un actor de sesión verificable enviado por Cashier Service; no son rutas públicas del Gateway.
- **Cashier Service**, NestJS/TypeScript estricto, tiene rol PostgreSQL y bases propias `saborfusion_cashier` / `saborfusion_cashier_test`. Guarda únicamente sesiones del personal, auditoría/reintentos operativos e inbox idempotente de eventos. No accede a tablas de otros servicios ni mantiene un segundo libro de pagos.
- **Gateway** verifica la contraseña de Caja mediante scrypt y canjea una clave técnica del servidor por una sesión limitada de caja. La clave técnica y el hash no llegan al frontend. Las sesiones de mozo/cocina/cliente no autorizan caja, ni una sesión de caja autoriza administración. Al entrar como Caja se revoca la cookie administrativa anterior del navegador.
- Una solicitud financiera conserva el mismo bloqueo PostgreSQL de visita/Checkout que utiliza el mozo. Order, OrderItem, pago y outbox se confirman en la transacción del propietario. Un cobro simultáneo desde mozo y caja produce un solo pago/pedido. También se vuelve a comprobar dentro del bloqueo si la selección se compartió mientras se intentaba cobrarla individualmente.
- Se conservan las funciones de cobro del mozo por compatibilidad; no existe un segundo camino financiero independiente. Las cuentas divididas requieren las reservas vigentes del flujo actual, sin apropiarse de aportaciones de otros clientes. Una selección compartida solo publica `order.created` al completar su pago.
- Los métodos finales de cobro individual se guardan en `Checkout.settledMethod`; las cuentas divididas conservan su método por aportación. El nuevo efectivo compartido puede conservar recibido/vuelto. Los registros históricos se mantienen con valores nulos donde no existía esa información; no se reconstruye ni inventa su método.

## Tiempo real y recuperación

Order Service añade invalidaciones `cashier.changed` a su outbox al crear/cancelar solicitudes, confirmar pagos o modificar cuentas compartidas. Cashier Service utiliza una **cola propia** `cashier.events`, enlazada a `saborfusion.orders` para `cashier.changed`, `order.created`, `order.ready` y `order.tracking.changed`. No compite con las colas de cocina o notificaciones.

El consumidor persiste `event_id` único en su inbox y confirma el mensaje después del commit. Reintenta fallos de persistencia tres veces mediante `cashier.retry` con TTL y lleva mensajes inválidos/fallos agotados a `cashier.dead`. Los avisos Socket.IO van exclusivamente a la sala de personal autenticado de caja. La desconexión por cierre de sesión revoca también su socket.

Los eventos solo invalidan la vista: no aplican importes ni estados desde el mensaje. El cliente consulta una fotografía nueva a los servicios propietarios, agrupa solicitudes simultáneas e ignora posiciones repetidas/anteriores. Hay sincronización inicial, tras reconexión y cada diez segundos. Los cambios de apertura/cierre de visitas y documentos que aún no publican invalidación propia se recuperan con esa lectura periódica. Si falla la sincronización, el socket o RabbitMQ, se conserva la última lectura y se pausan las escrituras. El sonido es opcional y requiere activación manual.

## Endpoints

| Método | Ruta en Gateway | Uso |
| --- | --- | --- |
| POST | `/api/personal/login` | Seleccionar `CASHIER` y contraseña propia. |
| DELETE | `/api/cashier/auth/session` | Revocar sesión y socket. |
| GET | `/api/cashier/snapshot` | Mesas y visitas vigentes, cuentas, pendientes y pedidos. |
| POST | `/api/cashier/checkouts/:id/settle` | Confirmar selección individual. |
| POST | `/api/cashier/parts/:id/settle` | Confirmar aporte reservado. |
| POST | `/api/cashier/orders/:id/deliver` | Confirmar entrega de pedido pagado y listo. |
| GET | `/api/cashier/documents` | Consultar comprobantes con filtros/páginas. |
| GET | `/api/cashier/documents/:id` | Detalle del documento existente. |
| GET | `/api/cashier/documents/:id/pdf?format=A4` | PDF autorizado; también `80MM`. |

Todas las rutas de caja requieren `Authorization: Bearer <sesión privada>`; las escrituras exigen `Idempotency-Key` UUID. El JSON de cobro contiene únicamente `method: CASH|YAPE|CARD` y, para efectivo, `receivedCents` entero. El navegador no envía precios, totales autoritativos ni credenciales de clientes.

WebSocket: `/cashier/socket.io`, autenticado con la sesión de caja. Health privado de desarrollo: `http://127.0.0.1:3006/health`.

## Instalación reproducible y red privada

```powershell
npm.cmd install
node infrastructure/init-env.cjs
npm.cmd run cashier:provision
npm.cmd run cashier:migrate
npm.cmd run order:migrate
docker compose build cashier-service order-service
docker compose up -d --no-deps --no-build --wait --wait-timeout 180 order-service api-gateway
docker compose up -d --no-build --wait --wait-timeout 180 cashier-service
npm.cmd run personal:claves
# Elegir 5 — Caja.
npm.cmd run dev:web
```

`cashier-db-init` verifica/provisiona la base exclusiva idempotentemente y el servicio aplica sus migraciones versionadas. No elimina datos ni volúmenes. Order Service recibe una migración aditiva para métodos finales y recibido/vuelto compartido. Si el Gateway se instala desde cero, construir también su imagen; en el entorno actual su código utiliza el montaje de desarrollo existente.

Para tablet: `http://IP_DE_LA_PC:5173/personal`, Vite con `DEV_HOST=0.0.0.0` y ese origen exacto registrado en `ADMIN_ALLOWED_ORIGINS` y `CASHIER_ALLOWED_ORIGINS`. Aplicar las variables solo al Gateway/Cashier afectados. El frontend usa su proxy HTTP y WebSocket, sin claves en variables VITE, túneles o cambios del firewall. No usar localhost desde otro dispositivo. Un futuro despliegue necesita HTTPS.

## Comprobaciones reproducibles

```powershell
npm.cmd run test:web
npm.cmd run test --workspace @saborfusion/api-gateway
npm.cmd run test --workspace @saborfusion/order-service
node infrastructure/order-db.cjs test
npm.cmd run test:cashier
npm.cmd run test:cashier:integration
node --test infrastructure/test/personal-passwords.test.cjs
npm.cmd run test:personal:browser
npm.cmd run test:cashier:e2e
npm.cmd run build:web
docker compose config --quiet
docker compose ps
```

El E2E financiero utiliza **bases `_test` exclusivas**, un Gateway/Cashier/Order temporales y un exchange RabbitMQ privado con colas exclusivas. Ejecuta el panel React real, compite con una confirmación de mozo, comprueba un pago/un pedido y vuelto exacto, avanza estados mediante el contrato HTTP de cocina de Order Service, confirma entrega desde Caja, emite una boleta de prueba y descarga su PDF desde el panel. Menu/Table se representan mediante contratos HTTP controlados para no abrir visitas ni crear productos reales. No es una prueba de la pantalla o la persistencia del Kitchen Service real. Las capturas están en `.cache/cashier-e2e/`.

El recorrido de personal también comprueba los cuatro roles contra los servicios Docker reales, escritorio y celular, con contraseña temporal únicamente en el Gateway de prueba. Lee las mesas/documentos y comprueba sockets; no cobra ni modifica pedidos reales. Las pruebas no cambian contraseñas del restaurante ni regeneran los QR revocados.

## Límites actuales

Pagos digitales y comprobantes siguen siendo de demostración. Las claves son compartidas por rol; faltan cuentas individuales, turnos/arquesos, cierres contables y revocación global de sesiones al cambiar una contraseña. No se implementan devoluciones, conciliación bancaria, facturación fiscal o IA. Las auditorías de Caja conservan el resultado operativo para reintentar, pero los importes y documentos consultados siempre proceden de Order Service.

## Resultado de verificación — 30/11/2026

| Componente | Resultado |
| --- | --- |
| Frontend | 118 pruebas aprobadas; compilación correcta. |
| Gateway | 56 pruebas aprobadas; compilación correcta. |
| Order Service | 5 unitarias + 65 de integración PostgreSQL aprobadas. Las tres pruebas de caja se verificaron también por separado, incluyendo retiro para llevar. |
| Cashier Service | 4 unitarias + 4 de integración PostgreSQL/RabbitMQ aprobadas; compilación correcta. |
| Configurador de claves | 2 pruebas aprobadas; conserva variables y no guarda ni imprime contraseña plana. |
| Navegador de la carta | 2 pruebas aprobadas: escritorio y celular. |
| Acceso del personal real | Los cuatro roles se abrieron y cerraron en escritorio y celular contra Docker; caja recuperó las diez mesas y conectó su socket. |
| E2E financiero de caja | Aprobado en bases `_test` y exchange aislado: confirmación simultánea mozo/caja, un pedido/un pago, vuelto de S/ 9.99, READY por contrato HTTP, entrega, búsqueda/detalle y descarga PDF de boleta. |
| Docker | Compose válido; los diez contenedores de aplicación/infraestructura ejecutándose y saludables. |

Son **254 casos unitarios/de integración**, además de los recorridos de navegador indicados; las repeticiones de pruebas no se suman como casos nuevos. Una regresión detectó una carrera en el efecto de desplazamiento de paginación; se corrigió para esperar la página solicitada y las pruebas del menú volvieron a pasar. No se modificó su diseño.

Se reconstruyeron únicamente Cashier Service y Order Service; Gateway utiliza su montaje de desarrollo y recibió las variables nuevas. Las bases de caja se provisionaron con usuario propio y se aplicó una migración aditiva en Order Service. No se eliminaron volúmenes, pedidos, fotografías, comprobantes ni QR. La contraseña de Caja continúa pendiente de elección por el propietario; el acceso rechaza entrar hasta configurarla.

Archivos principales creados/modificados: `services/cashier-service/`, `services/order-service/src/cashier.controller.ts`, `cashier-event.ts`, Checkout/Accounts/Billing y su esquema/migración; `apps/api-gateway/src/staff/cashier.controller.ts` y acceso personal; `apps/web-client/src/cashier/`, selector/rutas/proxy; `infrastructure/cashier-db.cjs`, `cashier-migrate.cjs`, `cashier-e2e.cjs`, configurador y pruebas; Compose, Dockerfiles de componentes afectados, workspaces/lockfile, ejemplos de entorno, README y esta guía.

## Rediseño y limpieza de demostración

A solicitud del propietario se eliminaron seis de las siete boletas de demostración y se conservó la más reciente emitida, `DEMO-BOLETA-00000007`. Antes de eliminarlas se guardó un respaldo JSON completo de los documentos y sus vínculos/auditorías en `backups/boletas-2026-11-30T07-29-46-741Z.json`, excluido de Git y Docker. Se conservaron la factura anulada, las dos precuentas, los pedidos, pagos, aportaciones y secuencias de numeración. Los documentos retirados ya no están disponibles por sus antiguas URLs; el respaldo permite su revisión/restauración si se solicita.

El mantenimiento explícito está en `infrastructure/cleanup-demo-boletas.cjs`: sin `--apply` solo muestra una vista previa. No se ejecuta automáticamente al iniciar el sistema y solo admite snapshots marcados como demostración. No elimina pagos ni pedidos y no reinicia contadores.

Archivos de este ajuste: `apps/web-client/src/cashier/cashier-panel.tsx`, `styles.css`, `cash-ticket.tsx` y pruebas; `services/order-service/src/billing/compact-ticket.ts`, `pdf.service.ts`, logo original copiado a `assets/logo-sabor.jpg` y pruebas PDF; E2E de caja y mantenimiento documentado. Se verificaron 12 pruebas de caja/ticket/reconexión, 66 de integración de Order Service, las diez pruebas de comprobantes con la versión final del logo/PDF y el E2E financiero con vista de DNI y descarga térmica. Los cuatro accesos se comprobaron en escritorio/celular contra Docker. Solo se reconstruyó Order Service para activar el nuevo renderer; no se ejecutó ninguna migración ni se alteraron precios o QR.
