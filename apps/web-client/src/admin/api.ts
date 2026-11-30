export interface AdminSession {username:string;role:'ADMIN';csrf:string;expiresAt:string;}
export class AdminError extends Error {constructor(message:string,readonly status:number){super(message);}}
export async function adminRequest<T>(path:string,method='GET',body?:unknown,csrf?:string):Promise<T>{
  let response:Response;
  try{response=await fetch('/api/admin'+path,{method,credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-Admin-Request':'1',...(csrf?{'X-CSRF-Token':csrf}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});}catch{throw new AdminError('No se pudo conectar. Comprueba la conexión y actualiza antes de reintentar.',0);}
  const data=await response.json() as {message?:unknown};
  if(!response.ok)throw new AdminError(Array.isArray(data.message)?data.message.join('. '):typeof data.message==='string'?data.message:'No se pudo completar la operación.',response.status);
  return data as T;
}
export async function adminList<T>(path:string){
  const data:T[]=[];let totalPages=1;
  for(let page=1;page<=totalPages;page++){const result=await adminRequest<{data:T[];meta:{totalPages:number}}>(path+'?limit=100&page='+page);data.push(...result.data);totalPages=result.meta.totalPages;}
  return data;
}
