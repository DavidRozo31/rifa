// Capa de datos: Supabase en producción, o un modo demo local si aún no está configurado.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const DEMO = !SUPABASE_URL || !SUPABASE_ANON_KEY;

const api = DEMO ? await crearDemo() : await crearSupabase();
export default api;

function mensajeError(error) {
  if (!error) return 'Ocurrió un error.';
  const m = error.message || String(error);
  if (/Invalid login credentials/i.test(m)) return 'Correo o contraseña incorrectos.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Sin conexión. Revisa tu internet e intenta de nuevo.';
  return m;
}

function chk({ data, error }) {
  if (error) throw new Error(mensajeError(error));
  return data;
}

// ---------------------------------------------------------------- Supabase
async function crearSupabase() {
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm');
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  return {
    async getSettings() { return chk(await sb.from('settings').select('*').eq('id', 1).single()); },
    async getTickets() { return chk(await sb.from('tickets').select('numero,estado,solicitud_id').order('numero')); },
    async liberarVencidas() { await sb.rpc('liberar_vencidas'); },
    async reservar(nombre, telefono, numeros) {
      return chk(await sb.rpc('reservar_numeros', { p_nombre: nombre, p_telefono: telefono, p_numeros: numeros }));
    },
    subscribe(tablas, onChange) {
      const ch = sb.channel('rifa-' + Math.random().toString(36).slice(2));
      for (const t of tablas) ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, onChange);
      ch.subscribe();
      return () => sb.removeChannel(ch);
    },

    // --- Auth / admin
    async getSession() { return (await sb.auth.getSession()).data.session; },
    onAuth(cb) { sb.auth.onAuthStateChange((_e, session) => cb(session)); },
    async signIn(email, password) { chk(await sb.auth.signInWithPassword({ email, password })); },
    async signOut() { await sb.auth.signOut(); },
    async esAdmin() { return chk(await sb.rpc('es_admin')) === true; },
    async getSolicitudes() {
      return chk(await sb.from('solicitudes').select('*').order('created_at', { ascending: false }));
    },
    async aprobar(id) { chk(await sb.rpc('aprobar_solicitud', { p_id: id })); },
    async rechazar(id) { chk(await sb.rpc('rechazar_solicitud', { p_id: id })); },
    async ventaManual(nombre, telefono, numeros) {
      return chk(await sb.rpc('venta_manual', { p_nombre: nombre, p_telefono: telefono, p_numeros: numeros }));
    },
    async liberarNumero(numero) { chk(await sb.rpc('liberar_numero', { p_numero: numero })); },
    async reiniciar() { chk(await sb.rpc('reiniciar_rifa')); },
    async updateSettings(patch) {
      chk(await sb.from('settings').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', 1));
    },
  };
}

