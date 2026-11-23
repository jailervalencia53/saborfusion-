import Joi from 'joi';

export type ReadyEvent = { eventId: string; type: 'order.ready'; version: 1; occurredAt: string; orderId: string; tableId: string; tableNumber: number };

const uuid = Joi.string().guid({version: ['uuidv4']}).required();
const schema = Joi.object({
  eventId: uuid, type: Joi.valid('order.ready').required(), version: Joi.valid(1).required(),
  occurredAt: Joi.string().isoDate().required(), orderId: uuid, tableId: uuid,
  tableNumber: Joi.number().integer().min(1).max(999).required(),
}).required();

export function parseReady(content: Buffer, messageId?: string): ReadyEvent | null {
  if (content.length > 2048) return null;
  try {
    const {error, value} = schema.validate(JSON.parse(content.toString()), {convert: false});
    return !error && value.eventId === messageId ? value : null;
  } catch { return null; }
}
