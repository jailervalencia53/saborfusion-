La boleta de demostración se emite al confirmar el pago, en la misma transacción PostgreSQL que registra el dinero y crea el pedido. Si la emisión falla, se revierte la operación completa. La restricción por pago impide duplicar boletas en reintentos o cobros concurrentes.

En el carrito, después de revisar el pedido, se elige Boleta o Factura. La boleta usa Público general cuando no se indican datos; nombre y DNI se ingresan antes del pago. La factura requiere RUC y razón social. Las reglas existentes de DNI obligatorio o por importe y dirección fiscal siguen aplicándose en el servidor. Los documentos siguen siendo de demostración, sin validez tributaria.

Para las cuentas divididas, el receptor se guarda al reservar cada pago y se emite un comprobante por aporte confirmado, exclusivo de su propietario. El pago parcial no envía el pedido a cocina; se mantiene el requisito de completar el importe de la selección.

El pago digital del carrito abre directamente el ticket confirmado. En Mi cuenta, el pago digital de un aporte abre su comprobante; los pagos en efectivo lo muestran después de la confirmación del personal y la sincronización. Caja y el cliente consultan el mismo registro y PDF, con permisos diferentes.

Los pedidos y comprobantes anteriores se conservan. No se emiten boletas retrospectivas masivamente: para un pago histórico sin comprobante se mantiene la emisión explícita autorizada, con sus validaciones, sin inventar documentos.

Verificación:

```powershell
npm.cmd run test:web
npm.cmd run build:web
npm.cmd run test --workspace @saborfusion/order-service
npm.cmd run test:order:integration
node infrastructure/receipt-payment-browser.cjs
```

La prueba de navegador usa la base PostgreSQL terminada en `_test`, acceso de mesa simulado y platos reales de Menu Service. Comprueba DNI previo al pago, emisión automática, PDF privado y reintento sin duplicación. Elimina únicamente sus registros temporales identificados por una visita aleatoria en esa base de pruebas.

La migración `20261130070000_payment_receipt` agrega únicamente `SharedPart.receipt` nullable. Los datos del comprobante de un pago individual se conservan dentro de la solicitud privada de Checkout; no se incluyen en el evento público de cocina.