// ---------------------------------------------------------------- Demo local
// Imita las reglas del SQL para poder ver y probar la app sin backend.
async function crearDemo() {
  const KEY = 'rifa-demo-db';
  const bc = 'BroadcastChannel' in window ? new BroadcastChannel('rifa-demo') : null;
  const listeners = new Set();

  const nuevo = () => ({
    settings: {
      id: 1, titulo: 'Gran Rifa (demo)', descripcion: 'Así se verá tu rifa. Conecta Supabase para usarla de verdad.',
      premio: 'Una moto 0 km', precio_numero: 10000, nequi_numero: '3001234567', llave: '@mirifa',
      titular: 'Nombre del titular', whatsapp_admin: '3001234567', fecha_sorteo: null, loteria: 'Lotería de Boyacá',
      horas_reserva: 24, max_por_compra: 10, estado: 'abierta', numero_ganador: null, ganador_nombre: null,
    },
    tickets: Array.from({ length: 100 }, (_, numero) => ({ numero, estado: 'libre', solicitud_id: null })),
    solicitudes: [],
  });
  const leer = () => { try { return JSON.parse(localStorage.getItem(KEY)) || nuevo(); } catch { return nuevo(); } };
  const guardar = (db) => {
    try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* sin almacenamiento */ }
    bc?.postMessage('cambio');
    listeners.forEach((f) => f());
  };
  bc && (bc.onmessage = () => listeners.forEach((f) => f()));
  const fmt = (a) => a.map((n) => String(n).padStart(2, '0')).join(', ');
  const esperar = () => new Promise((r) => setTimeout(r, 250));
  let sesion = null;
  try { sesion = JSON.parse(sessionStorage.getItem('rifa-demo-sesion')); } catch { /* nada */ }
  const authCbs = new Set();

  function vencer(db) {
    const h = db.settings.horas_reserva;
    if (!h) return;
    const limite = Date.now() - h * 3600e3;
    for (const s of db.solicitudes) {
      if (s.estado === 'pendiente' && new Date(s.created_at).getTime() < limite) {
        s.estado = 'vencida'; s.resuelta_en = new Date().toISOString();
        db.tickets.forEach((t) => { if (t.solicitud_id === s.id && t.estado === 'reservado') Object.assign(t, { estado: 'libre', solicitud_id: null }); });
      }
    }
  }
  const tomar = (db, nums, id, estado) => nums.forEach((n) => Object.assign(db.tickets[n], { estado, solicitud_id: id }));
  const ocupados = (db, nums, salvo) => nums.filter((n) => db.tickets[n].estado !== 'libre' && db.tickets[n].solicitud_id !== salvo);

  return {
    async getSettings() { return leer().settings; },
    async getTickets() { return leer().tickets; },
    async liberarVencidas() { const db = leer(); vencer(db); guardar(db); },
    async reservar(nombre, telefono, numeros) {
      await esperar();
      const db = leer(); vencer(db);
      const s = db.settings;
      nombre = (nombre || '').trim(); const tel = (telefono || '').replace(/\D/g, '');
      const nums = [...new Set(numeros)].sort((a, b) => a - b);
      if (s.estado !== 'abierta') throw new Error('La rifa no está recibiendo compras en este momento.');
      if (nombre.length < 3) throw new Error('Escribe tu nombre completo.');
      if (tel.length < 7 || tel.length > 15) throw new Error('Escribe un número de celular válido.');
      if (!nums.length) throw new Error('Elige al menos un número.');
      if (nums.length > s.max_por_compra) throw new Error(`Puedes apartar máximo ${s.max_por_compra} números por compra.`);
      if (db.solicitudes.filter((x) => x.telefono === tel && x.estado === 'pendiente').length >= 3)
        throw new Error('Ya tienes 3 compras pendientes por confirmar. Espera a que las confirmemos.');
      const oc = ocupados(db, nums, undefined);
      if (oc.length) throw new Error(`Uy, alguien acaba de apartar: ${fmt(oc)}. Elige otros números.`);
      const sol = { id: crypto.randomUUID(), nombre, telefono: tel, numeros: nums, total: nums.length * s.precio_numero,
        estado: 'pendiente', origen: 'web', created_at: new Date().toISOString(), resuelta_en: null };
      db.solicitudes.push(sol); tomar(db, nums, sol.id, 'reservado'); guardar(db);
      return { id: sol.id, numeros: nums, total: sol.total };
    },
    subscribe(_t, onChange) {
      const f = () => onChange();
      listeners.add(f);
      return () => listeners.delete(f);
    },

    async getSession() { return sesion; },
    onAuth(cb) { authCbs.add(cb); },
    async signIn(email, password) {
      await esperar();
      if (!email || !password) throw new Error('Escribe correo y contraseña.');
      sesion = { user: { email } };
      sessionStorage.setItem('rifa-demo-sesion', JSON.stringify(sesion));
      authCbs.forEach((cb) => cb(sesion));
    },
    async signOut() { sesion = null; sessionStorage.removeItem('rifa-demo-sesion'); authCbs.forEach((cb) => cb(null)); },
    async esAdmin() { return !!sesion; },
    async getSolicitudes() { return [...leer().solicitudes].reverse(); },
    async aprobar(id) {
      const db = leer(); const s = db.solicitudes.find((x) => x.id === id);
      if (!s) throw new Error('Solicitud no encontrada.');
      const oc = ocupados(db, s.numeros, id);
      if (oc.length) throw new Error(`Los números ${fmt(oc)} ya están apartados por otra persona.`);
      tomar(db, s.numeros, id, 'vendido'); s.estado = 'aprobada'; s.resuelta_en = new Date().toISOString(); guardar(db);
    },
    async rechazar(id) {
      const db = leer(); const s = db.solicitudes.find((x) => x.id === id);
      db.tickets.forEach((t) => { if (t.solicitud_id === id) Object.assign(t, { estado: 'libre', solicitud_id: null }); });
      if (s) { s.estado = 'rechazada'; s.resuelta_en = new Date().toISOString(); }
      guardar(db);
    },
    async ventaManual(nombre, telefono, numeros) {
      const db = leer();
      if ((nombre || '').trim().length < 2) throw new Error('Escribe el nombre del comprador.');
      const oc = ocupados(db, numeros, undefined);
      if (oc.length) throw new Error(`Los números ${fmt(oc)} no están libres.`);
      const sol = { id: crypto.randomUUID(), nombre: nombre.trim(), telefono: (telefono || '').replace(/\D/g, ''),
        numeros: [...numeros].sort((a, b) => a - b), total: numeros.length * db.settings.precio_numero, estado: 'aprobada',
        origen: 'manual', created_at: new Date().toISOString(), resuelta_en: new Date().toISOString() };
      db.solicitudes.push(sol); tomar(db, numeros, sol.id, 'vendido'); guardar(db);
      return sol.id;
    },
    async liberarNumero(numero) {
      const db = leer(); const t = db.tickets[numero]; const s = db.solicitudes.find((x) => x.id === t.solicitud_id);
      Object.assign(t, { estado: 'libre', solicitud_id: null });
      if (s && s.numeros.includes(numero)) {
        s.total -= Math.floor(s.total / s.numeros.length);
        s.numeros = s.numeros.filter((n) => n !== numero);
        if (!s.numeros.length) { s.estado = 'rechazada'; s.resuelta_en = new Date().toISOString(); }
      }
      guardar(db);
    },
    async reiniciar() {
      const db = leer();
      db.tickets = nuevo().tickets; db.solicitudes = [];
      Object.assign(db.settings, { estado: 'abierta', numero_ganador: null, ganador_nombre: null });
      guardar(db);
    },
    async updateSettings(patch) { const db = leer(); Object.assign(db.settings, patch); guardar(db); },
  };
}
