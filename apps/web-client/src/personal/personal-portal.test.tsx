import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PersonalPortal from './personal-portal';
vi.mock('@/admin/admin-panel', () => ({ default: ({ onAccessClosed }: { onAccessClosed: () => void }) => <main><h1>Administración abierta</h1><button onClick={onAccessClosed}>Cerrar acceso</button></main> }));
vi.mock('@/waiter/waiter-panel', () => ({ default: ({ initialSession, onAccessClosed }: { initialSession: { token: string }; onAccessClosed: () => void }) => <main><h1>Mozo abierto</h1><span>{initialSession.token}</span><button onClick={onAccessClosed}>Cerrar acceso</button></main> }));
vi.mock('./kitchen-panel', () => ({ default: () => <h1>Cocina abierta</h1> }));
const json = (body: unknown, status = 201) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const session = (role: 'ADMIN' | 'WAITER' | 'KITCHEN') => ({ role, session: {
  role: role === 'ADMIN' ? 'ADMIN' : role === 'WAITER' ? 'waiter' : 'kitchen',
  token: 'a'.repeat(64), csrf: 'b'.repeat(64), username: 'admin', expiresAt: new Date(Date.now() + 60000).toISOString(),
} });
beforeEach(() => { window.history.replaceState(null, '', '/personal'); sessionStorage.clear(); localStorage.clear(); });
afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

describe('Entrada única del personal', () => {
  it('muestra identidad, fotografía y selección accesible sin usuario ni correo', async () => {
    render(<PersonalPortal/>);
    expect(screen.getByRole('heading', { name: 'Saborfusión Personal' })).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    expect(screen.getByRole('radio', { name: /Mozo/ })).toBeChecked();
    expect(screen.getByLabelText('Contraseña')).toHaveAttribute('type', 'password');
    expect(screen.queryByLabelText(/correo|email|usuario/i)).not.toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('radio', { name: /Cocina/ }));
    expect(screen.getByRole('radio', { name: /Cocina/ })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Mostrar contraseña' }));
    expect(screen.getByLabelText('Contraseña')).toHaveAttribute('type', 'text');
  });
  it.each(['ADMIN', 'WAITER', 'KITCHEN'] as const)('abre únicamente el panel elegido: %s, sin persistir claves o tokens', async role => {
    const fetch = vi.fn().mockResolvedValue(json(session(role))); vi.stubGlobal('fetch', fetch);
    render(<PersonalPortal initialRole={role}/>);
    fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'Mi frase privada segura' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar a mi espacio' }));
    expect(await screen.findByRole('heading', { name: role === 'ADMIN' ? 'Administración abierta' : role === 'WAITER' ? 'Mozo abierto' : 'Cocina abierta' })).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith('/api/personal/login', expect.objectContaining({ method: 'POST', body: JSON.stringify({ role, password: 'Mi frase privada segura' }) }));
    expect(localStorage.length).toBe(0); expect(sessionStorage.length).toBe(0);
    expect(window.location.search + window.location.hash).toBe('');
    if (role !== 'KITCHEN') {
      fireEvent.click(screen.getByRole('button', { name: 'Cerrar acceso' }));
      expect(screen.getByLabelText('Contraseña')).toHaveValue('');
      expect(screen.getAllByRole('radio')).toHaveLength(4);
    }
  });
  it('mantiene el acceso cerrado ante contraseña incorrecta o sesión de otro rol', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(json({ message: 'Contraseña incorrecta.' }, 401)).mockResolvedValueOnce(json(session('ADMIN')));
    vi.stubGlobal('fetch', fetch); render(<PersonalPortal/>);
    fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'No válida' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar a mi espacio' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Contraseña incorrecta.');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar a mi espacio' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Respuesta de acceso no válida'));
    expect(screen.getAllByRole('radio')).toHaveLength(4);
  });
  it('previene envíos repetidos mientras comprueba la contraseña y permite corregir errores de red', async () => {
    let fail!: (error: Error) => void;
    const fetch = vi.fn(() => new Promise((_resolve, reject) => { fail = reject; })); vi.stubGlobal('fetch', fetch);
    render(<PersonalPortal/>);
    fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'Mi frase privada segura' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar a mi espacio' }));
    expect(screen.getByRole('button', { name: 'Verificando acceso…' })).toBeDisabled();
    expect(fetch).toHaveBeenCalledTimes(1);
    fail(new TypeError('Failed to fetch'));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo conectar');
    expect(screen.getByRole('button', { name: 'Entrar a mi espacio' })).toBeEnabled();
  });
});
