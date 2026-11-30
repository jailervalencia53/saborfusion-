# Verificación Paso 10 — 29 de noviembre de 2026

Pruebas ejecutadas sobre el proyecto local y sus servicios Docker. Los recuentos corresponden a casos distintos, sin sumar nuevamente las repeticiones de una prueba.

| Comprobación | Resultado |
| --- | --- |
| Frontend Vitest: carta, carrito, checkout, QR y seguimiento | 73 aprobadas |
| Gateway: contratos, autorización y filtros | 27 aprobadas |
| Order: integración NestJS/PostgreSQL, propiedad, estados e historial/outbox | 16 aprobadas |
| Kitchen: integración PostgreSQL/RabbitMQ, recepción única, outbox, reintentos | 13 aprobadas |
| Notification: unidades, consumidor y Socket.IO real con fuente HTTP de prueba | 11 aprobadas |
| Navegador: regresión carta/carrito/QR, escritorio y móvil | 6 aprobadas |
| Navegador: seguimiento privado completo con Docker, proyecto mobile | 1 aprobada; ejecutada dos veces |
| **Total de casos distintos** | **147 aprobados** |

Compilación de los cuatro servicios modificados y frontend aprobada; `npm.cmd run typecheck` aprobado. Imágenes de Order, Kitchen, Notification y Gateway construidas y levantadas; `docker compose config --quiet` válido. No se reconstruyeron Menu, Table, PostgreSQL, Redis ni RabbitMQ.

## Evidencia de funcionamiento

El E2E entra por QR sin códigos, paga desde el carrito, abre Mis pedidos, recibe la recepción persistida, observa preparación por WebSocket, pierde conexión, recupera READY y observa DELIVERED después de confirmar desde el panel real del mozo. Dos clientes comparten mesa; A tiene dos pedidos y B uno. GET y suscripción al pedido ajeno son rechazados. El socket B no recibe ninguno de los identificadores privados de A.

Cada ejecución registró 10 frames privados de seguimiento observados y cero eventos de pedidos ajenos. Las dos ejecuciones dejaron seis pedidos nuevos DELIVERED, versión 3, con cuatro transiciones reales PENDING/PREPARING/READY/DELIVERED. Se verificaron en PostgreSQL los 24 eventos de historial, los 24 outbox de seguimiento publicados, seis order.created, seis order.ready y seis recepciones publicadas. Las visitas creadas por la prueba quedaron cerradas.

Pedidos de la última ejecución, utilizables para comprobación técnica autorizada en PostgreSQL:

- `af13e4de-7478-4a54-8558-76eff8d4a3ec`
- `88b43b24-5ce5-4352-aaf7-ca0e2ae447ee`
- `540cba3a-781f-4e34-b867-a28e94708a64`

Los identificadores no conceden acceso HTTP por sí solos. Las credenciales efímeras del navegador de prueba no se exportan.

Los tests de integración y componentes también cubren ACCEPTED, CANCELLED, vencimiento sin internet, revocación, eventos repetidos/fuera de orden, consulta de varios pedidos y aislamiento entre credenciales. No se afirma haber recorrido ACCEPTED/CANCELLED con pedidos de producción ni haber probado un teléfono físico.

## Conservación y acceso

Comparación de snapshots antes y después: **22 pedidos y 22 tickets previos conservados sin cambiar sus campos de estado, versión e importes auditados**; ahora 28 de cada uno por los seis ejemplos nuevos. Las diez mesas conservaron número, capacidad, estado y active. Los doce productos conservaron nombre, imagen y precio. No se tocaron fotografías, volúmenes ni QR.

Los QR exportados 01 y 09 siguen devolviendo 404; 02–08 y 10 resuelven 200. Los 22 tickets anteriores conservan receivedAt nulo. Las migraciones nuevas aparecen aplicadas, sin rellenar fechas históricas ficticias. GET /api/orders sin credencial devuelve 401; las rutas internas nuevas no se publican en Gateway. Ninguna de las cuatro claves de personal/servicio auditadas aparece en los bundles JavaScript del cliente.

Interfaz comprobada sin desborde horizontal a 320, 390, 768 y 1440 píxeles. Se conserva la identidad crema/café/mostaza y el sonido requiere activación manual.

Los nueve contenedores persistentes están **healthy**: api-gateway, menu-service, table-service, order-service, kitchen-service, notification-service, postgres, redis y rabbitmq. Carta accesible en 5173 mediante el Vite existente; mozo comparte /mozo. Cocina se inicia con dev:kitchen en 5174 cuando se necesite.

Evidencia local sin claves: `.cache/step10-tracking-20261129/data-before.json`, `data-after.json`, `e2e-first.json`, `e2e.json` y `verification.json`. El verificador es de solo lectura en los servicios. Guía y comandos: [customer-tracking.md](customer-tracking.md).
