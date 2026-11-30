import { normalize } from './policy';

export function serviceHelp(message: string): string | undefined {
  const question = normalize(message).trim();

  if (/\b(?:otro pedido|pedido nuevo|nuevo pedido|pedido adicional|segundo pedido|agreg\w* (?:un |mi )?pedido|volver a (?:pedir|hacer un pedido)|pedir (?:de ?nuevo|otra vez|otra cosa)|repetir (?:un |el |mi )?pedido)\b/.test(question)) {
    return 'Puedes hacer otro pedido durante la misma visita. En la misma pestaña, vuelve a la carta, agrega los platos o bebidas y abre Mi pedido → Revisar pedido. Confirma el pago de esta nueva selección. Los pedidos ya confirmados se ven por separado en Mis pedidos.\nSi aún tienes un pago pendiente, pulsa Recuperar estado del pago antes de empezar otro.';
  }
  if (/\b(?:pago|cobro|solicitud)\b.{0,35}\b(?:pendiente|duplicad\w*|fall\w*|vencid\w*|no aparece)\b|\b(?:recuper\w*|ya pague|me cobraron)\b/.test(question)) {
    return 'Abre Mi pedido en la misma pestaña del QR y pulsa Recuperar estado del pago. Si ya se confirmó, puedes ver el pedido en Mis pedidos. Si elegiste efectivo, espera la confirmación del personal. Pide ayuda antes de iniciar otro pago si todavía no aparece el resultado.';
  }
  if (/\b(?:divid\w*|compart\w*)\b.{0,32}\b(?:pago|cuenta|seleccion)\b|\bcuenta (?:compartida|dividida)\b|\bpagar por separado\b/.test(question)) {
    return 'Desde Mi pedido, revisa tu selección y crea la solicitud de pago. Mientras está pendiente, pulsa Compartir selección y dividir el pago. Las personas de la mesa pueden entrar a Mi cuenta y pagar sus aportes. El pedido pasa a cocina cuando se completa el importe de la selección.';
  }
  if (/\b(?:boleta|factura|comprobante|recibo|ticket)\b/.test(question)) {
    return 'En Mi pedido, pulsa Revisar pedido y elige Boleta o Factura antes de pagar. La boleta puede salir a Público general según los requisitos del formulario. Para factura, completa RUC y razón social en el formulario. Al confirmar el pago puedes abrir y descargar el comprobante desde tu pedido. Es de demostración. Ingresa tus datos solo en el formulario de pago.';
  }
  if (/\b(?:pagar|pagos?|pague|pagando|pagare|efectivo|yape|plin|tarjeta|cobr\w*)\b/.test(question)) {
    return 'Abre el QR de tu mesa, agrega lo que deseas y entra a Mi pedido → Revisar pedido. Elige el comprobante y la forma de pago:\n• Yape, Plin o tarjeta simulados: selecciona el método, pulsa Continuar al pago simulado y luego Simular pago digital. No hay cobro bancario.\n• Efectivo con el personal: pulsa Solicitar pago en efectivo y espera su confirmación.\nEn Mi cuenta, si el pago está dividido, verás Yape, Plin o tarjeta simulados, o efectivo. La selección completa pasa a cocina al confirmarse el pago.';
  }
  if (/\b(?:donde|estado|seguimiento|ver|consult\w*|rastre\w*|seguir|demora|cuando)\b.{0,35}\b(?:mi pedido|mis pedidos|pedido que hice)\b|\b(?:pedido|orden)\b.{0,22}\b(?:estado|seguimiento)\b/.test(question)) {
    return 'En la misma pestaña donde abriste el QR, pulsa Mis pedidos. Ahí puedes revisar los pedidos confirmados y ver si cocina los recibió, los está preparando o ya están listos. Puedes pulsar Actualizar pedidos.';
  }
  if (/\b(?:cancel\w*|anul\w*)\b.{0,28}\b(?:pedido|pago|solicitud)\b/.test(question)) {
    return 'Si el pago está pendiente, abre Mi pedido y pulsa Cancelar solicitud de pago cuando aparezca esa opción. Para un pedido ya confirmado, pide ayuda al personal y revisa su estado en Mis pedidos.';
  }
  if (/\b(?:llamar al mozo|solicitar atencion|pedir ayuda al personal)\b/.test(question)) {
    return 'Desde la carta abierta con el QR de tu mesa, pulsa Solicitar atención y elige el motivo. El personal recibirá la solicitud de tu mesa.';
  }
  if (/\bqr\b|\b(?:acceso|visita|ordenar)\b.{0,24}\bmesa\b|\b(?:para|pedido para) llevar\b/.test(question)) {
    return 'Escanea el QR vigente de tu mesa para abrir la carta y vincular tu visita. Mantén esa pestaña para pedir y ver tus pedidos. Si el acceso no se activa, pulsa Comprobar mesa o pide ayuda al personal. Para llevar, consulta al personal.';
  }
  if (/\b(?:agreg\w*|anad\w*|sum\w*|pon\w*)\b.{0,32}\b(?:carrito|platos?|productos?|unidades|mas|al pedido)\b/.test(question)) {
    return 'En la carta o en una sugerencia del asistente, pulsa Agregar al carrito. Abre Mi pedido para ajustar cantidades y observaciones. Si el pedido anterior ya está confirmado, agrega los platos a una nueva selección para esa misma visita. Si hay un pago pendiente, pulsa Recuperar estado del pago antes de cambiar el carrito.';
  }
  if (/\b(?:como|pasos para|ayuda para)\b.{0,25}\b(?:pedir|ordenar|(?:hacer|hago|empiezo) (?:un|mi|el) pedido|enviar (?:un |mi )?pedido)\b|^(?:quiero|necesito) (?:pedir|ordenar)[.?!]*$/.test(question)) {
    return 'Escanea el QR de tu mesa y agrega los platos o bebidas de la carta. Abre Mi pedido, revisa cantidades y pulsa Revisar pedido. Elige el comprobante y confirma el pago según el método elegido. Cuando se confirme, podrás seguir el pedido en Mis pedidos.';
  }
  if (/^(?:hola|buenas|buen(?:os dias|as tardes|as noches))[.!?\s]*$|\b(?:que puedes hacer|como funciona (?:el |este )?sistema|que sabes hacer|como me puedes ayudar)\b/.test(question)) {
    return 'Puedo consultar los platos, bebidas y categorías que están disponibles ahora, comparar precios y sugerirte opciones según tu presupuesto. También puedo consultar los platos más y menos vendidos y los mejor valorados, y guiarte para agregar al carrito, pagar, dividir la cuenta y hacer otro pedido durante la misma visita.';
  }
}
