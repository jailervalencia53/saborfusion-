import { createHash, randomBytes } from 'node:crypto';
export const QR_TOKEN_PATTERN = /^[0-9a-f]{64}$/;
export function newQrToken(): string { return randomBytes(32).toString('hex'); }
export function hashQrToken(token: string): string { return createHash('sha256').update(token).digest('hex'); }
export function tableLabel(number: number): string { return String(number).padStart(2, '0'); }
