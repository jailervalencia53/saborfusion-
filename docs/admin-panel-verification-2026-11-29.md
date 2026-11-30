# Verificación Paso 11 — 29 de noviembre de 2026

Se implementó /admin en la aplicación existente, sin sustituir /mozo o cocina ni agregar microservicios. Los resultados corresponden a casos distintos de esta verificación; no suman repeticiones ni los recuentos históricos de otros pasos.

| Prueba | Resultado |
| --- | --- |
| Frontend: carta, carrito, QR, checkout, seguimiento y administrador | 78 aprobadas |
| Gateway: contratos existentes y nueve casos de seguridad administrativa | 36 aprobadas |
| Menu: unidades | 7 aprobadas |
| Menu: integración con PostgreSQL _test | 12 aprobadas |
| Table: integración con PostgreSQL _test | 13 aprobadas |
| Normalización/manifiesto/asociación exacta de imágenes | 4 aprobadas |
| Navegador administrativo con NestJS, Redis y PostgreSQL _test, escritorio y móvil | 2 aprobadas |
| Navegador: regresión carta, carrito y QR, escritorio y móvil | 6 aprobadas |
| Order: integración, pago anticipado, idempotencia y seguimiento | 16 aprobadas |
| Kitchen: integración PostgreSQL/RabbitMQ, estados y reconexión | 13 aprobadas |
| **Total de casos distintos** | **187 aprobados** |

Compilaciones de frontend, Gateway, Menu y Table aprobadas; typecheck del monorepo aprobado; Compose válido. Solo se actualizaron los contenedores Gateway, Menu y Table. Los otros seis conservaron sus imágenes y no se reconstruyeron bases ni broker.

## Qué se comprobó

La seguridad HTTP cubre hash scrypt, entorno de producción HTTPS/Secure, lectura correcta del hash con símbolos $, cookie HttpOnly/SameSite/Path, CSRF, orígenes, credenciales incorrectas, límites de login, rol distinto de ADMIN, vencimiento, cambio de configuración de credenciales y logout con invalidación. Claves de mozo/cliente o una clave interna del menú no permiten atravesar /api/admin sin sesión válida. También se verifica una variante /api/ADMIN para evitar omitir el guard por capitalización.

El navegador usa servicios NestJS reales temporales con las bases _test y Redis del entorno, aislando las claves Redis por ejecución. No sustituye el backend administrativo por respuestas simuladas. Su transporte HTTP se dirige a esos procesos locales y el frontend es el existente de Vite. Crea Postres y Bebidas de prueba, comprueba duplicados, guarda un postre y una bebida, edita el precio decimal del postre, busca/filtra, consulta las doce fotos existentes, crea una mesa temporal, cambia capacidad, emite su QR, verifica descargas PNG/PDF y lo revoca. La carta pública consulta esos productos persistidos. Desactivar conserva la fila, y el logout rechaza reutilizar su cookie.

Se ejecutó en Edge de escritorio y emulación móvil; no se operó un teléfono físico. Los fixtures se limpian exclusivamente por sus identificadores/nombres propios en _test. La cuenta y contraseña de la prueba existen solo en memoria y no son una cuenta de acceso al restaurante. Las capturas muestran conteos de esos registros reales de prueba, no estadísticas del negocio.

Las integraciones de Menu validan imágenes locales codificadas, protocolo inseguro, asociación condicional que no reemplaza una imagen explícita, categorías duplicadas y desactivación sin borrado físico. Table valida que una lectura técnica no expire visitas y que no se pueda cambiar/revocar QR o invalidar una mesa con visita abierta. Los tests de Order/Kitchen verifican que continúan pago previo, precios históricos, outbox, deduplicación y estados. El error `test rollback` que aparece durante Order es inducido por su caso de transacción y la prueba termina aprobada.

## Conservación y funcionamiento local

La referencia tomada antes de esta fase contenía **29 pedidos y 29 tickets**, diez mesas y doce productos. La comparación posterior conserva todos, sin cambios en sus campos auditados: pedidos (estado, versión, total), tickets (estado, versión, active), mesas (número, capacidad, estado, active) y productos (nombre, imageUrl, precio). Esta fase no creó pedidos ni platos de demostración en las bases del restaurante. Las capacidades iniciales permanecen 01–07=4 y 08–10=8.

images:sync reconoció doce fotografías y procesó cero asociaciones nuevas: todos los imageUrl existentes se conservaron. No se renombraron, reemplazaron ni inventaron fotografías. Los QR exportados 01 y 09 siguen inválidos; no hubo emisión en las mesas del restaurante. No se borraron volúmenes, migraciones, visitas ni pedidos históricos.

La migración nueva de Menu solo agrega el índice único de nombres de categoría sin distinguir mayúsculas. La cuenta administrativa real se deja **sin inicializar** para que el propietario elija la contraseña mediante entrada oculta; no se genera una contraseña predeterminada ni se solicita por chat. Las APIs internas de Menu/Table están habilitadas con sus claves existentes, protegidas también por sus servicios.

Guía, configuración y procedimiento: [admin-panel.md](admin-panel.md). Evidencia local sin credenciales: .cache/step11-admin-20261129/data-before.json, data-after.json, verification.json, admin-desktop.json y admin-mobile.json, además de capturas. Los nueve contenedores persistentes continúan healthy.

## Límites pendientes

- Una cuenta configurada localmente y rol ADMIN; todavía sin empleados individuales, recuperación por correo, MFA o auditoría persistente de cada edición.
- Configuración básica informativa; sin editor de parámetros globales ni subida de fotografías desde navegador.
- El manifiesto forma parte del frontend: para publicar fotografías nuevas se deben actualizar sus estáticos y bundle. Sin despliegue ni túneles públicos en esta fase.
- HTTP de desarrollo con cookie Secure=false solo en entorno privado; la configuración de producción exige HTTPS y Secure=true.
- Las claves internas técnicas siguen siendo credenciales de servicio; no deben entregarse al personal ni incluirse en el navegador.
- Las pruebas de admin son completas sobre PostgreSQL/Redis de prueba; no se afirma haber usado una contraseña administrativa real ni haber editado los doce productos del restaurante.
