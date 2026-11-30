# Verificación del paso 14 — 29 de noviembre de 2026

## Pruebas ejecutadas

| Suite | Resultado final |
| --- | --- |
| Frontend: unidades/componentes, incluidos once casos de reseñas/atención y participación compartida | 102 aprobadas |
| API Gateway: contratos, permisos, credenciales y CSRF | 46 aprobadas |
| Order + PostgreSQL `_test`: pedidos, pagos, cuentas, documentos y once casos de reseñas | 62 aprobadas |
| Notification: consumidores, autenticación y sockets existentes | 11 aprobadas |
| Notification + PostgreSQL `_test` y sockets: ocho casos nuevos de atención y persistencia previa | 9 aprobadas |
| Navegador: regresión carta/carrito/QR, escritorio y móvil | 6 aprobadas |
| Navegador con Docker real: paso 14 de escritorio y móvil emulado | 2 aprobadas |
| **Casos distintos ejecutados en esta fase** | **238 aprobados** |

No se suman repeticiones ni resultados históricos de otros pasos. Las primeras ejecuciones detectaron una incompatibilidad al leer el retorno void del bloqueo SQL, tipos ambiguos de un parámetro de transición PostgreSQL, un mock de Socket.IO incompleto y una expectativa de separador decimal distinta de es-PE. Se corrigieron. El primer E2E se detuvo por un selector ambiguo entre el mensaje de agradecimiento y el estado Pendiente de moderación; se hizo exacto y se repitió. La tabla corresponde a los resultados finales.

Compilaciones de Order, Gateway, Notification y frontend correctas. TypeScript estricto y Compose válidos. Migraciones aplicadas: `202611290005_customer_reviews` en Order real y `_test`; `202611290001_attention` en Notification real y `_test`. No se borraron ni reinicializaron bases o volúmenes.

## Comprobaciones de seguridad y negocio

Las pruebas verifican experiencia después de una entrega, rechazo sin consumo, unicidad/idempotencia concurrente, plato propio y pedido ajeno, producto histórico, promedios reales de aprobadas, QR revocado, validación de estrellas/comentarios/campos extra, moderación autorizada con auditoría y bloqueo de modificación de estrellas.

También se verificó en PostgreSQL la participación compartida: un abono PAID asociado a unidades de un pedido DELIVERED permite experiencia y solo esos productos. Se rechazan productos no pagados por ese participante y pedidos todavía READY. La lista elegible omite notas ajenas y GET del pedido privado sigue devolviendo 404. Una prueba de componentes recorre la invitación desde Mi cuenta hasta el envío de esa valoración sin consultar el pedido privado. El pago y la división no cambian.

Atención verifica persistencia, duplicados con la misma y diferentes claves, una solicitud activa, frecuencia, validación de mesa/motivo/versión, visita cerrada, QR revocado, privacidad entre clientes, permisos de mozo y administrador, PENDING → ATTENDING → RESOLVED, marcas de fecha y tiempos reales, Socket.IO privado, reconexión y lectura desde otra conexión PostgreSQL. El cliente no puede consultar solicitudes de otra credencial ni marcarse atendido por su cuenta.

Se ejecutaron regresiones reales y automatizadas de pago anticipado, cuentas compartidas, céntimos, idempotencia, comprobantes, outbox RabbitMQ, cocina y seguimiento. Las suites no modificadas de Menu, Table y Kitchen no se reconstruyeron ni se ejecutaron completas; sus endpoints y cocina/entrega participaron en los flujos reales.

## Flujo real de navegador

En las ejecuciones finales, cada navegador abrió una visita nueva con QR vigente de mesa 10. Solicitó cubiertos; el mozo vio el aviso sin recargar, marcó Atender y Resolver y el cliente vio ambos cambios. Con el cliente desconectado se registró otra solicitud de demostración desde el proceso de prueba usando su propia credencial; al volver a conectar recuperó el registro y sus cambios de estado. Otro cliente de la misma mesa recibió una lista privada vacía.

Después se compartió un Lomo saltado de S/ 38.00 desde el carrito y se dividió en S/ 12.67, S/ 12.67 y S/ 12.66. Yape y tarjeta simulados se confirmaron como cliente; el efectivo, desde `/mozo`. Se descargó un comprobante parcial privado. Solo al completarse el pago apareció un pedido y su evento `order.created`; cocina lo recibió, preparó y marcó listo, y el mozo confirmó entrega. Mis pedidos mostró Entregado.

El propietario valoró experiencia y plato; otro comensal no recibió esas reseñas. El administrador temporal aprobó la valoración del plato, se comprobó el promedio real en API y tarjeta, y después ocultó las dos reseñas con motivo. Se revisó también el historial administrativo de atención. La visita cerró con saldo cero. La cuenta administrativa real y .env no se modificaron; el Gateway administrativo de pruebas solo existió en loopback durante la ejecución.

