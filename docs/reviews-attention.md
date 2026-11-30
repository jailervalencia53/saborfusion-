# Paso 14: reseñas verificadas y atención

## Inspección y distribución de responsabilidades

Order Service conserva Order/OrderItem entregados y comprueba credenciales con Table Service; será propietario de las reseñas verificadas. No se accede a las bases de Menu o Table desde otro servicio. Los productos se identifican por la referencia histórica del OrderItem, conservando valoraciones aunque después se desactiven. Las aportaciones confirmadas permiten valorar únicamente sus productos asignados cuando el pedido queda entregado, sin conceder acceso al pedido privado de otro cliente.

Notification Service ya tiene PostgreSQL con pg, sesiones de mozo, Socket.IO de personal y namespace /customer con credenciales privadas verificadas por Order. Será propietario de las solicitudes de atención y su outbox persistente. No se añade Prisma a un servicio que usa SQL explícito, ni se crea otro servicio o aplicación. Gateway reutiliza autenticación de administrador, CSRF y claves internas existentes.

Política: cada cliente puede emitir una experiencia por visita y una valoración por OrderItem entregado asociado a su consumo. Las reseñas no se editan por el cliente. Todas nacen PENDING; solo APPROVED participa en promedios públicos. Los comentarios no se publican en esta versión; su autor y administrador autorizado pueden leerlos como texto escapado. HIDDEN conserva estrellas y comentario, con motivo/auditoría, sin incluirlos en promedios. El administrador nunca cambia estrellas.

La atención exige credencial privada y visita abierta (CREATE), no un QR ni tableId enviado por el navegador. Las consultas privadas usan READ y no autorizan escrituras en visitas cerradas. Los eventos son invalidaciones con ID y versión; las listas persistidas son la fuente de verdad tras reconexión. No se emiten comentarios, credenciales ni identidades de clientes en canales globales.

## Uso del cliente

- Abre el QR vigente de una visita que el mozo haya abierto. El navegador obtiene la credencial privada existente en sessionStorage; el QR solo no es aceptado por los endpoints de reseñas o atención.
- Pulsa **Solicitar atención** en el encabezado. Elige Necesito ayuda, Traer cubiertos, Traer servilletas, Consultar mi pedido, Solicitar agua u Otro motivo. El comentario es opcional y admite hasta 300 caracteres. No introduzcas datos personales.
- **Enviar solicitud** confirma su persistencia. Verás Pendiente, Atendiendo y Resuelta con fechas reales. Solo se permite una solicitud activa por cliente/visita. No es un pedido ni un cobro.
- Después de recibir tu pedido, abre **Mis pedidos → Valorar mi experiencia y platos**. La invitación aparece únicamente en tarjetas DELIVERED; no se abre una ventana obligatoria.
- Elige experiencia o uno de los platos de ese pedido. Selecciona de una a cinco estrellas con ratón, tacto o teclado y agrega opcionalmente hasta 1000 caracteres. Una experiencia por credencial/visita y una valoración por OrderItem consumido; no se multiplican opiniones por cantidad de unidades.
- Puedes volver a consultar tu reseña y su estado de moderación. No se modifica después de guardarla. El acceso dura solo mientras la credencial correspondiente sea válida; cerrar una pestaña y perder sessionStorage puede hacer irrecuperable ese acceso.

En la carta, cada plato muestra su promedio real y número de valoraciones APPROVED. Un producto sin ellas muestra **Sin valoraciones**, sin calificación cero. Un fallo de consulta muestra **Valoraciones no disponibles**. La consulta pública agrupa hasta 100 productId en una petición SQL agregada y una petición HTTP por página del catálogo. Los datos se actualizan al cargar/cambiar página y al recuperar foco; las valoraciones no tienen un WebSocket nuevo.

Los participantes de una cuenta compartida pueden valorar su experiencia y únicamente los productos asociados a sus aportaciones PAID cuando la selección está financiada y su pedido DELIVERED. La invitación aparece también en **Mi cuenta**, junto a esa selección. El servidor comprueba SharedAllocation/SharedPart y devuelve solo referencias/nombres elegibles; no entrega notas, otros productos, credenciales ni seguimiento privado ajeno. El propietario conserva la invitación en Mis pedidos. No se cambia el flujo de cuentas divididas, pagos, comprobantes ni cocina.

## Mozo

`/mozo` conserva mesas y avisos de cocina. La sección compacta **Atención al cliente** muestra las solicitudes pendientes/atendiendo, mesa, motivo, comentario y minutos transcurridos. **Atender** registra ATTENDING con la versión actual; **Resolver** registra RESOLVED. No se puede resolver sin pasar por Atendiendo ni reabrir una solicitud resuelta. Un conflicto entre dos dispositivos exige volver a sincronizar.

