# Verificación de la fase de pedidos

Fecha: 23 de noviembre de 2026 (America/Lima).

| Componente modificado | Pruebas aprobadas |
| --- | ---: |
| Order Service: unitarias | 4 |
| Order Service: integración PostgreSQL | 7 |
| Table Service: unitarias | 4 |
| Table Service: integración PostgreSQL | 11 |
| Gateway: HTTP y configuración | 19 |
| Frontend: unidad y componentes | 42 |
| Edge: escritorio y móvil emulado | 8 |
| Total | 95 |

Compilaciones de Order Service, Table Service, Gateway y frontend: correctas. Instalación npm y construcción de imágenes modificadas: correctas. `docker compose config --quiet`: válido. Migraciones desplegadas en bases de desarrollo y `_test`: correctas. No se ejecutaron compilaciones ni pruebas propias de Menu Service ni se reconstruyó infraestructura.

Se verificaron precios históricos y aritmética entera, productos agotados, datos extra, cantidades inválidas, credenciales vencidas/revocadas, sesiones cerradas, aislamiento entre clientes, concurrencia de claves de idempotencia, permisos de transición y estados terminales. El fallo de escritura de outbox se forzó mediante un trigger temporal exclusivamente en `_test`: produjo el 500 esperado y revirtió Order/OrderItem; luego se retiró el trigger. El fallo del publicador se probó con un doble controlado; la publicación final se comprobó además contra RabbitMQ real.

El E2E crea el pedido desde el carrito real, pierde deliberadamente la respuesta después de persistir, recarga, reintroduce la credencial y repite exactamente el cuerpo y la clave. Recupera el mismo pedido, vacía el carrito y comprueba los registros PostgreSQL y `publishedAt` después del publisher confirm real. No se ejecuta consumidor de cocina.

La primera ejecución detectó una prueba antigua ligada al QR exportado revocado de mesa 01. Se corrigió para descubrir un QR vigente sin cambiar códigos del restaurante. La repetición pasó en ambos tamaños y la ejecución final completa pasó sus ocho casos. Los QR exportados de mesas 01 y 09 devuelven 404; las otras ocho entradas verificadas devuelven 200. No se regeneraron códigos existentes.

Quedaron cuatro pedidos reales de demostración PENDING, mesa 01, S/ 38.00 cada uno y un evento `order.created` publicado por pedido. La sesión de prueba de mesa 01 permanece abierta. Identificadores y resultados están en `.cache/orders-verification.json`, ignorado en Git. Ejemplo comprobado:

```powershell
node infrastructure/order-e2e.cjs verify e00a79b1-9d7c-41ce-90cf-e7e68e190dce
```

Resultado: mesa 1, PENDING, 3800 céntimos, una línea, `eventPublished:true`. También se consultaron directamente Order/OutboxEvent mediante `infrastructure/inspect-orders.sql`.

Estado final: Gateway, Menu Service, Table Service, Order Service, PostgreSQL, Redis y RabbitMQ saludables. Los tres inicializadores de base terminaron con código 0. PostgreSQL, Redis, RabbitMQ y Menu Service conservan sus identificadores originales de contenedor; volúmenes conservados. SQL confirma mesas 01–07 con capacidad 4 y 08–10 con capacidad 8.

`GET http://127.0.0.1:3003/health` devolvió `status:ok`, `outbox:connected`. Frontend en `http://127.0.0.1:5173` devolvió HTTP 200. Las comprobaciones ejecutadas no sustituyen ensayos de producción, carga, fallos del host o transacciones distribuidas; los límites de autorización, expiración y entrega al menos una vez están en [la guía de Order Service](order-service.md).
