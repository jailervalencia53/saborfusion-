# Cocina: servicio y pantalla del pase

Kitchen Service usa NestJS, TypeScript estricto y Prisma 7. Su rol PostgreSQL `kitchen_service` solo accede a `saborfusion_kitchen`; integración usa `saborfusion_kitchen_test`. Menu Service y Table Service no se modifican. Order Service conserva la autoridad sobre estados y agrega una versión entera por pedido mediante migración aditiva.

## Iniciar en PowerShell

Desde una instalación con PostgreSQL y RabbitMQ saludables:

```powershell
Set-Location D:\saborfusion-restaurant
node infrastructure/init-env.cjs
npm.cmd ci
docker compose config --quiet
docker compose build kitchen-service kitchen-db-init order-service api-gateway
docker compose up -d --no-deps kitchen-db-init
docker compose wait kitchen-db-init
docker compose up -d --no-deps --wait --wait-timeout 180 order-service api-gateway kitchen-service
npm.cmd run dev:kitchen
```

El inicializador debe terminar con código 0. Solo crea el rol y bases ausentes y verifica permisos; no borra datos existentes. Order y Kitchen aplican sus migraciones al arrancar. No se necesita reconstruir PostgreSQL, Redis, RabbitMQ, Menu Service, Table Service ni la carta.

Abrir **http://127.0.0.1:5174** e introducir `KITCHEN_STAFF_ACCESS_KEY` del `.env` local en **Clave de acceso del personal**. No usar la clave de mesas ni un código de cliente. La clave no forma parte del bundle, URLs o almacenamiento del navegador. Para terminar Vite, usar **Ctrl + C** en esa terminal. Cerrar el navegador no detiene el servidor. No iniciar una segunda copia en el mismo puerto.

La pantalla muestra pedidos por estado, mesa, identificador, productos, cantidades, observaciones y minutos desde su creación. El tiempo es antigüedad, no una promesa de entrega. Las tarjetas tienen botones **Iniciar preparación** y **Marcar como listo**; las acciones se bloquean si no hay conexión Socket.IO o no se pudo verificar Order Service. El filtro permite concentrarse en una etapa. **Sonido apagado** es el estado inicial; activarlo con el botón habilita Web Audio mediante interacción explícita. Las alertas visuales funcionan sin audio y se respeta movimiento reducido.

El pase retira los tickets cuando el pedido pasa a DELIVERED o CANCELLED. En consumo en mesa también los retira cuando la sesión exacta deja de estar abierta, aunque se abra otra sesión para la misma mesa. Kitchen verifica las sesiones con el endpoint interno de solo lectura de Table Service en cada sincronización. Cerrar la mesa conserva el estado y el historial de pedidos. Los pedidos para llevar siguen el estado de Order Service. No se implementa pantalla de mozos ni entrega desde cocina.

## Contratos de acceso y API

| Endpoint en Gateway | Autorización y comportamiento |
| --- | --- |
| `POST /api/kitchen/auth/session` | `{ "key": "CLAVE_DEL_PERSONAL" }`; entrega token opaco temporal, rol kitchen y vencimiento |
| `DELETE /api/kitchen/auth/session` | Bearer de sesión; revoca acceso y desconecta sus sockets |
| `GET /api/kitchen/tickets` | Bearer; sincroniza contra Order y devuelve tickets activos, disponibilidad del origen y RabbitMQ, última sincronización |
| `POST /api/kitchen/tickets/:id/start` | Bearer; `{ "expectedVersion": 0 }`, inicia preparación |
| `POST /api/kitchen/tickets/:id/ready` | Bearer; versión vigente, marca listo |
| `GET http://127.0.0.1:3004/health` | Salud de PostgreSQL; incluye estado de conexión del consumidor y de Order |

En Kitchen los paths HTTP son los mismos sin `/api`. Gateway no agrega claves ni publica los endpoints internos de Order. Las respuestas con credenciales o tickets usan `Cache-Control: no-store`. Los DTO rechazan campos adicionales, versiones inválidas y UUID malformados. No hay rutas de escritura de cocina sin autorización de personal.

