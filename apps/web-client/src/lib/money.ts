const wholeSoles = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 0 });
export const MAX_PRICE_CENTS = 9_999_999_999;

// El contrato del menú expresa importes decimales como texto. Nunca multiplicar
// un importe decimal binario por 100 ni sumar precios de punto flotante.
export function priceToCents(price: string): number {
  if (!/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(price)) throw new Error('Precio PEN inválido');
  const [whole, fraction = ''] = price.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > MAX_PRICE_CENTS) throw new Error('Precio PEN inválido');
  return cents;
}

export function isValidPrice(price: string): boolean {
  try { priceToCents(price); return true; } catch { return false; }
}

export function formatCents(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error('Importe PEN inválido');
  return `S/ ${wholeSoles.format(Math.floor(cents / 100))}.${String(cents % 100).padStart(2, '0')}`;
}
