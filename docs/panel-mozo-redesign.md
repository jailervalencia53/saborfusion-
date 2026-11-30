# Panel del mozo renovado — 30/11/2026

Entrar por `http://localhost:5173/personal`, seleccionar Mozo y usar su contraseña. El panel permanece en el frontend existente y conserva los permisos del mozo. Para celulares/tablets de la red se usa la IP LAN del servidor, con los orígenes ya configurados; no localhost.

## Uso

- Fondo: `/images/videos/portada2.mp4`, sin sonido, reproducción automática y en bucle. Se usa el póster existente y se respeta `prefers-reduced-motion`. Diseño espresso, marfil y dorado de la carta/Personal, sin nuevas fotografías.
- **Mesas** muestra las diez tarjetas y distingue libres y consumiendo. Las ocupadas muestran la hora de apertura de la visita y los comensales registrados. Al tocar una mesa se abre una ventana flotante; los pedidos aparecen antes de los controles de gestión para agilizar la atención.
- La ventana muestra fecha/hora de llegada (`DiningSession.openedAt`, zona America/Lima), cantidad de pedidos, número corto real, platos, cantidades, observaciones, estado, precios históricos, importe acreditado y métodos de pago. Los métodos mixtos se muestran juntos; los importes se calculan en céntimos enteros y las aportaciones compartidas se agrupan por método sin duplicar importes.
- **Imprimir** junto a una boleta/factura emitida abre su PDF protegido de 80 mm, con su numeración guardada y los datos del receptor cuando existen. No genera otro documento ni inventa numeración. Si el pedido no tiene comprobante, se informa explícitamente. El navegador debe permitir la ventana del PDF; se imprime desde el visor.
- **Avisos de cocina** y **Llamadas de clientes** tienen accesos separados y contadores. Las llamadas conservan Atender → Resolver, versiones y tiempos reales. Ver mesa permite ir directamente a la mesa del aviso.
- **Activar sonido** requiere un clic inicial y reproduce una prueba breve. Los avisos de cliente y cocina usan tonos diferentes. Se deduplican por solicitud/evento; la sincronización HTTP recupera novedades después de cortes, además de Socket.IO. El sonido puede silenciarse. El volumen/salida física dependen del dispositivo.
- Los avisos de cocina se pueden descartar sin borrar pedidos. Se archivan automáticamente después de confirmar la entrega. Liberar una mesa sigue bloqueado si hay pedidos sin terminar o pagos pendientes. Los QR siguen bajo control exclusivo de Administración.

## Contratos y seguridad

Order Service sigue siendo fuente de verdad de pagos, cuentas compartidas y documentos. Se amplió `GET /internal/staff/orders?tableId=...`, conservando su credencial interna, para devolver totales en texto, métodos/importes acreditados y metadatos de comprobantes. No devuelve credenciales, receptor fiscal ni snapshots completos.

Nuevo `GET /api/staff/documents/:id/print` → `GET /internal/billing/staff/documents/:id/print`: Gateway valida la sesión del mozo y añade su identidad/claves internas. El propietario valida visita vigente y documento no anulado; genera ticket de 80 mm y registra la solicitud de impresión en DocumentAudit. El endpoint JSON privado anterior conserva sus restricciones. No es una confirmación de impresión física ni habilita emitir/anular documentos al mozo.

Nuevo `DELETE /api/staff/notifications/:id`, autenticado: archiva el aviso. `staff_notification.archived_at` se añade idempotentemente en el arranque; el evento original se conserva como registro de deduplicación. Un reenvío RabbitMQ no lo vuelve a insertar ni mostrar. La entrega confirmada archiva los avisos correspondientes al pedido.

La campanita reutiliza `/api/attention`, `/api/staff/attention` y el evento privado de personal `staff.attention.changed`; no se creó otro Notification Service ni se emitieron eventos públicos. La primera solicitud de una lista previamente vacía también se reconoce al recuperar por HTTP.

## Limpieza solicitada

Se dejó un aviso de cocina visible, priorizando un pedido todavía READY si estaba disponible. Se archivaron 26 avisos anteriores. Antes se guardó un respaldo en `backups/avisos-cocina-*.json`. Se conservaron pedidos, estados, pagos, comprobantes, QR y fotografías; no se vaciaron colas ni volúmenes.

## Comprobaciones

128 pruebas frontend, 56 Gateway, 68 de integración de Order Service, 12 unitarias de Notification y 9 de integración de Notification aprobadas durante esta actualización. El navegador se probó en escritorio y móvil con PostgreSQL `_test`, HTTP y Socket.IO reales: detalle de visita con tres pedidos y métodos diferentes, PDF autenticado, campanita → aviso/tono → Atender/Resolver y tono de cocina sin repetirse ante evento duplicado. Las visitas/autorizaciones de ese recorrido son fixtures controladas; no se crearon pedidos en las bases del restaurante. El audio se verificó con Web Audio, sin afirmar una medición de los altavoces físicos.

```powershell
npm.cmd run test:web
npm.cmd run build:web
npm.cmd run test:waiter:browser
docker compose ps
```

El E2E requiere Vite activo en `127.0.0.1:5173`, Edge y PostgreSQL/Redis de Docker. Las capturas quedan en `.cache/waiter-preview/`. Se actualizaron únicamente las imágenes de Order Service, Gateway y Notification Service; los demás servicios se conservaron.