Socket.IO utiliza path **`/kitchen/socket.io`**, transporte WebSocket y credencial en `auth: { token }`, nunca en query. Solo sockets con sesión de rol kitchen y origen permitido reciben `kitchen.changed: { orderId, version }`. El evento es una notificación de invalidación: los datos se recuperan por HTTP autenticado. No hay comandos de escritura por socket. Una conexión no autenticada no entra en las salas de personal. Al cerrar acceso o expirar se desconectan las sesiones correspondientes.

La aplicación obtiene un snapshot inicial al acceder y vuelve a solicitarlo tras cada conexión/reconexión, cambio notificado, retorno a la pestaña o **Sincronizar**. Además consulta cada 15 segundos para reparar notificaciones perdidas. Los cambios simultáneos durante una consulta provocan una nueva consulta; las respuestas no se acumulan en paralelo. La pérdida y recuperación de red del navegador desconecta y conecta explícitamente el socket.

## Coordinación de estados

`ORDER_KITCHEN_SERVICE_KEY` es una credencial interna distinta de todas las claves de personal y de clientes. Solo Kitchen y Order la reciben. Order expone internamente:

- `GET /internal/kitchen/orders?after=UUID`: páginas de 100, con cursor estable por ID; incluye estados terminales para reparar tickets antiguos.
- `GET /internal/kitchen/orders/:id`: snapshot vigente del pedido.
- `PATCH /internal/kitchen/orders/:id/status`: `{status:"PREPARING"|"READY",expectedVersion:entero}`.

Order bloquea la fila y compara versión y transición en una transacción. Iniciar preparación autoriza y acepta PENDING → PREPARING atómicamente; también permite ACCEPTED → PREPARING. Marcar listo exige PREPARING → READY. Esta aceptación es una capacidad explícita del contrato interno de cocina; no se reutiliza una clave administrativa de manager en el navegador. Repetir un comando cuyo estado ya se alcanzó devuelve el estado actual sin incrementar versión. Una versión obsoleta u otra transición devuelve 409 con el snapshot actual solo al servicio autenticado. No se reviven pedidos CANCELLED ni DELIVERED.

Kitchen confirma el cambio en Order primero y después actualiza su proyección. Se preserva `orderStatus` y `orderVersion`; solo snapshots con una versión superior actualizan un ticket. PENDING/ACCEPTED se muestran como PENDING, PREPARING y READY se muestran como tales. CANCELLED y DELIVERED desactivan el ticket y no aparecen en el pase activo.

No se afirma atomicidad entre las dos bases: si Order confirma y luego falla Kitchen, el estado autoritativo ya cambió. La interfaz muestra resultado sin confirmar y vuelve a sincronizar; el proceso periódico lo repara. Un timeout requiere sincronizar/reintentar, nunca revertir Order. El control de versión impide que un evento antiguo o una respuesta de sincronización tardía regrese un ticket a un estado previo. El servicio reconcilia por HTTP cada `KITCHEN_SYNC_INTERVAL_MS` (10 segundos por defecto), incluso si no hay pantallas abiertas.

## RabbitMQ, persistencia y recuperación

Se conserva el exchange tópico durable `saborfusion.orders`, routing key y cola existentes `order.created`. No se eliminan colas ni se cambian sus argumentos; los cuatro mensajes publicados en la fase anterior pueden consumirse directamente. Cada evento v1 contiene UUID de evento, fecha y snapshot de pedido; se admiten los eventos antiguos sin versión de agregado. Kitchen consulta el snapshot vigente en Order antes de persistir para respetar cambios ocurridos mientras el mensaje estaba en cola.

`KitchenTicket.id` es el identificador de Order y es único. Conserva mesa, modalidad, notas generales, productos/observaciones/cantidades, hora original, estado y versión. `InboxEvent.id` es el UUID de evento procesado. La inserción del ticket y del inbox es transaccional. Un mismo evento redeliverado se reconoce por inbox; dos eventos con distintos IDs del mismo pedido tampoco crean dos tickets. El ACK se envía solo después del commit.

