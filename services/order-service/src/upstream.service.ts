import { Injectable, UnauthorizedException, ServiceUnavailableException, ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
export interface Access { grantId:string; diningSessionId:string; tableId:string; tableNumber:number; fulfillment:'DINE_IN'|'TAKEAWAY'; expiresAt:string }
export interface MenuProduct { id:string; name:string; price:string; available:boolean; currency:string }
@Injectable()
export class UpstreamService {
  constructor(private readonly config:ConfigService){}
  async access(token:string,intent:'CREATE'|'READ'):Promise<Access>{
    if(!/^[0-9a-f]{64}$/.test(token))throw new UnauthorizedException('Código de cliente inválido');
    const response=await this.request(`${this.config.getOrThrow<string>('TABLE_SERVICE_URL')}/internal/ordering/validate`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${this.config.getOrThrow<string>('TABLE_ORDER_SERVICE_KEY')}`},body:JSON.stringify({token,intent})});
    if(response.status===401||response.status===403)throw new UnauthorizedException('Autorización vencida, revocada o sesión cerrada');
    if(!response.ok)throw new ServiceUnavailableException('No se pudo validar la sesión');
    return response.json() as Promise<Access>;
  }
  async product(id:string):Promise<MenuProduct>{
    const response=await this.request(`${this.config.getOrThrow<string>('MENU_SERVICE_URL')}/products/${encodeURIComponent(id)}`);
    if(response.status===404)throw new ConflictException({code:'PRODUCT_UNAVAILABLE',message:'Un producto ya no está disponible. Actualiza el carrito.'});
    if(!response.ok)throw new ServiceUnavailableException('No se pudo consultar la carta');
    const product=await response.json() as MenuProduct;
    if(product.id!==id||!product.available||product.currency!=='PEN')throw new ConflictException('Producto no disponible');
    return product;
  }
  private async request(url:string,init:RequestInit={}){
    try{return await fetch(url,{...init,signal:AbortSignal.timeout(5000)});}catch{throw new ServiceUnavailableException('Servicio temporalmente desconectado; conserva tu selección e inténtalo de nuevo');}
  }
}
