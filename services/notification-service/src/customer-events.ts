import Joi from 'joi';
export type TrackingEvent={eventId:string;type:'order.tracking.changed'|'order.kitchen.received';version:1;orderId:string;occurredAt:string;clientGrantId?:string;orderVersion?:number};
const uuid=Joi.string().guid({version:['uuidv4']}).required();
const schema=Joi.object({eventId:uuid,type:Joi.valid('order.tracking.changed','order.kitchen.received').required(),version:Joi.valid(1).required(),orderId:uuid,occurredAt:Joi.string().isoDate().required(),clientGrantId:Joi.when('type',{is:'order.tracking.changed',then:uuid,otherwise:Joi.forbidden()}),orderVersion:Joi.when('type',{is:'order.tracking.changed',then:Joi.number().integer().min(0).required(),otherwise:Joi.forbidden()})}).required();
export function parseTracking(content:Buffer,messageId?:string):TrackingEvent|null{
  if(content.length>4096)return null;
  try{const {value,error}=schema.validate(JSON.parse(content.toString()),{convert:false});return !error&&value.eventId===messageId?value:null;}catch{return null;}
}
