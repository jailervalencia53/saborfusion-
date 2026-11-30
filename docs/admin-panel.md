# Paso 11: administración independiente y menú

El panel está en **http://127.0.0.1:5173/admin**, dentro de apps/web-client. No se creó otra aplicación React ni otro microservicio. /mozo y cocina conservan su función. La URL antigua /admin/tables mantiene la redirección de compatibilidad al mozo; la administración técnica nueva se abre desde la sección **Mesas y QR** de /admin.

## Primera cuenta, sin contraseñas en el chat ni en comandos

Desde PowerShell, en D:\saborfusion-restaurant, con dependencias e imágenes de esta versión ya preparadas:

```powershell
npm.cmd run admin:init
docker compose up -d --no-deps --no-build --wait --wait-timeout 180 api-gateway menu-service table-service
```

Usuario inicial: **admin**. El inicializador solicita dos veces una contraseña de 14 a 128 caracteres mediante entrada oculta en la terminal. No hay contraseña predeterminada. Solo escribe su hash con sal en el .env protegido, activa las APIs internas de administración de Menu/Table y conserva las demás variables. Nunca pasar la contraseña como argumento, variable VITE o texto en el chat.

Para elegir otro nombre: `npm.cmd run admin:init -- --username=nombre`. Si ya existe una cuenta, se niega a sobrescribirla. Para cambiarla deliberadamente: `npm.cmd run admin:init -- --replace --username=nombre`, seguido de la recreación indicada. Cambiar la configuración de credenciales invalida las sesiones antiguas al cargarla de nuevo en Gateway. No se borran claves Redis ni datos.

Si la carta no está escuchando en 5173, ejecutar `npm.cmd run dev:web`. Carta, mozo y administrador comparten Vite: no iniciar dev:staff simultáneamente. Abrir /admin, introducir usuario y contraseña e ingresar. La cuenta real quedó pendiente de esta inicialización personal; las pruebas utilizaron una cuenta aleatoria aislada, sin escribirla al .env del restaurante.

## Operación del panel

- **Resumen general:** conteos actuales de productos, categorías y mesas obtenidos de sus propietarios. No calcula ingresos ni muestra gráficos inventados.
- **Productos:** buscar por nombre, filtrar por categoría/disponibilidad, crear, editar, desactivar y volver a activar. Precio como texto decimal PEN, por ejemplo 18.50; no se convierten importes a float. Nombre, descripción, categoría, tiempo de 1 a 240 minutos, disponibilidad e imagen se validan. Desactivar conserva el registro y oculta el producto público.
- **Categorías:** crear, editar y activar/desactivar. Antes de crear Postres o Bebidas, reutilizar la categoría existente si corresponde. Menu rechaza duplicados sin distinguir mayúsculas; un índice PostgreSQL también protege creaciones concurrentes. Desactivar una categoría oculta sus productos, sin borrar ninguno.
- **Imágenes:** catálogo de archivos locales con previsualización. La asociación manual se elige editando el producto; también se puede preparar un producto nuevo desde una fotografía. No hay subida de binarios al servidor ni a PostgreSQL en esta fase.
- **Mesas y QR:** consultar número, capacidad, estado y existencia de QR; crear mesas, editar capacidad y emitir/revocar QR con confirmación. Las mesas iniciales conservan capacidades 01–07 de cuatro y 08–10 de ocho personas. Emitir reemplaza el QR anterior; descargar el PNG y PDF nuevos antes de ocultarlos. No es posible recuperar un token a partir de su hash: para los exportados existentes se conservan los archivos locales qr-exports.
- **Configuración básica:** información de identidad, moneda, zona y procedimiento de cambio de cuenta. La edición de parámetros globales y gestión de empleados quedan para otra fase.

El panel no abre ni cierra visitas ni entrega pedidos. Gateway bloquea sus rutas administrativas de sesiones: se usa /mozo, que conserva las barreras de cobros/pedidos pendientes. Table rechaza cambios que invaliden una visita abierta, emisión/revocación de su QR y reducciones de capacidad por debajo de sus personas registradas. Aumentar capacidad no reescribe la visita. Las consultas técnicas de administrador son de solo lectura y no expiran sesiones como efecto lateral.

Los QR exportados revocados de **01 y 09 no se regeneran automáticamente**. Solo una acción explícita de emisión, confirmada por el administrador, puede generar un QR nuevo. La aplicación no cambia fotografías, precios ni pedidos previos al instalarse.

### Agregar un postre o una bebida

1. En Categorías, reutilizar Postres/Bebidas o crearla si falta.
2. En Productos, pulsar Agregar producto y completar nombre, descripción, categoría, precio decimal, tiempo y disponibilidad.
3. Elegir una foto local real si existe; dejar imagen vacía si todavía falta. Guardar.
4. Consultar de nuevo la carta: los datos vienen de Menu Service. La carta también vuelve a consultar al recuperar foco, visibilidad o conexión. El carrito mantiene sus controles de cambios de precio/disponibilidad, y checkout vuelve a validar en servidor. Los importes históricos de Order no cambian.

