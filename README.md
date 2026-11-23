# Saborfusión Restaurant

Monorepo con carta digital React, API Gateway, Menu Service, Table Service, Order Service y Kitchen Service en NestJS y TypeScript estricto. El frontend consulta categorías y productos a través del Gateway, que se comunica con Menu Service mediante HTTP interno.

## Requisitos

- Windows 11 y PowerShell.
- Node.js 22.12 o superior compatible con Prisma 7 y npm 10 o superior.
- Docker Desktop iniciado, con motor Linux y Docker Compose v2 o superior. WSL 2 puede utilizarse como backend de Docker Desktop.
- Puertos locales 3000, 3001, 3002, 3003, 3004, 5173, 5174, 15432, 6379, 5672 y 15672 disponibles, o puertos alternativos definidos en `.env`.

Los comandos siguientes se ejecutan en PowerShell. Se utiliza `npm.cmd` para evitar depender de la política de ejecución de `npm.ps1`. No es necesario cambiar configuraciones globales.

## Estructura

```text
apps/api-gateway/ API Gateway NestJS
apps/web-client/  Carta digital React, Vite, Tailwind CSS y shadcn/ui
apps/web-kitchen/ Pase de cocina React, responsive y autenticado
apps/web-staff/   Panel de mozos React y Socket.IO
services/menu-service/ Propietario del menú y sus migraciones Prisma
services/table-service/ Mesas, sesiones, QR y autorizaciones de clientes
services/order-service/ Pedidos, precios históricos e idempotencia/outbox
services/kitchen-service/ Tickets persistentes, RabbitMQ y Socket.IO
services/notification-service/ Avisos persistentes y sesiones de mozo
packages/         Futuros paquetes compartidos
infrastructure/   Provisionamiento y verificaciones de desarrollo
docs/             Contratos, seguridad y guías de verificación
compose.yaml      Servicios locales de desarrollo
tsconfig.base.json Opciones TypeScript compartidas
tsconfig.json     Solución TypeScript con referencias a los servicios
```

Los workspaces son `apps/*`, `services/*` y `packages/*`. El API Gateway está registrado en la solución raíz. Cada futuro workspace tendrá su propio `package.json` y `tsconfig.json`, extenderá la configuración base y se agregará a `references` en la solución raíz. Las aplicaciones React podrán especializar las opciones de módulos y JSX cuando se implementen.

## Preparar el entorno

```powershell
Set-Location D:\saborfusion-restaurant
node --version
npm.cmd --version
docker compose version
docker info
npm.cmd ci
```

Crear `.env` solo si todavía no existe:

```powershell
if (-not (Test-Path -LiteralPath .env)) {
    Copy-Item -LiteralPath .env.example -Destination .env
}
```

Completar `POSTGRES_PASSWORD`, `REDIS_PASSWORD` y `RABBITMQ_PASSWORD` con valores locales distintos. Este comando genera valores aleatorios hexadecimales solo para las contraseñas vacías y no los muestra en pantalla:

```powershell
node infrastructure/init-env.cjs
```

`.env.example` no incluye contraseñas. `.env` se ignora en Git. Compose rechaza contraseñas ausentes o vacías. Las credenciales de desarrollo se pasan como variables al contenedor y son visibles a quien tenga acceso al motor Docker; no deben reutilizarse en producción. Evitar compartir la salida de `docker compose config` sin `--quiet`, ya que incluye valores resueltos.

## Validar e iniciar

```powershell
docker compose config --quiet
docker compose up -d
docker compose ps
```

El primer arranque descarga las imágenes. Para esperar hasta que todos los healthchecks pasen:

```powershell
docker compose up -d --wait --wait-timeout 180
docker compose ps
```

Antes del primer arranque de Menu Service, ejecutar `node infrastructure/init-env.cjs` para incorporar variables nuevas y generar sus credenciales locales sin sustituir valores existentes. Para construir e iniciar todo usar `docker compose up -d --build --wait --wait-timeout 180`.