| Ejecución final | Pedido conservado | Estado |
| --- | --- | --- |
| Escritorio | 4707e8ef-4e88-4262-8294-a0bf2800fc1c | DELIVERED, versión 3, S/ 38.00 |
| Móvil emulado | 5c7666d9-26bd-48a8-80b4-4f0d188ba451 | DELIVERED, versión 3, S/ 38.00 |

La primera ejecución del E2E ya había creado y entregado otros dos pedidos antes de detenerse por el selector: `6110dd86-efa9-464a-9121-d047c038a326` y `ca2ee037-933b-48cf-b0b1-297a0f995b4a`. También se conservaron, con su pago, comprobante e historial. Sus reseñas de demostración se ocultaron con auditoría; no se borraron para repetir la prueba.

## Datos finales comprobados

- Los **33 pedidos y 33 tickets anteriores** conservan sus campos auditados, sin pérdidas. Ahora existen **37 pedidos y 37 tickets**, por cuatro pedidos de demostración creados durante las dos ejecuciones. Los cuatro nuevos están DELIVERED y tienen exactamente un `order.created` publicado cada uno.
- Diez mesas y doce productos mantienen los campos auditados, incluidas capacidades, estado, active, precio e imageUrl. No se renombraron ni reemplazaron fotografías.
- Los QR exportados 01 y 09 siguen respondiendo 404; 02–08 y 10 responden 200. No se regeneró ninguno.
- Ocho solicitudes de atención reales de demostración están RESOLVED, con marcas de tiempo válidas. Existen 16 transiciones auditadas y 24 eventos de outbox publicados.
- Se conservan seis reseñas reales de los consumos de demostración: cuatro de experiencia y dos de plato. Todas quedan HIDDEN, con ocho decisiones de moderación auditadas en total. Durante la prueba se verificó aprobación y publicación del promedio; al terminar los doce productos vuelven a count 0 y average null. La carta presenta Sin valoraciones; no se publican opiniones de pruebas como reseñas de comensales.
- Gateway, Order y Notification responden health 200. Reseñas propias, atención, atención de mozos y las dos secciones administrativas responden 401 sin credencial/cookie.
- Los nueve contenedores continúan healthy. Solo se reconstruyeron/recrearon Order, Gateway y Notification. Se conservaron Kitchen, Menu, Table, PostgreSQL, Redis y RabbitMQ.

Evidencia local: `.cache/reviews-attention-20261129/`, con referencias antes/después, `verification.json`, informes E2E de escritorio/móvil, logs de pruebas, capturas y PDF de aportaciones. No se guardaron contraseñas del personal ni credenciales efímeras de clientes en los informes.

## Archivos principales

- Order nuevos: `src/reviews/reviews.ts`, `test/reviews.test.ts` y `prisma/migrations/202611290005_customer_reviews/migration.sql`. Modificados: esquema Prisma, AppModule, autorización interna compatible, indicador de elegibilidad en la consulta de cuentas y script de integración.
- Notification nuevos: `src/attention.ts`, `migrations/202611290001_attention.sql` y `test/attention.test.cjs`. Modificados: pool/transacciones del store, sockets privados y de personal, CustomerSource, main/ValidationPipe y package.json.
- Gateway nuevo: `src/feedback/feedback.controller.ts`. Modificados: AppModule y pruebas de autenticación/CSRF/contratos.
- Frontend nuevos: `src/feedback/{reviews.tsx,attention.tsx,admin.tsx,styles.css,feedback.test.tsx}` y `e2e/feedback.spec.ts`. Modificados: App, tarjetas/detalle, invitaciones en seguimiento/cuentas y paneles existentes de mozo/administrador. Se amplió el mock de Socket.IO del mozo para su conexión explícita y la suite de cuentas para participación en reseñas.
- Infra/documentación: Compose, .env.example, package-lock, scripts de pruebas y modo feedback del runner existente, README, esta verificación y la guía de uso. Sin nuevas aplicaciones ni microservicios.

## Límites

No se probó un celular físico, sonido en un dispositivo externo ni una impresora física. Los comentarios no se publican ni se editan por el cliente. No hay recuperación de una credencial perdida, identidades individuales del personal ni estadísticas históricas globales de atención. La lista del mozo limita 500 activas; el archivo administrativo tiene cursor. Los agregados de platos se actualizan al cargar/cambiar página o recuperar foco, sin push dedicado. Cerrar una visita conserva solicitudes anteriores que el personal todavía puede resolver; no habilita nuevas.

Ollama queda pendiente del paso 15. No se implementaron pagos reales, SUNAT ni otra modalidad de deuda. El pago al finalizar sigue bloqueado como en el paso 13.

Guía de uso, modelos, endpoints y comandos: [reviews-attention.md](reviews-attention.md).
