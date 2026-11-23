import { useState, type FormEvent } from 'react';
import { Armchair, Download, LockKeyhole, QrCode } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TableKitchenNotices } from './table-kitchen-notices';
import { adminRequest, type AdminTable, type QrFiles } from './api';

function download(base64: string, mime: string, name: string) {
  const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const link = document.createElement('a'); link.href = url; link.download = name; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function TableEditor({ table, busy, run }: { table: AdminTable; busy: boolean; run: (path: string, method: string, body?: unknown) => Promise<void> }) {
  const [capacity, setCapacity] = useState(String(table.capacity));
  const activeSession = table.sessions.find(session => session.status === 'OPEN');
  return <article className="table-admin-card"><div className="table-admin-heading"><Armchair size={24} aria-hidden="true" /><h2>Mesa {table.label}</h2><span>{table.active ? table.status === 'OCCUPIED' ? 'Ocupada' : table.status === 'AVAILABLE' ? 'Disponible' : 'Fuera de servicio' : 'Inactiva'}</span></div>
    <form onSubmit={event => { event.preventDefault(); void run('/' + table.id, 'PATCH', { capacity: Number(capacity) }); }}><label htmlFor={'capacity-' + table.id}>Capacidad de mesa {table.label}</label><div className="table-admin-inline"><Input id={'capacity-' + table.id} type="number" min={1} max={30} required value={capacity} onChange={event => setCapacity(event.target.value)} /><Button variant="outline" disabled={busy}>Guardar capacidad</Button></div></form>
    <p>QR {table.qrEnabled ? 'emitido' : 'sin emitir'} · {activeSession ? `Sesión hasta ${new Date(activeSession.expiresAt).toLocaleString('es-PE')}` : 'Sin sesión abierta'}</p>
    {activeSession&&<div className="table-admin-buttons"><Button disabled={busy} onClick={()=>void run(`/${table.id}/sessions/${activeSession.id}/grants`,'POST',{fulfillment:'DINE_IN'})}>Autorizar cliente en mesa</Button><Button variant="outline" disabled={busy} onClick={()=>void run(`/${table.id}/sessions/${activeSession.id}/grants`,'POST',{fulfillment:'TAKEAWAY'})}>Autorizar para llevar</Button><Button variant="ghost" disabled={busy} onClick={()=>void run(`/${table.id}/sessions/${activeSession.id}/grants/revoke`,'POST')}>Revocar códigos de clientes</Button></div>}
    <div className="table-admin-buttons"><Button disabled={busy || !table.active || table.status === 'OUT_OF_SERVICE'} onClick={() => void run('/' + table.id + '/qr', 'POST')}><QrCode size={16} aria-hidden="true" />{table.qrEnabled ? 'Reemplazar QR' : 'Generar QR'}</Button><Button variant="outline" disabled={busy || !table.qrEnabled} onClick={() => void run('/' + table.id + '/qr', 'DELETE')}>Revocar QR</Button></div>
    <small>Reemplazar o revocar el QR invalida el anterior y cierra la sesión abierta.</small>
    <div className="table-admin-buttons">{activeSession ? <Button variant="outline" disabled={busy} onClick={() => void run(`/${table.id}/sessions/${activeSession.id}/close`, 'POST')}>Cerrar sesión</Button> : <Button variant="outline" disabled={busy || !table.active || table.status !== 'AVAILABLE'} onClick={() => void run('/' + table.id + '/sessions', 'POST')}>Abrir sesión</Button>}<Button variant="ghost" disabled={busy} onClick={() => void run('/' + table.id, 'PATCH', { active: !table.active })}>{table.active ? 'Desactivar mesa' : 'Activar mesa'}</Button>{table.active && table.status !== 'OCCUPIED' && <Button variant="ghost" disabled={busy} onClick={() => void run('/' + table.id, 'PATCH', { status: table.status === 'OUT_OF_SERVICE' ? 'AVAILABLE' : 'OUT_OF_SERVICE' })}>{table.status === 'OUT_OF_SERVICE' ? 'Poner disponible' : 'Fuera de servicio'}</Button>}</div>
  </article>;
}

export function TableAdmin() {
  const [key, setKey] = useState('');
  const [tables, setTables] = useState<AdminTable[] | null>(null);
  const [files, setFiles] = useState<QrFiles | null>(null);
  const [grant,setGrant]=useState<{token:string;expiresAt:string;fulfillment:string}|null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [number, setNumber] = useState('11');
  const [capacity, setCapacity] = useState('4');
  async function load() { setTables((await adminRequest<{ data: AdminTable[] }>(key)).data); }
  async function login(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try { await load(); setMessage('Mesas cargadas. La clave se mantiene solo en memoria.'); } catch (cause: unknown) { setError(cause instanceof Error ? cause.message : 'No se pudo acceder.'); }
    finally { setBusy(false); }
  }
  async function run(path: string, method: string, body?: unknown) {
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await adminRequest<unknown>(key, path, method, body);
      if (path.endsWith('/qr')) setFiles(method === 'POST' ? result as QrFiles : null);
      if(path.endsWith('/grants'))setGrant(result as {token:string;expiresAt:string;fulfillment:string});
      else setGrant(null);
      await load();
      setMessage('Cambio guardado. Entrega los códigos de cliente únicamente a personas verificadas.');
    } catch (cause: unknown) { setError(cause instanceof Error ? cause.message : 'No se pudo completar.'); }
    finally { setBusy(false); }
  }
  return <main className="table-admin container"><header><a href="/" className="brand"><span>Saborfusión</span><small>Restaurant</small></a><a href="/">Volver a la carta</a></header><span className="eyebrow">Administración local</span><h1>Mesas & sesiones.</h1><p>Gestiona capacidades, sesiones, QR y autorizaciones de clientes para guardar pedidos.</p>
    {!tables ? <form className="table-login" onSubmit={event => void login(event)}><LockKeyhole aria-hidden="true" /><label htmlFor="table-admin-key">Clave administrativa de mesas</label><Input id="table-admin-key" type="password" autoComplete="off" minLength={32} required value={key} onChange={event => setKey(event.target.value)} /><Button disabled={busy}>Acceder a mesas</Button><small>La clave no se guarda en el navegador ni se incorpora al QR.</small></form> : <>
      <div className="table-admin-toolbar"><Button variant="outline" disabled={busy} onClick={event => void login(event)}>Actualizar mesas</Button><Button variant="ghost" onClick={() => { setKey(''); setTables(null); setFiles(null);setGrant(null); setMessage('Acceso administrativo cerrado.'); }}>Cerrar acceso</Button></div>
      <TableKitchenNotices tables={tables} />
      {grant&&<section className="cart-notice" role="status"><h2>Código de cliente · {grant.fulfillment==='DINE_IN'?'En mesa':'Para llevar'}</h2><p>Entrega por un canal privado. No es una clave administrativa. Vence: {new Date(grant.expiresAt).toLocaleString('es-PE')}.</p><code className="order-id">{grant.token}</code><Button variant="ghost" onClick={()=>setGrant(null)}>Ocultar código</Button></section>}
      <form className="table-create" onSubmit={event => { event.preventDefault(); void run('', 'POST', { number: Number(number), capacity: Number(capacity) }); }}><h2>Crear mesa</h2><label>Número<Input type="number" min={1} max={999} required value={number} onChange={event => setNumber(event.target.value)} /></label><label>Capacidad<Input type="number" min={1} max={30} required value={capacity} onChange={event => setCapacity(event.target.value)} /></label><Button disabled={busy}>Crear mesa</Button></form>
      {files && <section className="qr-download" aria-label="Archivos QR"><div><h2>QR de mesa {String(files.tableNumber).padStart(2,'0')}</h2><p>Descarga ambos archivos antes de cerrar. Volver a generar reemplaza este QR.</p><div className="table-admin-buttons"><Button onClick={() => download(files.pngBase64, 'image/png', `saborfusion-mesa-${files.tableNumber}.png`)}><Download size={16} aria-hidden="true" />Descargar PNG</Button><Button variant="outline" onClick={() => download(files.pdfBase64, 'application/pdf', `saborfusion-mesa-${files.tableNumber}.pdf`)}>Descargar PDF</Button><a href={files.url} target="_blank" rel="noreferrer">Abrir carta de la mesa</a></div></div><img src={'data:image/png;base64,' + files.pngBase64} alt={`QR de mesa ${files.tableNumber}`} /></section>}
      <div className="table-admin-grid">{tables.map(table => <TableEditor key={table.id + '-' + table.capacity + '-' + table.active + '-' + table.status} table={table} busy={busy} run={run} />)}</div>
    </>}
    <p role="status" className="table-admin-status">{message}</p>{error && <p role="alert" className="cart-notice">{error}</p>}
  </main>;
}
