# Resultados de la fase de cocina

Fecha: 23 de noviembre de 2026, America/Lima.

| Componente comprobado | Pruebas aprobadas |
| --- | ---: |
| Kitchen Service: unitarias | 5 |
| Kitchen Service: integración PostgreSQL/RabbitMQ/Socket.IO | 10 |
| Order Service: unitarias | 4 |
| Order Service: integración PostgreSQL y contrato interno de cocina | 8 |
| API Gateway: HTTP y configuración | 22 |
| Web Kitchen: renderizado, acciones y reconexión | 7 |
| E2E real: monitor y tablet emulada | 2 |
| Total ejecutado en componentes modificados | 58 |

No se ejecutó nuevamente la suite completa anterior de 95 pruebas: no se reconstruyeron ni probaron innecesariamente Menu Service, Table Service o la carta. El E2E sí utiliza la carta existente para crear pedidos reales. Las compilaciones de Kitchen Service, Order Service, Gateway y Web Kitchen finalizaron correctamente. La instalación npm y la construcción de imágenes modificadas también finalizaron correctamente.

Las migraciones aditivas crearon `KitchenTicket`/`InboxEvent` en la base propia de cocina y agregaron `Order.version` con valor inicial 0. Se desplegaron tanto en desarrollo como en las bases `_test`. No se reinicializó ninguna base ni se eliminó ningún pedido del restaurante.

La integración de Kitchen utilizó RabbitMQ real y colas/exchange exclusivos con nombres aleatorios, junto con PostgreSQL `_test` y contratos HTTP controlados. Se comprobaron redelivery, deduplicación de evento y pedido, reintentos, DLQ, reconexión del consumidor y autenticación/revocación/origen de Socket.IO. Se forzó un fallo transaccional del inbox: ticket e inbox se revirtieron, el mensaje quedó recuperable y su reproducción posterior creó un solo ticket. Los fixtures y las colas exclusivas se limpiaron al finalizar; no se borraron colas reales ni se reinició el broker.

El contrato real de Order se comprobó con bloqueo de fila, comparación de versión y comandos concurrentes. Los cambios antiguos no pueden regresar READY a PREPARING. Los errores 500 registrados por la prueba de rollback de outbox de Order son esperados y esa prueba pasó.

El E2E pasó con Edge en **1600×1100** y tablet emulada de **1024×768**. En ambos casos: acceso de personal, recuperación inicial, creación real desde el carrito, notificación de nuevo pedido, activación de sonido, inicio de preparación, pérdida de red, cambio a READY desde otra sesión autenticada, reconexión y confirmación en ambas bases. Se corrigieron durante la verificación un localizador del texto de conexión y el nombre accesible del botón de salida en tablet. La ejecución final completa pasó en 17,8 segundos.

Estado persistente final observado:

- Order Service: **4 PENDING originales y 4 READY nuevos de demostración**.
- Kitchen Service: **4 PENDING y 4 READY**, un único ticket por pedido.
- Cada uno de los cuatro pedidos originales conserva versión 0 y tiene un evento en inbox, sin avanzar su estado.
- Los pedidos nuevos usados por los E2E permanecen guardados; no se borran al finalizar.
- `order.created`: 0 mensajes pendientes y un consumidor.
- `kitchen.order.created.retry`: 0 mensajes pendientes y un consumidor.
- `kitchen.order.created.dead`: 0 mensajes pendientes.

Ejemplo real verificado en READY en ambas bases, versión 2:

```powershell
node infrastructure/verify-kitchen.cjs 918dc0ea-48e6-4e3d-a437-4479beb4d5fe
node infrastructure/verify-kitchen.cjs existing
```

`docker compose config --quiet` es válido. Gateway, Menu, Table, Order, Kitchen, PostgreSQL, Redis y RabbitMQ aparecen saludables. Los cuatro inicializadores terminaron con código 0. Kitchen reportó `status:ok`, `consumer:connected`, `orders:connected`. PostgreSQL, Redis, RabbitMQ, Menu Service y Table Service conservaron sus contenedores; los volúmenes existentes se conservaron.

Se verificó que el bundle de Web Kitchen no contiene los valores reales de la clave de personal, clave interna ni contraseña PostgreSQL. `.env`, archivos privados de `.cache`, código Prisma generado y resultados de pruebas están ignorados en Git. Las credenciales reales nunca se incorporaron a capturas o trazas; las capturas explícitas guardadas en `apps/web-kitchen/test-results` muestran únicamente el pase autenticado.

El servidor Vite de cocina que iniciaron las pruebas se detuvo al finalizar. Para abrirlo desde una terminal propia usar `npm.cmd run dev:kitchen` y visitar `http://127.0.0.1:5174`. La carta existente en 5173 se conserva si ya estaba ejecutándose.

No se probó una tablet física ni conectividad real desde otro equipo de la LAN. Los pasos para usar la IP de Windows, autorizar el origen, iniciar Vite en la interfaz de red y preparar HTTPS se documentan en [la guía de cocina](kitchen-service.md). No se modificaron reglas globales de Windows, WSL, Firewall ni Docker Desktop.
