# Table Service: mesas, sesiones y QR

El QR identifica la mesa. `resolve` conserva su contrato de lectura con `orderingEnabled:false`; un segundo endpoint vincula una credencial privada de cliente a la visita abierta por el mozo. Esa credencial permite revisar selecciones y pagar antes de crear pedidos. El panel actual es el [panel único del mozo](staff-service.md). Ver [QR y pagos](qr-payments.md).

## Inicio

```powershell
Set-Location D:\saborfusion-restaurant
npm.cmd ci
node infrastructure/init-env.cjs
docker compose config --quiet
docker compose up -d --build --wait --wait-timeout 180 table-service
docker compose up -d --build --no-deps --wait --wait-timeout 180 api-gateway
docker compose exec -T table-service npm run db:seed --workspace @saborfusion/table-service
```

Table Service usa NestJS 11, TypeScript estricto y Prisma 7.10.1. `table-db-init` crea solo su usuario sin privilegios administrativos y las bases exclusivas `saborfusion_table` y `saborfusion_table_test`; termina con código 0. El servicio aplica `prisma migrate deploy` antes de arrancar. Gateway utiliza HTTP interno, sin acceso directo a tablas. Se conservan los contenedores de Menu Service, PostgreSQL, Redis y RabbitMQ y todos los volúmenes. No usar `down -v` ni reset de migraciones.

## Variables

| Variable | Uso |
| --- | --- |
| `TABLE_PORT` | 3002, publicado solo en loopback |
| `TABLE_DB_HOST`, `TABLE_DB_PORT` | Host/puerto local; Compose usa `postgres:5432` |
| `TABLE_DB_USER`, `TABLE_DB_PASSWORD` | Credenciales exclusivas |
| `TABLE_DB_NAME`, `TABLE_TEST_DB_NAME` | Bases distintas de menú y del sistema |
| `TABLE_DATABASE_URL` | Sustitución opcional para CLI/runtime local |
| `TABLE_ADMIN_ENABLED` | false por defecto; administración deshabilitada devuelve 404 |
| `TABLE_ADMIN_API_KEY` | Bearer aleatorio de al menos 32 caracteres |
| `TABLE_PUBLIC_MENU_URL` | URL absoluta de carta, sin credenciales, query ni fragmento; local: `http://127.0.0.1:5173/` |
| `DINING_SESSION_TTL_MINUTES` | 120 por defecto; entre 1 y 720 |
| `TABLE_SERVICE_URL` | Gateway: `http://table-service:3002` en Compose |
| `TABLE_HTTP_TIMEOUT_MS` | 5000 por defecto |

El generador incorpora variables y secretos nuevos sin reemplazar valores existentes. Para esta verificación se habilitó administración local con clave generada; la plantilla permanece deshabilitada. En otra instalación, editar `TABLE_ADMIN_ENABLED=true` únicamente en `.env` y ejecutar `docker compose up -d --no-deps table-service`. Nunca copiar secretos al frontend ni incluirlos en QR. El Gateway reenvía el Bearer y Table Service lo verifica con comparación constante de hashes. Sin credenciales devuelve 401.

## Seed y administración

| Mesas | Capacidad |
| --- | --- |
| 01–07 | 4 personas |
| 08–10 | 8 personas, familiares |

El seed usa el número como clave y `upsert` con actualización vacía: no duplica ni sobrescribe capacidad, estado, QR ni mesas previas. Genera UUID con `crypto.randomUUID()`.

Abrir **http://127.0.0.1:5173/mozo** con `STAFF_ACCESS_KEY`: permite abrir visitas indicando personas, consultar pedidos, entregar y cerrar visitas sin pendientes. `/admin/tables` conduce a ese mismo panel. Las operaciones de creación/configuración de mesas y QR quedan disponibles solo mediante la API técnica administrativa con `TABLE_ADMIN_API_KEY`; ya no hay formulario administrativo en el navegador.

`DiningSession.guestCount` es nullable para preservar sesiones anteriores. La migración `202611290001_session_guests` añade el campo y una restricción SQL de 1 a 30 personas. La apertura del mozo valida además la capacidad real bajo bloqueo de fila. Las rutas internas de escritura usan `TABLE_WAITER_SERVICE_KEY`, distinta de la clave de lectura `TABLE_STAFF_SERVICE_KEY`.

`Table` guarda id, número, capacidad, estado `AVAILABLE/OCCUPIED/OUT_OF_SERVICE`, activo, hash QR y fechas. `DiningSession` guarda id, mesa, estado `OPEN/CLOSED/EXPIRED`, apertura, cierre y vencimiento. El índice SQL parcial impide más de una sesión abierta por mesa. Las operaciones usan transacción y bloqueo de la fila de mesa para evitar carreras. Preservar ese índice en futuras migraciones.

Desactivar una mesa cierra su sesión. Cambiar su número por API revoca su QR. Revocar o reemplazar QR cierra la sesión abierta. Un cierre repetido no afecta sesiones posteriores. `OCCUPIED` solo lo determina una sesión.

La expiración se persiste al consultar la mesa, resolver QR o realizar operaciones administrativas; no depende del reloj del navegador. No hay proceso en segundo plano: una fila sin acceso se actualiza en la siguiente consulta. El frontend revalida cada 30 segundos y al recuperar foco.

## Archivos QR

Se generan 32 bytes criptográficos (256 bits), revocables. PostgreSQL conserva únicamente SHA-256. El token original solo se entrega al emitir el QR. No puede recuperarse desde el hash: generar nuevamente es una rotación, no una reimpresión.

