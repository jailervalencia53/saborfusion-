# Integración del avance de clase

Verificación final: 27 de noviembre de 2026, America/Lima. Origen: `jailervalencia53/saborfusion-`, revisión `c784ed682f1df9b2a1f08e3ef8185eb20ca9ee31`.

## Cambios incorporados

- Carta: composición editorial del hero, fotografías, distribución de tarjetas, estilos y textos de confirmación.
- Doce fotografías locales vinculadas a los platos de demostración, conservando sus precios.
- Alternativa criptográfica para generar UUID de idempotencia cuando `crypto.randomUUID` no está disponible.
- Panel de mozos en `apps/web-staff`, acceso temporal de rol waiter, avisos persistentes, recuperación tras reconexión y confirmación de entrega.
- Notification Service con PostgreSQL exclusivo y consumidor del evento `order.ready`.
- Publicación de `order.ready` en la misma transacción que marca READY; entrega READY → DELIVERED mediante HTTP interno autenticado.
- Endpoints internos de mesas para personal y filtro de cocina para sesiones cerradas. Este filtro oculta tickets sin borrar pedidos ni modificar su estado histórico.
- Avisos de cocina en administración de mesas, variables locales y configuración Compose.

Se excluyeron `vercel.json`, `apps/web-client/vercel.json` y `apps/web-kitchen/vercel.json`. No hay configuración activa ni despliegue de Vercel. Se omitió también `Nuevo Documento de texto.txt`, que estaba vacío.

## Respaldo y compatibilidad

Antes de sustituir archivos se guardaron los originales en `.cache/integration-github-20261126-234957/files`, con revisión de origen y manifiesto en `manifest.json`. El respaldo local está ignorado en Git. No es un respaldo completo de PostgreSQL: contiene archivos anteriores y las instantáneas de datos usadas para comparar.

Se conservaron los archivos locales que no venían en GitHub, las migraciones existentes, `.env`, los datos y los volúmenes. `init-env.cjs` agregó las variables nuevas y generó los secretos vacíos sin sustituir valores existentes.

Los ajustes adicionales fueron incluir los nuevos manifiestos de workspaces en los Dockerfiles modificados, adaptar el E2E de cocina al filtro de sesiones y al número variable de pedidos históricos, comprobar la fotografía real del Lomo saltado y desactivar trazas/capturas automáticas con credenciales en los tests de mozos. Se conservaron los estilos de clase.

## Resultados reales

| Comprobación | Aprobadas |
| --- | ---: |
| Carta: unidad y componentes | 42 |
| Pantalla de cocina: unidad y componentes | 7 |
| Notification: unitarias | 2 |
| Gateway: HTTP y configuración | 22 |
| Order: integración PostgreSQL y contratos internos | 8 |
| Kitchen: integración PostgreSQL, RabbitMQ y Socket.IO | 11 |
| Table: integración PostgreSQL | 11 |
| Notification: integración PostgreSQL | 1 |
| Order: unitarias | 4 |
| Kitchen: unitarias | 5 |
| Table: unitarias | 4 |
| Carta/carrito/QR/pedidos: E2E escritorio y móvil | 8 |
| Cocina: E2E monitor y tablet emulada | 2 |
| Mozos: acceso y E2E real con entrega | 2 |
| **Total** | **129** |

Instalación con `npm ci`, compilaciones de los ocho workspaces afectados, `npm.cmd run typecheck` y `docker compose config --quiet`: correctos. Las migraciones existentes no requirieron cambios. Se creó la base exclusiva de notificaciones sin reinicializar las demás bases. El error 500 forzado por el test de rollback de Order fue esperado y esa prueba aprobó.

El E2E de mozos comprobó rechazo de otra clave, creación de pedido, preparación, aviso en vivo, recuperación después de desconectarse, entrega confirmada, persistencia del aviso y cierre de acceso. El resto del navegador verificó carta, imágenes, teclado, responsive, carrito, QR e idempotencia ante respuesta perdida. Las pruebas de integración utilizaron bases `_test` y colas aisladas cuando correspondía.

Estado persistente final:

- Los **8 pedidos anteriores** y sus tickets conservan los identificadores, estados, versiones e importes comparados antes de la integración.
- Hay **13 pedidos y 13 tickets**. Las pruebas agregaron **5 pedidos de demostración**: 2 PENDING, 2 READY y 1 DELIVERED.
- Se conservan las **10 mesas**, sus identificadores, capacidades y condición activa. Las sesiones vencidas se procesan según las reglas existentes; las pruebas crean sesiones nuevas y cierran únicamente la sesión de entrega que abren.
- Se conservan los **12 productos y sus precios**; los 12 tienen fotografía local vinculada.
- Notification Service conserva **3 avisos** generados por las pruebas.
- `order.created`, `staff.order.ready`, `kitchen.order.created.retry` y `kitchen.order.created.dead` quedaron sin mensajes pendientes.

Las instantáneas y comparaciones están en `data-before.json`, `data-after.json` y `data-comparison.json` dentro del respaldo. `final-checks.json` registra las colas, avisos y ausencia de secretos reales en los tres bundles frontend.

Los **9 servicios persistentes** aparecen saludables y los **5 inicializadores** terminaron con código 0. PostgreSQL, Redis, RabbitMQ y Menu Service mantuvieron sus contenedores originales y volúmenes. Solo se reconstruyeron los servicios modificados o nuevos. Docker Desktop se inició desde su instalación existente; no se cambiaron configuraciones globales.

## Abrir las interfaces

Desde `D:\saborfusion-restaurant`, ejecutar cada comando en una terminal PowerShell independiente:

| Comando | Interfaz | Acceso |
| --- | --- | --- |
| `npm.cmd run dev:web` | http://127.0.0.1:5173 | Carta pública; mesas en `/admin/tables` |
| `npm.cmd run dev:kitchen` | http://127.0.0.1:5174 | `KITCHEN_STAFF_ACCESS_KEY` del `.env` local |
| `npm.cmd run dev:staff` | http://127.0.0.1:5175 | `STAFF_ACCESS_KEY` del `.env` local |

Las claves son distintas y se introducen en los formularios; no se incluyen en código frontend ni se guardan en el navegador. Detener cada servidor con Ctrl + C. Los Vite de las pruebas se detuvieron al finalizar para dejar libres esos puertos.

La revisión usó tablet emulada, sin probar un equipo físico adicional de la LAN ni un hosting externo. El despliegue se decidirá posteriormente. Más detalles del flujo en [la guía de mozos](staff-service.md) y de red local en [la guía de cocina](kitchen-service.md).
