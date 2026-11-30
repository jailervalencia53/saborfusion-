import {useDining} from './dining-context';
export function TableBanner(){
 const {state,customer,retry}=useDining();if(state.status==='none')return null;
 if(!state.context)return <button type="button" className="table-status" title={state.error} onClick={retry}>{state.status==='loading'?'Verificando mesa…':'QR no disponible · Reintentar'}</button>;
 const number=state.context.table.number;
 const active=state.context.qrActive!==false&&state.context.session.status==='OPEN'&&customer.ready;
 const text=active?'activa':state.context.qrActive===false?'inactiva':customer.error?'revisar acceso':state.context.session.status==='CLOSED'?'visita cerrada':state.context.session.status==='EXPIRED'?'visita expirada':'conectando…';
 return <span className={'table-status'+(active?' is-active':'')} role="status" aria-label="Mesa identificada por QR"><i aria-hidden="true"/>Mesa {number} {text}</span>;
}
