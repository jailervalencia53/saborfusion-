import {lazy,Suspense,useCallback,useEffect,useState} from 'react';
import {ChartNoAxesCombined,UtensilsCrossed,BookOpen,QrCode,Star,Receipt,Users,LogOut,Package} from 'lucide-react';
import {RestaurantBrand} from '@/components/restaurant-brand';
import {Button} from '@/components/ui/button';
import {adminRequest,type AdminSession} from './api';
import AdminSummary from './summary';
import './styles.css';
const Products=lazy(()=>import('./products'));
const Pantry=lazy(()=>import('./pantry'));
const Sections=lazy(()=>import('./sections'));
const Documents=lazy(()=>import('@/billing/admin-documents').then(m=>({default:m.AdminDocuments})));
const navigation=[['Resumen general',ChartNoAxesCombined],['Productos',UtensilsCrossed],['Insumos',Package],['Categorías',BookOpen],['Mesas y QR',QrCode],['Reseñas',Star],['Comprobantes',Receipt],['Personal',Users]] as const;
export default function AdminPanel({initialSession,onAccessClosed}:{initialSession?:AdminSession;onAccessClosed?:()=>void}={}){
 const [session,setSession]=useState(initialSession??null),[section,setSection]=useState<string>('Resumen general'),[error,setError]=useState('');
 const closed=useCallback(()=>{setSession(null);onAccessClosed?.();},[onAccessClosed]);
 useEffect(()=>{if(initialSession)return;void adminRequest<AdminSession>('/auth/session').then(setSession).catch(closed);},[initialSession,closed]);
 useEffect(()=>{if(!session)return;const timer=setTimeout(closed,Math.max(0,Date.parse(session.expiresAt)-Date.now()));return()=>clearTimeout(timer);},[session,closed]);
 if(!session)return <div className="admin-app"><main className="admin-main"><h1>Administración</h1><a href="/personal">Ingresar desde Saborfusión Personal</a></main></div>;
 return <div className="admin-app"><header className="admin-top"><a className="brand" href="/"><RestaurantBrand/></a><div><span>{session.username}</span><Button variant="outline" onClick={()=>void adminRequest('/auth/session','DELETE',undefined,session.csrf).then(closed).catch(e=>setError(String(e)))}><LogOut size={16}/>Salir</Button></div></header><main className="admin-main"><div className="admin-title"><span className="eyebrow">Saborfusión Restaurant · El cuidado detrás de cada detalle</span><h1>Administración</h1></div><nav className="admin-navigation" aria-label="Administración">{navigation.map(([name,Icon])=><button key={name} aria-current={section===name?'page':undefined} onClick={()=>setSection(name)}><Icon size={25}/><span>{name}</span></button>)}</nav>{error&&<p role="alert">{error}</p>}<section className="admin-section" key={section}><header className="admin-section-title"><h2>{section}</h2></header><Suspense fallback={<p role="status">Consultando información…</p>}>{section==='Resumen general'?<AdminSummary onUnauthorized={closed}/>:section==='Productos'?<Products csrf={session.csrf} onUnauthorized={closed}/>:section==='Insumos'?<Pantry csrf={session.csrf} onUnauthorized={closed}/>:section==='Comprobantes'?<Documents csrf={session.csrf} onUnauthorized={closed}/>:<Sections section={section} csrf={session.csrf} onUnauthorized={closed}/>}</Suspense></section></main></div>;
}
