# Verificación del panel único del mozo — 29 de noviembre de 2026

El panel anterior de administración se sustituyó por `/mozo` dentro de `apps/web-client`. Conserva el acceso de personal existente (`STAFF_ACCESS_KEY`), sin solicitar una clave administrativa adicional. La carta y cocina mantienen sus funciones. Guía de uso y contratos: [staff-service.md](staff-service.md).

## Cambios

- `apps/web-client/src/waiter/`: panel, API tipada, estilos y pruebas. Permite abrir visita con personas, revisar pedidos actuales/históricos, recibir avisos, entregar y cerrar sin pendientes detectados. Diseño responsive con estilos y fuentes existentes.
- `apps/web-client/src/app.tsx`, `vite.config.ts`, `.env.example` y dependencias: ruta con carga diferida y proxy Socket.IO. Se retiraron los componentes de administración y avisos duplicados. `/admin/tables` conduce a `/mozo`.
- `apps/web-staff/src/main.tsx`: redirección de compatibilidad. Pruebas Playwright ajustadas al panel único. `dev:staff`/`build:staff` en el `package.json` raíz apuntan a web-client.
- `services/table-service/`: personas en sesión, migración aditiva, apertura validada por capacidad, rutas internas de apertura/cierre y credencial de escritura separada. Las sesiones anteriores conservan `guestCount=null`.
- `services/notification-service/`: operaciones del mozo autenticadas, verificación de todos los pedidos de la visita antes de cerrar, paginación y evento `staff.tables-changed`.
- `apps/api-gateway/src/staff/staff.controller.ts`: nuevas rutas de apertura/cierre hacia Notification Service.
- `compose.yaml`, `.env.example`, `infrastructure/init-env.cjs`: nuevo permiso interno `TABLE_WAITER_SERVICE_KEY`, origin de 5173 y generación de valores ausentes. Se conservan secretos previos. Documentación actualizada en README y guías de servicios.

## Resultados ejecutados

| Comprobación | Resultado |
| --- | --- |
| Vitest de web-client | 49 aprobadas |
| Unitarias de Notification Service | 8 aprobadas |
| Integración de Table Service en su base `_test` | 12 aprobadas |
| Pruebas de API Gateway | 22 aprobadas |
| Playwright del mozo, incluida escritura real | 3 aprobadas |
| Regresión de carta, carrito y QR en Edge escritorio/móvil | 6 aprobadas |
| Total de esta selección | **100 aprobadas** |
| Compilación de web-client, redirección web-staff, Table, Notification y Gateway | Correcta |
| Typecheck raíz y `docker compose config --quiet` | Correctos |
| Migración en PostgreSQL del entorno local | Aplicada |
| Búsqueda de valores secretos locales en bundles de los tres frontends | Ninguno encontrado |

La primera ejecución del flujo de escritura falló por un selector ambiguo de mesa que también coincidía con un aviso histórico. Se corrigió para buscar dentro de la región de mesas; la segunda ejecución completó las tres pruebas. No hubo pedido creado en el intento fallido.

Se comprobaron rechazo de escrituras sin autenticación, token de cocina sin permiso del mozo, claves internas de lectura sin permiso de escritura, capacidad excedida, cantidades y campos inválidos, cambio de sesión, cierre bloqueado con pedidos pendientes, paginación y fallo de dependencias sin cerrar. Las pruebas de componentes cubren historial de solo lectura, errores, desconexión y cierre después de entregar.

El E2E abrió mesa 10 para dos personas mediante el panel y comprobó otra pantalla conectada. Creó el pedido `8e4e4d5d-cef3-4f34-bf5b-533361f8b728` por S/ 60,00, lo pasó por cocina, simuló desconexión/reconexión del segundo navegador, recibió el aviso sin duplicación, entregó y cerró la visita. PostgreSQL confirmó `guestCount=2`, estado CLOSED y capacidad intacta de 8 personas.

## Datos y contenedores

La comparación de snapshots previos/posteriores conservó los 13 pedidos y 13 tickets anteriores, sin modificar sus estados, versiones o totales. Se conservan las diez mesas con sus capacidades/actividad y los doce productos con precios e imágenes. El entorno queda con **14 pedidos y 14 tickets** por el único pedido de prueba añadido, DELIVERED. Las consultas pueden expirar visitas antiguas según el comportamiento ya existente.

Se reconstruyeron únicamente Table Service, Notification Service y Gateway. Los nueve servicios persistentes están running/healthy: PostgreSQL, Redis, RabbitMQ, Menu, Table, Order, Kitchen, Notification y Gateway. No se eliminaron datos, volúmenes o QR ni se cambiaron configuraciones globales. Los servidores Vite de las pruebas se detuvieron al finalizar; 5173 y 5175 quedaron sin listener.

Los snapshots, la comprobación de migración/personas y el resultado sin secretos están en `.cache/unify-waiter-20261129/`, ignorado por Git. Captura del panel en `apps/web-staff/test-results/`; los resultados de navegador son artefactos locales.

## Límites

Esta fase no implementa pago previo, autorización automática QR, cuentas separadas ni usuarios individuales. El carrito todavía requiere el código de cliente anterior; su emisión es técnica mediante API, sin controles en el panel del mozo. No se regeneraron los QR revocados de mesas 01 y 09.

El bloqueo de cierre consulta pedidos y después cierra la sesión por HTTP; no garantiza atomicidad ante un pedido concurrente. Se requiere coordinar esa carrera antes de habilitar pedidos automáticos con pago. Los permisos de administración técnica permanecen protegidos por sus claves; el mozo no recibe esas claves.

Se probó navegador móvil emulado, no una tablet física en otra red. No se ejecutó toda la suite de servicios no modificados ni se reconstruyeron esos servicios.
