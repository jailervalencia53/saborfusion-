SELECT "id", "tableNumber", "status", "totalCents", "createdAt"
FROM "Order" ORDER BY "createdAt" DESC LIMIT 5;

SELECT "orderId", "type", "publishedAt", "attempts"
FROM "OutboxEvent" ORDER BY "createdAt" DESC LIMIT 5;
