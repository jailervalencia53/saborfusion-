export const simulatedPaymentMethods = ['YAPE', 'PLIN', 'CARD'] as const;
export const cashierPaymentMethods = ['CASH', ...simulatedPaymentMethods] as const;

export const paymentMethodLabels = {
  CASH: 'Efectivo',
  YAPE: 'Yape simulado',
  PLIN: 'Plin simulado',
  CARD: 'Tarjeta simulada',
  DEMO_DIGITAL: 'Digital simulado',
} as const;

export type PaymentMethod = keyof typeof paymentMethodLabels;

export function isPaymentMethod(value: unknown): value is PaymentMethod {
  return typeof value === 'string' && Object.hasOwn(paymentMethodLabels, value);
}

export function paymentMethodLabel(value: string): string {
  return isPaymentMethod(value) ? paymentMethodLabels[value] : 'Método sin identificar';
}
