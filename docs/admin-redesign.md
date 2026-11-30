# Administración renovada

Acceso: `http://localhost:5173/personal` → Administrador → contraseña actual. Desde otro dispositivo se usa la IP LAN del servidor; no localhost.

La administración usa `/images/fondo3.jpg`, la identidad visual de la carta y siete tarjetas: Resumen general, Productos, Categorías, Mesas y QR, Reseñas, Comprobantes y Personal. Atención continúa en el panel del mozo; no se borró su historial. Cuentas conserva sus contratos de servicio y sus datos, aunque ya no aparece en esta navegación.

## Datos reales

El resumen consulta Order Service mediante `GET /api/admin/summary` y `GET /internal/billing/admin/summary`, autorizado con la sesión administrativa y una clave interna. Suma pagos confirmados de demostración en céntimos enteros, no comprobantes ni precuentas. Cada aporte compartido se cuenta una vez, sin volver a sumar el checkout consolidado. Día/semana/mes usan America/Lima; la semana empieza el lunes. Modalidad, platos más vendidos, métodos y reseñas corresponden al mes actual. Las cinco estrellas cuentan todas las reseñas registradas, independientemente de su moderación. Actualizar resumen vuelve a consultar al propietario de los datos.

## Personal

`GET/POST /api/admin/personnel` y `PATCH /api/admin/personnel/:id/password` requieren cookie HttpOnly; las escrituras también origen permitido y CSRF. Se conservan las contraseñas de los cuatro roles existentes. Se pueden añadir usuarios identificados por nombre, rol y contraseña propia de 14–128 caracteres. El inicio sigue siendo rol + contraseña, sin correo; dos usuarios del mismo rol deben tener contraseñas diferentes.

Los hashes scrypt, versiones y auditoría se guardan en la base exclusiva `saborfusion_personal`. No se guardan contraseñas originales. Al cambiar contraseña, Gateway rechaza inmediatamente sesiones vinculadas a la versión anterior; también solicita su revocación al servicio correspondiente. Si ese servicio está caído, reintenta cada 30 segundos. Las sesiones anteriores a esta migración conservan su expiración original. Los servicios de personal siguen usando sus permisos actuales; todavía no existe un Auth Service general.

`personal-db-init` crea únicamente bases y rol ausentes. El Gateway inicializa las tablas de personal idempotentemente. Para instalación local:

```powershell
node infrastructure/init-env.cjs
npm.cmd run personal:provision
docker compose up -d --build api-gateway
```

`PERSONAL_CREDENTIAL_KEY` y `TABLE_QR_STORAGE_KEY` se generan localmente y deben conservarse en `.env` y en respaldos seguros. No se cambian al reiniciar. La recuperación por consola existente sigue disponible; al cambiar un hash de origen en `.env` se actualiza la cuenta inicial correspondiente al recrear Gateway.

## Fotografías

Agregar/editar producto permite elegir una fotografía local existente o subir desde archivos/galería. `POST /api/admin/images/upload` acepta un JPG, PNG o WebP de hasta 5 MB y 16 megapíxeles, sin animación; el servidor valida el contenido, elimina metadatos y genera WebP de hasta 1920 px. `GET /api/admin/images` es privado; `/api/media/:uuid.webp` sirve solamente imágenes públicas de la carta. El volumen nuevo `admin_uploads` conserva los archivos. No reemplaza ni modifica las fotografías originales. Los respaldos deben incluir este volumen además de PostgreSQL.

## Mesas y QR

### Encendido de la jornada desde Administración

Cada tarjeta tiene un interruptor **Acceso QR**. Solo Administración puede encender o apagar el acceso; la acción persiste en PostgreSQL y no cambia el token, la imagen ni el PDF impresos. No se reinicia automáticamente al levantar Docker. Los diez QR existentes conservan su estado habilitado al aplicar la migración `202611300003_qr_activation`.

- Al abrir el restaurante, enciende los QR de las mesas que recibirán clientes.
- Encender un QR no ocupa la mesa ni crea una visita vacía. La resolución pública solo identifica la mesa. El primer acceso privado de un cliente con QR encendido inicia una visita; los siguientes clientes se unen a esa misma visita con sus propias credenciales.
- El mozo puede **Registrar comensales**, **Actualizar comensales** y **Cerrar mesa** para liberarla. Registrar personas puede iniciar una visita si todavía no ha entrado ningún cliente, pero nunca enciende el QR. Si Administración lo apagó, esa operación queda bloqueada.
- Liberar una mesa cierra su visita y mantiene el QR encendido para los siguientes clientes. Los pedidos y pagos pendientes siguen bloqueando el cierre mediante los controles existentes de Order Service.
- Para apagar el QR al finalizar la atención, primero el mozo debe liberar la mesa. Así no se interrumpen autorizaciones o pagos de una visita abierta. Apagado permite ver la carta y la identificación de mesa, pero bloquea vincular clientes y crear nuevos pedidos.
- Una credencial de una visita cerrada no abre otra visita al actualizar la pestaña. Para volver a consumir, el cliente debe volver a vincular conscientemente su acceso al QR; los pagos pendientes siguen impidiendo cambiar de credencial.