## Imágenes automáticas exactas

```powershell
# Después de copiar fotografías reales a la carpeta existente:
npm.cmd run images:sync
```

Ubicación: apps/web-client/public/images/platos/. Formatos: .webp, .jpg, .jpeg y .png, sin importar mayúsculas de extensión. No se renombra ni sobrescribe ningún archivo existente. El manifiesto generado, apps/web-client/src/generated/dish-images.json, registra nombre original, nombre normalizado y ruta pública codificada.

La normalización usa minúsculas, elimina tildes, convierte espacios/guiones bajos en guiones y elimina caracteres especiales. Ejemplos: Lomo Saltado → lomo-saltado; Torta de Chocolate → torta-de-chocolate; Chicha Morada → chicha-morada. Se compara el nombre normalizado del producto con el basename normalizado del archivo, sin su extensión.

Orden de prioridad: imageUrl explícito; asociación local exacta y única cuando imageUrl está vacío; placeholder si no hay coincidencia confirmada. El comando consulta todos los productos administrativos por HTTP y persiste las asociaciones mediante Menu. No usa acceso directo a PostgreSQL, IA ni coincidencias aproximadas. Si hay dos nombres de producto normalizados iguales o dos fotografías candidatas, no asigna automáticamente; elegir desde el editor. Una actualización condicional del servidor evita reemplazar una asociación explícita realizada mientras el comando estaba consultando.

predev y prebuild generan el manifiesto e intentan la asociación si Menu está disponible. Si no hay backend o credenciales, generan los archivos estáticos y avisan que debe ejecutarse images:sync después; no impiden una compilación sin backend. `npm.cmd run images:manifest` solo regenera el catálogo. Para una instalación publicada será necesario copiar las fotografías y recompilar/publicar los estáticos; agregar un archivo al servidor no actualiza por sí solo un bundle ya publicado. No hay despliegue en esta fase.

## Autenticación y autorización

Se utiliza scrypt nativo de Node con N=131072, r=8, p=1 y sal aleatoria de 16 bytes como alternativa a Argon2id, con parámetros de la [guía OWASP de almacenamiento de contraseñas](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). El paquete local packages/admin-security se comparte entre inicializador y Gateway, evitando dependencias nativas adicionales en Windows/Docker.

Gateway crea una credencial aleatoria de 256 bits; Redis conserva únicamente su hash como clave, con usuario, rol ADMIN, CSRF, expiración y huella de la configuración de credenciales. TTL predeterminado: dos horas. Reiniciar Gateway conserva sesiones válidas; cerrar sesión elimina la actual; rotar la cuenta y recrear Gateway invalida las anteriores. Si Redis falla, el acceso falla cerrado.

La cookie sf_admin_session es HttpOnly, host-only, SameSite=Strict, Path=/api/admin y con Max-Age. No se persiste un token administrativo en localStorage/sessionStorage, ni se reutiliza STAFF_ACCESS_KEY. El nonce CSRF que conoce la interfaz no es una credencial de acceso por sí solo.

Las escrituras requieren origen exacto autorizado, cabecera X-Admin-Request: 1 y JSON, más X-CSRF-Token asociado a la sesión (excepto login). Login también valida origen/cabecera. Ver [protección CSRF de OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html). Redis aplica un máximo de diez intentos por IP y por usuario durante quince minutos y treinta cierres de sesión por IP/minuto. Se limita además la concurrencia del cálculo de hashes. No se confía en X-Forwarded-For suministrado por el navegador: con el proxy de desarrollo varios navegadores pueden compartir el límite por IP.

Todo /api/admin pasa por la autorización global del Gateway, incluyendo variantes de mayúsculas y rutas antiguas. Las claves internas de Menu/Table se añaden únicamente después de autorizar, sin reenviar credenciales elegidas por el navegador. Los servicios propietarios conservan sus propios guards por clave interna y las validaciones DTO. Las respuestas administrativas no se almacenan en caché.

### HTTP local y HTTPS posterior

En desarrollo privado HTTP: ADMIN_COOKIE_SECURE=false; ADMIN_ALLOWED_ORIGINS incluye solo orígenes exactos permitidos, inicialmente http://127.0.0.1:5173 y http://localhost:5173. Para administrar desde LAN agregar expresamente su origen y recrear Gateway. El cliente QR mantiene su lista de orígenes independiente. No se cambia Firewall, Docker Desktop ni configuraciones globales.

