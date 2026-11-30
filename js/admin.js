import api, { DEMO } from './api.js';
import { $, $$, pad, dinero, esc, haceCuanto, linkWa, toast, copiar, abrirModal, confirmar, debounce, bannerDemo } from './util.js';

let settings = null;
let tickets = [];
let solicitudes = [];
let filtro = 'pendiente';
let busqueda = '';
let pendientesPrevias = null;
const selAdmin = new Set();
let desuscribir = null;
let intervalo = null;

if (DEMO) bannerDemo();

const vistas = ['#vista-login', '#vista-noadmin', '#vista-panel'];
function mostrar(sel) {
  $('#arranque').classList.add('oculto');
  vistas.forEach((v) => $(v).classList.toggle('oculto', v !== sel));
}

// ------------------------------------------------------------ Sesión
async function enrutar(session) {
  if (!session) {
    detener();
    mostrar('#vista-login');
    return;
  }
  let ok = false;
  try { ok = await api.esAdmin(); } catch { ok = false; }
  if (!ok) {
    $('#noadmin-email').textContent = session.user?.email || '';
    mostrar('#vista-noadmin');
    return;
  }
  mostrar('#vista-panel');
  iniciar();
}

$('#form-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.submitter;
  btn.disabled = true;
  $('#login-error').textContent = '';
  try {
    await api.signIn($('#l-email').value.trim(), $('#l-pass').value);
    await enrutar(await api.getSession());
  } catch (err) {
    $('#login-error').textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

document.addEventListener('click', async (e) => {
  if (e.target.closest('[data-salir]')) {
    await api.signOut();
    enrutar(null);
  }
});

// ------------------------------------------------------------ Datos
function iniciar() {
  if (desuscribir) return;
  cargar();
  desuscribir = api.subscribe(['tickets', 'settings', 'solicitudes'], debounce(cargar, 300));
  intervalo = setInterval(cargar, 30000);
}
function detener() {
  desuscribir?.(); desuscribir = null;
  clearInterval(intervalo);
}

async function cargar() {
  try {
    await api.liberarVencidas().catch(() => {});
    [settings, tickets, solicitudes] = await Promise.all([api.getSettings(), api.getTickets(), api.getSolicitudes()]);
    const pend = solicitudes.filter((s) => s.estado === 'pendiente').length;
    if (pendientesPrevias !== null && pend > pendientesPrevias) toast('🔔 Nueva solicitud de compra', 'ok');
    pendientesPrevias = pend;
    render();
  } catch (e) {
    toast('Error cargando datos: ' + e.message, 'error');
  }
}

const solPorId = (id) => solicitudes.find((s) => s.id === id);

// ------------------------------------------------------------ Render
function render() {
  $('#p-titulo').textContent = settings.titulo;
  const pend = solicitudes.filter((s) => s.estado === 'pendiente');
  document.title = (pend.length ? `(${pend.length}) ` : '') + 'Panel · ' + settings.titulo;
  const badge = $('#badge-pend');
  badge.textContent = pend.length;
  badge.classList.toggle('oculto', !pend.length);

  renderStats();
  renderSolicitudes();
  renderGrilla();
  renderSorteo();
  if (!$('#form-config').contains(document.activeElement)) llenarConfig();
}

function renderStats() {
  const c = (e) => tickets.filter((t) => t.estado === e).length;
  const suma = (e) => solicitudes.filter((s) => s.estado === e).reduce((a, s) => a + s.total, 0);
  const items = [
    ['Vendidos', c('vendido')],
    ['Apartados', c('reservado')],
    ['Libres', c('libre')],
    ['Recaudado', dinero(suma('aprobada'))],
    ['Por confirmar', dinero(suma('pendiente'))],
    ['Meta (100 números)', dinero(100 * settings.precio_numero)],
  ];
  $('#stats').innerHTML = items.map(([k, v]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div></div>`).join('');
}

function mensajeWa(s) {
  const nums = s.numeros.map(pad).join(', ');
  if (s.estado === 'aprobada')
    return `Hola ${s.nombre} 👋. ¡Confirmamos tu pago! ${s.numeros.length > 1 ? 'Los números' : 'El número'} ${nums} de la rifa "${settings.titulo}" ya ${s.numeros.length > 1 ? 'son tuyos' : 'es tuyo'}. ¡Mucha suerte! 🍀`;
  return `Hola ${s.nombre} 👋. Te escribo por ${s.numeros.length > 1 ? 'los números' : 'el número'} ${nums} de la rifa "${settings.titulo}" (${dinero(s.total)}).`;
}

function renderSolicitudes() {
  const q = busqueda.toLowerCase();
  const lista = solicitudes
    .filter((s) => filtro === 'todas' || s.estado === filtro)
    .filter((s) => !q || s.nombre.toLowerCase().includes(q) || s.telefono.includes(q.replace(/\D/g, '') || '§')
      || s.numeros.some((n) => pad(n) === q.padStart(2, '0')));
  if (filtro === 'pendiente') lista.reverse(); // las más antiguas primero

  if (!lista.length) {
    $('#lista-sol').innerHTML = `<div class="vacio">${filtro === 'pendiente' ? 'No hay solicitudes pendientes 🎉' : 'Nada por aquí.'}</div>`;
    return;
  }
  const etiquetas = { pendiente: 'Pendiente', aprobada: 'Aprobada', rechazada: 'Rechazada', vencida: 'Vencida' };
  $('#lista-sol').innerHTML = lista.map((s) => `
    <article class="sol ${s.estado}">
      <div class="cab">
        <div>
          <div class="nombre">${esc(s.nombre)}</div>
          <div class="meta">${s.telefono ? esc(s.telefono) + ' · ' : ''}${haceCuanto(s.created_at)}${s.origen === 'manual' ? ' · venta manual' : ''}</div>
        </div>
        <span class="estado ${s.estado}">${etiquetas[s.estado]}</span>
      </div>
      <div class="chips">${s.numeros.map((n) => `<span class="chip">${pad(n)}</span>`).join('') || '<span class="muted">Sin números</span>'}</div>
      <div class="pie">
        <b>${dinero(s.total)}</b>
        <div class="botones">
          ${s.telefono ? `<a class="btn btn-sm btn-wa" target="_blank" rel="noopener" href="${linkWa(s.telefono, mensajeWa(s))}">WhatsApp</a>` : ''}
          ${s.estado === 'pendiente' ? `
            <button class="btn btn-sm btn-ghost" data-rechazar="${s.id}">Rechazar</button>
            <button class="btn btn-sm btn-ok" data-aprobar="${s.id}">✓ Aprobar pago</button>` : ''}
          ${s.estado === 'aprobada' ? `<button class="btn btn-sm btn-ghost" data-anular="${s.id}">Anular</button>` : ''}
          ${(s.estado === 'vencida' || s.estado === 'rechazada') && s.numeros.length ? `<button class="btn btn-sm btn-ghost" data-aprobar="${s.id}">Aprobar de todas formas</button>` : ''}
        </div>
      </div>
    </article>`).join('');
}

function renderGrilla() {
  const frag = document.createDocumentFragment();
  for (const t of tickets) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.n = t.numero;
    b.textContent = pad(t.numero);
    let cls = 'num';
    if (t.estado === 'vendido') cls += ' vendido';
    else if (t.estado === 'reservado') cls += ' reservado';
    else if (selAdmin.has(t.numero)) cls += ' sel';
    if (settings.estado === 'sorteada' && settings.numero_ganador === t.numero) cls += ' ganador-num';
    b.className = cls;
    const s = solPorId(t.solicitud_id);
    if (s) b.title = `${s.nombre} · ${s.estado}`;
    frag.appendChild(b);
  }
  $('#grilla-admin').replaceChildren(frag);
  // Quita de la selección los que ya no están libres.
  [...selAdmin].forEach((n) => { if (tickets[n].estado !== 'libre') selAdmin.delete(n); });
  renderBarraSel();
}

function renderBarraSel() {
  $('#barra-sel').classList.toggle('oculto', !selAdmin.size);
  const nums = [...selAdmin].sort((a, b) => a - b);
  $('#sel-info').innerHTML = `<b>${nums.length}</b> seleccionado${nums.length > 1 ? 's' : ''}: ${nums.map(pad).join(', ')} · ${dinero(nums.length * settings.precio_numero)}`;
}

function renderSorteo() {
  const el = $('#sorteo-actual');
  if (settings.numero_ganador != null) {
    el.innerHTML = `<div class="ganador">
      <div>Ganador publicado</div><div class="gnum">${pad(settings.numero_ganador)}</div>
      <div>${settings.ganador_nombre ? esc(settings.ganador_nombre) : 'Número no vendido'}</div>
      <button class="btn btn-sm btn-ghost" style="margin-top:10px" id="btn-quitar-ganador">Quitar ganador</button>
    </div>`;
  } else el.innerHTML = '';
}

function llenarConfig() {
  const f = $('#form-config');
  for (const el of f.elements) {
    if (!el.name) continue;
    el.value = settings[el.name] ?? '';
  }
}

// ------------------------------------------------------------ Acciones: solicitudes
async function ejecutar(fn, okMsg) {
  try {
    await fn();
    if (okMsg) toast(okMsg, 'ok');
    await cargar();
    return true;
  } catch (e) {
    toast(e.message, 'error');
    return false;
  }
}

$('#lista-sol').addEventListener('click', async (e) => {
  const ap = e.target.closest('[data-aprobar]');
  const re = e.target.closest('[data-rechazar]');
  const an = e.target.closest('[data-anular]');
  if (ap) aprobar(ap.dataset.aprobar, ap);
  if (re) {
    const s = solPorId(re.dataset.rechazar);
    if (await confirmar('¿Rechazar solicitud?', `Los números <b>${s.numeros.map(pad).join(', ')}</b> de ${esc(s.nombre)} volverán a estar disponibles.`, { boton: 'Rechazar', peligro: true }))
      ejecutar(() => api.rechazar(s.id), 'Solicitud rechazada');
  }
  if (an) {
    const s = solPorId(an.dataset.anular);
    if (await confirmar('¿Anular venta?', `Se anulará la compra de ${esc(s.nombre)} y los números <b>${s.numeros.map(pad).join(', ')}</b> quedarán libres.`, { boton: 'Anular venta', peligro: true }))
      ejecutar(() => api.rechazar(s.id), 'Venta anulada');
  }
});

async function aprobar(id, btn) {
  if (btn) btn.disabled = true;
  const ok = await ejecutar(() => api.aprobar(id));
  if (btn) btn.disabled = false;
  if (!ok) return;
  const s = solPorId(id);
  abrirModal(`
    <div class="exito-icono">✓</div>
    <h3 style="text-align:center">Pago aprobado</h3>
    <p class="muted" style="text-align:center">Los números <b>${s.numeros.map(pad).join(', ')}</b> quedaron vendidos a ${esc(s.nombre)}.</p>
    ${s.telefono ? `<a class="btn btn-wa btn-bloque" target="_blank" rel="noopener" href="${linkWa(s.telefono, mensajeWa(s))}" data-cerrar>Avisarle por WhatsApp</a>` : ''}
  `);
}

$('#filtros').addEventListener('click', (e) => {
  const b = e.target.closest('[data-f]');
  if (!b) return;
  filtro = b.dataset.f;
  $$('#filtros [data-f]').forEach((x) => x.classList.toggle('activa', x === b));
  renderSolicitudes();
});
$('#buscar').addEventListener('input', (e) => { busqueda = e.target.value.trim(); renderSolicitudes(); });

$('#btn-csv').addEventListener('click', () => {
  const filas = [['Nombre', 'Celular', 'Números', 'Total', 'Estado', 'Origen', 'Fecha']];
  for (const s of [...solicitudes].reverse())
    filas.push([s.nombre, s.telefono, s.numeros.map(pad).join(' '), s.total, s.estado, s.origen, new Date(s.created_at).toLocaleString('es-CO')]);
  const csv = '﻿' + filas.map((f) => f.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `rifa-compradores-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

// ------------------------------------------------------------ Acciones: números
$('#grilla-admin').addEventListener('click', (e) => {
  const b = e.target.closest('.num');
  if (!b) return;
  const n = Number(b.dataset.n);
  const t = tickets[n];
  if (t.estado === 'libre') {
    selAdmin.has(n) ? selAdmin.delete(n) : selAdmin.add(n);
    b.classList.toggle('sel', selAdmin.has(n));
    renderBarraSel();
    return;
  }
  const s = solPorId(t.solicitud_id);
  const d = abrirModal(`
    <h3>Número ${pad(n)}</h3>
    <p><span class="estado ${t.estado === 'vendido' ? 'aprobada' : 'pendiente'}">${t.estado === 'vendido' ? 'Vendido' : 'Apartado — pendiente de pago'}</span></p>
    ${s ? `
      <div class="tarjeta" style="box-shadow:none;padding:12px;margin:10px 0">
        <div class="nombre" style="font-weight:700">${esc(s.nombre)}</div>
        <div class="muted">${s.telefono ? esc(s.telefono) : 'Sin celular'} · ${haceCuanto(s.created_at)}</div>
        <div class="chips" style="margin-top:8px">${s.numeros.map((x) => `<span class="chip ${x === n ? 'p' : ''}">${pad(x)}</span>`).join('')}</div>
        <div style="margin-top:6px">Total solicitud: <b>${dinero(s.total)}</b></div>
      </div>` : '<p class="muted">Sin información del comprador.</p>'}
    <div class="acciones">
      ${s?.telefono ? `<a class="btn btn-wa" target="_blank" rel="noopener" href="${linkWa(s.telefono, mensajeWa(s))}">WhatsApp</a>` : ''}
      <button class="btn btn-ghost" data-liberar>Liberar este número</button>
      ${t.estado === 'reservado' && s ? '<button class="btn btn-ok" data-aprobar-sol>✓ Aprobar pago</button>' : ''}
    </div>`);
  d.querySelector('[data-liberar]').addEventListener('click', async () => {
    d.close();
    if (await confirmar(`¿Liberar el ${pad(n)}?`, 'El número volverá a estar disponible para todos y se quitará de la solicitud del comprador.', { boton: 'Liberar', peligro: true }))
      ejecutar(() => api.liberarNumero(n), `Número ${pad(n)} liberado`);
  });
  d.querySelector('[data-aprobar-sol]')?.addEventListener('click', () => { d.close(); aprobar(s.id); });
});

$('#sel-limpiar').addEventListener('click', () => { selAdmin.clear(); renderGrilla(); });
$('#sel-vender').addEventListener('click', () => {
  const nums = [...selAdmin].sort((a, b) => a - b);
  const d = abrirModal(`
    <h3>Venta manual</h3>
    <p class="muted">Para ventas en efectivo o confirmadas por fuera. Quedan como <b>vendidas</b> de una vez.</p>
    <div class="chips" style="margin:10px 0">${nums.map((n) => `<span class="chip p">${pad(n)}</span>`).join('')}</div>
    <div class="total-linea"><span>Total</span><b>${dinero(nums.length * settings.precio_numero)}</b></div>
    <form id="form-manual">
      <div class="campo"><label for="m-nombre">Nombre del comprador</label><input id="m-nombre" type="text" required minlength="2"></div>
      <div class="campo"><label for="m-tel">Celular (opcional)</label><input id="m-tel" type="tel" inputmode="tel"></div>
      <button class="btn btn-primario btn-bloque" type="submit">Registrar venta</button>
    </form>`, { onOpen: (dlg) => setTimeout(() => dlg.querySelector('#m-nombre').focus(), 50) });
  d.querySelector('#form-manual').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    ev.submitter.disabled = true;
    const ok = await ejecutar(() => api.ventaManual(d.querySelector('#m-nombre').value, d.querySelector('#m-tel').value, nums), 'Venta registrada ✓');
    if (ok) { selAdmin.clear(); d.close(); renderGrilla(); } else ev.submitter.disabled = false;
  });
});

// ------------------------------------------------------------ Sorteo
async function publicarGanador(numero) {
  const t = tickets[numero];
  const s = t.estado === 'vendido' ? solPorId(t.solicitud_id) : null;
  const texto = s
    ? `El número <b>${pad(numero)}</b> pertenece a <b>${esc(s.nombre)}</b>${s.telefono ? ` (${esc(s.telefono)})` : ''}. Se mostrará en la página pública y la rifa quedará como <b>sorteada</b>.`
    : `⚠️ El número <b>${pad(numero)}</b> <b>no está vendido</b>${t.estado === 'reservado' ? ' (está apartado sin pago confirmado)' : ''}. ¿Publicarlo de todas formas?`;
  if (!(await confirmar(`¿Publicar ganador ${pad(numero)}?`, texto, { boton: 'Publicar ganador' }))) return false;
  return ejecutar(() => api.updateSettings({ numero_ganador: numero, ganador_nombre: s?.nombre ?? null, estado: 'sorteada' }), '🎉 Ganador publicado');
}

$('#btn-sortear').addEventListener('click', async () => {
  const vendidos = tickets.filter((t) => t.estado === 'vendido').map((t) => t.numero);
  if (!vendidos.length) return toast('Aún no hay números vendidos para sortear.', 'error');
  const btn = $('#btn-sortear');
  const bola = $('#bola');
  btn.disabled = true;
  bola.classList.add('girando');
  const azar = (max) => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % max; };
  const ganador = vendidos[azar(vendidos.length)];
  const inicio = performance.now();
  const DURA = 3500;
  await new Promise((resolve) => {
    (function paso() {
      const t = performance.now() - inicio;
      if (t >= DURA) return resolve();
      bola.textContent = pad(vendidos[azar(vendidos.length)]);
      setTimeout(paso, 40 + (t / DURA) ** 2 * 260);
    })();
  });
  bola.classList.remove('girando');
  bola.textContent = pad(ganador);
  btn.disabled = false;
  publicarGanador(ganador);
});

$('#form-loteria').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('#g-num').value.trim();
  if (!/^\d{1,2}$/.test(v)) return toast('Escribe un número de 00 a 99.', 'error');
  publicarGanador(Number(v)).then((ok) => { if (ok) $('#g-num').value = ''; });
});