Los ocho servicios persistentes deben aparecer como `Up` y `healthy`. `menu-db-init`, `table-db-init`, `order-db-init` y `kitchen-db-init` terminan con código 0. No se eliminan datos ni volúmenes.

| Servicio | Imagen | Acceso desde Windows |
| --- | --- | --- |
| API Gateway | Construcción local, Node.js 22 | <http://localhost:3000/api/health> |
| Menu Service | Construcción local, Node.js 22 y Prisma 7 | <http://localhost:3001/health> |
| Table Service | Construcción local, Node.js 22 y Prisma 7 | <http://localhost:3002/health> |
| Order Service | Construcción local, Node.js 22 y Prisma 7 | <http://localhost:3003/health> |
| Kitchen Service | Construcción local, Node.js 22, Prisma 7 y Socket.IO | <http://localhost:3004/health> |
| PostgreSQL | `postgres:17.12-alpine3.23` | `127.0.0.1:15432` |
| Redis | `redis:8.10.3-alpine3.23` | `127.0.0.1:6379`, con contraseña |
| RabbitMQ AMQP | `rabbitmq:4.4.1-management-alpine` | `127.0.0.1:5672`, vhost `saborfusion` |
| RabbitMQ Management | Incluido en RabbitMQ | <http://127.0.0.1:15672> |

El usuario PostgreSQL y RabbitMQ predeterminado es `saborfusion_dev`; las contraseñas se consultan únicamente en el `.env` local. La base de datos es `saborfusion`. Los puertos publicados están limitados a la interfaz de loopback. Dentro de la red privada de Compose, los nombres DNS son `postgres`, `redis` y `rabbitmq`, con sus puertos internos habituales.

