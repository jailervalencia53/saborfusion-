import { Board } from '../../../web-kitchen/src/App';
import {useEffect,useState} from 'react';
import {ProductImage} from '@/components/product-image';
import {RestaurantBrand} from '@/components/restaurant-brand';
import {getProduct} from '@/lib/api';
import './kitchen.css';
import './kitchen-design.css';

export function KitchenDishPhoto({id,name}:{id:string;name:string}){
  const [src,setSrc]=useState<string|null>(null);
  useEffect(()=>{const controller=new AbortController();setSrc(null);void getProduct(id,controller.signal).then(product=>{if(!controller.signal.aborted)setSrc(product.imageUrl);}).catch(()=>{/* La imagen nunca bloquea la preparación del pedido. */});return()=>controller.abort();},[id]);
  return <ProductImage src={src} name={name}/>;
}

export default function KitchenPanel({ token, onExit }: { token: string; onExit: () => void }) {
  return <div className="kitchen-workspace"><Board token={token} onExit={onExit} brand={<a href="/personal" className="personal-brand" aria-label="Saborfusión Personal"><RestaurantBrand/></a>} renderDish={item=><KitchenDishPhoto id={item.productId} name={item.name}/>}/></div>;
}