Con NODE_ENV=production la validación exige ADMIN_COOKIE_SECURE=true y orígenes administrativos HTTPS. Publicar frontend y /api en un mismo origen mediante proxy HTTPS. No se habilitó CORS con credenciales ni acceso administrativo por cualquier origen. No usar la configuración HTTP local en internet. La cuenta única y rol inicial preparan la separación, pero no sustituyen una futura gestión de usuarios individuales y auditoría de acciones.

El hash ADMIN_PASSWORD_HASH se guarda entre comillas simples en .env para impedir que Compose interprete sus símbolos $. Nunca copiarlo al frontend. .env.example no contiene hashes ni contraseñas reales.

## Endpoints

| Ruta Gateway | Operación |
| --- | --- |
| POST /api/admin/auth/login | Usuario/contraseña, origen y control de intentos; entrega cookie HttpOnly y nonce CSRF. |
| GET /api/admin/auth/session | Consulta la sesión válida del administrador. |
| DELETE /api/admin/auth/session | Cierra e invalida la sesión, con CSRF. |
| GET/POST /api/admin/products | Lista paginada/crea mediante Menu. |
| PATCH/DELETE /api/admin/products/:id | Edita/desactiva, sin borrado físico. |
| GET/POST /api/admin/categories | Lista paginada/crea mediante Menu. |
| PATCH/DELETE /api/admin/categories/:id | Edita/desactiva, sin borrado físico. |
| GET/POST /api/admin/tables | Consulta/crea mediante Table. |
| GET/PATCH /api/admin/tables/:id | Consulta/edita configuración técnica validada. |
| POST/DELETE /api/admin/tables/:id/qr | Emite archivos QR/revoca, con autenticación y CSRF. |

Menu también ofrece POST /admin/products/:id/image-auto, protegido por su clave interna y sin publicación en Gateway, para asociación condicional desde el comando local.

## Construcción y pruebas

### Archivos principales creados o modificados

- apps/web-client/src/admin/: interfaz, cliente HTTP, estilos y pruebas; src/App.tsx para la ruta y actualización de carta; tsconfig.app.json y package.json; src/generated/dish-images.json y e2e/admin.spec.ts.
- apps/api-gateway/src/admin/: autenticación, Redis, guard global y proxy administrativo; src/app.module.ts, src/config/environment.ts, package.json y test/admin.test.ts.
- packages/admin-security/package.json y password.cjs; infrastructure/admin-init.cjs, admin-browser.cjs, images-sync.cjs y test/images.test.cjs.
- services/menu-service/src/dto.ts, menu.service.ts, menu.controller.ts y test/integration.test.ts; migración 202611290003_category_names.
- services/table-service/src/table.service.ts, table.controller.ts y test/integration.test.ts para proteger visitas y consultas técnicas.
- compose.yaml, .env.example, .env local protegido, package.json/package-lock.json, README y documentación/registro de planeamiento.
- Los seis Dockerfiles incluyen el manifiesto del paquete local compartido para mantener npm workspaces reproducible; Gateway también copia su implementación. Solo se reconstruyeron los tres servicios modificados funcionalmente.

Esta versión actualizó únicamente imágenes de Gateway, Menu y Table. Si se aplica sobre otra copia con infraestructura existente:

```powershell
npm.cmd install
node infrastructure/init-env.cjs
npm.cmd run admin:init
docker compose config --quiet
docker compose build api-gateway menu-service table-service
docker compose up -d --no-deps --no-build --wait --wait-timeout 180 api-gateway menu-service table-service
npm.cmd run dev:web
```

Menu aplica su migración aditiva del índice de categorías al iniciar. No se ejecutan seed, reset ni borrado de volúmenes. El resto de servicios continúa con sus imágenes y datos.

```powershell
npm.cmd run test:web
npm.cmd run test --workspace @saborfusion/api-gateway
npm.cmd run test --workspace @saborfusion/menu-service
npm.cmd run test:images
npm.cmd run test:integration
npm.cmd run test:table:integration
# Después de preparar/migrar las bases _test con las dos integraciones:
npm.cmd run test:admin:browser
npm.cmd run test:web:browser -- --workers=1 e2e/menu.spec.ts e2e/cart.spec.ts e2e/tables.spec.ts
npm.cmd run test:order:integration
npm.cmd run test:kitchen:integration
npm.cmd run build:web
npm.cmd run typecheck
docker compose ps
```

Ejecutar las pruebas que escriben en una misma base _test secuencialmente. El runner administrativo levanta procesos NestJS temporales en puertos loopback aleatorios con PostgreSQL _test y Redis existente, con prefijo aislado. Genera credenciales aleatorias solo en memoria. El navegador usa el frontend existente y dirige sus peticiones a esos procesos: no configura una cuenta real ni crea platos en la base del restaurante. Solo limpia fixtures propios de prueba. La prueba de admin se omite si se intenta ejecutar sin su runner, para impedir usar accidentalmente servicios reales.

Resultados y límites concretos: [verificación del paso 11](admin-panel-verification-2026-11-29.md).