Fallos transitorios se transfieren, después de una pausa configurable, a la cola durable `kitchen.order.created.retry` con contador persistido en encabezado. Se realizan como máximo `KITCHEN_MAX_RETRIES` reintentos por rama de entrega (3 por defecto; pausa 2 segundos). Contratos inválidos, referencias inexistentes, colisiones de identidad o agotamiento de intentos pasan a la cola durable **`kitchen.order.created.dead`**, mediante exchange directo `kitchen.order.created.dead-exchange`. Ambas transferencias publican mensajes persistentes, obligan enrutamiento y esperan publisher confirm **antes de confirmar el original**. Si falla la transferencia, se cierra la conexión para que RabbitMQ redelivere el original no confirmado.

Se usa transferencia explícita confirmada a la DLQ para conservar la cola de origen existente y evitar depender de un traslado sin confirmación entre colas clásicas. Una caída entre confirm y ACK puede duplicar la entrega; inbox y ticket único resuelven ese caso. No se promete exactamente una entrega ni un límite global de duplicados ante caídas repetidas del broker/proceso. Los fallos definitivos quedan visibles en la DLQ; no se descartan ni se reproducen automáticamente. Después de corregir la causa, un operador autenticado del broker puede republicar el evento conservando su `eventId`. No borrar ni vaciar colas para resolver errores.

Si se pierde el mensaje o la cola ya fue consumida antes de iniciar Kitchen, la sincronización HTTP reconstruye tickets desde Order sin reactivar pedidos terminales. El listado es paginado en el origen; el pase devuelve todos los tickets activos. Para volúmenes históricos mayores convendrá sustituir el recorrido completo periódico por sincronización incremental y retención del inbox con una política explícita; esta fase conserva el historial.

