# Menu Service de desarrollo

Menu Service es el único propietario de `Category` y `Product`. El Gateway usa HTTP interno sin credenciales PostgreSQL. La base `saborfusion_menu` y el usuario `menu_service` son exclusivos. `saborfusion_menu_test` contiene fixtures de integración. Se conserva el volumen PostgreSQL existente.

## Prisma y configuración

No existía Prisma instalado. Se fijaron `prisma`, `@prisma/client` y `@prisma/adapter-pg` a **7.10.1**, junto con `pg`. No actualizar un solo componente. Se usa `prisma.config.ts`, generador `prisma-client` con CommonJS y adaptador PostgreSQL explícito. El cliente generado se ignora en Git y se genera durante `build` manteniendo TypeScript estricto y `NodeNext`.

Referencias oficiales: [generador Prisma 7](https://www.prisma.io/docs/orm/v7/prisma-schema/overview/generators) y [adaptador PostgreSQL](https://www.prisma.io/docs/orm/v7/prisma-client/setup-and-configuration/databases-connections/connection-pool).

`node infrastructure/init-env.cjs` incorpora claves nuevas desde `.env.example`, genera contraseñas y clave administrativa vacías, conserva valores existentes y no imprime secretos. Generar la clave no habilita las escrituras.

| Variable | Valor o propósito |
| --- | --- |
| `MENU_PORT` | `3001`, publicado solo en `127.0.0.1` |
| `MENU_DB_HOST` | `127.0.0.1` local; `postgres` en Compose |
| `MENU_DB_PORT` | Opcional: usa `POSTGRES_PORT` local y `5432` en Compose |
| `MENU_DB_USER` | `menu_service`, sin privilegios de superusuario, creación de bases ni roles |
| `MENU_DB_PASSWORD` | Secreto local generado |
| `MENU_DB_NAME` | `saborfusion_menu` |
| `MENU_TEST_DB_NAME` | `saborfusion_menu_test`, distinta y terminada en `_test` |
| `MENU_DATABASE_URL` | Sustitución opcional de conexión para CLI/runtime local |
| `MENU_ADMIN_ENABLED` | `false`; todas las rutas administrativas devuelven 404 |
| `MENU_ADMIN_API_KEY` | Bearer secreto de al menos 32 caracteres si se activa administración |
| `MENU_SERVICE_URL` | `http://127.0.0.1:3001` local; DNS interno en Compose |
| `MENU_HTTP_TIMEOUT_MS` | `3000`, entre 100 y 30000 ms |

Compose construye la URL desde componentes y codifica la contraseña correctamente. No inyecta una URL del host en los contenedores. Las variables del proceso tienen prioridad sobre `.env`. El administrador PostgreSQL de infraestructura sigue teniendo privilegios; no debe utilizarse por aplicaciones.

## Aprovisionamiento, migraciones y seed

`menu-db-init` es una tarea de infraestructura, ejecutada una vez antes de Menu Service. Recibe temporalmente las credenciales PostgreSQL de infraestructura para crear el usuario y las dos bases si faltan. Revoca acceso de `PUBLIC` a las bases nuevas y creación pública sobre su esquema. Rechaza usuarios con privilegios excesivos y bases existentes con otro propietario. Conserva contraseñas y datos existentes. Su estado final esperado es `Exited (0)`.

Menu Service recibe solo sus propias credenciales, ejecuta `prisma migrate deploy` y arranca. No ejecuta seed automáticamente. Las migraciones versionadas no utilizan `db push`, `migrate reset` ni recreación de volúmenes.

```powershell
docker compose up -d --build --wait --wait-timeout 180 menu-service api-gateway
docker compose exec -T menu-service npm run db:seed --workspace @saborfusion/menu-service
docker compose exec -T menu-service npm exec --workspace @saborfusion/menu-service -- prisma migrate status
```

El seed solo admite `NODE_ENV=development`. Usa UUID fijos y transacción: añade cuatro categorías y doce platos sin duplicar ni reemplazar registros existentes con esos IDs. Los precios son PEN y los tiempos ilustrativos. Una colisión con nombres creados manualmente produce error y revierte la transacción, conservando esos datos.

Para ejecutar localmente desde PowerShell:

```powershell
docker compose stop menu-service
npm.cmd run menu:provision
npm.cmd run menu:migrate
npm.cmd run menu:seed
npm.cmd run dev:menu
```

Las claves en `.env` deben coincidir con las del primer aprovisionamiento. Cambiar `MENU_DB_PASSWORD` no rota la contraseña del rol existente.

## Consultas públicas

| Gateway | Servicio interno |
| --- | --- |
| `GET /api/categories` | `GET /categories` |
| `GET /api/products` | `GET /products` |
| `GET /api/products/:id` | `GET /products/:id` |

Listas: `page` desde 1, `limit` de 1 a 100 (20 por defecto), `q` opcional para nombre sin distinguir mayúsculas. Productos también admite `categoryId` UUID. Orden estable por nombre e ID. Parámetros desconocidos o repetidos se rechazan. La búsqueda no elimina tildes.

```json
{
  "data": [],
  "meta": { "page": 1, "limit": 20, "total": 0, "totalPages": 0 }
}
```

Solo se publican categorías activas y productos disponibles de categorías activas; los demás devuelven 404 incluso por ID. Los precios se reciben y devuelven como texto decimal positivo, por ejemplo `"38.00"`, con hasta ocho enteros y dos decimales. Cada producto incluye `currency: "PEN"`.

PostgreSQL utiliza UUID, índices, relaciones y unicidad por nombre de categoría y `(categoryId, name)` de producto. Los nombres únicos distinguen mayúsculas. El borrado de categoría con productos devuelve 409. Las restricciones SQL exigen precio positivo y preparación entre 1 y 240 minutos. DTO valida además UUID, longitudes, booleanos y URL HTTP(S).

Errores: 400 para DTO/filtros o categoría de destino inexistente; 404 para recursos inexistentes/no públicos; 409 para duplicados o relaciones que impiden borrar. El Gateway conserva 400/404 del menú, convierte fallos a 502 y timeout a 504 sin reenviar secretos.

## Administración protegida

El Gateway no publica administración. Con `MENU_ADMIN_ENABLED=false`, incluso una clave válida recibe 404. Al activar, cada ruta `/admin` exige `Authorization: Bearer <clave>`; sin clave o con clave incorrecta devuelve 401. Se comparan hashes de longitud fija mediante `timingSafeEqual`.

Para habilitar en desarrollo: generar `MENU_ADMIN_API_KEY` mediante `init-env.cjs`, cambiar `MENU_ADMIN_ENABLED=true` en `.env` y ejecutar `docker compose up -d --no-deps menu-service`. Mantener su puerto limitado al equipo local. No guardar la clave en comandos del historial.

| Recurso | Rutas |
| --- | --- |
| Categorías | `GET/POST /admin/categories`; `GET/PATCH/DELETE /admin/categories/:id` |
| Productos | `GET/POST /admin/products`; `GET/PATCH/DELETE /admin/products/:id` |

Las listas administrativas incluyen inactivos y no disponibles. `POST` devuelve 201; `GET/PATCH/DELETE`, 200. `PATCH` permite campos parciales. Solo la descripción opcional de categoría y la imagen opcional de producto admiten `null`.

Ejemplo PowerShell con clave introducida sin guardarla en el historial:

```powershell
$secret = Read-Host 'Clave administrativa local' -AsSecureString
$token = [System.Net.NetworkCredential]::new('', $secret).Password
$headers = @{ Authorization = 'Bearer ' + $token }
$categories = Invoke-RestMethod 'http://localhost:3001/admin/categories' -Headers $headers
$body = @{
  categoryId = $categories.data[0].id
  name = 'Plato de demostración'
  description = 'Descripción del plato'
  price = '25.50'
  available = $true
  preparationMinutes = 20
} | ConvertTo-Json
Invoke-RestMethod 'http://localhost:3001/admin/products' -Method Post -Headers $headers -ContentType 'application/json' -Body $body
Remove-Variable token, headers, secret
```

La clave es temporal para desarrollo, sin identidad individual ni roles. Cuando exista Auth Service, reemplazar `AdminGuard` por validación de firma, emisor, audiencia, expiración y permiso administrativo de sus tokens; probar autorización antes de publicar administración en el Gateway. Mantener escrituras deshabilitadas mientras no esté configurado el mecanismo autorizado.

## Pruebas

```powershell
npm.cmd run build
npm.cmd run typecheck
npm.cmd test
npm.cmd run test:integration
```

Pruebas unitarias: DTO, filtros, autenticación temporal, ausencias y traducción de errores. Las pruebas HTTP del Gateway usan un servidor de prueba real para reenvío, 400/404, 502 y 504. La integración del menú usa PostgreSQL real y una base distinta terminada en `_test`. Aplica migraciones, crea fixtures con prefijo UUID y limpia solo esos registros. No utiliza seed ni truncados. Sin conexión o con base insegura falla expresamente.

```powershell
docker compose ps -a
Invoke-RestMethod 'http://localhost:3001/health'
Invoke-RestMethod 'http://localhost:3000/api/categories?limit=10' | ConvertTo-Json -Depth 6
Invoke-RestMethod 'http://localhost:3000/api/products?q=lomo' | ConvertTo-Json -Depth 6
```

Menu Service ejecuta código compilado en Docker: reconstruir la imagen tras cambiar código o esquema. No se monta el cliente generado desde Windows. Para futuros cambios crear migraciones nuevas, sin editar las ya aplicadas. Detener con `docker compose stop menu-service`, conservando los volúmenes.


## Fotografías locales de la carta

Coloca las fotos en `apps/web-client/public/images/platos`. Respeta el nombre exacto de cada archivo, incluidas las mayúsculas y los acentos. Se admiten JPG, JPEG, PNG y WebP. Si cambias un nombre o formato, actualiza el mapeo en `infrastructure/menu-db.cjs` y conserva el UUID del producto.

Con Docker Compose en ejecución, sincroniza desde la raíz del proyecto.

```powershell
node infrastructure/menu-db.cjs photos
```

El comando usa la conexión del Menu Service configurada en el archivo .env y actualiza solo imageUrl para los archivos presentes. Si falta un archivo, conserva el valor existente. La carta muestra su imagen de referencia si el producto carece de URL o si la foto no se puede cargar.

| Producto | Archivo |
| --- | --- |
| Papa a la huancaína | `PAPA_A_LA_HUANCAINA.webp` |
| Causa limeña | `causa-limeña.jpg` |
| Anticuchos | `anticuchos.jpg` |
| Lomo saltado | `lomo-saltado.png` |
| Ají de gallina | `Aji-gallina.jpg` |
| Arroz con pollo | `arroz-con-pollo.jpg` |
| Ceviche clásico | `ceviche_peruano.jpg` |
| Arroz con mariscos | `arroz-con-mariscos.jpg` |
| Jalea mixta | `jalea-mixta.jpg` |
| Suspiro a la limeña | `suspiro-de-limena.jpg` |
| Mazamorra morada | `mazamorra-morada.jpg` |
| Arroz con leche | `arroz-con_leche.webp` |

Vite copia las fotos a `apps/web-client/dist/images/platos` al ejecutar `npm.cmd run build:web`. Publica dist completo y configura el hosting para servir /images/platos/ como archivos estáticos antes del fallback de la SPA. La API del despliegue debe devolver las mismas rutas en imageUrl.
