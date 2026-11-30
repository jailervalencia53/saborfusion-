export const simulatedPaymentMethods = ['YAPE', 'PLIN', 'CARD'] as const;
export const settlementMethods = ['CASH', ...simulatedPaymentMethods] as const;
export type SettlementMethod = (typeof settlementMethods)[number];

export function isNamedDigitalPayment(method: unknown): boolean {
  return simulatedPaymentMethods.some(option => option === method);
}

const labels: Record<string, string> = {
  CASH: 'Efectivo',
  YAPE: 'Yape simulado',
  PLIN: 'Plin simulado',
  CARD: 'Tarjeta simulada',
  DEMO_DIGITAL: 'Digital simulado',
};

export function paymentMethodLabel(method: string): string {
  return Object.hasOwn(labels, method) ? labels[method]! : 'Método sin identificar';
}
