import { lazy, Suspense, useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Banknote, ChefHat, Eye, EyeOff, LockKeyhole, ShieldCheck, UtensilsCrossed } from 'lucide-react';
import { RestaurantBrand } from '@/components/restaurant-brand';
import type { AdminSession } from '@/admin/api';
import type { Session } from '@/waiter/api';
import './styles.css';

const AdminPanel = lazy(() => import('@/admin/admin-panel'));
const WaiterPanel = lazy(() => import('@/waiter/waiter-panel'));
const KitchenPanel = lazy(() => import('./kitchen-panel'));
const CashierPanel = lazy(() => import('@/cashier/cashier-panel'));
export type PersonalRole = 'WAITER' | 'ADMIN' | 'KITCHEN' | 'CASHIER';
export type PersonalAccess = { role: 'ADMIN'; session: AdminSession }
  | { role: 'WAITER'; session: Session }
  | { role: 'KITCHEN'; session: { token: string; expiresAt: string; role: 'kitchen' } }
  | { role: 'CASHIER'; session: { token: string; expiresAt: string; role: 'cashier' } };
const roles = [
  { id: 'WAITER', title: 'Mozo', detail: 'Mesas y atención', Icon: UtensilsCrossed },
  { id: 'ADMIN', title: 'Administrador', detail: 'Gestión y carta', Icon: ShieldCheck },
  { id: 'KITCHEN', title: 'Cocina', detail: 'El pase de pedidos', Icon: ChefHat },
  { id: 'CASHIER', title: 'Caja', detail: 'Cobros y entregas', Icon: Banknote },
] as const;

export async function personalLogin(role: PersonalRole, password: string): Promise<PersonalAccess> {
  const response = await fetch('/api/personal/login', {
    method: 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Request': '1' },
    body: JSON.stringify({ role, password }), signal: AbortSignal.timeout(25000),
  });
  const result = await response.json() as PersonalAccess & { message?: string | string[] };
  if (!response.ok) throw new Error(Array.isArray(result.message) ? result.message.join('. ') : result.message || 'No se pudo iniciar sesión.');
  if (result.role !== role || !result.session || !Number.isFinite(Date.parse(result.session.expiresAt))
    || (result.role === 'ADMIN' ? result.session.role !== 'ADMIN' || !/^[a-f0-9]{64}$/.test(result.session.csrf)
      : result.session.role !== (role === 'WAITER' ? 'waiter' : role==='CASHIER'?'cashier':'kitchen') || !/^[a-f0-9]{64}$/.test(result.session.token))) {
    throw new Error('Respuesta de acceso no válida. Vuelve a intentarlo.');
  }
  return result;
}

export default function PersonalPortal({ initialRole = 'WAITER' }: { initialRole?: PersonalRole }) {
  const [role, setRole] = useState<PersonalRole>(initialRole);
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [access, setAccess] = useState<PersonalAccess | null>(null);
  const close = useCallback(() => { setAccess(null); setPassword(''); setVisible(false); }, []);
  useEffect(() => { window.history.replaceState(null, '', access?.role==='CASHIER'?'/caja':'/personal'); }, [access]);
  useEffect(() => {
    if (!access) return;
    const timer = window.setTimeout(close, Math.max(0, Date.parse(access.session.expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [access, close]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try { setAccess(await personalLogin(role, password)); setPassword(''); setVisible(false); }
    catch (cause) { setError(cause instanceof TypeError ? 'No se pudo conectar. Comprueba tu conexión e inténtalo de nuevo.' : cause instanceof Error ? cause.message : 'No se pudo iniciar sesión.'); }
    finally { setBusy(false); }
  }
  if (access) return <Suspense fallback={<main className="personal-opening" role="status">Abriendo tu espacio de trabajo…</main>}>
    {access.role === 'ADMIN' ? <AdminPanel initialSession={access.session} onAccessClosed={close}/>
      : access.role === 'WAITER' ? <WaiterPanel initialSession={access.session} onAccessClosed={close}/>
        : access.role==='CASHIER'?<CashierPanel token={access.session.token} onExit={close}/>:<KitchenPanel token={access.session.token} onExit={close}/>}
  </Suspense>;

  return <main className="personal-access">
    <img className="personal-photo" src="/images/hero-dining.jpg" alt="" fetchPriority="high"/>
    <section className="personal-editorial" aria-labelledby="personal-title">
      <a href="/" className="personal-brand" aria-label="Saborfusión Restaurant, volver a la carta"><RestaurantBrand/></a>
      <div className="personal-intro"><span className="personal-eyebrow">EL EQUIPO DETRÁS DE CADA ENCUENTRO</span>
        <h1 id="personal-title">Saborfusión <em>Personal</em></h1>
        <p>El cuidado de siempre. Un solo lugar para nuestro equipo.</p>
      </div>
      <span className="personal-signature">PASIÓN POR EL DETALLE — FUSIÓN AUTÉNTICA</span>
    </section>
    <section className="personal-entry" aria-labelledby="personal-login-title">
      <div className="personal-form-wrap"><span className="personal-eyebrow">BIENVENIDO A TU ESPACIO</span>
        <h2 id="personal-login-title">Elige tu espacio.</h2>
        <p className="personal-instructions">Selecciona tu rol e ingresa con tu contraseña.</p>
        <form onSubmit={event => void login(event)} aria-busy={busy}>
          <fieldset className="personal-roles" disabled={busy}><legend>Tu acceso</legend>
            {roles.map(({ id, title, detail, Icon }) => <label className={'personal-role' + (role === id ? ' selected' : '')} key={id}>
              <input type="radio" name="personal-role" value={id} checked={role === id} onChange={() => { setRole(id); setPassword(''); setError(''); }}/>
              <Icon size={23} strokeWidth={1.4} aria-hidden="true"/><strong>{title}</strong><small>{detail}</small>
            </label>)}
          </fieldset>
          <label className="personal-password-label" htmlFor="personal-password"><LockKeyhole size={14} aria-hidden="true"/>Contraseña</label>
          <div className="personal-password"><input id="personal-password" name="password" type={visible ? 'text' : 'password'} value={password} onChange={event => setPassword(event.target.value)} autoComplete="current-password" required maxLength={128} disabled={busy} aria-describedby={error ? 'personal-error' : undefined}/>
            <button type="button" onClick={() => setVisible(value => !value)} aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'} aria-pressed={visible}>{visible ? <EyeOff size={19}/> : <Eye size={19}/>}</button>
          </div>
          {error && <p id="personal-error" className="personal-error" role="alert">{error}</p>}
          <button className="personal-submit" disabled={busy}>{busy ? 'Verificando acceso…' : 'Entrar a mi espacio'}<ArrowRight size={19} aria-hidden="true"/></button>
        </form>
        <p className="personal-private"><ShieldCheck size={15} aria-hidden="true"/>Acceso exclusivo para personal del restaurante.</p>
        <a className="personal-back" href="/">Volver a la carta ↗</a>
      </div>
      <footer>Saborfusión Restaurant · Hecho con cuidado.</footer>
    </section>
  </main>;
}