**Activar sonido**, ya existente en el panel, habilita el audio mediante interacción manual. Cada nuevo evento de atención puede producir un aviso, usando el mismo control de sonido y deduplicación. Las actualizaciones de estado no producen otro aviso sonoro. Los avisos de cocina permanecen visibles e independientes. No se agregó moderación ni configuración de productos al panel del mozo.

Las listas activas se recargan al conectar/reconectar y periódicamente como respaldo. Las solicitudes pendientes siguen existiendo tras reiniciar Notification; las sesiones temporales del personal pueden requerir iniciar sesión de nuevo, igual que antes. Cerrar una visita no borra solicitudes anteriores: el personal puede resolver las que sigan pendientes. Las solicitudes nuevas de una visita cerrada se rechazan.

## Administrador

`/admin → Reseñas` permite consultar experiencias y platos, filtrar por tipo, estado, estrellas, producto y fechas de Lima. Se muestran 30 reseñas por página. **Aprobar valoración** u **Ocultar con motivo** requieren un motivo de al menos diez caracteres. La decisión y el actor quedan en ReviewAudit. Las estrellas, texto original y fecha del cliente son inmutables; tampoco hay endpoint administrativo para cambiarlos.

`/admin → Atención` permite consultar solicitudes por estado, fechas de creación, primera atención, resolución y segundos medidos. La recurrencia mostrada por mesa está expresamente limitada a la página consultada; no se presenta como estadística histórica global ni se inventan indicadores. El historial usa páginas de 100 solicitudes con cursor.

Ambas secciones reutilizan la sesión administrativa existente y el control CSRF. No hace falta reinicializar la cuenta ni compartir su contraseña. Las sesiones del mozo no conceden acceso administrativo.

## Modelos y migraciones

Order Service: Prisma `202611290005_customer_reviews` crea CustomerReview y ReviewAudit. La primera conserva referencia a visita, credencial privada, pedido, OrderItem/producto cuando corresponde, estrellas, comentario, estado, fecha y clave/hash de idempotencia. Tiene restricciones únicas por cliente/tipo/consumo y por cliente/clave. Los índices por producto/estado y estado/fecha sostienen las consultas. Un trigger PostgreSQL impide modificar campos originales; solo cambia el estado de moderación. ReviewAudit guarda cada transición administrativa y su motivo.

Notification Service: `migrations/202611290001_attention.sql`, aplicada de forma idempotente y transaccional al iniciar, crea customer_attention, attention_audit, attention_outbox y el registro notification_migration. Se conserva el mecanismo SQL/pg existente. La solicitud almacena propietario privado, visita y mesa obtenidos del servidor, motivo, comentario, estado/versión y fechas. Las transiciones generan auditoría y outbox dentro de la misma transacción; no dependen de que haya un navegador conectado.

El outbox envía `staff.attention.changed` a la sala autenticada del personal y `customer.attention.changed` solo a sockets del propietario cuyo acceso se vuelve a validar. Los payloads contienen únicamente eventId, id y version. El proceso reintenta eventos aún no publicados; una caída entre emitir y marcar puede reenviar el mismo eventId, que el cliente deduplica. Una reconexión siempre recupera la lista persistida, aunque un evento haya ocurrido sin receptores. No se añade una cola RabbitMQ ni se duplica Notification Service.

Para atención, Notification verifica la credencial mediante el contrato interno existente `/internal/customer/authorize` de Order, extendido de forma compatible con intent READ/CREATE y los identificadores de visita/mesa. CREATE vuelve a consultar Table Service y rechaza visita cerrada, credencial expirada/revocada o QR de origen revocado. READ conserva únicamente los permisos de consulta ya existentes. No hay acceso directo a tablas de otro servicio.

## Seguridad y límites de frecuencia

- Reseñas: un bloqueo transaccional por credencial serializa creación e idempotencia. Máximo cinco nuevas reseñas por minuto; recuperar una ya registrada con la misma intención no consume otro cupo.
- Atención: bloqueo transaccional por visita, clave única por credencial/idempotencia y deduplicación de solicitudes activas equivalentes. Máximo una activa por cliente, dos nuevas por cliente/minuto y diez por visita/minuto. Reintentos equivalentes recuperan la misma solicitud.
- El cliente no envía grantId, mesa, visita, estado de moderación ni marcas de tiempo. DTO estrictos rechazan campos extra, estrellas/motivos inválidos, caracteres de control y comentarios excesivos.
- Los comentarios se presentan como texto de React, sin HTML interpretado, y no se guardan en localStorage. Evita introducir datos personales. Los comentarios no se publican en los agregados del catálogo.
- El mozo utiliza su sesión existente y el administrador cookie HttpOnly/CSRF. Las claves internas nunca se incluyen en el frontend. Los endpoints GET privados llevan no-store.
- Los eventos privados no se emiten globalmente. El cliente no puede suscribirse a una mesa arbitraria ni a las solicitudes de otra credencial.
- La lista operativa del mozo devuelve hasta 500 solicitudes activas, ordenadas por antigüedad. Si se llega a ese volumen hará falta paginación operativa; el archivo administrativo ya tiene cursor y conserva los registros.