PostgreSQL, Redis y RabbitMQ utilizan etiquetas explícitas de imágenes oficiales. Referencias para revisar futuras actualizaciones: [PostgreSQL](https://github.com/docker-library/official-images/blob/master/library/postgres), [Redis](https://github.com/docker-library/official-images/blob/master/library/redis) y [RabbitMQ](https://github.com/docker-library/official-images/blob/master/library/rabbitmq). Las etiquetas pueden reconstruirse por sus mantenedores; un bloqueo binario exacto requeriría fijar también los digest.

## Detener conservando los datos

Detener contenedores y mantenerlos creados:

```powershell
docker compose stop
```

Retirar los contenedores y la red de este proyecto, conservando los volúmenes:

```powershell
docker compose down
```

Volver a iniciar con `docker compose up -d`. No usar `down -v`, `volume rm` ni comandos de limpieza de volúmenes si se desea conservar información.

PostgreSQL persiste en `postgres_data` montado en `/var/lib/postgresql/data`. Redis utiliza AOF y el volumen `redis_data`. RabbitMQ utiliza `rabbitmq_data` y un hostname estable. Los nombres reales tienen el prefijo del proyecto `saborfusion-dev`; cambiar `COMPOSE_PROJECT_NAME` selecciona otros recursos. Order Service declara exchange y cola durables y publica mensajes persistentes con confirmaciones.

Las credenciales iniciales de PostgreSQL y RabbitMQ solo se aplican al crear sus datos por primera vez. Editar `.env` no cambia usuarios o contraseñas ya almacenados; cualquier cambio posterior requiere una operación explícita sobre el servicio existente, sin borrar sus volúmenes.

## Verificaciones y diagnóstico

```powershell
npm.cmd run typecheck
docker compose config --quiet
docker compose ps
docker compose logs --tail 100 postgres redis rabbitmq
```

`typecheck` comprueba y compila los proyectos de la solución TypeScript. Después de `npm.cmd ci`, ejecutar primero `npm.cmd run build`, que genera el cliente Prisma. `npm.cmd test` ejecuta las pruebas del Gateway y las unitarias del menú; `npm.cmd run test:integration` ejecuta las pruebas con una base exclusiva.

Si Docker informa acceso denegado al named pipe o no puede conectar con el motor, verificar que Docker Desktop esté iniciado y que la terminal actual tenga acceso a su motor. Ese fallo no indica un error de sintaxis de Compose. Si un puerto está ocupado, ajustar su variable en `.env` y repetir el arranque, sin detener servicios ajenos. Si un contenedor queda `unhealthy`, revisar sus logs antes de cambiar la configuración.

El frontend incluye carta, carrito local y reconocimiento de mesa por QR. Table Service administra mesas y sesiones. Order Service crea pedidos reales pendientes; Kitchen Service guarda tickets y ofrece una pantalla de cocina autenticada. Las administraciones requieren sus respectivas claves Bearer.

## API Gateway inicial

El workspace `@saborfusion/api-gateway` utiliza NestJS 11. `@nestjs/config` carga el `.env` de la raíz y Joi valida el entorno al arrancar. Las variables del proceso tienen prioridad sobre el archivo; en pruebas se ignora `.env`. Solo necesita la URL HTTP de Menu Service; no recibe credenciales de su base.

Agregar estas variables al `.env` existente si todavía no están presentes, conservando las credenciales actuales:

```dotenv
NODE_ENV=development
PORT=3000
CORS_ORIGINS=http://localhost:5173
```

`NODE_ENV` admite `development`, `test` o `production`. `PORT` admite enteros de 1 a 65535 y controla tanto el proceso como el puerto publicado en Compose. `CORS_ORIGINS` admite una lista separada por comas de orígenes HTTP(S) exactos, por ejemplo `http://localhost:5173,http://127.0.0.1:5173`. No admite `*`, rutas ni barra final. Una lista vacía no autoriza ningún origen. Los clientes sin cabecera `Origin`, como PowerShell, pueden consultar el endpoint. CORS determina los permisos del navegador; no sustituye la autenticación.

El prefijo global es `/api`. El `ValidationPipe` global utiliza `whitelist`, `forbidNonWhitelisted` y `transform`. Las rutas futuras deberán declarar DTO con decoradores de validación. La configuración está compartida entre el arranque y las pruebas HTTP.

### Ejecutar con Docker y recarga de código

Desde la raíz del repositorio:

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd run typecheck
npm.cmd test
docker compose config --quiet
docker compose up -d --build --wait --wait-timeout 180 api-gateway
docker compose ps
```

El comando dirigido a `api-gateway` deja intactos los contenedores de infraestructura. `docker compose up -d --build --wait --wait-timeout 180` permite iniciar todos los servicios en una instalación nueva. No se alteran los volúmenes persistentes existentes.

El Dockerfile es exclusivamente para desarrollo: instala dependencias mediante el lockfile raíz, ejecuta la aplicación como usuario `node` y utiliza `nest start --watch`. Compose monta solo `apps/api-gateway/src` en modo lectura; las dependencias y compilados permanecen dentro del contenedor. Editar archivos de `src` recompila y reinicia el Gateway. Si Docker Desktop no notifica cambios en archivos de Windows, agregar `TSC_WATCHFILE=DynamicPriorityPolling` al entorno del servicio en Compose. Cambios de dependencias, tsconfig o Dockerfile requieren repetir el comando con `--build`.

Para aplicar cambios de `.env`, repetir `up`. El Gateway recibe URLs y timeouts internos de Menu Service y Table Service, sin sus claves administrativas ni credenciales de base.

### Ejecutar desde PowerShell sin el contenedor del Gateway

Si el contenedor del Gateway está activo, detener solo ese servicio antes de ocupar el mismo puerto:

```powershell
docker compose stop api-gateway
npm.cmd run dev:gateway
```

Este comando mantiene la terminal ocupada y recarga cambios. Detener con Ctrl+C. Para ejecutar el código compilado:

```powershell
npm.cmd run build
npm.cmd run start:gateway
```

### Comprobar el endpoint y las pruebas

```powershell
Invoke-RestMethod -Method Get -Uri 'http://localhost:3000/api/health' | ConvertTo-Json
```

Respuesta esperada (el timestamp cambia en cada petición):

```json
{
  "status": "ok",
  "service": "api-gateway",
  "timestamp": "2026-11-22T20:00:00.000Z"
}
```

Si se cambia `PORT`, ajustar el puerto en la URL. `/health` sin `/api` devuelve 404. El endpoint comprueba que el proceso HTTP responde; no comprueba dependencias externas.

```powershell
npm.cmd test
docker compose logs --tail 100 api-gateway
```

Las pruebas usan el runner de Node.js, `@nestjs/testing` y Supertest. Cubren el contrato JSON y timestamp del endpoint, el prefijo, CORS y preflight, la validación del entorno y el `ValidationPipe` mediante un controlador que solo existe en pruebas. No necesitan Docker ni acceso a los datos del restaurante.

Para detener únicamente el Gateway conservando la infraestructura:

```powershell
docker compose stop api-gateway
```

## Menu Service

La guía de [Menu Service](docs/menu-service.md) detalla su base exclusiva, migraciones, seed, filtros y administración protegida. Arranque sobre infraestructura existente:

```powershell
Set-Location D:\saborfusion-restaurant
npm.cmd ci
node infrastructure/init-env.cjs
npm.cmd run build
npm.cmd run typecheck
npm.cmd test
docker compose config --quiet
docker compose up -d --build --wait --wait-timeout 180 menu-service api-gateway
docker compose exec -T menu-service npm run db:seed --workspace @saborfusion/menu-service
npm.cmd run test:integration
docker compose ps -a
```

El seed explícito conserva registros existentes y añade cuatro categorías y doce platos peruanos con precios PEN y tiempos ilustrativos. Menu Service ejecuta código compilado; sus cambios requieren reconstruir su imagen. No se modifican los volúmenes existentes.

```powershell
Invoke-RestMethod 'http://localhost:3001/health'
$categories = Invoke-RestMethod 'http://localhost:3000/api/categories?limit=10'
$products = Invoke-RestMethod 'http://localhost:3000/api/products?page=1&limit=5&q=lomo'
$products | ConvertTo-Json -Depth 6
Invoke-RestMethod ('http://localhost:3000/api/products/' + $products.data[0].id)
Invoke-RestMethod ('http://localhost:3000/api/products?categoryId=' + $categories.data[0].id)
```

`GET /api/health` comprueba el Gateway. `GET :3001/health` incluye conectividad a la base del menú. Las consultas de menú devuelven 502/504 desde el Gateway si Menu Service no está disponible o supera el timeout.

## Carta digital: frontend local

Con el Gateway y Menu Service existentes funcionando, ejecutar desde PowerShell:

```powershell
Set-Location D:\saborfusion-restaurant
npm.cmd ci
npm.cmd run dev:web
```

Abrir **http://127.0.0.1:5173**. Vite queda en primer plano; detener con Ctrl+C. El puerto es fijo para evitar cambiar silenciosamente la URL si ya está ocupado. No es necesario reconstruir contenedores, ejecutar migraciones ni repetir el seed para iniciar el frontend.

El proxy de Vite reenvía `/api` al Gateway en `http://127.0.0.1:3000`. El navegador siempre consulta el Gateway; no accede a Menu Service ni PostgreSQL. Para cambiar el destino del proxy copiar `apps/web-client/.env.example` a `apps/web-client/.env` y editar `API_PROXY_TARGET`. Este archivo es exclusivo del frontend; no copiar el `.env` raíz ni colocar contraseñas, tokens administrativos o credenciales en variables `VITE_*`.

`VITE_API_BASE_URL` es opcional y pública, por ejemplo `https://gateway.example/api`. En despliegues separados requiere configurar los orígenes CORS en el servidor. El proxy sirve para desarrollo y `vite preview`; el contenido estático de `dist` requiere un proxy `/api` en su servidor o una URL pública configurada antes de compilar. Esta entrega no modifica CORS ni publica un sitio externo.

Comprobaciones exclusivas del frontend:

```powershell
npm.cmd run build:web
npm.cmd run test:web
npm.cmd run test:web:browser
```

`build:web` comprueba TypeScript y genera `apps/web-client/dist`. `test:web` usa Vitest y Testing Library con fixtures confinadas a pruebas. `test:web:browser` utiliza Playwright con Microsoft Edge instalado y consulta el backend real en escritorio y móvil. Reutiliza Vite si ya está abierto en el puerto 5173; si no, lo inicia y detiene automáticamente. En CI exige el puerto libre. Requiere Gateway en el puerto 3000 y los datos de demostración existentes. Si Edge no está instalado, configurar otro navegador compatible en `apps/web-client/playwright.config.ts`; no se modifican navegadores ni políticas globales automáticamente.

La carta incluye búsqueda por nombre, filtros por categorías reales, paginación, detalle consultado por ID, estados de carga/error/vacío, soporte de teclado y movimiento reducido. El carrito es funcional en el navegador; la confirmación guarda pedidos reales con autorización del personal. La cocina ya recibe los pedidos; el asistente IA permanece pendiente.

Las categorías actuales son Entradas, Fondos criollos, Mar y costa y Postres. **Bebidas no se inventa en el frontend**: aparecerá cuando el backend tenga esa categoría. Los platos sin `imageUrl`, o con una imagen que no cargue, utilizan una ilustración local marcada como fotografía pendiente. La imagen ambiental del hero no representa un plato de la carta ni una fotografía verificada del restaurante.

La identidad visual se define mediante tokens CSS reutilizables en `apps/web-client/src/styles.css`: Latte Cream `#EFE2CF`, Coffee Brown `#4A2C1D` y Mustard `#E0A526`. Playfair Display, DM Sans y Cormorant Garamond se sirven localmente. Los componentes en `src/components/ui` siguen shadcn/ui con Radix y están registrados en `components.json`. La [guía visual](docs/visual-identity.md) documenta su aplicación a futuras interfaces. Créditos y licencias de recursos en [apps/web-client/ASSETS.md](apps/web-client/ASSETS.md).

### Carrito local

Desde las tarjetas o el detalle, **Agregar al carrito** comprueba el plato vigente por su ID antes de incorporarlo. El icono muestra la suma de unidades seleccionadas. Abrir **Mi selección** para aumentar/disminuir cantidades, eliminar platos, vaciar el carrito, escribir observaciones y elegir **Para consumir en mesa** o **Para llevar**. Reducir de una unidad a cero elimina esa línea. Las observaciones se aplican a todas las unidades del mismo plato.

Los importes se convierten desde cadenas decimales a céntimos enteros; subtotales y total se calculan con enteros, sin sumar precios de punto flotante. Se admiten hasta 99 unidades por plato, 50 platos diferentes y 300 caracteres de observaciones por plato. Los límites mantienen los cálculos dentro del rango entero seguro de JavaScript.

La selección y modalidad se guardan únicamente en `localStorage` bajo `saborfusion.cart.v1`, con caducidad de 24 horas sin actividad. Al recuperar se validan versión, antigüedad, ID, precio, cantidades, notas, duplicados y modalidad. No se confía en la disponibilidad guardada: se comprueba otra vez con el Gateway. El almacenamiento es local a este navegador y origen (usar siempre `127.0.0.1:5173`, o siempre `localhost:5173`); no se sincroniza con otras pestañas ni dispositivos. Si el navegador bloquea el almacenamiento o se queda sin espacio, el carrito sigue funcionando en memoria y muestra el problema.

Se revisan los ID del carrito al restaurarlo, abrirlo, volver a consultar productos/detalle, regresar a la pestaña y pulsar **Actualizar precios y disponibilidad**. Un cambio de precio actualiza los importes y muestra un aviso. Un 404 o disponibilidad falsa conserva la línea para poder eliminarla, la marca como no disponible y la excluye del total. No se consideran agotados los productos ausentes de una página o un filtro. Un fallo de red conserva el último importe como referencial, marca la línea sin verificar y bloquea incrementos y confirmación hasta reintentar. Las consultas tienen timeout y los resultados obsoletos no sustituyen comprobaciones más recientes.

**Confirmar pedido** se habilita tras introducir un código de cliente emitido por el personal y revisar la cotización del servidor. Guarda un pedido real PENDING y vacía el carrito solo cuando se confirma. Un QR identifica la mesa; no autoriza pedidos. Consulta la [guía de Order Service](docs/order-service.md).

Verificación manual:

1. Ejecutar `npm.cmd run dev:web` y abrir `http://127.0.0.1:5173`.
2. Buscar Lomo saltado y añadirlo desde tarjeta o detalle; abrir el carrito y aumentar a dos unidades.
3. Comprobar el total, escribir observaciones y elegir Para llevar.
4. Recargar la página y comprobar que la selección, notas y modalidad siguen presentes.
5. Sin código de cliente y cotización, Confirmar pedido permanece deshabilitado. Para probar confirmación real seguir la guía de pedidos.
6. Probar disminuir, eliminar y vaciar. Escape cierra el drawer y devuelve el foco al icono.

`npm.cmd run test:web` incluye cantidades, precios, límites, caducidad, datos corruptos, persistencia y cambios de disponibilidad. `npm.cmd run test:web:browser` comprueba el drawer en Edge de escritorio y móvil emulado, persiste mediante el almacenamiento real y simula cambios de respuesta HTTP solo dentro del navegador de prueba, sin alterar precios ni datos reales. Las pruebas E2E de pedidos usan el backend real, crean pedidos PENDING de demostración y verifican PostgreSQL/RabbitMQ; los tests unitarios de frontend no requieren contenedores.

## Mesas, sesiones y QR

Consultar la [guía de Table Service](docs/table-service.md) para variables, seguridad, migraciones y pruebas.

| Mesas | Capacidad |
| --- | --- |
| 01-07 | 4 personas |
| 08-10 | 8 personas, familiares |

El seed no duplica ni sobrescribe mesas existentes. La capacidad se puede editar en el panel.

- Panel: **http://127.0.0.1:5173/admin/tables** (clave TABLE_ADMIN_API_KEY del .env local; nunca se guarda en el frontend).
- Salud: **http://127.0.0.1:3002/health**.
- Resolución: `POST /api/tables/resolve`, cuerpo con token QR.
- Archivos reales: `qr-exports/mesa-01.png`, `mesa-01.pdf`, etc.; URLs en `qr-exports/index.json`.

```powershell
node infrastructure/init-env.cjs
docker compose up -d --build --wait --wait-timeout 180 table-service
docker compose up -d --build --no-deps --wait --wait-timeout 180 api-gateway
docker compose exec -T table-service npm run db:seed --workspace @saborfusion/table-service
node infrastructure/export-table-qrs.cjs
```

Un QR estático identifica una mesa, pero no demuestra presencia física ni autoriza pedidos. Los parámetros manuales de URL no permiten controlar sesiones. Para usar un teléfono, configurar una TABLE_PUBLIC_MENU_URL accesible desde ese dispositivo y regenerar los QR; las URLs loopback solo funcionan en el equipo local. No se modifican configuraciones globales.


## Pedidos reales

Ver [Order Service: arranque, autorización, contratos, pruebas y límites](docs/order-service.md). Se agregó una base exclusiva de pedidos y una migración aditiva de autorizaciones en Table Service. No se modifica Menu Service ni se recrea infraestructura.

```powershell
node infrastructure/init-env.cjs
docker compose config --quiet
docker compose build order-service table-service api-gateway
docker compose up -d --no-deps order-db-init
docker compose wait order-db-init
docker compose up -d --no-deps --wait --wait-timeout 180 order-service table-service api-gateway
npm.cmd run dev:web
```

Abrir `http://127.0.0.1:5173/admin/tables`, iniciar sesión de mesa y emitir código privado de cliente. En la carta, agregar platos, introducir el código en el carrito, revisar precios y confirmar. `POST /api/orders/quote`, `POST /api/orders` (Idempotency-Key UUID) y `GET /api/orders/:id` requieren Bearer de cliente. `PATCH /api/admin/orders/:id/status` exige claves por rol y está deshabilitado por defecto.

Order Service revalida la carta y la sesión por HTTP, guarda precios históricos y totales en céntimos enteros y publica `order.created` mediante outbox transaccional. Kitchen Service consume la cola durable y coordina estados. Pagos e IA siguen pendientes.

Comprobar un pedido guardado (sustituir UUID):

```powershell
node infrastructure/order-e2e.cjs verify UUID_DEL_PEDIDO
docker compose ps -a
```

El verificador comprueba pedido, líneas, totales, unicidad y evento publicado. Los IDs de los pedidos E2E quedan en `.cache/orders-verification.json`; no contiene credenciales. El flujo de demostración real se ejecuta con `npm.cmd run test:web:browser -- --workers=1 e2e/orders.spec.ts` y deja los pedidos PENDING guardados y la sesión de mesa 01 abierta.


## Pase de cocina

[Resultados reales de la verificación: 58 pruebas aprobadas](docs/kitchen-verification.md).

[Guía de Kitchen Service y acceso desde tablet/LAN](docs/kitchen-service.md). Cocina recupera los pedidos existentes sin duplicarlos y muestra PENDING, PREPARING y READY. Order Service es la fuente de verdad de los estados. La pantalla tiene sincronización tras reconexión, alertas visuales y sonido opcional.

```powershell
node infrastructure/init-env.cjs
docker compose config --quiet
docker compose build kitchen-service kitchen-db-init order-service api-gateway
docker compose up -d --no-deps kitchen-db-init
docker compose wait kitchen-db-init
docker compose up -d --no-deps --wait --wait-timeout 180 order-service api-gateway kitchen-service
npm.cmd run dev:kitchen
```

Abrir **http://127.0.0.1:5174** y utilizar `KITCHEN_STAFF_ACCESS_KEY` del `.env` local, mediante el formulario de acceso. La clave se cambia por un token temporal de rol cocina y no se guarda en el navegador. Para detener Vite usar Ctrl + C. Se conservan servicios y volúmenes existentes. No se implementan pagos, facturación ni IA.

Desde otra computadora/tablet, usar la IPv4 del equipo Windows en lugar de localhost, autorizar el origen exacto en `KITCHEN_ALLOWED_ORIGINS` y ejecutar `npm.cmd run dev:kitchen -- --host 0.0.0.0`. La guía explica proxy, conectividad privada y HTTPS; el proyecto no modifica el Firewall ni configuraciones globales.

Endpoints: `POST/DELETE /api/kitchen/auth/session`, `GET /api/kitchen/tickets`, `POST /api/kitchen/tickets/:id/start` y `POST /api/kitchen/tickets/:id/ready`. Tickets y acciones requieren Bearer temporal. Socket.IO usa `/kitchen/socket.io` con autenticación y origen permitido.

```powershell
node infrastructure/verify-kitchen.cjs existing
node infrastructure/verify-kitchen.cjs UUID_DEL_PEDIDO
npm.cmd run test:kitchen:integration
npm.cmd run test:kitchen:web
npm.cmd run test:kitchen:browser
```

El E2E crea pedidos nuevos de demostración desde el carrito y los deja READY. Los cuatro pedidos originales se comprueban sin avanzar su estado.

## Panel de mozos y avisos en tiempo real

Abre **http://127.0.0.1:5175/** con `npm.cmd run dev:staff` y el valor de `STAFF_ACCESS_KEY` del `.env` local. El panel muestra mesas y sesiones reales, pedidos con su detalle y avisos de cocina persistentes. Los mozos pueden confirmar la entrega de un pedido listo.

[Arquitectura, arranque y prueba del flujo cocina → mozo → entrega](docs/staff-service.md).