Nuevos contratos: `PATCH /api/admin/tables/:id/qr/status` con `{active:boolean}` exige administrador, cookie y CSRF. `PATCH /api/staff/tables/:id/sessions/:sessionId/guests` con `{guestCount:number}` exige sesión de mozo; valida pertenencia a la mesa, visita abierta y capacidad. Ambos se delegan a Table Service mediante credenciales internas distintas. El mozo no recibe permiso de encender QR. Su pantalla recupera el estado de las mesas cada 15 segundos y conserva los avisos existentes.

El QR estático sigue sin probar presencia física: quien conoce un enlace válido puede intentar vincularse durante la atención habilitada. Se mantienen las credenciales privadas por cliente y visita, la autorización de pedidos y el pago anticipado. No se implementa localización ni se atribuye autenticación fuerte a un QR público.

Verificación de esta actualización: 128 pruebas frontend, 15 de integración PostgreSQL de mesas, 56 Gateway y 12 Notification aprobadas; E2E administrativo/cliente aprobado en escritorio y móvil (2 pruebas). Se probaron dos clientes concurrentes en una visita, QR apagado, permisos del mozo, actualización de comensales, conservación del QR y bloqueo de reapertura automática con credenciales de una visita cerrada. Se reconstruyeron únicamente Table Service, Gateway y Notification Service; los diez servicios quedaron saludables. Se comprobó la integridad de identificadores, capacidades, hashes y archivos QR de las diez mesas antes/después de la migración. Se conservaron 38 pedidos, 27 checkouts y una boleta. Los interruptores existentes permanecen encendidos; no se generaron QR nuevos.

`GET /api/admin/qr/:id` devuelve una vista previa protegida del QR oficial; `?format=files` devuelve PNG y PDF imprimibles. El enlace original se conserva cifrado en Table Service, además de su hash de validación. No se rota un token al visualizarlo o descargarlo. La importación de exportaciones existentes exige coincidencia con su hash activo. La migración `202611300002_qr_archive` es aditiva.

Con autorización del propietario, se emitieron nuevas exportaciones para 01 y 09; hay que reemplazar sus impresiones anteriores. Las otras ocho conservaron sus enlaces. Los archivos están en `qr-exports/mesa-01.png`/`.pdf` hasta `mesa-10.png`/`.pdf`; los anteriores de 01/09 y el índice se respaldaron en `backups/qr-admin-*`. Estos directorios no se publican en Git.

«Eliminar QR» solicita confirmación y revoca el token; no elimina mesa, visitas ni pedidos. Las mesas ocupadas conservan la protección del servicio. «Imprimir todos» prepara los QR oficiales activos en una ventana de impresión; el navegador debe permitir esa ventana.

## Verificación

```powershell
npm.cmd run build:web
npm.cmd run test:web
npm.cmd run test --workspace @saborfusion/api-gateway
npm.cmd run test:table:integration
npm.cmd run test --workspace @saborfusion/order-service
npm.cmd run build --workspace @saborfusion/api-gateway
node infrastructure/admin-redesign-check.cjs
docker compose ps
```

La última comprobación requiere Docker, Vite en `127.0.0.1:5173` y Edge; usa la base de personal `_test`, consulta ventas/QR reales y no crea pedidos ni modifica productos reales. Las capturas quedan en `.cache/admin-redesign/`.

Resultados comprobados el 30/11/2026: 122 pruebas frontend, 56 Gateway, 7 unitarias de Order Service, 4 unitarias QR y 14 de integración de mesas aprobadas. El E2E administrativo aprobó en escritorio y móvil (2 pruebas), creando y limpiando únicamente sus registros de las bases `_test`. Se verificó el acceso y salida de los cuatro roles en ambos tamaños (8 recorridos). La comprobación adicional aprobó 20 controles HTTP/navegador, incluidos resumen real, carga de imagen válida, rechazo de SVG, acceso por rol, cambio de contraseña, invalidación de sesión y los diez QR oficiales. Compilaciones de frontend, Gateway, Menu, Table y Order realizadas; Compose válido y diez servicios `healthy`. `personal-db-init` terminó con código 0. Se conservaron 38 pedidos, 27 checkouts y una boleta, además de las capacidades originales de las diez mesas.