## Endpoints nuevos del Gateway

| Método y ruta | Acceso / función |
| --- | --- |
| GET /api/reviews/products?ids=uuid,uuid | Público, solo productId, count y average de aprobadas. Máximo 100 UUID. |
| GET /api/reviews/mine | Credencial privada: reseñas propias y consumos entregados elegibles de su visita. |
| POST /api/reviews | Credencial privada + Idempotency-Key UUID; `{kind:EXPERIENCE,stars,comment?}` o `{kind:PRODUCT,orderId,productId,stars,comment?}`. |
| GET /api/attention?before=uuid | Credencial privada: solicitudes propias de la visita, cursor y expiración del acceso. |
| POST /api/attention | Credencial privada CREATE + Idempotency-Key UUID; `{reason,comment?}`. Motivos HELP/CUTLERY/NAPKINS/ORDER/WATER/OTHER. |
| GET /api/staff/attention | Sesión de mozo: solicitudes PENDING/ATTENDING. |
| POST /api/staff/attention/:id/status | Sesión de mozo: `{status:ATTENDING|RESOLVED,expectedVersion}`. Repetir el mismo estado no duplica la transición. |
| GET /api/admin/reviews | Cookie administrativa: filtros kind/status/stars/productId/from/to/page. |
| POST /api/admin/reviews/:id/moderate | Cookie + CSRF: `{status:APPROVED|HIDDEN,reason}`. |
| GET /api/admin/attention | Cookie administrativa: status y before. |

Las rutas internas de Order/Notification no se publican desde Gateway. Socket.IO conserva `/staff/socket.io`: namespace raíz para personal y `/customer` para clientes, ambos autenticados. El frontend sincroniza de nuevo al conectar, recibir invalidaciones y volver de una desconexión, con consultas cada diez segundos como respaldo. Los estados de mayor versión no retroceden por una respuesta antigua.

## PowerShell y verificación

Para actualizar otra copia del proyecto ya configurada:

```powershell
Set-Location D:\saborfusion-restaurant
npm.cmd ci
docker compose config --quiet
npm.cmd run order:migrate
docker compose build order-service api-gateway notification-service
docker compose up -d --no-deps --no-build --wait --wait-timeout 180 order-service api-gateway notification-service
docker compose ps
# Solo si Vite no está ya abierto:
npm.cmd run dev:web
```

Carta http://localhost:5173; mozo http://localhost:5173/mozo; administrador http://localhost:5173/admin. En el celular, usa la dirección LAN vigente del QR en la misma red, no localhost. No regenerar QR 01/09, no volver a ejecutar admin:init ni reconstruir otros servicios. Se reutiliza BILLING_ADMIN_SERVICE_KEY para supervisión interna de Notification; el secreto ya existe y permanece en el servidor.

Pruebas de esta fase:

```powershell
npm.cmd run test:order:integration
npm.cmd run test --workspace @saborfusion/api-gateway
npm.cmd run test:notification
npm.cmd run test:integration --workspace @saborfusion/notification-service
npm.cmd run test:web
npm.cmd run build:web
npm.cmd run typecheck
npm.cmd run test:web:browser -- e2e/menu.spec.ts e2e/cart.spec.ts e2e/tables.spec.ts
# Crea y conserva dos pedidos de demostración, sus pagos y reseñas verificadas:
npm.cmd run test:feedback:browser
```

El E2E de escritorio y móvil emulado prueba solicitud privada/reconexión, pago compartido, comprobante parcial, cocina/entrega, invitación de reseñas y moderación. Identifica sus comentarios como demostración y los oculta con auditoría al terminar para que no alteren promedios públicos. Usa una cuenta administrativa temporal solo en un Gateway de loopback del proceso de pruebas, sin cambiar .env ni la cuenta real. Las suites de bases de datos utilizan `_test` y limpian únicamente sus fixtures. No se despliega ni se abren túneles.

## Límites

Los comentarios no tienen publicación pública ni edición posterior del cliente. No hay perfiles de usuario, recuperación de credenciales perdidas, notas de moderación públicas, análisis automático de contenido ni IA. Los límites de frecuencia son por credencial y visita, no equivalen a identificación física o control de identidades; el pago al finalizar sigue bloqueado. No hay estadísticas históricas globales de atención ni SLA prometido. La lista del mozo tiene límite de 500 activas y no se eliminan historiales automáticamente. No se probaron teléfonos físicos ni audio en dispositivos externos. No se integra Ollama, pagos bancarios o SUNAT.

Resultados reales: [verificación del paso 14](reviews-attention-verification-2026-11-29.md).