PNG y PDF llevan Saborfusión Restaurant y número de mesa, Playfair Display/DM Sans y la paleta del proyecto. El QR conserva margen y corrección de errores M; el PDF es A5. Las pruebas decodifican el PNG y comprueban la URL.

```powershell
node infrastructure/export-table-qrs.cjs
```

Exporta las mesas 01–10 sin QR en `qr-exports/mesa-01.png`, `mesa-01.pdf`, etc. `index.json` conserva las URLs. Omite mesas con QR sin reemplazarlas. La carpeta se excluye de Git y Docker. Desde el panel descargar ambos archivos antes de cerrar; al rotar, las copias anteriores dejan de ser válidas.

Si conservas el índice con los tokens originales, puedes reimprimir sin revocarlos:

```powershell
npm.cmd run build --workspace @saborfusion/table-service
node infrastructure/reprint-table-qrs.cjs
```

Las URLs tienen formato `http://127.0.0.1:5173/#qr=<token>`. El fragmento no se transmite en la URL HTTP ni en el referer. Solo se envía en el cuerpo de resolución. No registrar cuerpos de esa ruta ni Authorization en futuros proxies. Respuestas `no-store`, documento `no-referrer`. Los enlaces internos conservan el QR y el carrito no persiste tokens o IDs de sesión.

**Teléfonos:** localhost/127.0.0.1 pertenece al dispositivo que abre el enlace. Para escanear en otro dispositivo, configurar `TABLE_PUBLIC_MENU_URL` con un dominio HTTPS o dirección alcanzable y servir el frontend, por ejemplo con `npm.cmd run dev --workspace @saborfusion/web-client -- --host 0.0.0.0`. Aplicar la URL mediante `docker compose up -d --no-deps table-service` y reemplazar QR en el panel. Comprobar conectividad antes de imprimir. No se modifican firewall, Windows, WSL ni Docker globales; no se verifica un teléfono físico.

## Endpoints

| Gateway | Función |
| --- | --- |
| `POST /api/tables/resolve` | Token QR, consulta mínima; no abre sesiones |
| `GET/POST /api/admin/tables` | Bearer: listar/crear |
| `GET/PATCH /api/admin/tables/:id` | Bearer: consultar/editar |
| `POST/DELETE /api/admin/tables/:id/qr` | Bearer: emitir/revocar |
| `POST /api/admin/tables/:id/sessions` | Bearer: abrir |
| `POST /api/admin/tables/:id/sessions/:sessionId/close` | Bearer: cerrar sesión de esa mesa |

Internamente resolución usa `/public/qr/resolve`; administración conserva el path sin `/api`. `GET http://127.0.0.1:3002/health` comprueba la base exclusiva.

El DTO público solo admite `{ "token": "..." }`. Formato incorrecto: 400. QR desconocido/revocado, mesa inactiva o fuera de servicio: el mismo 404. No hay búsqueda pública por número.

La respuesta válida contiene únicamente número/etiqueta/capacidad, estado de sesión, vencimiento si está abierta, modalidad `dine-in` y `orderingEnabled:false`. No expone hashes, IDs de sesión, historial ni credenciales. Una sesión cerrada/expirada permite explorar y no se reabre al escanear. Sin QR la carta funciona normalmente.

## Autorización de pedidos

Un QR estático **no demuestra presencia física**, identidad ni derecho a ordenar. Una fotografía de un QR válido permite consultar esa identificación pública. Los parámetros `table`, `tableId` y `sessionId` no conceden control: no se usan para resolver y el DTO rechaza campos extra. Los IDs no son credenciales y el token QR tampoco sirve como Bearer administrativo.

Las credenciales de cliente se vinculan a una visita abierta, con hash, vencimiento, revocación y modalidad. El flujo QR usa `POST /api/tables/customer-session`, con `{qrToken,clientToken}` generado por Web Crypto; Table valida QR vigente, mesa activa y visita abierta. Repetir con la misma credencial conserva el cliente. `sourceQrHash` invalida ese acceso al revocar/reemplazar el QR. El mecanismo técnico administrativo anterior se conserva para acceso asistido. Order verifica acceso por HTTP interno con TABLE_ORDER_SERVICE_KEY, incluyendo validación por grantId antes de registrar efectivo. Para crear exige OPEN y mesa activa; para leer permite sesión cerrada mientras la credencial siga vigente. No se comparten tablas entre bases. El QR copiado no acredita presencia física: ver los controles pendientes en la guía de pagos.

## Verificación

```powershell
npm.cmd run test --workspace @saborfusion/table-service
npm.cmd run test:table:integration
npm.cmd run test --workspace @saborfusion/api-gateway
npm.cmd run test:web
npm.cmd run build:web
node infrastructure/verify-tables.cjs
npm.cmd run test:web:browser
docker compose ps -a
```

Integración usa la base `_test`, crea fixtures propios y los limpia sin truncar datos ajenos. Comprueba QR inválido/revocado, mesa inactiva, sesión cerrada/expirada, pertenencia de sesión a mesa, concurrencia, capacidades y seed. La verificación real decodifica diez PNG, comprueba PDF/URLs y abre/cierra una sesión en mesa 01 solo si no tiene otra abierta.

Las pruebas de navegador necesitan `qr-exports/index.json` y al menos un QR vigente. Descubren uno válido sin cambiar QR ni sesiones existentes. No incluyen la clave administrativa en trazas; el panel se prueba con clave ficticia.