$('#sorteo-actual').addEventListener('click', async (e) => {
  if (!e.target.closest('#btn-quitar-ganador')) return;
  if (await confirmar('¿Quitar ganador?', 'Se ocultará el ganador y la venta quedará cerrada.', { boton: 'Quitar', peligro: true }))
    ejecutar(() => api.updateSettings({ numero_ganador: null, ganador_nombre: null, estado: 'cerrada' }), 'Ganador quitado');
});

// ------------------------------------------------------------ Configuración
$('#form-config').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const num = ['precio_numero', 'horas_reserva', 'max_por_compra'];
  const patch = {};
  for (const el of f.elements) {
    if (!el.name) continue;
    let v = el.value.trim();
    if (num.includes(el.name)) v = Number(v || 0);
    if (el.name === 'fecha_sorteo') v = v || null;
    patch[el.name] = v;
  }
  if (patch.max_por_compra < 1) patch.max_por_compra = 1;
  e.submitter.disabled = true;
  await ejecutar(() => api.updateSettings(patch), 'Cambios guardados ✓');
  e.submitter.disabled = false;
});

$('#btn-reiniciar').addEventListener('click', () => {
  const d = abrirModal(`
    <h3 style="color:var(--danger)">Reiniciar rifa</h3>
    <p class="muted">Se borrarán <b>todas</b> las solicitudes y compradores, y los 100 números quedarán libres. Esto no se puede deshacer.</p>
    <p class="muted">Te recomendamos exportar el CSV antes.</p>
    <div class="campo"><label for="r-txt">Escribe <b>REINICIAR</b> para confirmar</label><input id="r-txt" type="text" autocomplete="off"></div>
    <div class="acciones"><button class="btn btn-ghost" data-cerrar>Cancelar</button><button class="btn btn-peligro" id="r-ok" disabled>Reiniciar</button></div>`);
  const inp = d.querySelector('#r-txt');
  const ok = d.querySelector('#r-ok');
  inp.addEventListener('input', () => { ok.disabled = inp.value.trim().toUpperCase() !== 'REINICIAR'; });
  ok.addEventListener('click', async () => { d.close(); ejecutar(() => api.reiniciar(), 'Rifa reiniciada'); });
});

// ------------------------------------------------------------ Tabs y varios
$('.tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]');
  if (!b) return;
  $$('.tabs [data-tab]').forEach((x) => x.classList.toggle('activa', x === b));
  $$('[data-panel]').forEach((p) => p.classList.toggle('oculto', p.dataset.panel !== b.dataset.tab));
});

$('#btn-copiar-link').addEventListener('click', () => copiar(new URL('./', location.href).href));

// ------------------------------------------------------------ Arranque
api.onAuth((session) => { if (!session) enrutar(null); });
enrutar(await api.getSession());
