import {useCallback,useEffect,useState} from 'react';
import {adminRequest,AdminError} from './api';
export function useAdminData<T>(path:string,onUnauthorized:()=>void){
 const [data,setData]=useState<T|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[revision,setRevision]=useState(0);
 const refresh=useCallback(()=>setRevision(v=>v+1),[]);
 useEffect(()=>{let stopped=false;setLoading(true);setError('');void adminRequest<T>(path).then(value=>{if(!stopped)setData(value);}).catch(cause=>{if(!stopped){setError(cause instanceof Error?cause.message:'No se pudo consultar.');if(cause instanceof AdminError&&cause.status===401)onUnauthorized();}}).finally(()=>{if(!stopped)setLoading(false);});return()=>{stopped=true;};},[path,revision,onUnauthorized]);
 return {data,error,loading,refresh};
}