Referencias: [confirmaciones RabbitMQ](https://www.rabbitmq.com/docs/confirms), [dead lettering](https://www.rabbitmq.com/docs/dlx), [autenticación Socket.IO](https://socket.io/docs/v4/middlewares/) y [garantías de entrega Socket.IO](https://socket.io/docs/v4/delivery-guarantees/).

## Acceso desde otra computadora o tablet

`localhost` y `127.0.0.1` en una tablet señalan la tablet. Hay que usar la IPv4 o DNS **del equipo Windows donde corre el proyecto**. Ambos equipos deben estar en la misma red y tener conectividad al puerto de desarrollo 5174.

1. En Windows ejecutar `ipconfig` y localizar la IPv4 de Wi-Fi/Ethernet de la red privada. Ejemplo: `192.168.1.50`; sustituir por la dirección real, no la dirección de Docker/WSL ni de un adaptador virtual.
2. Editar solo el `.env` del proyecto y agregar ese origen exacto:

```dotenv
KITCHEN_ALLOWED_ORIGINS=http://127.0.0.1:5174,http://localhost:5174,http://192.168.1.50:5174
```

3. Aplicar esa configuración solo a Kitchen y arrancar Vite escuchando en la red:

```powershell
docker compose up -d --no-deps --wait --wait-timeout 90 kitchen-service
npm.cmd run dev:kitchen -- --host 0.0.0.0
```

4. En la tablet abrir **`http://192.168.1.50:5174`** e introducir la clave de cocina. El proxy de Vite enruta HTTP al Gateway y WebSocket a Kitchen dentro del equipo Windows. No hace falta publicar PostgreSQL, RabbitMQ, Gateway ni Kitchen en interfaces externas. La carta puede seguir ejecutándose separadamente en 5173.

El proyecto no cambia reglas globales de Firewall, WSL o Docker Desktop. Si la red impide llegar a 5174, su administrador debe habilitar la conectividad correspondiente en la red privada; no basta con cambiar una URL. Si cambia la IPv4, actualizar el origen permitido y la URL. Vite es un servidor de desarrollo: para uso habitual configurar un servidor/proxy HTTPS con el mismo esquema de rutas y un origen exacto autorizado. HTTP en LAN transmite credenciales sin cifrado y debe limitarse al desarrollo en una red confiable. No publicar este servidor de desarrollo en Internet.

## Autenticación temporal y sustitución futura

`init-env.cjs` genera las claves vacías con aleatoriedad criptográfica sin sustituir valores existentes. La clave de acceso de cocina se verifica con comparación constante y emite tokens opacos de 256 bits. Se guardan sus hashes en memoria del servicio, con TTL configurable de hasta 12 horas, capacidad acotada y límite de intentos de acceso por IP. El frontend solo los conserva en memoria y se identifica de nuevo al recargar. La clave permanente solo se usa al acceder; no es un token de socket ni un Bearer válido para mutaciones.

Cerrar acceso revoca el token y desconecta los sockets de esa sesión. Reiniciar Kitchen invalida todas las sesiones en memoria y exige entrar de nuevo; los tickets permanecen en PostgreSQL. Para rotar la clave de personal editar el `.env` local y recrear únicamente Kitchen. No hay usuarios individuales ni auditoría de identidad por cocinero en esta etapa. Sustituir este intercambio por Auth Service con identidades de personal, roles, revocación central, sesiones verificables compartidas, HTTPS y auditoría antes de despliegue operativo. El mapa de sesiones y las notificaciones actuales están diseñados para **una instancia** de Kitchen; varias réplicas requerirán sesiones/limitación compartidas y un adaptador Socket.IO.

## Pruebas y verificación manual

```powershell
npm.cmd run build --workspace @saborfusion/kitchen-service
npm.cmd run build --workspace @saborfusion/order-service
npm.cmd run build --workspace @saborfusion/api-gateway
npm.cmd run build:kitchen
npm.cmd run test --workspace @saborfusion/kitchen-service
npm.cmd run test:kitchen:integration
npm.cmd run test --workspace @saborfusion/order-service
npm.cmd run test:order:integration
npm.cmd run test --workspace @saborfusion/api-gateway
npm.cmd run test:kitchen:web
npm.cmd run test:kitchen:browser
```

La integración de Kitchen utiliza PostgreSQL `_test`, un servidor HTTP de contratos controlado y RabbitMQ real con exchange/colas de nombres aleatorios exclusivos. Prueba deduplicación, rollback de ticket/inbox, reintentos/DLQ, cierre/reconexión del consumidor, autenticación y revocación de Socket.IO, sincronización y estados. No reinicia el broker ni consume la cola real durante esas pruebas. Limpia únicamente fixtures y colas creados por esa ejecución en el entorno de pruebas.

El E2E de Edge usa todos los servicios y la carta reales: verifica los cuatro pedidos originales sin tocarlos, crea pedidos nuevos desde el carrito, los recibe en el pase, inicia preparación, corta la red del navegador y cambia a READY desde otra sesión autenticada. Al reconectar recupera READY y comprueba ambas bases. Se ejecuta en monitor y tablet emulada. **Crea pedidos de demostración persistentes y los deja READY**; los cuatro originales conservan su estado. No borrar esos pedidos para repetir pruebas. Las trazas y capturas automáticas con credenciales están deshabilitadas; solo se guardan capturas explícitas del pase ya autenticado y sin credenciales.

Comprobaciones de solo lectura:

```powershell
node infrastructure/verify-kitchen.cjs existing
node infrastructure/verify-kitchen.cjs UUID_DEL_PEDIDO
Invoke-RestMethod http://127.0.0.1:3004/health
docker compose ps -a
```

`existing` usa los cuatro IDs históricos de `.cache/orders-verification.json`. El verificador abre conexiones separadas con cada rol propietario, compara estados/versiones y comprueba un solo ticket y eventos en inbox; no es acceso cruzado del servicio a tablas ajenas. Guarda resultados sin credenciales en `.cache/kitchen-existing-verification.json` y `.cache/kitchen-latest-verification.json`.

Para operar manualmente, iniciar la carta con `npm.cmd run dev:web` en otra terminal y abrir la visita desde `/mozo`. El cliente abre el QR vigente sin introducir códigos, revisa su selección y confirma pago digital simulado o efectivo con el mozo. Cocina recibe el pedido después de confirmar ese pago. Iniciar preparación y marcar lista; copiar el UUID completo desde **Identificador completo** y ejecutar el verificador. Ver [QR y pagos de demostración](qr-payments.md). El acceso asistido técnico anterior se conserva para las pruebas de cocina.
